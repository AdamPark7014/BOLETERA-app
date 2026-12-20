import type { AutomationsOverview, JobStatus, JobView, RunStatus } from './api';

/** Nombre humano de cada proceso. El API manda la clave técnica; aquí se traduce. */
const JOB_TITLES: Record<string, string> = {
  'release-expired-holds': 'Liberar apartados vencidos',
  'expire-pending-orders': 'Cancelar órdenes sin pago',
  'reconcile-spei': 'Conciliar pagos SPEI y OXXO',
  'drain-notification-outbox': 'Reenviar avisos pendientes',
  'expire-waitlist-claims': 'Vencer turnos de la lista de espera',
  'event-reminders': 'Recordatorio 24 h antes del evento',
  'reconciliation-checks': 'Chequeos de conciliación',
  'pending-payouts': 'Liquidaciones pendientes',
  'purge-automation-runs': 'Depurar historial de procesos',
};

/** Clave desconocida (un proceso nuevo del worker): se vuelve legible en vez de mostrarse cruda. */
export function jobTitle(name: string): string {
  const known = JOB_TITLES[name];
  if (known) return known;
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Proceso';
}

const CHECK_TITLES: Record<string, string> = {
  orders_without_payment: 'Órdenes completadas sin pago válido',
  payment_without_order: 'Pagos completados sin orden',
  orphan_tickets: 'Boletos huérfanos',
  expired_active_holds: 'Reservas activas vencidas',
  sold_tickets_open_order: 'Boletos vendidos en orden abierta',
  available_ticket_order_link: 'Disponibles con enlace a orden',
  hold_on_sold_seat: 'Reservas sobre butaca vendida',
  refunded_order_no_refund: 'Orden reembolsada sin registro',
  refund_completed_order_open: 'Reembolso aplicado, orden abierta',
  payment_refunded_order_open: 'Pago reembolsado, orden sin marcar',
  refund_amount_mismatch: 'Importe de reembolso inconsistente',
};

export function checkTitle(id: string, label?: string): string {
  return label || CHECK_TITLES[id] || id;
}

export type Tone = 'ok' | 'warn' | 'danger' | 'quiet';

export const STATUS_META: Record<JobStatus, { label: string; tone: Tone }> = {
  ok: { label: 'Al día', tone: 'ok' },
  late: { label: 'Atrasado', tone: 'warn' },
  error: { label: 'Con error', tone: 'danger' },
  never: { label: 'Sin corridas', tone: 'quiet' },
  paused: { label: 'En pausa', tone: 'quiet' },
};

export const RUN_META: Record<RunStatus, { label: string; tone: Tone }> = {
  OK: { label: 'Correcta', tone: 'ok' },
  WARN: { label: 'Con aviso', tone: 'warn' },
  ERROR: { label: 'Falló', tone: 'danger' },
};

/** Los que tienen problema van arriba; lo que no ha corrido y lo pausado, al final. */
const STATUS_ORDER: Record<JobStatus, number> = { error: 0, late: 1, never: 2, ok: 3, paused: 4 };

export function sortJobs(jobs: JobView[]): JobView[] {
  return [...jobs].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      // Entre los que están al día, primero los que fallaron hoy.
      Number(b.failures24h > 0) - Number(a.failures24h > 0) ||
      jobTitle(a.name).localeCompare(jobTitle(b.name), 'es')
  );
}

/** «hace 25 s», «hace 3 min», «hace 2 h», «hace 4 d». Sin fecha: «Nunca». */
export function relativeTime(iso: string | null, now: number): string {
  if (!iso) return 'Nunca';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 5) return 'ahora mismo';
  if (seconds < 60) return `hace ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

/** «cada 30 s», «cada 5 min», «cada 6 h». */
export function intervalLabel(seconds: number): string {
  if (seconds < 60) return `cada ${seconds} s`;
  if (seconds < 3600) return `cada ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `cada ${Math.round(seconds / 3600)} h`;
  return `cada ${Math.round(seconds / 86400)} d`;
}

const NUMBER = new Intl.NumberFormat('es-MX');

export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : NUMBER.format(value);
}

/** Un contador en cero no informa: se pinta «—» (atenuado por quien lo use) en vez de un «0» con el mismo peso que una cifra. */
export function formatCountOrDash(value: number | null | undefined): string {
  // «0» atenuado, no «—»: el guion no dejaba saber si era cero o «sin dato» (revisión r14).
  return NUMBER.format(value || 0);
}

/** Hora local con segundos, para el historial de corridas. */
export function clockTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function dayAndTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Avisos que no salieron: los del buzón que se rindieron y los que agotaron sus intentos en la cola. */
export function failedNotices(notifications: AutomationsOverview['notifications']): number {
  const queueFailed = notifications.queue?.available ? notifications.queue.failed : 0;
  return notifications.outbox.failed + queueFailed;
}

/** Chequeos de conciliación con error y con aviso (se cuentan chequeos, no órdenes). */
export function reconciliationCounts(rec: AutomationsOverview['reconciliation']): {
  errors: number;
  warns: number;
} {
  if (!rec) return { errors: 0, warns: 0 };
  if (rec.checks.length > 0) {
    return {
      errors: rec.checks.filter((check) => check.status === 'error').length,
      warns: rec.checks.filter((check) => check.status === 'warn').length,
    };
  }
  return { errors: rec.summary.error, warns: rec.summary.warn };
}

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

function namesOf(jobs: JobView[]): string {
  const names = jobs.map((job) => jobTitle(job.name));
  const shown = names.slice(0, 3).join(', ');
  return names.length > 3 ? `${shown} y ${names.length - 3} más` : shown;
}

export type AutomationHealth = { title: string; detail: string; tone: 'ok' | 'warn' | 'danger' };

/**
 * Estado de toda la pantalla, del peor caso hacia abajo. Ya no sale «Todo al día» solo porque la última corrida de
 * cada proceso fue buena: cuentan las fallas de las últimas 24 h, los avisos sin entregar y los errores de
 * conciliación, que la misma pantalla muestra más abajo.
 *   · rojo  = algo está roto ahora (proceso con error, avisos sin entregar, conciliación con error);
 *   · ámbar = hubo fallas ya recuperadas, procesos atrasados o chequeos con aviso;
 *   · verde = nada de lo anterior.
 */
export function automationHealth(data: AutomationsOverview): AutomationHealth {
  const { jobs, summary } = data;
  const failingNow = jobs.filter((job) => job.status === 'error');
  const late = jobs.filter((job) => job.status === 'late');
  const withFailures = jobs.filter((job) => job.failures24h > 0);
  const erroredWithoutCount = failingNow.filter((job) => job.failures24h === 0);
  const unsent = failedNotices(data.notifications);
  const rec = reconciliationCounts(data.reconciliation);

  const parts: string[] = [];
  // Los que fallaron hoy pero ya corren bien se dicen aparte («se recuperaron»): contarlos como urgentes junto a los
  // que siguen fallando confundía (revisión r14).
  const stillFailing = withFailures.filter((job) => job.status !== 'ok');
  const recovered = withFailures.filter((job) => job.status === 'ok');
  if (stillFailing.length > 0) {
    const n = stillFailing.reduce((sum, job) => sum + job.failures24h, 0);
    parts.push(
      `${plural(stillFailing.length, 'proceso con', 'procesos con')} ${plural(n, 'falla', 'fallas')} en 24 h`
    );
  }
  // Lo que se recuperó solo no pide nada: va como nota, no cuenta en «N cosas necesitan tu atención» (revisión r15).
  const recoveredNote =
    recovered.length === 0
      ? ''
      : recovered.length === 1
        ? '1 proceso falló hoy y ya se recuperó solo.'
        : `${recovered.length} procesos fallaron hoy y ya se recuperaron solos.`;
  if (erroredWithoutCount.length > 0) {
    parts.push(plural(erroredWithoutCount.length, 'proceso con error', 'procesos con error'));
  }
  if (late.length > 0) parts.push(plural(late.length, 'proceso atrasado', 'procesos atrasados'));
  if (unsent > 0) parts.push(plural(unsent, 'aviso sin entregar', 'avisos sin entregar'));
  if (rec.errors > 0) {
    parts.push(
      plural(rec.errors, 'chequeo de conciliación con error', 'chequeos de conciliación con error')
    );
  }
  if (rec.warns > 0) {
    parts.push(
      plural(rec.warns, 'chequeo de conciliación con aviso', 'chequeos de conciliación con aviso')
    );
  }

  if (parts.length === 0) {
    const running = `${summary.upToDate} de ${summary.total} procesos corren con normalidad`;
    return {
      tone: 'ok',
      title: 'Todo al día',
      detail:
        summary.never > 0
          ? `${running}; ${summary.never} esperan su primera corrida.${recoveredNote ? ` ${recoveredNote}` : ''}`
          : `${running}.${recoveredNote ? ` ${recoveredNote}` : ''}`,
    };
  }

  const details: string[] = [];
  if (stillFailing.length > 0) details.push(`Con fallas: ${namesOf(stillFailing)}.`);
  if (recoveredNote) details.push(recoveredNote);
  if (late.length > 0) details.push(`Atrasados: ${namesOf(late)}.`);
  if (unsent > 0) details.push('Los avisos se reintentan en «Avisos a compradores».');
  if (rec.errors + rec.warns > 0) details.push('El cuadre de cuentas está en «Conciliación».');

  const danger = failingNow.length > 0 || unsent > 0 || rec.errors > 0;
  return {
    tone: danger ? 'danger' : 'warn',
    // Frase con «y» en vez de «·»: al partir la línea en el teléfono el punto quedaba huérfano al inicio.
    // Titular de una línea (revisión r12: «4 procesos con 5 fallas…, 1 aviso…, 2 chequeos… y 1 más» ocupaba 3
    // renglones); el desglose baja al detalle.
    title: parts.length === 1 ? (parts[0] ?? '') : `${parts.length} cosas necesitan tu atención`,
    detail:
      parts.length === 1
        ? details.join(' ')
        : [...parts.map((part) => `• ${capitalize(part)}`), recoveredNote]
            .filter(Boolean)
            .join('\n'),
  };
}

function capitalize(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}
