import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { AuditService } from '../../common/audit.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import type { ChargeLine } from '../../common/charges/charge-types';
import {
  heldCeiling,
  heldQuotes,
  type HeldCeiling,
  type HeldQuote,
} from '../../common/charges/held-quote';
import { dynamicPrice } from '../../common/dynamic-price';
import { methodPriceRules, methodUnitPrice } from '../../common/method-price';
import {
  chargesFor,
  mergeRateSettings,
  priceBreakdown,
  ratesFromSettings,
  type OrgPricingRates,
  type RatePatch,
} from '../../common/pricing-rates';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';
import { promotionDiscount } from '../campaign-execution/loyalty';
import { apartadoEsDelComprador, type Comprador } from '../orders/hold-claim';
import { PrismaService } from '../prisma/prisma.service';

type LoyaltyPreview = NonNullable<Awaited<ReturnType<CampaignExecutionService['loyaltyPreview']>>>;

interface PricingContext {
  eventId: string;
  offerId: string;
  quantity: number;
  timestamp?: Date;
  customerSegment?: 'EARLY_BUYER' | 'REGULAR' | 'VVIP';
  promotionCode?: string;
  /** La promoción de ese código como quedaría, sin estar guardada (ensayo del cobro con lealtad). */
  promotion?: Prisma.PromotionGetPayload<object> | LoyaltyPreview;
  /** Cortesía: no meter la lealtad en el mismo lugar del código. */
  skipLoyalty?: boolean;
  /** Canal de la venta: en taquilla el comprador no paga cargo por servicio (regla por canal). */
  channel?: string;
  paymentMethod?: string;
  installments?: number;
  /** Fotos del precio guardadas en los apartados de esta zona: piden el tope con la forma de pago elegida. */
  held?: HeldQuote[];
}

export interface PricingResult {
  /** Tope por lo cotizado al apartar. Solo viene si se pasó `held`. */
  ceiling?: HeldCeiling;
  basePrice: Decimal;
  dynamicMultiplier: number;
  adjustedPrice: Decimal;
  discount: Decimal;
  subtotal: Decimal;
  fees: Decimal;
  taxes: Decimal;
  total: Decimal;
  /** Desglose por concepto de la calculadora única (boleto, cargos, quién paga, IVA). */
  lines?: ChargeLine[];
  breakdown: {
    reason: string;
    appliedRules: string[];
  };
}

@Injectable()
export class PricingService {
  private logger = new Logger(PricingService.name);

  private readonly PRICE_RULES = {
    EARLY_BIRD: 0.85, // 15% discount
    REGULAR: 1.0,
    VVIP: 1.25, // 25% markup
  };

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private campaigns: CampaignExecutionService,
    @Optional() private chargeRules?: ChargeRulesService
  ) {}

  /** Tasas efectivas de la organización. Sin fila, las del entorno. */
  async readOrgRates(organizationId: string | null) {
    if (!organizationId) return ratesView(null);
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return ratesView(org.settings);
  }

  /**
   * Guarda en `Organization.settings` solo las tasas que llegan.
   * No toca plazos, PIN, comisiones ni el cargo de reventa.
   */
  async saveOrgRates(organizationId: string, body: RatePatch, actorId?: string) {
    const patch: RatePatch = {};
    if (body.serviceFeeRate !== undefined) {
      patch.serviceFeeRate = requireRate(body.serviceFeeRate, 'Cargo por servicio');
    }
    if (body.taxRate !== undefined) {
      patch.taxRate = requireRate(body.taxRate, 'IVA');
    }
    if (patch.serviceFeeRate === undefined && patch.taxRate === undefined) {
      throw new BadRequestException('No hay tasas que guardar');
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const settings = mergeRateSettings(org.settings, patch);
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: settings as Prisma.InputJsonValue },
    });
    await this.audit.log({
      action: 'PRICING_RATES_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      organizationId,
      userId: actorId,
      metadata: patch as Record<string, unknown>,
    });
    return ratesView(settings);
  }

  /** Tipos de comprador del evento (Niño, INAPAM…), en el orden del evento. */
  async buyerTypeRules(eventId: string) {
    return this.prisma.eventBuyerType.findMany({
      where: { eventId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  /** ¿Alguna de estas zonas puede cobrar distinto por transferencia o efectivo? */
  async hasMethodPrices(eventId: string, offerIds: string[], methods: string[]): Promise<boolean> {
    const [event, offers] = await Promise.all([
      this.prisma.event.findUnique({
        where: { id: eventId },
        select: { transferPercentOff: true, cashPercentOff: true },
      }),
      this.prisma.offer.findMany({
        where: { eventId, id: { in: offerIds } },
        select: { basePrice: true, transferPrice: true, cashPrice: true },
      }),
    ]);
    if (!event) return false;
    return offers.some((offer) => {
      const base = Number(offer.basePrice);
      const rules = methodPriceRules(event, offer);
      return methods.some((method) => methodUnitPrice(base, method, rules) !== base);
    });
  }

  /**
   * Lo guardado al apartar, por partida. Solo apartados vivos de este evento y esa zona, de quien pregunta y tantos como boletos se
   * cotizan. Uno ajeno, vencido o inexistente da lo mismo: se cotiza el precio de hoy, sin decir que ese apartado existe.
   */
  async heldForQuote<T extends { offerId: string; quantity: number; holdIds?: string[] }>(
    eventId: string,
    items: T[],
    buyer: Comprador
  ): Promise<Map<T, HeldQuote[] | undefined>> {
    const idsOf = (item: T) =>
      Array.isArray(item.holdIds)
        ? [...new Set(item.holdIds.filter((id) => typeof id === 'string'))].slice(0, 100)
        : [];
    const ids = items.flatMap(idsOf);
    if (!ids.length || !(buyer.userId || buyer.sessionId)) return new Map();
    const rows = await this.prisma.seatHold.findMany({
      where: { id: { in: ids }, eventId, status: 'ACTIVE', expiresAt: { gt: new Date() } },
      select: {
        id: true,
        offerId: true,
        createdAt: true,
        quote: true,
        sessionId: true,
        userId: true,
        cashierId: true,
      },
    });
    const own = rows.filter(
      (row) => !!(row.sessionId || row.userId) && apartadoEsDelComprador(row, buyer)
    );
    const byId = new Map(own.map((row) => [row.id, row]));
    return new Map(
      items.map((item) => {
        const holds = idsOf(item)
          .flatMap((id) => byId.get(id) ?? [])
          .filter((row) => row.offerId === item.offerId);
        return [item, holds.length === item.quantity ? heldQuotes(holds) : undefined];
      })
    );
  }

  // ==================== CALCULATE PRICING ====================

  async calculatePrice(ctx: PricingContext): Promise<PricingResult> {
    const [event, offer] = await Promise.all([
      this.prisma.event.findUnique({
        where: { id: ctx.eventId },
        include: { organization: { select: { settings: true, commissionRate: true } } },
      }),
      this.prisma.offer.findUnique({ where: { id: ctx.offerId } }),
    ]);

    if (!event || !offer) {
      throw new BadRequestException('Event or offer not found');
    }

    const appliedRules: string[] = [];
    let dynamicMultiplier = 1.0;
    // Tarjeta paga el precio normal; transferencia y efectivo pueden pagar menos (common/method-price.ts).
    const basePrice = methodUnitPrice(
      Number(offer.basePrice),
      ctx.paymentMethod,
      methodPriceRules(event, offer)
    );

    // Precio dinámico por demanda y por fecha (common/dynamic-price.ts): solo si el evento lo tiene activo.
    const now = ctx.timestamp ?? new Date();
    const dynamic = await dynamicPrice(this.prisma, event, offer, now);
    dynamicMultiplier *= dynamic.multiplier;
    appliedRules.push(...dynamic.notes);

    // 4. Apply customer segment pricing
    const segmentKey =
      ctx.customerSegment === 'EARLY_BUYER' ? 'EARLY_BIRD' : ctx.customerSegment || 'REGULAR';
    const segmentMultiplier =
      this.PRICE_RULES[segmentKey as keyof typeof this.PRICE_RULES] ?? this.PRICE_RULES.REGULAR;
    if (segmentMultiplier !== 1.0) {
      dynamicMultiplier *= segmentMultiplier;
      appliedRules.push(`Customer segment: ${ctx.customerSegment || 'REGULAR'}`);
    }

    // 5. Apply promotion/discount. La lealtad entra aquí, con el mismo código.
    let promotionCode = ctx.promotionCode?.trim() || '';
    if (!promotionCode && !ctx.skipLoyalty) {
      promotionCode = (await this.campaigns.loyaltyChargeCode(ctx.eventId)) ?? '';
    }
    let discountFor = (_gross: number) => 0;
    const gross = basePrice * dynamicMultiplier * ctx.quantity;
    if (promotionCode) {
      const promotion =
        ctx.promotion?.code === promotionCode
          ? ctx.promotion
          : await this.prisma.promotion.findUnique({ where: { code: promotionCode } });
      // La campaña manda (20-12-2026): pausada, terminada, sin publicar o de otro evento no descuenta.
      const gate = await this.campaigns.gatePromotionCode(ctx.eventId, promotionCode);
      if (!gate.blocked && gate.presale && !promotion) {
        const presale = {
          type: gate.presale.discountType === 'percentage' ? 'PERCENTAGE' : 'FIXED_AMOUNT',
          value: gate.presale.discountValue,
        };
        discountFor = (amount) => this.calculateDiscount(presale, amount);
        appliedRules.push(`Presale ${promotionCode}: -${discountFor(gross).toFixed(2)}`);
      }

      // Un código solo vale en eventos de la organización que lo creó y desde su monto
      // mínimo. Antes el código de un promotor descontaba los boletos de otro (auditoría 19-12-2026).
      if (
        promotion &&
        !gate.blocked &&
        promotion.organizationId === event.organizationId &&
        this.isPromotionValid(promotion)
      ) {
        const minimum = Number(promotion.minOrderAmount ?? 0);
        discountFor = (amount) =>
          amount >= minimum ? this.calculateDiscount(promotion, amount) : 0;
        if (gross >= minimum) {
          appliedRules.push(`Promotion ${promotionCode}: -${discountFor(gross).toFixed(2)}`);
        }
      }
    }
    const discountAmount = discountFor(gross);

    // 6. Precio final con la calculadora única de cobros (common/charges): la misma del catálogo y la ficha.
    // Descuento solo sobre el boleto; cargo por servicio con mínimo y máximo; IVA sobre el cargo y, si el evento
    // es gravado, sobre el boleto. El canal decide (taquilla sin cargo al comprador).
    const unitAdjusted = basePrice * dynamicMultiplier;
    const adjustedPrice = new Decimal(unitAdjusted);
    let rates: OrgPricingRates = {
      ...ratesFromSettings(event.organization.settings),
      promoterCommissionRate: Number(event.organization.commissionRate ?? 0),
    };
    if (this.chargeRules) rates = await this.chargeRules.enrich(rates, event);
    const charges = chargesFor(unitAdjusted, rates, {
      offerId: offer.id,
      channel: ctx.channel ?? 'WEB',
      paymentMethod: ctx.paymentMethod,
      installments: ctx.installments,
      quantity: ctx.quantity,
      discount: discountAmount,
      at: now,
    });
    const subtotal = new Decimal(charges.subtotal);
    const fees = new Decimal(charges.fees);
    const taxes = new Decimal(charges.taxes);
    const total = new Decimal(charges.total);

    this.logger.log(
      `Price calculated for event ${ctx.eventId}: ${total.toFixed(2)} (multiplier: ${dynamicMultiplier.toFixed(2)})`
    );

    const ceiling = ctx.held?.length
      ? heldCeiling(
          ctx.held,
          {
            offerId: offer.id,
            channel: ctx.channel ?? 'WEB',
            paymentMethod: ctx.paymentMethod,
            installments: ctx.installments,
          },
          discountFor
        )
      : undefined;

    return {
      ...(ceiling ? { ceiling } : {}),
      basePrice: new Decimal(basePrice),
      dynamicMultiplier,
      adjustedPrice,
      discount: new Decimal(discountAmount),
      subtotal,
      fees,
      taxes,
      total,
      lines: charges.lines,
      breakdown: {
        reason: 'Dynamic pricing applied',
        appliedRules,
      },
    };
  }

  // ==================== DISCOUNT CALCULATION ====================

  private calculateDiscount(
    promotion: { type: string; value: unknown; maxDiscount?: unknown },
    subtotal: number
  ): number {
    return promotionDiscount(
      promotion.type,
      Number(promotion.value),
      subtotal,
      promotion.maxDiscount != null ? Number(promotion.maxDiscount) : null
    );
  }

  // ==================== PROMOTION VALIDATION ====================

  private isPromotionValid(promotion: any): boolean {
    const now = new Date();
    if (promotion.startDate > now || promotion.endDate < now) return false;
    // null = sin límite; 0 = ningún uso (20-12-2026).
    if (promotion.usageLimit != null && promotion.usageCount >= promotion.usageLimit) return false;
    return true;
  }

  // Las recomendaciones de precio, su cola de aprobación y el historial viven en
  // `pricing-recommendations.service.ts` (motor en `recommendation-engine.ts`).

  // ==================== ESTIMATE REVENUE ====================

  async estimateEventRevenue(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { offers: true },
    });

    if (!event) throw new BadRequestException('Event not found');

    let totalRevenue = 0;
    let soldTickets = 0;

    for (const offer of event.offers) {
      const sold = await this.prisma.ticket.count({
        where: {
          eventId,
          offerId: offer.id,
          status: { in: ['SOLD', 'USED'] },
        },
      });

      const revenue = sold * Number(offer.basePrice);
      totalRevenue += revenue;
      soldTickets += sold;
    }

    const commission = event.organizationId
      ? await this.calculateCommission(event.organizationId, totalRevenue)
      : 0;

    return {
      eventId,
      title: event.title,
      totalCapacity: event.totalCapacity,
      soldTickets,
      occupancyPercent: ((soldTickets / event.totalCapacity) * 100).toFixed(2),
      grossRevenue: totalRevenue,
      commission,
      netRevenue: totalRevenue - commission,
      currency: event.currency,
    };
  }

  // ==================== CALCULATE COMMISSION ====================

  private async calculateCommission(organizationId: string, revenue: number): Promise<number> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) return 0;
    return revenue * org.commissionRate;
  }
}

function ratesView(settings: unknown) {
  const rates = ratesFromSettings(settings);
  return {
    serviceFeeRate: rates.serviceFeeRate,
    taxRate: rates.taxRate,
    serviceFeeSaved: rates.serviceFeeSaved,
    taxSaved: rates.taxSaved,
    example: priceBreakdown(1000, rates),
  };
}

function requireRate(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new BadRequestException(`${label} tiene que ser una tasa entre 0 y 1`);
  }
  return Number(value.toFixed(4));
}
