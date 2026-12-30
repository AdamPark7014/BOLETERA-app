import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EventArtistRole,
  EventSeriesKind,
  EventStatus,
  Prisma,
  TicketStatus,
} from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import {
  DEFAULT_TURNAROUND_MINUTES,
  eventTimeZone,
  formatLocalDateTime,
  isValidTimezone,
  parseLocalDateTime,
  zonedTimeToUtc,
  type ScheduleOccurrence,
} from '@boletera/shared';
import { AuditService } from '../../common/audit.service';
import { aforoTotal, zonasConAforo } from '../../common/aforo-del-plano';
import { isListedEvent, isUnlistedEvent } from '../../common/event-visibility';
import {
  EVENT_DATE_MARKS,
  FREE_CAST_KINDS,
  castKey,
  isEventDateMark,
} from '../../common/event-dates';
import { PrismaService } from '../prisma/prisma.service';
import { EventManagementService } from './event-management.service';
import { EventSeriesService, annotateConflicts } from './event-series.service';
import { inheritPromoterAccess } from './promoter-access-inherit';
import { SOBRA_POR_CUPO } from '../venue-layout/lugares-en-uso';

const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const MAX_DATES_PER_CALL = 60;
/** Boletos que todavía no son de nadie. */
const UNSOLD = [TicketStatus.AVAILABLE, TicketStatus.BLOCKED];

export type NewDateInput = { startLocal?: string; venueId?: string };
export type AddDatesInput = { sourceEventId?: string; dates?: NewDateInput[]; force?: boolean };
export type UpdateDateInput = {
  title?: string;
  startLocal?: string;
  doorsLocal?: string | null;
  salesStartLocal?: string | null;
  salesEndLocal?: string | null;
  venueId?: string;
  zones?: { offerId?: string; basePrice?: number }[];
  mark?: string | null;
  hidden?: boolean;
  /** Fuera de la cartelera pero se abre y se compra con su liga. Solo cuenta si queda fuera de la cartelera. */
  linkOnly?: boolean;
  force?: boolean;
};

type Meta = Record<string, unknown>;
type Db = Prisma.TransactionClient | PrismaService;

const asMeta = (value: unknown): Meta =>
  value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Meta) } : {};

/** Hora de pared del recinto → instante UTC. */
function localToUtc(value: unknown, timeZone: string, label: string): Date {
  if (typeof value !== 'string' || !LOCAL_RE.test(value)) {
    throw new BadRequestException(`${label}: indica día y hora.`);
  }
  const date = zonedTimeToUtc(parseLocalDateTime(value), timeZone);
  // «30 de febrero» se recorre a marzo en silencio: si no regresa igual, no existe.
  if (
    Number.isNaN(date.getTime()) ||
    formatLocalDateTime(date, timeZone).slice(0, 10) !== value.slice(0, 10)
  ) {
    throw new BadRequestException(`${label}: esa fecha no existe.`);
  }
  return date;
}

const zoneOf = (timezone: string | null | undefined) =>
  timezone && isValidTimezone(timezone) ? timezone : 'America/Mexico_City';

const castSelect = {
  select: { artistId: true, role: true, artist: { select: { name: true } } },
  orderBy: { sortOrder: 'asc' as const },
};

function castNames(artists: { role: EventArtistRole; artist: { name: string } }[]): string {
  const names = artists
    .filter((a) => a.role === EventArtistRole.HEADLINER)
    .map((a) => a.artist.name);
  if (names.length < 2) return names[0] ?? 'otro artista';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

const plainTitle = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Un evento con muchas fechas: `EventSeries` es el evento («Mijares») y cada `Event` una de sus
 * fechas, con su recinto, plano, precios, venta y estado propios. Aquí se agregan, repiten, cambian,
 * marcan, separan y quitan fechas una por una.
 */
@Injectable()
export class EventDatesService {
  private logger = new Logger(EventDatesService.name);

  constructor(
    private prisma: PrismaService,
    private events: EventManagementService,
    private series: EventSeriesService,
    private audit: AuditService
  ) {}

  private datesChanged?: (orgId: string, eventIds: string[]) => Promise<unknown>;

  /** Quien dibuja el arte se apunta aquí (no puede importarse: depende de este módulo). */
  onDatesChanged(listener: (orgId: string, eventIds: string[]) => Promise<unknown>) {
    this.datesChanged = listener;
  }

  /** En segundo plano: el arte tarda segundos y nunca tumba el cambio de la fecha. */
  private announce(orgId: string, eventIds: string[]) {
    void this.datesChanged?.(orgId, eventIds).catch((error: unknown) =>
      this.logger.warn(`Arte de las fechas: ${error instanceof Error ? error.message : error}`)
    );
  }

  private async ownedSeries(orgId: string, seriesId: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const row = await this.prisma.eventSeries.findFirst({
      where: { id: seriesId, organizationId: orgId },
      select: { id: true, name: true, kind: true, status: true },
    });
    if (!row) throw new NotFoundException('Evento no encontrado');
    return row;
  }

  private async ownedDate(orgId: string, seriesId: string, eventId: string) {
    await this.ownedSeries(orgId, seriesId);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, seriesId, organizationId: orgId },
      include: {
        offers: true,
        salePhases: true,
        seatMap: { select: { id: true } },
        _count: { select: { orders: true } },
      },
    });
    if (!event) throw new NotFoundException('Esa fecha no es de este evento');
    return event;
  }

  /** Boletos en manos de alguien: vendidos, usados, en reventa o apartados ahora mismo. */
  private async takenTickets(eventId: string) {
    return this.prisma.ticket.count({ where: { eventId, status: { notIn: UNSOLD } } });
  }

  /** El número de fecha es su lugar en el calendario. */
  private async renumber(db: Db, seriesId: string) {
    const rows = await db.event.findMany({
      where: { seriesId },
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, seriesOrder: true },
    });
    for (const [index, row] of rows.entries()) {
      if (row.seriesOrder === index + 1) continue;
      await db.event.update({ where: { id: row.id }, data: { seriesOrder: index + 1 } });
    }
  }

  private log(
    action: string,
    orgId: string,
    actorId: string | undefined,
    entity: { type: 'Event' | 'EventSeries'; id: string },
    metadata: Record<string, unknown>
  ) {
    return this.audit.log({
      action,
      entityType: entity.type,
      entityId: entity.id,
      organizationId: orgId,
      userId: actorId,
      metadata,
    });
  }

  // ==================== CREAR DESDE UN EVENTO ====================

  /** Convierte un evento suelto en uno con fechas. Si ya lo era, regresa el mismo. */
  async fromEvent(orgId: string, eventId: string, actorId?: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        category: true,
        timezone: true,
        venueId: true,
        seriesId: true,
      },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    if (event.seriesId) return { seriesId: event.seriesId, created: false };

    const result = await this.prisma.$transaction(async (tx) => {
      const series = await tx.eventSeries.create({
        data: {
          organizationId: orgId,
          venueId: event.venueId,
          name: event.title,
          // El slug del evento ya es único; el sufijo lo separa del suyo.
          slug: `${event.slug}-fechas`,
          description: event.description,
          kind: EventSeriesKind.SERIES,
          status: 'ACTIVE',
          category: event.category,
          timezone: zoneOf(event.timezone),
        },
        select: { id: true },
      });
      // Doble clic: solo la primera llamada encuentra el evento suelto.
      const linked = await tx.event.updateMany({
        where: { id: event.id, seriesId: null },
        data: { seriesId: series.id, seriesOrder: 1 },
      });
      if (linked.count === 0) throw new ConflictException('Ese evento ya tiene sus fechas juntas.');
      return series;
    });
    await this.log(
      'series.created_from_event',
      orgId,
      actorId,
      { type: 'EventSeries', id: result.id },
      { eventId }
    );
    return { seriesId: result.id, created: true };
  }

  // ==================== AGREGAR Y REPETIR ====================

  /**
   * Agrega fechas copiando una existente (por omisión, la más reciente que no se canceló): zonas y
   * precios, fases, artistas, tipos de comprador y políticas. Cada una nace en borrador.
   */
  async addDates(orgId: string, seriesId: string, input: AddDatesInput, actorId?: string) {
    const series = await this.ownedSeries(orgId, seriesId);
    const wanted = Array.isArray(input?.dates) ? input.dates : [];
    if (!wanted.length) throw new BadRequestException('Agrega al menos una fecha.');
    if (wanted.length > MAX_DATES_PER_CALL) {
      throw new BadRequestException(`Se agregan hasta ${MAX_DATES_PER_CALL} fechas a la vez.`);
    }
    const sourceSelect = { id: true, title: true, venueId: true, durationMinutes: true } as const;
    const source = input.sourceEventId
      ? await this.prisma.event.findFirst({
          where: { id: input.sourceEventId, seriesId, organizationId: orgId },
          select: sourceSelect,
        })
      : ((await this.prisma.event.findFirst({
          where: { seriesId, organizationId: orgId, status: { not: EventStatus.CANCELLED } },
          orderBy: { startsAt: 'desc' },
          select: sourceSelect,
        })) ??
        (await this.prisma.event.findFirst({
          where: { seriesId, organizationId: orgId },
          orderBy: { startsAt: 'desc' },
          select: sourceSelect,
        })));
    if (!source)
      throw new BadRequestException('Este evento no tiene ninguna fecha de la cual copiar.');

    const venues = await this.venueMap(orgId, [source.venueId, ...wanted.map((d) => d?.venueId)]);
    const now = Date.now();
    const seen = new Set<string>();
    const plan = wanted.map((item, index) => {
      const label = wanted.length > 1 ? `Fecha ${index + 1}` : 'La fecha nueva';
      const venue = venues.get(item?.venueId || source.venueId);
      if (!venue) throw new BadRequestException(`${label}: elige uno de tus recintos.`);
      const startsAt = localToUtc(item?.startLocal, venue.timezone, label);
      if (startsAt.getTime() <= now) throw new BadRequestException(`${label}: ya pasó.`);
      const key = `${venue.id}@${startsAt.getTime()}`;
      if (seen.has(key)) throw new BadRequestException(`${label}: está repetida.`);
      seen.add(key);
      return { venue, startsAt, startLocal: item.startLocal as string };
    });

    if (!input.force) {
      const clashes: string[] = [];
      for (const item of plan) {
        const clash = await this.venueClash(item.venue, item.startsAt, source.durationMinutes);
        if (clash) clashes.push(clash);
      }
      if (clashes.length) throw new ConflictException(clashes.join(' '));
    }

    const created: string[] = [];
    await this.prisma.$transaction(
      async (tx) => {
        for (const [index, item] of plan.entries()) {
          const copy = await this.events.cloneEvent(tx, orgId, source.id, {
            startsAt: item.startsAt,
            title: source.title,
            slugSuffix: `${index}`,
            seriesId,
            ...(item.venue.id !== source.venueId
              ? { venueId: item.venue.id, totalCapacity: item.venue.seats }
              : {}),
            timezone: item.venue.timezone,
          });
          created.push(copy.id);
        }
        // Las fechas nuevas las sigue viendo el promotor que ya tenía acceso al evento.
        await inheritPromoterAccess(tx, seriesId, created, source.id);
        // Traer de regreso un evento archivado lo saca del archivo.
        if (series.status === 'ARCHIVED' || series.status === 'COMPLETED') {
          await tx.eventSeries.update({ where: { id: seriesId }, data: { status: 'ACTIVE' } });
        }
        await this.renumber(tx, seriesId);
      },
      { timeout: 60_000 }
    );
    await this.log(
      'series.dates_added',
      orgId,
      actorId,
      { type: 'EventSeries', id: series.id },
      {
        sourceEventId: source.id,
        eventIds: created,
      }
    );
    this.logger.log(`Evento ${seriesId}: ${created.length} fecha(s) nuevas`);
    this.announce(orgId, created);
    return {
      added: created.length,
      eventIds: created,
      series: await this.series.getSeries(orgId, seriesId),
    };
  }

  /** Recintos de la organización con su zona horaria y los lugares de su plano vigente (butacas y de pie). */
  private async venueMap(orgId: string, ids: (string | undefined)[]) {
    const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id))];
    const rows = await this.prisma.venue.findMany({
      where: { id: { in: unique }, organizationId: orgId },
      select: { id: true, name: true, timezone: true, totalCapacity: true },
    });
    const map = new Map<string, { id: string; name: string; timezone: string; seats: number }>();
    for (const row of rows) {
      const seats = aforoTotal(await zonasConAforo(this.prisma, { venueId: row.id }));
      map.set(row.id, {
        id: row.id,
        name: row.name,
        timezone: zoneOf(row.timezone),
        seats: seats || row.totalCapacity,
      });
    }
    return map;
  }

  /** Frase del choque con la agenda del recinto, o null si está libre. */
  private async venueClash(
    venue: { id: string; name: string; timezone: string },
    startsAt: Date,
    durationMinutes: number | null,
    ignoreEventId?: string
  ): Promise<string | null> {
    const local = formatLocalDateTime(startsAt, venue.timezone);
    const slot = {
      startsAt: startsAt.toISOString(),
      localDate: local.slice(0, 10),
      localTime: local.slice(11, 16),
    } as ScheduleOccurrence;
    const { booked, blackouts } = await this.series.loadVenueCalendar(venue.id, [slot]);
    const [checked] = annotateConflicts(
      [slot],
      { durationMinutes: durationMinutes ?? undefined },
      booked.filter((b) => b.id !== ignoreEventId),
      blackouts,
      DEFAULT_TURNAROUND_MINUTES
    );
    if (!checked.blocking) return null;
    const why = checked.conflicts[0]?.withTitle;
    const day = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(`${slot.localDate}T12:00:00Z`)
    );
    return `El ${day} a las ${slot.localTime}, ${venue.name} ya está ocupado${why ? ` por «${why}»` : ''}.`;
  }

  // ==================== CAMBIAR UNA FECHA ====================

  /**
   * Cambia una sola fecha; las demás no se tocan. Mover día o recinto con boletos vendidos no se
   * hace aquí: eso es reprogramar y avisa a los compradores.
   */
  async updateDate(
    orgId: string,
    seriesId: string,
    eventId: string,
    patch: UpdateDateInput,
    actorId?: string
  ) {
    const event = await this.ownedDate(orgId, seriesId, eventId);
    if (event.status === EventStatus.CANCELLED) {
      throw new ConflictException(
        'Esta fecha está cancelada. Usa «Repetir» para traerla de nuevo.'
      );
    }
    const changesVenue = !!patch.venueId && patch.venueId !== event.venueId;
    const venues = await this.venueMap(orgId, [event.venueId, patch.venueId]);
    // Las fechas se leen en la zona guardada en el evento; la del recinto solo si el evento no la trae.
    const oldZone = eventTimeZone({ timezone: event.timezone, venue: venues.get(event.venueId) });
    const venue = venues.get(patch.venueId || event.venueId);
    if (!venue) throw new BadRequestException('Elige uno de tus recintos.');
    const timeZone = changesVenue ? venue.timezone : oldZone;

    // Al cambiar de recinto se conserva la hora de pared: 20:30 en Tijuana sigue siendo 20:30.
    const oldStartLocal = formatLocalDateTime(event.startsAt, oldZone).slice(0, 16);
    const startLocal = patch.startLocal ?? oldStartLocal;
    const startsAt =
      startLocal === oldStartLocal && timeZone === oldZone
        ? event.startsAt
        : localToUtc(startLocal, timeZone, 'La fecha');
    const moved = startsAt.getTime() !== event.startsAt.getTime();

    if (moved || changesVenue) {
      if (event.startsAt.getTime() < Date.now()) {
        throw new ConflictException('Esta fecha ya pasó. Usa «Repetir» para traerla de nuevo.');
      }
      if (startsAt.getTime() <= Date.now()) throw new BadRequestException('La fecha ya pasó.');
      if (event._count.orders > 0 || (await this.takenTickets(event.id)) > 0) {
        throw new ConflictException(
          changesVenue
            ? 'Ya hay compras para esta fecha: no se puede cambiar de recinto. Cancélala y agrega otra.'
            : 'Ya hay compras para esta fecha. Usa «Reprogramar» para moverla y avisar a los compradores.'
        );
      }
      if (changesVenue) {
        // Cambiar de recinto borra el plano de la fecha: lo que alguien bloqueó no se va con él.
        const blocked = await this.prisma.ticket.count({
          where: { eventId: event.id, status: TicketStatus.BLOCKED, NOT: SOBRA_POR_CUPO },
        });
        if (blocked) {
          throw new ConflictException(
            `Hay ${blocked === 1 ? '1 lugar bloqueado' : `${blocked} lugares bloqueados`} y el otro recinto tiene ` +
              'otros asientos. Desbloquea en Inventario y cambia enseguida: vuelven a la venta.'
          );
        }
      }
      if (!patch.force) {
        const clash = await this.venueClash(venue, startsAt, event.durationMinutes, event.id);
        if (clash) throw new ConflictException(clash);
      }
    }

    const delta = startsAt.getTime() - event.startsAt.getTime();
    const shift = (date: Date | null) => (date ? new Date(date.getTime() + delta) : null);
    /** Hora pedida, o la que tenía recorrida lo mismo que el inicio. */
    const pick = (value: string | null | undefined, current: Date | null, label: string) =>
      value === undefined
        ? shift(current)
        : value === null || value === ''
          ? null
          : localToUtc(value, timeZone, label);

    const doorsAt = pick(patch.doorsLocal, event.doorsAt, 'Puertas');
    const salesStartAt = pick(patch.salesStartLocal, event.salesStartAt, 'Abre la venta');
    const salesEndAt = pick(patch.salesEndLocal, event.salesEndAt, 'Cierra la venta');
    if (doorsAt && doorsAt > startsAt) {
      throw new BadRequestException('Las puertas abren después de que empieza.');
    }
    if (salesStartAt && salesStartAt >= startsAt) {
      throw new BadRequestException('La venta abre después de que empieza.');
    }
    if (salesEndAt && salesEndAt > startsAt) {
      throw new BadRequestException('La venta cierra después de que empieza.');
    }
    if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
      throw new BadRequestException('La venta no puede cerrar antes de abrir.');
    }

    const data: Prisma.EventUncheckedUpdateInput = {
      startsAt,
      endsAt: shift(event.endsAt),
      doorsAt,
      announceAt: shift(event.announceAt),
      publishAt: shift(event.publishAt),
      salesStartAt,
      salesEndAt,
      timezone: timeZone,
    };
    if (patch.title !== undefined) {
      const title = String(patch.title).trim();
      if (title.length < 3 || title.length > 120) {
        throw new BadRequestException('El nombre va de 3 a 120 caracteres.');
      }
      data.title = title;
    }

    const meta = asMeta(event.metadata);
    if (patch.mark !== undefined) {
      if (patch.mark === null || patch.mark === '') delete meta.dateMark;
      else if (isEventDateMark(patch.mark)) meta.dateMark = patch.mark;
      else
        throw new BadRequestException(
          `Marca inválida: ${Object.keys(EVENT_DATE_MARKS).join(', ')}.`
        );
    }
    if (patch.hidden !== undefined || patch.linkOnly !== undefined) {
      const fuera = patch.hidden ?? !isListedEvent(meta);
      const conLiga = patch.linkOnly ?? isUnlistedEvent(meta);
      if (fuera) meta.visibility = conLiga ? 'unlisted' : 'hidden';
      else if (meta.visibility === 'hidden' || meta.visibility === 'unlisted')
        delete meta.visibility;
    }

    const prices = this.readPrices(patch.zones, event.offers);
    if (prices.size) {
      const all = event.offers
        .filter((o) => o.isAvailable)
        .map((o) => prices.get(o.id) ?? Number(o.basePrice));
      if (all.length) {
        data.minPrice = new Decimal(Math.min(...all));
        data.maxPrice = new Decimal(Math.max(...all));
      }
    }

    if (changesVenue) {
      data.venueId = venue.id;
      data.totalCapacity = venue.seats;
      // El plano publicado era del otro recinto: vuelve a borrador y se publica con el nuevo.
      if (event.seatMap) {
        data.status = EventStatus.DRAFT;
        data.publishedAt = null;
        delete meta.publishedWithLayout;
        delete meta.publishedAt;
      }
      // Las zonas del recinto nuevo salen con un precio aproximado: no se vende hasta revisarlos.
      if (patch.hidden === undefined) meta.visibility = 'hidden';
    }
    data.metadata = meta as Prisma.InputJsonValue;

    await this.prisma.$transaction(async (tx) => {
      if (changesVenue) {
        // Vuelve a mirar dentro de la transacción: alguien pudo apartar mientras tanto.
        const orders = await tx.order.count({ where: { eventId: event.id } });
        const taken = await tx.ticket.count({
          where: { eventId: event.id, status: { notIn: UNSOLD } },
        });
        if (orders || taken)
          throw new ConflictException('Alguien acaba de apartar boletos de esta fecha.');
        // Solo se van los libres (y lo que sobraba por cupo). Si en medio alguien bloqueó o apartó uno, sigue aquí y
        // todo el cambio se deshace.
        await tx.ticket.deleteMany({
          where: {
            eventId: event.id,
            OR: [
              { status: TicketStatus.AVAILABLE },
              { status: TicketStatus.BLOCKED, ...SOBRA_POR_CUPO },
            ],
          },
        });
        if (await tx.ticket.count({ where: { eventId: event.id } })) {
          throw new ConflictException(
            'Alguien acaba de bloquear o apartar lugares de esta fecha. Revísalo y vuelve a intentar.'
          );
        }
        await tx.eventSeatMap.deleteMany({ where: { eventId: event.id } });
      }
      await tx.event.update({ where: { id: event.id }, data });
      for (const offer of event.offers) {
        const price = prices.get(offer.id);
        if (!moved && price === undefined) continue;
        await tx.offer.update({
          where: { id: offer.id },
          data: {
            ...(price !== undefined ? { basePrice: new Decimal(price) } : {}),
            ...(moved
              ? {
                  startDate: shift(offer.startDate) ?? startsAt,
                  endDate: shift(offer.endDate) ?? startsAt,
                }
              : {}),
          },
        });
      }
      if (moved) {
        for (const phase of event.salePhases) {
          await tx.salePhase.update({
            where: { id: phase.id },
            data: { startsAt: shift(phase.startsAt)!, endsAt: shift(phase.endsAt)! },
          });
        }
        await this.renumber(tx, seriesId);
      }
    });
    await this.log(
      'series.date_updated',
      orgId,
      actorId,
      { type: 'Event', id: event.id },
      {
        seriesId,
        fields: Object.keys(patch),
        previousStartsAt: moved ? event.startsAt.toISOString() : undefined,
        previousVenueId: changesVenue ? event.venueId : undefined,
      }
    );
    if (moved || changesVenue || patch.title !== undefined) this.announce(orgId, [event.id]);
    return this.series.getSeries(orgId, seriesId);
  }

  private readPrices(zones: UpdateDateInput['zones'], offers: { id: string; name: string }[]) {
    const prices = new Map<string, number>();
    if (zones === undefined) return prices;
    if (!Array.isArray(zones)) throw new BadRequestException('Los precios van por zona.');
    for (const zone of zones) {
      const offer = offers.find((o) => o.id === zone?.offerId);
      if (!offer) throw new BadRequestException('Una de las zonas no es de esta fecha.');
      const price = Number(zone.basePrice);
      if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) {
        throw new BadRequestException(`El precio de «${offer.name}» tiene que ser mayor que $0.`);
      }
      prices.set(offer.id, Math.round(price * 100) / 100);
    }
    return prices;
  }

  // ==================== JUNTAR, SEPARAR Y QUITAR ====================

  /** Eventos sueltos con el mismo cartel (o, sin artistas, el mismo nombre). */
  async candidates(orgId: string, seriesId: string) {
    const series = await this.ownedSeries(orgId, seriesId);
    const [own, loose] = await Promise.all([
      this.prisma.event.findMany({
        where: { seriesId, organizationId: orgId },
        select: { artists: castSelect },
      }),
      this.prisma.event.findMany({
        where: { organizationId: orgId, seriesId: null },
        orderBy: { startsAt: 'desc' },
        take: 500,
        select: {
          id: true,
          title: true,
          startsAt: true,
          timezone: true,
          status: true,
          venue: { select: { id: true, name: true } },
          artists: castSelect,
        },
      }),
    ]);
    const cast = own.map((e) => castKey(e.artists)).find(Boolean) ?? '';
    const name = plainTitle(series.name);
    return loose
      .filter((e) => {
        const key = castKey(e.artists);
        return cast && key ? key === cast : plainTitle(e.title) === name;
      })
      .map(({ artists: _artists, ...e }) => ({ ...e, startsAt: e.startsAt.toISOString() }));
  }

  /** Suma eventos que ya existen. Otro cartel es otro evento: no entra. */
  async attach(orgId: string, seriesId: string, eventIds: unknown, actorId?: string) {
    const series = await this.ownedSeries(orgId, seriesId);
    const ids = Array.isArray(eventIds)
      ? [...new Set(eventIds.filter((id): id is string => typeof id === 'string' && !!id))]
      : [];
    if (!ids.length) throw new BadRequestException('Elige al menos un evento.');
    const select = { id: true, title: true, seriesId: true, artists: castSelect } as const;
    const [rows, own] = await Promise.all([
      this.prisma.event.findMany({ where: { id: { in: ids }, organizationId: orgId }, select }),
      this.prisma.event.findMany({ where: { seriesId, organizationId: orgId }, select }),
    ]);
    if (rows.length !== ids.length) throw new NotFoundException('Uno de los eventos no existe.');
    const taken = rows.find((e) => e.seriesId && e.seriesId !== seriesId);
    if (taken) throw new ConflictException(`«${taken.title}» ya es fecha de otro evento.`);
    if (!FREE_CAST_KINDS.has(series.kind)) {
      const all = [...own, ...rows].filter((e) => castKey(e.artists));
      const other = all.find((e) => castKey(e.artists) !== castKey(all[0].artists));
      if (other) {
        throw new ConflictException(
          `«${other.title}» es de ${castNames(other.artists)}: cuenta como otro evento, con sus propias fechas.`
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const linked = await tx.event.updateMany({
        where: { id: { in: ids }, organizationId: orgId, OR: [{ seriesId: null }, { seriesId }] },
        data: { seriesId },
      });
      if (linked.count !== ids.length)
        throw new ConflictException('Uno de los eventos acaba de cambiar.');
      await this.renumber(tx, seriesId);
    });
    await this.log(
      'series.dates_attached',
      orgId,
      actorId,
      { type: 'EventSeries', id: seriesId },
      { eventIds: ids }
    );
    return this.series.getSeries(orgId, seriesId);
  }

  /** La fecha sigue viva, con sus ventas, pero como evento aparte. */
  async detach(orgId: string, seriesId: string, eventId: string, actorId?: string) {
    const event = await this.ownedDate(orgId, seriesId, eventId);
    await this.prisma.$transaction(async (tx) => {
      await tx.event.update({
        where: { id: event.id },
        data: { seriesId: null, seriesOrder: null },
      });
      await this.renumber(tx, seriesId);
    });
    await this.log(
      'series.date_detached',
      orgId,
      actorId,
      { type: 'Event', id: event.id },
      { seriesId }
    );
    return this.series.getSeries(orgId, seriesId);
  }

  /** Borra solo un borrador que nunca tuvo compras; lo demás se cancela. */
  async removeDraft(orgId: string, seriesId: string, eventId: string, actorId?: string) {
    const event = await this.ownedDate(orgId, seriesId, eventId);
    const neverSold = event._count.orders === 0 && (await this.takenTickets(event.id)) === 0;
    if (event.status !== EventStatus.DRAFT || !neverSold) {
      throw new ConflictException('Solo se quita un borrador sin compras. Esta fecha se cancela.');
    }
    await this.prisma.$transaction(async (tx) => {
      const gone = await tx.event.deleteMany({
        where: { id: event.id, status: EventStatus.DRAFT, orders: { none: {} } },
      });
      if (gone.count === 0) throw new ConflictException('Esta fecha acaba de cambiar.');
      await this.renumber(tx, seriesId);
    });
    await this.log(
      'series.draft_date_removed',
      orgId,
      actorId,
      { type: 'Event', id: event.id },
      {
        seriesId,
        title: event.title,
        startsAt: event.startsAt.toISOString(),
      }
    );
    return this.series.getSeries(orgId, seriesId);
  }
}
