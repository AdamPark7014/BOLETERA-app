'use client';

/**
 * Calendario: programación de eventos por mes, semana o agenda.
 *
 * Solo lectura. Pide el mes anterior, el visible y el siguiente a
 * `/events/manage/calendar/:mes/:año` (para que la semana que cruza meses salga
 * completa) y guarda vista, rango y filtros en la URL.
 */

import {
  formatDateLong as uiDateLong,
  formatDayLabel as uiDayLabel,
  formatDayMonth as uiDayMonth,
  formatEventDate as uiEventDate,
  formatTime as uiTime,
} from '@boletera/ui';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PLATFORM_TIMEZONE, dayKeyInZone } from '@boletera/shared';
import { TicketButton, V4Icon } from '@boletera/ui';
import { HttpError } from '@/lib/http';
import { useEventCalendar } from '@/lib/queries/events';
import { useEventSalesPace } from '@/lib/queries/metrics';
import { AnonymousView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Segment, SheetSelect } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { formatCount, formatInZone } from '../events/_ticket/read';
import { partirNombre } from '@/lib/partir-nombre';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import { dinero } from '../../sistema/_panel/formatos';
import local from './calendar.module.scss';

type CalendarView = 'month' | 'week' | 'timeline';
type Density = 'comfortable' | 'compact';

type CalendarItem = {
  id: string;
  title: string;
  startTime: string;
  venue: string;
  capacity: number;
  status: string;
  kind: string;
  date: string;
};

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

const VIEW_OPTIONS: { value: CalendarView; label: string }[] = [
  { value: 'month', label: 'Mes' },
  { value: 'week', label: 'Semana' },
  { value: 'timeline', label: 'Agenda' },
];

const DENSITY_OPTIONS: { value: Density; label: string }[] = [
  { value: 'comfortable', label: 'Cómoda' },
  { value: 'compact', label: 'Compacta' },
];

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Borrador',
  PUBLISHED: 'Publicado',
  SCHEDULED: 'Venta programada',
  RESCHEDULED: 'Reprogramado',
  LIVE: 'En venta',
  COMPLETED: 'Finalizado',
  CANCELLED: 'Cancelado',
};

function statusLabel(status: string): string {
  if (!status) return 'Sin estado';
  return STATUS_LABEL[status] ?? status.replaceAll('_', ' ').toLocaleLowerCase('es-MX');
}

/** En el panel nuevo, las mismas palabras que la lista de Eventos. */
const ESTADO_NUEVO: Record<string, string> = {
  SCHEDULED: 'En venta',
  LIVE: 'En vivo',
  COMPLETED: 'Terminado',
};

/** Dónde se puede partir una palabra larga en la celda del mes: «Contem-po-rá-neo». */
function conCortes(texto: string): string {
  return texto.replace(/\p{L}{10,}/gu, (palabra) =>
    palabra.replace(/(?<=.{3}[aeiouáéíóú])(?=[bcdfghjklmnñpqrstvxyz][aeiouáéíóú].)/giu, '\u00AD')
  );
}

/** Panel nuevo: el estado que se pinta. Lo programado que ya pasó está terminado aunque nadie lo haya cerrado. */
function estadoDe(event: CalendarItem): { clave: string; texto: string } {
  const terminado =
    event.status === 'COMPLETED' || (event.status === 'SCHEDULED' && event.date < todayKey());
  const status = terminado ? 'COMPLETED' : event.status;
  return { clave: status, texto: ESTADO_NUEVO[status] ?? statusLabel(status) };
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function localIso(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** «Hoy» es el día de la plataforma (México), no el del navegador: un teléfono en Madrid a las 02:00 sigue en el día anterior. */
function todayKey(): string {
  return dayKeyInZone(new Date(), PLATFORM_TIMEZONE);
}

function todayDate(): Date {
  const [year, month, day] = todayKey().split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

/**
 * El día con el que abre el panel nuevo: en la última semana del mes, el mes que sigue si su rejilla ya trae hoy. Abría en
 * un diciembre casi vencido y lo que viene quedaba a un clic.
 */
function rangoDeEntrada(): string {
  const hoy = todayDate();
  const primero = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
  const lunes = addDays(primero, -((primero.getDay() + 6) % 7));
  return hoy >= lunes ? localIso(primero) : todayKey();
}

function parseRange(value: string | null) {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
    if (!Number.isNaN(parsed.getTime()) && localIso(parsed) === value) return parsed;
  }
  return todayDate();
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function startOfWeek(date: Date) {
  const day = date.getDay() === 0 ? 7 : date.getDay();
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), 1 - day);
}

function monthOffset(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringField(value: Record<string, unknown>, key: string) {
  return typeof value[key] === 'string' ? value[key] : '';
}

function numberField(value: Record<string, unknown>, key: string) {
  return typeof value[key] === 'number' && Number.isFinite(value[key]) ? value[key] : 0;
}

/**
 * Hora de inicio en 24 h y zona de México. Si el API manda `startsAt` (ISO), se
 * formatea aquí; si solo manda el texto ya hecho, se usa tal cual.
 */
function startTimeOf(value: Record<string, unknown>): string {
  const iso = stringField(value, 'startsAt');
  if (iso) {
    const zone = stringField(value, 'timezone');
    const time = zone ? formatInZone(iso, zone, 'time') : uiTime(iso);
    if (time) return time;
  }
  return stringField(value, 'startTime');
}

function normalizeCalendar(calendar: Record<string, unknown[]> | undefined): CalendarItem[] {
  if (!calendar) return [];
  return Object.entries(calendar).flatMap(([date, values]) =>
    values.flatMap((value) => {
      if (!isRecord(value)) return [];
      const id = stringField(value, 'id');
      const title = stringField(value, 'title');
      if (!id || !title) return [];
      return [
        {
          id,
          title,
          date,
          startTime: startTimeOf(value),
          venue: stringField(value, 'venue'),
          capacity: numberField(value, 'capacity'),
          status: stringField(value, 'status'),
          kind: stringField(value, 'kind'),
        },
      ];
    })
  );
}

function formatRangeTitle(view: CalendarView, anchor: Date) {
  if (view === 'week') {
    const from = startOfWeek(anchor);
    const to = addDays(from, 6);
    return `${uiDayMonth(from)} – ${uiDateLong(to)}`;
  }
  return new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(anchor);
}

function longDay(date: string) {
  return uiDayLabel(new Date(`${date}T12:00:00`));
}

function errorText(error: unknown): string {
  if (error instanceof HttpError && error.status === 403) {
    return 'Tu rol no consulta el calendario de eventos. Pídelo a quien administra la organización.';
  }
  if (error instanceof HttpError) return error.message;
  if (error instanceof Error) return error.message;
  return 'No se pudo consultar el calendario.';
}

/** La rejilla del mes en renglones de siete días (así la lee un lector de pantalla). */
function semanas(dias: Date[]): Date[][] {
  return Array.from({ length: Math.ceil(dias.length / 7) }, (_, i) => dias.slice(i * 7, i * 7 + 7));
}

export default function CalendarPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <CalendarioBody />
      </AdminFrame>
    </Suspense>
  );
}

function CalendarioBody() {
  const session = useSession();
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status === 'loading') return <p className={styles.quiet}>Cargando calendario.</p>;
  return <CalendarContent />;
}

function CalendarContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const nuevo = usePanelNuevo();
  const [tocado, setSelectedDate] = useState<string | null>(null);

  const viewParam = searchParams.get('view');
  const view: CalendarView = viewParam === 'week' || viewParam === 'timeline' ? viewParam : 'month';
  const density: Density = searchParams.get('density') === 'compact' ? 'compact' : 'comfortable';
  const statusFilter = searchParams.get('status') ?? '';
  const venueFilter = searchParams.get('venue') ?? '';
  const anchor = parseRange(searchParams.get('range'));

  const previousMonth = monthOffset(anchor, -1);
  const currentMonth = monthOffset(anchor, 0);
  const nextMonth = monthOffset(anchor, 1);
  const previousQuery = useEventCalendar(previousMonth.getMonth() + 1, previousMonth.getFullYear());
  const currentQuery = useEventCalendar(currentMonth.getMonth() + 1, currentMonth.getFullYear());
  const nextQuery = useEventCalendar(nextMonth.getMonth() + 1, nextMonth.getFullYear());

  const updateUrl = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value) next.set(key, value);
        else next.delete(key);
      });
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  useEffect(() => {
    const defaults: Record<string, string | null> = {};
    if (!searchParams.get('view')) defaults.view = 'month';
    if (!searchParams.get('range'))
      defaults.range = nuevo && view === 'month' ? rangoDeEntrada() : todayKey();
    if (Object.keys(defaults).length > 0) updateUrl(defaults);
  }, [nuevo, searchParams, updateUrl, view]);

  const shiftRange = useCallback(
    (direction: number) => {
      const shifted =
        view === 'week' ? addDays(anchor, direction * 7) : monthOffset(anchor, direction);
      setSelectedDate(null);
      updateUrl({ range: localIso(shifted) });
    },
    [anchor, updateUrl, view]
  );

  // Atajos de teclado. «/» queda para el buscador del índice.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        (target instanceof HTMLElement && target.closest('[role="radiogroup"]'))
      )
        return;
      const key = event.key.toLocaleLowerCase('es-MX');
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        shiftRange(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        shiftRange(1);
      } else if (key === 't') {
        updateUrl({ range: todayKey() });
      } else if (key === 'm') {
        updateUrl({ view: 'month' });
      } else if (key === 'w') {
        updateUrl({ view: 'week' });
      } else if (key === 'l') {
        updateUrl({ view: 'timeline' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shiftRange, updateUrl]);

  const allEvents = useMemo(() => {
    const merged = [
      ...normalizeCalendar(previousQuery.data?.calendar),
      ...normalizeCalendar(currentQuery.data?.calendar),
      ...normalizeCalendar(nextQuery.data?.calendar),
    ];
    return Array.from(new Map(merged.map((event) => [event.id, event])).values());
  }, [currentQuery.data, nextQuery.data, previousQuery.data]);

  const monthStart = localIso(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const monthEnd = localIso(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
  const weekStart = localIso(startOfWeek(anchor));
  const weekEnd = localIso(addDays(startOfWeek(anchor), 6));
  const visibleEvents = allEvents.filter((event) => {
    const inRange =
      view === 'week'
        ? event.date >= weekStart && event.date <= weekEnd
        : event.date >= monthStart && event.date <= monthEnd;
    return (
      inRange &&
      (!statusFilter || event.status === statusFilter) &&
      (!venueFilter || event.venue === venueFilter)
    );
  });

  const statusOptions = useMemo(() => {
    const values = Array.from(
      new Set(allEvents.map((event) => event.status).filter(Boolean))
    ).sort();
    return [
      { value: '', label: 'Todos los estados' },
      ...values.map((status) => ({
        value: status,
        label: `${(nuevo ? ESTADO_NUEVO[status] : null) ?? statusLabel(status)} · ${allEvents.filter((event) => event.status === status).length}`,
      })),
    ];
  }, [allEvents, nuevo]);

  const venueOptions = useMemo(() => {
    const values = Array.from(new Set(allEvents.map((event) => event.venue).filter(Boolean))).sort(
      (a, b) => a.localeCompare(b, 'es-MX')
    );
    return [
      { value: '', label: 'Todos los recintos' },
      ...values.map((venue) => ({
        value: venue,
        label: `${venue} · ${allEvents.filter((event) => event.venue === venue).length}`,
      })),
    ];
  }, [allEvents]);

  const eventsByDay = new Map<string, CalendarItem[]>();
  // Panel nuevo: los días vecinos que se ven en la hoja también pintan sus eventos (el 1 de enero salía vacío).
  const porPintar =
    nuevo && view === 'month'
      ? allEvents.filter(
          (e) =>
            (!statusFilter || e.status === statusFilter) &&
            (!venueFilter || e.venue === venueFilter)
        )
      : visibleEvents;
  porPintar.forEach((event) => {
    const events = eventsByDay.get(event.date) ?? [];
    events.push(event);
    eventsByDay.set(event.date, events);
  });
  eventsByDay.forEach((events) =>
    events.sort((a, b) => a.startTime.localeCompare(b.startTime, 'es-MX'))
  );

  const monthCells = useMemo(() => {
    const gridStart = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    const dias = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
    // Panel nuevo: sin la semana final que ya es toda del mes siguiente.
    return nuevo
      ? dias.filter(
          (_, i) => dias[i - (i % 7)]! <= new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)
        )
      : dias;
  }, [anchor, nuevo]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor), index)),
    [anchor]
  );

  const queries = [previousQuery, currentQuery, nextQuery];
  const isPending = queries.some((query) => query.isPending);
  const failed = queries.find((query) => query.isError);
  const capacity = visibleEvents.reduce((total, event) => total + event.capacity, 0);
  const cancelados = visibleEvents.filter((event) => event.status === 'CANCELLED').length;
  const vivos = visibleEvents.length - cancelados;
  const venues = new Set(visibleEvents.map((event) => event.venue).filter(Boolean)).size;
  const activeFilters = Number(Boolean(statusFilter)) + Number(Boolean(venueFilter));
  const today = todayKey();
  const perCell = nuevo || density === 'compact' ? 2 : 4;
  // Panel nuevo: siempre hay un día abierto (el tocado, hoy o el primero con eventos).
  const conEventos = Array.from(eventsByDay.keys())
    .filter((d) => d >= monthStart && d <= monthEnd)
    .sort();
  // Si la hoja ya trae hoy, abre en lo primero que viene: mañana no se salta por caer en el mes de antes.
  const porVenir = monthCells.some((d) => localIso(d) === today)
    ? Array.from(eventsByDay.keys())
        .filter((d) => d >= today && d <= monthEnd)
        .sort()[0]
    : undefined;
  const selectedDate =
    tocado ??
    (nuevo && view === 'month'
      ? today >= monthStart && today <= monthEnd
        ? today
        : (porVenir ?? conEventos[0] ?? null)
      : null);
  const selectedEvents = selectedDate ? (eventsByDay.get(selectedDate) ?? []) : [];

  const retry = () => {
    queries.forEach((query) => {
      void query.refetch();
    });
  };

  return (
    <section>
      <header className={`${styles.sectionHead} ${local.cabeza}`}>
        <h1 className={styles.sectionTitle}>Calendario</h1>
        <p className={styles.quiet}>
          {nuevo
            ? isPending || failed || visibleEvents.length === 0
              ? 'Tus eventos por día'
              : `${vivos === 1 ? '1 evento' : `${formatCount(vivos)} eventos`}${
                  cancelados > 0
                    ? ` y ${cancelados === 1 ? '1 cancelado' : `${formatCount(cancelados)} cancelados`}`
                    : ''
                } en ${venues === 1 ? '1 recinto' : `${formatCount(venues)} recintos`}`
            : formatRangeTitle(view, anchor)}
        </p>
        {nuevo ? (
          <Link href="/events/new" className={local.crear}>
            Programar
          </Link>
        ) : null}
      </header>

      <div className={styles.stack}>
        <div className={local.toolbar}>
          {nuevo ? (
            <>
              <div className={local.rango}>
                <button type="button" aria-label="Rango anterior" onClick={() => shiftRange(-1)}>
                  <V4Icon name="caret-left" size={18} />
                </button>
                <strong aria-live="polite">{formatRangeTitle(view, anchor)}</strong>
                <button type="button" aria-label="Rango siguiente" onClick={() => shiftRange(1)}>
                  <V4Icon name="caret-right" size={18} />
                </button>
              </div>
              <TicketButton
                variant="secondary"
                onClick={() => {
                  setSelectedDate(null);
                  updateUrl({ range: todayKey() });
                }}
              >
                Hoy
              </TicketButton>
            </>
          ) : (
            <>
              <TicketButton
                variant="ghost"
                aria-label="Rango anterior"
                onClick={() => shiftRange(-1)}
              >
                Anterior
              </TicketButton>
              <TicketButton variant="secondary" onClick={() => updateUrl({ range: todayKey() })}>
                Hoy
              </TicketButton>
              <TicketButton
                variant="ghost"
                aria-label="Rango siguiente"
                onClick={() => shiftRange(1)}
              >
                Siguiente
              </TicketButton>
            </>
          )}
          <Segment
            label="Vista del calendario"
            value={view}
            options={VIEW_OPTIONS}
            onChange={(value) => updateUrl({ view: value })}
          />
        </div>

        <div className={local.filters}>
          <div>
            <p className={local.filterLabel}>Estado</p>
            <SheetSelect
              label="Estado"
              value={statusFilter}
              placeholder="Todos los estados"
              options={statusOptions}
              onChange={(value) => updateUrl({ status: value || null })}
            />
          </div>
          <div>
            <p className={local.filterLabel}>Recinto</p>
            <SheetSelect
              label="Recinto"
              value={venueFilter}
              placeholder="Todos los recintos"
              options={venueOptions}
              onChange={(value) => updateUrl({ venue: value || null })}
            />
          </div>
          {nuevo ? (
            <Link href="/events/series" className={`${local.link} ${local.series}`}>
              Ver series
            </Link>
          ) : (
            <div className={local.densidad}>
              <p className={local.filterLabel}>Densidad</p>
              <Segment
                label="Densidad de eventos"
                value={density}
                options={DENSITY_OPTIONS}
                onChange={(value) => updateUrl({ density: value === 'comfortable' ? null : value })}
              />
            </div>
          )}
        </div>
        {activeFilters > 0 ? (
          <div>
            <TicketButton variant="ghost" onClick={() => updateUrl({ status: null, venue: null })}>
              Limpiar filtros ({activeFilters})
            </TicketButton>
          </div>
        ) : null}
      </div>

      {failed ? (
        <div className={`${styles.stack} ${local.block}`}>
          <p className={styles.danger} role="alert">
            No se pudo cargar el calendario. {errorText(failed.error)}
          </p>
          <div>
            <TicketButton variant="secondary" onClick={retry}>
              Reintentar
            </TicketButton>
          </div>
        </div>
      ) : isPending ? (
        <p className={`${styles.quiet} ${local.block}`}>Cargando calendario.</p>
      ) : (
        <>
          {visibleEvents.length > 0 && !nuevo ? (
            <p className={`${styles.quiet} ${local.block}`}>
              {visibleEvents.length === 1
                ? '1 evento'
                : `${formatCount(visibleEvents.length)} eventos`}
              {' · '}
              {eventsByDay.size === 1 ? '1 día' : `${formatCount(eventsByDay.size)} días`}
              {' · '}
              {venues === 1 ? '1 recinto' : `${formatCount(venues)} recintos`}
              {capacity > 0 && !nuevo ? ` · ${formatCount(capacity)} lugares` : ''}
            </p>
          ) : null}

          {visibleEvents.length === 0 ? (
            <div className={`${styles.stack} ${local.block}`}>
              <p className={styles.quiet}>
                {activeFilters
                  ? 'No hay eventos con estos filtros.'
                  : 'No hay eventos programados en este rango.'}
              </p>
            </div>
          ) : null}

          <div className={local.mes}>
            {visibleEvents.length > 0 && view === 'month' ? (
              <div
                className={`${local.grid} ${local.block} ${density === 'compact' ? local.compact : ''}`}
                role="grid"
                aria-label={`Calendario de ${formatRangeTitle(view, anchor)}`}
              >
                <div className={local.renglon} role="row">
                  {WEEKDAYS.map((day) => (
                    <div key={day} className={local.weekday} role="columnheader">
                      {day}
                    </div>
                  ))}
                </div>
                {semanas(monthCells).map((semana) => (
                  <div key={localIso(semana[0]!)} className={local.renglon} role="row">
                    {semana.map((day) => {
                      const date = localIso(day);
                      const events = eventsByDay.get(date) ?? [];
                      const classes = [
                        local.cell,
                        day.getMonth() !== anchor.getMonth() ? local.outside : '',
                        date === today ? local.today : '',
                        selectedDate === date ? local.selected : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                      return (
                        <button
                          key={date}
                          type="button"
                          role="gridcell"
                          aria-selected={selectedDate === date}
                          className={classes}
                          onClick={() =>
                            setSelectedDate(selectedDate === date && !nuevo ? null : date)
                          }
                        >
                          <span className={local.oculto}>
                            {uiDayLabel(day)},{' '}
                            {events.length === 1 ? '1 evento' : `${events.length} eventos`}
                          </span>
                          <span className={local.dayNumber} aria-hidden="true">
                            {day.getDate()}
                          </span>
                          {events.length > 0 ? (
                            <span className={local.count} aria-hidden="true">
                              {nuevo
                                ? events
                                    .slice(0, 3)
                                    .map((e) => <i key={e.id} data-estado={estadoDe(e).clave} />)
                                : events.length}
                            </span>
                          ) : null}
                          {events.slice(0, perCell).map((event) => (
                            <span
                              key={event.id}
                              className={local.item}
                              data-estado={nuevo ? estadoDe(event).clave : undefined}
                            >
                              {event.startTime ? <time>{event.startTime} </time> : null}
                              {nuevo ? conCortes(partirNombre(event.title).nombre) : event.title}
                            </span>
                          ))}
                          {events.length > perCell ? (
                            <span className={local.item}>+{events.length - perCell} más</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ))}
                {nuevo ? (
                  <ul className={local.leyenda} aria-label="Colores por estado">
                    {Array.from(
                      new Map(
                        monthCells
                          .flatMap((d) => eventsByDay.get(localIso(d)) ?? [])
                          .map((e) => [estadoDe(e).clave, estadoDe(e).texto])
                      )
                    ).map(([clave, texto]) => (
                      <li key={clave} data-estado={clave}>
                        {texto}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {view === 'month' && selectedDate ? (
              <div className={`${local.block} ${local.dia}`}>
                {nuevo ? (
                  <Dia
                    date={selectedDate}
                    esHoy={selectedDate === today}
                    events={selectedEvents}
                    siguientes={
                      selectedEvents.length
                        ? []
                        : siguientesDe(allEvents, selectedDate, venueFilter)
                    }
                  />
                ) : (
                  <DayRows date={selectedDate} events={selectedEvents} density="comfortable" />
                )}
              </div>
            ) : null}
          </div>

          {visibleEvents.length > 0 && view === 'week' ? (
            <div
              className={`${local.week} ${local.block}`}
              aria-label={`Semana ${formatRangeTitle(view, anchor)}`}
            >
              {weekDays.map((day) => {
                const date = localIso(day);
                const events = eventsByDay.get(date) ?? [];
                return (
                  <section key={date} className={local.weekDay} aria-labelledby={`dia-${date}`}>
                    <p id={`dia-${date}`} className={local.weekHead}>
                      {uiEventDate(day)}
                      {date === today ? ' · hoy' : ''}
                    </p>
                    {events.length === 0 ? <p className={styles.tertiary}>Sin eventos</p> : null}
                    {events.map((event) => (
                      <EventLine key={event.id} event={event} density={density} />
                    ))}
                  </section>
                );
              })}
            </div>
          ) : null}

          {visibleEvents.length > 0 && view === 'timeline' ? (
            <div className={`${styles.stack} ${local.block}`}>
              {Array.from(eventsByDay.entries())
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([date, events]) => (
                  <DayRows key={date} date={date} events={events} density={density} />
                ))}
            </div>
          ) : null}
        </>
      )}

      {nuevo ? null : (
        <div className={`${styles.saveBar} ${local.footer}`}>
          <Link href="/events/series" className={local.link}>
            Ver series
          </Link>
          <TicketButton onClick={() => router.push('/events/new')}>Programar evento</TicketButton>
        </div>
      )}
    </section>
  );
}

/** Los tres eventos que siguen a un día, sin borradores ni cancelados. */
function siguientesDe(todos: CalendarItem[], dia: string, recinto: string): CalendarItem[] {
  return todos
    .filter(
      (e) =>
        e.date > dia &&
        e.status !== 'DRAFT' &&
        e.status !== 'CANCELLED' &&
        (!recinto || e.venue === recinto)
    )
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
    .slice(0, 3);
}

const DIA_CORTO = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});
/** «2 ene» de `AAAA-MM-DD`. */
const diaCorto = (clave: string) =>
  DIA_CORTO.format(new Date(`${clave}T00:00:00Z`)).replace('.', '');

/** El día abierto del panel nuevo: hora, artista, gira y recinto; todo el renglón abre el evento. */
function Dia({
  date,
  esHoy,
  events,
  siguientes,
}: {
  date: string;
  esHoy: boolean;
  events: CalendarItem[];
  /** Un día vacío dice qué sigue, en vez de dejar el hueco. */
  siguientes: CalendarItem[];
}) {
  // Lo vendido solo existe para lo que viene; si no llega, el renglón queda como estaba.
  const ritmo = useEventSalesPace();
  const ventas = new Map((ritmo.data?.events ?? []).map((f) => [f.eventId, f]));
  return (
    <section aria-label={longDay(date)}>
      <h2 className={local.diaTitulo}>
        {esHoy ? 'Hoy, ' : ''}
        {longDay(date).replace(/ de \d{4}$/, '')}
      </h2>
      {events.length === 0 ? <p className={styles.tertiary}>Sin eventos este día.</p> : null}
      {siguientes.length ? <h3 className={local.diaSigue}>Lo que sigue</h3> : null}
      <ul className={local.diaLista}>
        {[...events, ...siguientes].map((event) => {
          const { nombre, gira } = partirNombre(event.title);
          const v = ventas.get(event.id);
          return (
            <li key={event.id}>
              <Link href={`/events/${event.id}`} className={local.diaEvento}>
                <time>{events.length ? event.startTime || 'Sin hora' : diaCorto(event.date)}</time>
                <span>
                  <b>{nombre}</b>
                  {gira ? <span>{gira}</span> : null}
                  <span>{event.venue || 'Recinto por confirmar'}</span>
                  {v ? (
                    <span className={local.diaVentas}>
                      <b>{dinero(v.grossRevenue)}</b> · {formatCount(v.ticketsSold)} de{' '}
                      {formatCount(v.totalCapacity)} boletos
                    </span>
                  ) : null}
                  <small data-estado={estadoDe(event).clave}>{estadoDe(event).texto}</small>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DayRows({
  date,
  events,
  density,
}: {
  date: string;
  events: CalendarItem[];
  density: Density;
}) {
  return (
    <section aria-label={longDay(date)}>
      <p className={styles.rowMeta}>{longDay(date)}</p>
      {events.length === 0 ? <p className={styles.tertiary}>Sin eventos para este día.</p> : null}
      <ul className={styles.rows}>
        {events.map((event) => (
          <li key={event.id} className={styles.row}>
            <div className={styles.rowMain}>
              <Link href={`/events/${event.id}`} className={local.eventLink}>
                {event.title}
              </Link>
              <p className={styles.rowMeta}>
                {[event.venue || 'Recinto por confirmar', statusLabel(event.status)]
                  .concat(density === 'comfortable' && event.kind ? [event.kind] : [])
                  .join(' · ')}
              </p>
            </div>
            <p className={styles.tertiary}>{event.startTime || 'Hora por confirmar'}</p>
            <p className={styles.figure}>{formatCount(event.capacity)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EventLine({ event, density }: { event: CalendarItem; density: Density }) {
  return (
    <div>
      <Link href={`/events/${event.id}`} className={local.eventLink}>
        {event.title}
      </Link>
      <p className={styles.rowMeta}>
        {[event.startTime || 'Hora por confirmar', statusLabel(event.status)].join(' · ')}
      </p>
      {density === 'comfortable' ? (
        <p className={styles.rowMeta}>
          {event.venue || 'Recinto por confirmar'} · {formatCount(event.capacity)} lugares
        </p>
      ) : null}
    </div>
  );
}
