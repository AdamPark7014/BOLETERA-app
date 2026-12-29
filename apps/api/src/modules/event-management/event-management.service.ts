import {
  Injectable,
  Optional,
  Logger,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { SOLD_ORDERS } from '../../common/sales';
import { TOPE_APARTADO_MS } from '../../common/hold-payment-window';
import { PrismaService } from '../prisma/prisma.service';
import {
  EventSeriesKind,
  EventCategory,
  EventSeriesStatus,
  EventStatus,
  Prisma,
  SalePhaseKind,
  SalePhaseStatus,
  SalesChannel,
  TicketStatus,
} from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { SaleWindowService } from './sale-window.service';
import { EventArtService } from '../event-art/event-art.service';
import { SalePhaseQuotaService, type PhaseQuotaUsage } from './sale-phase-quota.service';
import { resolvePhaseStatus, withResolvedStatus } from './sale-phase-status';
import { storedRule, storedTemplate } from './event-series.service';
import { readAgeInput } from '../discovery/public-event';
import { eventTimeZone, isValidTimezone, resolveVenueZone } from '@boletera/shared';
import { residencyStarts } from './residency-dates';
import { REAL_EVENT } from '../../common/sample-event';
import { syncEventPriceRange } from '../../common/event-price-range';
import { SOBRA_POR_CUPO } from '../venue-layout/lugares-en-uso';

type EventMetadata = Record<string, unknown>;

/** Alta/edición de una fase de venta. En edición todo es opcional. */
export type SalePhaseInput = {
  name: string;
  kind?: SalePhaseKind;
  code?: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
  status?: SalePhaseStatus;
  channels?: SalesChannel[];
  allocationPercent?: number | null;
  maxPerOrder?: number | null;
  discountPercent?: number | null;
  priority?: number;
  notes?: string | null;
};

export type SalePhasePatch = Partial<SalePhaseInput>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** AAAA-MM-DD del instante en la zona dada. */
export function localDateKey(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Lo que el comprador lee sobre reembolsos: es lo que se compara para la bitácora. */
function condicionesDeReembolso(e: { refundable: boolean; metadata: unknown }) {
  const meta = (e.metadata ?? {}) as EventMetadata;
  const politicas = (meta.eventPolicies ?? {}) as Record<string, unknown>;
  return {
    refundable: e.refundable,
    refundDeadline: politicas.refundDeadline || null,
    refundTerms: meta.cancellationPolicy || null,
  };
}

@Injectable()
export class EventManagementService {
  private logger = new Logger(EventManagementService.name);

  constructor(
    private prisma: PrismaService,
    private saleWindow: SaleWindowService,
    private phaseQuota: SalePhaseQuotaService,
    // Arte automático en segundo plano; opcional para no tocar las pruebas que arman el servicio a mano.
    @Optional() private art?: EventArtService
  ) {}

  private slugify(text: string) {
    // Sin quitar acentos, "Límite" daba "l-mite" y "Año" daba "a-o" en la URL.
    return `${text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')}-${Date.now().toString(36)}`;
  }

  /** Zona horaria del recinto (la plataforma si no se encuentra): ahí se leen y se muestran las fechas. */
  private async venueZone(venueId: string): Promise<string> {
    const venue = await this.prisma.venue.findUnique({
      where: { id: venueId },
      select: { timezone: true },
    });
    return resolveVenueZone(venue?.timezone);
  }

  private async mergeMetadata(eventId: string, patch: EventMetadata) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new BadRequestException('Event not found');
    const current = (event.metadata as EventMetadata) ?? {};
    return this.prisma.event.update({
      where: { id: eventId },
      data: { metadata: { ...current, ...patch } as Prisma.InputJsonValue },
      include: { venue: true, organization: true },
    });
  }

  async createEvent(
    orgId: string,
    data: {
      title: string;
      description: string;
      type: 'single' | 'series' | 'residency';
      startDate: Date;
      endDate?: Date;
      venueId: string;
      capacity: number;
      basePrice: number;
      /** Zona de precio. El alta ya la pide; sin ella no hay Offer. */
      zoneName?: string;
      /** Un precio por sección del plano (`zone` = su slug). Con esto, `zoneName`, `basePrice` y `capacity` salen del plano. */
      zones?: Array<{ zone: string; basePrice: number }>;
      imageUrl?: string;
      timezone?: string;
      /**
       * Ventana de venta. El asistente de alta ya la pedía y la validaba, pero
       * no llegaba hasta aquí: el operador configuraba un horario que se
       * descartaba en silencio. `SaleWindowService` lee estos dos campos.
       */
      salesStartAt?: Date | string;
      salesEndAt?: Date | string;
    }
  ) {
    const salesStartAt = data.salesStartAt ? new Date(data.salesStartAt) : null;
    const salesEndAt = data.salesEndAt ? new Date(data.salesEndAt) : null;
    const startsAt = new Date(data.startDate);

    if (salesStartAt && Number.isNaN(salesStartAt.getTime())) {
      throw new BadRequestException('salesStartAt inválido');
    }
    if (salesEndAt && Number.isNaN(salesEndAt.getTime())) {
      throw new BadRequestException('salesEndAt inválido');
    }
    if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
      throw new BadRequestException('La venta no puede cerrar antes de abrir');
    }
    // Vender después de que el evento empezó no tiene sentido salvo en puerta,
    // que se modela con una fase DOOR, no con la ventana suelta del evento.
    if (salesEndAt && salesEndAt > startsAt) {
      throw new BadRequestException(
        'La venta no puede cerrar después de que empiece el evento; usa una fase de venta en puerta'
      );
    }

    const zonas = data.zones ? await this.zonasDelPlano(orgId, data.venueId, data.zones) : null;
    const zone = !zonas && typeof data.zoneName === 'string' ? data.zoneName.trim() : '';
    const endsAt = data.endDate ? new Date(data.endDate) : null;
    if (endsAt && Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('endDate inválido');
    }
    if (zone) {
      if (!Number.isFinite(data.basePrice) || data.basePrice <= 0) {
        throw new BadRequestException('El precio tiene que ser mayor que $0.00.');
      }
      if (!Number.isInteger(data.capacity) || data.capacity <= 0) {
        throw new BadRequestException('El cupo tiene que ser mayor que cero.');
      }
    }

    const precios = zonas?.map((z) => z.basePrice) ?? [data.basePrice];
    const price = new Decimal(Math.min(...precios));
    // La zona del evento es la del recinto (las fechas se leen y se muestran en ella); si el panel manda una
    // `timezone` explícita, esa manda.
    const timezone = data.timezone
      ? resolveVenueZone(data.timezone)
      : await this.venueZone(data.venueId);
    const event = await this.prisma.$transaction(async (tx) => {
      const created = await tx.event.create({
        data: {
          title: data.title,
          description: data.description,
          slug: this.slugify(data.title),
          organizationId: orgId,
          venueId: data.venueId,
          startsAt,
          endsAt: endsAt ?? undefined,
          salesStartAt,
          salesEndAt,
          timezone,
          status: EventStatus.DRAFT,
          image: data.imageUrl,
          totalCapacity: zonas?.reduce((n, z) => n + z.butacas, 0) ?? data.capacity,
          currency: 'MXN',
          minPrice: price,
          maxPrice: new Decimal(Math.max(...precios)),
          metadata: {
            eventKind: data.type,
            basePrice: price.toNumber(),
            createdFrom: 'admin_panel',
          },
        },
        include: { venue: true, organization: true },
      });

      if (zonas) {
        await tx.offer.createMany({
          data: zonas.map((z) => ({
            eventId: created.id,
            name: z.name,
            zone: z.zone,
            basePrice: new Decimal(z.basePrice),
            currency: 'MXN',
            totalQuantity: z.butacas,
            remainingQuantity: z.butacas,
            startDate: startsAt,
            endDate: endsAt ?? startsAt,
          })),
        });
        return created;
      }
      if (!zone) return created;

      const offer = await tx.offer.create({
        data: {
          eventId: created.id,
          name: zone,
          zone,
          basePrice: price,
          currency: 'MXN',
          totalQuantity: data.capacity,
          remainingQuantity: data.capacity,
          startDate: startsAt,
          endDate: endsAt ?? startsAt,
        },
      });

      return { ...created, offers: [offer] };
    });

    this.logger.log(`Event created: ${event.id} (${event.title})`);
    this.art?.queueEvent(orgId, event.id);
    if (data.imageUrl) this.art?.queueExternalImages(orgId, event.id);
    return event;
  }

  /** Las secciones del plano vigente con el precio que se les puso. Todas llevan precio: ninguna se queda sin decir. */
  private async zonasDelPlano(
    orgId: string,
    venueId: string,
    precios: Array<{ zone: string; basePrice: number }>
  ) {
    const plano = await this.prisma.venueLayout.findFirst({
      where: { venueId, isActive: true, venue: { organizationId: orgId } },
      orderBy: { updatedAt: 'desc' },
      select: {
        sections: {
          orderBy: { sortOrder: 'asc' },
          select: { slug: true, name: true, _count: { select: { seats: true } } },
        },
      },
    });
    if (!plano?.sections.length) throw new BadRequestException('El recinto no tiene plano.');
    if (!Array.isArray(precios)) throw new BadRequestException('Escribe el precio de cada zona.');
    const escrito = new Map(precios.map((p) => [p?.zone, Number(p?.basePrice)]));
    const sobra = [...escrito.keys()].find((z) => !plano.sections.some((s) => s.slug === z));
    if (sobra !== undefined) {
      throw new BadRequestException(
        'El plano del recinto cambió. Vuelve a elegir el recinto y revisa los precios.'
      );
    }
    return plano.sections.map((s) => {
      const basePrice = escrito.get(s.slug) ?? 0;
      if (!Number.isFinite(basePrice) || basePrice <= 0) {
        throw new BadRequestException(`Falta el precio de «${s.name}».`);
      }
      return { zone: s.slug, name: s.name, basePrice, butacas: s._count.seats };
    });
  }

  /**
   * Minutos del apartado (`holdExpiration`, en segundos).
   * El próximo `SeatHold.expiresAt` usa este número. Queda en la bitácora con el antes, el después y quién.
   */
  async updateAnnouncedHold(orgId: string, eventId: string, minutes: number, userId?: string) {
    if (!orgId) throw new BadRequestException('organizationId requerido');
    const topeMin = TOPE_APARTADO_MS / 60_000;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > topeMin) {
      throw new BadRequestException(`La duración del apartado va de 1 a ${topeMin} min.`);
    }
    return this.prisma.$transaction(async (tx) => {
      // La fila bloqueada: dos cambios a la vez dejan cada uno su «antes» verdadero.
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const event = await tx.event.findFirst({
        where: { id: eventId, organizationId: orgId },
        select: { id: true, holdExpiration: true },
      });
      if (!event) throw new NotFoundException('Evento no encontrado');
      const updated = await tx.event.update({
        where: { id: eventId },
        data: { holdExpiration: minutes * 60 },
        select: { id: true, holdExpiration: true },
      });
      if (event.holdExpiration !== updated.holdExpiration) {
        await tx.auditEvent.create({
          data: {
            organizationId: orgId,
            userId,
            action: 'EVENT_HOLD_DURATION_CHANGE',
            entityType: 'Event',
            entityId: eventId,
            metadata: { beforeSeconds: event.holdExpiration, afterSeconds: minutes * 60 },
          },
        });
      }
      return updated;
    });
  }

  async updateEventMedia(
    orgId: string,
    eventId: string,
    data: { imageUrl?: string; bannerImageUrl?: string }
  ) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');

    const patch: { image?: string; bannerImage?: string } = {};
    if (data.imageUrl !== undefined) patch.image = data.imageUrl.trim() || null;
    if (data.bannerImageUrl !== undefined) patch.bannerImage = data.bannerImageUrl.trim() || null;
    if (!Object.keys(patch).length) {
      throw new BadRequestException('Indica imageUrl y/o bannerImageUrl');
    }

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: patch,
      include: { venue: true },
    });
    this.art?.queueExternalImages(orgId, eventId);
    return updated;
  }

  async createEventSeries(
    orgId: string,
    data: {
      seriesName: string;
      description: string;
      venueId: string;
      occurrences: Array<{
        date: Date | string;
        title?: string;
        capacity?: number;
        basePrice?: number;
      }>;
      /** Regla que generó las fechas (ScheduleBuilder). Se guarda para mostrarla y extender. */
      recurrence?: unknown;
      /** Plantilla de cada fecha (aforo, precio…). Se guarda para extender. */
      template?: unknown;
    }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    if (!data.seriesName?.trim()) throw new BadRequestException('Falta el nombre de la serie');
    if (!Array.isArray(data.occurrences) || !data.occurrences.length) {
      throw new BadRequestException('La serie necesita al menos una fecha');
    }
    // Del JSON llega texto, no Date: antes `occ.date.toISOString()` reventaba.
    const dates = data.occurrences.map((occ) => new Date(occ.date));
    if (dates.some((d) => Number.isNaN(d.getTime()))) {
      throw new BadRequestException('Hay una fecha inválida en la serie');
    }
    const rule = storedRule(data.recurrence as Prisma.JsonValue);
    const template = storedTemplate(data.template as Prisma.JsonValue);
    const first = data.occurrences[0];
    const savedTemplate = template ?? {
      capacity: first.capacity ?? 5000,
      basePrice: first.basePrice ?? 100,
    };
    const zone = template?.zoneName?.trim();
    const timezone = rule?.timezone ?? (await this.venueZone(data.venueId));

    const { series, occurrences } = await this.prisma.$transaction(
      async (tx) => {
        // La fila EventSeries es lo que lee el catálogo (events/schedule/series).
        const series = await tx.eventSeries.create({
          data: {
            organizationId: orgId,
            venueId: data.venueId,
            name: data.seriesName.trim(),
            slug: this.slugify(data.seriesName),
            description: data.description?.trim() || null,
            kind: EventSeriesKind.SERIES,
            // Activa = visible en el panel. Las fechas nacen en borrador y se publican una por una.
            status: EventSeriesStatus.ACTIVE,
            timezone,
            recurrence: rule
              ? (JSON.parse(JSON.stringify(rule)) as Prisma.InputJsonValue)
              : Prisma.DbNull,
            template: JSON.parse(JSON.stringify(savedTemplate)) as Prisma.InputJsonValue,
          },
        });

        const occurrences = [];
        for (let i = 0; i < data.occurrences.length; i++) {
          const occ = data.occurrences[i];
          const basePrice = occ.basePrice ?? savedTemplate.basePrice;
          const capacity = occ.capacity ?? savedTemplate.capacity;
          const event = await tx.event.create({
            data: {
              title: occ.title || data.seriesName,
              description: data.description,
              slug: this.slugify(`${data.seriesName}-${dates[i].toISOString()}`),
              organizationId: orgId,
              venueId: data.venueId,
              startsAt: dates[i],
              timezone,
              // Borrador, como `createEvent`: antes salían a la venta en la tienda sin zonas ni revisión.
              status: EventStatus.DRAFT,
              totalCapacity: capacity,
              currency: 'MXN',
              minPrice: new Decimal(basePrice),
              maxPrice: new Decimal(basePrice),
              seriesId: series.id,
              seriesOrder: i + 1,
              metadata: {
                eventKind: 'series',
                seriesName: data.seriesName,
                seriesOrder: i + 1,
                basePrice,
              },
            },
          });
          if (zone) {
            await tx.offer.create({
              data: {
                eventId: event.id,
                name: zone,
                zone,
                basePrice: new Decimal(basePrice),
                currency: 'MXN',
                totalQuantity: capacity,
                remainingQuantity: capacity,
                startDate: dates[i],
                endDate: dates[i],
              },
            });
          }
          occurrences.push(event);
        }
        return { series, occurrences };
      },
      { timeout: 60_000 }
    );

    this.logger.log(`Event series created: ${data.seriesName} (${occurrences.length})`);
    return {
      seriesId: series.id,
      seriesName: data.seriesName,
      occurrences,
      totalEvents: occurrences.length,
    };
  }

  async createResidency(
    orgId: string,
    data: {
      name: string;
      venueId: string;
      startDate: Date;
      frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly';
      occurrenceCount: number;
      capacity: number;
      basePrice: number;
      exceptions?: Date[];
    }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const events = [];
    // Las funciones se calculan en la hora del recinto: el mismo reloj en cada fecha, con o sin cambio de horario.
    const timezone = await this.venueZone(data.venueId);
    const starts = residencyStarts({
      start: new Date(data.startDate),
      frequency: data.frequency,
      count: data.occurrenceCount,
      zone: timezone,
      exceptions: data.exceptions,
    });
    if (starts.length === 0) {
      throw new BadRequestException(
        'La residencia necesita una fecha de inicio válida y al menos una función'
      );
    }
    const dayFormat = new Intl.DateTimeFormat('es-MX', { timeZone: timezone });

    // Fila EventSeries para que la residencia aparezca en el catálogo de series.
    const series = await this.prisma.eventSeries.create({
      data: {
        organizationId: orgId,
        venueId: data.venueId,
        name: data.name,
        slug: this.slugify(data.name),
        description: `Residencia: ${data.name}`,
        kind: EventSeriesKind.RESIDENCY,
        status: EventSeriesStatus.ACTIVE,
        timezone,
        template: { capacity: data.capacity, basePrice: data.basePrice },
      },
    });

    let created = 0;
    for (const startsAt of starts) {
      const event = await this.prisma.event.create({
        data: {
          title: `${data.name} — ${dayFormat.format(startsAt)}`,
          description: `Residencia: ${data.name}`,
          slug: this.slugify(`${data.name}-${startsAt.toISOString()}`),
          organizationId: orgId,
          venueId: data.venueId,
          startsAt,
          timezone,
          status: EventStatus.DRAFT,
          totalCapacity: data.capacity,
          minPrice: new Decimal(data.basePrice),
          maxPrice: new Decimal(data.basePrice),
          seriesId: series.id,
          seriesOrder: created + 1,
          metadata: {
            eventKind: 'residency',
            residencyName: data.name,
            frequency: data.frequency,
            occurrenceNumber: created + 1,
          },
        },
      });
      events.push(event);
      created++;
    }

    return {
      seriesId: series.id,
      name: data.name,
      frequency: data.frequency,
      events,
      totalEvents: events.length,
    };
  }

  async setPricingRules(
    eventId: string,
    data: {
      basePrice: number;
      dynamicPricingEnabled: boolean;
      surgeTiers?: Array<{ occupancy: number; multiplier: number }>;
      timeBasedRules?: Array<{ daysUntilEvent: number; multiplier: number }>;
      segmentPricing?: Record<string, number>;
      customZonePricing?: Record<string, number>;
    }
  ) {
    const event = await this.mergeMetadata(eventId, {
      pricingRules: data,
      basePrice: data.basePrice,
    });

    if (data.dynamicPricingEnabled) {
      await this.prisma.event.update({
        where: { id: eventId },
        data: { enableDynamic: true },
      });
    }

    await this.prisma.event.update({
      where: { id: eventId },
      data: {
        minPrice: new Decimal(data.basePrice),
        maxPrice: new Decimal(data.basePrice * 3),
      },
    });

    return event;
  }

  async updateOffer(
    eventId: string,
    offerId: string,
    data: { basePrice?: number; name?: string; isAvailable?: boolean }
  ) {
    const offer = await this.prisma.offer.findFirst({ where: { id: offerId, eventId } });
    if (!offer) throw new BadRequestException('Offer not found');
    if (data.basePrice !== undefined) {
      // 0 es válido (zona gratis). Un negativo o un texto se guardaba tal cual y se cobraba.
      const price = data.basePrice === null ? Number.NaN : Number(data.basePrice);
      if (!Number.isFinite(price) || price < 0) {
        throw new BadRequestException(
          'El precio de la zona tiene que ser un número de 0 en adelante'
        );
      }
    }

    const updated = await this.prisma.offer.update({
      where: { id: offerId },
      data: {
        ...(data.name != null ? { name: data.name } : {}),
        ...(data.basePrice != null ? { basePrice: new Decimal(data.basePrice) } : {}),
        ...(data.isAvailable != null ? { isAvailable: data.isAvailable } : {}),
      },
    });

    if (data.basePrice != null || data.isAvailable != null) {
      await syncEventPriceRange(this.prisma, eventId);
    }

    return updated;
  }

  async allocateChannels(
    eventId: string,
    data: {
      web: { enabled: boolean; allocation: number; discount?: number };
      taquilla: { enabled: boolean; allocation: number; locations?: string[] };
      api: { enabled: boolean; allocation: number; partners?: string[] };
      phone?: { enabled: boolean; allocation: number };
    }
  ) {
    const total =
      (data.web?.allocation || 0) +
      (data.taquilla?.allocation || 0) +
      (data.api?.allocation || 0) +
      (data.phone?.allocation || 0);

    if (total !== 100) {
      throw new BadRequestException(`Channel allocation must equal 100%, got ${total}%`);
    }

    return this.mergeMetadata(eventId, {
      channelAllocation: { ...data, strategy: 'fixed', lastUpdated: new Date().toISOString() },
    });
  }

  async createCampaign(
    eventId: string,
    data: {
      name: string;
      type: 'presale' | 'early_bird' | 'vip' | 'group' | 'loyalty';
      startDate: Date;
      endDate: Date;
      code?: string;
      allocation: number;
      discountType: 'percentage' | 'fixed';
      discountValue: number;
      quantityPerUser?: number;
      requiresApproval?: boolean;
    }
  ) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new BadRequestException('Event not found');

    const presaleCode =
      data.type === 'presale'
        ? data.code || `PRESALE${Math.random().toString(36).substring(2, 8).toUpperCase()}`
        : data.code;

    const campaigns = ((event.metadata as EventMetadata)?.campaigns as unknown[]) ?? [];
    const campaign = {
      id: `camp_${Date.now()}`,
      eventId,
      name: data.name,
      type: data.type,
      startsAt: data.startDate,
      endsAt: data.endDate,
      code: presaleCode,
      allocation: data.allocation,
      discountType: data.discountType,
      discountValue: data.discountValue,
      quantityPerUser: data.quantityPerUser ?? 4,
      status: 'DRAFT',
      requiresApproval: data.requiresApproval ?? false,
      redemptions: 0,
    };

    campaigns.push(campaign);

    await this.mergeMetadata(eventId, { campaigns });
    this.logger.log(`Campaign created for event ${eventId}: ${data.type}`);
    return campaign;
  }

  /**
   * Calendario mensual en la zona de cada evento. Antes las horas y el día se
   * calculaban en la zona del servidor (UTC): una función de las 14:00 en
   * México salía a las 20:00 y las posteriores a las 18:00 caían al día
   * siguiente.
   */
  async getEventCalendar(orgId: string, month: number, year: number) {
    // Margen de un día a cada lado: el filtro fino es por la fecha local.
    const startDate = new Date(Date.UTC(year, month - 1, 1) - DAY_MS);
    const endDate = new Date(Date.UTC(year, month, 1) + DAY_MS);
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;

    const events = await this.prisma.event.findMany({
      where: {
        organizationId: orgId,
        startsAt: { gte: startDate, lt: endDate },
      },
      orderBy: { startsAt: 'asc' },
      include: { venue: true },
    });

    const calendar: Record<string, unknown[]> = {};
    let total = 0;
    events.forEach((event) => {
      // Una sola regla para la zona del evento: la guardada en él (la misma que imprimen correo, PDF y puerta).
      const timeZone = eventTimeZone(event);
      const dateKey = localDateKey(event.startsAt, timeZone);
      if (!dateKey.startsWith(monthPrefix)) return;
      total += 1;
      if (!calendar[dateKey]) calendar[dateKey] = [];
      calendar[dateKey].push({
        id: event.id,
        title: event.title,
        startsAt: event.startsAt.toISOString(),
        timezone: timeZone,
        startTime: event.startsAt.toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
          timeZone,
        }),
        venue: event.venue.name,
        capacity: event.totalCapacity,
        status: event.status,
        kind: (event.metadata as EventMetadata)?.eventKind ?? 'single',
      });
    });

    return { month, year, calendar, totalEvents: total };
  }

  async bulkUpdatePricing(eventIds: string[], priceMultiplier: number, orgId?: string) {
    // Auditoría 19-12-2026: sin organización, un ADMIN repreciaba eventos de otros.
    if (!orgId) throw new BadRequestException('Falta la organización');
    if (!Array.isArray(eventIds) || eventIds.length > 200) {
      throw new BadRequestException('Manda de 1 a 200 eventos');
    }
    if (!Number.isFinite(priceMultiplier) || priceMultiplier <= 0 || priceMultiplier > 10) {
      throw new BadRequestException('El multiplicador va de 0 a 10');
    }
    let updated = 0;
    for (const id of eventIds) {
      if (typeof id !== 'string') continue;
      const event = await this.prisma.event.findFirst({ where: { id, organizationId: orgId } });
      if (!event) continue;
      updated += 1;
      const base = Number(event.minPrice) * priceMultiplier;
      await this.prisma.event.update({
        where: { id },
        data: {
          minPrice: new Decimal(base),
          maxPrice: new Decimal(base * 2.5),
          metadata: {
            ...((event.metadata as EventMetadata) ?? {}),
            priceMultiplier,
          },
        },
      });
    }
    return { updated };
  }

  async searchEvents(
    orgId: string,
    filters: {
      dateRange?: { start: Date; end: Date };
      venueId?: string;
      type?: string;
      status?: string;
      minCapacity?: number;
      maxCapacity?: number;
    }
  ) {
    const whereClause: Prisma.EventWhereInput = {
      organizationId: orgId,
      ...(filters.dateRange && {
        startsAt: { gte: filters.dateRange.start, lte: filters.dateRange.end },
      }),
      ...(filters.venueId && { venueId: filters.venueId }),
      ...(filters.status && { status: filters.status as EventStatus }),
      ...(filters.minCapacity && { totalCapacity: { gte: filters.minCapacity } }),
      ...(filters.maxCapacity && { totalCapacity: { lte: filters.maxCapacity } }),
    };

    const events = await this.prisma.event.findMany({
      where: whereClause,
      include: {
        venue: true,
        _count: { select: { tickets: true, orders: true } },
      },
      orderBy: { startsAt: 'desc' },
    });

    if (filters.type) {
      return events.filter((e) => (e.metadata as EventMetadata)?.eventKind === filters.type);
    }
    return events;
  }

  // ==================== VENTANA DE VENTA (SalePhase) ====================

  /** El evento debe existir y ser del tenant que pide. */
  private async assertEventInOrg(eventId: string, orgId: string) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: {
        id: true,
        title: true,
        startsAt: true,
        // Denominador del cupo por fase: `allocationPercent` es un % del aforo.
        totalCapacity: true,
        organizationId: true,
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  /**
   * Reglas de negocio de una fase de venta.
   *
   * La importante es la que el asistente de alta ya validaba en pantalla: la
   * venta no puede cerrar después de que empiece el evento. La excepción es la
   * venta en puerta (DOOR), que por definición ocurre con el evento en marcha.
   */
  private normalizeSalePhase(
    input: SalePhasePatch,
    context: {
      eventStartsAt: Date;
      current?: { startsAt: Date; endsAt: Date; kind: SalePhaseKind };
    }
  ) {
    const startsAt = input.startsAt ? new Date(input.startsAt) : context.current?.startsAt;
    const endsAt = input.endsAt ? new Date(input.endsAt) : context.current?.endsAt;
    const kind = input.kind ?? context.current?.kind ?? SalePhaseKind.PUBLIC;

    if (!startsAt || Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('startsAt inválido');
    }
    if (!endsAt || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('endsAt inválido');
    }
    if (endsAt <= startsAt) {
      throw new BadRequestException('La fase debe cerrar después de abrir.');
    }
    if (kind !== SalePhaseKind.DOOR && endsAt > context.eventStartsAt) {
      throw new BadRequestException(
        'La venta no puede cerrar después de que empiece el evento (solo la fase DOOR puede).'
      );
    }
    if (
      input.allocationPercent != null &&
      (input.allocationPercent < 1 || input.allocationPercent > 100)
    ) {
      throw new BadRequestException('allocationPercent debe estar entre 1 y 100');
    }
    if (
      input.discountPercent != null &&
      (input.discountPercent < 0 || input.discountPercent > 100)
    ) {
      throw new BadRequestException('discountPercent debe estar entre 0 y 100');
    }
    if (input.maxPerOrder != null && input.maxPerOrder < 1) {
      throw new BadRequestException('maxPerOrder debe ser al menos 1');
    }

    // El código viaja normalizado para que la comprobación en la venta no dependa
    // de cómo lo escribió el comprador.
    const code = input.code === undefined ? undefined : input.code?.trim().toUpperCase() || null;

    return { startsAt, endsAt, kind, code };
  }

  /**
   * La suma de cupos reservados no puede pasar del 100% del aforo: dos fases
   * pidiendo el 70% cada una es una promesa que el inventario no puede cumplir.
   */
  private async assertAllocationFits(
    eventId: string,
    allocationPercent: number | null | undefined,
    excludePhaseId?: string
  ) {
    if (allocationPercent == null) return;
    const others = await this.prisma.salePhase.aggregate({
      where: {
        eventId,
        status: { not: SalePhaseStatus.CANCELLED },
        ...(excludePhaseId ? { id: { not: excludePhaseId } } : {}),
      },
      _sum: { allocationPercent: true },
    });
    const total = (others._sum.allocationPercent ?? 0) + allocationPercent;
    if (total > 100) {
      throw new BadRequestException(
        `La suma de cupos por fase no puede pasar de 100% (quedaría en ${total}%).`
      );
    }
  }

  async listSalePhases(eventId: string, orgId: string) {
    const event = await this.assertEventInOrg(eventId, orgId);
    const at = new Date();
    const rows = await this.prisma.salePhase.findMany({
      where: { eventId },
      orderBy: [{ startsAt: 'asc' }, { priority: 'asc' }],
    });

    // Se persiste aquí de forma síncrona —es una pantalla de backoffice, no el
    // camino caliente— pero lo que se devuelve se deriva igualmente del reloj:
    // si la escritura fallara, el operador seguiría viendo el estado correcto.
    await this.saleWindow.syncPhaseStatuses(eventId, rows, at).catch((error: Error) => {
      this.logger.warn(
        `No se pudo persistir el estado de las fases de ${eventId}: ${error.message}`
      );
    });

    const phases = await Promise.all(
      rows.map(async (phase) => ({
        ...withResolvedStatus(phase, at),
        // Cuánto lleva consumido el cupo: sin esto `allocationPercent` es una
        // promesa que el operador no puede vigilar hasta que ya se agotó.
        quota: await this.phaseQuotaUsage(eventId, phase, event.totalCapacity),
      }))
    );

    // La decisión vigente viaja con la lista: es lo que el panel necesita para
    // pintar "vendiendo ahora" sin recalcular la regla por su cuenta.
    const window = await this.saleWindow.checkSaleWindow(eventId);
    return { eventId, phases, window };
  }

  private async phaseQuotaUsage(
    eventId: string,
    phase: {
      id: string;
      name: string;
      startsAt: Date;
      endsAt: Date;
      allocationPercent: number | null;
    },
    capacity: number
  ): Promise<PhaseQuotaUsage | null> {
    if (phase.allocationPercent == null) return null;
    return this.phaseQuota.getUsage(
      {
        id: phase.id,
        eventId,
        name: phase.name,
        startsAt: phase.startsAt,
        endsAt: phase.endsAt,
        allocationPercent: phase.allocationPercent,
      },
      capacity
    );
  }

  async createSalePhase(eventId: string, orgId: string, input: SalePhaseInput) {
    const event = await this.assertEventInOrg(eventId, orgId);
    if (!input.name?.trim()) throw new BadRequestException('name es obligatorio');

    const { startsAt, endsAt, kind, code } = this.normalizeSalePhase(input, {
      eventStartsAt: event.startsAt,
    });
    await this.assertAllocationFits(eventId, input.allocationPercent);

    try {
      const phase = await this.prisma.salePhase.create({
        data: {
          eventId,
          name: input.name.trim(),
          kind,
          code: code ?? null,
          startsAt,
          endsAt,
          // Una fase creada con sus fechas ya en curso nace ACTIVE, no
          // SCHEDULED: nacer mintiendo es el mismo defecto que no avanzar.
          status:
            input.status ??
            resolvePhaseStatus({ status: SalePhaseStatus.SCHEDULED, startsAt, endsAt }),
          channels: input.channels ?? [],
          allocationPercent: input.allocationPercent ?? null,
          maxPerOrder: input.maxPerOrder ?? null,
          discountPercent: input.discountPercent ?? null,
          priority: input.priority ?? 100,
          notes: input.notes ?? null,
        },
      });
      this.logger.log(`Sale phase creada en ${eventId}: ${phase.name} (${phase.kind})`);
      return phase;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Ya existe una fase con ese nombre en el evento.');
      }
      throw error;
    }
  }

  async updateSalePhase(eventId: string, phaseId: string, orgId: string, patch: SalePhasePatch) {
    const event = await this.assertEventInOrg(eventId, orgId);
    const current = await this.prisma.salePhase.findFirst({ where: { id: phaseId, eventId } });
    if (!current) throw new NotFoundException('Sale phase not found');

    const { startsAt, endsAt, kind, code } = this.normalizeSalePhase(patch, {
      eventStartsAt: event.startsAt,
      current,
    });
    if (patch.allocationPercent !== undefined) {
      await this.assertAllocationFits(eventId, patch.allocationPercent, phaseId);
    }

    // Mover las fechas de una fase ya terminada tiene que revivirla. `ENDED` es
    // pegajoso (cerrar antes de hora es una decisión del promotor) y además
    // `checkSaleWindow` excluye esas fases por ESTADO, no por reloj: sin este
    // recálculo, alargar una fase la dejaría cerrada para siempre.
    const datesMoved =
      startsAt.getTime() !== current.startsAt.getTime() ||
      endsAt.getTime() !== current.endsAt.getTime();
    const rebornStatus =
      patch.status == null && datesMoved && current.status !== SalePhaseStatus.CANCELLED
        ? resolvePhaseStatus({ status: SalePhaseStatus.SCHEDULED, startsAt, endsAt })
        : null;

    return this.prisma.salePhase.update({
      where: { id: phaseId },
      data: {
        ...(patch.name != null ? { name: patch.name.trim() } : {}),
        kind,
        startsAt,
        endsAt,
        ...(code !== undefined ? { code } : {}),
        ...(patch.status != null ? { status: patch.status } : {}),
        ...(rebornStatus ? { status: rebornStatus } : {}),
        ...(patch.channels != null ? { channels: patch.channels } : {}),
        ...(patch.allocationPercent !== undefined
          ? { allocationPercent: patch.allocationPercent }
          : {}),
        ...(patch.maxPerOrder !== undefined ? { maxPerOrder: patch.maxPerOrder } : {}),
        ...(patch.discountPercent !== undefined ? { discountPercent: patch.discountPercent } : {}),
        ...(patch.priority != null ? { priority: patch.priority } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
    });
  }

  /**
   * Cancelar en vez de borrar cuando la fase ya abrió: hay órdenes que se
   * vendieron bajo sus condiciones y el reporte tiene que poder explicarlas.
   */
  async removeSalePhase(eventId: string, phaseId: string, orgId: string) {
    await this.assertEventInOrg(eventId, orgId);
    const phase = await this.prisma.salePhase.findFirst({ where: { id: phaseId, eventId } });
    if (!phase) throw new NotFoundException('Sale phase not found');

    if (phase.startsAt <= new Date()) {
      const cancelled = await this.prisma.salePhase.update({
        where: { id: phaseId },
        data: { status: SalePhaseStatus.CANCELLED },
      });
      return { deleted: false, cancelled: true, phase: cancelled };
    }

    await this.prisma.salePhase.delete({ where: { id: phaseId } });
    return { deleted: true, cancelled: false, phase };
  }

  async getEventHub(eventId: string, orgId: string) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: {
        // La zona del recinto viaja con la ficha: el panel avisa cuando la hora del evento está en otra.
        venue: { select: { id: true, name: true, slug: true, timezone: true } },
        offers: true,
        // Sin `snapshotData`: es el plano completo (MB) y quien lo pinta lo pide aparte en `/inventory/:id/map`.
        seatMap: { select: { id: true, eventId: true, layoutId: true, publishedAt: true } },
        salePhases: { orderBy: [{ startsAt: 'asc' }, { priority: 'asc' }] },
        _count: { select: { tickets: true, orders: true } },
      },
    });
    if (!event) throw new BadRequestException('Event not found');

    const sold = await this.prisma.ticket.count({
      where: { eventId, status: 'SOLD' },
    });
    const held = await this.prisma.ticket.count({
      where: { eventId, status: 'HELD' },
    });
    const blocked = await this.prisma.ticket.count({
      // Lo que sobra por cupo no está en el aforo de butacas: restarlo aquí dejaría menos disponibles de las que hay.
      where: { eventId, status: 'BLOCKED', NOT: SOBRA_POR_CUPO },
    });

    const channelOrders = await this.prisma.order.groupBy({
      by: ['channel'],
      where: { eventId, status: SOLD_ORDERS, event: REAL_EVENT },
      _sum: { totalAmount: true },
      _count: true,
    });

    // `checkSaleWindow` ya dispara la persistencia del estado; aquí basta con
    // derivarlo para que el hub no pinte una fase «programada» que ya vende.
    const saleWindow = await this.saleWindow.checkSaleWindow(eventId);
    const at = new Date();

    return {
      event: {
        ...event,
        salePhases: event.salePhases.map((phase) => withResolvedStatus(phase, at)),
      },
      inventory: {
        total: event.totalCapacity,
        sold,
        held,
        /** Retirado de la venta por bloqueo operativo (no caduca solo). */
        blocked,
        available: Math.max(0, event.totalCapacity - sold - held - blocked),
        occupancyPercent: event.totalCapacity ? Math.round((sold / event.totalCapacity) * 100) : 0,
      },
      channels: channelOrders,
      /** Ventana de venta vigente resuelta con las fases del evento. */
      saleWindow,
      metadata: event.metadata,
    };
  }
  // ==================== EDIT / DUPLICATE / SYNC CAPACITY (micro A) ====================

  /**
   * Actualiza el evento por sección. Políticas extra (tope %, fechas límite) viven
   * en metadata.eventPolicies hasta que exista la migración dedicada.
   */
  async updateEvent(
    orgId: string,
    eventId: string,
    patch: {
      title?: string;
      description?: string | null;
      imageUrl?: string | null;
      bannerImageUrl?: string | null;
      startDate?: Date | string;
      endDate?: Date | string | null;
      doorsAt?: Date | string | null;
      venueId?: string;
      /** Zona de la hora del evento. Quien edita la cambia a propósito (p. ej. al pasar a la del recinto). */
      timezone?: string;
      category?: string;
      rating?: string | null;
      salesStartAt?: Date | string | null;
      salesEndAt?: Date | string | null;
      totalCapacity?: number;
      allowResale?: boolean;
      transferAllowed?: boolean;
      refundable?: boolean;
      policies?: {
        resaleMaxPercent?: number | null;
        resaleDeadline?: string | null;
        refundDeadline?: string | null;
        transferDeadline?: string | null;
        minAge?: number | string | null;
        ticketFromAge?: number | string | null;
        refundTerms?: string | null;
      };
      capacityExplanation?: string | null;
    },
    userId?: string
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const current = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!current) throw new NotFoundException('Evento no encontrado');

    const startsAt = patch.startDate !== undefined ? new Date(patch.startDate) : current.startsAt;
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('La fecha de inicio no es válida.');
    }

    const endsAt =
      patch.endDate === undefined
        ? current.endsAt
        : patch.endDate === null || patch.endDate === ''
          ? null
          : new Date(patch.endDate);
    if (endsAt && Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('La fecha de fin no es válida.');
    }
    if (endsAt && endsAt <= startsAt) {
      throw new BadRequestException('El fin es anterior o igual al inicio.');
    }

    const doorsAt =
      patch.doorsAt === undefined
        ? current.doorsAt
        : patch.doorsAt === null || patch.doorsAt === ''
          ? null
          : new Date(patch.doorsAt);
    if (doorsAt && Number.isNaN(doorsAt.getTime())) {
      throw new BadRequestException('La hora de puertas no es válida.');
    }

    const salesStartAt =
      patch.salesStartAt === undefined
        ? current.salesStartAt
        : patch.salesStartAt === null || patch.salesStartAt === ''
          ? null
          : new Date(patch.salesStartAt);
    const salesEndAt =
      patch.salesEndAt === undefined
        ? current.salesEndAt
        : patch.salesEndAt === null || patch.salesEndAt === ''
          ? null
          : new Date(patch.salesEndAt);
    if (salesStartAt && Number.isNaN(salesStartAt.getTime())) {
      throw new BadRequestException('La apertura de venta no es válida.');
    }
    if (salesEndAt && Number.isNaN(salesEndAt.getTime())) {
      throw new BadRequestException('El cierre de venta no es válido.');
    }
    if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
      throw new BadRequestException('La venta no puede cerrar antes de abrir');
    }
    if (salesEndAt && salesEndAt > startsAt) {
      throw new BadRequestException(
        'La venta no puede cerrar después de que empiece el evento; usa una fase de venta en puerta'
      );
    }

    if (patch.totalCapacity !== undefined) {
      if (!Number.isInteger(patch.totalCapacity) || patch.totalCapacity <= 0) {
        throw new BadRequestException('El cupo tiene que ser mayor que cero.');
      }
    }

    let newVenueZone: string | null = null;
    if (patch.venueId) {
      const venue = await this.prisma.venue.findFirst({
        where: { id: patch.venueId, organizationId: orgId },
        select: { id: true, timezone: true },
      });
      if (!venue) throw new BadRequestException('El recinto no pertenece a tu organización.');
      newVenueZone = resolveVenueZone(venue.timezone);
    }

    // Con compras no se mueve el día ni el recinto por edición directa: eso es reprogramar y
    // avisa a cada comprador (igual que en la edición de fechas de un evento con varias fechas).
    const moved =
      patch.startDate !== undefined && startsAt.getTime() !== current.startsAt.getTime();
    const changesVenue = !!patch.venueId && patch.venueId !== current.venueId;
    if (patch.timezone !== undefined && !isValidTimezone(String(patch.timezone))) {
      throw new BadRequestException('La zona horaria no es válida.');
    }
    const changesZone = patch.timezone !== undefined && patch.timezone !== current.timezone;
    if (moved || changesVenue || changesZone) {
      const [orders, taken] = await Promise.all([
        this.prisma.order.count({ where: { eventId } }),
        this.prisma.ticket.count({
          where: {
            eventId,
            status: { notIn: [TicketStatus.AVAILABLE, TicketStatus.BLOCKED] },
          },
        }),
      ]);
      if (orders > 0 || taken > 0) {
        throw new ConflictException(
          changesVenue
            ? 'Hay boletos vendidos o apartados: el recinto no cambia. Si solo hay apartados, suéltalos o espera; si hay ventas, cancela y agrega otra en las fechas.'
            : changesZone && !moved
              ? 'Ya hay compras para este evento: no se cambia la zona de su hora, porque ya está impresa en los boletos.'
              : 'Ya hay compras para este evento. Usa «Reprogramar» para moverlo y avisar a los compradores.'
        );
      }
    }

    // El plano y las butacas son del recinto actual y aquí no se rehacen: con ellos, el cambio va por las fechas.
    if (changesVenue) {
      const [planos, apartados] = await Promise.all([
        this.prisma.eventSeatMap.count({ where: { eventId } }),
        this.prisma.ticket.count({ where: { eventId, status: { not: TicketStatus.AVAILABLE } } }),
      ]);
      if (planos > 0 || apartados > 0) {
        throw new ConflictException(
          'Esta fecha ya tiene plano o lugares bloqueados: el recinto no se cambia aquí. ' +
            'Ve a las fechas («Administrar fechas» o «Agregar otra fecha») y pulsa «Editar».'
        );
      }
    }

    const categories = Object.values(EventCategory) as string[];
    if (patch.category !== undefined && !categories.includes(patch.category)) {
      throw new BadRequestException('Categoría no válida.');
    }

    const meta = { ...((current.metadata as EventMetadata) ?? {}) };
    if (patch.policies) {
      const prev =
        meta.eventPolicies && typeof meta.eventPolicies === 'object'
          ? (meta.eventPolicies as Record<string, unknown>)
          : {};
      const { minAge: rawMinAge, ticketFromAge: rawFromAge, refundTerms, ...rest } = patch.policies;
      const next: Record<string, unknown> = { ...prev, ...rest };
      // Las edades se muestran tal cual al comprador: solo enteros de 0 a 99.
      const minAge = readAgeInput(rawMinAge, 'La edad mínima');
      const ticketFromAge = readAgeInput(rawFromAge, 'La edad desde la que se paga boleto');
      if (minAge !== undefined) next.minAge = minAge;
      if (ticketFromAge !== undefined) next.ticketFromAge = ticketFromAge;
      meta.eventPolicies = next;
      // Se guarda donde ya lo busca el aviso de publicar (`hasDocumentedRefundTerms`).
      if (refundTerms !== undefined) {
        // Solo `null` o vacío las quitan: un valor de otro tipo es un error, no una orden de borrarlas.
        if (refundTerms !== null && typeof refundTerms !== 'string') {
          throw new BadRequestException('Las condiciones de reembolso deben ser texto.');
        }
        // Texto plano: sin caracteres de control (Postgres rechaza el nulo); los saltos de línea se quedan.
        const text = (refundTerms ?? '').replace(/[^\P{Cc}\n\t]/gu, '').trim();
        if (text === '') {
          delete meta.cancellationPolicy;
        } else if (text.length < 20 || text.length > 1500) {
          throw new BadRequestException(
            'Las condiciones de reembolso van de 20 a 1,500 caracteres.'
          );
        } else {
          meta.cancellationPolicy = text;
        }
      }
    }
    if (patch.capacityExplanation !== undefined) {
      const text =
        typeof patch.capacityExplanation === 'string' ? patch.capacityExplanation.trim() : '';
      if (text === '') {
        delete meta.capacityExplanation;
      } else if (text.length < 20) {
        throw new BadRequestException('La explicación del cupo necesita al menos 20 caracteres.');
      } else {
        meta.capacityExplanation = text;
      }
    }

    const data: Prisma.EventUpdateInput = {
      metadata: meta as Prisma.InputJsonValue,
    };
    if (patch.title !== undefined) {
      const title = patch.title.trim();
      if (title.length < 3)
        throw new BadRequestException('El título necesita al menos 3 caracteres.');
      data.title = title;
    }
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.imageUrl !== undefined) data.image = patch.imageUrl?.trim() || null;
    if (patch.bannerImageUrl !== undefined) {
      data.bannerImage = patch.bannerImageUrl?.trim() || null;
    }
    if (patch.startDate !== undefined) data.startsAt = startsAt;
    if (patch.endDate !== undefined) data.endsAt = endsAt;
    if (patch.doorsAt !== undefined) data.doorsAt = doorsAt;
    if (patch.venueId !== undefined) {
      data.venue = { connect: { id: patch.venueId } };
      // La zona del evento es la de su recinto: al cambiarlo, el reloj del evento cambia con él.
      if (newVenueZone && patch.venueId !== current.venueId) data.timezone = newVenueZone;
    }
    // Una zona dicha a propósito manda sobre la que trae el recinto nuevo.
    if (patch.timezone !== undefined) data.timezone = patch.timezone;
    if (patch.category !== undefined) data.category = patch.category as EventCategory;
    if (patch.rating !== undefined) data.rating = patch.rating;
    if (patch.salesStartAt !== undefined) data.salesStartAt = salesStartAt;
    if (patch.salesEndAt !== undefined) data.salesEndAt = salesEndAt;
    if (patch.totalCapacity !== undefined) data.totalCapacity = patch.totalCapacity;
    if (patch.allowResale !== undefined) data.allowResale = patch.allowResale;
    if (patch.transferAllowed !== undefined) data.transferAllowed = patch.transferAllowed;
    if (patch.refundable !== undefined) data.refundable = patch.refundable;

    const updated = await this.prisma.$transaction(async (tx) => {
      // La fila bloqueada: dos cambios a la vez dejan cada uno su «antes» verdadero.
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const previo = await tx.event.findUniqueOrThrow({
        where: { id: eventId },
        select: { refundable: true, metadata: true },
      });
      const guardado = await tx.event.update({
        where: { id: eventId },
        data,
        include: { venue: true, offers: true, salePhases: true },
      });
      const before = condicionesDeReembolso(previo);
      const after = condicionesDeReembolso(guardado);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await tx.auditEvent.create({
          data: {
            organizationId: orgId,
            userId,
            action: 'EVENT_REFUND_TERMS_CHANGE',
            entityType: 'Event',
            entityId: eventId,
            metadata: { before, after } as Prisma.InputJsonValue,
          },
        });
      }
      return guardado;
    });
    // El cartel lleva título, fecha y recinto: si cambiaron, se rehace en segundo plano.
    if (
      patch.title !== undefined ||
      patch.category !== undefined ||
      patch.venueId !== undefined ||
      patch.startDate !== undefined
    ) {
      this.art?.queueEvent(orgId, eventId);
    }
    if (patch.imageUrl || patch.bannerImageUrl) this.art?.queueExternalImages(orgId, eventId);
    return updated;
  }

  /**
   * Clona el evento a un borrador con fecha nueva: zonas (offers), fases, artistas, tipos de
   * comprador y políticas. No copia boletos ni mapa publicado.
   */
  async duplicateEvent(
    orgId: string,
    eventId: string,
    data: { startDate: Date | string; title?: string; doorsAt?: Date | string | null }
  ) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const startsAt = new Date(data.startDate);
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('La nueva fecha de inicio no es válida.');
    }
    const title = data.title?.trim() || undefined;
    if (title && title.length < 3) {
      throw new BadRequestException('El título necesita al menos 3 caracteres.');
    }
    const cloned = await this.prisma.$transaction((tx) =>
      this.cloneEvent(tx, orgId, eventId, {
        startsAt,
        title,
        ...(data.doorsAt !== undefined
          ? { doorsAt: data.doorsAt ? new Date(data.doorsAt) : null }
          : {}),
      })
    );

    this.logger.log(`Event duplicated: ${eventId} → ${cloned.id}`);
    return this.prisma.event.findFirst({
      where: { id: cloned.id },
      include: { venue: true, offers: true, salePhases: true },
    });
  }

  /**
   * Copia un evento dentro de la transacción del que llama. Todo lo que tiene hora se recorre lo
   * mismo que el inicio. Sin `title` queda como «(copia)».
   */
  async cloneEvent(
    tx: Prisma.TransactionClient,
    orgId: string,
    sourceId: string,
    target: {
      startsAt: Date;
      title?: string;
      doorsAt?: Date | null;
      venueId?: string;
      totalCapacity?: number;
      timezone?: string;
      seriesId?: string;
      slugSuffix?: string;
    }
  ) {
    const source = await this.prisma.event.findFirst({
      where: { id: sourceId, organizationId: orgId },
      include: { offers: true, salePhases: true, artists: true, buyerTypes: true },
    });
    if (!source) throw new NotFoundException('Evento no encontrado');

    const newStart = target.startsAt;
    const deltaMs = newStart.getTime() - source.startsAt.getTime();
    const shift = (d: Date | null | undefined) => (d ? new Date(d.getTime() + deltaMs) : null);
    const title = target.title ?? `${source.title} (copia)`;

    const meta = { ...((source.metadata as EventMetadata) ?? {}) } as Record<string, unknown>;
    // El historial importado trae todas sus zonas apagadas, porque ya pasó.
    const imported = 'historial' in meta;
    meta.clonedFrom = source.id;
    // Lo que era de la otra fecha: su plano publicado, su marca, si estaba oculta y su cierre.
    for (const key of [
      'capacityExplanation',
      'publishedWithLayout',
      'publishedAt',
      'dateMark',
      'visibility',
      'historial',
    ]) {
      delete meta[key];
    }
    // Otro recinto trae otras zonas, con precios que nadie ha revisado: nace oculta.
    if (target.venueId && target.venueId !== source.venueId) meta.visibility = 'hidden';
    if (meta.eventPolicies && typeof meta.eventPolicies === 'object') {
      const policies = { ...(meta.eventPolicies as Record<string, unknown>) };
      for (const key of ['resaleDeadline', 'refundDeadline', 'transferDeadline']) {
        const at = typeof policies[key] === 'string' ? new Date(policies[key] as string) : null;
        if (at && !Number.isNaN(at.getTime())) policies[key] = shift(at)!.toISOString();
      }
      meta.eventPolicies = policies;
    }

    const created = await tx.event.create({
      data: {
        title,
        description: source.description,
        slug: `${this.slugify(title)}${target.slugSuffix ?? ''}`,
        organizationId: orgId,
        venueId: target.venueId ?? source.venueId,
        // La copia de una muestra sigue siendo muestra: la marca no se quita duplicando.
        esMuestra: source.esMuestra,
        startsAt: newStart,
        endsAt: shift(source.endsAt) ?? undefined,
        doorsAt:
          (target.doorsAt !== undefined ? target.doorsAt : shift(source.doorsAt)) ?? undefined,
        durationMinutes: source.durationMinutes,
        salesStartAt: shift(source.salesStartAt),
        salesEndAt: shift(source.salesEndAt),
        timezone: target.timezone ?? source.timezone,
        status: EventStatus.DRAFT,
        image: source.image,
        bannerImage: source.bannerImage,
        category: source.category,
        genre: source.genre,
        rating: source.rating,
        totalCapacity: target.totalCapacity ?? source.totalCapacity,
        currency: source.currency,
        minPrice: source.minPrice,
        maxPrice: source.maxPrice,
        allowResale: source.allowResale,
        transferAllowed: source.transferAllowed,
        refundable: source.refundable,
        nonTransferable: source.nonTransferable,
        holdExpiration: source.holdExpiration,
        ticketVatTreatment: source.ticketVatTreatment,
        municipalTaxRate: source.municipalTaxRate,
        enableDynamic: source.enableDynamic,
        surgeThreshold: source.surgeThreshold,
        surgePriceMultiplier: source.surgePriceMultiplier,
        transferPercentOff: source.transferPercentOff,
        cashPercentOff: source.cashPercentOff,
        metadata: meta as Prisma.InputJsonValue,
        ...(target.seriesId ? { seriesId: target.seriesId } : {}),
      },
    });

    const offerIds = new Map<string, string>();
    for (const offer of source.offers) {
      const copy = await tx.offer.create({
        data: {
          eventId: created.id,
          name: offer.name,
          zone: offer.zone,
          description: offer.description,
          basePrice: offer.basePrice,
          transferPrice: offer.transferPrice,
          cashPrice: offer.cashPrice,
          fees: offer.fees,
          currency: offer.currency,
          totalQuantity: offer.totalQuantity,
          remainingQuantity: offer.totalQuantity,
          soldQuantity: 0,
          holdQuantity: 0,
          minPerOrder: offer.minPerOrder,
          maxPerOrder: offer.maxPerOrder,
          minAge: offer.minAge,
          restrictedCards: offer.restrictedCards,
          startDate: shift(offer.startDate) ?? newStart,
          endDate: shift(offer.endDate) ?? newStart,
          // Cancelar un evento apaga todas sus zonas; la fecha nueva nace con ellas encendidas.
          isAvailable:
            source.status === EventStatus.CANCELLED || imported ? true : offer.isAvailable,
        },
      });
      offerIds.set(offer.id, copy.id);
    }

    for (const phase of source.salePhases) {
      if (phase.status === SalePhaseStatus.CANCELLED) continue;
      await tx.salePhase.create({
        data: {
          eventId: created.id,
          name: phase.name,
          kind: phase.kind,
          code: phase.code,
          startsAt: shift(phase.startsAt) ?? newStart,
          endsAt: shift(phase.endsAt) ?? newStart,
          status: SalePhaseStatus.SCHEDULED,
          channels: phase.channels,
          allocationPercent: phase.allocationPercent,
          maxPerOrder: phase.maxPerOrder,
          discountPercent: phase.discountPercent,
          priority: phase.priority,
          notes: phase.notes,
        },
      });
    }

    if (source.artists.length) {
      await tx.eventArtist.createMany({
        data: source.artists.map(({ artistId, role, sortOrder }) => ({
          eventId: created.id,
          artistId,
          role,
          sortOrder,
        })),
      });
    }
    for (const type of source.buyerTypes) {
      const zones = type.offerIds.map((id) => offerIds.get(id)).filter((id): id is string => !!id);
      // Vacío quiere decir «todas»: si sus zonas ya no existen, no se vuelve descuento general.
      if (type.offerIds.length && !zones.length) continue;
      await tx.eventBuyerType.create({
        data: {
          eventId: created.id,
          name: type.name,
          discountPercent: type.discountPercent,
          offerIds: zones,
          maxPerOrder: type.maxPerOrder,
          requiresGeneral: type.requiresGeneral,
          doorNote: type.doorNote,
          isActive: type.isActive,
          sortOrder: type.sortOrder,
        },
      });
    }
    return created;
  }

  /** Iguala totalCapacity a las butacas del mapa activo del recinto. */
  async syncCapacityFromMap(orgId: string, eventId: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { id: true, venueId: true, metadata: true },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');

    const mapSeats = await this.prisma.seat.count({
      where: {
        section: { layout: { venueId: event.venueId, isActive: true } },
      },
    });
    if (mapSeats <= 0) {
      throw new BadRequestException(
        'El recinto no tiene butacas en el mapa activo. Completa el plano antes de igualar el cupo.'
      );
    }

    const meta = { ...((event.metadata as EventMetadata) ?? {}) };
    delete meta.capacityExplanation;

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: {
        totalCapacity: mapSeats,
        metadata: meta as Prisma.InputJsonValue,
      },
      select: { id: true, totalCapacity: true },
    });

    return { ...updated, mapSeats, synced: true };
  }
}
