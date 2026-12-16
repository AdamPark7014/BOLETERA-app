import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventCategory, Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventManagementService } from '../event-management/event-management.service';
import { EventAiClaude, type ClaudeEventDraft } from './event-ai.claude';
import {
  addMinutesLocal,
  draftFromRules,
  guessCategory,
  matchVenue,
  parseTime,
} from './event-draft-rules';
import {
  EVENT_AI_CATEGORIES,
  type EventAiCategory,
  type EventDraft,
  type EventDraftRequest,
  type EventDraftZone,
  type VenueOption,
} from './event-draft.types';

const MEXICO = 'America/Mexico_City';
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** El cuerpo JSON topa en 1 MB: el admin reduce el cartel a 1280 px en JPEG antes de mandarlo. */
const MAX_IMAGE_BASE64 = 950_000;
const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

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

/**
 * Une lo que dijo el modelo con lo que las reglas pueden comprobar. Las reglas
 * mandan en lo verificable: si el modelo da una fecha que no aparece en el
 * texto y las reglas encuentran otra, se avisa en lugar de callar.
 */
export function mergeClaudeDraft(
  ai: ClaudeEventDraft,
  text: string,
  venues: VenueOption[],
  now: Date
): EventDraft {
  const rules = draftFromRules(text, venues, now);
  const warnings = cleanList(ai.doubts, 8, 200);

  const date = /^\d{4}-\d{2}-\d{2}$/.test(ai.date ?? '') ? ai.date : '';
  const time = parseTime(ai.time ?? '') ?? null;
  let startDate = '';
  if (date && time)
    startDate = `${date}T${String(time.h).padStart(2, '0')}:${String(time.m).padStart(2, '0')}`;
  else if (date) {
    startDate = `${date}T20:00`;
    warnings.push('No venía la hora: puse 20:00; corrígela si es otra.');
  } else startDate = rules.startDate;

  if (
    text.trim() &&
    rules.startDate &&
    startDate &&
    rules.startDate.slice(0, 10) !== startDate.slice(0, 10)
  ) {
    warnings.push(
      `La fecha del cartel (${startDate.slice(0, 10)}) no coincide con la del texto (${rules.startDate.slice(0, 10)}). Revísala.`
    );
  }

  const doors = parseTime(ai.doorsTime ?? '');
  const end = parseTime(ai.endTime ?? '');
  const day = startDate.slice(0, 10);
  const doorsAt =
    day && doors
      ? `${day}T${String(doors.h).padStart(2, '0')}:${String(doors.m).padStart(2, '0')}`
      : rules.doorsAt;
  let endDate = '';
  if (day && end) {
    endDate = `${day}T${String(end.h).padStart(2, '0')}:${String(end.m).padStart(2, '0')}`;
    if (endDate <= startDate) endDate = addMinutesLocal(endDate, 24 * 60);
  }

  const venueText = cleanText(ai.venueText, 120);
  const venue = matchVenue(venueText, venues) ?? matchVenue(text, venues);
  if (!venue) {
    warnings.push(
      venueText
        ? `«${venueText}» no está entre tus recintos: elígelo o da de alta el recinto.`
        : 'No encontré el recinto: elígelo de la lista.'
    );
  }

  let zones = cleanZones(ai.zones);
  if (!zones.length) zones = rules.zones;
  if (!zones.length) warnings.push('No encontré precios: agrega al menos una zona con su precio.');
  else if (zones.some((z) => !z.price))
    warnings.push('Hay zonas sin precio: escríbelo antes de crear.');

  const minAge =
    Number.isInteger(ai.minAge) && ai.minAge > 0 && ai.minAge < 100 ? ai.minAge : rules.minAge;
  const duration =
    Number.isInteger(ai.durationMinutes) && ai.durationMinutes >= 10 && ai.durationMinutes <= 1440
      ? ai.durationMinutes
      : rules.durationMinutes;
  const color = /^#[0-9a-f]{6}$/i.test(ai.color ?? '') ? ai.color.toUpperCase() : '';
  const title = cleanText(ai.title, 120) || rules.title;
  const description = cleanText(ai.description, 4000).replace(/\bnull\b/gi, title);

  return {
    title,
    description,
    summary: cleanText(ai.summary, 140),
    metaDescription: cleanText(ai.metaDescription, 160),
    category: isCategory(ai.category) ? ai.category : guessCategory(`${title} ${text}`),
    genre: cleanText(ai.genre, 60),
    tags: cleanList(ai.tags, 8, 40),
    artists: cleanList(ai.artists, 10, 80),
    startDate,
    endDate,
    doorsAt,
    salesStartAt: '',
    venueText: venueText || venue?.name || '',
    city: cleanText(ai.city, 60) || venue?.city || '',
    venueId: venue?.id ?? '',
    zones,
    minAge,
    durationMinutes: duration,
    color,
    warnings: [...new Set(warnings)].slice(0, 10),
    source: 'ia',
  };
}

export type CreateFromDraftInput = Partial<EventDraft> & { venueId?: string };

@Injectable()
export class EventAiService {
  private readonly logger = new Logger(EventAiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly claude: EventAiClaude,
    private readonly events: EventManagementService,
    private readonly audit: AuditService
  ) {}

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
    const ai = await this.claude.draft({
      text,
      image,
      venueNames: venues.map((v) => `${v.name} (${v.city})`),
      today: todayInMexico(now),
    });
    if (ai) return mergeClaudeDraft(ai, text, venues, now);

    const rules = draftFromRules(text, venues, now);
    rules.warnings.unshift(
      image && !text
        ? 'La IA no respondió y sin texto no puedo leer el cartel: escribe los datos o inténtalo de nuevo.'
        : 'La IA no respondió: llené lo que pude leer del texto. Revisa todo.'
    );
    return rules;
  }

  /**
   * Crea el evento en BORRADOR con todas sus zonas, la descripción y los datos
   * para buscadores. Valida aquí lo mismo que el alta normal y un poco más
   * (cupo contra el recinto, zonas sin precio), porque el borrador pudo venir
   * de la IA y el promotor pudo no tocar nada.
   */
  async create(
    orgId: string,
    actorId: string | undefined,
    input: CreateFromDraftInput,
    now = new Date()
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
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
      timezone: MEXICO,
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
            role: index === 0 ? 'HEADLINER' : 'SUPPORT',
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
