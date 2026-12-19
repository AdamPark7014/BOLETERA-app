import type {
  EventSalesPaceRow,
  ExecutiveSummaryMetrics,
  MetricsAlert,
  MetricsAlertSeverity,
  MetricsBreakdown,
  MetricsGranularity,
  MetricsTimePoint,
} from '@boletera/shared';
import type { PlatformOverview } from '@/lib/platform-api';
import { TIME_ZONE } from '@boletera/ui';
import { channelLabel, formatBucket, formatCount, formatMxn } from '../format';

/** Un punto de la serie, ya con etiqueta legible. */
export type ChartDatum = { label: string; value: number };

/** Métricas que el panel de serie temporal sabe graficar. */
export type DashboardMetric = 'revenue' | 'orders' | 'tickets';

export type MetricMeta = {
  label: string;
  shortLabel: string;
  unit: 'mxn' | 'count';
  /** Nombre del recurso contado, para descripciones y estados vacíos. */
  noun: string;
};

export const METRIC_META: Record<DashboardMetric, MetricMeta> = {
  revenue: { label: 'Ingresos', shortLabel: 'Ingresos', unit: 'mxn', noun: 'ingresos' },
  orders: { label: 'Órdenes', shortLabel: 'Órdenes', unit: 'count', noun: 'órdenes' },
  tickets: { label: 'Boletos', shortLabel: 'Boletos', unit: 'count', noun: 'boletos' },
};

export const METRIC_SEGMENTS: readonly { value: DashboardMetric; label: string }[] = (
  ['revenue', 'orders', 'tickets'] as const
).map((value) => ({ value, label: METRIC_META[value].shortLabel }));

export function metricFormatter(metric: DashboardMetric): (value: number) => string {
  return METRIC_META[metric].unit === 'mxn' ? formatMxn : formatCount;
}

// ---------------------------------------------------------------------------
// Series temporales
// ---------------------------------------------------------------------------

/** Convierte los puntos de la API en datos de chart con etiquetas legibles. */
export function toChartData(
  points: readonly MetricsTimePoint[],
  granularity: MetricsGranularity,
  window?: { from: string; to: string }
): ChartDatum[] {
  const filled = window ? fillBuckets(points, granularity, window) : points;
  return filled.map((point) => ({
    label: point.label ?? formatBucket(point.bucket, granularity),
    value: point.value,
  }));
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Hora de pared de México de un instante: año, mes, día y hora (0–23). */
function mexicoWallClock(iso: string): { y: number; m: number; d: number; h: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: part('year'), m: part('month'), d: part('day'), h: part('hour') };
}

/**
 * La API solo devuelve los buckets donde hubo ventas, así que el eje saltaba de «13 dic» a «15 dic» y las barras
 * vecinas parecían días contiguos. Se completan con cero todos los días (o horas) del periodo, en hora de México.
 * Semanas y meses se dejan como llegan: su clave depende del API y no se puede reconstruir sin riesgo.
 */
export function fillBuckets(
  points: readonly MetricsTimePoint[],
  granularity: MetricsGranularity,
  window: { from: string; to: string }
): MetricsTimePoint[] {
  // Sin una sola venta no hay eje que completar: la pantalla dice «Aún no hay …» en vez de pintar un eje en ceros.
  if (points.length === 0 || (granularity !== 'day' && granularity !== 'hour')) return [...points];
  const start = mexicoWallClock(window.from);
  const end = mexicoWallClock(window.to);
  if (!start || !end) return [...points];

  const hourly = granularity === 'hour';
  const keyOf = (ms: number) => {
    const iso = new Date(ms).toISOString();
    return hourly ? `${iso.slice(0, 13)}:00:00.000Z` : iso.slice(0, 10);
  };
  const known = new Map<string, number>();
  for (const point of points) {
    const key = hourly ? `${point.bucket.slice(0, 13)}:00:00.000Z` : point.bucket.slice(0, 10);
    known.set(key, (known.get(key) ?? 0) + point.value);
  }

  const step = hourly ? HOUR_MS : DAY_MS;
  const from = Date.UTC(start.y, start.m - 1, start.d, hourly ? start.h : 0);
  const to = Date.UTC(end.y, end.m - 1, end.d, hourly ? end.h : 0);
  const filled: MetricsTimePoint[] = [];
  for (let at = from; at <= to; at += step) {
    const bucket = keyOf(at);
    filled.push({ bucket, value: known.get(bucket) ?? 0 });
    known.delete(bucket);
  }
  // Lo que cayó fuera de la ventana (borde del periodo) no se pierde, pero entra en su lugar del calendario:
  // antes iba al final y el eje leía «19 dic, 9 dic, 10 dic» (hiperpulida 19-12-2026).
  for (const [bucket, value] of known) filled.push({ bucket, value });
  return filled.sort((a, b) => a.bucket.localeCompare(b.bucket));
}

/**
 * Alinea la serie comparativa con la actual por índice de bucket: el eje X
 * pertenece al periodo actual, así que la serie previa reusa sus etiquetas y
 * se rellena con ceros cuando tiene menos puntos.
 */
export function alignComparison(
  current: readonly ChartDatum[],
  previous: readonly MetricsTimePoint[]
): ChartDatum[] {
  if (current.length === 0) return [];
  // La ventana previa puede traer un bucket de más o de menos por el borde.
  const offset = Math.max(0, previous.length - current.length);
  return current.map((datum, index) => ({
    label: datum.label,
    value: previous[index + offset]?.value ?? 0,
  }));
}

/** Variación del total de la gráfica contra el periodo previo, en puntos porcentuales (null sin base). */
export function seriesDeltaPercent(total: number, previousTotal: number): number | null {
  return previousTotal > 0 ? ((total - previousTotal) / previousTotal) * 100 : null;
}

export type SeriesStats = {
  total: number;
  average: number;
  peak: number;
  peakLabel: string | null;
};

export function seriesStats(data: readonly ChartDatum[]): SeriesStats {
  if (data.length === 0) return { total: 0, average: 0, peak: 0, peakLabel: null };
  let total = 0;
  let peak = Number.NEGATIVE_INFINITY;
  let peakLabel: string | null = null;
  for (const datum of data) {
    total += datum.value;
    if (datum.value > peak) {
      peak = datum.value;
      peakLabel = datum.label;
    }
  }
  return { total, average: total / data.length, peak, peakLabel };
}

/** Serie plana para las sparklines de los KPI. */
export function sparklineValues(points: readonly MetricsTimePoint[]): number[] {
  return points.map((point) => point.value);
}

/**
 * Precio medio por boleto en cada bucket. No existe como endpoint, pero se
 * deriva sin coste extra de las dos series ya descargadas.
 */
export function derivedAverageTicket(
  revenue: readonly MetricsTimePoint[],
  tickets: readonly MetricsTimePoint[]
): number[] {
  return revenue.map((point, index) => {
    const sold = tickets[index]?.value ?? 0;
    return sold > 0 ? point.value / sold : 0;
  });
}

// ---------------------------------------------------------------------------
// Canales
// ---------------------------------------------------------------------------

export type ChannelRow = {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  /** Participación en puntos porcentuales (0–100). */
  percent: number;
};

export function channelRows(breakdown: MetricsBreakdown | undefined): ChannelRow[] {
  const rows = breakdown?.rows ?? [];
  const total = breakdown?.total ?? 0;
  return rows
    .map((row) => ({
      key: row.key,
      label: row.label && row.label !== row.key ? row.label : channelLabel(row.key),
      revenue: row.value,
      orders: typeof row.secondaryValue === 'number' ? row.secondaryValue : 0,
      percent: row.percentOfTotal ?? (total > 0 ? Math.round((row.value / total) * 1000) / 10 : 0),
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

// ---------------------------------------------------------------------------
// Ritmo de venta
// ---------------------------------------------------------------------------

/**
 * Umbrales del ritmo de venta, sobre la desviación contra lo esperado (puntos de aforo, entero): ≤ −30 % crítico,
 * de −10 % a −30 % atención, lo demás en ritmo. Son los mismos del API (`paceRiskLevel`): la fila, el contador del
 * panel y las alertas se deciden con esta cuenta y no pueden dar números distintos.
 */
export const PACE_CRITICAL_PERCENT = -30;
export const PACE_ATTENTION_PERCENT = -10;

export type PaceStatus = 'critical' | 'attention' | 'ok';

/** Desviación mostrada, en porcentaje entero (−58 = 58 puntos por debajo de lo esperado). */
export function paceDeviation(row: Pick<EventSalesPaceRow, 'paceDelta'>): number {
  return Math.round(row.paceDelta * 100);
}

export function paceStatus(row: Pick<EventSalesPaceRow, 'paceDelta'>): PaceStatus {
  const deviation = paceDeviation(row);
  if (deviation <= PACE_CRITICAL_PERCENT) return 'critical';
  if (deviation <= PACE_ATTENTION_PERCENT) return 'attention';
  return 'ok';
}

/** Un evento empezado hace más de 6 h ya no tiene ritmo que corregir (misma regla que «Pasados» en Eventos). */
export function isPastEvent(startsAt: string, now: number = Date.now()): boolean {
  return new Date(startsAt).getTime() < now - 6 * HOUR_MS;
}

export type PaceSummary = {
  /** Filas a pintar: primero lo crítico, luego atención, luego lo demás; recortadas a `limit`. */
  rows: EventSalesPaceRow[];
  /** Conteos sobre TODOS los eventos por venir, no solo los pintados. */
  critical: number;
  attention: number;
  onTrack: number;
  total: number;
};

const STATUS_WEIGHT: Record<PaceStatus, number> = { critical: 0, attention: 1, ok: 2 };

/** Ordena por estado y, dentro del mismo estado, por cercanía del evento. */
export function paceSummary(
  metrics: { events: EventSalesPaceRow[] } | undefined,
  limit: number,
  now: number = Date.now()
): PaceSummary {
  const events = (metrics?.events ?? []).filter((event) => !isPastEvent(event.startsAt, now));
  const rows = [...events]
    .sort(
      (a, b) =>
        STATUS_WEIGHT[paceStatus(a)] - STATUS_WEIGHT[paceStatus(b)] ||
        Date.parse(a.startsAt) - Date.parse(b.startsAt)
    )
    .slice(0, limit);

  let critical = 0;
  let attention = 0;
  let onTrack = 0;
  for (const event of events) {
    const status = paceStatus(event);
    if (status === 'critical') critical += 1;
    else if (status === 'attention') attention += 1;
    else onTrack += 1;
  }

  return { rows, critical, attention, onTrack, total: events.length };
}

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export type AlertFilter = 'all' | MetricsAlertSeverity;

const SEVERITY_WEIGHT: Record<MetricsAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function filterAlerts(
  alerts: readonly MetricsAlert[] | undefined,
  filter: AlertFilter,
  limit: number
): MetricsAlert[] {
  const list = alerts ?? [];
  return list
    .filter((alert) => filter === 'all' || alert.severity === filter)
    .sort(
      (a, b) =>
        SEVERITY_WEIGHT[a.severity] - SEVERITY_WEIGHT[b.severity] ||
        Date.parse(b.detectedAt) - Date.parse(a.detectedAt)
    )
    .slice(0, limit);
}

/** Conteo por severidad sobre la lista completa: el contador del panel y las filas no pueden diferir. */
export function countAlerts(
  alerts: readonly MetricsAlert[] | undefined
): Record<MetricsAlertSeverity, number> {
  const counts: Record<MetricsAlertSeverity, number> = { critical: 0, warning: 0, info: 0 };
  for (const alert of alerts ?? []) counts[alert.severity] += 1;
  return counts;
}

// ---------------------------------------------------------------------------
// Actividad reciente
// ---------------------------------------------------------------------------

export type RecentOrder = NonNullable<PlatformOverview['recentOrders']>[number];

export function recentOrders(overview: PlatformOverview | undefined, limit: number): RecentOrder[] {
  return (overview?.recentOrders ?? []).slice(0, limit);
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

export type KpiKey = keyof ExecutiveSummaryMetrics['kpis'];

/** Etiquetas del tablero que mandan sobre las del API (la cuenta de «Ticket promedio» era por boleto, no por orden). */
const KPI_LABEL_OVERRIDES: Partial<Record<KpiKey, string>> = {
  averageTicketPrice: 'Promedio por orden',
};

/** Tooltip de cada indicador: de dónde sale la cifra, sin tecnicismos. */
export const KPI_HELP: Partial<Record<KpiKey, string>> = {
  grossRevenue: 'Todo lo cobrado en órdenes completadas.',
  netRevenue: 'Lo cobrado menos la comisión de la plataforma y los reembolsos.',
  averageTicketPrice:
    'Ingresos entre órdenes completadas del periodo: la misma cuenta de «en promedio» en Reportes, que usa 30 días.',
};

/**
 * Indicadores a pintar. Si el neto sale idéntico al bruto (sin comisión ni reembolsos) se muestra una sola tarjeta
 * de «Ingresos» en vez de dos cifras iguales con el mismo crecimiento.
 */
export function kpiCards(
  kpis: ExecutiveSummaryMetrics['kpis']
): { key: KpiKey; label: string; help?: string }[] {
  const gross = kpis.grossRevenue;
  const net = kpis.netRevenue;
  const merged =
    !!gross &&
    !!net &&
    Math.abs(gross.value - net.value) < 0.005 &&
    Math.abs(gross.previousValue - net.previousValue) < 0.005;
  return KPI_ORDER.filter((key) => kpis[key] && !(merged && key === 'netRevenue')).map((key) => ({
    key,
    label:
      merged && key === 'grossRevenue'
        ? 'Ingresos'
        : (KPI_LABEL_OVERRIDES[key] ?? kpis[key]!.label),
    help: merged && key === 'grossRevenue' ? undefined : KPI_HELP[key],
  }));
}

/** Orden de lectura del tablero: dinero primero, eficiencia después. */
export const KPI_ORDER: readonly KpiKey[] = [
  'grossRevenue',
  'netRevenue',
  'ordersCompleted',
  'ticketsSold',
  'averageTicketPrice',
  // 'conversionRate' no se muestra: el API lo calcula como completadas / (completadas +
  // fallidas), no contra visitas, y el periodo anterior usa una fórmula de relleno.
];
