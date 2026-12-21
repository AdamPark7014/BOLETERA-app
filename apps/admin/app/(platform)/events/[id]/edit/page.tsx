'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  eventTimeZone,
  fieldIssue,
  fieldToInstant,
  fieldToIso,
  fieldToIsoKeeping,
  instantToField,
  moveInstantKeepingClock,
  resolveVenueZone,
  zoneCity,
  zoneMismatch,
  zoneNote,
} from '@boletera/shared';
import { Field, ParameterCard, TicketButton, TicketState } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { WEB_URL } from '@/lib/web-url';
import {
  getEventHub,
  listVenues,
  publishEvent,
  venueOptions,
  type EventHub,
  type VenueOption,
} from '@/lib/platform-api';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../../_shared/api-state';
import { AdminFrame } from '../../_ticket/AdminFrame';
import { NotFound } from '../../_ticket/NotFound';
import { statusLabel } from '../../_ticket/read';
import { SheetSelect, Switch } from '../../_ticket/controls';
import styles from '../../_ticket/frame.module.scss';
import { ArtistsSection } from './ArtistsSection';
import { BuyerTypesSection } from './BuyerTypesSection';
import own from './edit-sections.module.scss';

type PublishCheck = {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'blocker';
  message: string;
  detail?: string;
  action?: { id: string; label: string; detail?: string };
};

type PublishValidation = {
  eventId: string;
  ready: boolean;
  progress: { total: number; passed: number; warnings: number; blockers: number };
  checks: PublishCheck[];
};

type SectionKey = 'basics' | 'schedule' | 'policies' | 'artists' | 'buyers' | 'publish';

/** Secciones que se guardan con el botón de la página (las de artistas y tipos se guardan solas). */
type SaveTarget = Exclude<SectionKey, 'artists' | 'buyers'>;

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

const SECTION_PARAMS: Record<string, SectionKey> = {
  datos: 'basics',
  horarios: 'schedule',
  politicas: 'policies',
  artistas: 'artists',
  tipos: 'buyers',
  publicar: 'publish',
};

function sectionFromParam(value: string | null): SectionKey {
  return (value && SECTION_PARAMS[value]) || 'basics';
}

type FormState = {
  title: string;
  description: string;
  imageUrl: string;
  category: string;
  rating: string;
  venueId: string;
  startDate: string;
  doorsAt: string;
  salesStartAt: string;
  salesEndAt: string;
  totalCapacity: string;
  allowResale: boolean;
  transferAllowed: boolean;
  refundable: boolean;
  resaleMaxPercent: string;
  resaleDeadline: string;
  refundDeadline: string;
  transferDeadline: string;
  /** Edad mínima para entrar; vacío = todas las edades. */
  minAge: string;
  /** Edad desde la que se paga boleto; vacío = no se publica. */
  ticketFromAge: string;
  capacityExplanation: string;
};

/** Entero de 0 a 99 o vacío; igual que valida el API. */
function ageError(value: string): string | undefined {
  if (value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? undefined : 'Escribe una edad de 0 a 99.';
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

/** Pista de un campo de fecha: la que ya tenía y, si el recinto no es de Ciudad de México, «Hora de Cancún». */
function pistaDeHora(zona: string, pista?: string, valor?: string): string | undefined {
  const dicha = zoneNote(zona);
  const problema = valor ? fieldIssue(valor, zona) : null;
  const partes = [
    pista,
    dicha ? `${dicha.charAt(0).toUpperCase()}${dicha.slice(1)}` : null,
    problema === 'gap'
      ? 'Esa hora no existe ese día por el cambio de horario; se guarda a la siguiente.'
      : problema === 'ambiguous'
        ? 'Esa hora ocurre dos veces por el cambio de horario; se guarda la primera.'
        : null,
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : undefined;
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
    capacityExplanation: explanation,
  };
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
    sectionFromParam(searchParams.get('seccion'))
  );
  const tabs = sectionTabs(canManage);
  // Quien no edita el evento solo tiene las pestañas de artistas y tipos; empieza en la primera.
  const activeTab: SectionKey = tabs.some((tab) => tab.id === section)
    ? section
    : (tabs[0]?.id ?? 'basics');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<PublishValidation | null>(null);
  const [validationState, setValidationState] = useState<'idle' | 'loading' | 'error' | 'ready'>(
    'idle'
  );
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateDate, setDuplicateDate] = useState('');
  const [duplicateTitle, setDuplicateTitle] = useState('');
  const [duplicating, setDuplicating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<{ totalSeats: number; sections: number } | null>(null);
  // Una vez abiertas, las secciones de artistas y tipos siguen montadas (ocultas) para no perder lo
  // que se estaba escribiendo al cambiar de pestaña.
  const [opened, setOpened] = useState({ artists: false, buyers: false });

  const reload = useCallback(async () => {
    if (!token || !id) return;
    setLoading(true);
    setError(null);
    try {
      const [hubData, venueList] = await Promise.all([
        getEventHub(token, id),
        listVenues(token).catch(() => [] as VenueOption[]),
      ]);
      setHub(hubData);
      setVenues(venueList);
      setForm(hubToForm(hubData));
      setDuplicateTitle(`${String((hubData.event as { title?: string }).title ?? '')} (copia)`);
    } catch (cause) {
      setError(cause);
      setHub(null);
      setForm(null);
    } finally {
      setLoading(false);
    }
  }, [token, id]);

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

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setSaveMsg(null);
  }

  function validateSection(target: SectionKey): Record<string, string> {
    if (!form) return {};
    const errors: Record<string, string> = {};
    if (target === 'basics') {
      if (form.title.trim().length < 3) errors.title = 'El título necesita al menos 3 caracteres.';
      if (!form.venueId) errors.venueId = 'Elige un recinto.';
      // La imagen no estorba para guardar el título o el cupo; la lista de «Publicar» sí la pide antes de salir a la venta.
      if (form.imageUrl.trim() && !/^(https?:\/\/|\/)/i.test(form.imageUrl.trim())) {
        errors.imageUrl = 'La dirección de la imagen empieza con https:// o con /.';
      }
      const capacity = Number(form.totalCapacity);
      if (!Number.isInteger(capacity) || capacity <= 0) {
        errors.totalCapacity = 'Indica un cupo mayor que cero.';
      }
    }
    if (target === 'schedule') {
      if (!form.startDate) errors.startDate = 'Indica fecha y hora de inicio.';
      else if (!fieldToInstant(form.startDate, zonaForm)) {
        errors.startDate = 'Fecha de inicio inválida.';
      }
      if (form.salesStartAt && form.salesEndAt) {
        const start = fieldToInstant(form.salesStartAt, zonaForm);
        const end = fieldToInstant(form.salesEndAt, zonaForm);
        if (start && end && end <= start) {
          errors.salesEndAt = 'La venta no puede cerrar antes de abrir.';
        }
      }
      if (form.salesEndAt && form.startDate) {
        const end = fieldToInstant(form.salesEndAt, zonaForm);
        const start = fieldToInstant(form.startDate, zonaForm);
        if (start && end && end > start) {
          errors.salesEndAt = 'La venta no puede cerrar después del inicio.';
        }
      }
    }
    if (target === 'policies') {
      if (form.resaleMaxPercent !== '') {
        const pct = Number(form.resaleMaxPercent);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 5) {
          errors.resaleMaxPercent = 'El tope de reventa va de 0.01 a 5 (p. ej. 1.2 = 120%).';
        }
      }
      const minAgeError = ageError(form.minAge);
      if (minAgeError) errors.minAge = minAgeError;
      const fromAgeError = ageError(form.ticketFromAge);
      if (fromAgeError) errors.ticketFromAge = fromAgeError;
      if (form.capacityExplanation.trim() && form.capacityExplanation.trim().length < 20) {
        errors.capacityExplanation = 'La explicación necesita al menos 20 caracteres.';
      }
    }
    return errors;
  }

  async function saveSection(target: SaveTarget) {
    if (!token || !id || !form || !canManage || saving) return;
    const errors = validateSection(target);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      const first = Object.keys(errors)[0];
      window.setTimeout(() => document.getElementById(`edit-${first}`)?.focus(), 0);
      return;
    }
    setSaving(true);
    setSaveMsg(null);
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
          },
        };
      }
      await adminApi(`/events/manage/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setSaveMsg('Guardado.');
      await reload();
      if (target === 'publish' || section === 'publish') await loadValidation();
    } catch (cause) {
      setSaveMsg(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se pudo guardar.'
      );
    } finally {
      setSaving(false);
    }
  }

  /**
   * «Pasar a la zona del recinto»: el evento queda en la zona de su recinto y cada fecha conserva la hora que se leía
   * (el instante cambia). Si ya hay compras, la API lo rechaza (la hora está impresa en los boletos) y se muestra su aviso.
   */
  async function pasarAZonaDelRecinto() {
    if (!token || !id || !canManage || saving || !desajusteZona) return;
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
    setSaving(true);
    setSaveMsg(null);
    try {
      await adminApi(`/events/manage/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          timezone: destino,
          ...sinVacios(fechas),
          ...(Object.values(plazos).some(Boolean) ? { policies: sinVacios(plazos) } : {}),
        }),
      });
      setSaveMsg(`Listo: el evento ahora usa la hora de ${zoneCity(destino)}.`);
      await reload();
    } catch (cause) {
      setSaveMsg(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se pudo cambiar la zona.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function syncCapacity() {
    if (!token || !id || !canManage || saving) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const result = await adminApi<{ totalCapacity: number; mapSeats: number }>(
        `/events/manage/${id}/sync-capacity`,
        token,
        { method: 'POST', body: '{}' }
      );
      setSaveMsg(`Cupo igualado al mapa: ${result.totalCapacity.toLocaleString('es-MX')} butacas.`);
      await reload();
      await loadValidation();
    } catch (cause) {
      setSaveMsg(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se pudo igualar el cupo.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function runPublish() {
    if (!token || !id || !canManage || publishing) return;
    setPublishing(true);
    setSaveMsg(null);
    try {
      const result = await publishEvent(token, id);
      setPublished(result);
      await reload();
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
      const base =
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se pudo publicar. Revisa la conexión.';
      setSaveMsg(blockers.length > 0 ? `${base} ${blockers.join(' ')}` : base);
    } finally {
      setPublishing(false);
    }
  }

  async function runDuplicate() {
    if (!token || !id || !canManage || duplicating) return;
    if (!duplicateDate) {
      setFieldErrors({ duplicateDate: 'Indica la nueva fecha.' });
      return;
    }
    setDuplicating(true);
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
      setSaveMsg(
        cause instanceof ApiError
          ? cause.userMessage
          : cause instanceof Error
            ? cause.message
            : 'No se pudo duplicar.'
      );
    } finally {
      setDuplicating(false);
    }
  }

  const missing = error instanceof ApiError && error.isNotFound;

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (missing) {
    return <NotFound title="No encontramos este evento" href="/events" linkLabel="Ver eventos" />;
  }
  if (error) {
    return <ApiErrorView error={error} context="abrir la edición" onRetry={() => void reload()} />;
  }
  if (loading || !form || !hub || !token || !id) {
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando edición">
        <div className={styles.skeleton} style={{ height: 72 }} />
        <div className={styles.skeleton} style={{ height: 240 }} />
      </div>
    );
  }

  if (!canManage && !canSeeCast) {
    return (
      <TicketState
        title="Sin permiso"
        body="Tu rol no puede editar eventos."
        action={<Link href={`/events/${id}`}>Volver al evento</Link>}
      />
    );
  }

  return (
    <section>
      <header className={styles.sectionHead}>
        <div>
          <p className={styles.quiet}>
            <Link href={`/events/${id}`}>← Evento</Link>
          </p>
          <h1 className={styles.sectionTitle}>Editar evento</h1>
          <p className={styles.quiet}>
            {String((hub.event as { title?: string }).title ?? '')}
            {' · '}
            {statusLabel((hub.event as { status?: string }).status)}
          </p>
        </div>
        {canManage ? (
          <TicketButton
            variant="secondary"
            style={{ alignSelf: 'flex-start' }}
            aria-expanded={duplicateOpen}
            onClick={() => setDuplicateOpen((v) => !v)}
          >
            Duplicar evento
          </TicketButton>
        ) : null}
      </header>

      {canManage && duplicateOpen ? (
        <div className={styles.stack} style={{ marginBottom: 24 }}>
          <ParameterCard name="Nueva fecha de inicio" value="" effect="">
            <Field
              id="edit-duplicateDate"
              label="Nueva fecha"
              hint={pistaDeHora(
                zonaOriginal,
                'La copia nace como borrador: no se vende hasta que la publiques.',
                duplicateDate
              )}
              type="datetime-local"
              value={duplicateDate}
              onChange={(e) => setDuplicateDate(e.target.value)}
              error={fieldErrors.duplicateDate}
            />
          </ParameterCard>
          <ParameterCard name="Título de la copia" value="" effect="">
            <Field
              id="edit-duplicateTitle"
              label="Título copia"
              value={duplicateTitle}
              onChange={(e) => setDuplicateTitle(e.target.value)}
            />
          </ParameterCard>
          <TicketButton
            style={{ alignSelf: 'flex-start' }}
            onClick={() => void runDuplicate()}
            disabled={duplicating}
          >
            {duplicating ? 'Duplicando…' : 'Crear borrador'}
          </TicketButton>
        </div>
      ) : null}

      <nav className={own.tabs} aria-label="Secciones de edición">
        {tabs.map((tab) => (
          <TicketButton
            key={tab.id}
            variant={activeTab === tab.id ? 'primary' : 'ghost'}
            aria-current={activeTab === tab.id ? 'true' : undefined}
            onClick={() => setSection(tab.id)}
          >
            {tab.label}
          </TicketButton>
        ))}
      </nav>

      {saveMsg ? <p className={styles.quiet}>{saveMsg}</p> : null}

      {desajusteZona && (activeTab === 'basics' || activeTab === 'schedule') ? (
        <div className={own.avisoZona} role="note">
          <p className={own.avisoZonaTexto}>{desajusteZona.message}</p>
          <p className={styles.quiet}>
            Las horas de este evento se leen y se guardan en la zona del evento. Cámbiala solo si la
            zona está mal; si ya hay compras, la hora impresa en los boletos no se mueve.
          </p>
          {canManage ? (
            <TicketButton
              variant="ghost"
              onClick={() => void pasarAZonaDelRecinto()}
              disabled={saving}
            >
              {`Pasar a la zona de ${zoneCity(desajusteZona.venueZone)}`}
            </TicketButton>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'basics' ? (
        <div className={styles.stack}>
          <ParameterCard name="Título" value="" effect="">
            <Field
              id="edit-title"
              label="Título"
              value={form.title}
              onChange={(e) => setField('title', e.target.value)}
              error={fieldErrors.title}
            />
          </ParameterCard>
          <ParameterCard name="Descripción" value="" effect="">
            <textarea
              id="edit-description"
              rows={4}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              style={{
                width: '100%',
                minHeight: 96,
                background: 'transparent',
                color: 'inherit',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: 8,
                padding: 12,
                font: 'inherit',
              }}
            />
          </ParameterCard>
          <ParameterCard name="Imagen (URL)" value="" effect="">
            <Field
              id="edit-imageUrl"
              label="Imagen"
              value={form.imageUrl}
              onChange={(e) => setField('imageUrl', e.target.value)}
              error={fieldErrors.imageUrl}
            />
          </ParameterCard>
          <ParameterCard name="Recinto" value="" effect="">
            <SheetSelect
              label="Recinto"
              value={form.venueId}
              placeholder="Elegir recinto"
              onChange={(value) => setField('venueId', value)}
              options={venueOptions(venues)}
            />
            {fieldErrors.venueId ? <p className={styles.quiet}>{fieldErrors.venueId}</p> : null}
          </ParameterCard>
          <ParameterCard name="Categoría" value="" effect="">
            <SheetSelect
              label="Categoría"
              value={form.category}
              placeholder="Elegir categoría"
              onChange={(value) => setField('category', value)}
              options={CATEGORIES}
            />
          </ParameterCard>
          <ParameterCard name="Clasificación" value="" effect="">
            <Field
              id="edit-rating"
              label="Clasificación"
              value={form.rating}
              placeholder="PG, AA, B15…"
              onChange={(e) => setField('rating', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard name="Cupo" value="" effect="">
            <Field
              id="edit-totalCapacity"
              label="Cupo"
              type="number"
              min={1}
              value={form.totalCapacity}
              onChange={(e) => setField('totalCapacity', e.target.value)}
              error={fieldErrors.totalCapacity}
            />
          </ParameterCard>
          <ParameterCard name="Explicación si el cupo no coincide con el mapa" value="" effect="">
            <textarea
              id="edit-capacityExplanation"
              rows={3}
              value={form.capacityExplanation}
              onChange={(e) => setField('capacityExplanation', e.target.value)}
              placeholder="Opcional. Mínimo 20 caracteres si el desfase es intencional."
              style={{
                width: '100%',
                minHeight: 72,
                background: 'transparent',
                color: 'inherit',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: 8,
                padding: 12,
                font: 'inherit',
              }}
            />
            {fieldErrors.capacityExplanation ? (
              <p className={styles.danger}>{fieldErrors.capacityExplanation}</p>
            ) : null}
          </ParameterCard>
          <TicketButton onClick={() => void saveSection('basics')} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar datos'}
          </TicketButton>
        </div>
      ) : null}

      {activeTab === 'schedule' ? (
        <div className={styles.stack}>
          <ParameterCard name="Inicio del evento" value="" effect="">
            <Field
              id="edit-startDate"
              label="Inicio"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.startDate)}
              value={form.startDate}
              onChange={(e) => setField('startDate', e.target.value)}
              error={fieldErrors.startDate}
            />
          </ParameterCard>
          <ParameterCard name="Apertura de puertas" value="" effect="">
            <Field
              id="edit-doorsAt"
              label="Puertas"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.doorsAt)}
              value={form.doorsAt}
              onChange={(e) => setField('doorsAt', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard name="Venta abre" value="" effect="">
            <Field
              id="edit-salesStartAt"
              label="Venta abre"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.salesStartAt)}
              value={form.salesStartAt}
              onChange={(e) => setField('salesStartAt', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard name="Venta cierra" value="" effect="">
            <Field
              id="edit-salesEndAt"
              label="Venta cierra"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.salesEndAt)}
              value={form.salesEndAt}
              onChange={(e) => setField('salesEndAt', e.target.value)}
              error={fieldErrors.salesEndAt}
            />
          </ParameterCard>
          <TicketButton onClick={() => void saveSection('schedule')} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar horarios'}
          </TicketButton>
        </div>
      ) : null}

      {activeTab === 'policies' ? (
        <div className={styles.stack}>
          <ParameterCard name="Permitir reembolso" value="" effect="">
            <Switch
              on={form.refundable}
              label="Permitir reembolso"
              onChange={(next) => setField('refundable', next)}
            />
          </ParameterCard>
          <ParameterCard name="Permitir transferencia" value="" effect="">
            <Switch
              on={form.transferAllowed}
              label="Permitir transferencia"
              onChange={(next) => setField('transferAllowed', next)}
            />
          </ParameterCard>
          <ParameterCard name="Permitir reventa" value="" effect="">
            <Switch
              on={form.allowResale}
              label="Permitir reventa"
              onChange={(next) => setField('allowResale', next)}
            />
          </ParameterCard>
          <ParameterCard name="Tope de reventa (multiplicador, p. ej. 1.2)" value="" effect="">
            <Field
              id="edit-resaleMaxPercent"
              label="Tope reventa"
              type="number"
              step="0.01"
              min={0}
              value={form.resaleMaxPercent}
              onChange={(e) => setField('resaleMaxPercent', e.target.value)}
              error={fieldErrors.resaleMaxPercent}
            />
          </ParameterCard>
          <ParameterCard name="Fecha límite de reventa" value="" effect="">
            <Field
              id="edit-resaleDeadline"
              label="Límite reventa"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.resaleDeadline)}
              value={form.resaleDeadline}
              onChange={(e) => setField('resaleDeadline', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard name="Fecha límite de reembolso" value="" effect="">
            <Field
              id="edit-refundDeadline"
              label="Límite reembolso"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.refundDeadline)}
              value={form.refundDeadline}
              onChange={(e) => setField('refundDeadline', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard name="Fecha límite de transferencia" value="" effect="">
            <Field
              id="edit-transferDeadline"
              label="Límite transferencia"
              type="datetime-local"
              hint={pistaDeHora(zonaForm, undefined, form.transferDeadline)}
              value={form.transferDeadline}
              onChange={(e) => setField('transferDeadline', e.target.value)}
            />
          </ParameterCard>
          <ParameterCard
            name="Edad mínima para entrar (vacío = todas las edades)"
            value=""
            effect=""
          >
            <Field
              id="edit-minAge"
              label="Edad mínima"
              type="number"
              inputMode="numeric"
              min={0}
              max={99}
              step={1}
              value={form.minAge}
              onChange={(e) => setField('minAge', e.target.value)}
              error={fieldErrors.minAge}
            />
          </ParameterCard>
          <ParameterCard
            name="Desde qué edad pagan boleto (0 = todos; vacío = no publicar)"
            value=""
            effect=""
          >
            <Field
              id="edit-ticketFromAge"
              label="Pagan boleto desde"
              type="number"
              inputMode="numeric"
              min={0}
              max={99}
              step={1}
              value={form.ticketFromAge}
              onChange={(e) => setField('ticketFromAge', e.target.value)}
              error={fieldErrors.ticketFromAge}
            />
          </ParameterCard>
          <TicketButton onClick={() => void saveSection('policies')} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar políticas'}
          </TicketButton>
        </div>
      ) : null}

      {token && (opened.artists || activeTab === 'artists') ? (
        <div hidden={activeTab !== 'artists'}>
          <ArtistsSection eventId={id} token={token} canWrite={canEditCast} />
        </div>
      ) : null}

      {token && (opened.buyers || activeTab === 'buyers') ? (
        <div hidden={activeTab !== 'buyers'}>
          <BuyerTypesSection
            eventId={id}
            token={token}
            zones={hub.event.offers ?? []}
            canWrite={canEditCast}
          />
        </div>
      ) : null}

      {activeTab === 'publish' ? (
        <PublishPanel
          validation={validation}
          state={validationState}
          onRetry={() => void loadValidation()}
          onSyncCapacity={() => void syncCapacity()}
          onGoTab={(tab) => setSection(tab)}
          onPublish={() => void runPublish()}
          publishing={publishing}
          published={published}
          status={String((hub.event as { status?: string }).status ?? '')}
          slug={String((hub.event as { slug?: string }).slug ?? '')}
          venueId={String((hub.event as { venueId?: string }).venueId ?? '')}
          saving={saving}
          eventId={id}
        />
      ) : null}
    </section>
  );
}

/** Adónde lleva cada punto de la lista: la pestaña que lo corrige o la pantalla del evento que lo configura. */
function checkTarget(
  check: PublishCheck,
  eventId: string,
  venueId: string
): { tab?: SectionKey; href?: string; label: string } | null {
  if (check.status === 'ok') return null;
  if (check.action?.id === 'edit_image' || check.id === 'images') {
    return { tab: 'basics', label: 'Agregar imagen' };
  }
  if (check.action?.id === 'edit_sales' || check.id === 'sales_window') {
    return { tab: 'schedule', label: 'Poner horarios de venta' };
  }
  if (check.id === 'channels') {
    return { href: `/events/${eventId}?seccion=canales`, label: 'Repartir canales' };
  }
  if (check.id === 'map' && venueId) {
    return { href: `/venues/${venueId}/map`, label: 'Ver el plano' };
  }
  return null;
}

/** Los avisos del servidor traen nombres de variables y de campos internos; quien crea el evento no los usa. */
function plainDetail(check: PublishCheck): string | undefined {
  if (!check.detail) return undefined;
  if (/[A-Z]{3,}_[A-Z_]{3,}|metadata\./.test(check.detail)) return undefined;
  return check.detail;
}

function plainMessage(check: PublishCheck): string {
  if (check.id === 'payment' && /demo/i.test(check.message)) {
    return 'Los cobros están en modo de prueba: no se cobra dinero real.';
  }
  if (check.id === 'refund' && /metadata/i.test(check.message + (check.detail ?? ''))) {
    return 'Se puede reembolsar, pero no hay reglas de reembolso por escrito.';
  }
  return check.message;
}

function PublishPanel({
  validation,
  state,
  onRetry,
  onSyncCapacity,
  onGoTab,
  onPublish,
  publishing,
  published,
  status,
  slug,
  venueId,
  saving,
  eventId,
}: {
  validation: PublishValidation | null;
  state: 'idle' | 'loading' | 'error' | 'ready';
  onRetry: () => void;
  onSyncCapacity: () => void;
  onGoTab: (tab: SectionKey) => void;
  onPublish: () => void;
  publishing: boolean;
  published: { totalSeats: number; sections: number } | null;
  status: string;
  slug: string;
  venueId: string;
  saving: boolean;
  eventId: string;
}) {
  const [confirming, setConfirming] = useState(false);
  if (state === 'loading' && !validation) {
    return <p className={styles.quiet}>Revisando qué falta para publicar…</p>;
  }
  if (state === 'error' && !validation) {
    return (
      <div className={styles.stack}>
        <p className={styles.quiet}>No se pudo cargar la lista de comprobación.</p>
        <TicketButton variant="secondary" onClick={onRetry}>
          Reintentar
        </TicketButton>
      </div>
    );
  }
  if (!validation) return null;

  const { progress, ready, checks } = validation;
  const live = status === 'SCHEDULED' || status === 'LIVE' || status === 'ON_SALE';
  // Primero lo que falta, luego los avisos y al final lo que ya está bien.
  const rank = { blocker: 0, warning: 1, ok: 2 } as const;
  const sorted = [...checks].sort((a, b) => rank[a.status] - rank[b.status]);
  const percent = progress.total > 0 ? Math.round((progress.passed / progress.total) * 100) : 0;
  return (
    <div className={own.publish}>
      <header className={own.publishHead}>
        <div>
          <h2 className={own.title}>
            {live
              ? 'El evento ya está publicado'
              : ready
                ? progress.warnings > 0
                  ? 'Listo para publicar, con avisos'
                  : 'Todo listo para publicar'
                : progress.blockers === 1
                  ? 'Falta 1 punto para publicar'
                  : `Faltan ${progress.blockers} puntos para publicar`}
          </h2>
          <p className={styles.quiet}>
            {progress.passed} de {progress.total} puntos en orden
          </p>
        </div>
        <div
          className={own.progress}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Avance de la lista de publicación"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      </header>
      <ul className={own.checks}>
        {sorted.map((check) => {
          const target = checkTarget(check, eventId, venueId);
          const detail = plainDetail(check);
          return (
            <li key={check.id} className={own.check} data-status={check.status}>
              <span className={own.checkMark} aria-hidden="true">
                {check.status === 'ok' ? '✓' : check.status === 'warning' ? '!' : '×'}
              </span>
              <div className={own.checkBody}>
                <p className={own.checkLabel}>
                  {check.label}
                  <span className={own.checkState}>
                    {check.status === 'ok'
                      ? 'Listo'
                      : check.status === 'warning'
                        ? 'Aviso'
                        : 'Falta'}
                  </span>
                </p>
                <p className={styles.quiet}>{plainMessage(check)}</p>
                {detail ? <p className={styles.quiet}>{detail}</p> : null}
              </div>
              {check.action?.id === 'sync_capacity' ? (
                <TicketButton variant="secondary" onClick={onSyncCapacity} disabled={saving}>
                  {check.action.label}
                </TicketButton>
              ) : target?.tab ? (
                <TicketButton variant="secondary" onClick={() => onGoTab(target.tab as SectionKey)}>
                  {target.label}
                </TicketButton>
              ) : target?.href ? (
                <Link href={target.href} className={styles.ghostLink}>
                  {target.label}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {published ? (
        <p className={own.published} role="status">
          Publicado: {published.totalSeats.toLocaleString('es-MX')} boletos en {published.sections}{' '}
          {published.sections === 1 ? 'zona' : 'zonas'}.
        </p>
      ) : null}
      <div className={own.publishBar}>
        <TicketButton variant="secondary" onClick={onRetry} disabled={saving || publishing}>
          Actualizar lista
        </TicketButton>
        <Link href={`/events/${eventId}`} className={styles.ghostLink}>
          Volver al evento
        </Link>
        {live && slug ? (
          <a
            href={`${WEB_URL}/events/${encodeURIComponent(slug)}`}
            target="_blank"
            rel="noreferrer"
            className={styles.ghostLink}
          >
            Ver en la tienda
          </a>
        ) : null}
        {!live ? (
          confirming ? (
            <span className={own.confirm}>
              <span className={styles.quiet}>
                Se crean los boletos y el evento sale a la venta en la tienda.
              </span>
              <TicketButton
                disabled={!ready || publishing}
                onClick={() => {
                  setConfirming(false);
                  onPublish();
                }}
              >
                Sí, publicar
              </TicketButton>
              <TicketButton variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </TicketButton>
            </span>
          ) : (
            <TicketButton disabled={!ready || publishing} onClick={() => setConfirming(true)}>
              {publishing ? 'Publicando…' : 'Publicar evento'}
            </TicketButton>
          )
        ) : null}
      </div>
      {!live && !ready ? (
        <p className={styles.quiet}>El botón se activa cuando no quede ningún punto en «Falta».</p>
      ) : null}
    </div>
  );
}
