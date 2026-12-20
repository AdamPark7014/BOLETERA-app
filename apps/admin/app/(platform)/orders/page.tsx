'use client';

/**
 * Lista de órdenes — la herramienta de soporte.
 *
 * Búsqueda, canal y estado se resuelven en el servidor (`GET /admin/orders`
 * acepta search/status/channel/cursor), así el filtro recorre todo el histórico
 * y «Cargar más» trae la página siguiente por cursor. El folio exacto además
 * puede abrirse directo (`GET /admin/orders/:id` acepta `publicId`).
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Field, TicketButton, TicketSkeleton } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { SheetSelect } from '../events/_ticket/controls';
import { SortTh, useSort } from '../events/_ticket/SortHeader';
import styles from '../events/_ticket/frame.module.scss';
import { formatCount, formatWhen } from '../events/_ticket/read';
import bt from './_bt/bt.module.scss';
import { channelWord, readOrderRows, type OrderListRow } from './_bt/read';
import { formatMoney } from './_ui/format';
import { orderStatusMeta } from './_ui/orderModel';

/** Órdenes que exigen intervención humana, no solo lectura. */
const NEEDS_ACTION = new Set(['PENDING_REFUND', 'FAILED']);

const FOLIO_RE = /^[A-Za-z0-9-]{4,}$/;

export default function OrdersPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <OrdenesBody />
      </AdminFrame>
    </Suspense>
  );
}

const PAGE = 50;

const STATUS_VALUES = [
  'COMPLETED',
  'PENDING',
  'PENDING_REFUND',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CANCELLED',
  'FAILED',
] as const;

const CHANNEL_VALUES = [
  'WEB',
  'MOBILE',
  'TAQUILLA',
  'PROMOTER',
  'COURTESY',
  'CORPORATE',
  'RESALE',
  'AFFILIATE',
  'INVITATION',
  'VIP',
  'PHONE',
  'ADMIN',
  'API',
] as const;

const SORT_READ = {
  fecha: (o: OrderListRow) => o.createdAt,
  evento: (o: OrderListRow) => o.eventTitle,
  comprador: (o: OrderListRow) => o.buyerName || o.buyerEmail,
  total: (o: OrderListRow) => o.amount,
};

export type OrderFilters = { q: string; channel: string; status: string };

function OrdenesBody() {
  const session = useSession();
  const [rows, setRows] = useState<OrderListRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const [filters, setFilters] = useState<OrderFilters>({ q: '', channel: 'ALL', status: 'ALL' });
  const [query, setQuery] = useState('');
  const token = session.token;
  const canSee = hasCapability(session.role, 'orders.view');
  // Abierta desde un evento («Órdenes» en su menú): solo las de ese evento.
  const eventId = useSearchParams().get('evento');

  // La búsqueda espera a que se deje de escribir: una petición por intención, no por tecla.
  useEffect(() => {
    const id = window.setTimeout(() => setQuery(filters.q.trim()), 300);
    return () => window.clearTimeout(id);
  }, [filters.q]);

  const buildPath = useCallback(
    (after: string | null) => {
      const params = new URLSearchParams({ limit: String(PAGE) });
      if (eventId) params.set('eventId', eventId);
      if (query.length >= 2) params.set('search', query);
      if (filters.status !== 'ALL') params.set('status', filters.status);
      if (filters.channel !== 'ALL') params.set('channel', filters.channel);
      if (after) params.set('cursor', after);
      return `/admin/orders?${params.toString()}`;
    },
    [eventId, query, filters.status, filters.channel]
  );

  useEffect(() => {
    if (!token || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setError(null);
    setLoading(true);
    adminApi<unknown>(buildPath(null), token)
      .then((payload) => {
        if (!alive) return;
        const page = readOrderRows(payload);
        setRows(page.rows);
        setTotal(page.total);
        setCursor(page.hasMore ? page.nextCursor : null);
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, canSee, session.status, nonce, buildPath]);

  const loadMore = useCallback(async () => {
    if (!token || !cursor) return;
    setLoadingMore(true);
    try {
      const page = readOrderRows(await adminApi<unknown>(buildPath(cursor), token));
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...page.rows.filter((r) => !seen.has(r.id))];
      });
      setCursor(page.hasMore ? page.nextCursor : null);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoadingMore(false);
    }
  }, [token, cursor, buildPath]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Órdenes</h1>
          <p className={styles.quiet}>Tu rol no ve órdenes.</p>
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir las órdenes"
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  }
  if (!token || (loading && rows.length === 0 && !filtersActive(filters))) {
    return (
      <section aria-busy="true">
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Órdenes</h1>
        </header>
        <div className={styles.kpis}>
          <TicketSkeleton height={112} radius={16} label="Cargando órdenes" />
          <TicketSkeleton height={112} radius={16} />
          <TicketSkeleton height={112} radius={16} />
        </div>
        <TicketSkeleton height={420} radius={16} />
      </section>
    );
  }

  return (
    <OrdersList
      token={token}
      orders={rows}
      total={total}
      hasMore={cursor != null}
      loading={loading}
      loadingMore={loadingMore}
      onLoadMore={() => void loadMore()}
      filters={filters}
      setFilters={setFilters}
      eventId={eventId}
    />
  );
}

function filtersActive(f: OrderFilters): boolean {
  return f.q.trim() !== '' || f.channel !== 'ALL' || f.status !== 'ALL';
}

function OrdersList({
  token,
  orders,
  total,
  hasMore,
  loading,
  loadingMore,
  onLoadMore,
  filters,
  setFilters,
  eventId,
}: {
  token: string;
  orders: OrderListRow[];
  total: number | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  filters: OrderFilters;
  setFilters: (update: (prev: OrderFilters) => OrderFilters) => void;
  eventId: string | null;
}) {
  const router = useRouter();
  // De 12 en 12: la primera pantalla enseña lo que se alcanza a leer, aun en un monitor 2K; el resto está a un toque.
  const [shown, setShown] = useState(12);
  const { q, channel, status } = filters;
  const setQ = (value: string) => setFilters((f) => ({ ...f, q: value }));
  const setChannel = (value: string) => setFilters((f) => ({ ...f, channel: value }));
  const setStatus = (value: string) => setFilters((f) => ({ ...f, status: value }));
  const [lookup, setLookup] = useState<{ busy: boolean; message: string | null }>({
    busy: false,
    message: null,
  });

  const needle = q.trim().toLowerCase();

  const filtered = useMemo(
    () =>
      orders.filter((o) => {
        if (channel !== 'ALL' && o.channel !== channel) return false;
        if (status !== 'ALL' && o.status !== status) return false;
        if (!needle) return true;
        return (
          o.publicId.toLowerCase().includes(needle) ||
          (o.buyerName ?? '').toLowerCase().includes(needle) ||
          (o.buyerEmail ?? '').toLowerCase().includes(needle) ||
          o.eventTitle.toLowerCase().includes(needle)
        );
      }),
    [orders, needle, channel, status]
  );

  const { sorted, sort, toggle } = useSort(filtered, SORT_READ);

  const channelOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Todos los canales' },
      ...CHANNEL_VALUES.map((c) => ({ value: c, label: channelWord(c) })),
    ],
    []
  );

  const statusOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Todos los estados' },
      ...STATUS_VALUES.map((s) => ({ value: s, label: orderStatusMeta(s).label })),
    ],
    []
  );

  const attention = useMemo(() => orders.filter((o) => NEEDS_ACTION.has(o.status)), [orders]);
  const completedCount = useMemo(
    () =>
      orders.filter((o) => o.status === 'COMPLETED' || o.status === 'PARTIALLY_REFUNDED').length,
    [orders]
  );

  /**
   * Totales solo de lo cargado. Se etiqueta como tal: sumar la muestra y
   * llamarlo "ingresos" sería un reporte falso.
   */
  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const o of orders) {
      if (o.status !== 'COMPLETED' && o.status !== 'PARTIALLY_REFUNDED') continue;
      byCurrency.set(o.currency, (byCurrency.get(o.currency) ?? 0) + o.amount);
    }
    return Array.from(byCurrency.entries());
  }, [orders]);

  /** Busca el folio en el servidor cuando no está entre las recientes. */
  async function lookupFolio() {
    const folio = q.trim();
    if (!folio) return;
    setLookup({ busy: true, message: null });
    try {
      const found = await adminApi<{ id: string }>(
        `/admin/orders/${encodeURIComponent(folio)}`,
        token
      );
      setLookup({ busy: false, message: null });
      router.push(`/orders/${found.id}`);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.isNotFound
            ? `No existe ninguna orden con folio ${folio} en tu organización.`
            : e.userMessage
          : 'No se pudo consultar el folio.';
      setLookup({ busy: false, message: msg });
    }
  }

  const canLookup = FOLIO_RE.test(q.trim()) && filtered.length === 0 && !loading;
  const filtering = filtersActive(filters);

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>{eventId ? 'Órdenes del evento' : 'Órdenes'}</h1>
        {eventId ? (
          <Link href={`/events/${eventId}`} className={styles.cellLink}>
            Volver al evento
          </Link>
        ) : null}
        <p className={styles.quiet}>
          {total != null
            ? `${formatCount(total)} órdenes${filtering ? ' con este filtro' : ''}`
            : `${formatCount(orders.length)}${hasMore ? '+' : ''} órdenes`}
        </p>
      </header>

      {/* Lo urgente primero y tocable (revisor del teléfono 19-12): antes era texto rojo suelto bajo las cifras. */}
      {attention.length > 0 ? (
        <button
          type="button"
          className={styles.alertBanner}
          // Con una sola, directo a esa orden: ahí se decide si se reemiten los boletos o se devuelve el dinero
          // (revisión r10: el aviso no decía cuál orden y solo ofrecía devolver).
          onClick={() =>
            attention.length === 1
              ? router.push(`/orders/${attention[0]!.id}`)
              : setStatus('PENDING_REFUND')
          }
        >
          <span>
            {attention.length === 1
              ? `Orden de ${attention[0]!.buyerName || attention[0]!.buyerEmail || 'un comprador'} cobrada sin boletos`
              : `${formatCount(attention.length)} órdenes cobradas sin boletos`}
          </span>
          <span className={styles.alertBannerAction}>
            {attention.length === 1 ? 'Resolver ›' : 'Ver cuáles ›'}
          </span>
        </button>
      ) : null}

      {/* En el teléfono las tres cifras caben en una línea y la lista sube (revisor r4: «0 órdenes al abrir»). */}
      {/* La suma es de las órdenes cargadas, no de todo el historial: se dice (revisión r11: el total no decía de
          qué periodo era y no cuadraba con Tablero ni Reportes). */}
      {/* Sin dinero: la suma de las órdenes cargadas no era el total de nada (revisión r14); el total con periodo
          vive en Reportes y aquí se enlaza. */}
      <p className={styles.phoneSummary}>
        {formatCount(completedCount)} de {formatCount(orders.length)} completadas ·{' '}
        <Link href="/reports">Ver ventas ›</Link>
      </p>
      <div
        className={`${styles.kpis} ${styles.kpisDesk}`}
        role="group"
        aria-label="Resumen de órdenes"
      >
        <Link href="/reports" className={styles.kpi}>
          <p className={styles.kpiLabel}>Cobrado</p>
          <p className={styles.kpiValue}>
            {totals.length > 0
              ? totals.map(([cur, amount]) => formatMoney(amount, cur)).join(' · ')
              : '—'}
          </p>
        </Link>
        <button type="button" className={styles.kpi} onClick={() => setStatus('COMPLETED')}>
          <span className={styles.kpiLabel}>Completadas</span>
          <span className={styles.kpiValue}>{formatCount(completedCount)}</span>
        </button>
        <button type="button" className={styles.kpi} onClick={() => setStatus('PENDING_REFUND')}>
          <span className={styles.kpiLabel}>Requieren acción</span>
          <span
            className={
              attention.length > 0 ? `${styles.kpiValue} ${styles.kpiDanger}` : styles.kpiValue
            }
          >
            {formatCount(attention.length)}
          </span>
        </button>
      </div>

      <div className={bt.block}>
        <div className={bt.toolbar}>
          <Field
            label="Buscar"
            kind="search"
            value={q}
            placeholder="Folio, correo, comprador o evento"
            onChange={(event) => {
              setQ(event.target.value);
              setLookup({ busy: false, message: null });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && canLookup) void lookupFolio();
            }}
          />
          <div>
            <p className={bt.filterLabel}>Canal</p>
            <SheetSelect
              label="Canal"
              value={channel}
              placeholder="Todos los canales"
              options={channelOptions}
              onChange={setChannel}
            />
          </div>
          <div>
            <p className={bt.filterLabel}>Estado</p>
            <SheetSelect
              label="Estado"
              value={status}
              placeholder="Todos los estados"
              options={statusOptions}
              onChange={setStatus}
            />
          </div>
        </div>
        <div className={bt.actions}>
          <p className={styles.tertiary} role="status">
            {loading
              ? 'Buscando…'
              : `${formatCount(Math.min(shown, filtered.length))} de ${formatCount(total ?? filtered.length)}`}
          </p>
          {filtering ? (
            <TicketButton
              variant="ghost"
              onClick={() => {
                setFilters(() => ({ q: '', channel: 'ALL', status: 'ALL' }));
              }}
            >
              Limpiar filtros
            </TicketButton>
          ) : null}
          <TicketButton variant="secondary" onClick={() => router.push('/orders/refunds')}>
            Por reembolsar
          </TicketButton>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={bt.block}>
          {orders.length === 0 && !filtering ? (
            <p className={styles.quiet}>
              Sin órdenes todavía. La primera orden cobrada aparecerá aquí.
            </p>
          ) : (
            <p className={styles.quiet}>
              {canLookup
                ? 'Nada con ese criterio. Si es un folio anterior a las recientes, búscalo en el servidor.'
                : 'Nada con ese criterio. Prueba con el folio completo o quita algún filtro.'}
            </p>
          )}
          {canLookup ? (
            <div className={bt.actions}>
              <TicketButton
                variant="secondary"
                disabled={lookup.busy}
                onClick={() => void lookupFolio()}
              >
                {lookup.busy ? 'Buscando' : `Buscar folio ${q.trim()} en el servidor`}
              </TicketButton>
            </div>
          ) : null}
          {lookup.message ? (
            <p className={styles.danger} role="alert">
              {lookup.message}
            </p>
          ) : null}
        </div>
      ) : (
        <div className={`${styles.tableWrap} ${bt.block}`} data-scroll-x>
          <table className={`${styles.table} ${styles.tableFixed}`} aria-label="Órdenes recientes">
            <colgroup>
              <col style={{ width: '18%' }} />
              <col style={{ width: '42%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '18%' }} />
            </colgroup>
            <thead>
              <tr>
                <SortTh label="Folio" sortKey="fecha" sort={sort} onSort={toggle} />
                <SortTh label="Evento" sortKey="evento" sort={sort} onSort={toggle} />
                <SortTh label="Comprador" sortKey="comprador" sort={sort} onSort={toggle} />
                <SortTh
                  label="Total (MXN) y estado"
                  sortKey="total"
                  sort={sort}
                  onSort={toggle}
                  numeric
                />
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, shown).map((o) => {
                const meta = orderStatusMeta(o.status);
                const urgent = NEEDS_ACTION.has(o.status);
                const chip = urgent
                  ? styles.chipDanger
                  : o.status === 'COMPLETED'
                    ? styles.chipOk
                    : o.status === 'PENDING' || o.status === 'PARTIALLY_REFUNDED'
                      ? styles.chipWarn
                      : styles.chip;
                return (
                  <tr key={o.id}>
                    <td>
                      <Link
                        href={`/orders/${o.id}`}
                        className={`${styles.cellLink} ${styles.mono}`}
                      >
                        {o.publicId}
                      </Link>
                      <p className={styles.rowMeta}>
                        {/* El año solo si no es el actual: «19 dic, 06:21». */}
                        {formatWhen(o.createdAt).replace(` ${new Date().getFullYear()},`, ',')}
                      </p>
                    </td>
                    <td>
                      {/* Teléfono: la fila decía solo canal, evento y monto; ahora también la hora para
                          distinguir siete «Taquilla · $450» seguidas (revisión r13). */}
                      <span className={bt.phoneWhen}>
                        {formatWhen(o.createdAt).replace(` ${new Date().getFullYear()},`, ',')}{' '}
                        ·{' '}
                      </span>
                      {o.eventTitle}
                    </td>
                    <td title={o.buyerEmail || undefined}>
                      <p className={styles.rowTitle}>
                        {o.buyerName || o.buyerEmail || 'Sin nombre'}
                      </p>
                    </td>
                    <td className={`${styles.num} ${styles.cardFull}`} title={meta.hint}>
                      <div className={styles.orderEnd}>
                        <strong
                          style={
                            o.status === 'REFUNDED' || o.status === 'CANCELLED'
                              ? { color: 'var(--text-secondary)', textDecoration: 'line-through' }
                              : undefined
                          }
                        >
                          {/* Pesos sin «MXN» en cada renglón (el encabezado ya lo dice); otra moneda sí lo lleva. */}
                          {(o.currency || 'MXN').toUpperCase() === 'MXN'
                            ? formatMoney(o.amount, o.currency).replace(/\s*MXN$/, '')
                            : formatMoney(o.amount, o.currency)}
                        </strong>
                        <span className={styles.orderState}>
                          <span className={chip}>{meta.label}</span>
                          <span className={styles.rowMeta}>{channelWord(o.channel)}</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > shown || hasMore ? (
        <div className={`${bt.actions} ${bt.moreRow}`}>
          <TicketButton
            variant="ghost"
            disabled={loadingMore}
            onClick={() => {
              if (filtered.length > shown) setShown((n) => n + 12);
              else {
                setShown((n) => n + 12);
                onLoadMore();
              }
            }}
          >
            {loadingMore ? 'Cargando…' : 'Ver más órdenes'}
          </TicketButton>
        </div>
      ) : null}
    </section>
  );
}
