import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  MARKUP_ALERT_PERCENT,
  clampListLimit,
  compareByMarkup,
  markupPercent,
  parseStatusFilter,
  totalsOf,
  type ListingFact,
  type ResaleListingStatus,
} from './resale-listings.rules';

/** Tope de anuncios que se agregan por consulta: más allá se avisa con `truncated`, no se calla. */
export const RESALE_LISTINGS_MAX_ROWS = 20_000;

/**
 * Reventa del panel (21-12-2026). Solo lectura y solo de la organización de la petición: el endpoint público
 * `GET /resale/listings` trae únicamente anuncios activos de funciones por venir y de todas las organizaciones,
 * y no sirve para controlar sobreprecio ni ver lo vendido o cancelado.
 */
@Injectable()
export class ResaleListingsService {
  constructor(private prisma: PrismaService) {}

  async list(orgId: string, query: { status?: string; limit?: string }) {
    const status = parseStatusFilter(query.status);
    const limit = clampListLimit(query.limit);

    const found = await this.prisma.resaleListing.findMany({
      where: { ticket: { event: { organizationId: orgId } } },
      select: {
        id: true,
        status: true,
        askingPrice: true,
        currency: true,
        listedAt: true,
        soldAt: true,
        _count: { select: { offers: true } },
        ticket: {
          select: {
            section: true,
            row: true,
            seatNumber: true,
            offer: { select: { name: true, zone: true, basePrice: true } },
            event: { select: { id: true, title: true, startsAt: true } },
          },
        },
      },
      orderBy: { listedAt: 'desc' },
      take: RESALE_LISTINGS_MAX_ROWS + 1,
    });
    const truncated = found.length > RESALE_LISTINGS_MAX_ROWS;
    const all = truncated ? found.slice(0, RESALE_LISTINGS_MAX_ROWS) : found;

    const facts: ListingFact[] = all.map((l) => ({
      status: l.status as ResaleListingStatus,
      asking: Number(l.askingPrice),
      original: Number(l.ticket.offer.basePrice),
      offers: l._count.offers,
    }));
    const totals = totalsOf(facts);

    const rows = all
      .map((l) => {
        const asking = Number(l.askingPrice);
        const original = Number(l.ticket.offer.basePrice);
        return {
          id: l.id,
          status: l.status as ResaleListingStatus,
          askingPrice: asking,
          originalPrice: original > 0 ? original : null,
          markupPercent: markupPercent(asking, original),
          currency: String(l.currency),
          offers: l._count.offers,
          listedAt: l.listedAt,
          soldAt: l.soldAt,
          event: {
            id: l.ticket.event.id,
            title: l.ticket.event.title,
            startsAt: l.ticket.event.startsAt,
          },
          zone: l.ticket.offer.zone || l.ticket.offer.name,
          section: l.ticket.section,
          row: l.ticket.row,
          seat: l.ticket.seatNumber,
        };
      })
      .filter((r) => status === 'ALL' || r.status === status)
      .sort((a, b) =>
        compareByMarkup(
          { markup: a.markupPercent, listedAt: a.listedAt },
          { markup: b.markupPercent, listedAt: b.listedAt }
        )
      );

    return {
      thresholdPercent: MARKUP_ALERT_PERCENT,
      totals: {
        listed: totals.listed,
        active: totals.byStatus.ACTIVE,
        sold: totals.byStatus.SOLD,
        cancelled: totals.byStatus.CANCELLED,
        expired: totals.byStatus.EXPIRED,
        delisted: totals.byStatus.DELISTED,
        highMarkup: totals.highMarkup,
        offersReceived: totals.offersReceived,
      },
      matching: rows.length,
      truncated,
      rows: rows.slice(0, limit),
    };
  }
}
