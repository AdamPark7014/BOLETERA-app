'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { resolveVenueZone } from '@boletera/shared';
import { V4Button, V4Icon, V4Skeleton, formatTicketAmount } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { applyArt } from '@/lib/event-art-api';
import { hasCapability } from '@/lib/permissions';
import { listVenues, venueOptions, type VenueOption } from '@/lib/platform-api';
import {
  createEventFromDraft,
  draftEventWithAi,
  posterToBase64,
  type EventDraft,
  type EventDraftDate,
  type EventDraftPhase,
  type EvidenceKey,
} from '@/lib/event-ai-api';
import { AnonymousView, NoOrgView, useSession } from '../../_shared/api-state';
import { AdminFrame } from '../../_ticket/AdminFrame';
import {
  CampoArea,
  CampoDinero,
  CampoFechaHora,
  CampoSeleccion,
  CampoTexto,
} from '../../../_v5/campos';
import { ArteBorrador, type ArteElegido } from '../_v5/ArteBorrador';
import { CabezaCrear } from '../_v5/CabezaCrear';
import s from '../_v5/crear.module.scss';

const CATEGORIES: { value: string; label: string }[] = [
  { value: 'MUSIC', label: 'Música' },
  { value: 'FESTIVAL', label: 'Festival' },
  { value: 'SPORTS', label: 'Deportes' },
  { value: 'THEATER', label: 'Teatro' },
  { value: 'COMEDY', label: 'Comedia' },
  { value: 'STANDUP', label: 'Stand-up' },
  { value: 'FAMILY', label: 'Familiar' },
  { value: 'CONFERENCE', label: 'Conferencia' },
  { value: 'WORKSHOP', label: 'Taller' },
  { value: 'CINEMA', label: 'Cine' },
  { value: 'OTHER', label: 'Otro' },
];

const EXAMPLE =
  'Los Ángeles Azules en concierto · Auditorio Metropolitano · 14 de febrero · 21:00 h · Puertas 19:30 · VIP $1,800 / General $650';

type ZoneRow = { name: string; price: string; capacity: string };

const PHASE_LABEL: Record<EventDraftPhase['kind'], string> = {
  PRESALE: 'Preventa',
  MEMBERS: 'Socios',
  PUBLIC: 'Venta general',
};

function message(cause: unknown, fallback: string) {
  if (cause instanceof ApiError) return cause.userMessage;
  if (cause instanceof Error && cause.message) return cause.message;
  return fallback;
}

export default function NewEventWithAiPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <AiBody />
      </AdminFrame>
    </Suspense>
  );
}

function AiBody() {
  const router = useRouter();
  const session = useSession();
  const token = session.token;
  const canCreate = hasCapability(session.role, 'events.manage');
  const fileInput = useRef<HTMLInputElement>(null);

  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [text, setText] = useState('');
  const [poster, setPoster] = useState<{ name: string; preview: string; file: File } | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [arte, setArte] = useState<ArteElegido>({ tipo: 'auto' });
  const [saving, setSaving] = useState<'' | 'evento' | 'arte'>('');
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [creado, setCreado] = useState<{ destino: string; aviso: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    listVenues(token)
      .then((rows) =>
        setVenues(
          rows.map((v) => ({
            ...v,
            capacity: Number((v as { totalCapacity?: number }).totalCapacity ?? v.capacity) || 0,
          }))
        )
      )
      .catch(() => setVenues([]));
  }, [token]);

  useEffect(() => () => (poster ? URL.revokeObjectURL(poster.preview) : undefined), [poster]);

  function pickFile(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError('El cartel debe ser JPG, PNG o WebP.');
      return;
    }
    setError(null);
    setPoster({ name: file.name, preview: URL.createObjectURL(file), file });
    setArte({ tipo: 'cartel' });
  }

  function quitarCartel() {
    setPoster(null);
    setArte({ tipo: 'auto' });
  }

  async function read() {
    if (!token) return;
    if (!text.trim() && !poster) {
      setError('Pega el texto del evento o sube el cartel.');
      return;
    }
    setReading(true);
    setError(null);
    try {
      const image = poster ? await posterToBase64(poster.file) : undefined;
      const result = await draftEventWithAi(token, { text: text.trim() || undefined, image });
      setDraft(result);
      setAttempted(false);
      setArte(poster ? { tipo: 'cartel' } : { tipo: 'auto' });
      setZones(
        (result.zones.length ? result.zones : [{ name: 'General', price: 0, capacity: null }]).map(
          (zone) => ({
            name: zone.name,
            price: zone.price ? String(zone.price) : '',
            capacity: zone.capacity ? String(zone.capacity) : '',
          })
        )
      );
    } catch (cause) {
      setError(message(cause, 'No se pudo leer. Revisa la conexión e intenta otra vez.'));
    } finally {
      setReading(false);
    }
  }

  /** De dónde salió el dato (lo que el promotor debe mirar primero) o, si no venía, un aviso para completarlo. */
  function nota(key: EvidenceKey, required = false): { origen?: string; aviso?: string } {
    const e = draft?.evidence?.[key];
    if (!e) return {};
    if (e.from === 'falta') return required ? { aviso: 'No venía en el anuncio: complétalo.' } : {};
    if (e.from === 'deducido')
      return { origen: e.quote ? `Deducido: ${e.quote}` : 'Deducido: revísalo.' };
    return e.quote
      ? { origen: `${e.from === 'cartel' ? 'Del cartel' : 'Del texto'}: «${e.quote}»` }
      : {};
  }

  function setExtra(index: number, patch: Partial<EventDraftDate>) {
    setDraft((current) =>
      current
        ? {
            ...current,
            extraDates: current.extraDates.map((d, i) => (i === index ? { ...d, ...patch } : d)),
          }
        : current
    );
  }

  function setPhase(index: number, patch: Partial<EventDraftPhase>) {
    setDraft((current) =>
      current
        ? {
            ...current,
            salesPhases: current.salesPhases.map((p, i) => (i === index ? { ...p, ...patch } : p)),
          }
        : current
    );
  }

  function set<K extends keyof EventDraft>(key: K, value: EventDraft[K]) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  function setZone(index: number, patch: Partial<ZoneRow>) {
    setZones((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  const venue = venues.find((v) => v.id === draft?.venueId);
  // Las horas que se teclean son las del recinto (el API las convierte con su zona).
  const zona = resolveVenueZone(venue?.timezone);
  const totalCapacity = zones.reduce((sum, z) => sum + (Number(z.capacity) || 0), 0);
  const overCapacity = Boolean(venue?.capacity && totalCapacity > venue.capacity);
  const faltaCupo = zones.some((z) => !(Number(z.capacity) > 0));
  const zoneErrors = zones.map((z) => {
    if (!z.name.trim()) return 'Ponle nombre a la zona.';
    if (!(Number(z.price) > 0)) return 'Falta el precio.';
    if (!(Number(z.capacity) > 0)) return 'Falta el cupo.';
    return '';
  });
  const extraDates = draft?.extraDates ?? [];
  const functionsCount = 1 + extraDates.length;
  const missing = [
    !draft?.title.trim() ? 'título' : '',
    !draft?.startDate ? 'fecha de inicio' : '',
    !draft?.venueId ? 'recinto' : '',
    extraDates.some((d) => !d.startDate || !d.venueId) ? 'fecha y recinto de cada función' : '',
    zoneErrors.some(Boolean) ? 'zonas completas' : '',
  ].filter(Boolean);
  const opcionesRecinto = venueOptions(venues);

  /** «Crear» con datos incompletos no crea nada: lleva al primer dato que falta y lo marca. */
  function irAlFaltante() {
    setAttempted(true);
    window.setTimeout(() => {
      const el =
        document.querySelector<HTMLElement>('[aria-invalid="true"]') ??
        document.getElementById('ai-zonas');
      if (!el) return;
      const reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reducido ? 'auto' : 'smooth' });
      if (el.matches('input, select, textarea, button')) el.focus({ preventScroll: true });
    }, 60);
  }

  async function create() {
    if (!token || !draft) return;
    setAttempted(true);
    if (missing.length || overCapacity) {
      setError(
        overCapacity
          ? `Las zonas suman ${totalCapacity.toLocaleString('es-MX')} lugares y el recinto tiene ${venue?.capacity?.toLocaleString('es-MX')}.`
          : `Falta: ${missing.join(', ')}.`
      );
      return;
    }
    if (arte.tipo === 'opcion' && arte.candidato.permission === 'sin-confirmar') {
      if (!arte.confirmaDerechos) {
        setError('Confirma que tienes permiso de usar la foto elegida, o elige otra.');
        return;
      }
    }
    setSaving('evento');
    setError(null);
    try {
      const { warnings: _w, venueText: _v, city: _c, ...rest } = draft;
      const created = await createEventFromDraft(token, {
        ...rest,
        zones: zones.map((z) => ({
          name: z.name.trim(),
          price: Number(z.price),
          capacity: Math.round(Number(z.capacity)),
        })),
      });
      const destino = created.ids?.length > 1 ? '/events' : `/events/${created.id}?seccion=zonas`;
      // Con «Usar la que dejó la IA» la API ya arma el arte sola; con el cartel o una foto elegida se aplica aquí.
      let aviso = '';
      if (arte.tipo !== 'auto') {
        setSaving('arte');
        try {
          const upload =
            arte.tipo === 'cartel' && poster ? await posterToBase64(poster.file) : undefined;
          for (const id of created.ids?.length ? created.ids : [created.id]) {
            await applyArt(
              token,
              id,
              arte.tipo === 'cartel'
                ? { upload, confirmRights: true }
                : { candidateId: arte.candidato.id, confirmRights: arte.confirmaDerechos }
            );
          }
        } catch (cause) {
          aviso = `${message(cause, 'No se pudo poner la imagen elegida.')} Puedes cambiarla después en «Arte del evento».`;
        }
      }
      if (aviso) {
        setCreado({ destino, aviso });
        setSaving('');
        return;
      }
      router.push(destino);
    } catch (cause) {
      setError(message(cause, 'No se guardó. Revisa la conexión.'));
      setSaving('');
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

  return (
    <div className={s.pagina}>
      <CabezaCrear modo="ia" puedeCrear={canCreate} />

      {!canCreate ? <p className={s.sinPermiso}>Tu rol no crea eventos.</p> : null}

      {canCreate ? (
        <section className={s.tarjeta} aria-labelledby="ia-entrada">
          <div className={s.tarjetaCabeza}>
            <div>
              <h2 id="ia-entrada">Pega el anuncio o sube el cartel</h2>
            </div>
            {draft ? (
              <span className={s.insignia} data-tono={draft.source === 'ia' ? undefined : 'aviso'}>
                <V4Icon name={draft.source === 'ia' ? 'check' : 'info'} size={14} />
                {draft.source === 'ia' ? 'Leído con IA' : 'Leído sin IA'}
              </span>
            ) : null}
          </div>
          <div className={s.entrada}>
            <CampoArea
              etiqueta="Texto del evento"
              rows={5}
              maxLength={6000}
              placeholder={EXAMPLE}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <div className={s.cartelCol}>
              <span className={s.cartelEtiqueta}>
                Cartel <small>(opcional)</small>
              </span>
              <div
                className={s.soltar}
                data-lleno={poster ? 'true' : 'false'}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  pickFile(event.dataTransfer.files?.[0]);
                }}
              >
                {poster ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
                    <img className={s.miniatura} src={poster.preview} alt="Cartel elegido" />
                    <span className={s.nombreArchivo}>{poster.name}</span>
                    <V4Button type="button" variant="ghost" onClick={quitarCartel}>
                      Quitar
                    </V4Button>
                  </>
                ) : (
                  <>
                    <V4Button
                      type="button"
                      variant="secondary"
                      onClick={() => fileInput.current?.click()}
                    >
                      <V4Icon name="export" size={16} />
                      Subir cartel
                    </V4Button>
                    <span className={s.soltarAyuda}>JPG, PNG o WebP · o arrástralo aquí</span>
                  </>
                )}
                <input
                  ref={fileInput}
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Elegir el cartel del evento"
                  onChange={(event) => {
                    pickFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </div>
              <div className={s.acciones}>
                <V4Button
                  type="button"
                  variant={draft ? 'secondary' : 'primary'}
                  disabled={reading}
                  onClick={() => void read()}
                >
                  <V4Icon name="sparkle" size={16} />
                  {reading ? 'Leyendo…' : draft ? 'Leer otra vez' : 'Leer con IA'}
                </V4Button>
                <Link className={s.enlace} href="/events/new">
                  Prefiero llenarlo a mano
                </Link>
              </div>
            </div>
          </div>
          {!draft && error ? (
            <p className={s.errorGeneral} role="alert">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}

      {canCreate && draft && token ? (
        <ArteBorrador
          token={token}
          titulo={draft.title}
          artista={draft.artists[0] ?? ''}
          categoria={draft.category}
          cartel={poster?.preview ?? null}
          elegido={arte}
          onElegir={setArte}
          onSubirCartel={() => fileInput.current?.click()}
          onQuitarCartel={quitarCartel}
        />
      ) : null}

      {canCreate && draft ? (
        <section className={s.tarjeta} aria-labelledby="ia-borrador">
          <div className={s.tarjetaCabeza}>
            <div>
              <h2 id="ia-borrador">Revisa el borrador</h2>
              <p>Cada dato dice de dónde salió. Cámbialo si algo no es.</p>
            </div>
          </div>

          {draft.warnings.length ? (
            <ul className={s.avisos} aria-label="Revisar">
              {draft.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}

          <div className={s.rejilla}>
            <CampoTexto
              className={s.ancho2}
              etiqueta="Título"
              obligatorio
              {...nota('title', true)}
              error={attempted && !draft.title.trim() ? 'Escribe el título.' : undefined}
              value={draft.title}
              maxLength={120}
              onChange={(event) => set('title', event.target.value)}
            />
            <CampoSeleccion
              etiqueta="Recinto"
              obligatorio
              {...nota('venue', true)}
              error={attempted && !draft.venueId ? 'Elige un recinto.' : undefined}
              value={draft.venueId}
              onChange={(event) => set('venueId', event.target.value)}
            >
              <option value="">
                {draft.venueText ? `«${draft.venueText}»: elegir` : 'Elegir recinto'}
              </option>
              {opcionesRecinto.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                  {o.hint ? ` · ${o.hint}` : ''}
                </option>
              ))}
            </CampoSeleccion>
            <CampoFechaHora
              etiqueta={functionsCount > 1 ? 'Inicio (función 1)' : 'Inicio'}
              obligatorio
              {...nota('date', true)}
              error={attempted && !draft.startDate ? 'Indica la fecha de inicio.' : undefined}
              value={draft.startDate}
              zona={zona}
              onChange={(event) => set('startDate', event.target.value)}
            />
            <CampoFechaHora
              etiqueta="Apertura de puertas"
              {...nota('doors')}
              value={draft.doorsAt}
              zona={zona}
              onChange={(event) => set('doorsAt', event.target.value)}
            />
            <CampoFechaHora
              etiqueta="Fin"
              value={draft.endDate}
              zona={zona}
              onChange={(event) => set('endDate', event.target.value)}
            />
            <CampoFechaHora
              etiqueta="Inicio de venta"
              pista="Vacío: se vende al publicar."
              value={draft.salesStartAt}
              zona={zona}
              onChange={(event) => set('salesStartAt', event.target.value)}
            />
            <CampoSeleccion
              etiqueta="Categoría"
              value={draft.category}
              onChange={(event) => set('category', event.target.value)}
            >
              <option value="">Elegir categoría</option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </CampoSeleccion>
            <CampoTexto
              etiqueta="Género"
              value={draft.genre}
              onChange={(event) => set('genre', event.target.value)}
            />
            <CampoTexto
              etiqueta="Artistas"
              pista="Separados por coma; el primero es el principal."
              {...nota('artists')}
              value={draft.artists.join(', ')}
              onChange={(event) =>
                set(
                  'artists',
                  event.target.value
                    .split(',')
                    .map((a) => a.trimStart())
                    .filter((a, i, all) => a || i === all.length - 1)
                )
              }
            />
            <CampoTexto
              etiqueta="Edad mínima"
              {...nota('minAge')}
              inputMode="numeric"
              value={draft.minAge ? String(draft.minAge) : ''}
              placeholder="Todas"
              onChange={(event) => {
                const n = Number(event.target.value.replace(/\D/g, ''));
                set('minAge', n > 0 ? Math.min(n, 99) : null);
              }}
            />
          </div>

          {extraDates.length ? (
            <section className={s.bloque} aria-labelledby="ai-functions">
              <div className={s.bloqueCabeza}>
                <h3 id="ai-functions">Otras funciones</h3>
                <span>Se crearán {functionsCount} eventos en borrador con las mismas zonas</span>
              </div>
              {extraDates.map((d, index) => (
                <div key={index} className={`${s.fila} ${s.filaFuncion}`}>
                  <CampoFechaHora
                    etiqueta={`Inicio (función ${index + 2})`}
                    value={d.startDate}
                    zona={resolveVenueZone(venues.find((v) => v.id === d.venueId)?.timezone)}
                    onChange={(event) => setExtra(index, { startDate: event.target.value })}
                  />
                  <CampoSeleccion
                    etiqueta={`Recinto de la función ${index + 2}`}
                    value={d.venueId}
                    onChange={(event) => setExtra(index, { venueId: event.target.value })}
                  >
                    <option value="">
                      {d.venueText ? `«${d.venueText}»: elegir` : 'Elegir recinto'}
                    </option>
                    {opcionesRecinto.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </CampoSeleccion>
                  <button
                    type="button"
                    className={s.quitar}
                    aria-label={`Quitar la función ${index + 2}`}
                    onClick={() =>
                      set(
                        'extraDates',
                        extraDates.filter((_, i) => i !== index)
                      )
                    }
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </section>
          ) : null}

          <CampoArea
            etiqueta="Descripción"
            rows={5}
            maxLength={4000}
            value={draft.description}
            onChange={(event) => set('description', event.target.value)}
          />

          <section className={s.bloque} aria-labelledby="ai-zonas">
            <div className={s.bloqueCabeza}>
              <h3 id="ai-zonas">Zonas y precios</h3>
              <span className={overCapacity ? s.excede : faltaCupo ? s.faltante : undefined}>
                {faltaCupo
                  ? `Falta el cupo por zona${venue?.capacity ? ` · el recinto tiene ${venue.capacity.toLocaleString('es-MX')}` : ''}`
                  : `${totalCapacity.toLocaleString('es-MX')} lugares${venue?.capacity ? ` de ${venue.capacity.toLocaleString('es-MX')}` : ''}`}
              </span>
            </div>
            <div className={`${s.cabecera} ${s.cabeceraZona}`} aria-hidden="true">
              <span>Zona</span>
              <span>Precio</span>
              <span>Cupo</span>
              <span />
            </div>
            {zones.map((zone, index) => (
              <div key={index} className={`${s.fila} ${s.filaZona}`}>
                <CampoTexto
                  className={s.enFila}
                  etiqueta="Zona"
                  value={zone.name}
                  error={attempted && !zone.name.trim() ? 'Ponle nombre a la zona.' : undefined}
                  onChange={(event) => setZone(index, { name: event.target.value })}
                />
                <CampoDinero
                  className={s.enFila}
                  etiqueta="Precio"
                  value={zone.price}
                  error={attempted && !(Number(zone.price) > 0) ? 'Falta el precio.' : undefined}
                  onChange={(event) =>
                    setZone(index, { price: event.target.value.replace(/[^0-9.]/g, '') })
                  }
                />
                <CampoTexto
                  className={s.enFila}
                  etiqueta="Cupo"
                  inputMode="numeric"
                  value={zone.capacity}
                  error={attempted && !(Number(zone.capacity) > 0) ? 'Falta el cupo.' : undefined}
                  onChange={(event) =>
                    setZone(index, { capacity: event.target.value.replace(/\D/g, '') })
                  }
                />
                <button
                  type="button"
                  className={s.quitar}
                  disabled={zones.length === 1}
                  aria-label={`Quitar zona ${zone.name || index + 1}`}
                  onClick={() => setZones((rows) => rows.filter((_, i) => i !== index))}
                >
                  Quitar
                </button>
              </div>
            ))}
            <div className={s.acciones}>
              <V4Button
                type="button"
                variant="secondary"
                disabled={zones.length >= 20}
                onClick={() => setZones((rows) => [...rows, { name: '', price: '', capacity: '' }])}
              >
                <V4Icon name="plus" size={16} />
                Agregar zona
              </V4Button>
              {nota('zones').origen ? <p className={s.nota}>{nota('zones').origen}</p> : null}
            </div>
            {draft.priceNote ? <p className={s.nota}>{draft.priceNote}</p> : null}
          </section>

          {draft.salesPhases.length ? (
            <section className={s.bloque} aria-labelledby="ai-fases">
              <div className={s.bloqueCabeza}>
                <h3 id="ai-fases">Fases de venta</h3>
                <span>Se crean junto con el evento</span>
              </div>
              <div className={`${s.cabecera} ${s.cabeceraFase}`} aria-hidden="true">
                <span>Fase</span>
                <span>Abre</span>
                <span>Cierra</span>
                <span />
              </div>
              {draft.salesPhases.map((phase, index) => (
                <div key={index} className={`${s.fila} ${s.filaFase}`}>
                  <CampoTexto
                    className={s.enFila}
                    etiqueta={PHASE_LABEL[phase.kind]}
                    pista={phase.note && !phase.name.includes(phase.note) ? phase.note : undefined}
                    value={phase.name}
                    onChange={(event) => setPhase(index, { name: event.target.value })}
                  />
                  <CampoFechaHora
                    className={s.enFila}
                    etiqueta="Abre"
                    value={phase.startsAt}
                    zona={zona}
                    onChange={(event) => setPhase(index, { startsAt: event.target.value })}
                  />
                  <CampoFechaHora
                    className={s.enFila}
                    etiqueta="Cierra"
                    value={phase.endsAt}
                    zona={zona}
                    onChange={(event) => setPhase(index, { endsAt: event.target.value })}
                  />
                  <button
                    type="button"
                    className={s.quitar}
                    aria-label={`Quitar la fase ${phase.name}`}
                    onClick={() =>
                      set(
                        'salesPhases',
                        draft.salesPhases.filter((_, i) => i !== index)
                      )
                    }
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </section>
          ) : null}

          {error ? (
            <p className={s.errorGeneral} role="alert">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}

      {creado ? (
        <p className={s.aviso} role="status">
          <V4Icon name="warning" size={16} />
          <span>
            El borrador ya está creado. {creado.aviso}{' '}
            <Link className={s.enlace} href={creado.destino}>
              Seguir al evento
            </Link>
          </span>
        </p>
      ) : null}

      {canCreate && draft ? (
        <div className={s.barra}>
          <span className={missing.length ? s.faltante : undefined} aria-live="polite">
            {missing.length ? (
              `Falta: ${missing.join(', ')}`
            ) : (
              <>
                <b>
                  {zones.length} {zones.length === 1 ? 'zona' : 'zonas'}
                </b>
                {' · desde '}
                <b>{formatTicketAmount(Math.min(...zones.map((z) => Number(z.price) || 0)))}</b>
              </>
            )}
          </span>
          <V4Button
            variant={missing.length ? 'secondary' : 'primary'}
            type="button"
            disabled={saving !== '' || Boolean(creado)}
            onClick={() => (missing.length ? irAlFaltante() : void create())}
          >
            {saving === 'evento' ? (
              'Creando…'
            ) : saving === 'arte' ? (
              'Armando el arte…'
            ) : missing.length ? (
              <>
                Ir a lo que falta
                <V4Icon name="caret-down" size={16} />
              </>
            ) : functionsCount > 1 ? (
              `Crear ${functionsCount} borradores`
            ) : (
              'Crear borrador'
            )}
          </V4Button>
        </div>
      ) : null}
    </div>
  );
}
