'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Field, ParameterCard, TicketButton } from '@boletera/ui';
import { listVenues } from '@/lib/platform-api';
import {
  extendSeries,
  getSeries,
  updateSeries,
  type EventSeriesStatus,
  type SeriesDetail,
} from '@/lib/scheduling-api';
import { useSession as usePermissions } from '@/lib/use-session';
import { AnonymousView, NoOrgView, useSession } from '../../_shared/api-state';
import { AdminFrame } from '../../_ticket/AdminFrame';
import { Param, Segment, Stepper } from '../../_ticket/controls';
import frame from '../../_ticket/frame.module.scss';
import { formatCount } from '../../_ticket/read';
import { AddDatesPanel, type VenueOption } from '../_components/AddDatesPanel';
import { DateRow } from '../_components/DateRow';
import { JoinPanel } from '../_components/JoinPanel';
import { isPast } from '../_lib/dates';
import { describeFailure } from '../_lib/errors';
import { KIND_LABELS, STATUS_LABELS } from '../_lib/labels';
import styles from '../series.module.scss';
import own from '../dates.module.scss';

const STATUSES: EventSeriesStatus[] = ['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED'];
type Tab = 'fechas' | 'ajustes';

function failMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function SeriesDetailPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <SeriesDetailBody />
      </AdminFrame>
    </Suspense>
  );
}

function SeriesDetailBody() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const session = useSession();
  const { can, status: access } = usePermissions();
  const canWrite = can('event:write');
  const token = session.token;
  const base = `/events/series/${seriesId}`;
  const tab: Tab = canWrite && searchParams.get('tab') === 'ajustes' ? 'ajustes' : 'fechas';

  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  /** Fecha que se copia al agregar; null = panel cerrado. */
  const [copyFrom, setCopyFrom] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!seriesId) return;
    setError(null);
    try {
      setSeries(await getSeries(seriesId));
      setVersion((n) => n + 1);
    } catch (err) {
      setSeries(null);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [seriesId]);

  const ready = session.status === 'ready';
  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  useEffect(() => {
    if (!token || !canWrite) return;
    listVenues(token)
      .then((rows) => setVenues(rows.map(({ id, name }) => ({ id, name }))))
      .catch(() => setVenues([]));
  }, [token, canWrite]);

  const { upcoming, past } = useMemo(() => {
    const events = series?.events ?? [];
    const now = Date.now();
    return {
      upcoming: events.filter((event) => !isPast(event, now)),
      // Lo más reciente primero: es lo que se suele repetir.
      past: events.filter((event) => isPast(event, now)).reverse(),
    };
  }, [series]);

  const cast = useMemo(() => {
    const names = new Set<string>();
    for (const event of series?.events ?? []) {
      for (const artist of event.artists) if (artist.role === 'HEADLINER') names.add(artist.name);
    }
    return [...names];
  }, [series]);

  /** La más reciente que no se canceló: la misma que usaría el API. */
  const latest = useMemo(() => {
    const events = series?.events ?? [];
    return (
      [...events].reverse().find((event) => event.status !== 'CANCELLED') ??
      events[events.length - 1] ??
      null
    );
  }, [series]);

  // Se llega con ?agregar=1 desde «Agregar otra fecha» del evento.
  const wantsAdd = searchParams.get('agregar') === '1';
  useEffect(() => {
    if (!wantsAdd || !latest || !canWrite) return;
    setCopyFrom(latest.id);
    router.replace(base, { scroll: false });
  }, [wantsAdd, latest, canWrite, router, base]);

  const done = (next: SeriesDetail, message: string) => {
    setSeries(next);
    setVersion((n) => n + 1);
    setEditing(null);
    setCopyFrom(null);
    setNotice(message);
  };
  const reload = (message: string, openId?: string) => {
    setEditing(null);
    setNotice(message);
    // El editor copia la fecha al abrirse: se abre hasta tener los datos nuevos.
    void load().then(() => setEditing(openId ?? null));
  };

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status === 'loading' || access === 'loading' || loading) {
    return <p className={frame.quiet}>Cargando fechas.</p>;
  }

  if (error || !series) {
    const failure = describeFailure(error, `events/schedule/series/${seriesId}`);
    return (
      <section>
        <header className={frame.sectionHead}>
          <h1 className={frame.sectionTitle}>No se pudo abrir este evento</h1>
          <p className={styles.links}>
            <Link href="/events/series" className={styles.inlineLink}>
              Varias fechas
            </Link>
          </p>
        </header>
        <div className={styles.alert} role="alert">
          <p className={frame.danger}>{failure.title}</p>
          <div className={styles.actions}>
            <TicketButton variant="secondary" onClick={() => void load()}>
              Reintentar
            </TicketButton>
          </div>
        </div>
      </section>
    );
  }

  const source = series.events.find((event) => event.id === copyFrom) ?? null;
  const renderList = (title: string, list: SeriesDetail['events']) =>
    list.length ? (
      <section aria-label={title}>
        <h2 className={own.groupTitle}>{title}</h2>
        <ul className={own.list}>
          {list.map((date) => (
            <DateRow
              key={date.id}
              seriesId={series.id}
              date={date}
              venues={venues}
              token={token}
              canWrite={canWrite}
              alone={series.events.length === 1}
              open={editing === date.id}
              onToggle={() => {
                setNotice(null);
                setEditing((current) => (current === date.id ? null : date.id));
              }}
              onRepeat={() => {
                setNotice(null);
                setEditing(null);
                setCopyFrom(date.id);
                window.scrollTo({ top: 0 });
              }}
              onDone={done}
              onReload={reload}
            />
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <section>
      <header className={own.head}>
        <div>
          <p className={styles.links}>
            <Link href="/events/series" className={styles.inlineLink}>
              Varias fechas
            </Link>
          </p>
          <h1 className={frame.sectionTitle}>{series.name}</h1>
          <p className={frame.quiet}>
            {[
              cast.length ? new Intl.ListFormat('es-MX').format(cast) : null,
              `${formatCount(upcoming.length)} ${upcoming.length === 1 ? 'fecha' : 'fechas'} por venir`,
              past.length ? `${formatCount(past.length)} anteriores` : null,
              series.status === 'ACTIVE' ? null : STATUS_LABELS[series.status],
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {canWrite && latest && !source && tab === 'fechas' ? (
          <TicketButton
            onClick={() => {
              setNotice(null);
              setEditing(null);
              setCopyFrom(latest.id);
            }}
          >
            Agregar fechas
          </TicketButton>
        ) : null}
      </header>

      <div className={own.body}>
        {canWrite ? (
          <Segment
            label="Secciones del evento"
            value={tab}
            options={[
              { value: 'fechas' as const, label: 'Fechas' },
              { value: 'ajustes' as const, label: 'Ajustes' },
            ]}
            onChange={(next) =>
              router.replace(next === 'ajustes' ? `${base}?tab=ajustes` : base, { scroll: false })
            }
          />
        ) : null}

        {notice ? (
          <p className={frame.quiet} role="status">
            {notice}
          </p>
        ) : null}

        {tab === 'fechas' ? (
          <>
            {source && canWrite ? (
              <AddDatesPanel
                key={source.id}
                seriesId={series.id}
                source={source}
                venues={venues}
                onDone={done}
                onClose={() => setCopyFrom(null)}
              />
            ) : null}
            {renderList('Por venir', upcoming)}
            {canWrite ? <JoinPanel seriesId={series.id} version={version} onDone={done} /> : null}
            {renderList('Anteriores', past)}
            {series.events.length === 0 ? (
              <p className={frame.quiet}>
                Este evento se quedó sin fechas. Abre un evento y elige «Agregar otra fecha».
              </p>
            ) : null}
          </>
        ) : (
          <Settings series={series} onDone={done} />
        )}
      </div>
    </section>
  );
}

function Settings({
  series,
  onDone,
}: {
  series: SeriesDetail;
  onDone: (series: SeriesDetail, message: string) => void;
}) {
  const [name, setName] = useState(series.name);
  const [count, setCount] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<[SeriesDetail, string]>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(...(await task()));
    } catch (err) {
      setError(failMessage(err, 'No se pudo guardar.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={own.panel} aria-label="Nombre del evento">
        <Field
          label="Nombre del evento"
          autoComplete="off"
          hint="Es el nombre del grupo. Cada fecha conserva el suyo."
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className={own.actions}>
          <TicketButton
            disabled={busy || name.trim() === series.name || name.trim().length < 3}
            onClick={() =>
              void run(async () => [
                await updateSeries(series.id, { name: name.trim() }),
                'Nombre guardado.',
              ])
            }
          >
            Guardar nombre
          </TicketButton>
        </div>
      </section>

      <Param name="Estado">
        <ParameterCard
          name="Estado"
          value={STATUS_LABELS[series.status]}
          effect={`${KIND_LABELS[series.kind]}. Ordena tu lista; no cambia la venta de ninguna fecha.`}
        >
          <Segment
            label="Estado"
            value={series.status}
            options={STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
            onChange={(status) =>
              void run(async () => [
                await updateSeries(series.id, { status }),
                `Estado guardado: ${STATUS_LABELS[status]}.`,
              ])
            }
          />
        </ParameterCard>
      </Param>

      {series.recurrence && series.template ? (
        <section className={own.panel} aria-label="Repetir con la regla">
          <div>
            <h2 className={own.panelTitle}>Agregar con la misma regla</h2>
            <p className={frame.quiet}>{series.recurrence.summary}</p>
          </div>
          <Stepper value={count} min={1} max={52} label="fechas" onChange={setCount} />
          <div className={own.actions}>
            <TicketButton
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await extendSeries(series.id, { count });
                  return [result.series, `${formatCount(result.added)} fechas agregadas.`];
                })
              }
            >
              {busy ? 'Agregando…' : `Agregar ${count}`}
            </TicketButton>
          </div>
        </section>
      ) : null}

      {error ? (
        <p className={frame.danger} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
