import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { EventStatus } from '@prisma/client';
import { isPublicCatalogEvent } from '../../common/event-visibility';
import { PrismaService } from '../prisma/prisma.service';
import { liteArtworkOf } from '../event-art/public-artwork';
import { allInPrice, ratesFromSettings } from '../../common/pricing-rates';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';

/** Tope de guardados por cuenta: suficiente para cualquiera, acota el abuso. */
export const FAVORITES_LIMIT = 200;

const EVENT_CARD = {
  id: true,
  slug: true,
  title: true,
  image: true,
  artwork: true,
  startsAt: true,
  timezone: true,
  status: true,
  metadata: true,
  salesStartAt: true,
  organizationId: true,
  ticketVatTreatment: true,
  venue: { select: { name: true, city: true } },
  organization: { select: { settings: true } },
  offers: { where: { isAvailable: true }, select: { basePrice: true, remainingQuantity: true } },
} as const;

/**
 * Favoritos («Tus guardados») sobre la tabla `Wishlist` (Adam, 20-12-2026: el corazón
 * solo vivía en el teléfono y se perdía al cambiar de aparato).
 *
 * Solo eventos publicados y visibles: un borrador o un evento privado no se guarda
 * (no revela que existe) y deja de listarse si después se oculta.
 */
@Injectable()
export class FavoritesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly chargeRules?: ChargeRulesService
  ) {}

  /**
   * Lo que sirve para decidir en «Guardados» sin pedir la ficha (que trae el mapa del recinto): cuándo abre la venta, el
   * precio final más bajo (cargos e IVA incluidos, la misma cuenta que la cartelera) y si ya no queda nada.
   */
  private async decision(e: {
    id: string;
    organizationId: string;
    ticketVatTreatment: string | null;
    salesStartAt: Date | null;
    organization: { settings: unknown } | null;
    offers: { basePrice: unknown; remainingQuantity: number }[];
  }) {
    const prices = e.offers.map((o) => Number(o.basePrice)).filter((n) => !Number.isNaN(n));
    let minPriceAllIn: number | null = null;
    if (prices.length) {
      let rates = ratesFromSettings(e.organization?.settings as never);
      if (this.chargeRules) rates = await this.chargeRules.enrich(rates, e);
      minPriceAllIn = allInPrice(Math.min(...prices), rates);
    }
    return {
      salesStartAt: e.salesStartAt,
      minPriceAllIn,
      soldOut: e.offers.length > 0 && e.offers.every((o) => o.remainingQuantity <= 0),
    };
  }

  async list(userId: string) {
    const rows = await this.prisma.wishlist.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: FAVORITES_LIMIT,
      select: { eventId: true, createdAt: true },
    });
    if (!rows.length) return { items: [] };
    const events = await this.prisma.event.findMany({
      where: { id: { in: rows.map((r) => r.eventId) } },
      select: EVENT_CARD,
    });
    const byId = new Map(events.map((e) => [e.id, e]));
    const visibles = rows
      .map((r) => ({ row: r, e: byId.get(r.eventId) }))
      .filter(({ e }) => e && e.status !== EventStatus.DRAFT && isPublicCatalogEvent(e.metadata));
    return {
      items: await Promise.all(
        visibles.map(async ({ row, e }) => ({
          eventId: e!.id,
          savedAt: row.createdAt,
          event: {
            id: e!.id,
            slug: e!.slug,
            title: e!.title,
            image: e!.image,
            artwork: liteArtworkOf(e!.artwork),
            startsAt: e!.startsAt,
            timezone: e!.timezone,
            status: e!.status,
            venue: e!.venue?.name ?? null,
            city: e!.venue?.city ?? null,
            ...(await this.decision(e!)),
          },
        }))
      ),
    };
  }

  async add(userId: string, eventId: string) {
    await this.assertSavable(eventId);
    const count = await this.prisma.wishlist.count({ where: { userId } });
    if (count >= FAVORITES_LIMIT) {
      const exists = await this.prisma.wishlist.findUnique({
        where: { userId_eventId: { userId, eventId } },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Tienes demasiados guardados. Quita alguno.');
    }
    await this.prisma.wishlist.upsert({
      where: { userId_eventId: { userId, eventId } },
      create: { userId, eventId },
      update: {},
    });
    return { ok: true, eventId, saved: true };
  }

  async remove(userId: string, eventId: string) {
    await this.prisma.wishlist.deleteMany({ where: { userId, eventId: String(eventId) } });
    return { ok: true, eventId, saved: false };
  }

  /**
   * Junta los guardados que el teléfono tenía sin cuenta con los de la cuenta. Ignora
   * los que no existen o no son públicos; nunca borra.
   */
  async merge(userId: string, eventIds: unknown) {
    if (!Array.isArray(eventIds)) throw new BadRequestException('eventIds debe ser una lista.');
    const ids = [
      ...new Set(eventIds.filter((x): x is string => typeof x === 'string' && x.length <= 64)),
    ].slice(0, FAVORITES_LIMIT);
    if (ids.length) {
      const events = await this.prisma.event.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, metadata: true },
      });
      const ok = events
        .filter((e) => e.status !== EventStatus.DRAFT && isPublicCatalogEvent(e.metadata))
        .map((e) => e.id);
      const have = await this.prisma.wishlist.count({ where: { userId } });
      const room = Math.max(0, FAVORITES_LIMIT - have);
      if (ok.length && room) {
        await this.prisma.wishlist.createMany({
          data: ok.slice(0, room).map((eventId) => ({ userId, eventId })),
          skipDuplicates: true,
        });
      }
    }
    return this.list(userId);
  }

  private async assertSavable(eventId: string) {
    if (typeof eventId !== 'string' || !eventId || eventId.length > 64) {
      throw new NotFoundException('Evento no encontrado');
    }
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { status: true, metadata: true },
    });
    if (!event || event.status === EventStatus.DRAFT || !isPublicCatalogEvent(event.metadata)) {
      throw new NotFoundException('Evento no encontrado');
    }
  }
}
