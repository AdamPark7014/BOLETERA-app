/**
 * Lo que contesta `POST /taquilla/offline/sync/:terminalId` y cuándo una venta sin señal SÍ quedó subida.
 *
 * El API responde `{ synced, failed, errors[], failures[] }`: `errors` es solo texto y `failures` (aditivo, puede faltar en
 * un API anterior) trae el `code` y las cifras del 409 de cada venta que no subió. Una venta se borra de la cola local
 * únicamente cuando `ok` es verdadero: nunca se descarta una venta ya cobrada al cliente porque el servidor la rechazó.
 * Sin imports de ejecución de la app: se prueba con `node --test --experimental-strip-types`.
 */
import { desenlaceDeError } from './sale-attempt.ts';

export interface SyncFailure {
  clientSaleId?: string;
  /** `SETTLEMENT_REFUND_REQUIRED`, `ORDER_FAILED`, `ORDER_PENDING`, `ORDER_TOTAL_CHANGED`… si el servidor lo mandó. */
  code?: string;
  message: string;
  /** `true`: el servidor lo dijo (una entrada de `failures` o de `errors`). `false`: solo se infirió porque no subió nada. */
  explicit: boolean;
  /** La entrada completa (con `refundAmount`, `expectedTotal`, `total`…), lista para `checkoutConflictFromBody`. */
  body: Record<string, unknown>;
}

export interface SyncOutcome {
  ok: boolean;
  synced: number;
  failures: SyncFailure[];
}

export const SYNC_FALLBACK_MESSAGE =
  'La venta no se pudo subir. Se queda guardada en esta caja y se vuelve a intentar.';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function count(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : (value as number);
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}

/** `sent`: cuántas ventas se mandaron en esa llamada. */
export function readSyncResult(raw: unknown, sent: number): SyncOutcome {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const synced = count(r.synced);
  const failedCount = count(r.failed);

  const failures: SyncFailure[] = [];
  if (Array.isArray(r.failures)) {
    for (const entry of r.failures) {
      if (!entry || typeof entry !== 'object') continue;
      const body = entry as Record<string, unknown>;
      failures.push({
        clientSaleId: text(body.clientSaleId),
        code: text(body.code),
        message: text(body.message) ?? SYNC_FALLBACK_MESSAGE,
        explicit: true,
        body,
      });
    }
  }
  // API anterior: solo `errors` (texto). Cada texto es una venta que no subió.
  if (!failures.length && Array.isArray(r.errors)) {
    for (const entry of r.errors) {
      const message = text(entry);
      if (message) failures.push({ message, explicit: true, body: { message } });
    }
  }
  if (!failures.length && failedCount > 0) {
    failures.push({ message: SYNC_FALLBACK_MESSAGE, explicit: true, body: {} });
  }

  const ok = failures.length === 0 && failedCount === 0 && synced >= sent;
  // Sin fallo explícito pero sin subir (p. ej. la caja aún no tiene terminal): sigue en la cola, no se descarta.
  if (!ok && !failures.length) {
    failures.push({ message: SYNC_FALLBACK_MESSAGE, explicit: false, body: {} });
  }
  return { ok, synced, failures };
}

/** Qué hacer con una venta de la cola según lo que contestó el servidor al mandarla. */
export type EnvioDeCola =
  /** Subió de verdad: se quita de la cola. */
  | { kind: 'SUBIDA' }
  /** `ORDER_PENDING`: el servidor la tiene en proceso; se queda y se reenvía con la MISMA clave en su calendario. */
  | { kind: 'EN_PROCESO'; body: Record<string, unknown> }
  /** El servidor la rechazó: se queda marcada «Por revisar» con su motivo y solo el cajero la resuelve. */
  | { kind: 'RECHAZADA'; body: Record<string, unknown>; message: string }
  /** No se supo (sin red, 5xx, respuesta ilegible, caja sin terminal): se queda y se reenvía. */
  | { kind: 'SIN_RESPUESTA'; message: string };

/** La respuesta de `offline/sync` para UNA venta. Solo `SUBIDA` autoriza a borrarla de la cola. */
export function clasificarEnvio(outcome: SyncOutcome, clientSaleId?: string): EnvioDeCola {
  if (outcome.ok) return { kind: 'SUBIDA' };
  const failure = outcome.failures.find((f) => clientSaleId && f.clientSaleId === clientSaleId) ??
    outcome.failures[0] ?? { message: SYNC_FALLBACK_MESSAGE, explicit: false, body: {} };
  if (failure.code === 'ORDER_PENDING') return { kind: 'EN_PROCESO', body: failure.body };
  if (!failure.explicit) return { kind: 'SIN_RESPUESTA', message: failure.message };
  // El API nuevo manda el estado de cada falla: un 5xx (base de datos, tiempo agotado) es pasajero y se reintenta solo
  // con la misma clave; no se manda a «Por revisar» ni se deja borrar. Sin `status` (API anterior) cuenta como rechazo.
  const status = failure.body.status;
  if (
    typeof status === 'number' &&
    !failure.code &&
    desenlaceDeError(status) !== 'RECHAZO_DEFINITIVO'
  ) {
    return { kind: 'SIN_RESPUESTA', message: failure.message };
  }
  return { kind: 'RECHAZADA', body: failure.body, message: failure.message };
}

/** Un error HTTP de la propia llamada a `offline/sync`: un 4xx firme es rechazo; todo lo demás, no se sabe. */
export function clasificarErrorDeEnvio(
  status: number | null | undefined,
  message: string,
  body?: unknown
): EnvioDeCola {
  const texto = text(message) ?? SYNC_FALLBACK_MESSAGE;
  if (desenlaceDeError(status) !== 'RECHAZO_DEFINITIVO')
    return { kind: 'SIN_RESPUESTA', message: texto };
  const crudo =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  return {
    kind: 'RECHAZADA',
    body: { ...crudo, message: text(crudo.message) ?? texto },
    message: texto,
  };
}
