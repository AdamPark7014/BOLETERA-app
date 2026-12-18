import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { EventCategory, Prisma, SalePhaseKind } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventManagementService } from '../event-management/event-management.service';
import { EventDatesService } from '../event-management/event-dates.service';
import { EventAiClaude, type ClaudeEventFacts } from './event-ai.claude';
import { postersDir, renderEventArt } from './event-poster';
import {
  allowedNumbers,
  clock,
  composeCopy,
  groundCopy,
  longDate,
  smartCase,
  type CopyFacts,
} from './event-draft-copy';
import {
  addMinutesLocal,
  draftFromRules,
  guessCategory,
  matchVenue,
  parseTime,
} from './event-draft-rules';
import {
  EVENT_AI_CATEGORIES,
  EVENT_AI_EVIDENCE_KEYS,
  EVENT_AI_PHASE_KINDS,
  type EventAiCategory,
  type EventAiEvidenceKey,
  type EventDraft,
  type EventDraftDate,
  type EventDraftEvidence,
  type EventDraftPhase,
  type EventDraftRequest,
  type EventDraftZone,
  type VenueOption,
} from './event-draft.types';

const MEXICO = 'America/Mexico_City';
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** El cuerpo JSON topa en 1 MB: el admin reduce el cartel a 1280 px en JPEG antes de mandarlo. */
const MAX_IMAGE_BASE64 = 950_000;
const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** ¿El nombre del artista va en el título? Sin acentos y por palabras completas. */
export function inTitle(name: string, title: string): boolean {
  const plain = (text: string) =>
    ` ${text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()} `;
  const wanted = plain(name);
  return wanted.trim().length > 0 && plain(title).includes(wanted);
}

/** «2027-02-14T20:00» en la zona del evento → instante UTC. */
function validTimeZone(value: string | null | undefined): string {
  if (!value) return MEXICO;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return MEXICO;
  }
}

export function zonedLocalToUtc(local: string, timeZone = MEXICO): Date {
  const [date, time] = local.split('T');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, m] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asZoned = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(guess - (asZoned - guess));
}

/** Hoy en México como «YYYY-MM-DD». */
function todayInMexico(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: MEXICO }).format(now);
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+\n/g, '\n').trim().slice(0, max) : '';
}

function cleanList(value: unknown, max: number, each = 60): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item, each);
    if (text && !out.some((x) => x.toLowerCase() === text.toLowerCase())) out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

function cleanZones(value: unknown): EventDraftZone[] {
  if (!Array.isArray(value)) return [];
  const zones: EventDraftZone[] = [];
  for (const raw of value.slice(0, 20)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const name = cleanText(r.name, 60);
    const price = Number(r.price);
    const capacity = Number(r.capacity);
    if (!name) continue;
    zones.push({
      name,
      price: Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : 0,
      capacity: Number.isInteger(capacity) && capacity > 0 ? capacity : null,
    });
  }
  return zones;
}

function isCategory(value: unknown): value is EventAiCategory {
  return typeof value === 'string' && (EVENT_AI_CATEGORIES as readonly string[]).includes(value);
}

const pad = (n: number) => String(n).padStart(2, '0');
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function at(day: string, raw: string): string {
  const t = parseTime(raw ?? '');
  return ISO_DAY.test(day) && t ? `${day}T${pad(t.h)}:${pad(t.m)}` : '';
}

function cleanEvidence(raw: unknown): EventDraftEvidence {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const from = ['cartel', 'texto', 'deducido', 'falta'].includes(String(r.from))
    ? (r.from as EventDraftEvidence['from'])
    : 'falta';
  return { from, quote: from === 'falta' ? '' : cleanText(r.quote, 80) };
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «SÁB», «sábado», «Sat» → 6; nada reconocible → null. */
export function weekdayIndex(raw: string): number | null {
  const w = raw.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  if (!w) return null;
  const keys = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
  const en = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const i = keys.findIndex((k) => w.startsWith(k));
  if (i >= 0) return i;
  const j = en.findIndex((k) => w.startsWith(k));
  return j >= 0 ? j : null;
}

/**
 * El título es el nombre del espectáculo: sin la fecha, el recinto ni la ciudad
 * que a veces se cuelan («Noche de jazz… en el Teatro Degollado, 4 de abril»).
 */
export function cleanTitle(title: string, places: string[]): string {
  let out = title;
  const date =
    /[,·|–-]\s*(?:(?:lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\w*\.?\s*)?\d{1,2}\s+(?:de\s+)?[a-záéíóú]+\.?(?:\s+(?:de\s+)?\d{4})?\s*$/i;
  out = out.replace(date, '').trim();
  for (const place of places.filter((p) => p && p.length > 3)) {
    const escaped = place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`\\s+(?:en|@)\\s+(?:el\\s+|la\\s+)?${escaped}\\b.*$`, 'i'), '')
      .replace(new RegExp(`\\s*[,·|–-]\\s*${escaped}\\s*$`, 'i'), '')
      .trim();
  }
  return out.replace(/[\s,·|–-]+$/, '').trim();
}

/**
 * Los avisos propios (comprobados) van primero; de las dudas de la IA se quitan
 * las que dicen lo mismo con otras palabras, para que el promotor no lea dos
 * veces «falta la hora».
 */
function mergeWarnings(own: string[], doubts: string[]): string[] {
  const topics: Array<[RegExp, RegExp]> = [
    [/hora/i, /hora de inicio|sin hora|falta la hora|no (?:trae|viene|indica) (?:la )?hora/i],
    [/precio/i, /precio/i],
    [/recinto/i, /recinto/i],
    [/coincide/i, /dice .+(?:y|;|,) ?el cartel|el cartel dice|no coincide|contradic/i],
    [/Revisa la fecha/i, /d[ií]a de la semana/i],
  ];
  const kept = doubts.filter(
    (d) =>
      !topics.some(([ownRe, doubtRe]) => own.some((o) => ownRe.test(o)) && doubtRe.test(d)) &&
      // El cupo lo pide la pantalla en cada zona; el aviso solo repetiría lo mismo.
      !/solo texto|sin cartel|no trae cartel|cupo|a[nñ]o (?:deducido|asignado)/i.test(d)
  );
  return [...new Set([...own, ...kept])].slice(0, 6);
}

/**
 * Une los datos que leyó la IA con lo que las reglas pueden comprobar. Las reglas
 * mandan en lo verificable: si el modelo da una fecha que no aparece en el texto y
 * las reglas encuentran otra, se avisa en lugar de callar. Los textos de la página
 * se escriben después (`EventAiService.draft`), solo con lo que salga de aquí.
 */
export function mergeClaudeDraft(
  ai: ClaudeEventFacts,
  text: string,
  venues: VenueOption[],
  now: Date
): EventDraft {
  const rules = draftFromRules(text, venues, now);
  const doubts = cleanList(ai.doubts, 6, 200);
  const warnings: string[] = [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: MEXICO }).format(now);

  type Fn = EventDraftDate & { endDate: string };
  const functions: Fn[] = [];
  for (const f of (Array.isArray(ai.functions) ? ai.functions : []).slice(0, 30)) {
    if (!f || !ISO_DAY.test(f.date ?? '') || f.date < today) continue;
    let startDate = at(f.date, f.time);
    if (!startDate) {
      startDate = `${f.date}T20:00`;
      warnings.push(
        `No venía la hora del ${longDate(`${f.date}T00:00`).replace(/^\S+ /, '')}: puse 20:00; corrígela si es otra.`
      );
    }
    const said = weekdayIndex(f.weekday ?? '');
    const real = new Date(`${f.date}T12:00:00Z`).getUTCDay();
    if (said !== null && said !== real) {
      warnings.push(
        `El cartel dice ${WEEKDAYS[said]}, pero el ${longDate(`${f.date}T00:00`).replace(/^\S+ /, '')} es ${WEEKDAYS[real]}. Revisa la fecha.`
      );
    }
    let endDate = at(f.date, f.endTime);
    if (endDate && endDate <= startDate) endDate = addMinutesLocal(endDate, 24 * 60);
    const venueText = cleanText(f.venueText, 120);
    const venue = matchVenue(venueText, venues);
    functions.push({
      startDate,
      doorsAt: at(f.date, f.doorsTime),
      endDate,
      venueText,
      city: cleanText(f.city, 60) || venue?.city || '',
      venueId: venue?.id ?? '',
    });
  }
  functions.sort((a, b) => a.startDate.localeCompare(b.startDate));
  const unique = functions.filter(
    (f, i) =>
      functions.findIndex((g) => g.startDate === f.startDate && g.venueText === f.venueText) === i
  );

  const main: Fn = unique[0] ?? {
    startDate: rules.startDate,
    doorsAt: rules.doorsAt,
    endDate: '',
    venueText: '',
    city: '',
    venueId: '',
  };
  if (!unique.length && !rules.startDate) warnings.push('No encontré la fecha: escríbela.');
  if (
    text.trim() &&
    rules.startDate &&
    main.startDate &&
    !unique.some((f) => f.startDate.slice(0, 10) === rules.startDate.slice(0, 10))
  ) {
    warnings.push(
      `La fecha del cartel (${main.startDate.slice(0, 10)}) no coincide con la del texto (${rules.startDate.slice(0, 10)}). Revísala.`
    );
  }
  // Si el cartel no nombra recinto pero el texto sí, el del texto vale para la función principal.
  if (!main.venueId) {
    const venue = matchVenue(text, venues);
    if (venue) {
      main.venueId = venue.id;
      main.venueText ||= venue.name;
      main.city ||= venue.city;
    }
  }
  for (const f of unique.length ? unique : [main]) {
    if (!f.venueId) {
      warnings.push(
        f.venueText
          ? `«${f.venueText}» no está entre tus recintos: elígelo o da de alta el recinto.`
          : 'No encontré el recinto: elígelo de la lista.'
      );
    }
  }

  let zones = cleanZones(ai.zones);
  if (!zones.length) zones = rules.zones;
  if (!zones.length) warnings.push('No encontré precios: agrega al menos una zona con su precio.');
  else if (zones.some((z) => !z.price))
    warnings.push('Hay zonas sin precio: escríbelo antes de crear.');

  const salesPhases: EventDraftPhase[] = [];
  for (const p of (Array.isArray(ai.salesPhases) ? ai.salesPhases : []).slice(0, 4)) {
    if (!p || !(EVENT_AI_PHASE_KINDS as readonly string[]).includes(p.kind)) continue;
    const startsAt = at(p.startDate, p.startTime || '10:00');
    if (!startsAt) continue;
    // Sin fecha de cierre: la preventa dura ese día; la venta general, hasta el evento.
    const endDay = p.endDate || (p.kind === 'PUBLIC' ? '' : p.startDate);
    const endsAt = at(endDay, p.endTime || '23:59');
    salesPhases.push({
      name: cleanText(p.name, 60) || (p.kind === 'PRESALE' ? 'Preventa' : 'Venta general'),
      kind: p.kind as EventDraftPhase['kind'],
      startsAt,
      endsAt: endsAt && endsAt > startsAt ? endsAt : '',
      note: cleanText(p.note, 120),
    });
  }
  // La venta general sigue hasta el evento; si el cartel no dice cuándo termina, termina al empezar.
  for (const p of salesPhases) if (!p.endsAt && main.startDate) p.endsAt = main.startDate;

  const minAge =
    Number.isInteger(ai.minAge) && ai.minAge > 0 && ai.minAge < 100 ? ai.minAge : rules.minAge;
  const duration =
    Number.isInteger(ai.durationMinutes) && ai.durationMinutes >= 10 && ai.durationMinutes <= 1440
      ? ai.durationMinutes
      : rules.durationMinutes;
  const color = /^#[0-9a-f]{6}$/i.test(ai.color ?? '') ? ai.color.toUpperCase() : '';
  const title =
    cleanTitle(
      smartCase(
        cleanText(ai.title, 120)
          .replace(/\bnull\b/gi, '')
          .trim()
      ),
      [main.venueText, venues.find((v) => v.id === main.venueId)?.name ?? '', main.city]
    ) || rules.title;

  const evidence: EventDraft['evidence'] = {};
  for (const key of EVENT_AI_EVIDENCE_KEYS) evidence[key] = cleanEvidence(ai.evidence?.[key]);
  // La cita manda sobre lo que el modelo diga: sin dato, «falta»; con dato y sin cita, «deducido».
  const has: Record<EventAiEvidenceKey, boolean> = {
    title: Boolean(title),
    date: Boolean(main.startDate),
    doors: Boolean(main.doorsAt),
    venue: Boolean(main.venueId || main.venueText),
    zones: zones.length > 0,
    artists: (ai.artists ?? []).length > 0,
    minAge: Boolean(minAge),
  };
  for (const key of EVENT_AI_EVIDENCE_KEYS) {
    const e = evidence[key]!;
    if (!has[key]) evidence[key] = { from: 'falta', quote: '' };
    else if (e.from === 'falta') evidence[key] = { from: 'deducido', quote: '' };
  }

  const [, ...extra] = unique;
  return {
    title,
    description: '',
    summary: '',
    metaDescription: '',
    category: isCategory(ai.category) ? ai.category : guessCategory(`${title} ${text}`),
    genre: cleanText(ai.genre, 60),
    tags: [],
    artists: cleanList(ai.artists, 12, 80).map(smartCase),
    startDate: main.startDate,
    endDate: main.endDate,
    doorsAt: main.doorsAt,
    salesStartAt: salesPhases.length ? salesPhases.map((p) => p.startsAt).sort()[0] : '',
    venueText: main.venueText || venues.find((v) => v.id === main.venueId)?.name || '',
    city: main.city,
    venueId: main.venueId,
    zones,
    minAge,
    durationMinutes: duration,
    color,
    extraDates: extra.map(({ endDate: _end, ...rest }) => rest),
    salesPhases,
    priceNote: cleanText(ai.priceNote, 120),
    evidence,
    warnings: mergeWarnings(warnings, doubts),
    source: 'ia',
  };
}

/** Lo que el editor de textos recibe: solo datos ya validados. */
export function copyFactsOf(d: EventDraft, venues: VenueOption[]): CopyFacts {
  const name = (id: string, fallback: string) => venues.find((v) => v.id === id)?.name ?? fallback;
  return {
    title: d.title,
    artists: d.artists,
    startDate: d.startDate,
    doorsAt: d.doorsAt,
    venueName: name(d.venueId, d.venueText),
    city: d.city,
    zones: d.zones,
    minAge: d.minAge,
    extraDates: d.extraDates.map((x) => ({
      startDate: x.startDate,
      venueName: name(x.venueId, x.venueText),
      city: x.city,
    })),
    genre: d.genre,
    priceNote: d.priceNote,
  };
}

export type CreateFromDraftInput = Partial<EventDraft> & {
  venueId?: string;
  /** Cartel oficial que subió el promotor: se vuelve el arte del evento. */
  poster?: { data: string; mediaType: string };
};

@Injectable()
export class EventAiService implements OnModuleInit {
  private readonly logger = new Logger(EventAiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly claude: EventAiClaude,
    private readonly events: EventManagementService,
    private readonly dates: EventDatesService,
    private readonly audit: AuditService
  ) {}

  onModuleInit() {
    // El póster generado lleva escritos el día y el recinto: si la fecha es nueva o cambió, se rehace.
    this.dates.onDatesChanged((orgId, eventIds) => this.refreshDateArt(orgId, eventIds));
  }

  /** Rehace solo el arte que generamos nosotros; el cartel o la imagen del promotor no se tocan. */
  private async refreshDateArt(orgId: string, eventIds: string[]) {
    for (const id of eventIds) {
      const event = await this.prisma.event.findFirst({
        where: { id, organizationId: orgId },
        select: { bannerImage: true, metadata: true },
      });
      const from = (event?.metadata as { aiArt?: { from?: string } } | null)?.aiArt?.from;
      if (from === 'tipografia') await this.generateArt(orgId, [id]);
      if (from === 'foto') {
        // La portada generada es esa misma foto, sin texto: sirve de fondo para la fecha nueva.
        const file = event?.bannerImage ? join(postersDir(), basename(event.bannerImage)) : '';
        const photo = file ? await readFile(file).catch(() => null) : null;
        if (!photo) continue;
        await this.generateArt(orgId, [id], undefined, false, {
          data: photo.toString('base64'),
          mediaType: 'image/jpeg',
        });
      }
    }
  }

  private async venues(orgId: string): Promise<VenueOption[]> {
    const rows = await this.prisma.venue.findMany({
      where: { organizationId: orgId },
      select: { id: true, name: true, city: true },
      orderBy: { name: 'asc' },
      take: 500,
    });
    return rows.map((v) => ({ id: v.id, name: v.name, city: v.city ?? '' }));
  }

  async draft(orgId: string, body: EventDraftRequest, now = new Date()): Promise<EventDraft> {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const text = cleanText(body?.text, 6000);
    let image: { data: string; mediaType: string } | undefined;
    if (body?.image) {
      const { data, mediaType } = body.image;
      if (typeof data !== 'string' || !IMAGE_TYPES.has(mediaType)) {
        throw new BadRequestException('El cartel debe ser JPG, PNG o WebP.');
      }
      const clean = data.replace(/^data:[^;]+;base64,/, '');
      if (clean.length > MAX_IMAGE_BASE64)
        throw new BadRequestException('El cartel pesa demasiado.');
      image = { data: clean, mediaType };
    }
    if (!text && !image)
      throw new BadRequestException('Pega el texto del evento o sube el cartel.');

    const venues = await this.venues(orgId);
    const facts = await this.claude.extract({
      text,
      image,
      venueNames: venues.map((v) => `${v.name} (${v.city})`),
      today: todayInMexico(now),
    });
    if (facts) {
      const draft = mergeClaudeDraft(facts, text, venues, now);
      await this.writeCopy(draft, venues);
      return draft;
    }

    const rules = draftFromRules(text, venues, now);
    rules.warnings.unshift(
      image && !text
        ? 'La IA no respondió y sin texto no puedo leer el cartel: escribe los datos o inténtalo de nuevo.'
        : 'La IA no respondió: llené lo que pude leer del texto. Revisa todo.'
    );
    return rules;
  }

  /**
   * Paso 2: la IA redacta con los datos ya validados; `groundCopy` quita cualquier
   * frase con una cifra que esos datos no respaldan. Si la IA no responde o lo que
   * queda es pobre, se usa el texto sobrio armado con los mismos datos.
   */
  private async writeCopy(draft: EventDraft, venues: VenueOption[]) {
    const facts = copyFactsOf(draft, venues);
    const fallback = composeCopy(facts);
    const human = {
      evento: facts.title,
      artistas: facts.artists,
      categoria: draft.category,
      genero: facts.genre,
      funciones: [
        {
          fecha: longDate(facts.startDate),
          hora: clock(facts.startDate),
          recinto: facts.venueName,
          ciudad: facts.city,
        },
        ...facts.extraDates.map((x) => ({
          fecha: longDate(x.startDate),
          hora: clock(x.startDate),
          recinto: x.venueName,
          ciudad: x.city,
        })),
      ].filter((f) => f.fecha),
      puertas: facts.doorsAt ? clock(facts.doorsAt) : '',
      edadMinima: facts.minAge ?? 0,
      zonas: facts.zones.map((z) => z.name),
    };
    const ai = draft.title ? await this.claude.write(human) : null;
    const allowed = allowedNumbers(facts);
    const ground = (value: unknown, max: number) =>
      groundCopy(cleanText(value, max), allowed).text.slice(0, max);
    const description = ai ? ground(ai.description, 2000) : '';
    draft.description = description.length >= 80 ? description : fallback.description;
    draft.summary = (ai && ground(ai.summary, 140)) || fallback.summary;
    draft.metaDescription = (ai && ground(ai.metaDescription, 160)) || fallback.metaDescription;
    draft.tags = ai ? cleanList(ai.tags, 6, 40).map((t) => t.toLowerCase()) : [];
  }

  /**
   * Crea el evento (y sus otras funciones, si es gira) en BORRADOR. Se valida
   * todo antes de crear nada, para no dejar media gira hecha.
   */
  async create(
    orgId: string,
    actorId: string | undefined,
    input: CreateFromDraftInput,
    now = new Date()
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const extra = (Array.isArray(input?.extraDates) ? input.extraDates : []).slice(0, 30);
    for (const [index, f] of extra.entries()) {
      const n = index + 2;
      if (!f?.startDate || !LOCAL_RE.test(f.startDate)) {
        throw new BadRequestException(`La función ${n} no tiene fecha y hora.`);
      }
      if (!f.venueId) throw new BadRequestException(`Elige el recinto de la función ${n}.`);
    }
    const venueIds = [...new Set([input?.venueId ?? '', ...extra.map((f) => f.venueId)])];
    const owned = await this.prisma.venue.count({
      where: { id: { in: venueIds }, organizationId: orgId },
    });
    if (owned !== venueIds.length) throw new NotFoundException('Elige uno de tus recintos.');

    const main = await this.createOne(orgId, actorId, input, now, extra.length + 1);
    const ids = [main.id];
    for (const f of extra) {
      const copy = await this.createOne(
        orgId,
        actorId,
        { ...input, startDate: f.startDate, doorsAt: f.doorsAt, venueId: f.venueId, endDate: '' },
        now,
        extra.length + 1,
        main.id
      );
      ids.push(copy.id);
    }

    // Gira o doble función: un solo evento con sus fechas.
    let seriesId: string | undefined;
    if (ids.length > 1) {
      seriesId = (await this.dates.fromEvent(orgId, main.id, actorId)).seriesId;
      await this.dates.attach(orgId, seriesId, ids.slice(1), actorId);
    }

    const notes: string[] = [];
    const phases = (Array.isArray(input?.salesPhases) ? input.salesPhases : []).slice(0, 4);
    for (const id of ids) {
      for (const phase of phases) {
        if (!(EVENT_AI_PHASE_KINDS as readonly string[]).includes(phase?.kind)) continue;
        if (!LOCAL_RE.test(phase.startsAt ?? '') || !LOCAL_RE.test(phase.endsAt ?? '')) continue;
        try {
          await this.events.createSalePhase(id, orgId, {
            name: cleanText(phase.name, 60) || 'Preventa',
            kind: phase.kind as SalePhaseKind,
            startsAt: zonedLocalToUtc(phase.startsAt),
            endsAt: zonedLocalToUtc(phase.endsAt),
            notes: cleanText(phase.note, 200) || null,
          });
        } catch (error) {
          notes.push(`No se creó la fase «${phase.name}»: ${(error as Error).message}`);
        }
      }
    }
    // Arte automático: el cartel si lo subieron; si no, póster con la tipografía sobre el recinto en 3D.
    notes.push(...(await this.generateArt(orgId, ids, input?.poster)));
    return { ...main, ids, seriesId, notes: [...new Set(notes)] };
  }

  /**
   * Póster (3:4) y portada (12:5) de cada evento. Nunca tumba el alta: si algo falla, queda una nota y
   * el evento sigue con el arte de reserva de la web. `force` rehace también los que ya tienen imagen
   * propia (botón «Rehacer arte»); sin él solo se llena lo vacío o lo que generó esta misma función.
   */
  async generateArt(
    orgId: string,
    eventIds: string[],
    poster?: { data: string; mediaType: string },
    force = false,
    photo?: { data: string; mediaType: string }
  ): Promise<string[]> {
    const notes: string[] = [];
    let cartel: Buffer | null = null;
    if (poster?.data) {
      if (!IMAGE_TYPES.has(poster.mediaType)) {
        notes.push('El cartel no es JPG, PNG ni WebP: se generó el arte sin él.');
      } else {
        cartel = Buffer.from(poster.data.replace(/^data:[^,]*,/, ''), 'base64');
        if (cartel.length > 6_000_000) cartel = null;
      }
    }
    let photoBuf: Buffer | null = null;
    if (photo?.data && IMAGE_TYPES.has(photo.mediaType)) {
      photoBuf = Buffer.from(photo.data.replace(/^data:[^,]*,/, ''), 'base64');
      if (photoBuf.length > 6_000_000) photoBuf = null;
    }
    for (const id of eventIds) {
      const event = await this.prisma.event.findFirst({
        where: { id, organizationId: orgId },
        select: {
          id: true,
          title: true,
          startsAt: true,
          timezone: true,
          category: true,
          image: true,
          metadata: true,
          venue: { select: { name: true, city: true, timezone: true } },
          organization: { select: { name: true } },
          artists: {
            orderBy: { sortOrder: 'asc' },
            select: { role: true, artist: { select: { name: true } } },
          },
        },
      });
      if (!event) {
        notes.push('No se encontró el evento para hacer su arte.');
        continue;
      }
      const meta = (event.metadata ?? {}) as Record<string, unknown>;
      const ownImage = Boolean(event.image) && !meta.aiArt;
      if (ownImage && !force) continue;
      const aiDraft = (meta.aiDraft ?? {}) as { color?: string };
      const head = event.artists.find((a) => a.role === 'HEADLINER')?.artist.name;
      try {
        const art = await renderEventArt(
          event.id,
          {
            title: event.title,
            headliner: head,
            support: event.artists.filter((a) => a.role !== 'HEADLINER').map((a) => a.artist.name),
            startsAt: event.startsAt,
            timeZone: event.venue?.timezone || event.timezone || MEXICO,
            venueName: event.venue?.name ?? '',
            city: event.venue?.city ?? '',
            color: aiDraft.color,
            category: event.category,
            brand: 'Black Ticket',
          },
          cartel,
          Date.now(),
          photoBuf
        );
        // Dibujar tarda: se relee para no pisar lo que se haya editado mientras tanto.
        const latest = await this.prisma.event.findUnique({
          where: { id: event.id },
          select: { metadata: true },
        });
        await this.prisma.event.update({
          where: { id: event.id },
          data: {
            image: art.image,
            bannerImage: art.bannerImage,
            metadata: {
              ...((latest?.metadata ?? meta) as Record<string, unknown>),
              posterAspect: '3/4',
              aiArt: {
                from: cartel ? 'cartel' : photoBuf ? 'foto' : 'tipografia',
                at: new Date().toISOString(),
              },
            } as Prisma.InputJsonValue,
          },
        });
      } catch (error) {
        this.logger.warn(`Arte del evento ${event.id}: ${(error as Error).message}`);
        notes.push('No se pudo generar el arte del evento; puedes subirlo después.');
      }
    }
    return [...new Set(notes)];
  }

  /**
   * Crea el evento en BORRADOR con todas sus zonas, la descripción y los datos
   * para buscadores. Valida aquí lo mismo que el alta normal y un poco más
   * (cupo contra el recinto, zonas sin precio), porque el borrador pudo venir
   * de la IA y el promotor pudo no tocar nada.
   */
  private async createOne(
    orgId: string,
    actorId: string | undefined,
    input: CreateFromDraftInput,
    now: Date,
    functions: number,
    groupOf?: string
  ) {
    const title = cleanText(input?.title, 120);
    if (title.length < 3)
      throw new BadRequestException('El título necesita al menos 3 caracteres.');
    if (!input.startDate || !LOCAL_RE.test(input.startDate)) {
      throw new BadRequestException('Indica la fecha y hora de inicio.');
    }
    const venue = await this.prisma.venue.findFirst({
      where: { id: input.venueId ?? '', organizationId: orgId },
      select: { id: true, name: true, totalCapacity: true, timezone: true },
    });
    if (!venue) throw new NotFoundException('Elige uno de tus recintos.');
    // Las horas del borrador son las del cartel: hora local del recinto (Tijuana, Cancún… no son CDMX).
    const timeZone = validTimeZone(venue.timezone);

    const startsAt = zonedLocalToUtc(input.startDate, timeZone);
    if (startsAt.getTime() < now.getTime())
      throw new BadRequestException('La fecha de inicio ya pasó.');

    const optionalDate = (value: string | undefined, label: string): Date | undefined => {
      if (!value) return undefined;
      if (!LOCAL_RE.test(value)) throw new BadRequestException(`${label} no es una fecha válida.`);
      return zonedLocalToUtc(value, timeZone);
    };
    const endsAt = optionalDate(input.endDate, 'El fin');
    const doorsAt = optionalDate(input.doorsAt, 'La apertura de puertas');
    const salesStartAt = optionalDate(input.salesStartAt, 'El inicio de venta');
    if (endsAt && endsAt <= startsAt)
      throw new BadRequestException('El fin es anterior o igual al inicio.');
    if (doorsAt && doorsAt > startsAt)
      throw new BadRequestException('Las puertas abren después de que empieza.');
    if (salesStartAt && salesStartAt >= startsAt) {
      throw new BadRequestException('La venta abre después de que empieza el evento.');
    }

    const zones = cleanZones(input.zones);
    if (!zones.length) throw new BadRequestException('Agrega al menos una zona con precio y cupo.');
    const names = new Set<string>();
    for (const zone of zones) {
      if (!zone.price) throw new BadRequestException(`La zona «${zone.name}» no tiene precio.`);
      if (!zone.capacity) throw new BadRequestException(`La zona «${zone.name}» no tiene cupo.`);
      const key = zone.name.toLowerCase();
      if (names.has(key)) throw new BadRequestException(`La zona «${zone.name}» está repetida.`);
      names.add(key);
    }
    const capacity = zones.reduce((sum, z) => sum + (z.capacity ?? 0), 0);
    if (venue.totalCapacity > 0 && capacity > venue.totalCapacity) {
      throw new BadRequestException(
        `El cupo de las zonas (${capacity.toLocaleString('es-MX')}) supera el aforo de ${venue.name} (${venue.totalCapacity.toLocaleString('es-MX')}).`
      );
    }

    const [first, ...rest] = zones;
    // El alta normal crea el evento y la primera zona; así el evento nace igual
    // que uno hecho a mano (slug, estado DRAFT, metadata, ventana de venta).
    const created = (await this.events.createEvent(orgId, {
      title,
      description: cleanText(input.description, 4000),
      type: 'single',
      startDate: startsAt,
      endDate: endsAt,
      venueId: venue.id,
      capacity,
      basePrice: first.price,
      zoneName: first.name,
      timezone: timeZone,
      salesStartAt: salesStartAt?.toISOString(),
    })) as { id: string; offers?: Array<{ id: string }>; metadata?: unknown };

    const prices = zones.map((z) => z.price);
    const category: EventCategory = isCategory(input.category)
      ? (input.category as EventCategory)
      : EventCategory.MUSIC;
    const minAge =
      Number.isInteger(input.minAge) &&
      (input.minAge as number) > 0 &&
      (input.minAge as number) < 100
        ? (input.minAge as number)
        : null;
    const duration =
      Number.isInteger(input.durationMinutes) &&
      (input.durationMinutes as number) >= 10 &&
      (input.durationMinutes as number) <= 1440
        ? (input.durationMinutes as number)
        : null;
    const meta = {
      ...((created.metadata as Record<string, unknown>) ?? {}),
      createdFrom: 'admin_ai',
      ...(minAge ? { eventPolicies: { minAge } } : {}),
      aiDraft: {
        source: input.source === 'ia' ? 'ia' : 'reglas',
        summary: cleanText(input.summary, 140),
        metaDescription: cleanText(input.metaDescription, 160),
        tags: cleanList(input.tags, 8, 40),
        color: /^#[0-9a-f]{6}$/i.test(input.color ?? '') ? input.color : '',
        priceNote: cleanText(input.priceNote, 120),
        // Gira o doble función: todas las fechas apuntan a la primera.
        ...(functions > 1 ? { functions, groupOf: groupOf ?? null } : {}),
        createdAt: now.toISOString(),
      },
    };

    await this.prisma.$transaction(async (tx) => {
      const firstOffer = created.offers?.[0];
      if (firstOffer) {
        await tx.offer.update({
          where: { id: firstOffer.id },
          data: { totalQuantity: first.capacity!, remainingQuantity: first.capacity!, minAge },
        });
      }
      for (const zone of rest) {
        await tx.offer.create({
          data: {
            eventId: created.id,
            name: zone.name,
            zone: zone.name,
            basePrice: new Decimal(zone.price),
            currency: 'MXN',
            totalQuantity: zone.capacity!,
            remainingQuantity: zone.capacity!,
            minAge,
            startDate: startsAt,
            endDate: endsAt ?? startsAt,
          },
        });
      }
      await tx.event.update({
        where: { id: created.id },
        data: {
          category,
          genre: cleanText(input.genre, 60) || null,
          doorsAt: doorsAt ?? null,
          durationMinutes: duration,
          minPrice: new Decimal(Math.min(...prices)),
          maxPrice: new Decimal(Math.max(...prices)),
          metadata: meta as Prisma.InputJsonValue,
        },
      });

      const artists = cleanList(input.artists, 10, 80);
      for (const [index, name] of artists.entries()) {
        const existing = await tx.artist.findFirst({
          where: { organizationId: orgId, name: { equals: name, mode: 'insensitive' } },
          select: { id: true },
        });
        const artist =
          existing ??
          (await tx.artist.create({
            data: {
              organizationId: orgId,
              name,
              slug: `${name
                .normalize('NFD')
                .replace(/[̀-ͯ]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/(^-|-$)/g, '')}-${Date.now().toString(36)}${index}`,
            },
            select: { id: true },
          }));
        await tx.eventArtist.create({
          data: {
            eventId: created.id,
            artistId: artist.id,
            // «Lucero y Mijares»: quien va en el título es estelar, no abridor.
            role: index === 0 || inTitle(name, title) ? 'HEADLINER' : 'SUPPORT',
            sortOrder: index,
          },
        });
      }
    });

    await this.audit.log({
      action: 'event.created_with_ai',
      entityType: 'Event',
      entityId: created.id,
      organizationId: orgId,
      userId: actorId,
      metadata: { zones: zones.length, capacity, source: meta.aiDraft.source },
    });
    this.logger.log(`Evento creado con IA: ${created.id} (${title})`);
    return { id: created.id, zones: zones.length, capacity };
  }
}
