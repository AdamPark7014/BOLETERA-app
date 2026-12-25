import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { generateTicketCode } from '@boletera/crypto';
import { OrderStatus, Prisma, ResaleOfferStatus, ResaleStatus, SalesChannel } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import {
  ABSOLUTE_RESALE_MAX_PERCENT,
  DEFAULT_RESALE_FEE_PERCENT,
  MIN_RESALE_PRICE_PERCENT,
  maxPercentFromSettings,
} from '../../common/resale-limits';
import { WaitlistService } from '../waitlist/waitlist.service';
import { sameEmail } from '../../common/email-match';
import { accountEmail, currentHolderId, HOLDER_ORDER_SELECT } from '../../common/ticket-holder';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { resolveChargeRules } from '../../common/charges/compute-charges';
import { resaleSellerFee } from '../../common/charges/resale-cap';
import { assertNotSample } from '../../common/sample-event';

@Injectable()
export class ResaleService {
  private logger = new Logger(ResaleService.name);

  private readonly RESALE_FEE_PERCENT = DEFAULT_RESALE_FEE_PERCENT;
  private readonly MIN_RESALE_PRICE_PERCENT = MIN_RESALE_PRICE_PERCENT;
  /** Techo absoluto; el tope efectivo por org sale de settings.resaleMaxPercent (1.2). */
  private readonly MAX_RESALE_PRICE_PERCENT = ABSOLUTE_RESALE_MAX_PERCENT;

  constructor(
    private prisma: PrismaService,
    @Optional() private waitlist?: WaitlistService,
    @Optional() private chargeRules?: ChargeRulesService
  ) {}

  /**
   * Topes del servicio. `feePercent` es el 8% de respaldo:
   * el anuncio usa `Organization.resaleCommission` cuando tiene valor.
   * `maxPercent` aquí es el techo absoluto (2.0); cada org puede bajarlo.
   */
  limits() {
    return {
      minPercent: this.MIN_RESALE_PRICE_PERCENT,
      maxPercent: this.MAX_RESALE_PRICE_PERCENT,
      defaultMaxPercent: 1.2,
      feePercent: this.RESALE_FEE_PERCENT,
    };
  }

  /** Tasa del anuncio. Vacía, inválida o fuera de 0–1: el 8% del servicio. */
  listingFeeRate(resaleCommission: number | null | undefined): number {
    if (
      resaleCommission == null ||
      !Number.isFinite(resaleCommission) ||
      resaleCommission < 0 ||
      resaleCommission > 1
    ) {
      return this.RESALE_FEE_PERCENT;
    }
    return resaleCommission;
  }

  // ==================== CREATE RESALE LISTING ====================

  async createListing(data: {
    ticketId?: string;
    ticketCode?: string;
    askingPrice: number;
    currency?: string;
    sellerId: string;
    sellerEmail?: string;
    sellerName?: string;
  }) {
    // Auditoría 19-12-2026: `ticketCode`/`ticketId` iban tal cual a Prisma; un objeto
    // {"startsWith":…} servía de oráculo para adivinar códigos ajenos.
    for (const key of ['ticketId', 'ticketCode'] as const) {
      const v = data[key];
      if (v !== undefined && (typeof v !== 'string' || v.length === 0 || v.length > 64)) {
        throw new BadRequestException('Boleto inválido');
      }
    }
    if (!Number.isFinite(Number(data.askingPrice)) || Number(data.askingPrice) <= 0) {
      throw new BadRequestException('Precio inválido');
    }
    const ticketInclude = {
      offer: true,
      orderItem: { select: { order: { select: HOLDER_ORDER_SELECT } } },
      event: {
        include: {
          organization: { select: { resaleCommission: true, settings: true } },
        },
      },
    } as const;
    const ticket = data.ticketId
      ? await this.prisma.ticket.findUnique({
          where: { id: data.ticketId },
          include: ticketInclude,
        })
      : await this.prisma.ticket.findFirst({
          where: { code: data.ticketCode },
          include: ticketInclude,
        });

    if (!ticket) throw new NotFoundException('Boleto no encontrado');
    // Solo el titular actual publica: antes bastaba conocer el código de un boleto ajeno,
    // y quien ya lo había regalado lo seguía revendiendo (el dueño salía de la orden).
    const ownerId = await currentHolderId(
      this.prisma,
      ticket.id,
      ticket.orderItem?.order,
      ticket.buyerEmail
    );
    // Sin titular por cuenta (compra sin cuenta), vale el correo del portador solo si la cuenta lo tiene verificado.
    const byEmail =
      !ownerId &&
      sameEmail((await accountEmail(this.prisma, data.sellerId))?.verified, ticket.buyerEmail);
    if (ownerId !== data.sellerId && !byEmail) {
      throw new ForbiddenException('Solo el dueño del boleto puede publicarlo en reventa');
    }
    if (ticket.event.nonTransferable) {
      throw new BadRequestException('Este boleto es nominal y no se puede revender');
    }

    return this.createListingForTicket(ticket, {
      askingPrice: data.askingPrice,
      // La moneda del anuncio es la del boleto: con 'USD' por omisión los
      // anuncios de eventos en pesos quedaban en dólares.
      // Siempre la del boleto: con otra moneda el tope del 120 % se brincaba.
      currency: ticket.offer.currency ?? 'MXN',
      sellerId: data.sellerId,
      sellerName: data.sellerName ?? 'Seller',
    });
  }

  private async createListingForTicket(
    ticket: {
      id: string;
      status: string;
      orderItemId: string | null;
      offer: { id?: string; basePrice: unknown; currency?: string };
      event: {
        id: string;
        organizationId?: string;
        allowResale: boolean;
        esMuestra?: boolean;
        organization: { resaleCommission: number | null; settings: unknown };
      };
    },
    data: { askingPrice: number; currency: string; sellerId: string; sellerName: string }
  ) {
    // Un boleto de muestra no vale: ni se publica en reventa.
    assertNotSample(ticket.event, 'transfer');
    if (ticket.status !== 'SOLD') {
      throw new BadRequestException('Solo se puede revender un boleto vendido y sin usar');
    }
    if (!ticket.orderItemId)
      throw new BadRequestException('El boleto no tiene una compra asociada');
    if (!ticket.event.allowResale) {
      throw new BadRequestException('Este evento no permite reventa');
    }
    // Un boleto ofrecido en transferencia no puede estar a la vez en reventa.
    const pendingTransfer = await this.prisma.ticketTransfer.findFirst({
      where: { ticketId: ticket.id, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (pendingTransfer) {
      throw new ConflictException(
        'Este boleto tiene una transferencia pendiente; cancélala antes de revenderlo'
      );
    }

    // Validate price bounds (tope por organización: settings.resaleMaxPercent, omisión 1.2)
    const originalPrice = Number(ticket.offer.basePrice);
    const maxPercent = maxPercentFromSettings(ticket.event.organization.settings);
    const minPrice = originalPrice * this.MIN_RESALE_PRICE_PERCENT;
    const maxPrice = originalPrice * maxPercent;

    if (data.askingPrice < minPrice || data.askingPrice > maxPrice) {
      throw new BadRequestException(
        `El precio debe estar entre $${minPrice.toFixed(2)} y $${maxPrice.toFixed(2)}`
      );
    }

    // Comisión al vendedor: regla RESALE_SELLER_FEE (5 % con tope de $100 por omisión; common/charges). Solo una
    // tasa de reventa distinta de la vieja de fábrica (8 %) guardada en la organización la sustituye.
    const rules = resolveChargeRules(
      this.chargeRules
        ? await this.chargeRules.rulesFor(ticket.event.organizationId ?? null, ticket.event.id)
        : [],
      { organizationId: ticket.event.organizationId, eventId: ticket.event.id }
    );
    const orgRate = ticket.event.organization.resaleCommission;
    const legacyRate =
      orgRate != null && Math.abs(orgRate - DEFAULT_RESALE_FEE_PERCENT) > 1e-9
        ? this.listingFeeRate(orgRate)
        : null;
    const fee = new Decimal(
      legacyRate != null
        ? Math.round(data.askingPrice * legacyRate * 100) / 100
        : resaleSellerFee(data.askingPrice, rules)
    );
    const listing = await this.prisma.resaleListing.create({
      data: {
        ticketId: ticket.id,
        sellerId: data.sellerId,
        sellerName: data.sellerName,
        askingPrice: new Decimal(data.askingPrice),
        currency: data.currency as 'USD' | 'MXN' | 'EUR',
        fee,
        status: ResaleStatus.ACTIVE,
      },
    });

    // Solo si el boleto sigue vendido y sin usar: si en medio entró, se reembolsó o se
    // transfirió, el anuncio se retira y no se pone en venta.
    const moved = await this.prisma.ticket.updateMany({
      where: { id: ticket.id, status: 'SOLD' },
      data: { status: 'RESOLD', resalePrice: new Decimal(data.askingPrice) },
    });
    if (moved.count !== 1) {
      await this.prisma.resaleListing.update({
        where: { id: listing.id },
        data: { status: ResaleStatus.CANCELLED },
      });
      throw new ConflictException('El boleto cambió mientras lo publicabas. Revisa tus boletos.');
    }

    this.logger.log(`Resale listing created: ${listing.id} for ticket ${ticket.id}`);

    // Reventa al precio original: el primero de la lista de espera recibe el enlace.
    if (Math.abs(data.askingPrice - originalPrice) < 0.005 && this.waitlist) {
      void this.waitlist
        .offerNext(ticket.event.id, {
          ticketId: ticket.id,
          offerId: ticket.offer.id,
          facePrice: originalPrice,
          source: 'resale-face',
        })
        .catch((err) => this.logger.warn(`Waitlist offer after face resale: ${err}`));
    }

    return listing;
  }

  // ==================== MAKE OFFER ====================

  async makeOffer(data: {
    listingId: string;
    offerPrice: number;
    buyerId: string;
    buyerEmail: string;
  }) {
    const listing = await this.prisma.resaleListing.findUnique({
      where: { id: data.listingId },
    });

    if (!listing) throw new NotFoundException('Anuncio no encontrado');
    if (listing.status !== ResaleStatus.ACTIVE) {
      throw new ConflictException('El anuncio ya no está activo');
    }

    if (listing.sellerId === data.buyerId) {
      throw new BadRequestException('No puedes ofertar por tu propio boleto');
    }

    if (data.offerPrice > Number(listing.askingPrice)) {
      throw new BadRequestException('La oferta no puede superar el precio pedido');
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hour expiration

    const offer = await this.prisma.resaleOffer.create({
      data: {
        listingId: data.listingId,
        buyerId: data.buyerId,
        buyerEmail: data.buyerEmail,
        offerPrice: new Decimal(data.offerPrice),
        status: ResaleOfferStatus.PENDING,
        expiresAt,
      },
    });

    this.logger.log(`Resale offer created: ${offer.id} for listing ${data.listingId}`);

    return offer;
  }

  // ==================== ACCEPT OFFER ====================

  async acceptOffer(offerId: string, userId: string) {
    const offer = await this.prisma.resaleOffer.findUnique({
      where: { id: offerId },
      include: { listing: { include: { ticket: { include: { event: true } } } } },
    });

    if (!offer) throw new NotFoundException('Oferta no encontrada');
    // Solo el vendedor acepta: antes cualquiera con sesión aceptaba su propia
    // oferta de $1 por un boleto ajeno.
    if (offer.listing.sellerId !== userId) {
      throw new ForbiddenException('Solo quien vende puede aceptar la oferta');
    }
    if (offer.status !== ResaleOfferStatus.PENDING) {
      throw new BadRequestException('La oferta ya no está pendiente');
    }
    if (offer.listing.status !== ResaleStatus.ACTIVE) {
      throw new ConflictException('El anuncio ya no está activo');
    }
    // Auditoría 19-12-2026: aceptar una oferta entregaba el boleto y creaba una orden
    // COMPLETED sin cobrarle nada al comprador. Ninguna app lo usa; queda cerrado hasta
    // que la oferta aceptada pase por el cobro de la compra de reventa.
    if (process.env.RESALE_OFFERS_ENABLED !== '1') {
      throw new ForbiddenException(
        'Las ofertas todavía no se pueden aceptar. El comprador puede comprar al precio publicado.'
      );
    }

    return await this.prisma.$transaction(async (tx) => {
      // Update offer status
      await tx.resaleOffer.update({
        where: { id: offerId },
        data: { status: ResaleOfferStatus.ACCEPTED, respondedAt: new Date() },
      });

      // Update listing
      await tx.resaleListing.update({
        where: { id: offer.listingId },
        data: { status: ResaleStatus.SOLD, soldAt: new Date() },
      });

      // Transfer ticket to buyer
      const transferTicket = await tx.ticket.update({
        where: { id: offer.listing.ticketId },
        data: {
          status: 'SOLD',
          buyerName: undefined,
          buyerEmail: offer.buyerEmail,
          // El QR que el vendedor ya tiene deja de valer (como en transferencia).
          code: generateTicketCode(),
          keyEpoch: { increment: 1 },
        },
      });

      // Orden propia del comprador: sin mover el boleto a ella, el titular seguía siendo quien vendió.
      const resaleOrder = await tx.order.create({
        data: {
          publicId: `RESALE-${Date.now().toString(36).toUpperCase()}`,
          organizationId: offer.listing.ticket.event.organizationId,
          eventId: offer.listing.ticket.eventId,
          userId: offer.buyerId,
          buyerEmail: offer.buyerEmail,
          buyerName: 'Resale Buyer',
          status: 'COMPLETED',
          channel: SalesChannel.RESALE,
          subtotal: offer.offerPrice,
          fees: offer.listing.fee,
          discountAmount: new Decimal(0),
          taxAmount: new Decimal(0),
          totalAmount: offer.offerPrice.plus(offer.listing.fee),
          commissionAmount: offer.listing.fee,
          currency: offer.listing.currency,
          completedAt: new Date(),
          expiresAt: new Date(),
          items: {
            create: {
              offerId: transferTicket.offerId,
              quantity: 1,
              unitPrice: offer.offerPrice,
              unitFees: offer.listing.fee,
              subtotal: offer.offerPrice.plus(offer.listing.fee),
            },
          },
        },
        include: { items: true },
      });
      await tx.ticket.update({
        where: { id: transferTicket.id },
        data: { orderItemId: resaleOrder.items?.[0]?.id },
      });

      this.logger.log(
        `Resale offer accepted: ${offerId}, ticket transferred to ${offer.buyerEmail}`
      );

      // Responde a quien vende: el código nuevo es solo del comprador.
      return { resaleOrder, transferTicket: { ...transferTicket, code: null, transferred: true } };
    });
  }

  // ==================== REJECT OFFER ====================

  async rejectOffer(offerId: string, userId: string) {
    const existing = await this.prisma.resaleOffer.findUnique({
      where: { id: offerId },
      include: { listing: { select: { sellerId: true } } },
    });
    if (!existing) throw new NotFoundException('Oferta no encontrada');
    if (existing.listing.sellerId !== userId) {
      throw new ForbiddenException('Solo quien vende puede rechazar la oferta');
    }
    const offer = await this.prisma.resaleOffer.update({
      where: { id: offerId },
      data: {
        status: ResaleOfferStatus.REJECTED,
        respondedAt: new Date(),
      },
    });

    this.logger.log(`Resale offer rejected: ${offerId}`);

    return offer;
  }

  // ==================== CANCEL LISTING ====================

  async cancelListing(listingId: string, userId: string) {
    const listing = await this.prisma.resaleListing.findUnique({
      where: { id: listingId },
    });

    if (!listing) throw new NotFoundException('Anuncio no encontrado');
    if (listing.sellerId !== userId) {
      throw new ForbiddenException('Solo quien vende puede cancelar el anuncio');
    }
    if (listing.status !== ResaleStatus.ACTIVE) {
      throw new ConflictException('El anuncio ya no está activo');
    }

    // Serializable, igual que el inicio de compra: retirarlo mientras alguien paga le cobraba un boleto que ya no
    // se le iba a entregar, y retirarlo justo al venderse dejaba «cancelado» un anuncio ya vendido.
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const paying = await tx.resaleCheckout.count({
            where: { listingId, status: OrderStatus.PENDING, expiresAt: { gt: new Date() } },
          });
          if (paying > 0) {
            throw new ConflictException(
              'Alguien está pagando este boleto. Si no termina en unos minutos, podrás retirarlo.'
            );
          }
          const cancelled = await tx.resaleListing.updateMany({
            where: { id: listingId, status: ResaleStatus.ACTIVE },
            data: { status: ResaleStatus.CANCELLED },
          });
          if (cancelled.count !== 1) throw new ConflictException('El anuncio ya no está activo');
          await tx.ticket.update({
            where: { id: listing.ticketId },
            data: { status: 'SOLD', resalePrice: null },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('El anuncio cambió en este momento. Inténtalo de nuevo.');
      }
      throw error;
    }

    this.logger.log(`Resale listing cancelled: ${listingId}`);

    return listing;
  }

  // ==================== LIST ACTIVE LISTINGS ====================

  async listActiveListings(params: {
    eventId?: string;
    offerId?: string;
    limit?: number;
    offset?: number;
  }) {
    // Solo boletos de funciones por venir: la lista ofrecía «Comprar» un boleto de una función ya pasada
    // (auditoría de procesos, 20-12-2026).
    const where: any = {
      status: ResaleStatus.ACTIVE,
      ticket: { event: { startsAt: { gt: new Date() } } },
    };

    if (params.eventId) {
      where.ticket = { ...where.ticket, eventId: params.eventId };
    }

    if (params.offerId) {
      where.ticket = { ...where.ticket, offerId: params.offerId };
    }

    // Auditoría 19-12-2026: la lista es pública y devolvía el boleto entero (código que
    // abre la puerta, correo y nombre del dueño), la metadata del evento y los correos de
    // quienes ofertaron. Ahora solo lo que un comprador necesita ver.
    const take = Math.min(Math.max(Number(params.limit) || 50, 1), 100);
    const skip = Math.min(Math.max(Number(params.offset) || 0, 0), 10_000);
    const listings = await this.prisma.resaleListing.findMany({
      where,
      select: {
        id: true,
        askingPrice: true,
        currency: true,
        fee: true,
        status: true,
        listedAt: true,
        sellerName: true,
        ticket: {
          select: {
            id: true,
            section: true,
            row: true,
            seatNumber: true,
            eventId: true,
            offerId: true,
            offer: {
              select: { id: true, name: true, zone: true, basePrice: true, currency: true },
            },
            event: {
              select: {
                id: true,
                title: true,
                slug: true,
                startsAt: true,
                timezone: true,
                image: true,
                venue: { select: { name: true, city: true } },
              },
            },
          },
        },
        _count: { select: { offers: { where: { status: ResaleOfferStatus.PENDING } } } },
      },
      orderBy: { listedAt: 'desc' },
      take,
      skip,
    });

    return listings.map((listing) => ({
      ...listing,
      priceComparison: {
        originalPrice: Number(listing.ticket.offer.basePrice),
        resalePrice: Number(listing.askingPrice),
        markup: (
          (Number(listing.askingPrice) / Number(listing.ticket.offer.basePrice)) * 100 -
          100
        ).toFixed(1),
      },
      pendingOffers: listing._count.offers,
    }));
  }

  // ==================== MARKETPLACE STATS ====================

  async getMarketplaceStats(eventId: string) {
    const [activeListings, soldListings, totalVolume, avgPrice, priceRange] = await Promise.all([
      this.prisma.resaleListing.count({
        where: {
          status: ResaleStatus.ACTIVE,
          ticket: { eventId },
        },
      }),
      this.prisma.resaleListing.count({
        where: {
          status: ResaleStatus.SOLD,
          ticket: { eventId },
        },
      }),
      this.getResaleVolume(eventId),
      this.getAverageResalePrice(eventId),
      this.getPriceRange(eventId),
    ]);

    return {
      eventId,
      activeListings,
      soldListings,
      totalVolume,
      avgResalePrice: avgPrice,
      priceRange,
      markup: {
        min: ((priceRange.min / priceRange.original) * 100 - 100).toFixed(1),
        max: ((priceRange.max / priceRange.original) * 100 - 100).toFixed(1),
        avg: ((avgPrice / priceRange.original) * 100 - 100).toFixed(1),
      },
    };
  }

  // ==================== ANTI-SCALPING CHECKS ====================

  async performAntiScalpingCheck(ticketId: string): Promise<{
    allowed: boolean;
    reason?: string;
    maxPrice?: number;
  }> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { offer: true, event: true },
    });

    if (!ticket) throw new NotFoundException('Boleto no encontrado');

    const originalPrice = Number(ticket.offer.basePrice);
    const maxAllowedPrice = originalPrice * this.MAX_RESALE_PRICE_PERCENT;

    // Check if event has transfer restrictions
    if (ticket.event.nonTransferable) {
      return {
        allowed: false,
        reason: 'This ticket is non-transferable',
      };
    }

    // Check cooldown period (can't resell within 24 hours of purchase)
    const purchaseTime = ticket.createdAt;
    const hoursSincePurchase = (Date.now() - purchaseTime.getTime()) / (1000 * 60 * 60);

    if (hoursSincePurchase < 24) {
      return {
        allowed: false,
        reason: `Cannot resell within 24 hours of purchase. Hours remaining: ${(24 - hoursSincePurchase).toFixed(1)}`,
      };
    }

    return {
      allowed: true,
      maxPrice: maxAllowedPrice,
    };
  }

  // ==================== HELPER METHODS ====================

  private async getResaleVolume(eventId: string): Promise<number> {
    const sold = await this.prisma.resaleListing.findMany({
      where: {
        status: ResaleStatus.SOLD,
        ticket: { eventId },
      },
      select: { askingPrice: true },
    });

    return sold.reduce((sum, listing) => sum + Number(listing.askingPrice), 0);
  }

  private async getAverageResalePrice(eventId: string): Promise<number> {
    const result = await this.prisma.resaleListing.aggregate({
      _avg: { askingPrice: true },
      where: {
        ticket: { eventId },
      },
    });

    return Number(result._avg.askingPrice) || 0;
  }

  private async getPriceRange(eventId: string): Promise<{
    min: number;
    max: number;
    original: number;
  }> {
    const [resale, original] = await Promise.all([
      this.prisma.resaleListing.aggregate({
        _min: { askingPrice: true },
        _max: { askingPrice: true },
        where: { ticket: { eventId } },
      }),
      this.prisma.ticket.aggregate({
        _avg: { originalPrice: true },
        where: { eventId },
      }),
    ]);

    return {
      min: Number(resale._min.askingPrice) || 0,
      max: Number(resale._max.askingPrice) || 0,
      original: Number(original._avg.originalPrice) || 0,
    };
  }
}
