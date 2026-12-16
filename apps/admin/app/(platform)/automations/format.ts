import type { JobStatus, JobView, RunStatus } from './api';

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

/** Hora local con segundos, para el historial de corridas. */
export function clockTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('es-MX', {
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
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Una oración plana para el resumen superior. */
export function stripHeadline(summary: { total: number; attention: number; never: number }): {
  title: string;
  tone: Tone;
} {
  if (summary.attention === 0) return { title: 'Todo al día', tone: 'ok' };
  const n = summary.attention;
  return {
    title: `${n} ${n === 1 ? 'proceso requiere' : 'procesos requieren'} atención`,
    tone: 'warn',
  };
}
