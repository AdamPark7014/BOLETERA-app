'use client';

/**
 * Analítica del promotor + acceso a la analítica en vivo por evento.
 */

import { formatDateLong as uiDateLong } from '@boletera/ui';
import { NoAccess } from '@/app/(platform)/events/_ticket/NoAccess';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { formatTicketAmount } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { listEvents, type EventRow } from '@/lib/platform-api';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Segment } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { formatCount, formatWhen } from '../events/_ticket/read';
import { claveDiaMx, diaMesAnio } from '../_listas/fechas';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import { cuando } from '../../sistema/_panel/formatos';
import { PorEvento } from './PorEvento';
import own from './analytics.module.scss';

type Period = 'DAY' | 'WEEK' | 'MONTH' | '7d' | '30d' | '90d';

const PERIODS: { value: Period; label: string; phrase: string }[] = [
  { value: 'DAY', label: 'Día', phrase: 'hoy' },
  { value: 'WEEK', label: 'Semana', phrase: 'de la semana (desde el domingo)' },
  { value: 'MONTH', label: 'Mes', phrase: 'este mes' },
];

/** Panel nuevo: los mismos periodos que Hoy, Ventas y Reportes, para que las cifras se puedan comparar. */
const PERIODOS_PANEL: typeof PERIODS = [
  { value: 'DAY', label: 'Hoy', phrase: 'de hoy' },
  { value: '7d', label: '7 días', phrase: 'de los últimos 7 días' },
  { value: '30d', label: '30 días', phrase: 'de los últimos 30 días' },
  { value: '90d', label: '90 días', phrase: 'de los últimos 90 días' },
];

const opciones = (lista: typeof PERIODS) => lista.map(({ value, label }) => ({ value, label }));

type PromoterDashboard = {
  organizationId: string;
  name?: string;
  period?: string;
  dateRange?: { startDate: string; endDate: string };
  metrics?: {
    totalOrders?: number;
    totalTicketsSold?: number;
    totalRevenue?: number;
    commission?: number;
    netRevenue?: number;
    currency?: string;
  };
  topEvents?: { eventId: string; eventTitle: string; revenue: number; orders: number }[];
};

function money(value: number | null | undefined, currency: string): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const body = formatTicketAmount(n);
  return currency === 'MXN' ? body : `${body} ${currency}`;
}

function count(value: number | null | undefined): string {
  return formatCount(typeof value === 'number' && Number.isFinite(value) ? value : 0);
}

/** Parte de un total, escrita: «85 %», «<1 %» o raya si no hay total. */
function share(part: number | null | undefined, total: number | null | undefined): string {
  if (!total) return '—';
  if (!part) return '0 %';
  const pct = Math.round((part / total) * 100);
  return pct < 1 ? '<1 %' : `${pct} %`;
}

function day(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return uiDateLong(date);
}

/** «28 dic 2026» en hora de México. */
function diaCorto(value: string): string {
  const clave = claveDiaMx(value);
  return clave ? diaMesAnio(clave) : '—';
}

function proximosPrimero(eventos: readonly EventRow[]): EventRow[] {
  const ahora = Date.now();
  const cuando = (e: EventRow) => Date.parse(e.startsAt) || 0;
  const pasado = (e: EventRow) => cuando(e) < ahora;
  return [...eventos].sort((a, b) =>
    pasado(a) !== pasado(b)
      ? Number(pasado(a)) - Number(pasado(b))
      : pasado(a)
        ? cuando(b) - cuando(a)
        : cuando(a) - cuando(b)
  );
}

export default function AnalyticsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Analitica />
      </AdminFrame>
    </Suspense>
  );
}

/** Panel nuevo: solo «Por evento»; el dinero del periodo ya está en Reportes. */
function Analitica() {
  return usePanelNuevo() ? <PorEvento /> : <AnaliticaBody />;
}

function AnaliticaBody() {
  const session = useSession();
  const nuevo = usePanelNuevo();
  const periodos = nuevo ? PERIODOS_PANEL : PERIODS;
  const [period, setPeriod] = useState<Period>(nuevo ? '30d' : 'MONTH');
  const [data, setData] = useState<PromoterDashboard | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const token = session.token;
  const orgId = session.status === 'ready' ? session.orgId : null;
  const canSee = hasCapability(session.role, 'analytics.view');

  useEffect(() => {
    if (!token || !orgId || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      adminApi<PromoterDashboard>(
        `/analytics/promoters/${orgId}/dashboard?period=${period}`,
        token,
        {
          signal: controller.signal,
        }
      ),
      listEvents(token).catch(() => [] as EventRow[]),
    ])
      .then(([payload, list]) => {
        setData(payload);
        setEvents(Array.isArray(list) ? list : []);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(cause);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, orgId, canSee, session.status, period, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Analítica</h1>
          <NoAccess />
        </header>
      </section>
    );
  }

  // Panel nuevo: primero lo que viene; lo que ya pasó queda al final.
  const tope = nuevo ? 8 : 20;
  const lista = nuevo ? proximosPrimero(events) : events;
  const phrase = periodos.find((item) => item.value === period)?.phrase ?? '';

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Analítica</h1>
        <p className={styles.quiet}>
          Ventas {phrase}
          {data?.dateRange
            ? nuevo
              ? ` · ${diaCorto(data.dateRange.startDate)} – ${diaCorto(data.dateRange.endDate)}`
              : ` · ${day(data.dateRange.startDate)} – ${day(data.dateRange.endDate)}`
            : ''}
          {!nuevo && data?.name ? ` · ${data.name}` : ''}
        </p>
      </header>
      <div className={own.toolbar}>
        <div className={own.seg}>
          <Segment
            label="Periodo"
            value={period}
            options={opciones(periodos)}
            onChange={setPeriod}
          />
        </div>
      </div>
      {error ? (
        <ApiErrorView
          error={error}
          context="abrir la analítica"
          onRetry={() => setNonce((current) => current + 1)}
        />
      ) : loading && !data ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando analítica">
          <div className={styles.skeleton} style={{ height: 120 }} />
          <div className={styles.skeleton} style={{ height: 200 }} />
        </div>
      ) : data ? (
        <>
          <Resumen data={data} />
          <div className={own.block}>
            <div className={own.blockHead}>
              <h2 className={own.blockTitle}>Analítica en vivo por evento</h2>
            </div>
            {!events.length ? (
              <p className={styles.quiet}>No hay eventos todavía.</p>
            ) : (
              <div className={styles.rows}>
                {lista.slice(0, tope).map((event) => (
                  <div key={event.id} className={nuevo ? `${styles.row} ${own.vivo}` : styles.row}>
                    <div className={styles.rowMain}>
                      <p className={styles.rowTitle}>{event.title}</p>
                      {/* Varios eventos llevan el mismo título (gira, residencia): la fecha y la sala los distinguen. */}
                      <p className={styles.rowMeta}>
                        {[
                          event.startsAt ? (nuevo ? cuando : formatWhen)(event.startsAt) : null,
                          event.venue?.name,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {nuevo && event.totalCapacity > 0 ? (
                      <span className={own.avance}>
                        <b>{share(event.soldQuantity ?? 0, event.totalCapacity)}</b>
                        <span>
                          {formatCount(event.soldQuantity ?? 0)} de{' '}
                          {formatCount(event.totalCapacity)} boletos
                        </span>
                      </span>
                    ) : (
                      <span />
                    )}
                    <Link className={own.link} href={`/events/${event.id}/analytics`}>
                      {nuevo ? 'Ver embudo' : 'Ver embudo y enlaces'}
                    </Link>
                  </div>
                ))}
                {lista.length > tope ? (
                  <p className={nuevo ? `${styles.quiet} ${own.pieLista}` : styles.quiet}>
                    Se muestran {tope} de {formatCount(lista.length)} eventos.{' '}
                    <Link className={own.link} href="/events">
                      Ver todos
                    </Link>
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

function Resumen({ data }: { data: PromoterDashboard }) {
  // El panel nuevo le dice «ventas» a lo mismo en Hoy, Ventas, Reportes y aquí.
  const nuevo = usePanelNuevo();
  const [una, varias] = nuevo ? ['venta', 'ventas'] : ['orden', 'órdenes'];
  const metrics = data.metrics ?? {};
  const currency = (metrics.currency || 'MXN').toUpperCase();
  const topEvents = data.topEvents ?? [];
  const empty = !metrics.totalOrders && !metrics.totalRevenue && topEvents.length === 0;
  const topRevenue = Math.max(1, ...topEvents.map((event) => event.revenue ?? 0));

  if (empty) {
    return (
      <p className={styles.quiet}>
        Sin ventas en este periodo. Prueba uno más amplio o revisa que el evento ya esté en venta.
      </p>
    );
  }

  return (
    <>
      {/* Lo primero que se lee: cuánto entró y cuánto es de la boletera. Órdenes y boletos van al lado, más chicos. */}
      <div className={own.kpis}>
        <div className={`${own.kpi} ${own.kpiMain}`}>
          <span>{nuevo ? 'Ventas' : 'Ingresos brutos'}</span>
          <strong>{money(metrics.totalRevenue, currency)}</strong>
          <small>
            {count(metrics.totalOrders)} {varias} · {count(metrics.totalTicketsSold)} boletos
          </small>
        </div>
        <div className={own.kpi}>
          <span>Neto al promotor</span>
          <strong>{money(metrics.netRevenue, currency)}</strong>
          <small>{share(metrics.netRevenue, metrics.totalRevenue)} de lo vendido</small>
        </div>
        <div className={own.kpi}>
          <span>Comisión de la boletera</span>
          <strong>{money(metrics.commission, currency)}</strong>
          <small>{share(metrics.commission, metrics.totalRevenue)} de lo vendido</small>
        </div>
        <div className={own.kpi}>
          <span>{nuevo ? 'Promedio por venta' : 'Orden promedio'}</span>
          <strong>
            {metrics.totalOrders
              ? money((metrics.totalRevenue ?? 0) / metrics.totalOrders, currency)
              : '—'}
          </strong>
          <small>
            {metrics.totalOrders
              ? `${((metrics.totalTicketsSold ?? 0) / metrics.totalOrders).toLocaleString('es-MX', { maximumFractionDigits: 1 })} boletos por ${una}`
              : `Sin ${varias}`}
          </small>
        </div>
      </div>

      <div className={own.block}>
        <div className={own.blockHead}>
          <h2 className={own.blockTitle}>
            {nuevo ? 'Eventos que más venden' : 'Eventos con más ingresos'}
          </h2>
          <Link href="/events" className={own.link}>
            Ver eventos
          </Link>
        </div>
        {topEvents.length === 0 ? (
          <p className={styles.quiet}>Ningún evento tiene {varias} en este periodo.</p>
        ) : (
          <div className={styles.rows}>
            {topEvents.map((event) => (
              <div key={event.eventId} className={own.eventRow}>
                <p className={styles.rowTitle}>
                  <Link className={own.link} href={`/events/${event.eventId}/analytics`}>
                    {event.eventTitle}
                  </Link>
                </p>
                <span className={own.bar} aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.max(1, Math.round(((event.revenue ?? 0) / topRevenue) * 100))}%`,
                    }}
                  />
                </span>
                <p className={own.num}>
                  {count(event.orders)} {event.orders === 1 ? una : varias}
                </p>
                <p className={own.amount}>{money(event.revenue, currency)}</p>
                <p className={own.num}>{share(event.revenue, metrics.totalRevenue)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
