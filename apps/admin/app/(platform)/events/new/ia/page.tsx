'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, TicketButton, formatTicketAmount } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { listVenues } from '@/lib/platform-api';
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
import { SheetSelect } from '../../_ticket/controls';
import frame from '../../_ticket/frame.module.scss';
import styles from './ia.module.scss';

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

  const [venues, setVenues] = useState<{ id: string; name: string; capacity: number }[]>([]);
  const [text, setText] = useState('');
  const [poster, setPoster] = useState<{ name: string; preview: string; file: File } | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!token) return;
    listVenues(token)
      .then((rows) =>
        setVenues(
          rows.map((v) => ({
            id: v.id,
            name: v.name,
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

  /** De dónde salió el dato: lo que el promotor debe mirar primero. */
  function source(key: EvidenceKey, required = false): string | undefined {
    const e = draft?.evidence?.[key];
    if (!e) return undefined;
    if (e.from === 'falta') return required ? 'No venía en el cartel: complétalo.' : undefined;
    if (e.from === 'deducido') return e.quote ? `Deducido: ${e.quote}` : 'Deducido: revísalo.';
    return e.quote
      ? `${e.from === 'cartel' ? 'Del cartel' : 'Del texto'}: «${e.quote}»`
      : undefined;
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
  const totalCapacity = zones.reduce((sum, z) => sum + (Number(z.capacity) || 0), 0);
  const overCapacity = Boolean(venue && venue.capacity > 0 && totalCapacity > venue.capacity);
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

  async function create() {
    if (!token || !draft) return;
    setAttempted(true);
    if (missing.length || overCapacity) {
      setError(
        overCapacity
          ? `Las zonas suman ${totalCapacity.toLocaleString('es-MX')} lugares y el recinto tiene ${venue?.capacity.toLocaleString('es-MX')}.`
          : `Falta: ${missing.join(', ')}.`
      );
      return;
    }
    setSaving(true);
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
      router.push(created.ids?.length > 1 ? '/events' : `/events/${created.id}?seccion=zonas`);
    } catch (cause) {
      setError(message(cause, 'No se guardó. Revisa la conexión.'));
      setSaving(false);
    }
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;

  return (
    <section>
      <header className={frame.sectionHead}>
        <h1 className={`${frame.sectionTitle} ${styles.title}`}>Crear evento con IA</h1>
        <p className={frame.quiet}>
          Pega el anuncio o sube el cartel. Queda en borrador para revisarlo antes de vender.
        </p>
      </header>

      {!canCreate ? <p className={frame.quiet}>Tu rol no crea eventos.</p> : null}

      {canCreate ? (
        <div className={styles.input}>
          <label className={styles.label} htmlFor="ai-text">
            Texto del evento
          </label>
          <textarea
            id="ai-text"
            className={styles.textarea}
            rows={5}
            maxLength={6000}
            placeholder={EXAMPLE}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div
            className={styles.drop}
            data-filled={poster ? 'true' : 'false'}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              pickFile(event.dataTransfer.files?.[0]);
            }}
          >
            {poster ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
                <img className={styles.thumb} src={poster.preview} alt="Cartel elegido" />
                <span className={styles.fileName}>{poster.name}</span>
                <TicketButton variant="ghost" onClick={() => setPoster(null)}>
                  Quitar
                </TicketButton>
              </>
            ) : (
              <>
                <TicketButton variant="secondary" onClick={() => fileInput.current?.click()}>
                  Subir cartel
                </TicketButton>
                <span className={`${frame.quiet} ${styles.dragHint}`}>o arrástralo aquí</span>
              </>
            )}
            <input
              ref={fileInput}
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </div>
          <div className={styles.actions}>
            <TicketButton disabled={reading} onClick={() => void read()}>
              {reading ? 'Leyendo…' : draft ? 'Leer otra vez' : 'Leer con IA'}
            </TicketButton>
            <Link className={styles.manual} href="/events/new">
              Prefiero llenarlo a mano
            </Link>
          </div>
        </div>
      ) : null}

      {draft ? (
        <div className={styles.review}>
          <div className={styles.reviewHead}>
            <h2 className={styles.h2}>Revisa el borrador</h2>
            <span className={styles.badge} data-source={draft.source}>
              {draft.source === 'ia' ? 'Leído con IA' : 'Leído sin IA'}
            </span>
          </div>

          {draft.warnings.length ? (
            <ul className={styles.warnings} aria-label="Revisar">
              {draft.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}

          <div className={styles.grid}>
            <Field
              label="Título"
              hint={source('title', true)}
              value={draft.title}
              maxLength={120}
              onChange={(event) => set('title', event.target.value)}
            />
            <div className={styles.field}>
              <span className={styles.selectLabel}>Recinto</span>
              <SheetSelect
                label="Recinto"
                value={draft.venueId}
                placeholder={draft.venueText ? `«${draft.venueText}»: elegir` : 'Elegir recinto'}
                options={venues.map((v) => ({ value: v.id, label: v.name }))}
                onChange={(venueId) => set('venueId', venueId)}
              />
              {source('venue', true) ? (
                <span className={styles.source}>{source('venue', true)}</span>
              ) : null}
            </div>
            <Field
              label={functionsCount > 1 ? 'Inicio (función 1)' : 'Inicio'}
              hint={source('date', true)}
              type="datetime-local"
              value={draft.startDate}
              onChange={(event) => set('startDate', event.target.value)}
            />
            <Field
              label="Apertura de puertas"
              hint={source('doors')}
              type="datetime-local"
              value={draft.doorsAt}
              onChange={(event) => set('doorsAt', event.target.value)}
            />
            <Field
              label="Fin"
              type="datetime-local"
              value={draft.endDate}
              onChange={(event) => set('endDate', event.target.value)}
            />
            <Field
              label="Inicio de venta"
              hint="Vacío: se vende al publicar."
              type="datetime-local"
              value={draft.salesStartAt}
              onChange={(event) => set('salesStartAt', event.target.value)}
            />
            <div className={styles.field}>
              <span className={styles.selectLabel}>Categoría</span>
              <SheetSelect
                label="Categoría"
                placeholder="Elegir categoría"
                value={draft.category}
                options={CATEGORIES}
                onChange={(category) => set('category', category)}
              />
            </div>
            <Field
              label="Género"
              value={draft.genre}
              onChange={(event) => set('genre', event.target.value)}
            />
            <Field
              label="Artistas"
              hint={source('artists') ?? 'Separados por coma; el primero es el principal.'}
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
            <Field
              label="Edad mínima"
              hint={source('minAge')}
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
            <section className={styles.block} aria-labelledby="ai-functions">
              <div className={styles.zonesHead}>
                <h3 id="ai-functions" className={styles.h3}>
                  Otras funciones
                </h3>
                <span className={frame.quiet}>
                  Se crearán {functionsCount} eventos en borrador con las mismas zonas
                </span>
              </div>
              {extraDates.map((d, index) => (
                <div key={index} className={styles.functionRow}>
                  <Field
                    label={`Inicio (función ${index + 2})`}
                    type="datetime-local"
                    value={d.startDate}
                    onChange={(event) => setExtra(index, { startDate: event.target.value })}
                  />
                  <div className={styles.field}>
                    <span className={styles.selectLabel}>Recinto</span>
                    <SheetSelect
                      label={`Recinto de la función ${index + 2}`}
                      value={d.venueId}
                      placeholder={d.venueText ? `«${d.venueText}»: elegir` : 'Elegir recinto'}
                      options={venues.map((v) => ({ value: v.id, label: v.name }))}
                      onChange={(venueId) => setExtra(index, { venueId })}
                    />
                  </div>
                  <TicketButton
                    variant="ghost"
                    aria-label={`Quitar la función ${index + 2}`}
                    onClick={() =>
                      set(
                        'extraDates',
                        extraDates.filter((_, i) => i !== index)
                      )
                    }
                  >
                    Quitar
                  </TicketButton>
                </div>
              ))}
            </section>
          ) : null}

          <label className={styles.label} htmlFor="ai-description">
            Descripción
          </label>
          <textarea
            id="ai-description"
            className={styles.textarea}
            rows={7}
            maxLength={4000}
            value={draft.description}
            onChange={(event) => set('description', event.target.value)}
          />

          <div className={styles.zonesHead}>
            <h3 className={styles.h3}>Zonas y precios</h3>
            <span className={overCapacity ? frame.danger : frame.quiet}>
              {totalCapacity.toLocaleString('es-MX')} lugares
              {venue?.capacity ? ` de ${venue.capacity.toLocaleString('es-MX')}` : ''}
            </span>
          </div>
          <div className={styles.zones}>
            {zones.map((zone, index) => (
              <div key={index} className={styles.zone}>
                <Field
                  label="Zona"
                  value={zone.name}
                  error={attempted && !zone.name.trim() ? 'Ponle nombre a la zona.' : undefined}
                  onChange={(event) => setZone(index, { name: event.target.value })}
                />
                <Field
                  label="Precio"
                  kind="money"
                  value={zone.price}
                  error={attempted && !(Number(zone.price) > 0) ? 'Falta el precio.' : undefined}
                  onChange={(event) => setZone(index, { price: event.target.value })}
                />
                <Field
                  label="Cupo"
                  inputMode="numeric"
                  value={zone.capacity}
                  error={attempted && !(Number(zone.capacity) > 0) ? 'Falta el cupo.' : undefined}
                  onChange={(event) =>
                    setZone(index, { capacity: event.target.value.replace(/\D/g, '') })
                  }
                />
                <TicketButton
                  variant="ghost"
                  disabled={zones.length === 1}
                  aria-label={`Quitar zona ${zone.name || index + 1}`}
                  onClick={() => setZones((rows) => rows.filter((_, i) => i !== index))}
                >
                  Quitar
                </TicketButton>
              </div>
            ))}
          </div>
          <div>
            <TicketButton
              variant="secondary"
              disabled={zones.length >= 20}
              onClick={() => setZones((rows) => [...rows, { name: '', price: '', capacity: '' }])}
            >
              Agregar zona
            </TicketButton>
          </div>
          {draft.priceNote ? <p className={frame.quiet}>{draft.priceNote}</p> : null}
          {source('zones') ? <p className={styles.source}>{source('zones')}</p> : null}

          {draft.salesPhases.length ? (
            <section className={styles.block} aria-labelledby="ai-phases">
              <div className={styles.zonesHead}>
                <h3 id="ai-phases" className={styles.h3}>
                  Fases de venta
                </h3>
                <span className={frame.quiet}>Se crean junto con el evento</span>
              </div>
              {draft.salesPhases.map((phase, index) => (
                <div key={index} className={styles.phaseRow}>
                  <Field
                    label={PHASE_LABEL[phase.kind]}
                    hint={phase.note && !phase.name.includes(phase.note) ? phase.note : undefined}
                    value={phase.name}
                    onChange={(event) => setPhase(index, { name: event.target.value })}
                  />
                  <Field
                    label="Abre"
                    type="datetime-local"
                    value={phase.startsAt}
                    onChange={(event) => setPhase(index, { startsAt: event.target.value })}
                  />
                  <Field
                    label="Cierra"
                    type="datetime-local"
                    value={phase.endsAt}
                    onChange={(event) => setPhase(index, { endsAt: event.target.value })}
                  />
                  <TicketButton
                    variant="ghost"
                    aria-label={`Quitar la fase ${phase.name}`}
                    onClick={() =>
                      set(
                        'salesPhases',
                        draft.salesPhases.filter((_, i) => i !== index)
                      )
                    }
                  >
                    Quitar
                  </TicketButton>
                </div>
              ))}
            </section>
          ) : null}

          {error ? (
            <p className={frame.danger} role="alert">
              {error}
            </p>
          ) : null}

          <div className={frame.saveBar}>
            <span className={frame.quiet}>
              {missing.length
                ? `Falta: ${missing.join(', ')}`
                : `${zones.length} ${zones.length === 1 ? 'zona' : 'zonas'} · desde ${formatTicketAmount(
                    Math.min(...zones.map((z) => Number(z.price) || 0))
                  )}`}
            </span>
            <TicketButton disabled={saving} onClick={() => void create()}>
              {saving
                ? 'Creando…'
                : functionsCount > 1
                  ? `Crear ${functionsCount} borradores`
                  : 'Crear borrador'}
            </TicketButton>
          </div>
        </div>
      ) : error ? (
        <p className={frame.danger} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
