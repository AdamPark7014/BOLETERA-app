'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  eventTimeZone,
  fieldToInstant,
  fieldToIso,
  fieldToIsoKeeping,
  instantToField,
  moveInstantKeepingClock,
  resolveVenueZone,
  zoneCity,
  zoneMismatch,
} from '@boletera/shared';
import { V4Button, V4Icon, V4Skeleton, V4State } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import {
  getEventHub,
  listVenues,
  publishEvent,
  venueOptions,
  type EventHub,
  type VenueOption,
} from '@/lib/platform-api';
import { CampoArea, CampoFechaHora, CampoSeleccion, CampoTexto } from '../../../_v5/campos';
import { AnonymousView, NoOrgView, useSession } from '../../_shared/api-state';
import { AdminFrame } from '../../_ticket/AdminFrame';
import { asRecord, readString } from '../../_ticket/read';
import {
  formularioTrasGuardar,
  seccionDeParametro,
  seccionesModificadas,
  validarSeccion,
  type FormState,
  type SeccionEdicion,
  type SeccionGuardable,
} from '../../_editar/editar-logica';
import { EventoArte } from '../../../_listas/EventoArte';
import { ArtistsSection } from './ArtistsSection';
import { BuyerTypesSection } from './BuyerTypesSection';
import { CabezaEdicion } from './CabezaEdicion';
import {
  BarraAccion,
  Dialogo,
  FilaInterruptor,
  Tarjeta,
  campoSobreLaBarra,
  useBordesDeTira,
  type EstadoBarra,
} from './componentes';
import { PublicarPanel, type PublishValidation } from './PublicarPanel';
import { useAvisoSalida } from './useAvisoSalida';
import own from './edit-sections.module.scss';

type SectionKey = SeccionEdicion;

/**
 * Pestañas de la edición. Quien puede editar el evento ve todas; quien solo puede mirar (gestor
 * de recinto) ve únicamente artistas y tipos de comprador, en solo lectura.
 */
function sectionTabs(canManage: boolean): { id: SectionKey; label: string }[] {
  const cast: { id: SectionKey; label: string }[] = [
    { id: 'artists', label: 'Artistas' },
    { id: 'buyers', label: 'Tipos de comprador' },
  ];
  if (!canManage) return cast;
  return [
    { id: 'basics', label: 'Datos' },
    { id: 'schedule', label: 'Horarios' },
    { id: 'policies', label: 'Políticas' },
    ...cast,
    { id: 'publish', label: 'Publicar' },
  ];
}

const CATEGORIES = [
  { value: 'MUSIC', label: 'Música' },
  { value: 'SPORTS', label: 'Deportes' },
  { value: 'THEATER', label: 'Teatro' },
  { value: 'COMEDY', label: 'Comedia' },
  { value: 'CONFERENCE', label: 'Conferencia' },
  { value: 'WORKSHOP', label: 'Taller' },
  { value: 'FESTIVAL', label: 'Festival' },
  { value: 'FAMILY', label: 'Familiar' },
  { value: 'STANDUP', label: 'Stand-up' },
  { value: 'CINEMA', label: 'Cine' },
  { value: 'OTHER', label: 'Otro' },
];

/**
 * Zona del EVENTO: la guardada en el evento (`Event.timezone`) y, solo si falta, la de su recinto. Ahí se leen, se
 * muestran y se guardan sus fechas (no la del navegador). Una zona distinta a la del recinto no se corrige sola: la
 * hora de boletos ya vendidos está impresa en ella; se avisa y quien edita decide.
 */
function zonaDeEvento(event: Record<string, unknown>): string {
  const venue = event.venue as { timezone?: string | null } | null | undefined;
  return eventTimeZone({ timezone: event.timezone as string | null | undefined, venue });
}

function readPolicies(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') return {};
  const policies = (meta as Record<string, unknown>).eventPolicies;
  return policies && typeof policies === 'object' ? (policies as Record<string, unknown>) : {};
}

function hubToForm(hub: EventHub): FormState {
  const event = hub.event as Record<string, unknown>;
  const zona = zonaDeEvento(event);
  const toLocalInput = (iso: string | Date | null | undefined) => instantToField(iso, zona);
  const meta = event.metadata;
  const policies = readPolicies(meta);
  const explanation =
    meta &&
    typeof meta === 'object' &&
    typeof (meta as Record<string, unknown>).capacityExplanation === 'string'
      ? String((meta as Record<string, unknown>).capacityExplanation)
      : '';
  return {
    title: String(event.title ?? ''),
    description: String(event.description ?? ''),
    imageUrl: String(event.image ?? ''),
    category: String(event.category ?? 'MUSIC'),
    rating: String(event.rating ?? ''),
    venueId: String(event.venueId ?? (event.venue as { id?: string } | undefined)?.id ?? ''),
    startDate: toLocalInput(event.startsAt as string),
    doorsAt: toLocalInput(event.doorsAt as string | null),
    salesStartAt: toLocalInput(event.salesStartAt as string | null),
    salesEndAt: toLocalInput(event.salesEndAt as string | null),
    totalCapacity: String(event.totalCapacity ?? ''),
    allowResale: Boolean(event.allowResale ?? true),
    transferAllowed: Boolean(event.transferAllowed ?? true),
    refundable: Boolean(event.refundable ?? true),
    resaleMaxPercent: policies.resaleMaxPercent != null ? String(policies.resaleMaxPercent) : '',
    resaleDeadline: policies.resaleDeadline ? toLocalInput(String(policies.resaleDeadline)) : '',
    refundDeadline: policies.refundDeadline ? toLocalInput(String(policies.refundDeadline)) : '',
    transferDeadline: policies.transferDeadline
      ? toLocalInput(String(policies.transferDeadline))
      : '',
    minAge: typeof policies.minAge === 'number' ? String(policies.minAge) : '',
    ticketFromAge: typeof policies.ticketFromAge === 'number' ? String(policies.ticketFromAge) : '',
    refundTerms:
      meta && typeof (meta as Record<string, unknown>).cancellationPolicy === 'string'
        ? String((meta as Record<string, unknown>).cancellationPolicy)
        : '',
    capacityExplanation: explanation,
  };
}

type Aviso = { tono: 'ok' | 'error'; texto: string };

function mensajeDe(cause: unknown, porOmision: string): string {
  return cause instanceof ApiError
    ? cause.userMessage
    : cause instanceof Error
      ? cause.message
      : porOmision;
}

export default function EditEventPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <EditBody />
      </AdminFrame>
    </Suspense>
  );
}

function EditBody() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const token = session.token;
  const canManage = hasCapability(session.role, 'events.manage');
  // Artistas y tipos de comprador también los ve (solo lectura) quien no edita el evento.
  const canSeeCast = hasCapability(session.role, 'artists.view');
  const canEditCast = hasCapability(session.role, 'artists.manage');

  const [hub, setHub] = useState<EventHub | null>(null);
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const searchParams = useSearchParams();
  // Desde el resumen y tras crear el evento se llega directo a la lista de lo que falta: ?seccion=publicar.
  const [section, setSection] = useState<SectionKey>(() =>
    seccionDeParametro(searchParams.get('seccion'))
  );
  const tabs = sectionTabs(canManage);
  // Quien no edita el evento solo tiene las pestañas de artistas y tipos; empieza en la primera.
  const activeTab: SectionKey = tabs.some((tab) => tab.id === section)
    ? section
    : (tabs[0]?.id ?? 'basics');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<PublishValidation | null>(null);
  const [validationState, setValidationState] = useState<'idle' | 'loading' | 'error' | 'ready'>(
    'idle'
  );
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateDate, setDuplicateDate] = useState('');
  const [duplicateTitle, setDuplicateTitle] = useState('');
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<{ totalSeats: number; sections: number } | null>(null);
  // Una vez abiertas, las secciones de artistas y tipos siguen montadas (ocultas) para no perder lo
  // que se estaba escribiendo al cambiar de pestaña.
  const [opened, setOpened] = useState({ artists: false, buyers: false });
  // Cambios sin guardar de las dos pestañas que se guardan solas con su botón.
  const [artistasSinGuardar, setArtistasSinGuardar] = useState(false);
  const [tiposSinGuardar, setTiposSinGuardar] = useState(false);
  // Un segundo toque rápido no manda otra petición: el candado se cierra en el mismo instante del toque
  // (el estado `saving` tarda un cuadro en reflejarse).
  const candado = useRef(false);
  // Lo último que se pintó y lo último que dijo el servidor, para no perder lo tecleado en otras pestañas al guardar.
  const formRef = useRef<FormState | null>(null);
  formRef.current = form;
  const baseRef = useRef<FormState | null>(null);
  const zonaRef = useRef<string | null>(null);

  const reload = useCallback(
    async (opciones?: { guardada?: SeccionGuardable | null }) => {
      if (!token || !id) return;
      const silencioso = Boolean(opciones);
      if (!silencioso) setLoading(true);
      setError(null);
      try {
        const [hubData, venueList] = await Promise.all([
          getEventHub(token, id),
          listVenues(token).catch(() => [] as VenueOption[]),
        ]);
        const nueva = hubToForm(hubData);
        const zona = zonaDeEvento(hubData.event as Record<string, unknown>);
        const actual = formRef.current;
        const anterior = baseRef.current;
        // Al guardar una pestaña, lo que está sin guardar en las otras se conserva (si la zona no cambió).
        const conservar = Boolean(actual && anterior && zonaRef.current === zona);
        setHub(hubData);
        setVenues(venueList);
        setForm(
          silencioso && actual && anterior
            ? formularioTrasGuardar(nueva, actual, anterior, opciones?.guardada ?? null, conservar)
            : nueva
        );
        baseRef.current = nueva;
        zonaRef.current = zona;
        setDuplicateTitle(`${String((hubData.event as { title?: string }).title ?? '')} (copia)`);
      } catch (cause) {
        if (silencioso) {
          setAviso({
            tono: 'error',
            texto:
              'Se guardó, pero no pudimos actualizar la pantalla. Recárgala para ver lo último.',
          });
        } else {
          setError(cause);
          setHub(null);
          setForm(null);
        }
      } finally {
        if (!silencioso) setLoading(false);
      }
    },
    [token, id]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadValidation = useCallback(async () => {
    if (!token || !id) return;
    setValidationState('loading');
    try {
      const data = await adminApi<PublishValidation>(
        `/events/manage/${id}/publish-validation`,
        token
      );
      setValidation(data);
      setValidationState('ready');
    } catch {
      setValidation(null);
      setValidationState('error');
    }
  }, [token, id]);

  useEffect(() => {
    if (section === 'publish') void loadValidation();
  }, [section, loadValidation]);

  useEffect(() => {
    if (activeTab !== 'artists' && activeTab !== 'buyers') return;
    setOpened((seen) => (seen[activeTab] ? seen : { ...seen, [activeTab]: true }));
  }, [activeTab]);

  // Zona del recinto: la del evento al abrirlo y, si se cambia de recinto, la del nuevo. Lo que se teclea se lee en ella.
  const evento = (hub?.event ?? {}) as Record<string, unknown>;
  const zonaOriginal = zonaDeEvento(evento);
  // Solo si se elige OTRO recinto se lee en su zona; con el mismo recinto manda la zona guardada del evento.
  const cambioRecinto = Boolean(form?.venueId) && form?.venueId !== String(evento.venueId ?? '');
  const zonaForm = cambioRecinto
    ? resolveVenueZone(venues.find((v) => v.id === form?.venueId)?.timezone ?? zonaOriginal)
    : zonaOriginal;
  const desajusteZona = hub
    ? zoneMismatch({
        timezone: evento.timezone as string | null | undefined,
        venue: evento.venue as { timezone?: string | null } | null | undefined,
        startsAt: evento.startsAt as string | null | undefined,
      })
    : null;

  // Qué pestañas tienen cambios sin guardar (se marcan con un punto) y si hay algo que avisar al salir.
  const base = useMemo(() => (hub ? hubToForm(hub) : null), [hub]);
  const modificadas = useMemo(
    () => (form && base ? seccionesModificadas(form, base) : []),
    [form, base]
  );
  const hayCambios = modificadas.length > 0 || artistasSinGuardar || tiposSinGuardar;
  const { dialogo: dialogoSalida } = useAvisoSalida(hayCambios);

  const tira = useRef<HTMLDivElement>(null);
  const bordes = useBordesDeTira(tira, `${tabs.length}-${hub ? 'listo' : 'espera'}`);
  // En el teléfono la pestaña activa queda a la vista dentro de la tira que se desliza.
  useEffect(() => {
    const tiraEl = tira.current;
    const activa = tiraEl?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!tiraEl || !activa || tiraEl.scrollWidth <= tiraEl.clientWidth) return;
    const a = activa.getBoundingClientRect();
    const t = tiraEl.getBoundingClientRect();
    tiraEl.scrollLeft += a.left - t.left - (t.width - a.width) / 2;
  }, [activeTab, hub]);

  function elegirSeccion(siguiente: SectionKey) {
    setSection(siguiente);
    setAviso(null);
  }

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setAviso(null);
  }

  async function saveSection(target: SeccionGuardable) {
    if (!token || !id || !form || !canManage || saving || candado.current) return;
    const errors = validarSeccion(target, form, (campo) => fieldToInstant(campo, zonaForm));
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      const first = Object.keys(errors)[0];
      window.setTimeout(() => document.getElementById(`edit-${first}`)?.focus(), 0);
      return;
    }
    candado.current = true;
    setSaving(true);
    setAviso(null);
    try {
      let body: Record<string, unknown> = {};
      if (target === 'basics') {
        body = {
          title: form.title.trim(),
          description: form.description,
          imageUrl: form.imageUrl.trim() || undefined,
          venueId: form.venueId,
          category: form.category,
          rating: form.rating.trim() || null,
          totalCapacity: Number(form.totalCapacity),
          capacityExplanation: form.capacityExplanation.trim() || null,
        };
        // Al cambiar de recinto con otra zona se conserva la hora que se leía y cambia el instante; el API además
        // pasa la zona del evento a la del recinto nuevo.
        if (form.venueId !== String(evento.venueId ?? '') && zonaForm !== zonaOriginal) {
          const mover = (valor: unknown) =>
            moveInstantKeepingClock(valor as string, zonaOriginal, zonaForm);
          const politicas = readPolicies(evento.metadata);
          body = {
            ...body,
            ...(evento.startsAt ? { startDate: mover(evento.startsAt) } : {}),
            ...(evento.doorsAt ? { doorsAt: mover(evento.doorsAt) } : {}),
            ...(evento.salesStartAt ? { salesStartAt: mover(evento.salesStartAt) } : {}),
            ...(evento.salesEndAt ? { salesEndAt: mover(evento.salesEndAt) } : {}),
            policies: {
              ...(politicas.resaleDeadline
                ? { resaleDeadline: mover(politicas.resaleDeadline) }
                : {}),
              ...(politicas.refundDeadline
                ? { refundDeadline: mover(politicas.refundDeadline) }
                : {}),
              ...(politicas.transferDeadline
                ? { transferDeadline: mover(politicas.transferDeadline) }
                : {}),
            },
          };
        }
      } else if (target === 'schedule') {
        // `fieldToIsoKeeping`: si no se tocó el campo se manda el instante original, sin moverlo ni un minuto.
        const guardar = (campo: string, original: unknown) =>
          campo ? fieldToIsoKeeping(campo, original as string | null, zonaForm) : null;
        body = {
          startDate: guardar(form.startDate, evento.startsAt),
          doorsAt: guardar(form.doorsAt, evento.doorsAt),
          salesStartAt: guardar(form.salesStartAt, evento.salesStartAt),
          salesEndAt: guardar(form.salesEndAt, evento.salesEndAt),
        };
      } else if (target === 'policies') {
        body = {
          allowResale: form.allowResale,
          transferAllowed: form.transferAllowed,
          refundable: form.refundable,
          policies: {
            resaleMaxPercent: form.resaleMaxPercent === '' ? null : Number(form.resaleMaxPercent),
            resaleDeadline: form.resaleDeadline
              ? fieldToIsoKeeping(
                  form.resaleDeadline,
                  readPolicies(evento.metadata).resaleDeadline as string | undefined,
                  zonaForm
                )
              : null,
            refundDeadline: form.refundDeadline
              ? fieldToIsoKeeping(
                  form.refundDeadline,
                  readPolicies(evento.metadata).refundDeadline as string | undefined,
                  zonaForm
                )
              : null,
            transferDeadline: form.transferDeadline
              ? fieldToIsoKeeping(
                  form.transferDeadline,
                  readPolicies(evento.metadata).transferDeadline as string | undefined,
                  zonaForm
                )
              : null,
            minAge: form.minAge.trim() === '' ? null : Number(form.minAge),
            ticketFromAge: form.ticketFromAge.trim() === '' ? null : Number(form.ticketFromAge),
            refundTerms: form.refundTerms.trim() || null,
          },
        };
      }
      await adminApi(`/events/manage/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      await reload({ guardada: target });
      setAviso((actual) => actual ?? { tono: 'ok', texto: 'Guardado.' });
      if (section === 'publish') await loadValidation();
    } catch (cause) {
      setAviso({ tono: 'error', texto: mensajeDe(cause, 'No se pudo guardar.') });
    } finally {
      candado.current = false;
      setSaving(false);
    }
  }

  /**
   * «Pasar a la zona del recinto»: el evento queda en la zona de su recinto y cada fecha conserva la hora que se leía
   * (el instante cambia). Si ya hay compras, la API lo rechaza (la hora está impresa en los boletos) y se muestra su aviso.
   */
  async function pasarAZonaDelRecinto() {
    if (!token || !id || !canManage || saving || candado.current || !desajusteZona) return;
    const destino = desajusteZona.venueZone;
    const mover = (valor: unknown): string | undefined =>
      (valor ? moveInstantKeepingClock(valor as string, zonaOriginal, destino) : null) ?? undefined;
    const politicas = readPolicies(evento.metadata);
    const fechas: Record<string, string | undefined> = {
      startDate: mover(evento.startsAt),
      doorsAt: mover(evento.doorsAt),
      salesStartAt: mover(evento.salesStartAt),
      salesEndAt: mover(evento.salesEndAt),
    };
    const plazos: Record<string, string | undefined> = {
      resaleDeadline: mover(politicas.resaleDeadline),
      refundDeadline: mover(politicas.refundDeadline),
      transferDeadline: mover(politicas.transferDeadline),
    };
    const sinVacios = (o: Record<string, string | undefined>) =>
      Object.fromEntries(Object.entries(o).filter(([, v]) => v));
    candado.current = true;
    setSaving(true);
    setAviso(null);
    try {
      await adminApi(`/events/manage/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          timezone: destino,
          ...sinVacios(fechas),
          ...(Object.values(plazos).some(Boolean) ? { policies: sinVacios(plazos) } : {}),
        }),
      });
      // La zona cambió: lo que estaba tecleado se leía en la zona vieja, así que todo toma lo del servidor.
      await reload({ guardada: null });
      setAviso({
        tono: 'ok',
        texto: `Listo: el evento ahora usa la hora de ${zoneCity(destino)}.`,
      });
    } catch (cause) {
      setAviso({ tono: 'error', texto: mensajeDe(cause, 'No se pudo cambiar la zona.') });
    } finally {
      candado.current = false;
      setSaving(false);
    }
  }

  async function syncCapacity() {
    if (!token || !id || !canManage || saving || candado.current) return;
    candado.current = true;
    setSaving(true);
    setAviso(null);
    try {
      const result = await adminApi<{ totalCapacity: number; mapSeats: number }>(
        `/events/manage/${id}/sync-capacity`,
        token,
        { method: 'POST', body: '{}' }
      );
      await reload({ guardada: 'basics' });
      await loadValidation();
      setAviso({
        tono: 'ok',
        texto: `Cupo igualado al mapa: ${result.totalCapacity.toLocaleString('es-MX')} butacas.`,
      });
    } catch (cause) {
      setAviso({ tono: 'error', texto: mensajeDe(cause, 'No se pudo igualar el cupo.') });
    } finally {
      candado.current = false;
      setSaving(false);
    }
  }

  async function runPublish() {
    if (!token || !id || !canManage || publishing || candado.current) return;
    candado.current = true;
    setPublishing(true);
    setAviso(null);
    try {
      const result = await publishEvent(token, id);
      setPublished(result);
      await reload({ guardada: null });
      await loadValidation();
    } catch (cause) {
      const body = cause instanceof ApiError ? cause.body : null;
      const blockers =
        body && typeof body === 'object' && Array.isArray((body as { blockers?: unknown }).blockers)
          ? (body as { blockers: unknown[] }).blockers
              .map((b) =>
                b && typeof b === 'object' ? String((b as { message?: unknown }).message ?? '') : ''
              )
              .filter(Boolean)
          : [];
      const texto = mensajeDe(cause, 'No se pudo publicar. Revisa la conexión.');
      setAviso({
        tono: 'error',
        texto: blockers.length > 0 ? `${texto} ${blockers.join(' ')}` : texto,
      });
    } finally {
      candado.current = false;
      setPublishing(false);
    }
  }

  async function runDuplicate() {
    if (!token || !id || !canManage || duplicating || candado.current) return;
    if (!duplicateDate) {
      setFieldErrors({ duplicateDate: 'Indica la nueva fecha.' });
      return;
    }
    candado.current = true;
    setDuplicating(true);
    setDuplicateError(null);
    try {
      const created = await adminApi<{ id: string }>(`/events/manage/${id}/duplicate`, token, {
        method: 'POST',
        body: JSON.stringify({
          startDate: fieldToIso(duplicateDate, zonaOriginal),
          title: duplicateTitle.trim() || undefined,
        }),
      });
      router.push(`/events/${created.id}/edit`);
    } catch (cause) {
      setDuplicateError(mensajeDe(cause, 'No se pudo duplicar.'));
    } finally {
      candado.current = false;
      setDuplicating(false);
    }
  }

  const missing = error instanceof ApiError && error.isNotFound;

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (missing) {
    return (
      <V4State
        title="No encontramos este evento"
        icon="calendar-blank"
        action={
          <V4Button as={Link} href="/events" variant="primary">
            Ver eventos
          </V4Button>
        }
      >
        Puede que se haya eliminado o que el enlace esté mal.
      </V4State>
    );
  }
  if (error) {
    const sinPermiso = error instanceof ApiError && error.isForbidden && !error.isOrgDenied;
    return (
      <V4State
        kind="error"
        title={sinPermiso ? 'Tu rol no puede abrir este evento' : 'No se pudo abrir la edición'}
        icon={sinPermiso ? 'lock-simple' : 'warning'}
        action={
          sinPermiso ? (
            <V4Button as={Link} href="/events" variant="secondary">
              Ver eventos
            </V4Button>
          ) : (
            <V4Button variant="primary" onClick={() => void reload()}>
              Reintentar
            </V4Button>
          )
        }
      >
        {sinPermiso
          ? 'Pide a un administrador el permiso para editar eventos.'
          : 'Revisa tu conexión e inténtalo de nuevo.'}
      </V4State>
    );
  }
  if (loading || !form || !hub || !token || !id) {
    return (
      <div className={own.pagina} aria-busy="true" aria-label="Cargando edición">
        <V4Skeleton height={20} width={260} radius={8} />
        <V4Skeleton height={168} radius={24} />
        <V4Skeleton height={48} radius={12} />
        <V4Skeleton height={320} radius={22} />
      </div>
    );
  }

  if (!canManage && !canSeeCast) {
    return (
      <V4State
        title="Sin permiso"
        icon="lock-simple"
        action={
          <V4Button as={Link} href={`/events/${id}`} variant="secondary">
            Volver al evento
          </V4Button>
        }
      >
        Tu rol no puede editar eventos.
      </V4State>
    );
  }

  const eventRow = asRecord(hub.event);
  const venueChoices = venueOptions(venues);

  /** Estado de la barra de acción de una pestaña que se guarda con el botón de la página. */
  function estadoDe(target: SeccionGuardable): EstadoBarra {
    if (saving) return { tono: 'guardando', texto: 'Guardando…' };
    if (aviso?.tono === 'error') return { tono: 'error', texto: aviso.texto };
    if (Object.keys(fieldErrors).length > 0) {
      return { tono: 'error', texto: 'Revisa los campos marcados.' };
    }
    if (modificadas.includes(target)) return { tono: 'cambios', texto: 'Cambios sin guardar' };
    if (aviso) return { tono: 'ok', texto: aviso.texto };
    return { tono: 'limpio', texto: 'Sin cambios por guardar' };
  }

  function barraDe(target: SeccionGuardable, etiqueta: string) {
    return (
      <BarraAccion estado={estadoDe(target)}>
        <V4Button
          variant="primary"
          onClick={() => void saveSection(target)}
          disabled={saving || !modificadas.includes(target)}
        >
          {saving ? 'Guardando…' : etiqueta}
        </V4Button>
      </BarraAccion>
    );
  }

  const imagenActual = readString(eventRow.bannerImage) ?? readString(eventRow.image);

  return (
    <div className={own.pagina} onFocusCapture={campoSobreLaBarra}>
      <CabezaEdicion
        event={hub.event}
        eventId={id}
        puedeDuplicar={canManage}
        duplicarAbierto={duplicateOpen}
        onDuplicar={() => {
          setDuplicateError(null);
          setDuplicateOpen(true);
        }}
      />

      <nav
        className={own.pestanas}
        aria-label="Secciones de edición"
        data-izq={bordes.izq ? '' : undefined}
        data-der={bordes.der ? '' : undefined}
      >
        <div ref={tira} className={own.pestanasLista} data-scroll-x>
          {tabs.map((tab) => {
            const sinGuardar =
              (tab.id === 'basics' || tab.id === 'schedule' || tab.id === 'policies') &&
              modificadas.includes(tab.id)
                ? true
                : (tab.id === 'artists' && artistasSinGuardar) ||
                  (tab.id === 'buyers' && tiposSinGuardar);
            const activa = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={activa ? own.pestanaOn : own.pestana}
                aria-current={activa ? 'true' : undefined}
                onClick={() => elegirSeccion(tab.id)}
              >
                {tab.label}
                {sinGuardar ? (
                  <>
                    <span className={own.pestanaPunto} aria-hidden="true" />
                    <span className={own.soloLector}> (cambios sin guardar)</span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {desajusteZona && (activeTab === 'basics' || activeTab === 'schedule') ? (
        <div className={own.avisoZona} role="note">
          <V4Icon name="warning" size={20} />
          <div className={own.avisoZonaCuerpo}>
            <p className={own.avisoZonaTexto}>{desajusteZona.message}</p>
            <p className={own.avisoZonaNota}>
              Las horas de este evento se leen y se guardan en la zona del evento. Cámbiala solo si
              la zona está mal; si ya hay compras, la hora impresa en los boletos no se mueve.
            </p>
          </div>
          {canManage ? (
            <V4Button
              variant="secondary"
              onClick={() => void pasarAZonaDelRecinto()}
              disabled={saving}
            >
              {`Pasar a la zona de ${zoneCity(desajusteZona.venueZone)}`}
            </V4Button>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'basics' ? (
        <>
          <div className={own.dosColumnas}>
            <div className={own.columna}>
              <Tarjeta
                titulo="Lo esencial"
                descripcion="Cómo se presenta el evento en la tienda y en los boletos."
              >
                <div className={own.rejilla}>
                  <div className={own.completo}>
                    <CampoTexto
                      id="edit-title"
                      etiqueta="Título"
                      obligatorio
                      value={form.title}
                      onChange={(e) => setField('title', e.target.value)}
                      error={fieldErrors.title}
                    />
                  </div>
                  <div className={own.completo}>
                    <CampoArea
                      id="edit-description"
                      etiqueta="Descripción"
                      rows={5}
                      value={form.description}
                      onChange={(e) => setField('description', e.target.value)}
                    />
                  </div>
                  <CampoSeleccion
                    id="edit-category"
                    etiqueta="Categoría"
                    value={form.category}
                    onChange={(e) => setField('category', e.target.value)}
                  >
                    {CATEGORIES.map((categoria) => (
                      <option key={categoria.value} value={categoria.value}>
                        {categoria.label}
                      </option>
                    ))}
                  </CampoSeleccion>
                  <CampoTexto
                    id="edit-rating"
                    etiqueta="Clasificación"
                    nota="(opcional)"
                    placeholder="PG, AA, B15…"
                    value={form.rating}
                    onChange={(e) => setField('rating', e.target.value)}
                  />
                </div>
              </Tarjeta>
              <Tarjeta
                titulo="Imagen"
                descripcion="La que ve el comprador. El arte con recortes para cada pantalla se arma en su propio editor."
                accion={
                  <V4Button as={Link} href={`/events/${id}/arte`} variant="secondary" size="sm">
                    Editar el arte
                    <V4Icon name="arrow-right" size={14} />
                  </V4Button>
                }
              >
                <div className={own.imagen}>
                  <div className={own.imagenVista} aria-hidden="true">
                    <EventoArte
                      artwork={eventRow.artwork}
                      imagen={imagenActual}
                      variante="web"
                      sizes="(max-width: 720px) 90vw, 280px"
                      ancho={280}
                    />
                  </div>
                  <CampoTexto
                    id="edit-imageUrl"
                    etiqueta="Dirección de la imagen"
                    nota="(opcional)"
                    placeholder="https://…"
                    pista="Empieza con https:// o con /. Si hay arte propio, tiene prioridad."
                    value={form.imageUrl}
                    onChange={(e) => setField('imageUrl', e.target.value)}
                    error={fieldErrors.imageUrl}
                  />
                </div>
              </Tarjeta>
            </div>
            <div className={own.columna}>
              <Tarjeta titulo="Recinto y cupo" descripcion="Dónde es y cuántos boletos caben.">
                <div className={own.rejilla}>
                  <div className={own.completo}>
                    <CampoSeleccion
                      id="edit-venueId"
                      etiqueta="Recinto"
                      obligatorio
                      value={form.venueId}
                      error={fieldErrors.venueId}
                      onChange={(e) => setField('venueId', e.target.value)}
                    >
                      <option value="">Elegir recinto</option>
                      {/* Si la lista no cargó, el recinto guardado sigue a la vista: no parece vacío. */}
                      {form.venueId && !venueChoices.some((v) => v.value === form.venueId) ? (
                        <option value={form.venueId}>
                          {(evento.venue as { name?: string } | undefined)?.name ??
                            'Recinto actual'}
                        </option>
                      ) : null}
                      {venueChoices.map((venue) => (
                        <option key={venue.value} value={venue.value}>
                          {venue.hint ? `${venue.label} · ${venue.hint}` : venue.label}
                        </option>
                      ))}
                    </CampoSeleccion>
                  </div>
                  <div className={own.completo}>
                    <CampoTexto
                      id="edit-totalCapacity"
                      etiqueta="Cupo"
                      obligatorio
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={form.totalCapacity}
                      onChange={(e) => setField('totalCapacity', e.target.value)}
                      error={fieldErrors.totalCapacity}
                    />
                  </div>
                  <div className={own.completo}>
                    <CampoArea
                      id="edit-capacityExplanation"
                      etiqueta="Explicación si el cupo no coincide con el mapa"
                      nota="(opcional)"
                      rows={3}
                      placeholder="Mínimo 20 caracteres si el desfase es intencional."
                      value={form.capacityExplanation}
                      onChange={(e) => setField('capacityExplanation', e.target.value)}
                      error={fieldErrors.capacityExplanation}
                    />
                  </div>
                </div>
              </Tarjeta>
            </div>
          </div>
          {barraDe('basics', 'Guardar datos')}
        </>
      ) : null}

      {activeTab === 'schedule' ? (
        <>
          <div className={own.dosColumnas} data-iguales="">
            <Tarjeta
              titulo="El evento"
              descripcion={`Cuándo empieza y cuándo abren las puertas. Las horas se leen en la zona de ${zoneCity(zonaForm)}.`}
            >
              <div className={own.rejilla}>
                <div className={own.completo}>
                  <CampoFechaHora
                    id="edit-startDate"
                    etiqueta="Inicio"
                    obligatorio
                    zona={zonaForm}
                    value={form.startDate}
                    onChange={(e) => setField('startDate', e.target.value)}
                    error={fieldErrors.startDate}
                  />
                </div>
                <div className={own.completo}>
                  <CampoFechaHora
                    id="edit-doorsAt"
                    etiqueta="Apertura de puertas"
                    nota="(opcional)"
                    zona={zonaForm}
                    value={form.doorsAt}
                    onChange={(e) => setField('doorsAt', e.target.value)}
                  />
                </div>
              </div>
            </Tarjeta>
            <Tarjeta
              titulo="La venta"
              descripcion="Cuándo se abre y cuándo se cierra la venta. Debe cerrar antes del inicio."
            >
              <div className={own.rejilla}>
                <div className={own.completo}>
                  <CampoFechaHora
                    id="edit-salesStartAt"
                    etiqueta="Venta abre"
                    nota="(opcional)"
                    zona={zonaForm}
                    value={form.salesStartAt}
                    onChange={(e) => setField('salesStartAt', e.target.value)}
                  />
                </div>
                <div className={own.completo}>
                  <CampoFechaHora
                    id="edit-salesEndAt"
                    etiqueta="Venta cierra"
                    nota="(opcional)"
                    zona={zonaForm}
                    value={form.salesEndAt}
                    onChange={(e) => setField('salesEndAt', e.target.value)}
                    error={fieldErrors.salesEndAt}
                  />
                </div>
              </div>
            </Tarjeta>
          </div>
          {barraDe('schedule', 'Guardar horarios')}
        </>
      ) : null}

      {activeTab === 'policies' ? (
        <>
          <div className={own.dosColumnas} data-iguales="">
            <Tarjeta
              titulo="Reembolsos"
              descripcion="Si el comprador puede pedir su dinero de vuelta."
            >
              <FilaInterruptor
                etiqueta="Permitir reembolso"
                pista="Puede pedirlo hasta el plazo de abajo."
                encendido={form.refundable}
                onChange={(next) => setField('refundable', next)}
              />
              <CampoFechaHora
                id="edit-refundDeadline"
                etiqueta="Fecha límite de reembolso"
                nota="(opcional)"
                zona={zonaForm}
                value={form.refundDeadline}
                onChange={(e) => setField('refundDeadline', e.target.value)}
              />
              <CampoArea
                id="edit-refundTerms"
                etiqueta="Condiciones de reembolso"
                rows={4}
                maxLength={1500}
                placeholder={
                  form.refundable
                    ? 'Ej. Devolvemos el boleto hasta 48 horas antes de la función, sin el cargo por servicio.'
                    : 'Ej. No hay reembolsos, salvo que el evento se cancele o cambie de fecha.'
                }
                value={form.refundTerms}
                onChange={(e) => setField('refundTerms', e.target.value)}
                error={fieldErrors.refundTerms}
              />
            </Tarjeta>
            <Tarjeta
              titulo="Transferencias"
              descripcion="Si el comprador puede pasar su boleto a otra persona."
            >
              <FilaInterruptor
                etiqueta="Permitir transferencia"
                pista="La otra persona recibe el boleto con su propio código."
                encendido={form.transferAllowed}
                onChange={(next) => setField('transferAllowed', next)}
              />
              <CampoFechaHora
                id="edit-transferDeadline"
                etiqueta="Fecha límite de transferencia"
                nota="(opcional)"
                zona={zonaForm}
                value={form.transferDeadline}
                onChange={(e) => setField('transferDeadline', e.target.value)}
              />
            </Tarjeta>
            <Tarjeta
              titulo="Reventa"
              descripcion="Si el comprador puede revender su boleto en la plataforma."
            >
              <FilaInterruptor
                etiqueta="Permitir reventa"
                pista="El precio de reventa no pasa del tope de abajo."
                encendido={form.allowResale}
                onChange={(next) => setField('allowResale', next)}
              />
              <div className={own.rejilla}>
                <CampoTexto
                  id="edit-resaleMaxPercent"
                  etiqueta="Tope de reventa"
                  nota="(opcional)"
                  type="number"
                  step="0.01"
                  min={0}
                  pista="Multiplicador del precio original, p. ej. 1.2 = 120 %."
                  value={form.resaleMaxPercent}
                  onChange={(e) => setField('resaleMaxPercent', e.target.value)}
                  error={fieldErrors.resaleMaxPercent}
                />
                <CampoFechaHora
                  id="edit-resaleDeadline"
                  etiqueta="Fecha límite de reventa"
                  nota="(opcional)"
                  zona={zonaForm}
                  value={form.resaleDeadline}
                  onChange={(e) => setField('resaleDeadline', e.target.value)}
                />
              </div>
            </Tarjeta>
            <Tarjeta
              titulo="Edades"
              descripcion="Quién puede entrar y desde qué edad se paga boleto."
            >
              <div className={own.rejilla}>
                <CampoTexto
                  id="edit-minAge"
                  etiqueta="Edad mínima para entrar"
                  nota="(opcional)"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99}
                  step={1}
                  pista="Vacío = todas las edades."
                  value={form.minAge}
                  onChange={(e) => setField('minAge', e.target.value)}
                  error={fieldErrors.minAge}
                />
                <CampoTexto
                  id="edit-ticketFromAge"
                  etiqueta="Pagan boleto desde"
                  nota="(opcional)"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99}
                  step={1}
                  pista="0 = todos; vacío = no se publica."
                  value={form.ticketFromAge}
                  onChange={(e) => setField('ticketFromAge', e.target.value)}
                  error={fieldErrors.ticketFromAge}
                />
              </div>
            </Tarjeta>
          </div>
          {barraDe('policies', 'Guardar políticas')}
        </>
      ) : null}

      {token && (opened.artists || activeTab === 'artists') ? (
        <div hidden={activeTab !== 'artists'}>
          <ArtistsSection
            eventId={id}
            token={token}
            canWrite={canEditCast}
            onDirtyChange={setArtistasSinGuardar}
          />
        </div>
      ) : null}

      {token && (opened.buyers || activeTab === 'buyers') ? (
        <div hidden={activeTab !== 'buyers'}>
          <BuyerTypesSection
            eventId={id}
            token={token}
            zones={hub.event.offers ?? []}
            canWrite={canEditCast}
            onDirtyChange={setTiposSinGuardar}
          />
        </div>
      ) : null}

      {activeTab === 'publish' ? (
        <>
          {aviso?.tono === 'error' ? (
            <p className={own.errorBanda} role="alert">
              <V4Icon name="warning" size={16} />
              {aviso.texto}
            </p>
          ) : aviso ? (
            <p className={own.okBanda} role="status">
              <V4Icon name="check-circle" size={16} />
              {aviso.texto}
            </p>
          ) : null}
          <PublicarPanel
            validation={validation}
            state={validationState}
            onRetry={() => void loadValidation()}
            onSyncCapacity={() => void syncCapacity()}
            onGoTab={(tab) => elegirSeccion(tab)}
            onPublish={() => void runPublish()}
            publishing={publishing}
            published={published}
            status={String((hub.event as { status?: string }).status ?? '')}
            slug={String((hub.event as { slug?: string }).slug ?? '')}
            venueId={String((hub.event as { venueId?: string }).venueId ?? '')}
            saving={saving}
            eventId={id}
            puedePublicar={canManage}
          />
        </>
      ) : null}

      {duplicateOpen && canManage ? (
        <Dialogo
          titulo="Duplicar evento"
          descripcion="La copia nace como borrador: no se vende hasta que la publiques."
          onCerrar={() => setDuplicateOpen(false)}
          pie={
            <>
              <V4Button variant="ghost" onClick={() => setDuplicateOpen(false)}>
                Cancelar
              </V4Button>
              <V4Button
                variant="primary"
                onClick={() => void runDuplicate()}
                disabled={duplicating}
              >
                {duplicating ? 'Duplicando…' : 'Crear borrador'}
              </V4Button>
            </>
          }
        >
          <div className={own.rejilla}>
            <div className={own.completo}>
              <CampoFechaHora
                id="edit-duplicateDate"
                etiqueta="Nueva fecha de inicio"
                obligatorio
                zona={zonaOriginal}
                value={duplicateDate}
                data-foco=""
                onChange={(e) => {
                  setDuplicateDate(e.target.value);
                  setFieldErrors((actual) => {
                    if (!actual.duplicateDate) return actual;
                    const siguiente = { ...actual };
                    delete siguiente.duplicateDate;
                    return siguiente;
                  });
                }}
                error={fieldErrors.duplicateDate}
              />
            </div>
            <div className={own.completo}>
              <CampoTexto
                id="edit-duplicateTitle"
                etiqueta="Título de la copia"
                value={duplicateTitle}
                onChange={(e) => setDuplicateTitle(e.target.value)}
              />
            </div>
          </div>
          {duplicateError ? (
            <p className={own.errorTexto} role="alert">
              <V4Icon name="warning" size={14} />
              {duplicateError}
            </p>
          ) : null}
        </Dialogo>
      ) : null}

      {dialogoSalida}
    </div>
  );
}
