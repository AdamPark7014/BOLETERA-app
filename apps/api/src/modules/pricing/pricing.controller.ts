import { methodPricesEnabled } from '../../common/method-price';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { GuestSessionService } from '../inventory/guest-session.service';
import type { Comprador } from '../orders/hold-claim';
import { EventOrgAccessGuard } from '../auth/event-org-access.guard';
import { OrgAccessGuard, type OrgScopedRequest } from '../auth/org-access.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import type { ChargeLine } from '../../common/charges/charge-types';
import { type RatePatch } from '../../common/pricing-rates';
import {
  allocateBuyerTypes,
  roundMoney,
  splitLineByBuyerType,
  type BuyerTypeRequest,
} from '../../common/buyer-types';
import { PricingRecommendationsService, type Actor } from './pricing-recommendations.service';
import { PricingService } from './pricing.service';

const QUOTE_CHANNELS = new Set([
  'WEB',
  'TAQUILLA',
  'API',
  'ADMIN',
  'PROMOTER',
  'COURTESY',
  'CORPORATE',
  'MOBILE',
  'PHONE',
  'INVITATION',
  'AFFILIATE',
  'VIP',
  'RESALE',
]);
const QUOTE_METHODS = new Set([
  'CARD',
  'BANK_TRANSFER',
  'PAYPAL',
  'APPLE_PAY',
  'GOOGLE_PAY',
  'CRYPTO',
  'LOCAL_PAYMENT',
  'CASH',
  'OXXO',
  'SPEI',
  'CLIP',
]);

/**
 * Canal y forma de pago de la cotización. La taquilla cotizaba sin canal (cargos de la web) y la
 * orden se cobraba como taquilla: el cajero veía otro total. Solo cambia la cotización; la orden
 * fija su canal en el servidor. Un valor que no existe se ignora y se cotiza como la web.
 *
 * Los meses (`installments`) también cuentan: una regla de cargo con `minInstallments` (p. ej. el costo de los meses
 * sin intereses a cargo del comprador) solo aplica si la cotización los conoce. Sin ellos, el carrito mostraba un
 * total y la orden cobraba otro (21-12-2026). Mismo rango que la orden: entero de 1 a 12; otra cosa se ignora.
 */
function quoteScope(dto: { channel?: unknown; paymentMethod?: unknown; installments?: unknown }) {
  const channel = typeof dto.channel === 'string' ? dto.channel.trim().toUpperCase() : '';
  const method =
    typeof dto.paymentMethod === 'string' ? dto.paymentMethod.trim().toUpperCase() : '';
  const months =
    typeof dto.installments === 'string' && dto.installments.trim()
      ? Number(dto.installments)
      : dto.installments;
  return {
    channel: QUOTE_CHANNELS.has(channel) ? channel : undefined,
    paymentMethod: QUOTE_METHODS.has(method) ? method : undefined,
    installments:
      typeof months === 'number' && Number.isInteger(months) && months >= 1 && months <= 12
        ? months
        : undefined,
  };
}

type ScopedRequest = OrgScopedRequest & { user?: { role?: string; sub?: string; id?: string } };

const READ_ROLES = ['PROMOTER', 'VENUE_MANAGER', 'ADMIN', 'SUPER_ADMIN'] as const;
/**
 * Aplicar, aprobar, rechazar y generar cambios de precio: solo administración
 * (decisión de Adam, 13-11-2026). Promotor y gerente de recinto consultan.
 * La pantalla de Precios del admin usa la misma lista.
 */
const WRITE_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const;

function actorOf(req: ScopedRequest): Actor {
  return {
    userId: req.user?.sub || req.user?.id,
    role: req.user?.role,
    scopedOrganizationId: req.scopedOrganizationId ?? null,
  };
}

function requireScope(req: ScopedRequest): string | null {
  const scoped = req.scopedOrganizationId ?? null;
  if (scoped) return scoped;
  if (req.user?.role === 'SUPER_ADMIN') return null;
  throw new BadRequestException('organizationId requerido');
}

interface CartQuoteRequest {
  eventId: string;
  /** Con `holdIds` (los apartados de esa zona) se cotiza como la orden: nunca más que el precio con que se apartó. */
  items: { offerId: string; quantity: number; holdIds?: string[] }[];
  /** Boletos con descuento por tipo de comprador; el resto de cada zona es general. */
  buyerTypes?: BuyerTypeRequest[];
  promotionCode?: string;
  customerSegment?: 'EARLY_BUYER' | 'REGULAR' | 'VVIP';
  /** Canal de la venta (la taquilla manda TAQUILLA): decide los cargos al comprador. */
  channel?: string;
  paymentMethod?: string;
  /** Meses sin intereses elegidos (1 a 12), igual que en la orden. */
  installments?: number;
}

/** El cuerpo llega sin validar: algo con otro tipo es un 400, no un error del servidor. */
function cartRequest(raw: unknown): CartQuoteRequest {
  const dto = (raw ?? {}) as CartQuoteRequest;
  const text = (value: unknown) => value == null || typeof value === 'string';
  const list = (value: unknown) => value == null || Array.isArray(value);
  if (!text(dto.eventId) || !text(dto.promotionCode) || !list(dto.items) || !list(dto.buyerTypes)) {
    throw new BadRequestException('Revisa los datos de la compra.');
  }
  const items = (dto.items ?? [])
    // Una partida sin zona o sin boletos no cuenta.
    .filter((item) => item?.offerId && item.quantity)
    .map((item) => ({ ...item, quantity: Number(item.quantity) }));
  if (
    items.some((i) => !text(i.offerId) || !Number.isInteger(i.quantity) || i.quantity < 1) ||
    (items.length && !dto.eventId)
  ) {
    throw new BadRequestException('Revisa las zonas y la cantidad de boletos.');
  }
  return { ...dto, items };
}

/** Lo que la plataforma le cobra al promotor no se enseña en una cotización pública. */
function publicLines<T extends { lines?: ChargeLine[] }>(quote: T): T {
  if (!quote.lines) return quote;
  return { ...quote, lines: quote.lines.filter((l) => l.concept !== 'PROMOTER_COMMISSION') };
}

@ApiTags('Pricing')
@Controller('pricing')
export class PricingController {
  constructor(
    private pricingService: PricingService,
    private recommendationsService: PricingRecommendationsService,
    @Optional() private guests?: GuestSessionService
  ) {}

  /** Tasas de la organización. Vacío, las del entorno. No cambia la fórmula. */
  @Get('rates')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tasas efectivas de cargo e IVA' })
  readRates(@Request() req: ScopedRequest) {
    return this.pricingService.readOrgRates(requireScope(req));
  }

  @Patch('rates')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles(...WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Guardar tasa de cargo e IVA' })
  saveRates(
    @Request() req: ScopedRequest,
    @Body() body: RatePatch,
    @CurrentUser() user: { sub?: string; id?: string }
  ) {
    const organizationId = requireScope(req);
    if (!organizationId) throw new BadRequestException('organizationId requerido');
    return this.pricingService.saveOrgRates(organizationId, body ?? {}, user?.sub || user?.id);
  }

  // ==================== CALCULATE PRICE ====================

  @Post('calculate')
  @ApiOperation({ summary: 'Calculate ticket price with all factors' })
  async calculatePrice(
    @Body()
    dto: {
      eventId: string;
      offerId: string;
      quantity: number;
      customerSegment?: 'EARLY_BUYER' | 'REGULAR' | 'VVIP';
      promotionCode?: string;
      channel?: string;
      paymentMethod?: string;
      /** Meses sin intereses elegidos (1 a 12), igual que en la orden. */
      installments?: number;
    }
  ) {
    const quote = await this.pricingService.calculatePrice({
      eventId: dto.eventId,
      offerId: dto.offerId,
      quantity: dto.quantity,
      customerSegment: dto.customerSegment,
      promotionCode: dto.promotionCode,
      ...quoteScope(dto),
      timestamp: new Date(),
    });
    return publicLines(quote);
  }

  @Post('calculate-cart')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Calculate cart total across multiple offers' })
  async calculateCart(
    @Body()
    body: CartQuoteRequest,
    @CurrentUser() user?: { sub?: string },
    @Headers('x-session-id') sessionHeader?: string
  ) {
    const dto = cartRequest(body);
    // De quién son los `holdIds`: la misma prueba que pide pagar (la sesión firmada o la cuenta).
    const buyer: Comprador = {
      userId: user?.sub,
      sessionId: this.guests?.holderId(sessionHeader),
    };
    if (!dto.items.length) {
      return { subtotal: '0', fees: '0', taxes: '0', total: '0', discount: '0', lines: [] };
    }
    const quote = await this.quoteCart(dto, buyer);
    // Con precios por forma de pago, la misma respuesta trae el total de cada una: la pantalla los enseña sin pedir de
    // nuevo. Sin ellos (o con el interruptor apagado) no viene y todo sigue igual.
    if (!methodPricesEnabled()) return quote;
    const offerIds = dto.items.map((i) => i.offerId);
    const scope = quoteScope(dto);
    const methods = scope.channel === 'TAQUILLA' ? ['CARD', 'CASH'] : ['CARD', 'SPEI', 'OXXO'];
    if (!(await this.pricingService.hasMethodPrices(dto.eventId, offerIds, methods))) return quote;
    // La forma ya cotizada arriba no se calcula otra vez.
    const totalWith = async (paymentMethod: string, installments?: number) =>
      scope.paymentMethod === paymentMethod && scope.installments === installments
        ? quote.total
        : (await this.quoteCart({ ...dto, paymentMethod, installments }, buyer)).total;
    // Los meses solo existen con tarjeta.
    const totals = await Promise.all(
      methods.map(
        async (m) => [m, await totalWith(m, m === 'CARD' ? scope.installments : undefined)] as const
      )
    );
    const methodTotals = Object.fromEntries(totals) as Record<string, string>;
    // El ahorro es contra la tarjeta de contado: contra una tarjeta a meses saldría inflado con el costo de los meses.
    const card = (scope.installments ?? 1) > 1 ? await totalWith('CARD', 1) : methodTotals.CARD;
    const methodSavings = Object.fromEntries(
      totals
        .map(([m, total]) => [m, roundMoney(Number(card) - Number(total))] as const)
        .filter(([m, saved]) => m !== 'CARD' && saved >= 0.01)
        .map(([m, saved]) => [m, saved.toFixed(2)])
    ) as Record<string, string>;
    return { ...quote, methodTotals, methodSavings };
  }

  private async quoteCart(dto: CartQuoteRequest, buyer: Comprador) {
    const requestedTypes = (dto.buyerTypes ?? []).filter((r) => r && r.quantity > 0);
    const rules = requestedTypes.length
      ? await this.pricingService.buyerTypeRules(dto.eventId)
      : [];
    const valid = dto.items;
    const scope = quoteScope(dto);
    // La caja aplica el tope solo con el total ensayado, y ese lo calcula el ensayo, no esta cotización.
    const held =
      scope.channel !== 'TAQUILLA' && valid.some((item) => item.holdIds?.length)
        ? await this.pricingService.heldForQuote(dto.eventId, valid, buyer)
        : undefined;
    // Mismas reglas que la orden (common/buyer-types.ts): un 400 aquí es el que verá al pagar.
    const slotsByOffer = allocateBuyerTypes(
      valid.map((i) => ({ offerId: i.offerId, quantity: i.quantity })),
      requestedTypes,
      rules
    );
    const lines = [];
    let subtotal = 0;
    let fees = 0;
    let taxes = 0;
    let total = 0;
    let discount = 0;
    for (const item of valid) {
      const { ceiling, ...live } = await this.pricingService.calculatePrice({
        eventId: dto.eventId,
        offerId: item.offerId,
        quantity: item.quantity,
        promotionCode: dto.promotionCode,
        customerSegment: dto.customerSegment,
        ...scope,
        held: held?.get(item),
        timestamp: new Date(),
      });
      const line = publicLines(
        ceiling && ceiling.total < Number(live.total) - 0.009 ? { ...live, ...ceiling } : live
      );
      const slots = splitLineByBuyerType(
        {
          quantity: item.quantity,
          subtotal: Number(line.subtotal),
          fees: Number(line.fees),
          taxes: Number(line.taxes),
          total: Number(line.total),
        },
        slotsByOffer.get(item.offerId) ?? [{ buyerType: null, quantity: item.quantity }]
      );
      const sum = (k: 'subtotal' | 'fees' | 'taxes' | 'total' | 'discount') =>
        roundMoney(slots.reduce((acc, s) => acc + s[k], 0));
      const lineDiscount = roundMoney(Number(line.discount) + sum('discount'));
      lines.push({
        offerId: item.offerId,
        quantity: item.quantity,
        ...line,
        subtotal: sum('subtotal'),
        fees: sum('fees'),
        taxes: sum('taxes'),
        total: sum('total'),
        discount: lineDiscount,
        slots: slots.map((s) => ({
          buyerTypeId: s.buyerType?.id ?? null,
          buyerTypeName: s.buyerType?.name ?? null,
          discountPercent: s.buyerType?.discountPercent ?? 0,
          quantity: s.quantity,
          unitTotal: roundMoney(s.total / s.quantity),
          subtotal: s.subtotal,
          fees: s.fees,
          taxes: s.taxes,
          total: s.total,
        })),
      });
      subtotal += sum('subtotal');
      fees += sum('fees');
      taxes += sum('taxes');
      total += sum('total');
      discount += lineDiscount;
    }
    return {
      subtotal: subtotal.toFixed(2),
      fees: fees.toFixed(2),
      taxes: taxes.toFixed(2),
      total: total.toFixed(2),
      discount: discount.toFixed(2),
      lines,
    };
  }

  // ==================== RECOMENDACIONES ====================
  //
  // Motor determinista en `recommendation-engine.ts` (reglas documentadas ahí).
  // Rutas por evento: el tenant sale del evento (EventOrgAccessGuard).

  @Get('events/:eventId/recommendations')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Recomendaciones de precio por oferta (no escribe)' })
  recommendations(@Param('eventId') eventId: string) {
    return this.recommendationsService.buildBundle(eventId);
  }

  @Post('events/:eventId/recommendations/preview')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Vista previa del paquete de recomendaciones (no escribe)' })
  previewRecommendations(@Param('eventId') eventId: string) {
    return this.recommendationsService.buildBundle(eventId);
  }

  @Get('events/:eventId/recommendations/pending')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cola de aprobación de precios del evento' })
  pendingRecommendations(@Param('eventId') eventId: string) {
    return this.recommendationsService.listPending(eventId);
  }

  @Post('events/:eventId/recommendations/apply')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Aplicar o encolar recomendaciones de ofertas' })
  applyRecommendations(
    @Param('eventId') eventId: string,
    @Body() body: { offerIds?: string[]; confirmApproval?: boolean },
    @Request() req: ScopedRequest
  ) {
    return this.recommendationsService.apply(
      eventId,
      body?.offerIds ?? [],
      body?.confirmApproval === true,
      actorOf(req)
    );
  }

  /** Genera, aplica solas las seguras y encola el resto. */
  @Post('events/:eventId/update-dynamic')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Generar recomendaciones: aplica las seguras y encola el resto' })
  updateDynamicPrices(@Param('eventId') eventId: string, @Request() req: ScopedRequest) {
    return this.recommendationsService.generate(eventId, actorOf(req));
  }

  @Post('recommendations/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles(...WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Aprobar y aplicar una recomendación encolada' })
  approveRecommendation(
    @Param('id') id: string,
    @Body() body: { note?: string },
    @Request() req: ScopedRequest
  ) {
    return this.recommendationsService.approve(id, body?.note, actorOf(req));
  }

  @Post('recommendations/:id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles(...WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Rechazar una recomendación encolada' })
  rejectRecommendation(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Request() req: ScopedRequest
  ) {
    return this.recommendationsService.reject(id, body?.reason, actorOf(req));
  }

  // ==================== PRICE HISTORY ====================

  @Get('offers/:offerId/history')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles(...READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Historial de precio de la oferta' })
  async getPriceHistory(
    @Param('offerId') offerId: string,
    @Request() req: ScopedRequest,
    @Query('limit') limit?: string
  ) {
    return this.recommendationsService.history(offerId, Number(limit ?? 20), actorOf(req));
  }

  // ==================== REVENUE ESTIMATION ====================

  @Get('events/:eventId/revenue-estimate')
  @UseGuards(JwtAuthGuard, RolesGuard, EventOrgAccessGuard)
  @Roles(...READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Estimate event revenue' })
  async estimateRevenue(@Param('eventId') eventId: string) {
    return await this.pricingService.estimateEventRevenue(eventId);
  }
}
