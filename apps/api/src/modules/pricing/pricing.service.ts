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
import { PrismaService } from '../prisma/prisma.service';
import { APPLIED_REASON_PREFIX } from './pricing-recommendations.service';

interface PricingContext {
  eventId: string;
  offerId: string;
  quantity: number;
  timestamp?: Date;
  customerSegment?: 'EARLY_BUYER' | 'REGULAR' | 'VVIP';
  promotionCode?: string;
  /** Cortesía: no meter la lealtad en el mismo lugar del código. */
  skipLoyalty?: boolean;
  /** Canal de la venta: en taquilla el comprador no paga cargo por servicio (regla por canal). */
  channel?: string;
  paymentMethod?: string;
  installments?: number;
}

export interface PricingResult {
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
    SURGE_MODERATE: 1.15, // 70-80% sold
    SURGE_HIGH: 1.3, // 80-90% sold
    SURGE_EXTREME: 1.5, // 90%+ sold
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

    // 1. Calculate occupancy rate
    const soldCount = await this.prisma.ticket.count({
      where: {
        eventId: ctx.eventId,
        offerId: ctx.offerId,
        status: { in: ['SOLD', 'USED'] },
      },
    });

    const occupancyRate = soldCount / offer.totalQuantity;
    appliedRules.push(`Occupancy: ${(occupancyRate * 100).toFixed(1)}%`);

    // Precio dinámico del checkout: solo si el evento lo tiene activo y la
    // oferta no trae ya una recomendación aplicada vigente (ver abajo).
    const now = ctx.timestamp ?? new Date();
    const dynamicOn =
      event.enableDynamic && !(await this.hasActiveAppliedRecommendation(offer, now));
    if (event.enableDynamic && !dynamicOn) {
      appliedRules.push('Applied recommendation in force: base price charged as is');
    }

    // 2. Apply dynamic pricing based on occupancy (if enabled)
    if (dynamicOn) {
      const surge = this.calculateSurgePricing(occupancyRate);
      if (surge.multiplier !== 1.0) {
        dynamicMultiplier *= surge.multiplier;
        appliedRules.push(`Surge pricing: ${surge.reason}`);
      }
    }

    // 3. Precio por cercanía de la fecha.
    //
    // Va DENTRO de `enableDynamic`, igual que el surge. Antes se aplicaba
    // siempre: un evento con el precio dinámico explícitamente desactivado veía
    // su precio moverse con el calendario, en silencio y sin que el promotor lo
    // hubiera pedido. Peor: rompía la promesa del catálogo, porque el «desde»
    // anunciado dejaba de ser el que se cobraba en el checkout — que es
    // exactamente la práctica que la ley obliga a evitar.
    if (dynamicOn) {
      const daysUntilEvent = (event.startsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
      const timeMultiplier = this.calculateTimeMultiplier(daysUntilEvent);
      if (timeMultiplier !== 1.0) {
        dynamicMultiplier *= timeMultiplier;
        appliedRules.push(`Time-based pricing: ${daysUntilEvent.toFixed(0)} days until event`);
      }
    }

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
    let discountAmount = 0;
    const gross = basePrice * dynamicMultiplier * ctx.quantity;
    if (promotionCode) {
      const promotion = await this.prisma.promotion.findUnique({
        where: { code: promotionCode },
      });
      // La campaña manda (20-12-2026): pausada, terminada, sin publicar o de otro evento no descuenta.
      const gate = await this.campaigns.gatePromotionCode(ctx.eventId, promotionCode);
      if (!gate.blocked && gate.presale && !promotion) {
        discountAmount = this.calculateDiscount(
          {
            type: gate.presale.discountType === 'percentage' ? 'PERCENTAGE' : 'FIXED_AMOUNT',
            value: gate.presale.discountValue,
          },
          gross
        );
        appliedRules.push(`Presale ${promotionCode}: -${discountAmount.toFixed(2)}`);
      }

      // Un código solo vale en eventos de la organización que lo creó y desde su monto
      // mínimo. Antes el código de un promotor descontaba los boletos de otro (auditoría 19-12-2026).
      if (
        promotion &&
        !gate.blocked &&
        promotion.organizationId === event.organizationId &&
        gross >= Number(promotion.minOrderAmount ?? 0) &&
        this.isPromotionValid(promotion)
      ) {
        discountAmount = this.calculateDiscount(promotion, gross);
        appliedRules.push(`Promotion ${promotionCode}: -${discountAmount.toFixed(2)}`);
      }
    }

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

    return {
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

  // ==================== RECOMENDACIÓN APLICADA VIGENTE ====================

  /**
   * Evita el doble ajuste de precio.
   *
   * Cuando una recomendación se aplica (`pricing-recommendations.service.ts`),
   * el ajuste por demanda y por tiempo YA quedó escrito en `Offer.basePrice` y
   * se deja una fila `DynamicPrice` con `reason` que empieza con
   * `applied_recommendation|`. Si el checkout volviera a multiplicar ese precio
   * por el surge y por la cercanía de la fecha, el comprador pagaría el mismo
   * ajuste dos veces.
   *
   * Regla conservadora: la recomendación está «vigente» cuando
   *   1. es la última fila `applied_recommendation|` de la oferta (por `createdAt`),
   *   2. su `adjustedPrice` sigue siendo igual a `Offer.basePrice` — si el
   *      promotor cambió el precio a mano después (`updateOffer` no deja fila
   *      de historial), el precio ya no es el de la recomendación y deja de
   *      contar —, y
   *   3. el momento del checkout cae dentro de `[activeFrom, activeTo]`.
   * Con una vigente, el checkout cobra `basePrice` tal cual (sin surge ni
   * multiplicador por tiempo); segmento y promociones siguen igual. Sin ella,
   * todo sigue como antes.
   *
   * Límite conocido: un cambio manual que deje exactamente el mismo precio que
   * puso la recomendación no se distingue de ella (`Offer.updatedAt` no sirve:
   * también cambia con cada venta por el inventario).
   */
  private async hasActiveAppliedRecommendation(
    offer: { id: string; basePrice: Prisma.Decimal | Decimal },
    now: Date
  ): Promise<boolean> {
    const last = await this.prisma.dynamicPrice.findFirst({
      where: { offerId: offer.id, reason: { startsWith: APPLIED_REASON_PREFIX } },
      orderBy: { createdAt: 'desc' },
      select: { adjustedPrice: true, activeFrom: true, activeTo: true },
    });
    if (!last) return false;
    if (!new Decimal(last.adjustedPrice).equals(new Decimal(offer.basePrice))) return false;
    return last.activeFrom <= now && now <= last.activeTo;
  }

  // ==================== SURGE PRICING CALCULATION ====================

  private calculateSurgePricing(occupancyRate: number) {
    if (occupancyRate >= 0.9) {
      return { multiplier: this.PRICE_RULES.SURGE_EXTREME, reason: 'Extreme demand (90%+ sold)' };
    }
    if (occupancyRate >= 0.8) {
      return { multiplier: this.PRICE_RULES.SURGE_HIGH, reason: 'High demand (80-90% sold)' };
    }
    if (occupancyRate >= 0.7) {
      return {
        multiplier: this.PRICE_RULES.SURGE_MODERATE,
        reason: 'Moderate demand (70-80% sold)',
      };
    }
    return { multiplier: 1.0, reason: 'No surge' };
  }

  // ==================== TIME-BASED PRICING ====================

  private calculateTimeMultiplier(daysUntilEvent: number) {
    if (daysUntilEvent < 0) return 1.0; // Event passed
    if (daysUntilEvent <= 1) return 1.4; // Last minute
    if (daysUntilEvent <= 3) return 1.25; // Last few days
    if (daysUntilEvent <= 7) return 1.1; // Week before
    if (daysUntilEvent <= 30) return 1.05; // Month before
    if (daysUntilEvent <= 90) return 0.95; // 90 days: small discount
    return 0.9; // Early bird: 10% discount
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
