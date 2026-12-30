import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { allInPrice, priceBreakdown, ratesFromSettings } from '../../common/pricing-rates';
import { EventCategory, EventStatus, Prisma } from '@prisma/client';
import {
  isPublicCatalogEvent,
  isUnlistedEvent,
  publicCatalogEventWhere,
} from '../../common/event-visibility';
import { PrismaService } from '../prisma/prisma.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { CATALOG_TTL_SECONDS, ReadCacheService } from '../../common/read-cache.service';
import { CatalogVersionService } from '../../common/catalog-version.service';
import { createHash } from 'node:crypto';
import { eventTimeZone } from '@boletera/shared';
import { publicEventPolicies, publicVenue } from './public-event';
import {
  GALLERY_SCANNED,
  GALLERY_SELECT,
  galleryOf,
  PAST_EVENT_SELECT,
  PAST_SHOWN,
  pastEventCard,
  similarArtists,
  venueServices,
} from './profiles';
import { EVENT_DATE_MARKS, eventDateMark } from '../../common/event-dates';
import { buyerTypeAllInPrice, buyerTypeAppliesTo } from '../../common/buyer-types';
import { liteArtworkOf, publicArtwork } from '../event-art/public-artwork';
import { isSample } from '../../common/sample-event';
import { Catalog, CatalogEntry, dayKeyOf, fold } from './catalog';
import { buildCalendar, CalendarQuery } from './calendar';
import { buildHome, HOME } from './home';
import { lowStockOf, freeRatio, presaleOf, saleStateOf, ZoneStock } from './sale-state';
import { searchCatalog, SearchQuery } from './search';
import { StaleCache } from './stale-cache';

const CATEGORIES = new Set(Object.values(EventCategory));
/** Tope de funciones próximas de una tienda en la cartelera en memoria. */
const CATALOG_MAX_EVENTS = 3000;

const OFFER_CARD_SELECT = {
  id: true,
  name: true,
  zone: true,
  basePrice: true,
  remainingQuantity: true,
  isAvailable: true,
} satisfies Prisma.OfferSelect;

/** Fases de preventa abiertas o por venir. Ni nombre ni código: solo cuándo. */
function presaleWindows(now: Date) {
  return {
    where: {
      kind: 'PRESALE' as const,
      status: { notIn: ['CANCELLED' as const, 'ENDED' as const] },
      endsAt: { gt: now },
    },
    orderBy: { startsAt: 'asc' as const },
    select: { startsAt: true, endsAt: true },
  };
}

/** Lo que necesita una tarjeta de la cartelera. */
function cardInclude(now: Date) {
  return {
    venue: { select: { name: true, city: true, slug: true, latitude: true, longitude: true } },
    series: { select: { id: true, name: true } },
    organization: { select: { name: true, slug: true, settings: true } },
    offers: { where: { isAvailable: true }, select: OFFER_CARD_SELECT },
    salePhases: presaleWindows(now),
  } satisfies Prisma.EventInclude;
}

type CardRow = Prisma.EventGetPayload<{ include: ReturnType<typeof cardInclude> }>;

function markLabel(metadata: unknown): string | null {
  const mark = eventDateMark(metadata);
  return mark ? EVENT_DATE_MARKS[mark] : null;
}

type ListParams = {
  orgId?: string;
  q?: string;
  city?: string;
  category?: string;
  venueSlug?: string;
  when?: string;
  from?: string;
  to?: string;
  /** Si true, incluye eventos con startsAt en el pasado. Por omisión no. */
  includePast?: boolean;
  /** Solo estos eventos (página de artista). */
  eventIds?: string[];
  limit?: number;
  cursor?: string;
};

@Injectable()
export class DiscoveryService {
  private readonly catalogs = new StaleCache<Catalog>(
    CATALOG_TTL_SECONDS * 1000,
    2 * CATALOG_TTL_SECONDS * 1000
  );

  constructor(
    private prisma: PrismaService,
    private readCache: ReadCacheService,
    @Optional() private chargeRules?: ChargeRulesService,
    @Optional() private versions?: CatalogVersionService
  ) {}

  /** Lectura en Redis con la versión de la tienda en la llave: al cambiar un precio, la venta o una fecha, deja de valer. */
  private async cached<T>(orgId: string, key: string, loader: () => Promise<T>): Promise<T> {
    const stamp = this.versions ? `:v${await this.versions.stamp(orgId)}` : '';
    return this.readCache.getOrSet(`${key}${stamp}`, CATALOG_TTL_SECONDS, loader);
  }

  private whenRange(when?: string): { gte?: Date; lte?: Date } | undefined {
    if (!when || when === 'ALL') return undefined;
    const now = new Date();
    const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const monthEnd = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    if (when === 'WEEK') return { gte: now, lte: weekEnd };
    if (when === 'MONTH') return { gte: now, lte: monthEnd };
    if (when === 'WEEKEND') return { gte: now, lte: weekEnd };
    return undefined;
  }

  async listEvents(params: ListParams) {
    const fp = createHash('sha1')
      .update(
        JSON.stringify({
          q: params.q ?? '',
          city: params.city ?? '',
          category: params.category ?? '',
          venueSlug: params.venueSlug ?? '',
          when: params.when ?? '',
          from: params.from ?? '',
          to: params.to ?? '',
          limit: params.limit ?? 40,
          cursor: params.cursor ?? '',
          includePast: !!params.includePast,
        })
      )
      .digest('hex')
      .slice(0, 16);
    const orgId = params.orgId ?? 'none';
    const key = this.readCache.catalogListKey(orgId, fp);
    return this.cached(orgId, key, () => this.listEventsUncached(params));
  }

  private async listEventsUncached(params: ListParams) {
    const range = this.whenRange(params.when);
    const from = params.from ? new Date(params.from) : range?.gte;
    const to = params.to ? new Date(params.to) : range?.lte;
    // Cartelera: sin includePast=true no se listan eventos ya pasados.
    const effectiveFrom = from ?? (!params.includePast ? new Date() : undefined);

    const where: Prisma.EventWhereInput = {
      AND: [
        publicCatalogEventWhere(),
        {
          status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] },
        },
      ],
      ...(params.orgId ? { organizationId: params.orgId } : {}),
      ...(params.eventIds ? { id: { in: params.eventIds } } : {}),
      ...(params.city ? { venue: { city: { equals: params.city, mode: 'insensitive' } } } : {}),
      ...(params.venueSlug ? { venue: { slug: params.venueSlug } } : {}),
      ...(params.category && CATEGORIES.has(params.category as EventCategory)
        ? { category: params.category as EventCategory }
        : {}),
      ...(effectiveFrom || to
        ? {
            startsAt: {
              ...(effectiveFrom ? { gte: effectiveFrom } : {}),
              ...(to ? { lte: to } : {}),
            },
          }
        : {}),
      ...(params.q
        ? {
            OR: [
              { title: { contains: params.q, mode: 'insensitive' } },
              { slug: { contains: params.q, mode: 'insensitive' } },
              { venue: { name: { contains: params.q, mode: 'insensitive' } } },
              { venue: { city: { contains: params.q, mode: 'insensitive' } } },
              { genre: { contains: params.q, mode: 'insensitive' } },
              {
                artists: {
                  some: { artist: { name: { contains: params.q, mode: 'insensitive' } } },
                },
              },
            ],
          }
        : {}),
    };

    const take = Math.min(Math.max(params.limit ?? 40, 1), 100);
    let events = await this.prisma.event.findMany({
      where,
      take: params.when === 'WEEKEND' ? Math.min(take * 3, 120) : take,
      ...(params.cursor ? { skip: 1, cursor: { id: params.cursor } } : {}),
      orderBy: { startsAt: 'asc' },
      include: cardInclude(new Date()),
    });

    if (params.when === 'WEEKEND') {
      events = events
        .filter((e) => {
          const d = e.startsAt.getDay();
          return d === 5 || d === 6 || d === 0;
        })
        .slice(0, take);
    }

    const stock = await this.ticketStock(events.map((e) => e.id));
    return this.toListItems(events, stock, new Date());
  }

  /** Boletos de cada función por zona, de un solo conteo para toda la página. */
  private async ticketStock(eventIds: string[]) {
    const byEvent = new Map<string, ZoneStock>();
    if (!eventIds.length) return byEvent;
    const rows = await this.prisma.ticket.groupBy({
      by: ['eventId', 'offerId', 'status'],
      where: { eventId: { in: eventIds } },
      _count: { _all: true },
    });
    for (const row of rows) {
      const zones: ZoneStock = byEvent.get(row.eventId) ?? new Map();
      const zone = zones.get(row.offerId) ?? { available: 0, held: 0, total: 0 };
      zone.total += row._count._all;
      if (row.status === 'AVAILABLE') zone.available += row._count._all;
      if (row.status === 'HELD') zone.held += row._count._all;
      zones.set(row.offerId, zone);
      byEvent.set(row.eventId, zones);
    }
    return byEvent;
  }

  private async toListItems(events: CardRow[], stock: Map<string, ZoneStock>, now: Date) {
    const datesBySeries = await this.upcomingDates(events.map((e) => e.seriesId));
    await this.chargeRules?.prime(events);

    return Promise.all(
      events.map(async (e) => {
        const offers = e.offers.filter((o) => o.isAvailable !== false);
        const prices = offers.map((o) => Number(o.basePrice)).filter((n) => !Number.isNaN(n));
        const minPrice = prices.length ? Math.min(...prices) : 0;
        let rates = ratesFromSettings(e.organization.settings);
        if (this.chargeRules) rates = await this.chargeRules.enrich(rates, e);
        const zones = stock.get(e.id);
        const saleState = saleStateOf({ ...e, offers }, zones, now);
        return {
          id: e.id,
          slug: e.slug,
          title: e.title,
          description: e.description,
          image: e.image,
          bannerImage: e.bannerImage,
          /** Arte por pantalla (siete tamaños con punto focal); `null` = usar el respaldo. Ver docs/ARTE-DEL-EVENTO.md. */
          artwork: liteArtworkOf(e.artwork),
          posterAspect: (e.metadata as { posterAspect?: string } | null)?.posterAspect ?? undefined,
          startsAt: e.startsAt,
          endsAt: e.endsAt,
          /** Zona de la hora del evento (IANA): la misma que imprimen correo, PDF y puerta. */
          timezone: eventTimeZone({ timezone: e.timezone }),
          status: e.status,
          category: e.category,
          genre: e.genre,
          currency: e.currency ?? 'MXN',
          /** @deprecated Precio base sin cargos. No mostrarlo como «desde». */
          minPrice,
          /** Precio final al comprador: es el que debe anunciarse. */
          minPriceAllIn: allInPrice(minPrice, rates),
          minPriceBreakdown: priceBreakdown(minPrice, rates),
          maxPrice: e.maxPrice != null ? Number(e.maxPrice) : null,
          venue: e.venue,
          organization: { name: e.organization.name, slug: e.organization.slug },
          /** Evento con varias fechas: la cartelera lo muestra una sola vez. */
          series: e.series
            ? {
                ...e.series,
                dateCount: datesBySeries.get(e.series.id)?.dates ?? 1,
                venueCount: datesBySeries.get(e.series.id)?.venues ?? 1,
              }
            : null,
          dateMark: markLabel(e.metadata),
          offerCount: offers.length,
          offers: offers.map((o) => ({
            id: o.id,
            name: o.name,
            zone: o.zone,
            basePrice: o.basePrice,
            /** Lo que se paga por esta zona, cargos e IVA incluidos. */
            allInPrice: allInPrice(Number(o.basePrice), rates, { offerId: o.id }),
            priceBreakdown: priceBreakdown(Number(o.basePrice), rates, { offerId: o.id }),
            remainingQuantity: o.remainingQuantity,
            isAvailable: o.isAvailable,
          })),
          salesStartAt: e.salesStartAt ?? null,
          saleState,
          /** Preventa abierta o la siguiente; `null` si no hay. */
          presale: presaleOf(e.salePhases, now),
          /** «Últimos lugares» con el conteo real de boletos; `null` si no aplica. */
          lowStock: lowStockOf(offers, zones, saleState),
          isSample: isSample(e),
        };
      })
    );
  }

  /** Portada: cada sección ya con su umbral aplicado. */
  async home(orgId: string, city?: string) {
    return buildHome(await this.catalogOf(orgId), { city, now: new Date() });
  }

  async search(orgId: string, query: SearchQuery) {
    const { entries } = await this.catalogOf(orgId);
    return searchCatalog(entries, query, new Date());
  }

  async calendar(orgId: string, query: CalendarQuery) {
    const { entries } = await this.catalogOf(orgId);
    return buildCalendar(entries, query, new Date());
  }

  private async catalogOf(orgId: string): Promise<Catalog> {
    const version = this.versions ? await this.versions.stamp(orgId) : '';
    return this.catalogs.get(orgId, () => this.loadCatalog(orgId), version);
  }

  private async loadCatalog(orgId: string): Promise<Catalog> {
    const now = new Date();
    const events = await this.prisma.event.findMany({
      where: { organizationId: orgId, ...this.upcomingPublic() },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: CATALOG_MAX_EVENTS,
      include: {
        ...cardInclude(now),
        // Todas las zonas: lo vendido en una que ya se cerró también cuenta.
        offers: { select: OFFER_CARD_SELECT },
        artists: {
          orderBy: { sortOrder: 'asc' },
          select: {
            artist: {
              select: { slug: true, name: true, image: true, genre: true, artwork: true },
            },
          },
        },
      },
    });
    const ids = events.map((e) => e.id);
    const [stock, sold, venues3d] = await Promise.all([
      this.ticketStock(ids),
      this.ticketsSold(orgId, events, now),
      this.venuesWithPlan(events.map((e) => e.venueId)),
    ]);
    const items = await this.toListItems(events, stock, now);

    const entries: CatalogEntry[] = events.map((e, i) => {
      const item = items[i];
      const artists = e.artists.map(({ artist }) => ({
        ...artist,
        artwork: liteArtworkOf(artist.artwork),
      }));
      return {
        item,
        showKey: e.seriesId ?? e.id,
        dayKey: dayKeyOf(e.startsAt, item.timezone),
        searchText: fold(
          [e.title, e.slug, item.venue.name, item.venue.city, e.genre]
            .concat(artists.map((a) => a.name))
            .filter(Boolean)
            .join(' ')
        ),
        artists,
        venueId: e.venueId,
        sold: sold.get(e.id) ?? 0,
        freeRatio: freeRatio(
          e.offers.filter((o) => o.isAvailable !== false),
          stock.get(e.id)
        ),
      };
    });
    return { entries, venues3d };
  }

  /**
   * Boletos pagados por función en la ventana de «Lo más comprado». Las cortesías no cuentan (total en cero). La
   * muestra sí: es solo el orden de la portada; dinero, cortes y reportes la dejan fuera con `common/sample-event`.
   */
  private async ticketsSold(
    orgId: string,
    events: { id: string; offers: { id: string }[] }[],
    now: Date
  ) {
    const eventOfOffer = new Map<string, string>();
    for (const e of events) for (const o of e.offers) eventOfOffer.set(o.id, e.id);
    const sold = new Map<string, number>();
    if (!eventOfOffer.size) return sold;
    const rows = await this.prisma.orderItem.groupBy({
      by: ['offerId'],
      where: {
        order: {
          organizationId: orgId,
          status: 'COMPLETED',
          totalAmount: { gt: 0 },
          createdAt: { gte: new Date(now.getTime() - HOME.DEMAND_DAYS * 24 * 60 * 60 * 1000) },
          eventId: { in: events.map((e) => e.id) },
        },
      },
      _sum: { quantity: true },
    });
    for (const row of rows) {
      const eventId = eventOfOffer.get(row.offerId);
      if (eventId) sold.set(eventId, (sold.get(eventId) ?? 0) + (row._sum.quantity ?? 0));
    }
    return sold;
  }

  /** Recintos con un plano cargado (el mismo criterio que la vista 3D). */
  private async venuesWithPlan(venueIds: string[]) {
    if (!venueIds.length) return [];
    return this.prisma.venue.findMany({
      where: { id: { in: [...new Set(venueIds)] }, layouts: { some: { isActive: true } } },
      select: {
        id: true,
        slug: true,
        name: true,
        city: true,
        image: true,
        totalCapacity: true,
        latitude: true,
        longitude: true,
      },
    });
  }

  /** Cuántas fechas públicas próximas tiene cada evento con fechas. */
  private async upcomingDates(seriesIds: (string | null | undefined)[]) {
    const ids = [...new Set(seriesIds.filter((id): id is string => !!id))];
    const bySeries = new Map<string, { dates: number; venues: number }>();
    if (!ids.length) return bySeries;
    const rows = await this.prisma.event.groupBy({
      by: ['seriesId', 'venueId'],
      where: { seriesId: { in: ids }, ...this.upcomingPublic() },
      _count: { _all: true },
    });
    for (const row of rows) {
      const id = row.seriesId as string;
      const prev = bySeries.get(id) ?? { dates: 0, venues: 0 };
      bySeries.set(id, { dates: prev.dates + row._count._all, venues: prev.venues + 1 });
    }
    return bySeries;
  }

  private upcomingPublic(): Prisma.EventWhereInput {
    return {
      AND: [
        publicCatalogEventWhere(),
        { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] } },
        { startsAt: { gte: new Date() } },
      ],
    };
  }

  /** Las demás fechas próximas del mismo evento, para escoger en la ficha. */
  private async siblingDates(seriesId: string | null, orgId: string) {
    if (!seriesId) return [];
    const rows = await this.prisma.event.findMany({
      where: { seriesId, organizationId: orgId, ...this.upcomingPublic() },
      orderBy: { startsAt: 'asc' },
      take: 100,
      select: {
        id: true,
        slug: true,
        title: true,
        startsAt: true,
        timezone: true,
        metadata: true,
        venue: { select: { name: true, city: true } },
        offers: { where: { isAvailable: true }, select: { remainingQuantity: true } },
      },
    });
    return rows.map(({ metadata, offers, ...row }) => ({
      ...row,
      mark: markLabel(metadata),
      soldOut: offers.length > 0 && offers.every((o) => o.remainingQuantity <= 0),
    }));
  }

  async getBySlug(slug: string, orgId: string) {
    const key = this.readCache.catalogSlugKey(orgId, slug);
    return this.cached(orgId, key, () => this.getBySlugUncached(slug, orgId));
  }

  private async getBySlugUncached(slug: string, orgId: string) {
    const event = await this.prisma.event.findUnique({
      where: { slug },
      include: {
        venue: true,
        // `settings` solo para calcular cargos aquí; nunca sale en la respuesta.
        organization: {
          select: {
            name: true,
            slug: true,
            settings: true,
            tenantTheme: { select: { siteContent: true } },
          },
        },
        offers: { where: { isAvailable: true } },
        salePhases: presaleWindows(new Date()),
        seatMap: { select: { id: true, snapshotData: true } },
        buyerTypes: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        artists: {
          orderBy: { sortOrder: 'asc' },
          include: {
            artist: { select: { name: true, slug: true, image: true, genre: true, artwork: true } },
          },
        },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.organizationId !== orgId) {
      throw new NotFoundException('Event not found');
    }
    if (!isPublicCatalogEvent(event.metadata)) {
      throw new NotFoundException('Event not found');
    }
    // Auditoría 19-12-2026: un borrador se abría por su slug (precios, mapa y fecha
    // antes del anuncio). Solo el panel lo ve hasta que se publica.
    if (event.status === EventStatus.DRAFT) {
      throw new NotFoundException('Event not found');
    }
    const posterAspect =
      (event.metadata as { posterAspect?: string } | null)?.posterAspect ?? undefined;

    // El precio anunciado tiene que ser el que se cobra: `basePrice` deja fuera
    // cargos e IVA, que con las tarifas actuales son un 26% más.
    const offerPrices = event.offers
      .map((o) => Number(o.basePrice))
      .filter((n) => Number.isFinite(n) && n > 0);
    const cheapest = offerPrices.length ? Math.min(...offerPrices) : 0;
    let rates = ratesFromSettings(event.organization.settings);
    if (this.chargeRules) rates = await this.chargeRules.enrich(rates, event);
    const { normalizeWhatsapp } = await import('@boletera/shared');
    const siteContent = event.organization.tenantTheme?.siteContent as
      | { supportWhatsapp?: unknown }
      | null
      | undefined;

    const dates = await this.siblingDates(event.seriesId, orgId);
    const now = new Date();
    const zones = (await this.ticketStock([event.id])).get(event.id);
    const saleState = saleStateOf(event, zones, now);

    // Campo por campo: ver `public-event.ts` sobre lo que se filtraba antes.
    return {
      id: event.id,
      slug: event.slug,
      title: event.title,
      description: event.description,
      image: event.image,
      bannerImage: event.bannerImage,
      /** Arte por pantalla (siete tamaños con punto focal y crédito); `null` = usar el respaldo. */
      artwork: publicArtwork(event.artwork),
      category: event.category,
      genre: event.genre,
      rating: event.rating,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      timezone: eventTimeZone(event),
      doorsAt: event.doorsAt,
      durationMinutes: event.durationMinutes,
      status: event.status,
      cancelledAt: event.cancelledAt,
      cancellationReason: event.cancellationReason,
      rescheduledFrom: event.rescheduledFrom,
      salesStartAt: event.salesStartAt,
      salesEndAt: event.salesEndAt,
      currency: event.currency,
      minPrice: event.minPrice,
      maxPrice: event.maxPrice,
      allowResale: event.allowResale,
      transferAllowed: event.transferAllowed,
      refundable: event.refundable,
      nonTransferable: event.nonTransferable,
      holdExpiration: event.holdExpiration,
      posterAspect,
      metadata: posterAspect ? { posterAspect } : null,
      policies: publicEventPolicies(event.metadata),
      venue: publicVenue(event.venue),
      organization: { name: event.organization.name, slug: event.organization.slug },
      /** Dígitos para `https://wa.me/…`; `null` = no mostrar el botón. */
      supportWhatsapp: normalizeWhatsapp(siteContent?.supportWhatsapp) ?? null,
      seatMap: event.seatMap,
      minPriceAllIn: allInPrice(cheapest, rates),
      minPriceBreakdown: priceBreakdown(cheapest, rates),
      dateMark: markLabel(event.metadata),
      saleState,
      presale: presaleOf(event.salePhases, now),
      lowStock: lowStockOf(event.offers, zones, saleState),
      isSample: isSample(event),
      /** Solo con enlace: la tienda no lo anuncia ni deja que los buscadores lo indexen. */
      unlisted: isUnlistedEvent(event.metadata),
      /** Todas las fechas próximas de este evento, incluida esta; vacío si es fecha única. */
      dates: dates.length > 1 || dates.some((d) => d.id !== event.id) ? dates : [],
      /** Quién se presenta, en el orden del cartel. */
      artists: event.artists.map((a) => ({
        ...a.artist,
        artwork: liteArtworkOf(a.artist.artwork),
        role: a.role,
      })),
      /** Tipos de comprador activos (Niño, INAPAM…). `offerIds` vacío = todas las zonas. */
      buyerTypes: event.buyerTypes.map((t) => ({
        id: t.id,
        name: t.name,
        discountPercent: t.discountPercent,
        offerIds: t.offerIds,
        maxPerOrder: t.maxPerOrder,
        requiresGeneral: t.requiresGeneral,
        doorNote: t.doorNote,
      })),
      offers: event.offers.map((o) => ({
        id: o.id,
        name: o.name,
        zone: o.zone,
        description: o.description,
        basePrice: o.basePrice,
        fees: o.fees,
        currency: o.currency,
        totalQuantity: o.totalQuantity,
        remainingQuantity: o.remainingQuantity,
        minPerOrder: o.minPerOrder,
        maxPerOrder: o.maxPerOrder,
        /** Edad mínima de esta zona; `null` = la del evento. */
        minAge: o.minAge,
        startDate: o.startDate,
        endDate: o.endDate,
        isAvailable: o.isAvailable,
        allInPrice: allInPrice(Number(o.basePrice), rates, { offerId: o.id }),
        priceBreakdown: priceBreakdown(Number(o.basePrice), rates, { offerId: o.id }),
        /** Precio final por tipo de comprador en esta zona (mismo redondeo que la orden). */
        buyerTypePrices: event.buyerTypes
          .filter((t) => buyerTypeAppliesTo(t, o.id))
          .map((t) => ({
            buyerTypeId: t.id,
            name: t.name,
            discountPercent: t.discountPercent,
            allInPrice: buyerTypeAllInPrice(Number(o.basePrice), rates, t.discountPercent, {
              offerId: o.id,
            }),
          })),
      })),
    };
  }

  /** Artistas con fechas públicas próximas, para la lista `/artistas`. */
  async listArtists(orgId: string, limit = 60) {
    const take = Math.min(Math.max(limit, 1), 200);
    const key = this.readCache.catalogListKey(orgId, `artists:${take}`);
    return this.cached(orgId, key, () => this.listArtistsUncached(orgId, take));
  }

  private async listArtistsUncached(orgId: string, take: number) {
    const upcoming: Prisma.EventWhereInput = {
      AND: [
        publicCatalogEventWhere(),
        { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] } },
        { startsAt: { gte: new Date() } },
      ],
    };
    const artists = await this.prisma.artist.findMany({
      where: { organizationId: orgId, events: { some: { event: upcoming } } },
      orderBy: { name: 'asc' },
      take,
      select: {
        name: true,
        slug: true,
        image: true,
        artwork: true,
        genre: true,
        events: {
          where: { event: upcoming },
          select: {
            event: {
              select: { startsAt: true, timezone: true, venue: { select: { city: true } } },
            },
          },
        },
      },
    });
    return artists.map(({ events, artwork, ...a }) => {
      const ordered = [...events].sort(
        (x, y) => x.event.startsAt.getTime() - y.event.startsAt.getTime()
      );
      const dates = ordered.map((e) => e.event.startsAt);
      const ciudades = Array.from(new Set(ordered.map((e) => e.event.venue.city)));
      return {
        ...a,
        artwork: liteArtworkOf(artwork),
        upcomingCount: events.length,
        nextDate: dates[0] ?? null,
        /** Zona del evento de `nextDate` (IANA), para mostrar su hora donde ocurre. */
        nextDateTimezone: ordered[0]
          ? eventTimeZone({ timezone: ordered[0].event.timezone })
          : null,
        cities: ciudades.slice(0, 4),
        /** Cuántas son en total: `cities` es solo una muestra de 4 para la tarjeta. */
        cityCount: ciudades.length,
      };
    });
  }

  /** Lo publicado de la tienda, haya pasado o no. */
  private everPublic(orgId: string, where: Prisma.EventWhereInput): Prisma.EventWhereInput {
    return {
      AND: [
        publicCatalogEventWhere(),
        { organizationId: orgId },
        where,
        { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE, EventStatus.COMPLETED] } },
      ],
    };
  }

  /** Funciones públicas que ya pasaron (archivo), de la más reciente a la más antigua. */
  private async pastEvents(orgId: string, where: Prisma.EventWhereInput) {
    const rows = await this.prisma.event.findMany({
      // Nadie pasa las funciones a `COMPLETED`: pasada es la que ya empezó.
      where: { AND: [this.everPublic(orgId, where), { startsAt: { lt: new Date() } }] },
      orderBy: { startsAt: 'desc' },
      take: PAST_SHOWN,
      select: PAST_EVENT_SELECT,
    });
    return rows.map(pastEventCard);
  }

  /** Página del artista: datos, sus fechas públicas próximas, archivo, galería y parecidos. */
  getArtistBySlug(slug: string, orgId: string) {
    const key = this.readCache.catalogListKey(orgId, `artist:${slug}`);
    return this.cached(orgId, key, () => this.getArtistBySlugUncached(slug, orgId));
  }

  private async getArtistBySlugUncached(slug: string, orgId: string) {
    const artist = await this.prisma.artist.findFirst({
      where: { slug, organizationId: orgId },
      select: {
        id: true,
        name: true,
        slug: true,
        bio: true,
        image: true,
        artwork: true,
        genre: true,
        website: true,
        instagram: true,
        spotify: true,
      },
    });
    if (!artist) throw new NotFoundException('Artist not found');
    const links = await this.prisma.eventArtist.findMany({
      where: { artistId: artist.id },
      select: { eventId: true, role: true },
    });
    const roleBy = new Map(links.map((l) => [l.eventId, l.role]));
    const eventIds = Array.from(roleBy.keys());
    // Mismo filtro y forma que la cartelera, solo con sus eventos; tope de 100 con aviso.
    const events = eventIds.length
      ? await this.listEventsUncached({ orgId, eventIds, limit: 100 })
      : [];
    const theirs: Prisma.EventWhereInput = { artists: { some: { artistId: artist.id } } };
    const [past, productions, others] = await Promise.all([
      this.pastEvents(orgId, theirs),
      this.prisma.event.findMany({
        where: this.everPublic(orgId, theirs),
        orderBy: { startsAt: 'desc' },
        take: GALLERY_SCANNED,
        select: GALLERY_SELECT,
      }),
      artist.genre?.trim() ? this.listArtists(orgId, 200) : [],
    ]);
    return {
      // Va con `id`: `me/follows/ARTIST/:id` lo necesita y sin él la tienda no podía ofrecer «Seguir».
      ...artist,
      artwork: publicArtwork(artist.artwork),
      events: events.map((e) => ({ ...e, artistRole: roleBy.get(e.id) })),
      /** true si hay más fechas de las que caben en la página (100). */
      truncated: events.length >= 100,
      pastEvents: past,
      gallery: galleryOf(productions, artist),
      similar: similarArtists(others, artist),
    };
  }

  /**
   * Puntos de venta: recintos con taquilla (horario capturado en el admin) que tienen eventos
   * públicos próximos, agrupados por ciudad. Es lo que necesita quien paga en efectivo.
   */
  async listPointsOfSale(orgId: string) {
    const key = this.readCache.catalogListKey(orgId, 'points-of-sale');
    return this.cached(orgId, key, () => this.listPointsOfSaleUncached(orgId));
  }

  private async listPointsOfSaleUncached(orgId: string) {
    const upcoming: Prisma.EventWhereInput = {
      AND: [
        publicCatalogEventWhere(),
        { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] } },
        { startsAt: { gte: new Date() } },
      ],
    };
    const venues = await this.prisma.venue.findMany({
      where: {
        organizationId: orgId,
        boxOfficeHours: { not: null },
        events: { some: upcoming },
      },
      orderBy: [{ city: 'asc' }, { name: 'asc' }],
      take: 200,
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        city: true,
        state: true,
        country: true,
        postalCode: true,
        latitude: true,
        longitude: true,
        timezone: true,
        phone: true,
        website: true,
        image: true,
        boxOfficeHours: true,
        events: {
          where: upcoming,
          orderBy: { startsAt: 'asc' },
          take: 3,
          select: { slug: true, title: true, startsAt: true, timezone: true },
        },
        _count: { select: { events: { where: upcoming } } },
      },
    });

    const cities = new Map<string, ReturnType<typeof toPoint>[]>();
    function toPoint(v: (typeof venues)[number]) {
      return {
        ...publicVenue(v),
        upcomingCount: v._count.events,
        nextEvents: v.events,
      };
    }
    for (const v of venues) {
      if (!v.boxOfficeHours?.trim()) continue;
      const city = v.city.trim() || 'Otras ciudades';
      const list = cities.get(city) ?? [];
      list.push(toPoint(v));
      cities.set(city, list);
    }
    return {
      cities: Array.from(cities.entries()).map(([city, points]) => ({ city, points })),
    };
  }

  /** Lightweight typeahead rows for discovery search. */
  async suggest(params: { orgId?: string; q: string; limit?: number }) {
    const q = params.q.trim();
    if (q.length < 2) return [];
    const take = Math.min(Math.max(params.limit ?? 8, 1), 12);
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          publicCatalogEventWhere(),
          {
            status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] },
          },
        ],
        ...(params.orgId ? { organizationId: params.orgId } : {}),
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { slug: { contains: q, mode: 'insensitive' } },
          { venue: { name: { contains: q, mode: 'insensitive' } } },
          { venue: { city: { contains: q, mode: 'insensitive' } } },
          { genre: { contains: q, mode: 'insensitive' } },
          { artists: { some: { artist: { name: { contains: q, mode: 'insensitive' } } } } },
        ],
      },
      take,
      orderBy: { startsAt: 'asc' },
      select: {
        id: true,
        slug: true,
        title: true,
        startsAt: true,
        timezone: true,
        category: true,
        venue: { select: { name: true, city: true } },
      },
    });
    return events.map((e) => ({
      id: e.id,
      slug: e.slug,
      title: e.title,
      startsAt: e.startsAt,
      timezone: e.timezone,
      category: e.category,
      venue: e.venue,
      subtitle: [e.venue?.name, e.venue?.city].filter(Boolean).join(' · '),
    }));
  }

  async facets(orgId?: string) {
    const key = this.readCache.facetsKey(orgId ?? 'none');
    return this.cached(orgId ?? 'none', key, () => this.facetsUncached(orgId));
  }

  private async facetsUncached(orgId?: string) {
    const events = await this.prisma.event.findMany({
      // Solo funciones por venir: nadie pasa las pasadas a `COMPLETED` y se seguían contando.
      where: { ...this.upcomingPublic(), ...(orgId ? { organizationId: orgId } : {}) },
      select: {
        category: true,
        genre: true,
        seriesId: true,
        venue: { select: { city: true } },
      },
    });

    // Un evento con varias fechas cuenta una vez por ciudad, categoría o género, como sale en la cartelera.
    const vistos = new Set<string>();
    const nuevo = (seriesId: string | null, grupo: string) => {
      if (!seriesId) return true;
      const clave = `${seriesId}|${grupo}`;
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    };

    const cityMap = new Map<string, number>();
    const categoryMap = new Map<string, number>();
    const genreMap = new Map<string, { category: string; name: string; count: number }>();
    for (const e of events) {
      const city = e.venue?.city?.trim();
      if (city && nuevo(e.seriesId, `ciudad:${city}`))
        cityMap.set(city, (cityMap.get(city) ?? 0) + 1);
      if (e.category && nuevo(e.seriesId, `categoria:${e.category}`))
        categoryMap.set(e.category, (categoryMap.get(e.category) ?? 0) + 1);
      const name = e.genre?.trim();
      if (name && e.category && nuevo(e.seriesId, `genero:${e.category}|${name}`)) {
        const key = `${e.category}|${name}`;
        const genre = genreMap.get(key) ?? { category: e.category, name, count: 0 };
        genre.count += 1;
        genreMap.set(key, genre);
      }
    }

    return {
      cities: Array.from(cityMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      categories: Array.from(categoryMap.entries())
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.count - a.count),
      genres: Array.from(genreMap.values()).sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name)
      ),
    };
  }

  async listVenues(params: { orgId?: string; limit?: number; city?: string }) {
    const take = Math.min(Math.max(params.limit ?? 24, 1), 60);
    const orgId = params.orgId ?? 'none';
    const key = this.readCache.catalogListKey(
      orgId,
      `venues:${take}:${params.city?.toLowerCase() ?? ''}`
    );
    return this.cached(orgId, key, () => this.listVenuesUncached(params, take));
  }

  private async listVenuesUncached(params: { orgId?: string; city?: string }, take: number) {
    const now = new Date();
    const venues = await this.prisma.venue.findMany({
      where: {
        ...(params.orgId ? { organizationId: params.orgId } : {}),
        ...(params.city ? { city: { equals: params.city, mode: 'insensitive' } } : {}),
        events: {
          some: {
            AND: [
              publicCatalogEventWhere(),
              { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] } },
              // Solo funciones por venir, como la ficha del recinto: «3 eventos» en la lista y 2 al abrirlo no
              // cuadraba (auditoría de procesos, 20-12-2026).
              { startsAt: { gte: now } },
            ],
          },
        },
      },
      take,
      orderBy: { events: { _count: 'desc' } },
      select: {
        id: true,
        slug: true,
        name: true,
        city: true,
        state: true,
        address: true,
        image: true,
        totalCapacity: true,
        layouts: { where: { isActive: true }, take: 1, select: { id: true } },
        _count: {
          select: {
            events: {
              where: {
                AND: [
                  publicCatalogEventWhere(),
                  { status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] } },
                  // Solo funciones por venir, como la ficha del recinto: «3 eventos» en la lista y 2 al abrirlo no
                  // cuadraba (auditoría de procesos, 20-12-2026).
                  { startsAt: { gte: now } },
                ],
              },
            },
          },
        },
      },
    });

    // Las fechas de una misma gira cuentan como un evento, igual que en la cartelera y en la ficha del recinto.
    const giras = venues.length
      ? await this.prisma.event.groupBy({
          by: ['venueId', 'seriesId'],
          where: {
            AND: [
              this.upcomingPublic(),
              { venueId: { in: venues.map((v) => v.id) }, seriesId: { not: null } },
            ],
          },
          _count: { _all: true },
        })
      : [];
    const repetidas = new Map<string, number>();
    for (const g of giras) {
      if (g.venueId) repetidas.set(g.venueId, (repetidas.get(g.venueId) ?? 0) + g._count._all - 1);
    }

    return venues.map((v) => ({
      id: v.id,
      slug: v.slug,
      name: v.name,
      city: v.city,
      state: v.state,
      address: v.address,
      image: v.image,
      eventCount: v._count.events - (repetidas.get(v.id) ?? 0),
      totalCapacity: v.totalCapacity,
      has3d: v.layouts.length > 0,
    }));
  }

  /** Planos en uso del recinto y, si alguna función próxima tiene el suyo publicado, con cuál verlo. */
  private async venuePlans(venueId: string) {
    const layouts = await this.prisma.venueLayout.findMany({
      where: { venueId, isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (!layouts.length) return [];
    const mapped = await this.prisma.event.findMany({
      where: {
        AND: [
          this.upcomingPublic(),
          { venueId, seatMap: { is: { layoutId: { in: layouts.map((l) => l.id) } } } },
        ],
      },
      orderBy: { startsAt: 'asc' },
      select: { id: true, slug: true, seatMap: { select: { layoutId: true } } },
    });
    return layouts.map((layout) => {
      const event = mapped.find((e) => e.seatMap?.layoutId === layout.id);
      return { layoutId: layout.id, eventId: event?.id ?? null, eventSlug: event?.slug ?? null };
    });
  }

  /**
   * El plano en uso de un recinto, para verlo aunque no tenga funciones próximas. Solo la geometría (zonas, butacas y
   * escenario): ni el nombre interno del plano ni su estado de edición.
   */
  async getVenuePlan(layoutId: string) {
    const layout = await this.prisma.venueLayout.findFirst({
      where: { id: layoutId, isActive: true },
      select: { mapData: true },
    });
    const map = layout?.mapData as {
      version?: unknown;
      venue?: unknown;
      viewport?: unknown;
      sections?: unknown[];
    } | null;
    if (!map?.sections?.length) throw new NotFoundException('Plan not found');
    return {
      version: map.version,
      venue: map.venue,
      viewport: map.viewport,
      sections: map.sections,
    };
  }

  getVenueBySlug(slug: string, orgId?: string) {
    const key = this.readCache.catalogListKey(orgId ?? 'none', `venue:${slug}`);
    return this.cached(orgId ?? 'none', key, () => this.getVenueBySlugUncached(slug, orgId));
  }

  private async getVenueBySlugUncached(slug: string, orgId?: string) {
    const venue = await this.prisma.venue.findFirst({
      where: {
        slug,
        ...(orgId ? { organizationId: orgId } : {}),
      },
    });
    if (!venue) throw new NotFoundException('Venue not found');

    const events = await this.listEvents({
      orgId,
      venueSlug: slug,
      limit: 40,
    });
    const [past, plans, zones, owner] = await Promise.all([
      this.pastEvents(venue.organizationId, { venueId: venue.id }),
      this.venuePlans(venue.id),
      this.prisma.accessZone.findMany({
        where: { venueId: venue.id },
        orderBy: { name: 'asc' },
        select: { name: true },
      }),
      this.prisma.organization.findUnique({
        where: { id: venue.organizationId },
        select: { settings: true },
      }),
    ]);

    return {
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      description: venue.description,
      address: venue.address,
      city: venue.city,
      state: venue.state,
      country: venue.country,
      postalCode: venue.postalCode,
      latitude: venue.latitude,
      longitude: venue.longitude,
      phone: venue.phone,
      website: venue.website,
      image: venue.image,
      boxOfficeHours: venue.boxOfficeHours,
      totalCapacity: venue.totalCapacity,
      eventCount: events.length,
      events,
      pastEvents: past,
      plans,
      has3d: plans.length > 0,
      services: venueServices(owner?.settings, venue.id),
      /** Nombres de las puertas o zonas de acceso dadas de alta. */
      accesses: zones.map((zone) => zone.name),
      /** Lugares accesibles declarados del recinto; `null` si no se capturaron. */
      accessibleSeats: venue.accessibilitySeats > 0 ? venue.accessibilitySeats : null,
    };
  }

  async getSiteContent(orgId: string) {
    const theme = await this.prisma.tenantTheme.findUnique({
      where: { organizationId: orgId },
      select: { siteContent: true },
    });
    const { mergeSiteContent } = await import('@boletera/shared');
    return mergeSiteContent(theme?.siteContent);
  }
}
