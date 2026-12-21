'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { MetricsAlert } from '@boletera/shared';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { AnonymousView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Segment } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import {
  alertHref,
  channelLabel,
  describeDelta,
  eventDayLabel,
  formatCount,
  formatKpiShort,
  formatKpiValue,
  formatMxn,
  formatPercentPoints,
  formatRelative,
  formatSignedPercent,
  orderStatusLabel,
  type DeltaView,
} from './format';
import {
  buildDashboardRange,
  RANGE_SEGMENTS,
  type DashboardRange,
  type DashboardRangeKey,
} from './range';
import {
  METRIC_META,
  METRIC_SEGMENTS,
  channelRows,
  countAlerts,
  filterAlerts,
  kpiCards,
  metricFormatter,
  paceDeviation,
  paceStatus,
  paceSummary,
  recentOrders,
  seriesDeltaPercent,
  type AlertFilter,
  type DashboardMetric,
} from './_lib/derive';
import { useDashboardData, type DashboardData } from './_lib/use-dashboard-data';
import own from './dashboard.module.scss';

const RANGE_OPTIONS = RANGE_SEGMENTS.map((option) => ({
  value: option.value,
  label: option.label,
}));

const ALERT_FILTERS: { value: AlertFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'critical', label: 'Críticas' },
  { value: 'warning', label: 'Atención' },
  { value: 'info', label: 'Avisos' },
];

const CHANNEL_COLORS = ['#FFFFFF', '#A8A29A', '#77777D', '#4A4A50', '#34343A'];

/** 403 = el rol no puede leer esa fuente: se oculta la pieza, no se muestra un error. */
/** A qué pantalla puede entrar cada rol: finanzas, por ejemplo, ve el tablero pero no eventos ni órdenes. */
function canVisit(role: string | null | undefined, href: string): boolean {
  if (href.startsWith('/events')) return hasCapability(role, 'events.view');
  if (href.startsWith('/orders')) return hasCapability(role, 'orders.view');
  if (href.startsWith('/reports')) return hasCapability(role, 'reports.view');
  return true;
}

/** Enlace que solo es enlace si el rol puede abrir el destino; si no, queda como texto (nada de callejones). */
function Open({
  href,
  role,
  className,
  title,
  children,
}: {
  href: string;
  role: string | null | undefined;
  className?: string;
  title?: string;
  children: React.ReactNode;
}) {
  if (!canVisit(role, href)) {
    return (
      <div className={className} title={title}>
        {children}
      </div>
    );
  }
  return (
    <Link href={href} className={className} title={title}>
      {children}
    </Link>
  );
}

function isForbidden(error: unknown): boolean {
  const status = (error as { status?: number | null } | null)?.status;
  if (status === 403) return true;
  return error instanceof Error && /forbidden/i.test(error.message);
}

function failText(error: unknown): string {
  if (error instanceof ApiError) return error.userMessage;
  return 'No se pudo cargar. Intenta de nuevo en un momento.';
}

function alertActionLabel(alert: MetricsAlert): string {
  if (alert.entityType === 'event') return 'Abrir evento';
  if (alert.entityType === 'order' || alert.domain === 'orders') return 'Ver órdenes';
  if (alert.domain === 'fraud') return 'Revisar fraude';
  if (alert.domain === 'campaigns') return 'Abrir campañas';
  return 'Revisar';
}

function alertActionHref(alert: MetricsAlert): string {
  return (
    alertHref(alert.entityType, alert.entityId) ??
    (alert.domain === 'fraud'
      ? '/fraud'
      : alert.domain === 'campaigns'
        ? '/campaigns'
        : alert.domain === 'orders'
          ? '/orders'
          : '/events')
  );
}

/** Variación contra el periodo previo: porcentaje con color, o «Sin base previa» atenuado. */
function DeltaText({ delta, suffix }: { delta: DeltaView; suffix?: string }) {
  if (delta.kind === 'none') return <span className={own.noBase}>{delta.text}</span>;
  const tone = delta.kind === 'up' ? styles.up : delta.kind === 'down' ? styles.down : own.noBase;
  return (
    <>
      <span className={tone}>{delta.text}</span>
      {/* El espacio va fuera: si no cabe, «antes …» baja entero y sin sangría. */}
      {suffix ? ' ' : null}
      {suffix ? <span style={{ whiteSpace: 'nowrap', marginLeft: 0 }}>{suffix}</span> : null}
    </>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <TableroBody />
      </AdminFrame>
    </Suspense>
  );
}

function TableroBody() {
  const session = useSession();
  const canSee = hasCapability(session.role, 'dashboard.view');

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status === 'loading') {
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando inicio">
        <div className={styles.skeleton} style={{ height: 48, maxWidth: 320 }} />
        <div className={styles.skeleton} style={{ height: 120 }} />
        <div className={styles.skeleton} style={{ height: 340 }} />
      </div>
    );
  }
  if (!canSee) {
    return (
      <section className={styles.empty}>
        <h1 className={styles.emptyTitle}>Tu rol no incluye el tablero</h1>
        <p className={styles.quiet}>Abre una de las secciones del menú para empezar.</p>
      </section>
    );
  }
  return (
    <TableroDatos
      canChannels={hasCapability(session.role, 'marketing.manage')}
      canCreate={hasCapability(session.role, 'events.manage')}
    />
  );
}

function TableroDatos({ canChannels, canCreate }: { canChannels: boolean; canCreate: boolean }) {
  // El periodo vive en la URL (`?periodo=30d`): recargar o volver atrás no lo pierde, y quien enlaza al tablero
  // (el «Exportar» del encabezado) puede llevarse el mismo periodo.
  const router = useRouter();
  const params = useSearchParams();
  const fromUrl = params.get('periodo');
  const [rangeKey, setRangeKeyState] = useState<DashboardRangeKey>(
    ['today', '7d', '30d', '90d'].includes(fromUrl ?? '') ? (fromUrl as DashboardRangeKey) : '7d'
  );
  const setRangeKey = (next: DashboardRangeKey) => {
    setRangeKeyState(next);
    router.replace(next === '7d' ? '/dashboard' : `/dashboard?periodo=${next}`, { scroll: false });
  };
  const [metric, setMetric] = useState<DashboardMetric>('revenue');
  const range = useMemo(() => buildDashboardRange(rangeKey), [rangeKey]);
  const data = useDashboardData(range, metric);
  const failures = data.failures.filter((failure) => !isForbidden(failure.error));

  return (
    <section className={own.page}>
      <header className={own.head}>
        <div className={styles.sectionHead} style={{ marginBottom: 0 }}>
          <h1 className={styles.sectionTitle}>Tablero</h1>
          <p className={styles.quiet}>{range.label}</p>
        </div>
        <div className={own.toolbar}>
          <Segment
            label="Periodo"
            value={range.key}
            options={RANGE_OPTIONS}
            onChange={setRangeKey}
          />
          <button
            type="button"
            className={own.ghostBtn}
            data-refresh
            disabled={data.isRefreshing}
            onClick={data.refetchAll}
          >
            {data.isRefreshing ? 'Actualizando' : 'Actualizar'}
          </button>
          {canCreate ? (
            <Link href="/events/new" className={styles.goldLink}>
              Crear evento
            </Link>
          ) : null}
        </div>
      </header>

      {failures.length > 0 ? (
        <div className={own.failures} role="alert">
          {failures.map((failure) => (
            <p key={failure.source} className={styles.quiet}>
              <strong className={styles.danger}>{failure.source}:</strong> {failText(failure.error)}
            </p>
          ))}
          <button type="button" className={own.ghostBtn} onClick={data.refetchAll}>
            Reintentar
          </button>
        </div>
      ) : null}

      <Indicadores data={data} range={range} withProjection={canChannels} />

      {/* Lo urgente primero: las alertas críticas quedaban al final de casi 5,000 px en el teléfono (revisión r9). */}
      <div className={styles.panel} id="alertas">
        <Alertas data={data} />
      </div>

      <div className={styles.split}>
        <div className={`${styles.panel} ${styles.splitWide} ${own.chartPanel}`}>
          <Serie data={data} range={range} metric={metric} onMetric={setMetric} />
        </div>
        <div className={styles.splitNarrow}>
          {canChannels ? <Canales data={data} /> : <Proyeccion data={data} />}
        </div>
      </div>

      <div className={styles.split}>
        <div className={`${styles.panel} ${styles.splitWide}`}>
          <Ritmo data={data} />
        </div>
        {/* Sin permiso para ver órdenes el panel no se pinta: un recuadro que solo dice «no disponible» es relleno. */}
        {!data.overview.data && !data.overview.isPending ? null : (
          <div className={`${styles.panel} ${styles.splitNarrow}`}>
            <Actividad data={data} />
          </div>
        )}
      </div>
    </section>
  );
}

function Indicadores({
  data,
  range,
  withProjection,
}: {
  data: DashboardData;
  range: DashboardRange;
  withProjection: boolean;
}) {
  const { role } = useSession();
  const kpis = data.executive.data?.kpis;
  if (!kpis) {
    if (!data.executive.isPending) return null;
    // Esqueleto con la misma forma que las cifras: al llegar los datos nada se mueve (capataz, salto de diseño).
    return (
      <>
        <div className={styles.kpis} role="group" aria-label="Cargando cifras" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${styles.kpi} ${styles.skeleton}`} aria-hidden="true">
              <p className={styles.kpiLabel}>&nbsp;</p>
              <p className={styles.kpiValue}>&nbsp;</p>
              <p className={styles.kpiNote}>&nbsp;</p>
            </div>
          ))}
        </div>
        {/* Sin renglón secundario de espera: el tablero ya no lo trae y al quitarlo todo brincaba (CLS, capataz 19-12). */}
      </>
    );
  }
  // Todos los indicadores van como tarjetas iguales: el quinto suelto debajo, sin tarjeta, parecía un error.
  const primary = kpiCards(kpis);
  const secondary: typeof primary = [];
  return (
    <>
      <div
        className={
          primary.length === 5 ? `${styles.kpis} ${styles.kpisFive} ${own.kpisRow}` : styles.kpis
        }
        role="group"
        aria-label="Indicadores del periodo"
      >
        {primary.map(({ key, label, help }) => {
          const kpi = kpis[key]!;
          const delta = describeDelta(kpi.deltaPercent, kpi.previousValue);
          return (
            <Open
              key={key}
              role={role}
              href={/order/i.test(key) ? '/orders' : /ticket/i.test(key) ? '/events' : '/reports'}
              className={`${styles.kpi} ${own.kpiTight}`}
              title={help}
            >
              <p className={styles.kpiLabel}>{label}</p>
              <p className={styles.kpiValue}>{formatKpiValue(kpi)}</p>
              {/* El delta con la cifra de antes, no «vs. 7 días previos» cinco veces (revisión r14: se partía en dos
                  renglones y un −99.9 % sin la base no decía nada). El periodo ya lo dice el subtítulo. */}
              <p className={styles.kpiNote} title={range.comparisonLabel}>
                <DeltaText
                  delta={delta}
                  suffix={
                    delta.kind === 'none'
                      ? undefined
                      : `antes\u00a0${formatKpiShort(kpi.unit, kpi.previousValue)}`
                  }
                />
              </p>
            </Open>
          );
        })}
      </div>
      {secondary.length > 0 || withProjection ? (
        <div className={styles.kpisSecondary}>
          {secondary.map(({ key, label }) => {
            const kpi = kpis[key]!;
            return (
              <div key={key} className={styles.kpiSmall}>
                <p className={styles.kpiLabel}>{label}</p>
                <p className={styles.kpiSmallValue}>{formatKpiValue(kpi)}</p>
              </div>
            );
          })}
          {withProjection ? <ProyeccionInline data={data} /> : null}
        </div>
      ) : null}
    </>
  );
}

/** Cierre estimado como cifras secundarias, sin tarjeta. */
function ProyeccionInline({ data }: { data: DashboardData }) {
  const projection = data.executive.data?.projection;
  if (!projection || !projectionOpen(projection)) return null;
  return (
    <>
      <div className={styles.kpiSmall}>
        <p className={styles.kpiLabel}>Cierre estimado</p>
        <p className={styles.kpiSmallValue}>{formatMxn(projection.projectedGrossRevenue)}</p>
      </div>
      <div className={styles.kpiSmall}>
        <p className={styles.kpiLabel}>Boletos estimados</p>
        <p className={styles.kpiSmallValue}>{formatCount(projection.projectedTicketsSold)}</p>
      </div>
    </>
  );
}

/**
 * El cierre estimado solo tiene sentido con el periodo aún abierto; con el
 * periodo completo el API divide entre un avance > 100 % y la estimación
 * queda por debajo de lo ya vendido.
 */
function projectionOpen(projection: { daysElapsed: number; daysInPeriod: number }): boolean {
  return projection.daysInPeriod > 0 && projection.daysElapsed < projection.daysInPeriod;
}

function Proyeccion({ data }: { data: DashboardData }) {
  const projection = data.executive.data?.projection;
  if (!projection || !projectionOpen(projection)) return null;
  const coherent = projection.daysInPeriod > 0 && projection.daysElapsed <= projection.daysInPeriod;
  const pace = coherent ? (projection.daysElapsed / projection.daysInPeriod) * 100 : null;
  return (
    <div className={styles.panel}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>Cierre estimado del periodo</h2>
      </div>
      <div className={own.projection}>
        <div>
          <p className={styles.kpiLabel}>Ingreso</p>
          <p className={own.projFigure}>{formatMxn(projection.projectedGrossRevenue)}</p>
        </div>
        <div>
          <p className={styles.kpiLabel}>Boletos</p>
          <p className={own.projFigure}>{formatCount(projection.projectedTicketsSold)}</p>
        </div>
      </div>
      {pace != null ? (
        <div className={own.projPace}>
          <div className={styles.bar}>
            <div className={styles.barFill} style={{ width: `${pace}%` }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Serie({
  data,
  range,
  metric,
  onMetric,
}: {
  data: DashboardData;
  range: DashboardRange;
  metric: DashboardMetric;
  onMetric: (next: DashboardMetric) => void;
}) {
  const meta = METRIC_META[metric];
  const format = metricFormatter(metric);
  const { chartData, comparisonData, stats, comparisonStats } = data;
  const loading = data.chartQuery.isPending && chartData.length === 0;
  const delta = describeDelta(
    seriesDeltaPercent(stats.total, comparisonStats.total),
    comparisonStats.total
  );
  // La escala solo con las barras que se dibujan: el periodo previo puede traer un corte de más y aplastaba todo.
  const max = Math.max(
    1,
    ...chartData.map((d) => d.value),
    ...comparisonData.slice(0, chartData.length).map((d) => d.value)
  );
  // Tocar una barra dice su cifra (revisión r13: «no hay valores ni toque para ver cifra»). Sin tocar, el último corte.
  const [picked, setPicked] = useState<number | null>(null);
  const pickedIndex = picked !== null && picked < chartData.length ? picked : chartData.length - 1;
  const pickedDatum = chartData[pickedIndex];

  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>
            {meta.label} por {range.granularity === 'hour' ? 'hora' : 'día'}
          </h2>
          {chartData.length > 0 ? (
            <p className={styles.kpiNote} style={{ marginTop: 4 }}>
              <span>
                Total <strong className={own.strong}>{format(stats.total)}</strong>
              </span>
              <DeltaText
                delta={delta}
                suffix={delta.kind === 'none' ? undefined : range.comparisonLabel}
              />
            </p>
          ) : null}
        </div>
        <Segment
          label="Métrica"
          value={metric}
          options={[...METRIC_SEGMENTS]}
          onChange={onMetric}
        />
      </div>
      {data.chartQuery.error && chartData.length === 0 && !isForbidden(data.chartQuery.error) ? (
        <p className={styles.danger} role="alert">
          {failText(data.chartQuery.error)}
        </p>
      ) : loading ? (
        <div className={styles.skeleton} style={{ height: 260 }} aria-label="Cargando gráfica" />
      ) : chartData.length === 0 ? (
        <p className={styles.quiet}>Aún no hay {meta.noun} en este periodo.</p>
      ) : (
        <>
          {pickedDatum ? (
            <p className={own.pickedValue} aria-live="polite">
              <span>{pickedDatum.label}</span>
              <strong>{format(pickedDatum.value)}</strong>
              <span className={own.pickedPrev}>
                antes {format(comparisonData[pickedIndex]?.value ?? 0)}
              </span>
            </p>
          ) : null}
          <div className={own.legend}>
            <span>
              <span className={own.swatchNow} aria-hidden="true" />
              Este periodo
            </span>
            <span>
              <span className={own.swatchPrev} aria-hidden="true" />
              {range.comparisonShortLabel}
            </span>
          </div>
          <div
            className={own.bars}
            role="img"
            aria-label={`${meta.label}: total ${format(stats.total)} en ${chartData.length} cortes`}
          >
            {chartData.map((datum, index) => {
              const prev = comparisonData[index]?.value ?? 0;
              return (
                <button
                  type="button"
                  key={`${datum.label}-${index}`}
                  className={own.barCol}
                  data-picked={index === pickedIndex ? 'true' : undefined}
                  aria-label={`${datum.label}: ${format(datum.value)}, antes ${format(prev)}`}
                  onClick={() => setPicked(index)}
                >
                  <div className={own.barPair}>
                    <span className={own.barPrev} style={{ height: `${(prev / max) * 100}%` }} />
                    <span
                      className={own.barNow}
                      style={{ height: `${(datum.value / max) * 100}%` }}
                    />
                  </div>
                  <span
                    className={own.barLabel}
                    data-telefono={index % Math.ceil(chartData.length / 4) === 0 ? 'si' : 'no'}
                  >
                    <span className={own.barText}>
                      {chartData.length > 12 && index % Math.ceil(chartData.length / 8) !== 0
                        ? ''
                        : datum.label}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

function Canales({ data }: { data: DashboardData }) {
  const breakdown = data.executive.data?.revenueByChannel;
  const channels = channelRows(breakdown);
  return (
    <div className={styles.panel}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>Por canal</h2>
        <Link href="/channels" className={styles.panelLink}>
          Configurar
        </Link>
      </div>
      {data.executive.isPending && !breakdown ? (
        <div className={styles.skeleton} style={{ height: 120 }} aria-label="Cargando canales" />
      ) : channels.length === 0 ? (
        <p className={styles.quiet}>Sin ventas por canal en este periodo.</p>
      ) : (
        <ul className={own.channels}>
          {channels.slice(0, 5).map((channel, index) => (
            <li key={channel.key} className={own.channel}>
              <div className={own.channelHead}>
                <span>{channel.label}</span>
                <span className={own.channelNum}>
                  {formatMxn(channel.revenue)} · {formatPercentPoints(channel.percent)}
                </span>
              </div>
              <div className={styles.bar}>
                <div
                  className={styles.barFill}
                  style={{
                    width: `${Math.max(channel.percent, 2)}%`,
                    background: CHANNEL_COLORS[index % CHANNEL_COLORS.length],
                  }}
                />
              </div>
            </li>
          ))}
          {channels.length > 5 ? (
            <li className={own.channelMore}>
              <span>Otros {channels.length - 5}</span>
              <span className={own.channelNum}>
                {formatMxn(channels.slice(5).reduce((sum, row) => sum + row.revenue, 0))}
              </span>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

/** Renglones de alerta visibles antes de «Ver las N alertas» (computadora y teléfono): lo demás, a un toque. */
const VISIBLE_ALERT_ROWS = 3;

type AlertGroup = {
  key: string;
  title: string;
  severity: MetricsAlert['severity'];
  tip: string;
  items: MetricsAlert[];
};

const SEVERITY_RANK: Record<MetricsAlert['severity'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/** Agrupa por tipo («Ritmo de venta bajo», «Inventario bajo»…): la parte del título antes de « — ». */
function groupAlerts(alerts: MetricsAlert[]): AlertGroup[] {
  const groups = new Map<string, AlertGroup>();
  for (const alert of alerts) {
    const key = alert.title.split(' — ')[0] ?? alert.title;
    const group = groups.get(key) ?? {
      key,
      title: key,
      severity: alert.severity,
      tip: alert.suggestedAction,
      items: [],
    };
    if (SEVERITY_RANK[alert.severity] < SEVERITY_RANK[group.severity])
      group.severity = alert.severity;
    group.items.push(alert);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  for (const group of list) {
    group.items.sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity]);
  }
  return list.sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity]);
}

/** «El evento va 90% por debajo del ritmo esperado.» → «90% por debajo del ritmo esperado». */
function alertDatum(alert: MetricsAlert): string {
  const text = alert.explanation.replace(/^El evento va /, '').replace(/\.$/, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function alertShortAction(alert: MetricsAlert): string {
  if (alert.entityType === 'event') return 'Abrir';
  if (alert.entityType === 'order' || alert.domain === 'orders') return 'Ver';
  return 'Revisar';
}

function Alertas({ data }: { data: DashboardData }) {
  const { role } = useSession();
  const [filter, setFilter] = useState<AlertFilter>('all');
  // Se enseñan los primeros renglones; el resto, a un toque.
  const [all, setAll] = useState(false);
  const payload = data.alerts.data;
  const alerts = useMemo(
    () => filterAlerts(payload?.alerts, filter, 50),
    [payload?.alerts, filter]
  );
  // Se cuenta sobre la misma lista que se muestra, no sobre un total aparte del API (daba «5 críticas» con 6 filas).
  const counts = useMemo(() => (payload ? countAlerts(payload.alerts) : null), [payload]);
  // Los renglones visibles se recortan antes de agrupar: el título del grupo cuenta todas las de su tipo.
  const groups = useMemo(() => {
    const full = groupAlerts(alerts);
    if (all) return full.map((group) => ({ ...group, total: group.items.length }));
    let left = VISIBLE_ALERT_ROWS;
    const shown: (AlertGroup & { total: number })[] = [];
    for (const group of full) {
      if (left <= 0) break;
      shown.push({ ...group, items: group.items.slice(0, left), total: group.items.length });
      left -= group.items.length;
    }
    return shown;
  }, [alerts, all]);
  if (payload && payload.alerts.length === 0) {
    return (
      <div className={styles.panelHead} style={{ marginBottom: 0 }}>
        <h2 className={styles.panelTitle}>Alertas</h2>
        <span className={styles.chipOk}>Todo en orden</span>
      </div>
    );
  }
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>Alertas</h2>
          {counts ? (
            <p className={styles.kpiNote} style={{ marginTop: 4 }}>
              <span className={counts.critical > 0 ? styles.chipDanger : styles.chip}>
                {formatCount(counts.critical)} críticas
              </span>
              <span className={counts.warning > 0 ? styles.chipWarn : styles.chip}>
                {formatCount(counts.warning)} de atención
              </span>
            </p>
          ) : null}
        </div>
        <Segment label="Severidad" value={filter} options={ALERT_FILTERS} onChange={setFilter} />
      </div>
      {data.alerts.isPending && !payload ? (
        <div className={styles.skeleton} style={{ height: 120 }} aria-label="Cargando alertas" />
      ) : null}
      {!payload && !data.alerts.isPending ? (
        <p className={styles.quiet}>Las alertas no están disponibles para tu rol.</p>
      ) : null}
      {payload && alerts.length === 0 ? (
        <p className={styles.quiet}>
          {filter === 'all'
            ? 'Todo en orden: sin alertas en este periodo.'
            : 'Nada con esa severidad.'}
        </p>
      ) : null}
      {alerts.length > 0 ? (
        <div className={own.alertGroups}>
          {groups.map((group) => (
            <section key={group.key} className={own.alertGroup} aria-label={group.title}>
              <div className={own.alertGroupHead}>
                <span
                  className={
                    group.severity === 'critical'
                      ? own.dotCritical
                      : group.severity === 'warning'
                        ? own.dotWarn
                        : own.dotInfo
                  }
                  aria-hidden="true"
                />
                <h3 className={own.alertGroupTitle}>{group.title}</h3>
                <span className={own.alertGroupCount}>
                  {formatCount(group.total)} {group.total === 1 ? 'alerta' : 'alertas'}
                </span>
                {group.tip ? <p className={own.alertTip}>{group.tip}</p> : null}
              </div>
              <ul className={own.alertRows}>
                {group.items.map((alert) => (
                  <li key={alert.id} className={own.alertRow}>
                    <div className={own.alertRowMain}>
                      <strong className={own.alertRowName}>
                        {alert.entityLabel ?? alert.title.split(' — ')[1] ?? alert.title}
                      </strong>
                      <span className={own.alertRowDatum}>{alertDatum(alert)}</span>
                    </div>
                    {canVisit(role, alertActionHref(alert)) ? (
                      <Link
                        href={alertActionHref(alert)}
                        className={own.alertRowAction}
                        aria-label={`${alertActionLabel(alert)}: ${alert.entityLabel ?? alert.title}`}
                      >
                        {alertShortAction(alert)}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
      {alerts.length > VISIBLE_ALERT_ROWS && !all ? (
        <button type="button" className={own.moreAlerts} onClick={() => setAll(true)}>
          Ver las {formatCount(alerts.length)} alertas
        </button>
      ) : null}
    </>
  );
}

function Ritmo({ data }: { data: DashboardData }) {
  const { role } = useSession();
  const payload = data.salesPace.data;
  const summary = paceSummary(payload, 6);
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>Ritmo de venta por evento</h2>
          {payload && summary.total > 0 ? (
            <p className={styles.quiet} style={{ marginTop: 4 }}>
              {summary.rows.length < summary.total
                ? // Sin cifra: el teléfono enseña menos renglones que la computadora y «Los 6» no cuadraba (revisión r13).
                  `Los más urgentes de ${formatCount(summary.total)} eventos por venir`
                : `${formatCount(summary.total)} ${summary.total === 1 ? 'evento por venir' : 'eventos por venir'}`}
            </p>
          ) : null}
        </div>
        {canVisit(role, '/events') ? (
          <Link href="/events" className={styles.panelLink}>
            Ver eventos
          </Link>
        ) : null}
      </div>
      {data.salesPace.isPending && !payload ? (
        <div className={styles.skeleton} style={{ height: 440 }} aria-label="Cargando ritmo" />
      ) : null}
      {payload && summary.rows.length === 0 ? (
        <p className={styles.quiet}>No hay eventos próximos en este periodo.</p>
      ) : null}
      {summary.rows.length > 0 ? (
        <div className={own.paceTable} role="list">
          <div className={own.paceHead}>
            <span>EVENTO</span>
            <span>VENDIDO</span>
            <span className={own.right}>ESTADO</span>
          </div>
          {summary.rows.map((row) => {
            const pct = Math.min(100, Math.max(0, row.occupancyPercent));
            const status = paceStatus(row);
            const deviation = paceDeviation(row);
            return (
              <div key={row.eventId} role="listitem" className={own.paceItem}>
                <Open href={`/events/${row.eventId}`} role={role} className={own.paceRow}>
                  <span className={own.paceMain}>
                    <span className={styles.rowTitle}>{row.title}</span>
                    <span className={styles.rowMeta}>
                      {eventDayLabel(row.startsAt, row.status)}
                    </span>
                  </span>
                  <span className={own.paceBar}>
                    <span className={styles.bar} style={{ flex: 1, height: 6 }}>
                      <span
                        className={styles.barFill}
                        style={{ display: 'block', width: `${pct}%` }}
                      />
                    </span>
                    <span className={own.paceNum}>
                      {formatCount(row.ticketsSold)} / {formatCount(row.totalCapacity)}
                    </span>
                  </span>
                  <span className={own.paceState}>
                    {/* Solo se marca lo que va atrasado (el mismo criterio que el contador); la desviación va siempre. */}
                    {status !== 'ok' ? (
                      <span className={status === 'critical' ? styles.chipDanger : styles.chipWarn}>
                        {status === 'critical' ? 'Crítico' : 'Atención'}
                      </span>
                    ) : null}
                    <span className={own.paceDev}>
                      {formatSignedPercent(deviation / 100, 0)} vs ritmo
                    </span>
                  </span>
                </Open>
              </div>
            );
          })}
        </div>
      ) : null}
      {summary.total > 2 && canVisit(role, '/events') ? (
        <Link
          href="/events"
          className={`${styles.panelLink} ${own.paceMore}`}
          data-desktop={summary.total > summary.rows.length ? 'show' : 'hide'}
        >
          Ver los {formatCount(summary.total)} eventos
        </Link>
      ) : null}
    </>
  );
}

function Actividad({ data }: { data: DashboardData }) {
  const { role } = useSession();
  const overview = data.overview.data;
  const orders = recentOrders(overview, 7);
  if (!overview && !data.overview.isPending) {
    return (
      <>
        <h2 className={styles.panelTitle}>Órdenes recientes</h2>
        <p className={styles.quiet}>El detalle de órdenes no está disponible para tu rol.</p>
      </>
    );
  }
  return (
    <>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>Órdenes recientes</h2>
        {canVisit(role, '/orders') ? (
          <Link href="/orders" className={styles.panelLink}>
            Ver órdenes
          </Link>
        ) : null}
      </div>
      {data.overview.isPending && !overview ? (
        <div className={styles.skeleton} style={{ height: 200 }} aria-label="Cargando órdenes" />
      ) : null}
      {overview && orders.length === 0 ? (
        <p className={styles.quiet}>Todavía no hay órdenes.</p>
      ) : null}
      {orders.length > 0 ? (
        <ul className={own.activity}>
          {orders.map((order) => (
            <li key={order.publicId} className={own.activityRow}>
              <span className={own.activityMain}>
                <span className={own.activityTitle}>{order.eventTitle || 'Evento'}</span>
                <span className={styles.rowMeta}>
                  {channelLabel(order.channel || 'WEB')} · {orderStatusLabel(order.status)} ·{' '}
                  {formatRelative(order.createdAt)}
                </span>
              </span>
              <span
                className={
                  order.status === 'REFUNDED' || order.status === 'CANCELLED'
                    ? `${own.activityAmount} ${own.refunded}`
                    : own.activityAmount
                }
              >
                {formatMxn(Number(order.totalAmount))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
