import {
  TIME_ZONE,
  dayKey,
  formatDayMonth as uiDayMonth,
  formatTime as uiTime,
} from '@boletera/ui';
import type { MetricsAlertSeverity, MetricsGranularity, MetricsKpi } from '@boletera/shared';

const MXN = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});

const COUNT = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

const MONTH_LABEL = new Intl.DateTimeFormat('es-MX', {
  timeZone: TIME_ZONE,
  month: 'long',
  year: 'numeric',
});

const DAY_MS = 86_400_000;

const RELATIVE = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' });

export function formatMxn(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return MXN.format(value);
}

export function formatCount(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return COUNT.format(value);
}

/** Un solo formato de porcentaje en todo el tablero: es-MX, sin espacio («40.2%»). */
export function formatPercentPoints(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`;
}

/** Porcentaje con signo y menos tipográfico («+357.1%», «−58%»); `ratio` 0.58 = 58 %. */
export function formatSignedPercent(ratio: number, maximumFractionDigits = 1): string {
  const text = new Intl.NumberFormat('es-MX', {
    style: 'percent',
    maximumFractionDigits,
    signDisplay: 'exceptZero',
  }).format(ratio);
  return text.replace('-', '\u2212');
}

/**
 * A partir de +1,000 % el periodo anterior era tan chico (unas pocas órdenes, unos pesos) que el porcentaje
 * no informa: se dice «Sin base previa» en lugar de «631 veces más».
 */
const NO_BASE_PERCENT = 1000;

export type DeltaView = {
  /** `none` = no hay con qué comparar; se pinta atenuado y sin flecha de color. */
  kind: 'up' | 'down' | 'flat' | 'none';
  text: string;
};

/**
 * Variación contra el periodo previo, con una sola regla para tarjetas y gráfica. `deltaPercent` viene de la API
 * en puntos porcentuales (12.5 = +12.5 %); nulo cuando el periodo previo valía 0.
 */
export function describeDelta(
  deltaPercent: number | null | undefined,
  previousValue?: number | null
): DeltaView {
  if (
    deltaPercent == null ||
    !Number.isFinite(deltaPercent) ||
    previousValue === 0 ||
    deltaPercent >= NO_BASE_PERCENT
  ) {
    return { kind: 'none', text: 'Sin base previa' };
  }
  return {
    kind: deltaPercent > 0 ? 'up' : deltaPercent < 0 ? 'down' : 'flat',
    text: formatSignedPercent(deltaPercent / 100),
  };
}

export function formatKpiScalar(unit: MetricsKpi['unit'], value: number): string {
  switch (unit) {
    case 'mxn':
      return formatMxn(value);
    case 'percent':
      return formatPercentPoints(value);
    case 'ratio':
      return value.toLocaleString('es-MX', { maximumFractionDigits: 2 });
    default:
      return formatCount(value);
  }
}

export function formatKpiValue(kpi: MetricsKpi): string {
  return formatKpiScalar(kpi.unit, kpi.value);
}

export function formatRelative(iso: string | undefined | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return RELATIVE.format(diffSec, 'second');
  if (abs < 3600) return RELATIVE.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86_400) return RELATIVE.format(Math.round(diffSec / 3600), 'hour');
  // De un día en adelante se cuentan días de calendario de México («ayer» es el día anterior, no «hace 24–36 h»).
  return RELATIVE.format(-calendarDaysFromNow(date), 'day');
}

/** Días de calendario (zona de México) que pasaron desde `date` hasta ahora; negativo si es futuro. */
function calendarDaysFromNow(date: Date, now: Date = new Date()): number {
  return Math.round((dayNumber(now) - dayNumber(date)) / DAY_MS);
}

function dayNumber(date: Date): number {
  const [y, m, d] = dayKey(date).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Cuándo es un evento, en días de calendario de México y con la misma regla de «pasado» que la lista de
 * Eventos (empezó hace más de 6 h o ya terminó). «Hoy» solo se dice del día de México, no de «dentro de <24 h».
 */
export function eventDayLabel(startsAt: string, status?: string, now: Date = new Date()): string {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return '';
  const date = `${uiDayMonth(start)} ${uiTime(start)}`;
  const past = status === 'COMPLETED' || start.getTime() < now.getTime() - 6 * 3_600_000;
  if (past) return `Ya pasó · ${date}`;
  const days = Math.round((dayNumber(start) - dayNumber(now)) / DAY_MS);
  if (days <= 0) return `Hoy · ${date}`;
  if (days === 1) return `Mañana · ${date}`;
  return `En ${COUNT.format(days)} días · ${date}`;
}

/**
 * Los buckets de la API son hora de pared de México («AAAA-MM-DD», «AAAA-MM», o «AAAA-MM-DDTHH:00:00.000Z» con
 * esa hora local aunque lleve la Z). Se leen tal cual: pasarlos por `new Date()` los tomaba como UTC y, al pintar
 * en México, cada día salía un día antes (el 16 aparecía como «15 dic»).
 */
function bucketParts(raw: string): { y: number; m: number; d: number; h: number | null } | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:T(\d{2}))?/.exec(raw);
  if (!match) return null;
  return {
    y: Number(match[1]),
    m: Number(match[2]),
    d: match[3] ? Number(match[3]) : 1,
    h: match[4] ? Number(match[4]) : null,
  };
}

/** Etiqueta de un bucket de serie, acorde a la granularidad del rango. */
export function formatBucket(iso: string, granularity: MetricsGranularity): string {
  const parts = bucketParts(iso);
  if (!parts) return iso;
  // Mediodía UTC = 06:00 en México: el mismo día en cualquier zona razonable.
  const noon = new Date(Date.UTC(parts.y, parts.m - 1, parts.d, 12));
  if (granularity === 'hour') return `${String(parts.h ?? 0).padStart(2, '0')}:00`;
  if (granularity === 'month') return MONTH_LABEL.format(noon);
  return uiDayMonth(noon);
}

export function severityLabel(severity: MetricsAlertSeverity): string {
  switch (severity) {
    case 'critical':
      return 'Crítica';
    case 'warning':
      return 'Atención';
    case 'info':
      return 'Info';
    default:
      return severity;
  }
}

/** Copia local de las etiquetas de canal: el tablero no depende de la carpeta de órdenes. */
const CHANNEL_LABELS: Record<string, string> = {
  WEB: 'Web',
  TAQUILLA: 'Taquilla',
  API: 'API',
  ADMIN: 'Admin',
  PROMOTER: 'Promotor',
  COURTESY: 'Cortesía',
  CORPORATE: 'Corporativo',
  MOBILE: 'App móvil',
  PHONE: 'Teléfono',
  INVITATION: 'Invitación',
  AFFILIATE: 'Afiliado',
  VIP: 'VIP',
  RESALE: 'Reventa',
};

export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? CHANNEL_LABELS[channel.toUpperCase()] ?? channel;
}

export function orderStatusLabel(status: string): string {
  const map: Record<string, string> = {
    COMPLETED: 'Completada',
    PENDING: 'Pendiente',
    FAILED: 'Fallida',
    CANCELLED: 'Cancelada',
    REFUNDED: 'Reembolsada',
    EXPIRED: 'Expirada',
  };
  return map[status] ?? status;
}

export function alertHref(entityType?: string, entityId?: string): string | null {
  if (!entityId) {
    if (entityType === 'fraud' || !entityType) return null;
  }
  switch (entityType) {
    case 'event':
      return entityId ? `/events/${entityId}` : '/events';
    case 'offer':
      return '/events';
    case 'promotion':
      return '/campaigns';
    case 'fraud':
      return '/fraud';
    case 'order':
      return entityId ? `/orders/${entityId}` : '/orders';
    default:
      return null;
  }
}

const COMPACT = new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 });

/** La cifra de antes en la tarjeta: corta a partir de 100 mil («$10.6 M») para que el delta quepa en un renglón. */
export function formatKpiShort(unit: MetricsKpi['unit'], value: number): string {
  if (Math.abs(value) < 100_000 || (unit !== 'mxn' && unit !== 'count'))
    return formatKpiScalar(unit, value);
  const short = COMPACT.format(value).replace(/ /g, '\u00a0');
  return unit === 'mxn' ? `$${short}` : short;
}

/** Canales que se enseñan por nombre; los demás se suman en «Otros». El mismo corte en Hoy, Ventas y Reportes. */
export const CANALES_VISIBLES = 4;
