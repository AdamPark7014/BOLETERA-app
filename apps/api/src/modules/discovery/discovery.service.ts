import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { allInPrice, priceBreakdown, ratesFromSettings } from '../../common/pricing-rates';
import { EventCategory, EventStatus, Prisma } from '@prisma/client';
import { isPublicCatalogEvent, publicCatalogEventWhere } from '../../common/event-visibility';
import { PrismaService } from '../prisma/prisma.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { CATALOG_TTL_SECONDS, ReadCacheService } from '../../common/read-cache.service';
import { createHash } from 'node:crypto';
import { eventTimeZone } from '@boletera/shared';
import { publicEventPolicies, publicVenue } from './public-event';
import { EVENT_DATE_MARKS, eventDateMark } from '../../common/event-dates';
import { buyerTypeAllInPrice, buyerTypeAppliesTo } from '../../common/buyer-types';
import { liteArtworkOf, publicArtwork } from '../event-art/public-artwork';

const CATEGORIES = new Set(Object.values(EventCategory));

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
  constructor(
    private prisma: PrismaService,
    private readCache: ReadCacheService,
    @Optional() private chargeRules?: ChargeRulesService
  ) {}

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
    return this.readCache.getOrSet(key, CATALOG_TTL_SECONDS, () => this.listEventsUncached(params));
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
      include: {
        venue: { select: { name: true, city: true, slug: true } },
        series: { select: { id: true, name: true } },
        organization: { select: { name: true, slug: true, settings: true } },
        offers: {
          where: { isAvailable: true },
          select: {
            id: true,
            name: true,
            zone: true,
            basePrice: true,
            remainingQuantity: true,
            isAvailable: true,
          },
        },
      },
    });

    if (params.when === 'WEEKEND') {
      events = events
        .filter((e) => {
          const d = e.startsAt.getDay();
          return d === 5 || d === 6 || d === 0;
        })
        .slice(0, take);
    }

    const datesBySeries = await this.upcomingDates(events.map((e) => e.seriesId));

    return Promise.all(
      events.map(async (e) => {
        const prices = e.offers.map((o) => Number(o.basePrice)).filter((n) => !Number.isNaN(n));
        const minPrice = prices.length ? Math.min(...prices) : 0;
        let rates = ratesFromSettings(e.organization.settings);
        if (this.chargeRules) rates = await this.chargeRules.enrich(rates, e);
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
          series: e.series ? { ...e.series, dateCount: datesBySeries.get(e.series.id) ?? 1 } : null,
          dateMark: markLabel(e.metadata),
          offerCount: e.offers.length,
          offers: e.offers.map((o) => ({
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
        };
      })
    );
  }

  /** Cuántas fechas públicas próximas tiene cada evento con fechas. */
  private async upcomingDates(seriesIds: (string | null | undefined)[]) {
    const ids = [...new Set(seriesIds.filter((id): id is string => !!id))];
    if (!ids.length) return new Map<string, number>();
    const rows = await this.prisma.event.groupBy({
      by: ['seriesId'],
      where: { seriesId: { in: ids }, ...this.upcomingPublic() },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.seriesId as string, row._count._all]));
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
    return this.readCache.getOrSet(key, CATALOG_TTL_SECONDS, () =>
      this.getBySlugUncached(slug, orgId)
    );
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
      return {
        ...a,
        artwork: liteArtworkOf(artwork),
        upcomingCount: events.length,
        nextDate: dates[0] ?? null,
        /** Zona del evento de `nextDate` (IANA), para mostrar su hora donde ocurre. */
        nextDateTimezone: ordered[0]
          ? eventTimeZone({ timezone: ordered[0].event.timezone })
          : null,
        cities: Array.from(new Set(events.map((e) => e.event.venue.city))).slice(0, 4),
      };
    });
  }

  /** Página del artista: datos y todas sus fechas públicas próximas (como la cartelera). */
  async getArtistBySlug(slug: string, orgId: string) {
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
    return {
      // Va con `id`: `me/follows/ARTIST/:id` lo necesita y sin él la tienda no podía ofrecer «Seguir».
      ...artist,
      artwork: publicArtwork(artist.artwork),
      events: events.map((e) => ({ ...e, artistRole: roleBy.get(e.id) })),
      /** true si hay más fechas de las que caben en la página (100). */
      truncated: events.length >= 100,
    };
  }

  /**
   * Puntos de venta: recintos con taquilla (horario capturado en el admin) que tienen eventos
   * públicos próximos, agrupados por ciudad. Es lo que necesita quien paga en efectivo.
   */
  async listPointsOfSale(orgId: string) {
    const key = this.readCache.catalogListKey(orgId, 'points-of-sale');
    return this.readCache.getOrSet(key, CATALOG_TTL_SECONDS, () =>
      this.listPointsOfSaleUncached(orgId)
    );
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
    return this.readCache.getOrSet(key, CATALOG_TTL_SECONDS, () => this.facetsUncached(orgId));
  }

  private async facetsUncached(orgId?: string) {
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          publicCatalogEventWhere(),
          {
            status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] },
          },
        ],
        ...(orgId ? { organizationId: orgId } : {}),
      },
      select: {
        category: true,
        venue: { select: { city: true } },
      },
    });

    const cityMap = new Map<string, number>();
    const categoryMap = new Map<string, number>();
    for (const e of events) {
      const city = e.venue?.city?.trim();
      if (city) cityMap.set(city, (cityMap.get(city) ?? 0) + 1);
      if (e.category) categoryMap.set(e.category, (categoryMap.get(e.category) ?? 0) + 1);
    }

    return {
      cities: Array.from(cityMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      categories: Array.from(categoryMap.entries())
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  async listVenues(params: { orgId?: string; limit?: number; city?: string }) {
    const take = Math.min(Math.max(params.limit ?? 24, 1), 60);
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

    return venues.map((v) => ({
      id: v.id,
      slug: v.slug,
      name: v.name,
      city: v.city,
      state: v.state,
      address: v.address,
      image: v.image,
      eventCount: v._count.events,
    }));
  }

  async getVenueBySlug(slug: string, orgId?: string) {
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
