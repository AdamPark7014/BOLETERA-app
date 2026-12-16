import type { Job, JobOutcome, Logger } from '../ports';

/**
 * Procesos que el worker dispara pero que ejecuta el API.
 *
 * Igual que la conciliación SPEI (`reconcile-spei.ts`): el worker NO toca la
 * cola de avisos, la lista de espera ni los chequeos de conciliación. Pide al API
 * —con `X-Internal-Secret`— que lo haga, porque ahí viven las reglas, las
 * credenciales y la idempotencia. Duplicarlas aquí sería un segundo camino hacia
 * el mismo dato.
 *
 * Cada endpoint es idempotente y seguro con varias réplicas del worker: el API
 * reclama el trabajo con una transición condicionada antes de hacerlo.
 */

/** `fetch` inyectable: en test no se abre un socket. */
export type InternalFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<{
  ok: boolean;
  status?: number;
  json(): Promise<unknown>;
}>;

export type InternalApiDeps = {
  apiInternalUrl: string;
  internalSecret?: string;
  logger: Logger;
  fetchFn?: InternalFetch;
  /** Tope por llamada: un API colgado no puede dejar un job eternamente «en vuelo». */
  timeoutMs?: number;
};

export const INTERNAL_PATHS = {
  drainOutbox: '/internal/automation/drain-outbox',
  expireWaitlistClaims: '/internal/automation/expire-waitlist-claims',
  eventReminders: '/internal/automation/event-reminders',
  reconciliationChecks: '/internal/automation/reconciliation-checks',
} as const;

const DEFAULT_TIMEOUT_MS = 60_000;

type CallResult<T> = { ok: true; data: T } | { ok: false; message: string };

/** POST al API interno. Nunca lanza: devuelve el motivo para que el job lo cuente. */
export async function postInternal<T>(deps: InternalApiDeps, path: string): Promise<CallResult<T>> {
  const fetchFn = deps.fetchFn ?? (globalThis.fetch as unknown as InternalFetch);
  const url = `${deps.apiInternalUrl}${path}`;

  let response: Awaited<ReturnType<InternalFetch>>;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      // Sin secreto se manda igual: es el API quien decide si acepta la llamada.
      headers: deps.internalSecret ? { 'X-Internal-Secret': deps.internalSecret } : {},
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, message: 'La API interna no respondió.' };
  }

  if (!response.ok) {
    return { ok: false, message: `La API interna respondió ${response.status ?? 'con error'}.` };
  }

  try {
    return { ok: true, data: ((await response.json()) ?? {}) as T };
  } catch {
    return { ok: false, message: 'La API interna devolvió una respuesta ilegible.' };
  }
}

/** Entero no negativo desde un campo que puede faltar o venir raro. */
function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function failure(message: string): JobOutcome {
  return { status: 'ERROR', message };
}

// ---------------------------------------------------------------------------
// Buzón de avisos
// ---------------------------------------------------------------------------

export type DrainOutboxResult = {
  /** Avisos reclamados en esta pasada. */
  claimed?: number;
  /** Reencolados con éxito. */
  sent?: number;
  /** Fallaron y quedan para el siguiente intento. */
  retry?: number;
  /** Agotaron sus intentos y pasaron a FAILED. */
  failed?: number;
};

export function describeDrain(data: DrainOutboxResult): JobOutcome {
  const sent = count(data.sent);
  const retry = count(data.retry);
  const failed = count(data.failed);
  const parts = [
    sent ? `${plural(sent, 'aviso reenviado', 'avisos reenviados')}` : null,
    retry ? `${plural(retry, 'falló y se reintentará', 'fallaron y se reintentarán')}` : null,
    failed ? `${plural(failed, 'agotó sus intentos', 'agotaron sus intentos')}` : null,
  ].filter(Boolean);
  return {
    processed: sent + retry + failed,
    status: failed || retry ? 'WARN' : 'OK',
    ...(parts.length ? { message: parts.join(' · ') } : {}),
  };
}

export function createDrainOutboxJob(deps: InternalApiDeps): Job {
  return {
    name: 'drainNotificationOutbox',
    spec: {
      key: 'drain-notification-outbox',
      description:
        'Reenvía a la cola los avisos a compradores que no se pudieron encolar a tiempo.',
      intervalSeconds: 30,
    },
    async run() {
      const result = await postInternal<DrainOutboxResult>(deps, INTERNAL_PATHS.drainOutbox);
      return result.ok ? describeDrain(result.data) : failure(result.message);
    },
  };
}

// ---------------------------------------------------------------------------
// Lista de espera
// ---------------------------------------------------------------------------

export type WaitlistResult = { expired?: number; offered?: number; errors?: number };

export function describeWaitlist(data: WaitlistResult): JobOutcome {
  const expired = count(data.expired);
  const offered = count(data.offered);
  const errors = count(data.errors);
  const parts = [
    expired ? `${plural(expired, 'turno vencido', 'turnos vencidos')}` : null,
    offered ? `${plural(offered, 'aviso al siguiente', 'avisos al siguiente')}` : null,
    errors
      ? `${plural(errors, 'turno no se pudo procesar', 'turnos no se pudieron procesar')}`
      : null,
  ].filter(Boolean);
  return {
    processed: expired,
    status: errors ? 'WARN' : 'OK',
    ...(parts.length ? { message: parts.join(' · ') } : {}),
  };
}

export function createExpireWaitlistClaimsJob(deps: InternalApiDeps): Job {
  return {
    name: 'expireWaitlistClaims',
    spec: {
      key: 'expire-waitlist-claims',
      description:
        'Vence los turnos de la lista de espera que no compraron a tiempo y avisa al siguiente.',
      intervalSeconds: 60,
    },
    async run() {
      const result = await postInternal<WaitlistResult>(deps, INTERNAL_PATHS.expireWaitlistClaims);
      return result.ok ? describeWaitlist(result.data) : failure(result.message);
    },
  };
}

// ---------------------------------------------------------------------------
// Recordatorios
// ---------------------------------------------------------------------------

export type RemindersResult = {
  events?: number;
  orders?: number;
  queued?: number;
  pending?: number;
};

export function describeReminders(data: RemindersResult): JobOutcome {
  const queued = count(data.queued);
  const pending = count(data.pending);
  const parts = [
    queued
      ? `${plural(queued, 'recordatorio enviado a la cola', 'recordatorios enviados a la cola')}`
      : null,
    pending ? `${plural(pending, 'quedó en el buzón', 'quedaron en el buzón')}` : null,
  ].filter(Boolean);
  return {
    processed: queued + pending,
    status: pending ? 'WARN' : 'OK',
    ...(parts.length ? { message: parts.join(' · ') } : {}),
  };
}

export function createEventRemindersJob(deps: InternalApiDeps): Job {
  return {
    name: 'eventReminders',
    spec: {
      key: 'event-reminders',
      description:
        'Manda el recordatorio a quienes tienen boletos para un evento que empieza en 24 horas.',
      intervalSeconds: 10 * 60,
    },
    async run() {
      const result = await postInternal<RemindersResult>(deps, INTERNAL_PATHS.eventReminders);
      return result.ok ? describeReminders(result.data) : failure(result.message);
    },
  };
}

// ---------------------------------------------------------------------------
// Chequeos de conciliación
// ---------------------------------------------------------------------------

export type ReconciliationResult = {
  summary?: { ok?: number; warn?: number; error?: number };
  checks?: Array<{ id?: string; status?: string; count?: number }>;
};

export function describeReconciliation(data: ReconciliationResult): JobOutcome {
  const ok = count(data.summary?.ok);
  const warn = count(data.summary?.warn);
  const error = count(data.summary?.error);
  const total = ok + warn + error;

  // Solo id, estado y conteo: nada de las muestras (traen folios y correos).
  const checks = (data.checks ?? []).map((check) => ({
    id: String(check.id ?? ''),
    status: String(check.status ?? ''),
    count: count(check.count),
  }));
  const incidents = checks.filter((c) => c.status !== 'ok').reduce((sum, c) => sum + c.count, 0);

  // Los hallazgos son datos que revisar, no una falla del proceso: el job solo queda «Con error» si no pudo correr.
  const status = error || warn ? 'WARN' : 'OK';
  const message =
    status === 'OK'
      ? `Los ${total} chequeos están en orden`
      : [
          error ? plural(error, 'chequeo con error', 'chequeos con error') : null,
          warn ? plural(warn, 'chequeo con aviso', 'chequeos con aviso') : null,
        ]
          .filter(Boolean)
          .join(' · ') + ` de ${total}`;

  return {
    processed: incidents,
    status,
    message,
    detail: { ok, warn, error, checks },
    // Es un chequeo periódico: cada resultado queda, también el «todo en orden».
    record: true,
  };
}

export function createReconciliationChecksJob(deps: InternalApiDeps): Job {
  return {
    name: 'reconciliationChecks',
    spec: {
      key: 'reconciliation-checks',
      description: 'Revisa que órdenes, pagos, boletos y reembolsos cuadren entre sí.',
      intervalSeconds: 15 * 60,
    },
    async run() {
      const result = await postInternal<ReconciliationResult>(
        deps,
        INTERNAL_PATHS.reconciliationChecks
      );
      return result.ok ? describeReconciliation(result.data) : failure(result.message);
    },
  };
}
