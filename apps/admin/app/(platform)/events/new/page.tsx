'use client';

import { Suspense, useEffect, useState } from 'react';
import { addFieldDays, fieldToInstant, fieldToIso, resolveVenueZone } from '@boletera/shared';
import { useRouter } from 'next/navigation';
import { V4Button, V4Icon, V4Segmented, V4Skeleton, formatTicketAmount } from '@boletera/ui';
import { countPlaces } from '@boletera/venue-engine';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import {
  createEvent,
  createEventSeries,
  createResidency,
  getVenueLayout,
  listVenues,
  venueOptions,
  type VenueOption,
} from '@/lib/platform-api';
import { AnonymousView, NoOrgView, useSession } from '../_shared/api-state';
import { AdminFrame } from '../_ticket/AdminFrame';
import { CampoDinero, CampoFechaHora, CampoSeleccion, CampoTexto } from '../../_v5/campos';
import { priceGroups } from '../series/_lib/dates';
import { CabezaCrear } from './_v5/CabezaCrear';
import s from './_v5/crear.module.scss';

const DRAFT_KEY = 'boletera_draft_event';
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type EventType = 'single' | 'series' | 'residency';
type Frequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

type FormState = {
  title: string;
  description: string;
  type: EventType;
  startDate: string;
  endDate: string;
  salesStartAt: string;
  salesEndAt: string;
  venueId: string;
  capacity: string;
  basePrice: string;
  /** Precio escrito por sección del plano (llave: su slug). */
  prices: Record<string, string>;
  seriesCount: string;
  residencyCount: string;
  frequency: Frequency;
};

const EMPTY: FormState = {
  title: '',
  description: '',
  type: 'single',
  startDate: '',
  endDate: '',
  salesStartAt: '',
  salesEndAt: '',
  venueId: '',
  capacity: '',
  basePrice: '',
  prices: {},
  seriesCount: '3',
  residencyCount: '8',
  frequency: 'weekly',
};

type MapState = {
  status: 'idle' | 'loading' | 'ok' | 'empty' | 'missing';
  seats: number;
  zonas: { id: string; name: string; basePrice: number }[];
};
const SIN_MAPA: MapState = { status: 'idle', seats: 0, zonas: [] };

function asText(value: unknown, fallback = ''): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value : fallback;
}

function readDraft(value: unknown): FormState | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const type = record.type;
  const frequency = record.frequency;
  return {
    ...EMPTY,
    title: asText(record.title),
    description: asText(record.description),
    type: type === 'series' || type === 'residency' || type === 'single' ? type : 'single',
    startDate: asText(record.startDate),
    endDate: asText(record.endDate),
    salesStartAt: asText(record.salesStartAt),
    salesEndAt: asText(record.salesEndAt),
    venueId: asText(record.venueId),
    capacity: asText(record.capacity),
    basePrice: asText(record.basePrice),
    prices:
      record.prices && typeof record.prices === 'object'
        ? Object.fromEntries(Object.entries(record.prices).map(([zona, p]) => [zona, asText(p)]))
        : {},
    seriesCount: asText(record.seriesCount, '3'),
    residencyCount: asText(record.residencyCount, '8'),
    frequency:
      frequency === 'daily' ||
      frequency === 'weekly' ||
      frequency === 'biweekly' ||
      frequency === 'monthly'
        ? frequency
        : 'weekly',
  };
}

export default function NewEventPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <CreateBody />
      </AdminFrame>
    </Suspense>
  );
}

function CreateBody() {
  const router = useRouter();
  const session = useSession();
  const token = session.token;
  const canCreate = hasCapability(session.role, 'events.manage');
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [map, setMap] = useState<MapState>(SIN_MAPA);
  const [draftFound, setDraftFound] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [separadas, setSeparadas] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { savedAt?: number; form?: unknown };
      if (!parsed?.form || !parsed.savedAt || Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
        localStorage.removeItem(DRAFT_KEY);
        return;
      }
      setDraftFound(readDraft(parsed.form));
    } catch {
      localStorage.removeItem(DRAFT_KEY);
    }
  }, []);

  useEffect(() => {
    if (JSON.stringify(form) === JSON.stringify(EMPTY)) return;
    const timer = window.setTimeout(() => {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), form }));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [form]);

  useEffect(() => {
    if (!token) return;
    listVenues(token)
      .then(setVenues)
      .catch(() => setVenues([]));
  }, [token]);

  useEffect(() => {
    if (!token || !form.venueId) {
      setMap(SIN_MAPA);
      return;
    }
    let alive = true;
    setMap({ ...SIN_MAPA, status: 'loading' });
    getVenueLayout(token, form.venueId)
      .then((data) => {
        if (!alive) return;
        const seats = data.layout?.mapData ? countPlaces(data.layout.mapData) : 0;
        const zonas = (data.layout?.mapData?.sections ?? []).map((seccion) => ({
          id: seccion.slug,
          name: seccion.name,
          basePrice: 0,
        }));
        setMap({ status: seats > 0 ? 'ok' : 'empty', seats, zonas });
        // Sin cupo escrito, la oferta arranca con el aforo del mapa. Antes quedaba
        // en blanco y el único modo de llenarlo era pulsar + una vez por butaca.
        if (seats > 0) {
          setForm((current) =>
            current.capacity === '' ? { ...current, capacity: String(seats) } : current
          );
        }
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        const missing = cause instanceof ApiError && cause.isNotFound;
        setMap({ ...SIN_MAPA, status: missing ? 'missing' : 'empty' });
      });
    return () => {
      alive = false;
    };
  }, [token, form.venueId]);

  const price = Number(form.basePrice);
  const capacity = Number(form.capacity);
  // Lo que se teclea es la hora del RECINTO (no la del navegador): al cambiar de recinto se conserva la hora
  // tecleada y cambia el instante.
  const zona = resolveVenueZone(venues.find((venue) => venue.id === form.venueId)?.timezone);
  const start = fieldToInstant(form.startDate, zona);
  const end = fieldToInstant(form.endDate, zona);
  const salesStart = fieldToInstant(form.salesStartAt, zona);
  const salesEnd = fieldToInstant(form.salesEndAt, zona);
  const seriesCount = Number(form.seriesCount);
  const residencyCount = Number(form.residencyCount);

  const titleError = !form.title.trim()
    ? attempted
      ? 'Escribe el título.'
      : undefined
    : form.title.trim().length < 3
      ? 'El título necesita al menos 3 caracteres.'
      : undefined;
  const startError = !form.startDate
    ? attempted
      ? 'Indica la fecha de inicio.'
      : undefined
    : start && start.getTime() < Date.now()
      ? 'La fecha de inicio ya pasó.'
      : undefined;
  const endError =
    start && end && end.getTime() <= start.getTime()
      ? 'El fin es anterior o igual al inicio.'
      : undefined;
  const salesError =
    salesStart && salesEnd && salesEnd.getTime() <= salesStart.getTime()
      ? 'La venta cierra antes de abrir.'
      : start && salesEnd && salesEnd.getTime() > start.getTime()
        ? 'La venta termina después de que empieza la función.'
        : start && salesStart && salesStart.getTime() > start.getTime()
          ? 'La venta abre después de que empieza la función.'
          : undefined;
  const venueError = !form.venueId
    ? attempted
      ? 'Elige un recinto.'
      : undefined
    : map.status === 'missing'
      ? 'El recinto no tiene mapa.'
      : map.status === 'empty'
        ? 'El mapa del recinto no tiene lugares.'
        : undefined;
  const capacityError =
    form.capacity === '' || !Number.isFinite(capacity) || capacity <= 0
      ? attempted
        ? 'Indica el cupo.'
        : form.capacity !== ''
          ? 'El cupo tiene que ser mayor que cero.'
          : undefined
      : map.status === 'ok' && capacity > map.seats
        ? `El cupo supera los lugares del mapa (${map.seats.toLocaleString('es-MX')}).`
        : undefined;
  const priceError =
    form.basePrice === '' || !Number.isFinite(price) || price <= 0
      ? attempted
        ? 'Indica el precio.'
        : form.basePrice !== ''
          ? 'El precio tiene que ser mayor que $0.00.'
          : undefined
      : undefined;
  // Un evento único lleva el precio de cada zona del plano; una serie, uno para todas (luego se ajusta por fecha).
  const porZona = form.type === 'single';
  const grupos = priceGroups(map.zonas, separadas);
  const sePuedeSeparar = !separadas && grupos.length < map.zonas.length;
  const precioDe = (zona: string) => Number(form.prices[zona]);
  const precios = map.zonas.map((zona) => precioDe(zona.id));
  const tasadas = precios.filter((p) => p > 0);
  const zonasListas = map.zonas.length > 0 && tasadas.length === map.zonas.length;
  const sinPrecio = grupos.find((grupo) => !(precioDe(grupo.ids[0]!) > 0));
  const seriesError =
    form.type === 'series' && (seriesCount < 2 || seriesCount > 52)
      ? 'Una serie necesita entre 2 y 52 fechas.'
      : form.type === 'residency' && (residencyCount < 2 || residencyCount > 100)
        ? 'Una residencia necesita entre 2 y 100 funciones.'
        : undefined;

  const ready =
    canCreate &&
    form.title.trim().length >= 3 &&
    form.venueId !== '' &&
    start != null &&
    start.getTime() >= Date.now() &&
    map.status === 'ok' &&
    (porZona ? zonasListas : price > 0 && capacity > 0 && capacity <= map.seats) &&
    !endError &&
    !salesError &&
    !seriesError;

  const ponerPrecio = (ids: string[], valor: string) =>
    set('prices', {
      ...form.prices,
      ...Object.fromEntries(ids.map((id) => [id, valor.replace(/[^0-9.]/g, '')])),
    });

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  }

  async function submit() {
    if (!token || !canCreate || saving) return;
    setAttempted(true);
    setError(null);
    if (!ready || !start) {
      window.setTimeout(() => {
        const id =
          !form.title.trim() || form.title.trim().length < 3
            ? 'new-event-title'
            : !form.venueId
              ? 'new-event-venue'
              : !form.startDate || (start && start.getTime() < Date.now())
                ? 'new-event-start'
                : porZona
                  ? `new-event-price-${sinPrecio?.key ?? ''}`
                  : !form.basePrice || !(Number(form.basePrice) > 0)
                    ? 'new-event-price'
                    : 'new-event-capacity';
        document.getElementById(id)?.focus();
      }, 0);
      return;
    }
    setSaving(true);
    try {
      if (form.type === 'series') {
        const dates = Array.from({ length: seriesCount }, (_, index) => {
          // Cada semana el mismo reloj del recinto (20:00 sigue siendo 20:00 con cambio de horario en medio).
          return {
            date: fieldToIso(addFieldDays(form.startDate, index * 7), zona) ?? start.toISOString(),
            title: `${form.title.trim()} — fecha ${index + 1}`,
            capacity,
            basePrice: price,
          };
        });
        await createEventSeries(token, {
          seriesName: form.title.trim(),
          description: form.description,
          venueId: form.venueId,
          occurrences: dates,
        });
        localStorage.removeItem(DRAFT_KEY);
        router.push('/events');
        return;
      }
      if (form.type === 'residency') {
        await createResidency(token, {
          name: form.title.trim(),
          venueId: form.venueId,
          startDate: start.toISOString(),
          frequency: form.frequency,
          occurrenceCount: residencyCount,
          capacity,
          basePrice: price,
        });
        localStorage.removeItem(DRAFT_KEY);
        router.push('/events');
        return;
      }
      const event = await createEvent(token, {
        title: form.title.trim(),
        description: form.description,
        type: 'single',
        startDate: start.toISOString(),
        endDate: end ? end.toISOString() : undefined,
        venueId: form.venueId,
        capacity: map.seats,
        basePrice: Math.min(...precios),
        zones: map.zonas.map((zona) => ({ zone: zona.id, basePrice: precioDe(zona.id) })),
        // Sin ventana escrita, la venta abre al publicar y cierra cuando empieza la función: así la lista
        // de publicación no se atora en «Falta la ventana de venta» por un campo que estaba escondido.
        salesStartAt: (salesStart ?? new Date()).toISOString(),
        salesEndAt: (salesEnd ?? start).toISOString(),
      });
      localStorage.removeItem(DRAFT_KEY);
      // Lo siguiente es ver qué falta para publicar (imagen, canales…), no las zonas ya escritas.
      router.push(event.id ? `/events/${event.id}/edit?seccion=publicar` : '/events');
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se guardó. Revisa la conexión.'
      );
    } finally {
      setSaving(false);
    }
  }

  if (session.status === 'loading') {
    return (
      <div className={s.pagina} aria-busy="true" aria-label="Cargando">
        <V4Skeleton height={44} width={280} radius={12} />
        <V4Skeleton height={260} radius={24} />
      </div>
    );
  }
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;

  const mapaNota =
    map.status === 'loading'
      ? 'Leyendo el mapa.'
      : map.status === 'ok'
        ? `Hasta ${map.seats.toLocaleString('es-MX')}, lo que tiene el mapa del recinto.`
        : undefined;

  return (
    <div className={s.pagina}>
      <CabezaCrear modo="mano" puedeCrear={canCreate} />

      {draftFound ? (
        <div className={s.retomar} role="status">
          <V4Icon name="receipt" size={18} />
          <b>Hay un borrador sin terminar.</b>
          <span className={s.acciones}>
            <V4Button
              type="button"
              variant="secondary"
              onClick={() => {
                setForm(draftFound);
                setDraftFound(null);
              }}
            >
              Retomar borrador
            </V4Button>
            <V4Button
              type="button"
              variant="ghost"
              onClick={() => {
                localStorage.removeItem(DRAFT_KEY);
                setDraftFound(null);
              }}
            >
              Descartar
            </V4Button>
          </span>
        </div>
      ) : null}

      {!canCreate ? <p className={s.sinPermiso}>Tu rol no crea eventos.</p> : null}

      {canCreate ? (
        <section className={s.tarjeta} aria-labelledby="mano-minimo">
          <div className={s.tarjetaCabeza}>
            <h2 id="mano-minimo">Lo mínimo para crear el borrador</h2>
            <span className={s.nota}>Lo demás se completa después.</span>
          </div>

          <div className={s.rejilla}>
            <CampoTexto
              className={porZona ? s.anchoTablet : s.ancho2}
              id="new-event-title"
              etiqueta="Título"
              obligatorio
              pista="El nombre que verá el público en la tienda."
              value={form.title}
              error={titleError}
              onChange={(event) => set('title', event.target.value)}
            />
            <CampoSeleccion
              id="new-event-venue"
              etiqueta="Recinto"
              obligatorio
              pista={
                map.status === 'loading'
                  ? 'Leyendo el plano.'
                  : map.status === 'ok'
                    ? `${venues.find((venue) => venue.id === form.venueId)?.city ?? ''} · ${map.seats.toLocaleString('es-MX')} lugares`
                    : undefined
              }
              value={form.venueId}
              error={venueError}
              onChange={(event) => set('venueId', event.target.value)}
            >
              <option value="">Elegir recinto</option>
              {venueOptions(venues).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                  {o.hint.includes('sin plano') ? ' · sin plano' : ''}
                </option>
              ))}
            </CampoSeleccion>
            <CampoFechaHora
              id="new-event-start"
              etiqueta="Inicio"
              obligatorio
              value={form.startDate}
              zona={zona}
              error={startError}
              onChange={(event) => set('startDate', event.target.value)}
            />
            {porZona ? null : (
              <>
                <CampoDinero
                  id="new-event-price"
                  etiqueta="Precio base"
                  obligatorio
                  pista="Por boleto, sin cargo por servicio ni IVA; el comprador los ve sumados."
                  value={form.basePrice}
                  error={priceError}
                  onChange={(event) => set('basePrice', event.target.value.replace(/[^0-9.]/g, ''))}
                />
                <CampoTexto
                  id="new-event-capacity"
                  etiqueta="Boletos a la venta"
                  obligatorio
                  inputMode="numeric"
                  pista={mapaNota}
                  value={form.capacity}
                  error={capacityError}
                  onChange={(event) => set('capacity', event.target.value.replace(/\D/g, ''))}
                />
              </>
            )}
          </div>

          {porZona ? (
            <fieldset className={s.zonas}>
              <legend>Precio por zona</legend>
              {map.status === 'ok' ? (
                <>
                  <p className={s.nota}>
                    Por boleto, sin cargo por servicio ni IVA; el comprador los ve sumados.
                  </p>
                  <div className={s.rejilla}>
                    {grupos.map((grupo) => {
                      const valor = form.prices[grupo.ids[0]!] ?? '';
                      return (
                        <CampoDinero
                          key={grupo.key}
                          id={`new-event-price-${grupo.key}`}
                          etiqueta={grupo.label}
                          obligatorio
                          value={valor}
                          error={
                            Number(valor) > 0
                              ? undefined
                              : valor !== ''
                                ? 'El precio tiene que ser mayor que $0.00.'
                                : attempted
                                  ? 'Escribe el precio.'
                                  : undefined
                          }
                          onChange={(event) => ponerPrecio(grupo.ids, event.target.value)}
                        />
                      );
                    })}
                  </div>
                  {sePuedeSeparar || (tasadas.length > 0 && !zonasListas && grupos.length > 2) ? (
                    <div className={s.acciones}>
                      {tasadas.length > 0 && !zonasListas && grupos.length > 2 ? (
                        <V4Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            ponerPrecio(
                              map.zonas.filter((z) => !(precioDe(z.id) > 0)).map((z) => z.id),
                              String(tasadas[0])
                            )
                          }
                        >
                          {`Poner ${formatTicketAmount(tasadas[0]!)} a las demás`}
                        </V4Button>
                      ) : null}
                      {sePuedeSeparar ? (
                        <V4Button type="button" variant="ghost" onClick={() => setSeparadas(true)}>
                          Poner precio por sección
                        </V4Button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className={s.nota}>
                  {map.status === 'loading'
                    ? 'Leyendo el plano del recinto.'
                    : form.venueId
                      ? 'Este recinto no tiene un plano con lugares. Complétalo en Recintos.'
                      : 'Elige el recinto y aquí salen sus zonas.'}
                </p>
              )}
            </fieldset>
          ) : null}

          <details className={s.avanzado}>
            <summary>
              Avanzado
              <V4Icon name="caret-down" size={16} />
            </summary>
            <div className={s.rejilla}>
              <CampoTexto
                className={s.ancho2}
                etiqueta="Descripción"
                placeholder="Opcional"
                value={form.description}
                onChange={(event) => set('description', event.target.value)}
              />
              <CampoFechaHora
                etiqueta="Fin"
                value={form.endDate}
                zona={zona}
                error={endError}
                onChange={(event) => set('endDate', event.target.value)}
              />
              <CampoFechaHora
                etiqueta="Inicio de venta"
                value={form.salesStartAt}
                zona={zona}
                error={salesError}
                onChange={(event) => set('salesStartAt', event.target.value)}
              />
              <CampoFechaHora
                etiqueta="Fin de venta"
                value={form.salesEndAt}
                zona={zona}
                error={salesError}
                onChange={(event) => set('salesEndAt', event.target.value)}
              />
              <div className={s.campoSeg}>
                <V4Segmented
                  label="Tipo de evento"
                  value={form.type}
                  options={[
                    { value: 'single', label: 'Único' },
                    { value: 'series', label: 'Serie' },
                    { value: 'residency', label: 'Residencia' },
                  ]}
                  onChange={(type) => set('type', type)}
                />
              </div>
              {form.type === 'series' ? (
                <CampoTexto
                  etiqueta="Fechas"
                  inputMode="numeric"
                  pista="Se crea una función por semana a partir del inicio. Para otras fechas usa «Varias fechas» en el menú."
                  value={form.seriesCount}
                  onChange={(event) => set('seriesCount', event.target.value.replace(/\D/g, ''))}
                />
              ) : null}
              {form.type === 'residency' ? (
                <>
                  <CampoSeleccion
                    etiqueta="Frecuencia"
                    value={form.frequency}
                    onChange={(event) => set('frequency', event.target.value as Frequency)}
                  >
                    <option value="daily">Diaria</option>
                    <option value="weekly">Semanal</option>
                    <option value="biweekly">Quincenal</option>
                    <option value="monthly">Mensual</option>
                  </CampoSeleccion>
                  <CampoTexto
                    etiqueta="Funciones"
                    inputMode="numeric"
                    value={form.residencyCount}
                    onChange={(event) =>
                      set('residencyCount', event.target.value.replace(/\D/g, ''))
                    }
                  />
                </>
              ) : null}
            </div>
            {seriesError ? <p className={s.errorGeneral}>{seriesError}</p> : null}
          </details>
        </section>
      ) : null}

      {error ? (
        <p className={s.errorGeneral} role="alert">
          {error}
        </p>
      ) : null}

      {canCreate ? (
        <div className={s.barra}>
          <span
            aria-live="polite"
            data-vacia={(porZona ? tasadas.length : capacity > 0 && price > 0) ? undefined : ''}
          >
            {porZona && tasadas.length ? (
              <>
                <b>{map.seats.toLocaleString('es-MX')} lugares</b>
                {' · '}
                {tasadas.length < map.zonas.length ? (
                  `faltan ${map.zonas.length - tasadas.length} precios`
                ) : Math.min(...tasadas) === Math.max(...tasadas) ? (
                  <b>{formatTicketAmount(tasadas[0]!)}</b>
                ) : (
                  <>
                    <b>{formatTicketAmount(Math.min(...tasadas))}</b> a{' '}
                    <b>{formatTicketAmount(Math.max(...tasadas))}</b>
                  </>
                )}
              </>
            ) : !porZona && capacity > 0 && price > 0 ? (
              <>
                <b>{capacity.toLocaleString('es-MX')} boletos</b>
                {' · '}
                <b>{formatTicketAmount(price)}</b> cada uno
              </>
            ) : (
              <>Llena lo mínimo y crea el borrador; nada sale a la venta todavía.</>
            )}
          </span>
          <V4Button variant="primary" type="button" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Creando…' : 'Crear evento'}
          </V4Button>
        </div>
      ) : null}
    </div>
  );
}
