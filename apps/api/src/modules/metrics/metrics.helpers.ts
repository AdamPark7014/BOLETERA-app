import type {
  MetricsBreakdown,
  MetricsDateRange,
  MetricsGranularity,
  MetricsKpi,
  MetricsTimePoint,
  MetricsTimeSeries,
} from '@boletera/shared';

export const METRICS_TIMEZONE = 'America/Mexico_City' as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ParsedRange = {
  from: Date;
  to: Date;
  dateRange: MetricsDateRange;
  comparisonRange: MetricsDateRange;
  comparisonFrom: Date;
  comparisonTo: Date;
  daysInPeriod: number;
  daysElapsed: number;
};

export function parseMetricsRange(from?: string, to?: string, now = new Date()): ParsedRange {
  const toDate = to ? new Date(to) : now;
  const fromDate = from ? new Date(from) : new Date(toDate.getTime() - 30 * DAY_MS);
  const windowMs = Math.max(toDate.getTime() - fromDate.getTime(), DAY_MS);
  const comparisonTo = fromDate;
  const comparisonFrom = new Date(fromDate.getTime() - windowMs);

  return {
    from: fromDate,
    to: toDate,
    dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
    comparisonRange: {
      from: comparisonFrom.toISOString(),
      to: comparisonTo.toISOString(),
    },
    comparisonFrom,
    comparisonTo,
    daysInPeriod: Math.max(1, Math.ceil(windowMs / DAY_MS)),
    // Acotado al periodo: con ceil podía dar 31 de 30 días y la proyección
    // del cierre salía por debajo de lo ya vendido.
    daysElapsed: Math.min(
      Math.max(1, Math.ceil(windowMs / DAY_MS)),
      Math.max(1, Math.ceil((now.getTime() - fromDate.getTime()) / DAY_MS))
    ),
  };
}

export function buildKpi(
  key: string,
  label: string,
  value: number,
  previousValue: number,
  unit: MetricsKpi['unit'] = 'count'
): MetricsKpi {
  const delta = value - previousValue;
  const deltaPercent =
    previousValue !== 0
      ? Number((((value - previousValue) / previousValue) * 100).toFixed(2))
      : null;
  return {
    key,
    label,
    value,
    previousValue,
    delta,
    deltaPercent,
    unit,
    ...(unit === 'mxn' ? { currency: 'MXN' as const } : {}),
  };
}

export function buildBreakdown(
  dimension: string,
  label: string,
  rows: { key: string; label: string; value: number; secondaryValue?: number }[]
): MetricsBreakdown {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return {
    dimension,
    label,
    total,
    rows: rows.map((row) => ({
      ...row,
      percentOfTotal: total > 0 ? Number(((row.value / total) * 100).toFixed(2)) : 0,
    })),
  };
}

function bucketKey(date: Date, granularity: MetricsGranularity): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: METRICS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: granularity === 'hour' ? '2-digit' : undefined,
    // Reloj de 24 h: con el de 12 h de en-CA las 15:00 caían en el cubo de las 03:00 y la medianoche era «12».
    hourCycle: granularity === 'hour' ? 'h23' : undefined,
  }).formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value ?? '0000';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  if (granularity === 'hour') {
    const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
    return `${y}-${m}-${d}T${h}:00:00.000Z`;
  }
  if (granularity === 'week') {
    // Lunes de la semana según la fecha de México (no la UTC): se resta en calendario, así que cruza el
    // cambio de mes sin recortarse al día 1 (antes «2 dic» caía en un «1 dic» que no era lunes).
    const local = Date.UTC(Number(y), Number(m) - 1, Number(d));
    const monday = new Date(local - ((new Date(local).getUTCDay() + 6) % 7) * DAY_MS);
    return monday.toISOString().slice(0, 10);
  }
  if (granularity === 'month') return `${y}-${m}`;
  return `${y}-${m}-${d}`;
}

export function aggregateTimeSeries(
  entries: { at: Date; value: number }[],
  granularity: MetricsGranularity,
  key: string,
  label: string,
  unit: MetricsTimeSeries['unit'] = 'count'
): MetricsTimeSeries {
  const map = new Map<string, number>();
  for (const entry of entries) {
    const bucket = bucketKey(entry.at, granularity);
    map.set(bucket, (map.get(bucket) ?? 0) + entry.value);
  }
  const points: MetricsTimePoint[] = Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, value]) => ({ bucket, value }));
  return { key, label, granularity, unit, points };
}

export function sumOrderRevenue(
  orders: { totalAmount: unknown; items?: { quantity: number }[] }[]
): { revenue: number; tickets: number } {
  let revenue = 0;
  let tickets = 0;
  for (const order of orders) {
    revenue += Number(order.totalAmount);
    tickets += order.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  }
  return { revenue, tickets };
}

/** Suma de comisión de la plataforma de las órdenes: la guardada en cada orden; sin ella, la tasa de la organización. */
export function sumOrderCommission(
  orders: { totalAmount: unknown; commissionAmount?: unknown }[],
  fallbackRate: number
): number {
  let commission = 0;
  for (const order of orders) {
    const stored = Number(order.commissionAmount ?? 0);
    commission += stored > 0 ? stored : Number(order.totalAmount) * fallbackRate;
  }
  return commission;
}

/**
 * Neto del organizador: ventas completadas − comisión − reembolsos ya procesados. Es la misma cuenta que el neto por
 * evento de Liquidaciones (`settlements.byEvent`), así que el tablero y Dinero no se contradicen.
 */
export function netOfSales(gross: number, commission: number, refunds: number): number {
  return Math.round((gross - commission - refunds) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Ritmo de venta
// ---------------------------------------------------------------------------

/** Desviación del ritmo (puntos de aforo, ya redondeada a entero) a partir de la cual un evento es crítico. */
export const PACE_CRITICAL_PERCENT = -30;
/** Desde aquí y hasta el umbral crítico, el evento pide atención; por encima no se marca. */
export const PACE_ATTENTION_PERCENT = -10;

export type PaceRiskLevel = 'critical' | 'at_risk' | 'on_track';

/**
 * Un solo criterio para la fila del tablero, el contador y las alertas: ≤ −30 % crítico, de −10 % a −30 % atención
 * (`at_risk`), lo demás en ritmo. Se juzga con el entero que se muestra, para que «−30 %» nunca salga como atención.
 */
export function paceRiskLevel(paceDelta: number): PaceRiskLevel {
  const percent = Math.round(paceDelta * 100);
  if (percent <= PACE_CRITICAL_PERCENT) return 'critical';
  if (percent <= PACE_ATTENTION_PERCENT) return 'at_risk';
  return 'on_track';
}

/** Días de calendario (zona de México) de `now` a `target`: 0 mismo día, 1 mañana, −1 ayer. */
export function calendarDaysUntil(target: Date, now: Date = new Date()): number {
  const dayNumber = (date: Date) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: METRICS_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
  };
  return dayNumber(target) - dayNumber(now);
}
