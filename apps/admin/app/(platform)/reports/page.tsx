'use client';

import { NoAccess } from '@/app/(platform)/events/_ticket/NoAccess';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { TicketButton, formatTicketAmount } from '@boletera/ui';
import { ApiError, adminApi, adminDownload } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { getEgressOverview, type EgressOverviewVenue } from '@/lib/platform-api';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Segment } from '../events/_ticket/controls';
import { buildDashboardRange, type DashboardRangeKey } from '../dashboard/range';
import styles from '../events/_ticket/frame.module.scss';
import rep from './reports.module.scss';
import { channelLabel } from '../events/_ticket/holds';
import { asRecord, formatCount, readNumber, readString } from '../events/_ticket/read';

const PERIOD_WORD = { '7d': '7 días', '30d': '30 días', '90d': '90 días' } as const;

type SalesRow = {
  channel: string;
  orders: number;
  total: number;
};

/** «<1%» en vez de «0%» cuando un canal sí vendió pero pesa poco. */
/** Pesos sin centavos en los totales del reporte: en millones los centavos eran ruido (revisión r15). */
function pesos(value: number): string {
  return formatTicketAmount(Math.round(value)).replace(/\.00(?=\s|$)/, '');
}

function shareLabel(share: number): string {
  return share > 0 && share < 1 ? '<1%' : `${share.toFixed(0)}%`;
}

function countOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const row = asRecord(value);
  return readNumber(row._all) ?? 0;
}

function readSales(payload: unknown): SalesRow[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((item) => {
    const row = asRecord(item);
    const sum = asRecord(row._sum);
    const total = readNumber(sum.totalAmount);
    const channel = readString(row.channel) ?? '—';
    if (total == null) return [];
    return [{ channel, orders: countOf(row._count), total }];
  });
}

const EGRESS_CHIP: Record<string, string> = {
  ok: styles.chipOk,
  warn: styles.chipWarn,
  critical: styles.chipDanger,
  'no-network': styles.chip,
  empty: styles.chip,
};

function failMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.userMessage;
  return 'No se guardó. Revisa la conexión.';
}

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ReportesBody />
      </AdminFrame>
    </Suspense>
  );
}

function ReportesBody() {
  const session = useSession();
  // Periodo elegible y con el mismo corte que el Tablero (días de calendario de México): antes era un «30 días» fijo
  // que no cuadraba con nada (revisión r13).
  // `?periodo=7d|30d|90d` lo manda el tablero («Hoy» cuenta como 7 días, el menor que tiene este reporte).
  const fromUrl = useSearchParams().get('periodo');
  const [period, setPeriod] = useState<Exclude<DashboardRangeKey, 'today'>>(
    fromUrl === '7d' || fromUrl === 'today' ? '7d' : fromUrl === '90d' ? '90d' : '30d'
  );
  const [sales, setSales] = useState<SalesRow[] | null>(null);
  const [salesNote, setSalesNote] = useState<string | null>(null);
  // El corte enseña los canales que más venden (5, o 4 en el teléfono); el resto, al pedirlo.
  const [allChannels, setAllChannels] = useState(false);
  // En el teléfono, 4: la tarjeta cabe en media pantalla y deja ver lo que sigue (capataz 19-12).
  const [channelCap, setChannelCap] = useState(5);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const apply = () => setChannelCap(mq.matches ? 4 : 5);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  const [venues, setVenues] = useState<EgressOverviewVenue[] | null>(null);
  // Los recintos sin pasillos dibujados no tienen nada que calcular: van juntos en un solo aviso, no un renglón vacío cada uno.
  const sinRutas = (venues ?? []).filter(
    (v) => v.seatsWithPath === 0 && v.clearanceMinutes == null
  );
  const conRutas = (venues ?? []).filter(
    (v) => !(v.seatsWithPath === 0 && v.clearanceMinutes == null)
  );
  const [egressNote, setEgressNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [nonce, setNonce] = useState(0);
  const token = session.token;
  const orgId = session.status === 'ready' ? session.orgId : null;
  const canSee = hasCapability(session.role, 'reports.view');
  const canSales =
    session.role === 'PROMOTER' || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';

  useEffect(() => {
    if (!token || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    const bearer = token;
    let alive = true;
    setError(null);
    async function load() {
      let salesRows: SalesRow[] | null = null;
      let salesMessage: string | null = null;
      if (canSales) {
        try {
          const range = buildDashboardRange(period);
          salesRows = readSales(
            await adminApi<unknown>(
              `/admin/reports/sales?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
              bearer
            )
          );
        } catch (cause) {
          salesMessage = failMessage(cause);
        }
      } else {
        salesMessage = 'El corte de venta lo ven promotores y administradores.';
      }
      if (!alive) return;
      // La venta se pinta en cuanto llega; la salida de público (cálculo pesado) entra después, sin frenar la pantalla.
      setSales(salesRows);
      setSalesNote(salesMessage);
      setVenues(null);
      setEgressNote(null);
      setLoading(false);
      try {
        const egressRows = (await getEgressOverview(bearer)).venues;
        if (alive) setVenues(egressRows);
      } catch (cause) {
        if (!alive) return;
        const egressMessage = failMessage(cause);
        if (salesMessage && canSales) throw new Error(salesMessage);
        setEgressNote(egressMessage);
      }
    }
    void load()
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, canSee, canSales, session.status, nonce, period]);

  async function exportSales() {
    if (!token || !orgId || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      // El archivo trae el mismo periodo que la pantalla: sin from/to el API entregaba todo el histórico (59 filas
      // contra «48 órdenes» en pantalla).
      const range = buildDashboardRange(period);
      await adminDownload(
        `/reports/export/sales/${orgId}?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
        token,
        `ventas-${period}.csv`
      );
    } catch (cause) {
      setExportError(failMessage(cause));
    } finally {
      setExporting(false);
    }
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Reportes</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir reportes"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }
  if (loading || !token) {
    return (
      <div className={styles.stack} role="status" aria-busy="true" aria-label="Cargando reportes">
        <h1 className={styles.sectionTitle}>Reportes</h1>
        <div className={styles.skeleton} style={{ height: 48, maxWidth: 320 }} />
        <div className={styles.skeleton} style={{ height: 120 }} />
        <div className={styles.skeleton} style={{ height: 320 }} />
      </div>
    );
  }

  const rows = [...(sales ?? [])].sort((a, b) => b.total - a.total);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const orders = rows.reduce((sum, row) => sum + row.orders, 0);
  const top = rows[0];

  return (
    <section className={styles.page}>
      <header className={styles.pageHead}>
        <div className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Reportes</h1>
        </div>
        {orgId && canSales ? (
          <TicketButton disabled={exporting} onClick={() => void exportSales()}>
            {exporting ? 'Preparando archivo' : 'Exportar ventas (CSV)'}
          </TicketButton>
        ) : null}
      </header>
      {exportError ? (
        <p className={styles.danger} role="alert">
          {exportError}
        </p>
      ) : null}

      {canSales ? (
        <Segment
          label="Periodo"
          value={period}
          options={[
            { value: '7d', label: '7 días' },
            { value: '30d', label: '30 días' },
            { value: '90d', label: '90 días' },
          ]}
          onChange={(next) => setPeriod(next as typeof period)}
        />
      ) : null}
      {sales ? (
        <div className={styles.kpis}>
          <Link href="/dashboard" className={styles.kpi}>
            <p className={styles.kpiLabel}>Venta de {PERIOD_WORD[period]}</p>
            <p className={styles.kpiValue}>{pesos(total)}</p>
          </Link>
          <Link href="/orders" className={styles.kpi}>
            <p className={styles.kpiLabel}>Órdenes</p>
            <p className={styles.kpiValue}>{formatCount(orders)}</p>
            <p className={styles.kpiNote}>
              {orders > 0 ? `Promedio ${pesos(total / orders)}` : 'sin órdenes'}
            </p>
          </Link>
          <Link href="/channels" className={styles.kpi}>
            <p className={styles.kpiLabel}>Canal principal</p>
            <p className={styles.kpiValue}>{top ? channelLabel(top.channel) : '—'}</p>
            <p className={styles.kpiNote}>
              {top && total > 0
                ? `${Math.round((top.total / total) * 100)}% de la venta`
                : 'sin ventas todavía'}
            </p>
          </Link>
        </div>
      ) : null}

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Corte de venta por canal</h2>
          {salesNote ? <p className={styles.tertiary}>{salesNote}</p> : null}
        </div>
        {sales && rows.length === 0 ? (
          <p className={styles.quiet}>
            No hubo órdenes cobradas en los últimos {PERIOD_WORD[period]}.
          </p>
        ) : null}
        {rows.length > 0 ? (
          <div
            className={styles.tableWrap}
            data-scroll-x
            style={{ border: 0, background: 'transparent' }}
          >
            <table className={`${styles.table} ${rep.channelTable}`}>
              <thead>
                <tr>
                  <th scope="col">Canal</th>
                  <th scope="col">Participación</th>
                  <th scope="col" className={styles.num}>
                    Órdenes
                  </th>
                  <th scope="col" className={styles.num}>
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {(allChannels ? rows : rows.slice(0, channelCap)).map((row) => {
                  const share = total > 0 ? (row.total / total) * 100 : 0;
                  return (
                    <tr key={row.channel}>
                      <td>
                        <strong>{channelLabel(row.channel)}</strong>
                      </td>
                      <td style={{ minWidth: 160 }}>
                        <div className={styles.shareCell}>
                          <div className={styles.bar} style={{ flex: 1, height: 6 }}>
                            <div
                              className={styles.barFill}
                              style={{ width: `${Math.max(share, 1)}%` }}
                            />
                          </div>
                          <span className={styles.shareNum}>{shareLabel(share)}</span>
                        </div>
                      </td>
                      <td className={`${styles.num} ${rep.channelOrders}`}>
                        {formatCount(row.orders)}
                        <span className={rep.channelOrdersUnit}>
                          {row.orders === 1 ? ' orden' : ' órdenes'}
                        </span>
                      </td>
                      <td className={styles.num}>
                        <strong>{pesos(row.total)}</strong>
                      </td>
                    </tr>
                  );
                })}
                {/* Los canales que no caben van juntos en un renglón con su suma: así la tabla siempre cuadra con
                    el total de arriba (revisión r11: «faltan $15,160 y 8 órdenes»). Tocarlo los abre. */}
                {!allChannels && rows.length > channelCap
                  ? (() => {
                      const rest = rows.slice(channelCap);
                      const restTotal = rest.reduce((sum, row) => sum + row.total, 0);
                      const restOrders = rest.reduce((sum, row) => sum + row.orders, 0);
                      const share = total > 0 ? (restTotal / total) * 100 : 0;
                      return (
                        <tr>
                          <td>
                            <button
                              type="button"
                              className={rep.channelMore}
                              onClick={() => setAllChannels(true)}
                            >
                              Otros {rest.length} {rest.length === 1 ? 'canal' : 'canales'} ›
                            </button>
                          </td>
                          <td style={{ minWidth: 160 }}>
                            <div className={styles.shareCell}>
                              <div className={styles.bar} style={{ flex: 1, height: 6 }}>
                                <div
                                  className={styles.barFill}
                                  style={{ width: `${Math.max(share, 1)}%` }}
                                />
                              </div>
                              <span className={styles.shareNum}>{shareLabel(share)}</span>
                            </div>
                          </td>
                          <td className={`${styles.num} ${rep.channelOrders}`}>
                            {formatCount(restOrders)}
                            <span className={rep.channelOrdersUnit}>
                              {restOrders === 1 ? ' orden' : ' órdenes'}
                            </span>
                          </td>
                          <td className={styles.num}>
                            <strong>{pesos(restTotal)}</strong>
                          </td>
                        </tr>
                      );
                    })()
                  : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Salida de público por recinto</h2>
          <Link href="/reports/egress" className={styles.panelLink}>
            Ver detalle
          </Link>
        </div>
        {egressNote ? <p className={styles.tertiary}>{egressNote}</p> : null}
        {!venues && !egressNote ? (
          <div role="status" aria-label="Calculando salida de público">
            <div className={styles.skeleton} style={{ height: 56, marginBottom: 8 }} />
            <div className={styles.skeleton} style={{ height: 56, marginBottom: 8 }} />
            <div className={styles.skeleton} style={{ height: 56 }} />
          </div>
        ) : null}
        {venues && venues.length === 0 ? (
          <p className={styles.quiet}>Ningún recinto tiene plano con rutas de salida todavía.</p>
        ) : null}
        {sinRutas.length > 0 ? (
          // Black Ticket dibuja pasillos y escaleras junto con el plano: el aviso dice quién lo resuelve y no manda
          // al organizador a una pantalla donde no puede hacerlo (revisión r15).
          <p className={styles.quiet}>
            {sinRutas.length === 1
              ? 'Un recinto aún no tiene'
              : `${sinRutas.length} recintos aún no tienen`}{' '}
            pasillos y escaleras en su plano: {sinRutas.map((v) => v.venueName).join(', ')}. Black
            Ticket los dibuja con el plano; cuando estén, aquí verás su tiempo de salida.
          </p>
        ) : null}
        {conRutas.length > 0 ? (
          <div
            className={styles.tableWrap}
            data-scroll-x
            style={{ border: 0, background: 'transparent' }}
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Recinto</th>
                  <th scope="col" className={styles.num}>
                    Secciones
                  </th>
                  <th scope="col" className={styles.num}>
                    Butacas con ruta
                  </th>
                  <th scope="col" className={styles.num}>
                    Desalojo
                  </th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {conRutas.map((venue) => (
                  <tr key={venue.venueId}>
                    <td>
                      <strong>{venue.venueName}</strong>
                    </td>
                    <td className={styles.num}>{formatCount(venue.sections)}</td>
                    <td className={styles.num}>
                      {formatCount(venue.seatsWithPath)}
                      {venue.seatsWithoutPath > 0 ? (
                        <span className={styles.rowMeta}>
                          {' '}
                          · {formatCount(venue.seatsWithoutPath)} sin ruta
                        </span>
                      ) : null}
                    </td>
                    <td className={styles.num}>
                      {venue.clearanceMinutes == null
                        ? '—'
                        : `${venue.clearanceMinutes.toLocaleString('es-MX', { maximumFractionDigits: 1 })} min`}
                    </td>
                    <td>
                      <span className={EGRESS_CHIP[venue.status] ?? styles.chip}>
                        {venue.statusReason}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
