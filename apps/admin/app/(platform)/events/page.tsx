'use client';

import { publicAsset } from '@/lib/web-url';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { StageArt, TicketButton, TicketState, formatNumber } from '@boletera/ui';
import { hasCapability } from '@/lib/permissions';
import { listEvents, type EventRow } from '@/lib/platform-api';
import { useEventSalesPace } from '@/lib/queries/metrics';
import { paceStatus } from '../dashboard/_lib/derive';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from './_shared/api-state';
import { AdminFrame, useAdminFrame } from './_ticket/AdminFrame';
import { Segment, SheetSelect } from './_ticket/controls';
import own from './events.module.scss';
import styles from './_ticket/frame.module.scss';
import { formatWhen, statusLabel } from './_ticket/read';

export default function EventsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <EventsBody />
      </AdminFrame>
    </Suspense>
  );
}

function EventsBody() {
  const session = useSession();
  const frame = useAdminFrame();
  const router = useRouter();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const [when, setWhen] = useState<'proximos' | 'pasados' | 'borradores'>('proximos');
  const [venueFilter, setVenueFilter] = useState('');
  const token = session.token;
  const canCreate = hasCapability(session.role, 'events.manage');
  // El mismo ritmo que el Tablero: un evento «Crítico» allá no puede decir solo «En venta» aquí (revisión r14).
  const pace = useEventSalesPace();
  const paceById = new Map((pace.data?.events ?? []).map((row) => [row.eventId, paceStatus(row)]));

  useEffect(() => {
    if (!token) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    listEvents(token)
      .then((rows) => {
        setEvents(rows);
        setError(null);
      })
      .catch(setError)
      .finally(() => setLoading(false));
  }, [token, session.status, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="listar los eventos de tu organización"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }

  const needle = frame.query.trim().toLowerCase();
  // Recintos que sí tienen eventos, para filtrar la cartelera por sede.
  const venueChoices = Array.from(
    new Map(
      events.flatMap((event) => (event.venue?.name ? [[event.venue.name, event.venue.name]] : []))
    ).values()
  ).sort((a, b) => a.localeCompare(b, 'es'));
  const filtered = events.filter((event) => {
    if (venueFilter && event.venue?.name !== venueFilter) return false;
    if (!needle) return true;
    const venue = event.venue?.name ?? '';
    return (
      event.title.toLowerCase().includes(needle) ||
      event.slug.toLowerCase().includes(needle) ||
      venue.toLowerCase().includes(needle) ||
      statusLabel(event.status).toLowerCase().includes(needle)
    );
  });

  // Próximos: del más cercano al más lejano. Pasados: del más reciente hacia atrás. Un evento cuenta como
  // pasado seis horas después de su inicio, para que el de hoy siga arriba mientras ocurre.
  const cut = Date.now() - 6 * 3600_000;
  const isPast = (event: EventRow) =>
    event.status === 'COMPLETED' || new Date(event.startsAt).getTime() < cut;
  const byDate = (a: EventRow, b: EventRow) =>
    new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
  // Los borradores van en su pestaña: en «Próximos» inflaban la cuenta (20 contra los 15 del Tablero, revisión r12).
  const drafts = filtered.filter((event) => event.status === 'DRAFT').sort(byDate);
  const upcoming = filtered
    .filter((event) => event.status !== 'DRAFT' && !isPast(event))
    .sort(byDate);
  const past = filtered
    .filter((event) => event.status !== 'DRAFT' && isPast(event))
    .sort((a, b) => byDate(b, a));
  const shown = when === 'proximos' ? upcoming : when === 'borradores' ? drafts : past;

  return (
    <section>
      <header className={styles.panelHead} style={{ marginBottom: 22 }}>
        <div className={styles.sectionHead} style={{ marginBottom: 0 }}>
          <h1 className={styles.sectionTitle}>Eventos</h1>
          {!loading ? (
            <p className={styles.quiet}>
              {needle || venueFilter
                ? `${formatNumber(filtered.length)} de ${formatNumber(events.length)}`
                : `${formatNumber(events.length)} ${events.length === 1 ? 'evento' : 'eventos'}`}
            </p>
          ) : null}
        </div>
        {canCreate ? (
          <TicketButton onClick={() => router.push('/events/new')}>Crear evento</TicketButton>
        ) : null}
      </header>
      {loading ? (
        <div className={styles.skeleton} style={{ height: 420 }} aria-label="Cargando eventos" />
      ) : null}
      {!loading && events.length === 0 ? (
        <TicketState
          kind="empty"
          title="Todavía no hay eventos"
          action={
            canCreate ? (
              <TicketButton onClick={() => router.push('/events/new')}>Crear evento</TicketButton>
            ) : undefined
          }
        />
      ) : null}
      {!loading && events.length > 0 ? (
        <div className={own.bar}>
          <Segment
            label="Qué eventos ver"
            value={when}
            options={[
              { value: 'proximos', label: `Próximos ${formatNumber(upcoming.length)}` },
              { value: 'pasados', label: `Pasados ${formatNumber(past.length)}` },
              ...(drafts.length > 0
                ? [{ value: 'borradores', label: `Borradores ${formatNumber(drafts.length)}` }]
                : []),
            ]}
            onChange={(next) => setWhen(next as typeof when)}
          />
          {venueChoices.length > 1 ? (
            <div className={own.venueFilter}>
              <SheetSelect
                label="Recinto"
                value={venueFilter}
                placeholder="Todos los recintos"
                options={[
                  { value: '', label: 'Todos los recintos' },
                  ...venueChoices.map((name) => ({ value: name, label: name })),
                ]}
                onChange={setVenueFilter}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {!loading && events.length > 0 && shown.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>
            {needle || venueFilter
              ? 'Ningún evento coincide con lo que buscas'
              : when === 'proximos'
                ? 'No hay eventos próximos'
                : 'Todavía no hay eventos pasados'}
          </p>
          {needle || venueFilter ? (
            <p className={styles.quiet}>Prueba con otro nombre o quita el filtro de recinto.</p>
          ) : null}
        </div>
      ) : null}
      {!loading && shown.length > 0 ? (
        <ul className={own.grid}>
          {shown.map((event) => {
            // Mismo contador que el ritmo de venta del tablero (ofertas), no los boletos contados a mano.
            const sold = event.soldQuantity ?? 0;
            // Historial con cupo genérico de Palco4 (10,000, 50,000…): solo se muestra lo vendido.
            const openCap = event.metadata?.cupoAbierto === true;
            const cap = openCap ? 0 : event.totalCapacity;
            const suitesOnly = event.metadata?.soloSuites === true;
            return (
              <li key={event.id}>
                <Link href={`/events/${event.id}`} className={own.card}>
                  <span className={own.art} aria-hidden="true">
                    {event.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={publicAsset(event.image) ?? undefined} alt="" loading="lazy" />
                    ) : (
                      <StageArt seed={event.id} fade={false} />
                    )}
                  </span>
                  <span className={own.body}>
                    <span className={own.title}>{event.title}</span>
                    <span className={own.meta}>
                      {formatWhen(event.startsAt)} · {event.venue?.name ?? 'Sin recinto'}
                    </span>
                    <span className={own.foot}>
                      <span className={own.chips}>
                        {dayWord(event.startsAt) ? (
                          <span className={styles.chipWarn}>{dayWord(event.startsAt)}</span>
                        ) : null}
                        {/* «Programado» en gris en todas no decía si vende (revisión r13): un evento publicado y
                            futuro está «En venta» en la tienda, o «Agotado» si ya no hay cupo. */}
                        {event.status === 'SCHEDULED' && cap > 0 && sold >= cap ? (
                          <span className={styles.chipWarn}>Agotado</span>
                        ) : event.status === 'SCHEDULED' &&
                          when === 'proximos' &&
                          paceById.get(event.id) === 'critical' &&
                          new Date(event.startsAt).getTime() - Date.now() < 14 * 86_400_000 ? (
                          // Rojo solo si falta poco: con todo en rojo ya no se veía lo urgente (revisión r15).
                          <span className={styles.chipDanger}>Vende lento</span>
                        ) : event.status === 'SCHEDULED' &&
                          when === 'proximos' &&
                          paceById.get(event.id) &&
                          paceById.get(event.id) !== 'ok' ? (
                          <span className={styles.chipWarn}>Abajo del ritmo</span>
                        ) : event.status === 'SCHEDULED' && when === 'proximos' ? (
                          <span className={styles.chipOk}>En venta</span>
                        ) : (
                          <span className={statusChip(event.status)}>
                            {statusLabel(event.status)}
                          </span>
                        )}
                        {suitesOnly ? <span className={styles.chip}>Solo suites</span> : null}
                      </span>
                      {/* Un borrador no vende: «0 de 250 vendidos» no decía nada (revisión r11). */}
                      {event.status === 'DRAFT' ? null : cap > 0 ? (
                        <span className={own.count}>
                          {formatNumber(sold)} de {formatNumber(cap)} vendidos
                        </span>
                      ) : openCap ? (
                        <span className={own.count}>{formatNumber(sold)} vendidos</span>
                      ) : null}
                    </span>
                    {cap > 0 && event.status !== 'DRAFT' ? (
                      <span
                        className={own.meter}
                        role="meter"
                        aria-valuemin={0}
                        aria-valuemax={cap}
                        aria-valuenow={Math.min(sold, cap)}
                        aria-label={`${formatNumber(sold)} boletos de ${formatNumber(cap)}`}
                      >
                        <span style={{ width: `${Math.min(100, (sold / cap) * 100)}%` }} />
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/** «Hoy» o «Mañana» para lo que está encima; si no, nada (revisión r9: el evento de hoy no se distinguía). */
function dayWord(startsAt: string): string | null {
  const day = new Date(startsAt);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (day.toDateString() === today.toDateString()) return 'Hoy';
  if (day.toDateString() === tomorrow.toDateString()) return 'Mañana';
  return null;
}

function statusChip(status: string): string {
  // Verde solo para lo que está vendiendo o en curso; «Programado» es neutro (antes todos salían en verde y el color
  // no decía nada).
  if (status === 'LIVE') return styles.chipOk;
  if (status === 'CANCELLED') return styles.chipDanger;
  if (status === 'DRAFT' || status === 'RESCHEDULED') return styles.chipWarn;
  return styles.chip;
}
