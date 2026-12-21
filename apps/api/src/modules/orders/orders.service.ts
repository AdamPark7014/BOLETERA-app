import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PurchaseLimitsService } from '../inventory/purchase-limits.service';
import { InventoryService } from '../inventory/inventory.service';
import { WaitingRoomService } from '../inventory/waiting-room.service';
import {
  BadRequestException,
  Logger,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  OrderStatus,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SalesChannel,
  TicketStatus,
  HoldStatus,
} from '@prisma/client';
import {
  QR_ROTATION_SECONDS,
  buildQrPayload,
  deriveTicketKeyHex,
  generateTicketCode,
} from '@boletera/crypto';
import {
  initDefaultProviders,
  getProvider,
  isMethodAllowedForChannel,
  BanorteProvider,
  demoPaymentsAllowed,
  getBanorteConfig,
} from '@boletera/payments';
import { PaymentGatewayService } from '../payment/payment-gateway.service';
import type { PaymentProvider, SalesChannelType } from '@boletera/payments';
import QRCode from 'qrcode';
import { AuditService } from '../../common/audit.service';
import { isWebLikeChannel } from '../../common/sales-channel';
import { isKnownAffiliateRef, normalizeAffiliateRef } from '../../common/affiliate-ref';
import { isDeferredMethod, paymentDeadline } from '../../common/payment-window';
import { resolveInstallments } from '../../common/msi';
import { freezeChargeLines, promoterCharges } from '../../common/charges/freeze-lines';
import type { ChargeLine } from '../../common/charges/charge-types';

import {
  allocateBuyerTypes,
  roundMoney,
  splitLineByBuyerType,
  ticketTypeLabel,
  type BuyerTypeRequest,
  type BuyerTypeRule,
  type PricedSlot,
} from '../../common/buyer-types';
import { makeOrderItemPicker } from '../../common/order-item-picker';
import { checkoutMethodOffered } from '../payment/payment-methods';
import { PrismaService } from '../prisma/prisma.service';
import { liteArtworkOf, publicArtwork } from '../event-art/public-artwork';
import { requireTicketQrSecret } from '../auth/jwt-secret';
import { PricingService } from '../pricing/pricing.service';
import { FraudService } from '../fraud/fraud.service';
import { NotificationService } from '../notification/notification.service';
import { buyerVisibleRefundNote, deadlinesFromSettings } from '../notification/refund-policy';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';
import { ChannelQuotaService } from '../channel-management/channel-quota.service';
import { TicketPdfService } from '../notification/ticket-pdf.service';
import { BillingService } from '../billing/billing.service';
import type { OrderRequester } from './orders.dto';
import { DEVICE_REQUIRED_CODE, issueDeviceToken, verifyDeviceToken } from './order-device';
import { maskClabe } from './clabe';
import { HoldsClaimedError, claimHolds, holdsInAnotherOrder } from './hold-claim';
import { walletTicketFields } from './ticket-wallet-fields';

initDefaultProviders();

/*
 * Cortesías y venta presencial ya no entran por `POST /orders` (auditoría 19-12-2026):
 * solo por `/taquilla/checkout`, con sesión de caja, PIN de gerente y evento de la
 * organización del cajero. El promotor tampoco emite cortesías (Adam, 12-12-2026).
 */

/** Comisión de respaldo si la organización no la tiene configurada. */

/** Vigencia del enlace de consulta que recibe el comprador invitado. */
/** `{WEB_URL}/orders/{publicId}?t={token}`: el mismo enlace que lleva el correo de confirmación. */
export function orderShareUrl(publicId: string, accessToken?: string | null): string {
  const web = String(process.env.WEB_URL || 'http://localhost:3000').replace(/\/$/, '');
  const base = `${web}/orders/${encodeURIComponent(publicId)}`;
  return accessToken ? `${base}?t=${encodeURIComponent(accessToken)}` : base;
}

const ACCESS_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Gracia del token anterior tras rotarlo al enviar el correo de confirmación. */
const PREV_ACCESS_TOKEN_GRACE_MS = 24 * 60 * 60 * 1000;

/** Transacciones cortas: nunca deben esperar a la red (F1-07). */
const DB_TX_TIMEOUT_MS = 10_000;

/**
 * Deja una fila de `Refund` en lo que el comprador puede ver.
 *
 * `notes` es lo único que hay que tocar: llega mezclado —referencias del
 * gateway, jerga de operación, texto libre de administración— y sale reducido
 * a lo que se escribió para él. Se aplica en las DOS lecturas del comprador,
 * porque una sola descuidada publica el campo entero igual que si no hubiera
 * ninguna.
 *
 * `requestedBy` y `processedBy` no aparecen aquí y tampoco en el `select`: son
 * correos de personal interno y no tienen por qué llegar hasta este punto.
 */
function toBuyerRefund<T extends { notes: string | null; payoutClabe?: string | null }>(
  refund: T
): T {
  // La CLABE sale enmascarada (últimos 4) incluso hacia su dueño: basta para
  // reconocerla y no deja la cuenta completa en pantallas ni capturas.
  return {
    ...refund,
    notes: buyerVisibleRefundNote(refund.notes),
    ...(refund.payoutClabe !== undefined ? { payoutClabe: maskClabe(refund.payoutClabe) } : {}),
  };
}

/** Ventas de CentumPay por orden: la primera y hasta 3 reintentos tras un rechazo. */
const CARD_RETRY_MAX = 3;
/** Con menos de 3 minutos de apartado no se abre otra venta: no alcanzaría a llenar la tarjeta. */
const CARD_RETRY_MIN_MS = 3 * 60_000;

/** Alfabeto sin 0/O, 1/I/L ni U: se dicta por teléfono sin errores. */
const FOLIO_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Folio legible: `ORD-7KQ2-MX9P-4TRB`. */
export function newOrderFolio(): string {
  let raw = '';
  for (let i = 0; i < 12; i += 1) raw += FOLIO_ALPHABET[randomInt(FOLIO_ALPHABET.length)];
  return `ORD-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** Campos del evento que la cartera necesita para avisar de cancelación o cambio de fecha. */
const WALLET_EVENT_SELECT = {
  id: true,
  title: true,
  startsAt: true,
  doorsAt: true,
  status: true,
  cancelledAt: true,
  cancellationReason: true,
  rescheduledFrom: true,
  // El boleto de la cartera lleva el arte del evento (recortes por pantalla); ver docs/ARTE-DEL-EVENTO.md.
  image: true,
  artwork: true,
  venue: { select: { id: true, name: true } },
} as const;

type WalletEventRow = {
  id: string;
  title: string;
  startsAt: Date;
  doorsAt: Date | null;
  status: string;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  rescheduledFrom: Date | null;
  image?: string | null;
  artwork?: unknown;
  venue: { id: string; name: string } | null;
};

/**
 * Evento tal como lo pinta la cartera (Adam, 20-12-2026: la app no avisaba si el evento
 * se canceló o cambió de fecha). `notice` es el aviso listo para mostrar; null = sin cambios.
 */
export function walletEventView(e: WalletEventRow) {
  const cancelled = e.status === 'CANCELLED';
  const rescheduled = !cancelled && e.rescheduledFrom != null;
  return {
    id: e.id,
    title: e.title,
    startsAt: e.startsAt,
    doorsAt: e.doorsAt,
    venue: e.venue?.name ?? null,
    status: e.status,
    cancelledAt: e.cancelledAt,
    cancellationReason: e.cancellationReason,
    rescheduledFrom: e.rescheduledFrom,
    image: e.image ?? null,
    /** Arte por pantalla del evento; `null` = usar el respaldo. */
    artwork: liteArtworkOf(e.artwork),
    notice: cancelled ? ('CANCELLED' as const) : rescheduled ? ('RESCHEDULED' as const) : null,
  };
}

/** Huellas del enlace de la orden: sirven para comprobarlo aquí dentro y nunca salen en una respuesta. */
function withoutAccessHashes<
  T extends {
    accessTokenHash?: unknown;
    accessTokenAt?: unknown;
    accessTokenPrevHash?: unknown;
  },
>(order: T): Omit<T, 'accessTokenHash' | 'accessTokenAt' | 'accessTokenPrevHash'> {
  const { accessTokenHash: _hash, accessTokenAt: _at, accessTokenPrevHash: _prev, ...safe } = order;
  void _hash;
  void _at;
  void _prev;
  return safe;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private prisma: PrismaService,
    private pricing: PricingService,
    private fraud: FraudService,
    private notifications: NotificationService,
    private audit: AuditService,
    private campaigns: CampaignExecutionService,
    private quotas: ChannelQuotaService,
    private ticketPdf: TicketPdfService,
    private billing: BillingService,
    private purchaseLimits: PurchaseLimitsService,
    private inventory: InventoryService,
    private waitingRoom: WaitingRoomService,
    @Optional() private gateways?: PaymentGatewayService
  ) {}

  async createOrder(dto: {
    eventId: string;
    offerId?: string;
    holdIds?: string[];
    items?: { offerId: string; holdIds: string[] }[];
    /** Cuántos boletos de cada zona van con descuento por tipo (Niño, INAPAM…); el resto es general. */
    buyerTypes?: BuyerTypeRequest[];
    buyerName: string;
    buyerEmail: string;
    buyerPhone?: string;
    userId?: string;
    paymentMethod?: string;
    /** Meses sin intereses (tarjeta). Se guarda en PaymentIntent; Banorte aún no lo cobra. */
    installments?: number;
    promotionCode?: string;
    affiliateRef?: string;
    channel?: SalesChannel;
    cashierId?: string;
    idempotencyKey?: string;
    ipAddress?: string;
    deviceFingerprint?: string;
    isComp?: boolean;
    compReason?: string;
    posOps?: Record<string, unknown>;
    /** `sub` del JWT verificado. Nunca se toma del cuerpo de la petición. */
    actorUserId?: string;
    /** Rol declarado en el token: solo se audita, el efectivo se lee de BD. */
    actorRole?: string;
    /**
     * Marca las peticiones que entran por el endpoint público. Los llamadores
     * internos (POS de taquilla) ya pasan por JwtAuthGuard + RolesGuard + PIN
     * de gerente en su propio controller, así que no se re-autorizan aquí.
     */
    untrustedRequest?: boolean;
  }) {
    const idempotencyKey = dto.idempotencyKey?.trim() || undefined;
    const clientSaleId = this.resolveClientSaleId(dto.posOps);
    const buyerName = dto.buyerName?.trim() || 'Cliente';
    if (idempotencyKey) {
      const replay = await this.findByIdempotencyKey(idempotencyKey);
      if (replay) return replay;
    }

    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
      include: {
        offers: { where: { isAvailable: true } },
        // La comisión sale de la organización, no de una constante (F1-21).
        organization: { select: { id: true, commissionRate: true, settings: true } },
      },
    });
    if (!event) throw new NotFoundException('Event not found');

    // POS offline/online: unique (organizationId, clientSaleId) is the durable
    // dedupe key. Checked before holds so a replay does not burn inventory.
    if (clientSaleId) {
      const replay = await this.findByClientSaleId(event.organizationId, clientSaleId);
      if (replay) return replay;
    }

    const lineGroups = await this.resolveOrderLines(dto);
    const holdIds = lineGroups.flatMap((g) => g.holdIds);
    const holds = lineGroups.flatMap((g) => g.holds);
    if (!holds.length) throw new BadRequestException('Invalid or expired holds');

    if (await this.waitingRoom.isSaleClosed(dto.eventId)) {
      throw new BadRequestException('La venta de este evento está cerrada por el organizador.');
    }
    if (await this.waitingRoom.isGated(dto.eventId)) {
      const ok = await this.inventory.holdsHaveQueuePass(holdIds);
      if (!ok) {
        throw new BadRequestException(
          'Este evento tiene sala de espera: el apartado debe hacerse con un pase válido de tu sesión.'
        );
      }
    }
    const ticketQty = holds.reduce((n, h) => n + (h.quantity || 1), 0);
    await this.purchaseLimits.assertCanBuy({
      eventId: dto.eventId,
      quantity: ticketQty,
      userId: dto.userId || dto.actorUserId,
      email: dto.buyerEmail,
    });

    const affiliateRef = normalizeAffiliateRef(dto.affiliateRef);

    // --- Canal, cajero y cortesías: decisiones de dinero, nunca de headers ---
    const actor = dto.untrustedRequest ? await this.resolveActor(dto.actorUserId) : null;
    const requestedChannel = dto.channel ?? SalesChannel.WEB;
    let channel = requestedChannel;
    let cashierId = dto.cashierId;

    if (dto.untrustedRequest) {
      // La ruta pública (`POST /orders`) es SOLO para el comprador que paga en línea.
      // Auditoría 19-12-2026: un TAQUILLA/ADMIN de cualquier organización mandaba
      // `x-channel: TAQUILLA` + `paymentMethod: CASH` y la venta quedaba COMPLETED al
      // instante, sin caja abierta, sin PIN y sin comprobar que el evento fuera suyo.
      // La venta presencial vive en `/taquilla/checkout` (sesión de caja + PIN).
      const isAuthenticated = !!actor;
      channel =
        requestedChannel === SalesChannel.MOBILE && isAuthenticated
          ? SalesChannel.MOBILE
          : SalesChannel.WEB;
      cashierId = undefined;
      // `?ref=` en el cuerpo es la señal de afiliado: no se confía en x-channel.
      if (affiliateRef) {
        channel = SalesChannel.AFFILIATE;
      }
    } else if (affiliateRef) {
      channel = SalesChannel.AFFILIATE;
    }

    if (affiliateRef && !isKnownAffiliateRef(event.metadata, affiliateRef)) {
      this.logger.warn(
        `Affiliate ref "${affiliateRef}" not in event ${event.id} partner list — tracking anyway`
      );
    }

    const compRequested = dto.isComp === true || (dto.paymentMethod ?? '').toUpperCase() === 'COMP';
    // Cortesías y efectivo solo por la taquilla (sesión de caja, PIN de gerente y
    // evento de su organización). Por la ruta pública, nunca, sea quien sea.
    if (compRequested && dto.untrustedRequest) {
      throw new ForbiddenException(
        'Las cortesías se emiten desde la taquilla con el PIN de gerente.'
      );
    }

    let userId = dto.userId;
    if (userId) {
      const linked = await this.prisma.user.findUnique({ where: { id: userId } });
      if (!linked) userId = undefined;
    }
    if (!userId) {
      // Sin distinguir mayúsculas: si no, «Victima@x.com» creaba una segunda cuenta.
      const guestEmail = String(dto.buyerEmail ?? '')
        .trim()
        .toLowerCase();
      const findGuest = () =>
        this.prisma.user.findFirst({
          where: { email: { equals: guestEmail, mode: 'insensitive' } },
          orderBy: { createdAt: 'asc' },
        });
      let user = await findGuest();
      if (!user) {
        try {
          user = await this.prisma.user.create({
            data: {
              email: guestEmail,
              firstName: buyerName.split(' ')[0] ?? 'Guest',
              lastName: buyerName.split(' ').slice(1).join(' ') || 'Buyer',
            },
          });
        } catch (e) {
          // Dos pestañas (o la app y la web) con el mismo correo nuevo a la vez: la otra petición ya lo creó.
          // Sin esto la perdedora salía en 500 en vez de seguir (o recibir el 409 de los lugares ya tomados).
          if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
          user = await findGuest();
          if (!user) throw e;
        }
      }
      userId = user.id;
    }

    // Tipos de comprador: solo se consultan si la compra los pide. Las reglas (zona, máximo, «con un
    // general») se validan antes de tocar dinero; ver common/buyer-types.ts.
    const requestedTypes = (dto.buyerTypes ?? []).filter((r) => r.quantity > 0);
    const buyerTypeRules: BuyerTypeRule[] = requestedTypes.length
      ? await this.prisma.eventBuyerType.findMany({
          where: { eventId: event.id },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        })
      : [];
    const slotsByOffer = allocateBuyerTypes(
      lineGroups.map((g) => ({ offerId: g.offerId, quantity: g.holds.length })),
      requestedTypes,
      buyerTypeRules
    );

    const pricedLines: {
      offerId: string;
      holdIds: string[];
      holds: (typeof holds)[number][];
      quantity: number;
      unitPrice: number;
      unitFees: number;
      subtotal: number;
      fees: number;
      taxes: number;
      total: number;
      discount: number;
      appliedRules: unknown;
      /** Partidas de la zona: general y una por tipo de comprador. */
      slots: PricedSlot[];
    }[] = [];

    let subtotal = 0;
    let fees = 0;
    let taxAmount = 0;
    let totalAmount = 0;
    let discountAmount = 0;
    const appliedRules: unknown[] = [];
    // Cotización congelada por concepto (common/charges). Se guarda en la orden y es lo que se factura y reembolsa.
    const chargeLines: ChargeLine[] = [];
    let appliedPromotionCode = dto.promotionCode?.trim() || undefined;
    if (!appliedPromotionCode && !compRequested) {
      appliedPromotionCode = (await this.campaigns.loyaltyChargeCode(dto.eventId)) ?? undefined;
    }

    for (const group of lineGroups) {
      const offer =
        event.offers.find((o) => o.id === group.offerId) ??
        (await this.prisma.offer.findFirst({
          where: { id: group.offerId, eventId: event.id, isAvailable: true },
        }));
      if (!offer) throw new BadRequestException(`Offer ${group.offerId} not available`);

      const pricingResult = await this.pricing.calculatePrice({
        eventId: dto.eventId,
        offerId: offer.id,
        quantity: group.holds.length,
        promotionCode: appliedPromotionCode,
        skipLoyalty: compRequested,
        channel,
        paymentMethod: dto.paymentMethod?.toUpperCase(),
        installments: dto.installments,
      });
      chargeLines.push(...(pricingResult.lines ?? []));
      // ENCARGO08_QUOTED_CAP: PROFECO — el total no sube tras apartar.
      // Si el hold trae cotización, es tope; si el dinámico bajó, se cobra lo menor.
      const quotedParts = group.holds.reduce(
        (acc, h) => {
          const qt = h.quotedTotal != null ? Number(h.quotedTotal) : null;
          const qs = h.quotedSubtotal != null ? Number(h.quotedSubtotal) : null;
          const qf = h.quotedFees != null ? Number(h.quotedFees) : null;
          const qx = h.quotedTaxes != null ? Number(h.quotedTaxes) : null;
          if (qt == null || qs == null || qf == null || qx == null) return acc;
          return {
            ok: acc.ok,
            subtotal: acc.subtotal + qs,
            fees: acc.fees + qf,
            taxes: acc.taxes + qx,
            total: acc.total + qt,
          };
        },
        { ok: true as boolean, subtotal: 0, fees: 0, taxes: 0, total: 0 }
      );
      const allQuoted = group.holds.every((h) => h.quotedTotal != null && h.quotedSubtotal != null);
      let lineSubtotal = Number(pricingResult.subtotal);
      let lineFees = Number(pricingResult.fees);
      let lineTaxes = Number(pricingResult.taxes);
      let lineTotal = Number(pricingResult.total);
      const lineDiscount = Number(pricingResult.discount);
      // 19-12-2026: el tope se aplicaba concepto por concepto (mínimo de cada uno). Con una
      // cotización vieja sin IVA desglosado, la orden guardaba IVA 0 pero el total sí lo traía
      // (corporativa: $1,920,000 + $192,000 = $2,419,200, sin la línea de $307,200). Ahora se
      // toma la cotización completa o el cálculo completo, y el IVA cierra la cuenta del total.
      if (allQuoted && quotedParts.ok && roundMoney(quotedParts.total) < lineTotal - 0.009) {
        lineTotal = roundMoney(quotedParts.total);
        lineSubtotal = roundMoney(quotedParts.subtotal);
        lineFees = roundMoney(quotedParts.fees);
        lineTaxes = roundMoney(quotedParts.taxes);
        // Sin descuento, total = boletos + cargos + IVA: lo que falte es IVA no desglosado.
        const gap = roundMoney(lineTotal - (lineSubtotal + lineFees + lineTaxes));
        if (lineDiscount === 0 && gap > 0.009) lineTaxes = roundMoney(lineTaxes + gap);
      }
      const qty = group.holds.length;
      // La línea ya respeta el tope cotizado; el tipo solo descuenta sobre ella.
      const slots = splitLineByBuyerType(
        {
          quantity: qty,
          subtotal: lineSubtotal,
          fees: lineFees,
          taxes: lineTaxes,
          total: lineTotal,
        },
        slotsByOffer.get(offer.id) ?? [{ buyerType: null, quantity: qty }]
      );
      const slotSum = (k: 'subtotal' | 'fees' | 'taxes' | 'total' | 'discount') =>
        roundMoney(slots.reduce((acc, s) => acc + s[k], 0));
      lineSubtotal = slotSum('subtotal');
      lineFees = slotSum('fees');
      lineTaxes = slotSum('taxes');
      lineTotal = slotSum('total');
      const typeDiscount = slotSum('discount');
      pricedLines.push({
        offerId: offer.id,
        holdIds: group.holdIds,
        holds: group.holds,
        quantity: qty,
        unitPrice: qty ? lineSubtotal / qty : 0,
        unitFees: qty ? lineFees / qty : 0,
        subtotal: lineSubtotal,
        fees: lineFees,
        taxes: lineTaxes,
        total: lineTotal,
        discount: lineDiscount + typeDiscount,
        appliedRules: pricingResult.breakdown.appliedRules,
        slots,
      });
      subtotal += lineSubtotal;
      fees += lineFees;
      taxAmount += lineTaxes;
      totalAmount += lineTotal;
      discountAmount += lineDiscount + typeDiscount;
      appliedRules.push(...(pricingResult.breakdown.appliedRules ?? []));
      for (const s of slots) {
        if (s.buyerType) {
          appliedRules.push(
            `Tipo ${s.buyerType.name} (-${s.buyerType.discountPercent}%) x${s.quantity}`
          );
        }
      }
    }

    let promotionId: string | undefined;
    if (appliedPromotionCode) {
      const promo = await this.prisma.promotion.findUnique({
        where: { code: appliedPromotionCode },
      });
      if (promo) promotionId = promo.id;
    }

    const isComp = compRequested;
    if (isComp) {
      channel = SalesChannel.COURTESY;
      discountAmount = subtotal + fees + taxAmount;
      fees = 0;
      taxAmount = 0;
      totalAmount = 0;
    }
    const frozenLines = freezeChargeLines(chargeLines, totalAmount, isComp);

    // `Date.now()` era monótono (adivinable) y colisionaba en picos (F1-28 / F2-01).
    // 19-12-2026: base64url en mayúsculas daba folios como «ORD--L_XOUV1UGKO» (guiones y
    // guiones bajos sueltos). Ahora 12 letras y números sin confundibles (≈59 bits).
    const publicId = newOrderFolio();

    const fraudResult = await this.fraud.analyzeFraud({
      userId,
      eventId: dto.eventId,
      buyerEmail: dto.buyerEmail,
      amount: totalAmount,
      currency: event.currency,
      channel,
      paymentMethod: isComp ? 'CASH' : dto.paymentMethod,
      ipAddress: dto.ipAddress,
      deviceFingerprint: dto.deviceFingerprint,
    });

    if (fraudResult.recommendedAction === 'BLOCK') {
      for (const f of fraudResult.flags) {
        await this.fraud.createFlag({
          type: f.type,
          severity: fraudResult.severity,
          score: fraudResult.score,
          reason: f.reason,
          userId,
          eventId: dto.eventId,
          ipAddress: dto.ipAddress,
          deviceFingerprint: dto.deviceFingerprint,
        });
      }
      throw new ForbiddenException({
        message: 'Order blocked by fraud prevention',
        score: fraudResult.score,
      });
    }

    if (fraudResult.recommendedAction === 'REVIEW') {
      // Una alerta de revisión que no se puede encolar no justifica rechazar una
      // compra que el propio motor consideró aceptable.
      await this.afterSale(publicId, 'alerta de fraude', () =>
        this.notifications.enqueueFraudAlert(publicId, fraudResult.score, 'REVIEW')
      );
    }

    await this.quotas.assertAvailable(dto.eventId, channel, holds.length);

    const channelType = channel as SalesChannelType;
    const method = isComp ? 'CASH' : (dto.paymentMethod ?? 'CARD').toUpperCase();
    // El método llegaba como string libre y elegía proveedor sin validación:
    // `{"paymentMethod":"CASH"}` desde la web emitía boletos gratis (F1-01).
    if (!isMethodAllowedForChannel(channelType, method)) {
      throw new ForbiddenException(
        `El método de pago ${method} no está disponible en el canal ${channel}`
      );
    }
    if (
      dto.untrustedRequest &&
      (method === 'CARD' || method === 'SPEI' || method === 'OXXO') &&
      !checkoutMethodOffered(event.organization?.settings, method)
    ) {
      throw new ForbiddenException(`El método de pago ${method} no está disponible`);
    }
    // Tarjeta en línea con pasarela propia de la organización (CentumPay): el
    // comprador paga en la ventana de CentumPay y el aviso firmado completa la orden.
    // AFFILIATE es la misma compra en línea con `?ref=`: paga igual que WEB (antes
    // se saltaba CentumPay y caía en la captura síncrona de Banorte, ver abajo).
    const onlineSale =
      channelType === 'WEB' || channelType === 'MOBILE' || channelType === 'AFFILIATE';
    const centumAccount =
      !isComp && method === 'CARD' && onlineSale && this.gateways
        ? await this.gateways.accountForSale(event.organizationId)
        : null;
    const providerId = method === 'CASH' ? 'cash' : 'banorte';
    let provider: PaymentProvider;
    try {
      provider = getProvider(providerId, channelType);
    } catch (e) {
      throw new ForbiddenException(e instanceof Error ? e.message : 'Proveedor no disponible');
    }
    const banorte = provider as BanorteProvider;

    const payMethodEnum =
      method === 'SPEI'
        ? PaymentMethod.SPEI
        : method === 'OXXO'
          ? PaymentMethod.OXXO
          : method === 'CASH'
            ? PaymentMethod.CASH
            : PaymentMethod.CARD;

    const posOps = {
      ...(dto.posOps ?? {}),
      ...(affiliateRef ? { affiliateRef } : {}),
      ...(isComp ? { isComp: true, compReason: dto.compReason || 'house' } : {}),
    };

    const asyncBanorte =
      !centumAccount &&
      providerId === 'banorte' &&
      banorte.requiresAsyncCapture({
        amount: totalAmount,
        currency: event.currency,
        orderId: 'pending',
        channel: channelType,
        buyerEmail: dto.buyerEmail,
        buyerName,
        paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO',
      });

    // Candado de la auditoría del 19-12-2026: una compra que entra por la ruta
    // pública NUNCA se liquida en esta misma petición. Solo la confirma el aviso
    // firmado de la pasarela (o su consulta de estado). La captura síncrona es de
    // la taquilla, que cobra con su terminal o en efectivo.
    if (dto.untrustedRequest && !centumAccount && !asyncBanorte) {
      throw new ForbiddenException('Este método de pago no está disponible en la compra en línea.');
    }
    // Banorte sin credenciales (modo demo) no cobra: en el servidor no se abre la
    // orden con él. Antes el comprador la «confirmaba» solo (`demo-confirm`).
    if (asyncBanorte && getBanorteConfig().isDemo && !demoPaymentsAllowed()) {
      throw new ForbiddenException(
        'Este método de pago no está disponible por ahora. Paga con tarjeta.'
      );
    }

    const providerGateway = centumAccount
      ? PaymentGateway.CENTUMPAY
      : providerId === 'banorte'
        ? PaymentGateway.BANORTE
        : PaymentGateway.CASH;
    // Lo que Black Ticket le descuenta al promotor sale de las mismas líneas que cobró: la comisión sobre el boleto
    // (0 % por omisión desde el 16-12-2026, decisión de Adam) y el cargo por servicio cuando el promotor lo absorbe.
    const commissionAmount = isComp ? 0 : promoterCharges(chargeLines);
    // Un solo reloj para orden, intent y hold: si el intent dura más que la
    // reserva, prometemos un plazo que el inventario no respeta (ver
    // common/payment-window.ts).
    const payBy = paymentDeadline(method);
    const intentMetadata = {
      publicId,
      holdIds,
      items: pricedLines.map((l) => ({ offerId: l.offerId, holdIds: l.holdIds })),
    };
    // Se devuelve una sola vez, en la respuesta de creación; en BD solo el hash.
    const accessToken = randomBytes(32).toString('base64url');

    const openOrder = () =>
      this.prisma.$transaction(
        async (tx) => {
          const created = await tx.order.create({
            data: {
              publicId,
              organizationId: event.organizationId,
              eventId: event.id,
              userId,
              status: OrderStatus.PENDING,
              buyerEmail: dto.buyerEmail,
              buyerName,
              buyerPhone: dto.buyerPhone,
              subtotal,
              fees,
              taxAmount,
              totalAmount,
              discountAmount,
              promotionId,
              commissionAmount,
              currency: event.currency,
              channel,
              cashierId,
              expiresAt: payBy,
              paymentMethod: payMethodEnum,
              accessTokenHash: this.hashToken(accessToken),
              accessTokenAt: new Date(),
              ...(clientSaleId ? { clientSaleId } : {}),
              ...(Object.keys(posOps).length ? ({ posOps } as Record<string, unknown>) : {}),
              chargeLines: frozenLines as unknown as Prisma.InputJsonValue,
              // Una partida por zona y tipo de comprador. El nombre y la nota del tipo se copian:
              // el boleto vendido conserva lo que se vendió aunque el tipo cambie después.
              items: {
                create: pricedLines.flatMap((line) =>
                  line.slots.map((slot) => ({
                    offerId: line.offerId,
                    quantity: slot.quantity,
                    unitPrice: slot.unitPrice,
                    unitFees: slot.unitFees,
                    subtotal: slot.subtotal,
                    ...(slot.buyerType
                      ? {
                          buyerTypeId: slot.buyerType.id,
                          buyerTypeName: slot.buyerType.name,
                          buyerTypeDoorNote: slot.buyerType.doorNote,
                        }
                      : {}),
                  }))
                ),
              },
            } as Parameters<typeof tx.order.create>[0]['data'],
            include: { items: true },
          });

          // Reclamo atómico de los apartados: si otra orden PENDING ya los tiene, esta transacción se
          // deshace entera (409) y no se llega a ninguna pasarela. Ver hold-claim.ts.
          await claimHolds(tx, { orderId: created.id, eventId: event.id, holdIds });

          // El intent se persiste también en la rama síncrona: antes solo
          // existía en la asíncrona, así que un reintento con la misma clave
          // no encontraba nada y cobraba dos veces (F1-07).
          // MSI: se guarda el plan; Banorte Payworks aún no lo cobra en el adaptador.
          const installments = resolveInstallments(
            totalAmount,
            dto.installments,
            event.organization?.settings
          );
          const intent = await tx.paymentIntent.create({
            data: {
              orderId: created.id,
              provider: providerGateway,
              amount: totalAmount,
              currency: event.currency,
              status: PaymentStatus.PENDING,
              channel,
              idempotencyKey,
              expiresAt: payBy,
              ...(installments != null ? { installments } : {}),
              // Con esto el webhook/reconciliador puede rehacer la venta.
              metadata: {
                ...intentMetadata,
                ...(installments != null
                  ? {
                      installments,
                      // Nota: el proveedor Banorte de este repo no envía MSI aún.
                      msiNote: 'plan-guardado-sin-llamada-banorte',
                    }
                  : {}),
              },
            },
          });

          // OXXO y SPEI se liquidan horas o días después. El hold nace con el
          // TTL corto de web (15 min), así que sin esto el worker devolvería la
          // butaca a la venta mientras el comprador todavía va camino del OXXO,
          // y el abono acabaría en PENDING_REFUND (F1-03). Se extiende la
          // reserva hasta la misma fecha límite que se le comunica al comprador.
          if (isDeferredMethod(method) && holdIds.length) {
            await tx.seatHold.updateMany({
              where: { id: { in: holdIds }, status: HoldStatus.ACTIVE },
              data: { expiresAt: payBy },
            });
          }

          return { created, intent };
        },
        { timeout: DB_TX_TIMEOUT_MS }
      );

    // --- Paso 1: transacción corta, solo BD. Ninguna llamada de red dentro.
    let opened: Awaited<ReturnType<typeof openOrder>>;
    try {
      opened = await openOrder();
    } catch (e) {
      // Claves `@unique` (PaymentIntent.idempotencyKey o Order.clientSaleId):
      // la petición que pierde la carrera devuelve la orden original (F1-07).
      if (this.isIdempotencyConflict(e) && (idempotencyKey || clientSaleId)) {
        const replay =
          (idempotencyKey ? await this.findByIdempotencyKey(idempotencyKey) : null) ||
          (clientSaleId ? await this.findByClientSaleId(event.organizationId, clientSaleId) : null);
        if (replay) return replay;
        throw new ConflictException('Ya existe una orden en curso con esa clave de idempotencia');
      }
      if (e instanceof HoldsClaimedError) throw holdsInAnotherOrder();
      throw e;
    }

    const order = opened.created;
    const intentRow = opened.intent;

    // Un código PS… de preventa no es una fila Promotion (no hay promotionId que el cobro
    // diferido pueda ver): se marca usado al abrir la orden, en todos los métodos de pago, para
    // que no lo reuse otra compra mientras esta espera el pago (20-12-2026).
    if (appliedPromotionCode && !promotionId) {
      await this.afterSale(order.id, 'registro de código de preventa', () =>
        this.campaigns.recordPromotionUse(dto.eventId, appliedPromotionCode)
      );
    }

    if (isComp) {
      // Una cortesía es inventario regalado: queda rastro del actor y el motivo.
      await this.audit.log({
        action: 'order.comp_issued',
        entityType: 'Order',
        entityId: order.id,
        organizationId: event.organizationId,
        userId: actor?.id ?? dto.actorUserId ?? userId,
        metadata: {
          publicId,
          channel,
          quantity: holds.length,
          reason: dto.compReason || 'house',
          actorRole: actor?.role ?? dto.actorRole ?? 'internal',
          cashierId,
        },
        ipAddress: dto.ipAddress,
      });
    }

    await this.quotas.consume(dto.eventId, channel, holds.length);

    // --- Paso 2: red, fuera de toda transacción. Una llamada HTTP dentro de
    // `$transaction` retiene una conexión del pool durante todo el viaje.
    if (centumAccount && this.gateways) {
      let intent;
      try {
        intent = await this.gateways.provider.createIntent({
          amount: totalAmount,
          currency: event.currency,
          orderId: order.id,
          channel: channelType,
          buyerEmail: dto.buyerEmail,
          buyerName,
          metadata: {
            publicId: order.publicId,
            eventName: event.title,
            quantity: String(holds.length),
          },
          idempotencyKey,
          account: centumAccount,
        });
      } catch (e) {
        // Sin venta creada en CentumPay no hubo cobro: la orden falla y suelta el inventario.
        await this.prisma.$transaction([
          this.prisma.order.update({
            where: { id: order.id },
            data: { status: OrderStatus.FAILED },
          }),
          this.prisma.paymentIntent.update({
            where: { id: intentRow.id },
            data: { status: PaymentStatus.FAILED },
          }),
        ]);
        throw new BadRequestException(e instanceof Error ? e.message : 'CentumPay no respondió');
      }
      await this.prisma.paymentIntent.update({
        where: { id: intentRow.id },
        data: {
          externalId: intent.externalId ?? intent.intentId,
          metadata: {
            ...intentMetadata,
            intentId: intent.intentId,
            gatewayAccountId: centumAccount.id,
            ...(intent.metadata as object),
          },
        },
      });
      const full = await this.prisma.order.findUnique({
        where: { id: order.id },
        include: { items: true, event: true },
      });
      if (!full) throw new NotFoundException('Order not found');
      return {
        ...withoutAccessHashes(full),
        accessToken,
        // El navegador que compra queda confirmado: no se le pide código.
        deviceToken: issueDeviceToken(order.id).deviceToken,
        paymentAction: {
          gateway: 'CENTUMPAY',
          intentId: intent.intentId,
          redirectUrl: intent.redirectUrl,
          metadata: intent.metadata,
          status: 'PENDING_PAYMENT',
        },
      };
    }

    if (asyncBanorte) {
      const intent = await banorte.createIntent({
        amount: totalAmount,
        currency: event.currency,
        orderId: order.id,
        channel: 'WEB',
        buyerEmail: dto.buyerEmail,
        buyerName,
        paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO',
        metadata: {
          publicId: order.publicId,
          ...(intentRow.installments != null
            ? { installments: String(intentRow.installments) }
            : {}),
        },
        idempotencyKey,
        installments: intentRow.installments ?? undefined, // ENCARGO08_MSI
      });

      await this.prisma.paymentIntent.update({
        where: { id: intentRow.id },
        data: {
          externalId: intent.externalId ?? intent.intentId,
          metadata: {
            ...intentMetadata,
            intentId: intent.intentId,
            ...(intent.metadata as object),
          },
        },
      });

      const full = await this.prisma.order.findUnique({
        where: { id: order.id },
        include: { items: true, event: true },
      });
      if (!full) throw new NotFoundException('Order not found');

      // OXXO y SPEI se pagan fuera de línea, horas o días después. El correo es
      // la única copia duradera de la referencia y de la fecha límite para
      // quien compra sin cuenta, así que va con la credencial en claro que
      // acabamos de generar: sin ella el enlace de la orden daría 403.
      if (isDeferredMethod(method)) {
        await this.afterSale(order.id, 'aviso de pago pendiente', () =>
          this.notifications.enqueuePaymentPending(order.id, dto.buyerEmail, {
            accessToken,
          })
        );
      }

      return {
        ...withoutAccessHashes(full),
        accessToken,
        // Igual que CentumPay: sin esto, quien paga como invitado no veía su QR en el mismo navegador.
        deviceToken: issueDeviceToken(order.id).deviceToken,
        paymentAction: {
          gateway: 'BANORTE',
          intentId: intent.intentId,
          redirectUrl: intent.redirectUrl,
          reference: intent.reference,
          metadata: intent.metadata,
          status: 'PENDING_PAYMENT',
        },
      };
    }

    const intent = await provider.createIntent({
      amount: totalAmount,
      currency: event.currency,
      orderId: order.id,
      channel: channelType,
      buyerEmail: dto.buyerEmail,
      buyerName,
      paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO' | 'CASH',
      metadata: {
        publicId: order.publicId,
        ...(intentRow.installments != null ? { installments: String(intentRow.installments) } : {}),
      },
      idempotencyKey,
      installments: intentRow.installments ?? undefined,
    });

    const capture = await provider.capture(intent.intentId, intent.externalId);
    if (!capture.success) {
      // No hubo cobro: orden e intent quedan FAILED para que ni el
      // reconciliador ni un reintento los reactiven.
      await this.prisma.$transaction([
        this.prisma.order.update({
          where: { id: order.id },
          data: { status: OrderStatus.FAILED },
        }),
        this.prisma.paymentIntent.update({
          where: { id: intentRow.id },
          data: { status: PaymentStatus.FAILED, externalId: intent.externalId ?? intent.intentId },
        }),
      ]);
      throw new BadRequestException(capture.error ?? 'Payment capture failed');
    }

    // --- Paso 3: liquidación, otra transacción corta.
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const payment = await tx.payment.create({
            data: {
              gateway: providerGateway,
              externalId: capture.externalId,
              status: PaymentStatus.COMPLETED,
              amount: totalAmount,
              currency: event.currency,
              method: payMethodEnum,
              processedAt: new Date(),
              metadata: { pricingRules: appliedRules as object[] },
            },
          });

          await tx.order.update({
            where: { id: order.id },
            data: {
              status: OrderStatus.COMPLETED,
              paymentId: payment.id,
              completedAt: new Date(),
            },
          });

          await tx.paymentIntent.update({
            where: { id: intentRow.id },
            data: { status: PaymentStatus.COMPLETED, externalId: capture.externalId },
          });

          // Varias partidas por zona (general y tipos): cada boleto va a la que aún no está llena.
          const pickItem = makeOrderItemPicker(order.items);
          for (const line of pricedLines) {
            for (const hold of line.holds) {
              const orderItem = pickItem(line.offerId);
              if (!orderItem) continue;
              // El hold pudo caducar mientras el proveedor cobraba; el estado
              // del boleto es el guard real, así que aquí no se aborta.
              await tx.seatHold.updateMany({
                where: { id: hold.id, status: HoldStatus.ACTIVE },
                data: { status: HoldStatus.CONVERTED },
              });
              if (hold.seatId) {
                // Sin `status: HELD` en el where esto reescribía boletos ya
                // vendidos a otro comprador, borrándole el código (F1-02b).
                const claimed = await tx.ticket.updateMany({
                  where: {
                    eventId: dto.eventId,
                    seatId: hold.seatId,
                    status: TicketStatus.HELD,
                  },
                  data: {
                    status: TicketStatus.SOLD,
                    buyerEmail: dto.buyerEmail,
                    buyerName,
                    code: generateTicketCode(),
                    orderItemId: orderItem.id,
                  },
                });
                if (claimed.count !== 1) {
                  throw new ConflictException(
                    `El boleto del asiento ${hold.seatId} ya no está disponible`
                  );
                }
              } else {
                await this.claimGeneralAdmissionTicket(tx, {
                  eventId: dto.eventId,
                  offerId: line.offerId,
                  orderItemId: orderItem.id,
                  buyerEmail: dto.buyerEmail,
                  buyerName,
                });
              }
            }
            await tx.offer.update({
              where: { id: line.offerId },
              data: {
                soldQuantity: { increment: line.quantity },
                remainingQuantity: { decrement: line.quantity },
              },
            });
          }
        },
        { timeout: DB_TX_TIMEOUT_MS }
      );
    } catch (e) {
      // El dinero ya está capturado: el intent se queda PENDING y este evento
      // es el rastro que necesita el reconciliador. Nunca cobro sin registro.
      await this.audit.log({
        action: 'order.settlement_failed',
        entityType: 'Order',
        entityId: order.id,
        organizationId: event.organizationId,
        userId,
        metadata: {
          publicId,
          channel,
          totalAmount,
          gateway: providerGateway,
          externalId: capture.externalId,
          reason: e instanceof Error ? e.message : String(e),
        },
        ipAddress: dto.ipAddress,
      });
      throw e;
    }

    await this.audit.log({
      action: 'order.completed',
      entityType: 'Order',
      entityId: order.id,
      organizationId: event.organizationId,
      userId,
      metadata: { publicId, channel, totalAmount, fraudScore: fraudResult.score, affiliateRef },
      ipAddress: dto.ipAddress,
    });

    // El token en claro solo existe en esta petición (en BD queda su hash), y el
    // correo es el único sitio donde puede recibirlo quien compró sin cuenta:
    // sin él, el enlace a la orden le devuelve 403 y se queda sin boletos.
    await this.afterSale(order.id, 'correo de confirmación', () =>
      this.notifications.enqueueOrderConfirmation(order.id, dto.buyerEmail, buyerName, {
        accessToken,
      })
    );

    if (appliedPromotionCode && promotionId) {
      await this.afterSale(order.id, 'registro de uso de promoción', () =>
        this.campaigns.recordPromotionUse(dto.eventId, appliedPromotionCode)
      );
    }
    if (!compRequested) {
      await this.afterSale(order.id, 'saldo de lealtad', () =>
        this.campaigns.awardLoyaltyForPaidOrder(userId, dto.eventId)
      );
    }

    const full = await this.prisma.order.findUnique({
      where: { id: order.id },
      include: { items: { include: { tickets: true } }, payment: true, event: true },
    });
    if (!full) throw new NotFoundException('Order not found');
    // El navegador que compra queda confirmado: no se le pide código.
    return {
      ...withoutAccessHashes(full),
      accessToken,
      deviceToken: issueDeviceToken(order.id).deviceToken,
    };
  }

  /**
   * Toma un boleto GA que siga realmente HELD. Los holds de admisión general no
   * apuntan a una fila concreta: cualquier boleto HELD de la oferta sirve. Con
   * `FOR UPDATE SKIP LOCKED` cada venta concurrente toma una fila distinta en
   * un solo paso; el bucle anterior (findFirst + updateMany, 5 intentos) hacía
   * que cientos de ventas eligieran la misma fila y, al agotar los intentos,
   * rechazaba a compradores con apartado válido (26 de 200 en la prueba de
   * carga con 2,000 compradores).
   */
  private async claimGeneralAdmissionTicket(
    tx: Prisma.TransactionClient,
    params: {
      eventId: string;
      offerId: string;
      orderItemId: string;
      buyerEmail: string;
      buyerName: string;
    }
  ) {
    const claimed = await tx.$queryRaw<Array<{ id: string }>>`
      UPDATE "Ticket"
         SET status = 'SOLD'::"TicketStatus",
             "buyerEmail" = ${params.buyerEmail},
             "buyerName" = ${params.buyerName},
             code = ${generateTicketCode()},
             "orderItemId" = ${params.orderItemId},
             "updatedAt" = now()
       WHERE id = (
         SELECT id FROM "Ticket"
          WHERE "eventId" = ${params.eventId}
            AND "offerId" = ${params.offerId}
            AND status = 'HELD'::"TicketStatus"
          ORDER BY id
          LIMIT 1
            FOR UPDATE SKIP LOCKED
       )
      RETURNING id`;
    if (claimed.length === 1) return;
    throw new ConflictException('Ya no hay boletos disponibles para esa oferta');
  }

  /** Rol efectivo del actor: el JWT solo trae `sub`, así que se lee de BD. */
  private async resolveActor(userId?: string) {
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, active: true, organizationId: true },
    });
    return user?.active ? user : null;
  }

  /** Reintento con la misma clave: devuelve la orden ya creada. */
  private async findByIdempotencyKey(key: string) {
    const existing = await this.prisma.paymentIntent.findUnique({
      where: { idempotencyKey: key },
    });
    if (!existing?.orderId) return null;
    return this.prisma.order.findUnique({
      where: { id: existing.orderId },
      include: { items: { include: { tickets: true } }, payment: true },
    });
  }

  /** POS client sale: unique per org on Order.clientSaleId. */
  private async findByClientSaleId(organizationId: string, clientSaleId: string) {
    return this.prisma.order.findUnique({
      where: {
        organizationId_clientSaleId: { organizationId, clientSaleId },
      },
      include: { items: { include: { tickets: true } }, payment: true },
    });
  }

  private resolveClientSaleId(posOps: Record<string, unknown> | undefined): string | undefined {
    const fromOps = typeof posOps?.clientSaleId === 'string' ? posOps.clientSaleId.trim() : '';
    return fromOps || undefined;
  }

  private isIdempotencyConflict(e: unknown) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
    const target = e.meta?.target;
    const hay = Array.isArray(target) ? target.join(',') : String(target ?? '');
    return hay.includes('idempotencyKey') || hay.includes('clientSaleId');
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * Ejecuta un efecto posterior a la venta sin dejar que tumbe la venta.
   *
   * El cobro ya se hizo y los boletos ya están emitidos: si falla encolar un
   * correo, la respuesta correcta NO es un 500. Con Redis caído, `enqueue…`
   * lanzaba `MaxRetriesPerRequestError` y el comprador recibía «error» sobre una
   * compra que en realidad había prosperado — el peor resultado posible, porque
   * lo normal es que vuelva a intentarlo y pague dos veces.
   *
   * Se registra con el identificador de la orden para poder reenviar a mano.
   */
  private async afterSale(orderId: string, what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      this.logger.error(
        `Orden ${orderId} completada, pero falló «${what}»: ` +
          `${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /** Group holds into offer lines (explicit items[] or legacy offerId + holdIds). */
  private async resolveOrderLines(dto: {
    eventId: string;
    offerId?: string;
    holdIds?: string[];
    items?: { offerId: string; holdIds: string[] }[];
  }) {
    const groups: {
      offerId: string;
      holdIds: string[];
      holds: Awaited<ReturnType<PrismaService['seatHold']['findMany']>>;
    }[] = [];

    if (dto.items?.length) {
      for (const item of dto.items) {
        if (!item.offerId || !item.holdIds?.length) continue;
        const holds = await this.prisma.seatHold.findMany({
          where: {
            id: { in: item.holdIds },
            eventId: dto.eventId,
            status: HoldStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
        });
        if (holds.length !== item.holdIds.length) {
          throw new BadRequestException('Invalid or expired holds');
        }
        for (const hold of holds) {
          const offerId = await this.offerIdForHold(hold, item.offerId);
          if (offerId !== item.offerId) {
            throw new BadRequestException('Hold/offer mismatch');
          }
        }
        groups.push({ offerId: item.offerId, holdIds: item.holdIds, holds });
      }
      return groups;
    }

    const flatIds = dto.holdIds ?? [];
    if (!flatIds.length) throw new BadRequestException('holdIds or items required');
    const holds = await this.prisma.seatHold.findMany({
      where: {
        id: { in: flatIds },
        eventId: dto.eventId,
        status: HoldStatus.ACTIVE,
        expiresAt: { gt: new Date() },
      },
    });
    if (holds.length !== flatIds.length) {
      throw new BadRequestException('Invalid or expired holds');
    }

    const byOffer = new Map<string, typeof holds>();
    for (const hold of holds) {
      const offerId = await this.offerIdForHold(hold, dto.offerId);
      if (!offerId) throw new BadRequestException('Could not resolve offer for hold');
      const list = byOffer.get(offerId) ?? [];
      list.push(hold);
      byOffer.set(offerId, list);
    }
    for (const [offerId, list] of byOffer) {
      groups.push({ offerId, holdIds: list.map((h) => h.id), holds: list });
    }
    return groups;
  }

  /**
   * Oferta que se cobra por un hold. En asiento numerado manda la oferta del
   * boleto de ese asiento EN ESE EVENTO (el seatId se repite entre funciones del
   * mismo recinto): antes ganaba `hold.offerId`, que venía del request, y un
   * asiento de Luneta se cobraba al precio de Balcón.
   */
  private async offerIdForHold(
    hold: { seatId: string | null; offerId: string | null; eventId: string },
    fallback?: string
  ) {
    if (hold.seatId) {
      const ticket = await this.prisma.ticket.findFirst({
        where: { eventId: hold.eventId, seatId: hold.seatId },
        select: { offerId: true },
      });
      if (ticket?.offerId) return ticket.offerId;
    }
    return hold.offerId ?? fallback;
  }

  /** Lectura cruda para uso interno: NO autoriza. Fuera usa `getForRequester`. */
  async getByPublicId(publicId: string) {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      include: {
        items: {
          include: {
            tickets: true,
            offer: { select: { id: true, name: true, zone: true, basePrice: true } },
          },
        },
        event: {
          include: {
            venue: { select: { id: true, name: true, city: true, address: true } },
          },
        },
        payment: true,
        // El comprador necesita ver su reembolso: importe, estado y desde
        // cuándo corre el plazo. Sin esto la interfaz solo puede mostrar un
        // mensaje genérico derivado del estado de la orden.
        //
        // Se seleccionan campos, NO el modelo entero: `requestedBy` y
        // `processedBy` identifican a personal interno y no salen nunca de
        // aquí. `notes` sí se lee, pero no se publica en crudo: pasa por
        // `buyerVisibleRefundNote` más abajo.
        //
        // Ascendente a propósito: quien consume esto toma la ÚLTIMA fila como
        // la que manda. En descendente esa posición la ocupa la más antigua y
        // el plazo se calcularía desde la fecha equivocada.
        refunds: {
          select: {
            id: true,
            amount: true,
            reason: true,
            status: true,
            notes: true,
            requestedAt: true,
            processedAt: true,
            // Cuenta para devolución SPEI/OXXO: la CLABE sale enmascarada en
            // `toBuyerRefund`; titular y fecha le dicen que ya la dio.
            payoutClabe: true,
            payoutAccountHolder: true,
            payoutClabeAt: true,
          },
          orderBy: { requestedAt: 'asc' },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    const pendingIntent = await this.prisma.paymentIntent.findFirst({
      where: { orderId: order.id },
      orderBy: { createdAt: 'desc' },
    });
    return {
      ...order,
      // El JSON guardado trae datos de edición; solo sale el contrato público del arte.
      event: { ...order.event, artwork: publicArtwork(order.event.artwork) },
      refunds: order.refunds.map(toBuyerRefund),
      pendingPayment: pendingIntent
        ? {
            reference: pendingIntent.externalId,
            status: pendingIntent.status,
            metadata: pendingIntent.metadata,
          }
        : null,
    };
  }

  /**
   * Vista completa (PII del comprador incluida) para quien acredite acceso.
   * El `publicId` por sí solo dejó de ser credencial (F2-01).
   */
  async getForRequester(publicId: string, requester: OrderRequester) {
    const order = await this.getByPublicId(publicId);
    const via = await this.assertOrderAccess(order, requester);
    // Con solo el enlace del correo se ve la compra, no los códigos de los boletos:
    // esos piden el teléfono confirmado (código de 6 dígitos al correo).
    const deviceVerified = via === 'account' || verifyDeviceToken(requester.deviceToken, order.id);
    // El token nunca vuelve en una lectura: solo se entregó al crear la orden.
    const {
      accessTokenHash: _hash,
      accessTokenAt: _issuedAt,
      accessTokenPrevHash: _prev,
      ...safe
    } = order;
    void _prev;
    // Auditoría 19-12-2026: `ticket.code` se teclea en la puerta; el comprador original
    // no debe verlo en boletos que ya transfirió o revendió.
    const held = new Set((await this.ticketsHeldByRequester(order, requester)).map((t) => t.id));
    const items = safe.items.map((item) => ({
      ...item,
      tickets: item.tickets.map((t) =>
        held.has(t.id)
          ? deviceVerified
            ? t
            : { ...t, code: null }
          : { ...t, code: null, transferred: true }
      ),
    }));
    const policies = await this.deadlineDaysByOrg([order.organizationId]);
    return {
      ...safe,
      items,
      deviceVerified,
      ...this.buyerDeadlineDays(order.organizationId, policies),
    };
  }

  /**
   * Tarjeta rechazada en CentumPay: el comprador vuelve a intentar con otra tarjeta sobre la MISMA
   * orden mientras sus lugares sigan apartados. Un rechazo no suelta lugares (solo vence el apartado);
   * aquí se abre una venta nueva en CentumPay y la orden vuelve a PENDING. Tope de intentos para no
   * servir de banco de pruebas de tarjetas robadas.
   */
  async retryCardPayment(publicId: string, requester: OrderRequester) {
    const safe = await this.authorizeBuyerAction(publicId, requester);
    const order = await this.prisma.order.findUnique({
      where: { id: safe.id },
      include: { event: { select: { title: true, organizationId: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== OrderStatus.FAILED && order.status !== OrderStatus.PENDING) {
      throw new ConflictException('Esta orden ya no admite otro intento de pago.');
    }
    // Solo tras un rechazo: con una venta abierta se reusa (abajo) y nunca se abren dos a la vez.
    const intents = await this.prisma.paymentIntent.findMany({
      where: { orderId: order.id, provider: PaymentGateway.CENTUMPAY },
      orderBy: { createdAt: 'desc' },
    });
    const latest = intents[0];
    if (!latest) throw new ConflictException('Esta orden no se paga con tarjeta en línea.');
    const latestMeta = (latest.metadata as Record<string, unknown> | null) ?? {};
    // Doble clic o dos pestañas: si ya hay una venta abierta, se reusa.
    if (
      order.status === OrderStatus.PENDING &&
      latest.status === PaymentStatus.PENDING &&
      typeof latestMeta.redirectUrl === 'string'
    ) {
      return { status: order.status, redirectUrl: latestMeta.redirectUrl, retried: false };
    }
    if (order.status !== OrderStatus.FAILED) {
      throw new ConflictException('Tu pago sigue en curso. Espera unos segundos.');
    }
    if (intents.length > CARD_RETRY_MAX) {
      throw new ConflictException(
        'Ya intentaste pagar varias veces. Elige tus lugares de nuevo o usa otro método de pago.'
      );
    }
    const holdIds = Array.isArray(latestMeta.holdIds)
      ? (latestMeta.holdIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const holds = holdIds.length
      ? await this.prisma.seatHold.findMany({
          where: { id: { in: holdIds } },
          select: { id: true, status: true, expiresAt: true },
        })
      : [];
    const now = Date.now();
    const alive =
      holds.length === holdIds.length &&
      holds.length > 0 &&
      holds.every(
        (h) => h.status === HoldStatus.ACTIVE && h.expiresAt.getTime() - now > CARD_RETRY_MIN_MS
      );
    if (!alive) {
      throw new ConflictException(
        'Tus lugares ya se liberaron o les queda muy poco tiempo. Elígelos de nuevo para pagar.'
      );
    }
    const holdsUntil = new Date(Math.min(...holds.map((h) => h.expiresAt.getTime())));
    const account = this.gateways ? await this.gateways.accountForSale(order.organizationId) : null;
    if (!account || !this.gateways) {
      throw new ConflictException('El pago con tarjeta no está disponible en este momento.');
    }

    const attempt = intents.length + 1;
    const opened = await this.prisma
      .$transaction(async (tx) => {
        // Mismo bloqueo que el rechazo de CentumPay (PaymentService.failOrderIfLatestCentum).
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
        // Solo una petición gana: la otra ya no encuentra la orden en FAILED. Las ventas anteriores
        // NO se cierran: la conciliación las sigue consultando por si CentumPay aún las cobra.
        const moved = await tx.order.updateMany({
          where: { id: order.id, status: OrderStatus.FAILED },
          data: { status: OrderStatus.PENDING, expiresAt: holdsUntil },
        });
        if (moved.count === 0) throw new ConflictException('La orden acaba de cambiar.');
        // Mientras la orden estuvo FAILED otra pudo reclamar estos lugares: se vuelve a reclamar aquí.
        await claimHolds(tx, { orderId: order.id, eventId: order.eventId, holdIds });
        return tx.paymentIntent.create({
          data: {
            orderId: order.id,
            provider: PaymentGateway.CENTUMPAY,
            amount: order.totalAmount,
            currency: order.currency,
            status: PaymentStatus.PENDING,
            channel: latest.channel,
            idempotencyKey: `retry:${order.id}:${attempt}`,
            expiresAt: holdsUntil,
            metadata: {
              publicId: order.publicId,
              holdIds,
              items: (latestMeta.items ?? []) as Prisma.InputJsonValue,
              retryOf: latest.id,
              attempt,
            },
          },
        });
      })
      .catch((e: unknown) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new ConflictException('La orden acaba de cambiar.');
        }
        if (e instanceof HoldsClaimedError) throw holdsInAnotherOrder();
        throw e;
      });

    let intent;
    try {
      intent = await this.gateways.provider.createIntent({
        amount: Number(order.totalAmount),
        currency: order.currency,
        // CentumPay guarda `my_id`; cada intento lleva el suyo para no chocar con la venta rechazada.
        orderId: `${order.id}-r${attempt}`,
        channel: order.channel as SalesChannelType,
        buyerEmail: order.buyerEmail,
        buyerName: order.buyerName ?? undefined,
        metadata: {
          publicId: order.publicId,
          eventName: order.event?.title ?? '',
          quantity: String(holdIds.length),
        },
        idempotencyKey: opened.idempotencyKey ?? undefined,
        account,
      });
    } catch (e) {
      await this.prisma.$transaction([
        this.prisma.paymentIntent.update({
          where: { id: opened.id },
          data: { status: PaymentStatus.FAILED },
        }),
        this.prisma.order.updateMany({
          where: { id: order.id, status: OrderStatus.PENDING },
          data: { status: OrderStatus.FAILED },
        }),
      ]);
      throw new BadRequestException(e instanceof Error ? e.message : 'CentumPay no respondió');
    }
    await this.prisma.paymentIntent.update({
      where: { id: opened.id },
      data: {
        externalId: intent.externalId ?? intent.intentId,
        metadata: {
          ...((opened.metadata as Record<string, unknown>) ?? {}),
          intentId: intent.intentId,
          gatewayAccountId: account.id,
          ...(intent.metadata as object),
        },
      },
    });
    await this.audit.log({
      action: 'order.card_retry',
      entityType: 'Order',
      entityId: order.id,
      organizationId: order.organizationId,
      userId: order.userId ?? undefined,
      metadata: { publicId: order.publicId, attempt, holdsUntil: holdsUntil.toISOString() },
    });
    return {
      status: OrderStatus.PENDING,
      redirectUrl: intent.redirectUrl,
      holdsUntil: holdsUntil.toISOString(),
      retried: true,
    };
  }

  async authorizeBuyerAction(publicId: string, requester: OrderRequester) {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        status: true,
        userId: true,
        buyerEmail: true,
        buyerName: true,
        paymentMethod: true,
        accessTokenHash: true,
        accessTokenAt: true,
        accessTokenPrevHash: true,
        payment: { select: { method: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    await this.assertOrderAccess(order, requester);
    const {
      accessTokenHash: _hash,
      accessTokenAt: _issuedAt,
      accessTokenPrevHash: _prev,
      ...safe
    } = order;
    void _prev;
    return safe;
  }

  /**
   * Sondeo público del checkout: solo lo justo para saber si ya se pagó.
   * Sin importes ni método de pago, que es PII de la compra.
   */
  async getStatus(publicId: string) {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      select: {
        publicId: true,
        status: true,
        completedAt: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  /**
   * Concede acceso al dueño de la orden, al correo del comprador o a quien
   * presente el token de acceso vigente que se envió por correo.
   */
  async assertOrderAccess(
    order: {
      userId: string | null;
      buyerEmail: string;
      accessTokenHash: string | null;
      accessTokenAt: Date | null;
      accessTokenPrevHash?: string | null;
    },
    requester: OrderRequester
  ): Promise<'account' | 'link'> {
    if (requester.userId && order.userId === requester.userId) return 'account';

    let email = requester.email;
    if (!email && requester.userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: requester.userId },
        select: { email: true },
      });
      email = user?.email;
    }
    if (email && email.toLowerCase() === order.buyerEmail.toLowerCase()) return 'account';

    if (requester.accessToken && order.accessTokenHash && order.accessTokenAt) {
      const fresh = Date.now() - order.accessTokenAt.getTime() < ACCESS_TOKEN_TTL_MS;
      if (fresh && this.tokenMatches(requester.accessToken, order.accessTokenHash)) return 'link';
      // El enlace anterior vale 24 h desde la rotación (correo de confirmación).
      const inGrace = Date.now() - order.accessTokenAt.getTime() < PREV_ACCESS_TOKEN_GRACE_MS;
      if (
        inGrace &&
        order.accessTokenPrevHash &&
        this.tokenMatches(requester.accessToken, order.accessTokenPrevHash)
      ) {
        return 'link';
      }
    }

    throw new ForbiddenException('No tienes acceso a esta orden');
  }

  /**
   * Enlace nuevo de la orden para mandarlo por WhatsApp o correo desde taquilla
   * (`{WEB_URL}/orders/{publicId}?t=…`). El texto del token solo existe al crearlo, así
   * que se rota como en el correo de confirmación: el anterior sigue valiendo 24 h.
   * Abre la orden, no los boletos: para ver el QR sigue pidiendo el código del correo.
   */
  async mintShareLink(orderId: string): Promise<{ shareUrl: string; accessToken: string }> {
    const token = randomBytes(32).toString('base64url');
    const previous = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { publicId: true, accessTokenHash: true },
    });
    if (!previous) throw new NotFoundException('Order not found');
    await this.prisma.order.update({
      where: { id: orderId },
      data: {
        accessTokenHash: this.hashToken(token),
        accessTokenAt: new Date(),
        accessTokenPrevHash: previous.accessTokenHash ?? null,
      },
    });
    return { shareUrl: orderShareUrl(previous.publicId, token), accessToken: token };
  }

  /**
   * QR, cartera y PDF: la credencial de entrada. Con cuenta basta la sesión; con
   * el enlace del correo hace falta además el teléfono confirmado (Adam, 19-12-2026:
   * «si no cualquiera con ese link puede entrar»).
   */
  async assertTicketAccess(
    order: Parameters<OrdersService['assertOrderAccess']>[0] & { id: string },
    requester: OrderRequester
  ) {
    const via = await this.assertOrderAccess(order, requester);
    if (via === 'account' || verifyDeviceToken(requester.deviceToken, order.id)) return;
    throw new ForbiddenException({
      statusCode: 403,
      code: DEVICE_REQUIRED_CODE,
      message:
        'Confirma este teléfono con el código que te mandamos al correo para ver tus boletos.',
    });
  }

  private tokenMatches(token: string, expectedHash: string) {
    const digest = Buffer.from(this.hashToken(token));
    const expected = Buffer.from(expectedHash);
    return digest.length === expected.length && timingSafeEqual(digest, expected);
  }

  async listForUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const orders = await this.prisma.order.findMany({
      where: user ? { OR: [{ userId }, { buyerEmail: user.email }] } : { userId },
      orderBy: { createdAt: 'desc' },
      // Antes 50: un comprador frecuente perdía sus órdenes viejas sin aviso.
      take: 200,
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            // «Mis boletos» tiene que poder avisar de un evento cancelado sin
            // que el comprador entre orden por orden.
            status: true,
            cancelledAt: true,
            cancellationReason: true,
            image: true,
            artwork: true,
            venue: { select: { name: true, city: true } },
          },
        },
        // Mismo criterio y mismo orden que el detalle: solo lo que es del
        // comprador, con la nota recortada, y ascendente para que la última
        // fila sea de verdad la más reciente.
        //
        // Con esto «Mis boletos» puede decir el importe devuelto —y separar la
        // bonificación— en vez de enseñar el total de la orden, que en una
        // devolución parcial es sencillamente otra cifra.
        refunds: {
          select: {
            id: true,
            amount: true,
            reason: true,
            status: true,
            notes: true,
            requestedAt: true,
            processedAt: true,
            // Cuenta para devolución SPEI/OXXO: la CLABE sale enmascarada en
            // `toBuyerRefund`; titular y fecha le dicen que ya la dio.
            payoutClabe: true,
            payoutAccountHolder: true,
            payoutClabeAt: true,
          },
          orderBy: { requestedAt: 'asc' },
        },
        items: {
          select: {
            quantity: true,
            tickets: {
              select: {
                id: true,
                code: true,
                status: true,
                section: true,
                row: true,
                seatNumber: true,
                buyerEmail: true,
              },
            },
          },
        },
      },
    });
    const policies = await this.deadlineDaysByOrg(orders.map((order) => order.organizationId));
    const lower = (value?: string | null) => value?.trim().toLowerCase() || null;
    return orders.map((order) => ({
      ...order,
      event: { ...order.event, artwork: liteArtworkOf(order.event.artwork) },
      // Un boleto que ya cambió de portador (transferido o revendido) se marca y va sin código: `ticket.code` se
      // teclea en la puerta. Tampoco se dice de quién es ahora. Mismo trato que `getForRequester`.
      items: order.items.map((item) => ({
        ...item,
        tickets: item.tickets.map(({ buyerEmail, ...ticket }) =>
          (lower(buyerEmail) ?? lower(order.buyerEmail)) === lower(order.buyerEmail)
            ? ticket
            : { ...ticket, code: null, transferred: true }
        ),
      })),
      refunds: order.refunds.map(toBuyerRefund),
      ...this.buyerDeadlineDays(order.organizationId, policies),
    }));
  }

  /** Días que el correo ya usa, para que la web prometa la misma fecha. */
  private async deadlineDaysByOrg(organizationIds: string[]) {
    const ids = [...new Set(organizationIds)];
    const map = new Map<string, { settlementBusinessDays: number; bankBusinessDays: number }>();
    if (ids.length === 0) return map;
    const rows = await this.prisma.organization.findMany({
      where: { id: { in: ids } },
      select: { id: true, settings: true },
    });
    for (const row of rows) {
      const policy = deadlinesFromSettings(row.settings);
      map.set(row.id, {
        settlementBusinessDays: policy.settlementBusinessDays,
        bankBusinessDays: policy.bankBusinessDays,
      });
    }
    return map;
  }

  private buyerDeadlineDays(
    organizationId: string,
    policies: Map<string, { settlementBusinessDays: number; bankBusinessDays: number }>
  ) {
    const found = policies.get(organizationId);
    if (found) return found;
    const fallback = deadlinesFromSettings(null);
    return {
      settlementBusinessDays: fallback.settlementBusinessDays,
      bankBusinessDays: fallback.bankBusinessDays,
    };
  }

  /**
   * Boletos de la orden que HOY pertenecen a quien pide.
   *
   * Comprar la orden no basta: un boleto transferido cambia de portador aunque
   * la orden siga siendo del comprador original. Sin este filtro, quien regalo
   * un boleto podia refrescar su cartera y llevarse LA CLAVE NUEVA — con lo que
   * la subida de `keyEpoch` al transferir no habria servido de nada.
   *
   * Regla: el portador es `ticket.buyerEmail` si existe; si no, el comprador de
   * la orden. Solo se entregan credenciales de boletos cuyo portador coincide
   * con el solicitante.
   */
  private async ticketsHeldByRequester(
    order: Awaited<ReturnType<OrdersService['getByPublicId']>>,
    requester: OrderRequester
  ) {
    let email = requester.email?.toLowerCase();
    if (!email && requester.userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: requester.userId },
        select: { email: true },
      });
      email = user?.email?.toLowerCase();
    }
    // Acceso por token de orden (compra de invitado): el token lo recibe el
    // correo del comprador, asi que el portador por omision es ese correo.
    if (!email) email = order.buyerEmail?.toLowerCase();

    return order.items
      .flatMap((i) => i.tickets)
      .filter((t) => {
        const portador = (t.buyerEmail ?? order.buyerEmail ?? '').toLowerCase();
        return portador === email;
      });
  }

  async getQrCodesForOrder(publicId: string, requester: OrderRequester) {
    const order = await this.getByPublicId(publicId);
    // Los QR son la credencial de entrada: mismo control que la orden.
    await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    // Única fuente de la clave de firma; en producción exige TICKET_QR_SECRET
    // propio, igual que el escáner que va a verificar estos QR.
    const secret = requireTicketQrSecret();
    const tickets = await this.ticketsHeldByRequester(order, requester);
    const mapped = await Promise.all(
      tickets.map(async (t) => {
        // Con la epoca vigente: sin ella, el QR web de un boleto transferido
        // firmaria con la clave vieja y no le funcionaria NI al nuevo dueño.
        const qrPayload = buildQrPayload(t.id, order.eventId, secret, t.keyEpoch ?? 0);
        const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 180, margin: 1 });
        return { id: t.id, code: t.code, qrPayload, qrDataUrl };
      })
    );
    return {
      publicId: order.publicId,
      eventTitle: order.event.title,
      tickets: mapped,
    };
  }

  /**
   * Cartera para la APP MOVIL: los boletos con su clave de firma.
   *
   * Es lo que permite que el QR rotativo funcione SIN CONEXION. El telefono
   * recibe la clave derivada de cada boleto —jamas el secreto maestro— y calcula
   * en local el codigo de cada ventana de 15 s. Sin esto, el comprador depende
   * de tener cobertura justo en la puerta, que es donde peor la hay: un recinto
   * lleno satura la red movil y la fila se detiene.
   *
   * Mismo control de acceso que los QR: la clave ES la credencial de entrada.
   * No se registra en logs por la misma razon.
   */
  async getWalletForOrder(publicId: string, requester: OrderRequester) {
    const order = await this.getByPublicId(publicId);
    await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }

    const secret = requireTicketQrSecret();
    const tickets = await this.ticketsHeldByRequester(order, requester);

    const venueId =
      (order.event as { venueId?: string }).venueId ??
      (order.event.venue as { id?: string } | undefined)?.id ??
      null;
    const accessZones = venueId
      ? await this.prisma.accessZone.findMany({
          where: { venueId },
          select: { name: true, slug: true },
        })
      : [];
    const offerByTicket = new Map(
      order.items.flatMap((item) =>
        item.tickets.map((t) => [t.id, item.offer?.zone ?? null] as const)
      )
    );
    const typeByTicket = new Map(
      order.items.flatMap((item) => item.tickets.map((t) => [t.id, item.buyerTypeName] as const))
    );

    const eventRow = await this.prisma.event.findUnique({
      where: { id: order.eventId },
      select: WALLET_EVENT_SELECT,
    });

    return {
      publicId: order.publicId,
      event: eventRow
        ? walletEventView(eventRow)
        : {
            id: order.eventId,
            title: order.event.title,
            startsAt: order.event.startsAt,
            venue: order.event.venue?.name ?? null,
          },
      /** Segundos que dura cada ventana; el telefono usa el mismo valor. */
      rotationSeconds: QR_ROTATION_SECONDS,
      tickets: tickets.map((t) => {
        const fields = walletTicketFields(t, offerByTicket.get(t.id) ?? null, accessZones);
        return {
          id: t.id,
          code: t.code,
          section: t.section,
          row: t.row,
          seatNumber: t.seatNumber,
          status: t.status,
          holderName: fields.holderName,
          gate: fields.gate,
          /** Tipo de comprador («Niño», «INAPAM»); null = general. */
          buyerType: typeByTicket.get(t.id) ?? null,
          /** Clave por boleto en hexadecimal. Guardala cifrada en el dispositivo. */
          signingKey: deriveTicketKeyHex(t.id, order.eventId, secret, t.keyEpoch ?? 0),
        };
      }),
    };
  }

  /**
   * Cartera del USUARIO: todos los boletos que porta hoy, tenga o no la orden.
   *
   * Es el camino del que RECIBE una transferencia: el boleto ya es suyo pero la
   * orden sigue siendo de quien lo compro, asi que `getWalletForOrder` le
   * responde 403 — correctamente. Sin esta ruta, aceptar un regalo dejaria al
   * nuevo dueño sin forma de descargar su clave de firma.
   */
  async getWalletForUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    const secret = requireTicketQrSecret();
    const tickets = await this.prisma.ticket.findMany({
      where: {
        buyerEmail: { equals: user.email, mode: 'insensitive' },
        status: { in: [TicketStatus.SOLD, TicketStatus.USED] },
      },
      include: {
        event: { select: WALLET_EVENT_SELECT },
        offer: { select: { zone: true } },
        orderItem: { select: { buyerTypeName: true } },
      },
      orderBy: { event: { startsAt: 'asc' } },
      take: 200,
    });

    // Agrupados por evento, que es como los pinta la app.
    const porEvento = new Map<
      string,
      { event: (typeof tickets)[number]['event']; tickets: typeof tickets }
    >();
    for (const t of tickets) {
      const grupo = porEvento.get(t.event.id) ?? { event: t.event, tickets: [] as typeof tickets };
      grupo.tickets.push(t);
      porEvento.set(t.event.id, grupo);
    }

    const venueIds = [
      ...new Set(tickets.map((t) => t.event.venue?.id).filter(Boolean)),
    ] as string[];
    const zones = venueIds.length
      ? await this.prisma.accessZone.findMany({
          where: { venueId: { in: venueIds } },
          select: { venueId: true, name: true, slug: true },
        })
      : [];
    const zonesByVenue = new Map<string, { name: string; slug: string }[]>();
    for (const z of zones) {
      const list = zonesByVenue.get(z.venueId) ?? [];
      list.push({ name: z.name, slug: z.slug });
      zonesByVenue.set(z.venueId, list);
    }

    return {
      rotationSeconds: QR_ROTATION_SECONDS,
      events: [...porEvento.values()].map(({ event, tickets: ts }) => ({
        event: walletEventView(event),
        tickets: ts.map((t) => {
          const accessZones = event.venue?.id ? (zonesByVenue.get(event.venue.id) ?? []) : [];
          const fields = walletTicketFields(
            t,
            (t as { offer?: { zone?: string } }).offer?.zone ?? null,
            accessZones
          );
          return {
            id: t.id,
            code: t.code,
            section: t.section,
            row: t.row,
            seatNumber: t.seatNumber,
            status: t.status,
            holderName: fields.holderName,
            gate: fields.gate,
            buyerType: t.orderItem?.buyerTypeName ?? null,
            signingKey: deriveTicketKeyHex(t.id, t.event.id, secret, t.keyEpoch ?? 0),
          };
        }),
      })),
    };
  }

  async buildTicketsPdf(publicId: string, requester: OrderRequester): Promise<Buffer> {
    const order = await this.getByPublicId(publicId);
    await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    // Auditoría 19-12-2026: el PDF traía TODOS los boletos de la orden con su código,
    // también los que ya se transfirieron; el ex-dueño seguía teniendo la credencial.
    const held = new Set((await this.ticketsHeldByRequester(order, requester)).map((t) => t.id));
    if (held.size === 0) throw new ForbiddenException('Ya no tienes boletos en esta orden');
    const tickets = order.items.flatMap((i) =>
      i.tickets
        .filter((t) => held.has(t.id))
        .map((t) => ({
          id: t.id,
          code: t.code,
          section: t.section,
          row: t.row,
          seatNumber: t.seatNumber,
          offerName: ticketTypeLabel(
            (i as { offer?: { name?: string | null } }).offer?.name,
            i.buyerTypeName
          ),
        }))
    );
    return this.ticketPdf.buildPdfBuffer({
      eventTitle: order.event.title,
      publicId: order.publicId,
      buyerName: order.buyerName,
      eventId: order.eventId,
      tickets,
    });
  }

  async requestCfdiForBuyer(
    publicId: string,
    userId: string,
    data: { receptorRfc: string; receptorNombre: string; receptorUsoCfdi?: string }
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestException('User required');
    const order = await this.getByPublicId(publicId);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    const owns =
      order.userId === userId || order.buyerEmail.toLowerCase() === user.email.toLowerCase();
    if (!owns) throw new BadRequestException('Not your order');

    return this.billing.stampOrderInvoice(order.organizationId, {
      orderId: order.id,
      receptorRfc: data.receptorRfc,
      receptorNombre: data.receptorNombre,
      receptorUsoCfdi: data.receptorUsoCfdi,
    });
  }
}
