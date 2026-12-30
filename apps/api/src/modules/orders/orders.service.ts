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
  Currency,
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
import {
  bloquearVenta,
  bloquearVentaDeOrden,
  claveDeCaja,
  exigirVentaAbierta,
  registrarVenta,
  saldarOrden,
} from '../../common/venta-de-caja';
import { withDbRetry } from '../../common/db-retry';
import { esCambioDeBoletos } from '../../common/payment-parts';
import { isKnownAffiliateRef, normalizeAffiliateRef } from '../../common/affiliate-ref';
import { isDeferredMethod, paymentDeadline } from '../../common/payment-window';
import {
  PAGO_EN_CAJA_MS,
  PAGO_EN_LINEA_MS,
  acortarSinCobro,
  alargarParaCobro,
  type AntesDelCobro,
} from '../../common/hold-payment-window';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { SAMPLE_LABEL, assertNotSample, isSample, sampleRefusal } from '../../common/sample-event';
import { resolveInstallments } from '../../common/msi';
import { freezeChargeLines, promoterCharges } from '../../common/charges/freeze-lines';
import type { ChargeLine } from '../../common/charges/charge-types';
import { heldQuotes } from '../../common/charges/held-quote';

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
import { emailEquals, GUEST_HOLDING_DOMAIN, sameEmail } from '../../common/email-match';
import {
  accountEmail,
  emailNotVerifiedBody,
  HOLDER_ORDER_SELECT,
  givenAway,
  holdersOf,
  isMine,
  type HolderOrder,
} from '../../common/ticket-holder';
import { hasUnprovenAccess } from '../auth/email-verification';
import { devolucionDe } from '../../common/devolucion';
import { methodPricesEnabled } from '../../common/method-price';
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
import { marcaSinRespuesta } from '../../common/seat-paying';
import { orderTotalChanged, totalExceedsExpected } from './order-total';
import { orderFailedConflict, refundRequiredConflict } from './settlement-conflicts';
import {
  holdIdsOfIntents,
  normalizeEmail,
  paymentActionFromIntent,
  requestedHoldIds,
  sameHoldSet,
} from './order-resume';
import { walletTicketFields } from './ticket-wallet-fields';
import { enlaceAbre, esEnlaceFirmado, firmarEnlace, venceElEnlace } from './order-share-token';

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
  // Zona horaria del evento: la cartera pinta la hora del evento en SU zona, no en la del teléfono.
  timezone: true,
  // El boleto de la cartera lleva el arte del evento (recortes por pantalla); ver docs/ARTE-DEL-EVENTO.md.
  image: true,
  artwork: true,
  // Solo para saber por qué puerta entra cada boleto; `walletEventView` no lo entrega.
  metadata: true,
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
  timezone?: string | null;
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
    timezone: e.timezone ?? null,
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

/** Cuánto se espera antes de dar por muerta una llamada a la pasarela que no dejó `externalId`. */
const STARTING_GRACE_MS = 2 * 60_000;

/** Lo que hace falta de una orden para retomarla. */
type ReplayableOrder = {
  id: string;
  publicId: string;
  status: OrderStatus;
  userId: string | null;
  buyerEmail: string;
  totalAmount: unknown;
  subtotal: unknown;
  fees: unknown;
  taxAmount: unknown;
  currency: unknown;
  expiresAt: unknown;
  accessTokenHash: string | null;
  accessTokenAt: Date | null;
  accessTokenPrevHash?: string | null;
};

/** Con qué se demuestra que quien pide es el dueño, y qué lugares pide. */
type ResumeRequest = {
  untrustedRequest?: boolean;
  actorUserId?: string;
  guestSessionId?: string;
  expectedTotal?: number;
  buyerEmail: string;
  holdIds?: string[];
  items?: { holdIds: string[] }[];
};

/**
 * La liquidación de una venta YA cobrada no pudo emitir los boletos (el lugar se perdió, la orden dejó de estar pendiente…).
 * No es un fallo técnico: el dinero entró y no hay a qué atarlo, así que la orden pasa a «por devolver» con rastro.
 */
class SettlementUnavailableError extends Error {
  constructor(
    readonly reason: string,
    message: string,
    readonly detail: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** En centavos enteros: comparar pesos con decimales binarios deja pasar o frena de más. */
const centavos = (n: number) => Math.round(n * 100);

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

  /**
   * Todo lo que `createOrder` calcula ANTES de crear algo: apartados, reglas de venta y el total con la cotización
   * guardada y su tope. La usan el cobro real y `ensayarOrden`, para que la caja vea lo que se va a cobrar.
   * Lo único que puede escribir es la promoción de lealtad, igual que cualquier cotización.
   */
  private async prepararOrden(
    dto: {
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
      /**
       * Total que el comprador aprobó en pantalla. Si el de la orden es mayor, 409 `ORDER_TOTAL_CHANGED` con el total
       * nuevo en vez de cobrar más (order-total.ts). Opcional: sin él, todo igual que antes.
       */
      expectedTotal?: number;
      /**
       * Total que la caja enseñó después de cotizar con la ruta de ensayo. Solo lo manda quien cotizó ahí y activa el tope con
       * la foto del apartado. `expectedTotal` no sirve para esto: las cajas de hoy ya lo mandan con el precio de lista.
       */
      totalEnsayado?: number;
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
      /**
       * Id de la sesión de invitado FIRMADA (header `x-session-id`, verificada en el controlador; nunca del cuerpo). Solo
       * sirve para demostrar que quien pide es quien apartó los lugares al retomar una orden; ver order-resume.ts.
       */
      guestSessionId?: string;
      /**
       * La sesión del mismo header, firmada o no (las sin firma se aceptan mientras `GUEST_SESSION_STRICT` siga apagado):
       * prueba que el apartado es de quien compra (hold-claim.ts). No sirve para retomar órdenes.
       */
      holderSessionId?: string;
    },
    /** `soloLectura` (ensayo del cobro): no escribe nada y da además el total de cada forma de pago. */
    opts: { soloLectura?: boolean } = {}
  ) {
    const idempotencyKey = dto.idempotencyKey?.trim() || undefined;
    const clientSaleId = this.resolveClientSaleId(dto.posOps);
    const buyerName = dto.buyerName?.trim() || 'Cliente';

    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
      include: {
        offers: { where: { isAvailable: true } },
        // La comisión sale de la organización, no de una constante (F1-21).
        organization: { select: { id: true, commissionRate: true, settings: true } },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    // La llave es de cada organización: buscada en toda la base, la caja de otra recibía la orden ajena (y con tarjeta,
    // además, el cobro guardado de la otra). Se guarda con la organización delante.
    const llave = idempotencyKey ? `${event.organizationId}:${idempotencyKey}` : undefined;
    if (idempotencyKey) {
      const replay = await this.findByIdempotencyKey(event.organizationId, idempotencyKey);
      if (replay) return { replay: await this.replayResponse(replay, dto) };
    }

    // Evento de muestra (common/sample-event.ts): solo la tienda en línea, con tarjeta de demostración. Se decide aquí,
    // con la marca de la base, no con nada de lo que mande quien compra.
    const muestra = isSample(event);
    if (muestra) {
      const asked = (dto.paymentMethod ?? 'CARD').toUpperCase();
      if (!dto.untrustedRequest || dto.isComp === true || asked === 'COMP') {
        throw sampleRefusal('channel');
      }
      if (asked !== 'CARD') throw sampleRefusal('payment');
      if (dto.promotionCode?.trim()) throw sampleRefusal('promo');
    }

    // POS offline/online: unique (organizationId, clientSaleId) is the durable
    // dedupe key. Checked before holds so a replay does not burn inventory.
    if (clientSaleId) {
      const replay = await this.findByClientSaleId(event.organizationId, clientSaleId);
      if (replay) return { replay: await this.replayResponse(replay, dto) };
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

    // En la muestra no hay comisión de afiliado que anotar.
    const affiliateRef = muestra ? undefined : normalizeAffiliateRef(dto.affiliateRef);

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

    let appliedPromotionCode = dto.promotionCode?.trim() || undefined;
    // La lealtad se escribe al cobrar; el ensayo usa la misma promoción sin guardarla.
    let lealtad: Awaited<ReturnType<CampaignExecutionService['loyaltyPreview']>> = null;
    if (!appliedPromotionCode && !compRequested && !muestra) {
      if (opts.soloLectura) {
        lealtad = await this.campaigns.loyaltyPreview(dto.eventId);
        appliedPromotionCode = lealtad?.code;
      } else {
        appliedPromotionCode = (await this.campaigns.loyaltyChargeCode(dto.eventId)) ?? undefined;
      }
    }

    /** La cuenta de estos apartados en una forma de pago: la que cobra la orden. */
    const cotizar = async (paymentMethod: string | undefined) => {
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
      let promoDiscount = 0;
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
          promotion: lealtad ?? undefined,
          // El ensayo ya trae la lealtad de arriba: que la cotización no la escriba.
          skipLoyalty: compRequested || opts.soloLectura === true,
          channel,
          paymentMethod,
          installments: dto.installments,
          held: heldQuotes(group.holds),
        });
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
        const allQuoted = group.holds.every(
          (h) => h.quotedTotal != null && h.quotedSubtotal != null
        );
        let lineSubtotal = Number(pricingResult.subtotal);
        let lineFees = Number(pricingResult.fees);
        let lineTaxes = Number(pricingResult.taxes);
        let lineTotal = Number(pricingResult.total);
        let lineDiscount = Number(pricingResult.discount);
        let lines = pricingResult.lines ?? [];
        // 19-12-2026: el tope se aplicaba concepto por concepto (mínimo de cada uno). Con una
        // cotización vieja sin IVA desglosado, la orden guardaba IVA 0 pero el total sí lo traía
        // (corporativa: $1,920,000 + $192,000 = $2,419,200, sin la línea de $307,200). Ahora se
        // toma la cotización completa o el cálculo completo, y el IVA cierra la cuenta del total.
        // 25-12-2026: el tope sale de la foto del precio al apartar, con la forma de pago elegida y el descuento. La
        // caja que no cotizó con el ensayo cobra como siempre: subirle el tope le cobraría más de lo que dijo.
        const ceiling =
          channel !== SalesChannel.TAQUILLA || dto.totalEnsayado != null
            ? pricingResult.ceiling
            : undefined;
        if (ceiling) {
          if (ceiling.total < lineTotal - 0.009) {
            lineTotal = ceiling.total;
            lineSubtotal = ceiling.subtotal;
            lineFees = ceiling.fees;
            lineTaxes = ceiling.taxes;
            lineDiscount = ceiling.discount;
            lines = ceiling.lines;
          }
        } else if (
          allQuoted &&
          quotedParts.ok &&
          roundMoney(quotedParts.total) < lineTotal - 0.009
        ) {
          lineTotal = roundMoney(quotedParts.total);
          lineSubtotal = roundMoney(quotedParts.subtotal);
          lineFees = roundMoney(quotedParts.fees);
          lineTaxes = roundMoney(quotedParts.taxes);
          // Sin descuento, total = boletos + cargos + IVA: lo que falte es IVA no desglosado.
          const gap = roundMoney(lineTotal - (lineSubtotal + lineFees + lineTaxes));
          if (lineDiscount === 0 && gap > 0.009) lineTaxes = roundMoney(lineTaxes + gap);
        }
        chargeLines.push(...lines);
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
        promoDiscount += lineDiscount;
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

      return {
        pricedLines,
        subtotal,
        fees,
        taxAmount,
        totalAmount,
        discountAmount,
        appliedRules,
        chargeLines,
        promoDiscount,
      };
    };

    // La mixta de caja se guarda como CASH para el corte. Con precio por forma de pago se cotiza como tarjeta: el de
    // efectivo es solo para quien paga todo en efectivo. Apagado, se cotiza como siempre (hay cargos por método).
    const forma =
      methodPricesEnabled() && dto.posOps?.mixed ? 'CARD' : dto.paymentMethod?.toUpperCase();
    const cuenta = await cotizar(forma);
    // Solo el ensayo: el total en cada forma, de esta misma preparación. Se dan si el apartado guardó precios distintos
    // (aunque después hayan quitado el descuento) o si hoy lo son.
    let porForma: { CARD: number; CASH: number } | undefined;
    if (
      opts.soloLectura &&
      methodPricesEnabled() &&
      !compRequested &&
      (lineGroups.some((g) =>
        heldQuotes(g.holds)?.some(
          ({ quote }) => Number(quote.units.CASH) !== Number(quote.units.CARD)
        )
      ) ||
        (await this.pricing.hasMethodPrices(
          dto.eventId,
          lineGroups.map((g) => g.offerId),
          ['CARD', 'CASH']
        )))
    ) {
      // La forma ya cotizada arriba no se cotiza otra vez.
      const totalEn = async (f: 'CARD' | 'CASH') =>
        roundMoney((f === forma ? cuenta : await cotizar(f)).totalAmount);
      porForma = { CARD: await totalEn('CARD'), CASH: await totalEn('CASH') };
    }
    const { pricedLines, subtotal, appliedRules, chargeLines, promoDiscount } = cuenta;
    let { fees, taxAmount, totalAmount, discountAmount } = cuenta;

    let promotionId: string | undefined;
    if (appliedPromotionCode) {
      const promo = await this.prisma.promotion.findUnique({
        where: { code: appliedPromotionCode },
      });
      // En línea, un código que no descontó nada (no llegó al mínimo) no queda en la orden ni gasta un uso.
      if (promo && (promoDiscount > 0 || channel === SalesChannel.TAQUILLA)) promotionId = promo.id;
      else if (promo) appliedPromotionCode = undefined;
    }

    const isComp = compRequested;
    if (isComp) {
      channel = SalesChannel.COURTESY;
      discountAmount = subtotal + fees + taxAmount;
      fees = 0;
      taxAmount = 0;
      totalAmount = 0;
    }
    return {
      idempotencyKey,
      clientSaleId,
      buyerName,
      event,
      llave,
      muestra,
      holdIds,
      holds,
      affiliateRef,
      actor,
      channel,
      cashierId,
      compRequested,
      pricedLines,
      subtotal,
      fees,
      taxAmount,
      totalAmount,
      discountAmount,
      appliedRules,
      chargeLines,
      appliedPromotionCode,
      promotionId,
      isComp,
      porForma,
    };
  }

  /**
   * Lo que cobraría `createOrder` con estos mismos datos, sin crear nada: la caja lo pide antes de tocar la terminal.
   */
  async ensayarOrden(dto: Parameters<OrdersService['prepararOrden']>[0]) {
    // Con `totalEnsayado` presente se aplica el mismo tope que al cobrar lo ensayado: el ensayo enseña justo eso.
    const lista = await this.prepararOrden(
      { ...dto, totalEnsayado: dto.totalEnsayado ?? 0 },
      { soloLectura: true }
    );
    if ('replay' in lista) throw new ConflictException('Esta venta ya se hizo.');
    const { event, subtotal, fees, taxAmount, totalAmount, discountAmount, porForma } = lista;
    // Mismos nombres que `/pricing/calculate-cart`: el total de cada forma de pago y lo que se ahorra contra la tarjeta,
    // cada uno salido de la cuenta que cobra la orden (apartado, tope y cargos). La caja los enseña; no calcula nada.
    let deCadaForma:
      | { methodTotals: Record<string, string>; methodSavings: Record<string, string> }
      | undefined;
    if (porForma) {
      const ahorro = centavos(porForma.CARD) - centavos(porForma.CASH);
      deCadaForma = {
        methodTotals: { CARD: porForma.CARD.toFixed(2), CASH: porForma.CASH.toFixed(2) },
        methodSavings: ahorro > 0 ? { CASH: (ahorro / 100).toFixed(2) } : {},
      };
    }
    return {
      total: roundMoney(totalAmount),
      subtotal: roundMoney(subtotal),
      fees: roundMoney(fees),
      taxes: roundMoney(taxAmount),
      discount: roundMoney(discountAmount),
      currency: event.currency,
      ...deCadaForma,
    };
  }

  async createOrder(dto: Parameters<OrdersService['prepararOrden']>[0]) {
    const lista = await this.prepararOrden(dto);
    if ('replay' in lista) return lista.replay;
    const {
      idempotencyKey,
      clientSaleId,
      buyerName,
      event,
      llave,
      muestra,
      holdIds,
      holds,
      affiliateRef,
      actor,
      channel,
      cashierId,
      compRequested,
      pricedLines,
      subtotal,
      fees,
      taxAmount,
      totalAmount,
      discountAmount,
      appliedRules,
      chargeLines,
      appliedPromotionCode,
      promotionId,
      isComp,
    } = lista;
    // El comprador aprobó un total en pantalla: si el de la orden es mayor, no se le cobra más sin confirmarlo.
    // Sin apartar, sin reclamar y sin tocar la pasarela (ver order-total.ts).
    if (!isComp && totalExceedsExpected(roundMoney(totalAmount), dto.expectedTotal)) {
      throw orderTotalChanged(
        roundMoney(dto.expectedTotal!),
        roundMoney(totalAmount),
        event.currency
      );
    }
    // La caja ya dio este total a la terminal: si hoy saliera otro (arriba o abajo), no se vende.
    if (
      !isComp &&
      dto.totalEnsayado != null &&
      centavos(roundMoney(totalAmount)) !== centavos(dto.totalEnsayado)
    ) {
      throw orderTotalChanged(
        roundMoney(dto.totalEnsayado),
        roundMoney(totalAmount),
        event.currency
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
          where: { email: emailEquals(guestEmail) },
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
      // Quien haya registrado este correo sin probarlo no recibe la compra: se aparta hasta que su dueña lo
      // confirme con el código (`claimHeldPurchases`).
      userId = hasUnprovenAccess(user) ? await this.holdingAccount(guestEmail, buyerName) : user.id;
    }

    const frozenLines = freezeChargeLines(chargeLines, totalAmount, isComp);

    // `Date.now()` era monótono (adivinable) y colisionaba en picos (F1-28 / F2-01).
    // 19-12-2026: base64url en mayúsculas daba folios como «ORD--L_XOUV1UGKO» (guiones y
    // guiones bajos sueltos). Ahora 12 letras y números sin confundibles (≈59 bits).
    const publicId = newOrderFolio();

    // La muestra no pasa por antifraude: no hay cobro que proteger y sus compras no deben marcar a nadie.
    const fraudResult = muestra
      ? null
      : await this.fraud.analyzeFraud({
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

    if (fraudResult?.recommendedAction === 'BLOCK') {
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

    if (fraudResult?.recommendedAction === 'REVIEW') {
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
      !muestra &&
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
    // Ninguna pasarela real para la muestra, esté encendida la que esté.
    const centumAccount =
      !muestra && !isComp && method === 'CARD' && onlineSale && this.gateways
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

    // La muestra siempre queda pendiente de la confirmación de demostración (nunca captura síncrona).
    const asyncBanorte =
      muestra ||
      (!centumAccount &&
        providerId === 'banorte' &&
        banorte.requiresAsyncCapture({
          amount: totalAmount,
          currency: event.currency,
          orderId: 'pending',
          channel: channelType,
          buyerEmail: dto.buyerEmail,
          buyerName,
          paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO',
        }));

    // Candado de la auditoría del 19-12-2026: una compra que entra por la ruta
    // pública NUNCA se liquida en esta misma petición. Solo la confirma el aviso
    // firmado de la pasarela (o su consulta de estado). La captura síncrona es de
    // la taquilla, que cobra con su terminal o en efectivo.
    if (dto.untrustedRequest && !centumAccount && !asyncBanorte) {
      throw new ForbiddenException('Este método de pago no está disponible en la compra en línea.');
    }
    // Banorte sin credenciales (modo demo) no cobra: en el servidor no se abre la
    // orden con él. Antes el comprador la «confirmaba» solo (`demo-confirm`).
    if (!muestra && asyncBanorte && getBanorteConfig().isDemo && !demoPaymentsAllowed()) {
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
    const commissionAmount = isComp || muestra ? 0 : promoterCharges(chargeLines);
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

    // Órdenes propias, PENDING y sin cobro iniciado que ocupan estos lugares: se reemplazan en la misma transacción.
    const replaceable = await this.replaceableRivals(dto, holdIds);

    // Venta de caja: su candado va primero (antes que órdenes y lugares) y una venta cerrada no se vuelve a crear.
    const ventaDeCaja = claveDeCaja({ channel, clientSaleId });

    const openOrder = () =>
      this.prisma.$transaction(
        async (tx) => {
          if (ventaDeCaja) {
            await bloquearVenta(tx, event.organizationId, ventaDeCaja);
            // Solo a la caja que registra lo que devuelve: la 1.1.0 no conoce ese código.
            if (dto.posOps?.registraDevoluciones === true) {
              await exigirVentaAbierta(tx, event.organizationId, ventaDeCaja);
            }
          }
          // Orden de candados: primero las órdenes que se van a reemplazar y después los lugares (igual que
          // `completeOrder`, que bloquea la orden y luego sus lugares). Al revés, un pago y un reemplazo simultáneos
          // se interbloquean.
          if (replaceable.size) {
            await tx.$queryRaw`SELECT id FROM "Order" WHERE id IN (${Prisma.join([...replaceable].sort())}) ORDER BY id FOR UPDATE`;
          }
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
                    // La leyenda viaja en la partida: la orden, el boleto, el PDF y las apps la enseñan.
                    ...(muestra ? { buyerTypeName: SAMPLE_LABEL } : {}),
                  }))
                ),
              },
            } as Parameters<typeof tx.order.create>[0]['data'],
            include: { items: true },
          });

          // Reclamo atómico de los apartados: si otra orden PENDING ya los tiene, esta transacción se
          // deshace entera (409) y no se llega a ninguna pasarela. Ver hold-claim.ts.
          await claimHolds(tx, {
            orderId: created.id,
            eventId: event.id,
            holdIds,
            guestSessionId: dto.guestSessionId,
            comprador: dto.untrustedRequest
              ? { userId: dto.actorUserId, sessionId: dto.holderSessionId ?? dto.guestSessionId }
              : undefined,
            replace: replaceable.size
              ? (t, liveIds) => this.replacePendingOrders(t, liveIds, replaceable, created)
              : undefined,
          });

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
              idempotencyKey: llave,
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

          // «En pago» (25-12-2026): desde aquí hay un cobro real, y el apartado no vence mientras se resuelve (con tope).
          // La caja tiene la terminal enfrente: su ventana es más corta que la del comprador en línea.
          const { antes: vencian, hasta } = await alargarParaCobro(
            tx,
            holdIds,
            channel === SalesChannel.TAQUILLA ? PAGO_EN_CAJA_MS() : PAGO_EN_LINEA_MS()
          );
          // Con tarjeta, orden, intent y apartado dicen la misma hora: la orden no promete más de lo que el lugar espera.
          if (!isDeferredMethod(method) && hasta) {
            await tx.order.update({ where: { id: created.id }, data: { expiresAt: hasta } });
            await tx.paymentIntent.update({ where: { id: intent.id }, data: { expiresAt: hasta } });
            created.expiresAt = hasta;
          }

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

          return { created, intent, vencian };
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
          (idempotencyKey
            ? await this.findByIdempotencyKey(event.organizationId, idempotencyKey)
            : null) ||
          (clientSaleId ? await this.findByClientSaleId(event.organizationId, clientSaleId) : null);
        if (replay) return this.replayResponse(replay, dto);
        throw new ConflictException('Ya existe una orden en curso con esa clave de idempotencia');
      }
      if (e instanceof HoldsClaimedError) throw await this.conflictForHolds(e.rivalOrderId, dto);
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
          idempotencyKey: llave,
          account: centumAccount,
        });
      } catch (e) {
        // Sin venta creada en CentumPay no hubo cobro: la orden falla y suelta el inventario.
        // Condicionado: si mientras tanto el mismo comprador reemplazó esta orden (CANCELLED), no se «revive» como
        // FAILED, que admite reintento y emisión.
        await this.prisma.$transaction([
          this.prisma.order.updateMany({
            where: { id: order.id, status: OrderStatus.PENDING },
            data: { status: OrderStatus.FAILED },
          }),
          this.prisma.paymentIntent.update({
            where: { id: intentRow.id },
            data: { status: PaymentStatus.FAILED },
          }),
          ...acortarSinCobro(this.prisma, order.id, opened.vencian),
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
      let intent: Awaited<ReturnType<typeof banorte.createIntent>>;
      try {
        intent = muestra
          ? sampleIntent(order.id, order.publicId)
          : await banorte.createIntent({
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
              idempotencyKey: llave,
              installments: intentRow.installments ?? undefined, // ENCARGO08_MSI
            });
      } catch (e) {
        // Sin referencia ni enlace no hubo cobro posible: la orden falla (libera el reclamo) en lugar de quedar PENDING
        // con el apartado extendido 12-24 h y sin nada que pagar. Solo si sigue PENDING (no revive una reemplazada).
        const shortHold = new Date(Date.now() + 15 * 60_000);
        await this.prisma
          .$transaction([
            this.prisma.order.updateMany({
              where: { id: order.id, status: OrderStatus.PENDING },
              data: { status: OrderStatus.FAILED },
            }),
            this.prisma.paymentIntent.update({
              where: { id: intentRow.id },
              data: { status: PaymentStatus.FAILED },
            }),
            // El apartado se había extendido hasta la fecha límite de pago: se acorta al de siempre, nunca por debajo
            // de lo que el comprador ya veía en su reloj.
            ...acortarSinCobro(this.prisma, order.id, opened.vencian, shortHold),
          ])
          // Si la limpieza también falla, el error que se informa sigue siendo el de la pasarela (el que sirve para actuar).
          .catch((cleanup: unknown) =>
            this.logger.error(
              `No se pudo cerrar la orden ${order.publicId} tras fallar Banorte: ${cleanup instanceof Error ? cleanup.message : cleanup}`
            )
          );
        throw e;
      }

      await this.prisma.paymentIntent.update({
        where: { id: intentRow.id },
        data: {
          externalId: intent.externalId ?? intent.intentId,
          metadata: {
            ...intentMetadata,
            intentId: intent.intentId,
            // Para poder rehacer `paymentAction` al retomar la orden (order-resume.ts).
            ...(intent.redirectUrl ? { redirectUrl: intent.redirectUrl } : {}),
            ...(intent.reference ? { reference: intent.reference } : {}),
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

    let intent: Awaited<ReturnType<typeof provider.createIntent>>;
    try {
      intent = await provider.createIntent({
        amount: totalAmount,
        currency: event.currency,
        orderId: order.id,
        channel: channelType,
        buyerEmail: dto.buyerEmail,
        buyerName,
        paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO' | 'CASH',
        metadata: {
          publicId: order.publicId,
          ...(intentRow.installments != null
            ? { installments: String(intentRow.installments) }
            : {}),
        },
        idempotencyKey: llave,
        installments: intentRow.installments ?? undefined,
      });
    } catch (e) {
      // Crear el intent no mueve dinero: si falla, la orden falla y suelta el reclamo (si no, el cajero quedaba sin poder
      // volver a vender esos lugares hasta que venciera el apartado). Una excepción al CAPTURAR sí es incierta (el dinero
      // pudo moverse) y se deja como estaba: la orden sigue PENDING y el reclamo protege los lugares.
      await this.prisma
        .$transaction([
          this.prisma.order.updateMany({
            where: { id: order.id, status: OrderStatus.PENDING },
            data: { status: OrderStatus.FAILED },
          }),
          this.prisma.paymentIntent.update({
            where: { id: intentRow.id },
            data: { status: PaymentStatus.FAILED },
          }),
          ...acortarSinCobro(this.prisma, order.id, opened.vencian),
        ])
        .catch((cleanup: unknown) =>
          this.logger.error(
            `No se pudo cerrar la orden ${order.publicId} tras fallar el intent: ${cleanup instanceof Error ? cleanup.message : cleanup}`
          )
        );
      throw e;
    }

    let capture: Awaited<ReturnType<typeof provider.capture>>;
    try {
      capture = await provider.capture(intent.intentId, intent.externalId);
    } catch (e) {
      // Una excepción al CAPTURAR es incierta (el cargo pudo hacerse): la orden se queda PENDING y el reclamo protege los
      // lugares, pero que nadie tenga que adivinarlo: queda rastro para la conciliación.
      await this.prisma.auditEvent
        .create({
          data: {
            action: 'order.capture_uncertain',
            entityType: 'Order',
            entityId: order.id,
            organizationId: event.organizationId,
            userId: userId ?? null,
            metadata: {
              publicId,
              channel: String(channel),
              totalAmount,
              gateway: String(providerGateway),
              intentId: intent.intentId,
              reason: e instanceof Error ? e.message : String(e),
            },
          },
        })
        .catch((auditError: unknown) =>
          this.logger.error(
            `Captura incierta en ${publicId} sin poder dejar rastro: ${auditError instanceof Error ? auditError.message : auditError}`
          )
        );
      throw e;
    }
    if (!capture.success) {
      // El proveedor dijo que NO cobró (o que aún no confirma): orden e intent quedan FAILED para que ni el
      // reconciliador ni un reintento los reactiven.
      await this.prisma.$transaction([
        this.prisma.order.update({
          where: { id: order.id },
          data: { status: OrderStatus.FAILED },
        }),
        this.prisma.paymentIntent.update({
          where: { id: intentRow.id },
          data: {
            status: PaymentStatus.FAILED,
            externalId: intent.externalId ?? intent.intentId,
            // Sin un rechazo en firme los lugares no se sueltan ni se ceden (common/seat-paying.ts).
            ...marcaSinRespuesta(intentRow.metadata, capture.errorCode),
          },
        }),
      ]);
      throw new BadRequestException(capture.error ?? 'Payment capture failed');
    }

    // --- Paso 3: liquidación, otra transacción corta. El dinero YA está capturado: la transacción se repite si Postgres la
    // aborta por interbloqueo o serialización (se repite SOLO la base, nunca el cobro) y, si aun así no se pudo emitir,
    // la orden queda «por devolver» con rastro, nunca PENDING sin que nadie lo vea.
    let settlementError: unknown;
    try {
      await withDbRetry(
        () =>
          this.prisma.$transaction(
            async (tx) => {
              // Mismo orden de candados que `completeOrder`, el reemplazo y `claimHolds`: primero la orden, luego los lugares
              // por id. En otro orden esta liquidación podía interbloquearse con otra y quedar «cobrado sin boleto».
              // En caja, antes de todos, el candado de la venta.
              if (ventaDeCaja) await bloquearVenta(tx, event.organizationId, ventaDeCaja);
              await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
              const current = await tx.order.findUnique({
                where: { id: order.id },
                select: { status: true },
              });
              if (current?.status !== OrderStatus.PENDING) {
                throw new SettlementUnavailableError(
                  'order_not_pending',
                  `La orden ${publicId} ya no estaba pendiente (${current?.status ?? 'inexistente'}) cuando se registró el cobro`
                );
              }
              if (holdIds.length) {
                await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${Prisma.join(
                  [...holdIds].sort()
                )}) ORDER BY id FOR UPDATE`;
                // Con el candado ya tomado: cada lugar tiene que seguir apartado Y ser de ESTA orden. Un apartado que venció y
                // se soltó mientras cobraba el proveedor, o que otra orden ya reclamó, no se convierte: antes esta venta
                // tomaba «cualquier boleto HELD» de la oferta, o el asiento ya reapartado, y se lo quitaba a otra orden.
                const live = await tx.seatHold.findMany({
                  where: { id: { in: holdIds } },
                  select: { id: true, status: true, orderId: true },
                });
                const byId = new Map(live.map((h) => [h.id, h]));
                const lost = holdIds.filter((id) => {
                  const h = byId.get(id);
                  return !h || h.status !== HoldStatus.ACTIVE || h.orderId !== order.id;
                });
                if (lost.length) {
                  throw new SettlementUnavailableError(
                    'holds_lost',
                    `${lost.length} de ${holdIds.length} lugares ya no estaban apartados para la orden ${publicId}`,
                    { lostHoldIds: lost }
                  );
                }
              }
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
              if (ventaDeCaja) {
                await registrarVenta(tx, {
                  id: order.id,
                  organizationId: event.organizationId,
                  clientSaleId: ventaDeCaja,
                  totalAmount,
                  currency: event.currency,
                  paymentMethod: payMethodEnum,
                  cashierId,
                  posOps,
                });
              }

              await tx.paymentIntent.update({
                where: { id: intentRow.id },
                data: { status: PaymentStatus.COMPLETED, externalId: capture.externalId },
              });

              // Varias partidas por zona (general y tipos): cada boleto va a la que aún no está llena.
              const pickItem = makeOrderItemPicker(order.items);
              // Siempre por oferta (y por id): dos ventas de las mismas ofertas en otro orden se bloqueaban a medias
              // (A→B contra B→A) y Postgres abortaba una, con el dinero ya capturado.
              const orderedLines = [...pricedLines].sort((a, b) =>
                a.offerId < b.offerId ? -1 : a.offerId > b.offerId ? 1 : 0
              );
              for (const line of orderedLines) {
                for (const hold of [...line.holds].sort((a, b) => (a.id < b.id ? -1 : 1))) {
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
                      throw new SettlementUnavailableError(
                        'seat_unavailable',
                        `El boleto del asiento ${hold.seatId} ya no está disponible`,
                        { holdId: hold.id, seatId: hold.seatId }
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
          ),
        {
          onRetry: (attempt, error) =>
            this.logger.warn(
              `Liquidación de ${publicId}: la base abortó la transacción (${error instanceof Error ? error.message : error}); reintento ${attempt}. El cobro NO se repite.`
            ),
        }
      );
    } catch (e) {
      settlementError = e;
    }
    if (settlementError !== undefined) {
      // Devuelve solo si la orden SÍ quedó completada pese al error (p. ej. se perdió la conexión justo al confirmar);
      // en cualquier otro caso lanza el 409 «por devolver» (o el error original si ni eso se pudo registrar).
      await this.recordRefundRequiredAfterCapture({
        order: { id: order.id, publicId },
        intentId: intentRow.id,
        organizationId: event.organizationId,
        buyerEmail: dto.buyerEmail,
        userId,
        channel,
        totalAmount,
        currency: event.currency,
        paymentMethod: String(method),
        method: payMethodEnum,
        gateway: providerGateway,
        externalId: capture.externalId ?? intent.intentId,
        // Cortesía, total en cero o cambio de boletos: el total no entró y no hay qué devolver.
        huboDinero: totalAmount > 0 && !esCambioDeBoletos(posOps),
        error: settlementError,
        ipAddress: dto.ipAddress,
      });
    }

    await this.audit.log({
      action: 'order.completed',
      entityType: 'Order',
      entityId: order.id,
      organizationId: event.organizationId,
      userId,
      metadata: {
        publicId,
        channel,
        totalAmount,
        fraudScore: fraudResult?.score ?? 0,
        affiliateRef,
      },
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
            AND "seatId" IS NULL
            AND status = 'HELD'::"TicketStatus"
          ORDER BY id
          LIMIT 1
            FOR UPDATE SKIP LOCKED
       )
      RETURNING id`;
    if (claimed.length === 1) return;
    throw new SettlementUnavailableError(
      'no_inventory',
      'Ya no hay boletos disponibles para esa oferta',
      { offerId: params.offerId }
    );
  }

  /**
   * El dinero ya se cobró y la liquidación no pudo emitir (se perdió el lugar, o falló tras agotar los reintentos). La
   * orden pasa a PENDING_REFUND en UNA transacción con su rastro (`order.settlement_failed`, que la conciliación ya
   * lista) y el cobro queda registrado en su intent: ni el barrido de órdenes vencidas ni un reintento pueden soltar los
   * lugares ni dejarla «pendiente» sin que nadie lo vea. Condicional al estado: una orden que SÍ se completó no se toca.
   * No cobra nada: nunca llama a la pasarela.
   *
   * Si la orden resultó COMPLETED devuelve y la venta sigue normal; si no, lanza 409 `SETTLEMENT_REFUND_REQUIRED` con el
   * mensaje que debe ver el cajero (en efectivo: devolver el dinero).
   */
  private async recordRefundRequiredAfterCapture(p: {
    order: { id: string; publicId: string };
    intentId: string;
    organizationId: string;
    buyerEmail: string;
    userId?: string;
    channel: unknown;
    totalAmount: number;
    currency: Currency;
    paymentMethod: string;
    method: PaymentMethod;
    gateway: PaymentGateway;
    externalId: string;
    huboDinero: boolean;
    error: unknown;
    ipAddress?: string;
  }): Promise<void> {
    const unavailable = p.error instanceof SettlementUnavailableError ? p.error : null;
    const reason = unavailable?.reason ?? 'technical';
    const detail = p.error instanceof Error ? p.error.message : String(p.error);
    // Sin dinero no hay nada «por devolver»: la venta solo falló. Va con otra acción porque conciliación lee
    // `order.settlement_failed` como «se cobró y faltan boletos».
    const { huboDinero } = p;
    const action = huboDinero ? 'order.settlement_failed' : 'order.issue_failed';
    let outcome: 'completed' | 'refund' | 'failed';
    try {
      outcome = await withDbRetry(() =>
        this.prisma.$transaction(async (tx) => {
          const deCaja = await bloquearVentaDeOrden(tx, p.order.id);
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${p.order.id} FOR UPDATE`;
          const current = await tx.order.findUnique({
            where: { id: p.order.id },
            select: { status: true },
          });
          if (current?.status === OrderStatus.COMPLETED) return 'completed' as const;
          const marcada = await tx.order.updateMany({
            where: {
              id: p.order.id,
              status: {
                in: huboDinero
                  ? [OrderStatus.PENDING, OrderStatus.FAILED, OrderStatus.CANCELLED]
                  : [OrderStatus.PENDING],
              },
            },
            data: { status: huboDinero ? OrderStatus.PENDING_REFUND : OrderStatus.FAILED },
          });
          // El dinero SÍ se capturó: se asienta con la orden, para que la devolución se pueda registrar.
          if (
            huboDinero &&
            marcada.count &&
            !(await tx.payment.findUnique({
              where: { externalId: p.externalId },
              select: { id: true },
            }))
          ) {
            const cobro = await tx.payment.create({
              data: {
                gateway: p.gateway,
                externalId: p.externalId,
                status: PaymentStatus.COMPLETED,
                amount: p.totalAmount,
                currency: p.currency,
                method: p.method,
                processedAt: new Date(),
                metadata: { source: 'settlement_failed', withoutTickets: true },
              },
            });
            await tx.order.updateMany({
              where: { id: p.order.id, paymentId: null },
              data: { paymentId: cobro.id },
            });
          }
          // El intent dice lo que pasó: con dinero, cobrado (nadie lo reintenta ni lo da por fallido).
          await tx.paymentIntent.update({
            where: { id: p.intentId },
            data: {
              status: huboDinero ? PaymentStatus.COMPLETED : PaymentStatus.FAILED,
              externalId: p.externalId,
            },
          });
          await tx.auditEvent.create({
            data: {
              action,
              entityType: 'Order',
              entityId: p.order.id,
              organizationId: p.organizationId,
              userId: p.userId ?? null,
              ipAddress: p.ipAddress ?? null,
              metadata: {
                publicId: p.order.publicId,
                channel: String(p.channel),
                totalAmount: p.totalAmount,
                gateway: p.gateway,
                externalId: p.externalId,
                reason: detail,
                reasonCode: reason,
                refundRequired: huboDinero,
                ...(unavailable?.detail ?? {}),
              },
            },
          });
          // La caja pudo haber devuelto este dinero antes de que quedara asentado: se compensa aquí.
          if (deCaja && huboDinero) await saldarOrden(tx, p.order.id);
          return huboDinero ? ('refund' as const) : ('failed' as const);
        })
      );
    } catch (cleanup) {
      // Ni siquiera se pudo dejar la marca: queda el error original y, al menos, el registro en bitácora/auditoría.
      this.logger.error(
        `Cobro ${p.externalId} de la orden ${p.order.publicId} sin emitir y sin poder marcarla por devolver: ${
          cleanup instanceof Error ? cleanup.message : cleanup
        }`
      );
      await this.audit
        .log({
          action,
          entityType: 'Order',
          entityId: p.order.id,
          organizationId: p.organizationId,
          userId: p.userId,
          metadata: {
            publicId: p.order.publicId,
            totalAmount: p.totalAmount,
            externalId: p.externalId,
            reason: detail,
            reasonCode: reason,
            refundRequired: huboDinero,
          },
          ipAddress: p.ipAddress,
        })
        .catch(() => undefined);
      throw p.error;
    }
    if (outcome === 'completed') return;
    if (outcome === 'failed') throw orderFailedConflict(p.order.publicId);
    // Se cobró y no hay boleto: el comprador en línea lo sabe por correo (el correo no promete que el dinero ya salió).
    // En caja no se manda: la persona está enfrente y la cajera le devuelve ahí mismo.
    if (String(p.channel) !== SalesChannel.TAQUILLA && isRealBuyerEmail(p.buyerEmail)) {
      try {
        await this.notifications.enqueuePendingRefund(
          p.order.id,
          p.buyerEmail,
          p.totalAmount,
          p.currency
        );
      } catch (e) {
        this.logger.error(
          `No se pudo encolar el aviso de ${p.order.publicId}: ${e instanceof Error ? e.message : e}`
        );
      }
    }
    throw refundRequiredConflict({
      publicId: p.order.publicId,
      totalAmount: p.totalAmount,
      currency: p.currency,
      paymentMethod: p.paymentMethod,
      reason,
    });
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

  /** Reintento con la misma clave: devuelve la orden ya creada, solo si es de esta organización. */
  private async findByIdempotencyKey(organizationId: string, key: string) {
    // Las guardadas antes del 25-12-2026 no llevan la organización delante.
    for (const idempotencyKey of [`${organizationId}:${key}`, key]) {
      const existing = await this.prisma.paymentIntent.findUnique({ where: { idempotencyKey } });
      if (!existing?.orderId) continue;
      const order = await this.prisma.order.findUnique({
        where: { id: existing.orderId, organizationId },
        include: { items: { include: { tickets: true } }, payment: true },
      });
      if (order) return order;
    }
    return null;
  }

  /**
   * Respuesta a una llave repetida. El `accessToken` solo existe en claro al crear, así que antes un reintento (el
   * mismo comprador tras perder la respuesta, otra pestaña) recibía la orden pelada y no podía seguir; además la fila
   * completa salía con la huella del enlace y los boletos de quien supiera la llave.
   *
   * - Llamador interno (taquilla): la orden de siempre, sin las huellas del enlace.
   * - Petición pública con prueba de que es el mismo comprador: la misma respuesta que la creación, con credencial
   *   nueva y cómo seguir pagando (`resumeForBuyer`).
   * - Petición pública sin prueba (p. ej. solo conoce la llave): lo mínimo para saber en qué quedó, sin credencial.
   */
  private async replayResponse<T extends ReplayableOrder>(order: T, dto: ResumeRequest) {
    // Una venta de TAQUILLA que no salió (fallida, o cobrada y por devolver) NO se «repite» como si hubiera salido: la
    // cola sin señal o un reintento del cajero con la misma llave vuelve a recibir el aviso. El comprador público
    // (`untrustedRequest`) conserva su respuesta de siempre: la web y las apps siguen o sueltan la llave con el estado.
    if (!dto.untrustedRequest) {
      if (order.status === OrderStatus.FAILED) throw orderFailedConflict(order.publicId);
      if (order.status === OrderStatus.PENDING_REFUND) {
        throw refundRequiredConflict({
          publicId: order.publicId,
          totalAmount: roundMoney(Number(order.totalAmount)),
          currency: String(order.currency),
          paymentMethod: String((order as { paymentMethod?: unknown }).paymentMethod ?? ''),
          reason: 'replay',
        });
      }
    }
    // La llave repetida devuelve la orden de entonces: si el comprador acaba de aprobar un total menor, no se le
    // deja seguir con ella sin que lo confirme (ver order-total.ts). Para cambiarla, llave nueva (reemplaza la vieja).
    if (
      order.status === OrderStatus.PENDING &&
      totalExceedsExpected(roundMoney(Number(order.totalAmount)), dto.expectedTotal)
    ) {
      throw orderTotalChanged(
        roundMoney(dto.expectedTotal!),
        roundMoney(Number(order.totalAmount)),
        String(order.currency)
      );
    }
    if (!dto.untrustedRequest) return withoutAccessHashes(order);
    const resumed = await this.resumeForBuyer(order, dto);
    if (resumed) return { ...resumed, replayed: true };
    // Sin prueba de dueño NO sale el `id` interno (junto con la llave serviría para tocar otras rutas de pago): solo
    // el folio público. El tipo conserva `id` porque el llamador interno (taquilla) siempre recibe la fila completa
    // y nunca llega aquí; esta rama solo responde a `untrustedRequest`.
    const minimal = {
      publicId: order.publicId,
      status: order.status,
      totalAmount: order.totalAmount,
      subtotal: order.subtotal,
      fees: order.fees,
      taxAmount: order.taxAmount,
      currency: order.currency,
      expiresAt: order.expiresAt,
      replayed: true,
    };
    return minimal as typeof minimal & Pick<T, 'id'>;
  }

  /**
   * ¿Quien pide es el dueño? Cuenta (la de la orden o la del mismo correo), o sesión de invitado firmada que apartó
   * estos lugares MÁS el mismo correo. Conocer la llave de idempotencia, los ids de los lugares o el correo no basta.
   */
  private async isSameBuyer(
    order: ReplayableOrder,
    holdIds: string[],
    dto: ResumeRequest,
    // Para entregar credenciales se exige también el mismo correo; para reemplazar la propia orden basta la sesión
    // firmada que tiene TODOS los lugares (corregir un correo mal escrito no debe dejar al comprador atrapado).
    opts: { requireEmail: boolean } = { requireEmail: true }
  ) {
    if (dto.actorUserId) {
      try {
        await this.assertOrderAccess(order, { userId: dto.actorUserId });
        return true;
      } catch (e) {
        if (!(e instanceof ForbiddenException)) throw e;
      }
    }
    if (!dto.guestSessionId || !holdIds.length) return false;
    if (opts.requireEmail && normalizeEmail(dto.buyerEmail) !== normalizeEmail(order.buyerEmail)) {
      return false;
    }
    const holds = await this.prisma.seatHold.findMany({
      where: { id: { in: holdIds } },
      select: { id: true, sessionId: true },
    });
    return (
      holds.length === holdIds.length && holds.every((h) => h.sessionId === dto.guestSessionId)
    );
  }

  /**
   * Retoma una orden PENDING (o ya pagada) del mismo comprador: credencial NUEVA (rotación, la anterior vale 24 h),
   * pase de este navegador y, si sigue esperando pago, cómo seguir. Misma forma que la respuesta de creación.
   * `null` si no es la misma compra o no se comprobó que sea el dueño.
   */
  private async resumeForBuyer(
    order: ReplayableOrder,
    dto: ResumeRequest,
    // La llave repetida exige la MISMA compra; el 409 de lugares ocupados solo exige que sea SU orden en curso.
    opts: { sameHolds: boolean; checkExpectedTotal?: boolean } = { sameHolds: true }
  ) {
    if (!dto.actorUserId && !dto.guestSessionId) return null; // sin nada con qué probarlo, ni se consulta
    if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.COMPLETED) return null;
    const intents = await this.prisma.paymentIntent.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'desc' },
    });
    const orderHoldIds = holdIdsOfIntents(intents);
    if (opts.sameHolds && !sameHoldSet(orderHoldIds, requestedHoldIds(dto))) return null;
    if (!(await this.isSameBuyer(order, orderHoldIds, dto))) return null;

    // Retomar una orden PENDING cobraría SU total: si es mayor al que el comprador aprobó en pantalla se le pide que lo
    // confirme. Va DESPUÉS de comprobar que es el dueño (a un tercero no se le dice el total ajeno) y ANTES de rotar la
    // credencial (rotar y tirar el token mataría el enlace del correo con la referencia).
    if (
      opts.checkExpectedTotal &&
      order.status === OrderStatus.PENDING &&
      totalExceedsExpected(roundMoney(Number(order.totalAmount)), dto.expectedTotal)
    ) {
      throw orderTotalChanged(
        roundMoney(dto.expectedTotal!),
        roundMoney(Number(order.totalAmount)),
        String(order.currency)
      );
    }

    const { accessToken } = await this.mintShareLink(order.id);
    const full = await this.prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true, event: true },
    });
    if (!full) return null;
    const open = intents.find((i) => paymentActionFromIntent(i));
    const paymentAction =
      order.status === OrderStatus.PENDING && open ? paymentActionFromIntent(open) : undefined;
    return {
      ...withoutAccessHashes(full),
      accessToken,
      deviceToken: issueDeviceToken(order.id).deviceToken,
      ...(paymentAction ? { paymentAction } : {}),
    };
  }

  /**
   * ¿El comprador ya empezó a pagar esta orden? Lo que se VE en la base: un cobro completo, o una referencia/enlace de
   * Banorte ya entregado (SPEI/OXXO/3DS: el dinero puede estar en camino aunque la pasarela aún no avise).
   */
  private paymentStartedInDb(
    order: { paymentId: string | null },
    intents: Array<{
      provider: PaymentGateway;
      status: PaymentStatus;
      externalId: string | null;
      metadata: unknown;
      createdAt: Date;
    }>
  ) {
    if (order.paymentId) return true;
    return intents.some((i) => {
      if (i.status === PaymentStatus.COMPLETED) return true;
      if (i.status !== PaymentStatus.PENDING) return false;
      // Un intent recién creado sin `externalId` NO es «sin empezar»: la llamada a la pasarela puede estar en curso
      // (CentumPay tarda hasta 15 s y reintenta) y el comprador aún recibirá su enlace o referencia. Solo pasado el
      // plazo se considera que esa llamada nunca llegó a hacerse.
      if (!i.externalId) return Date.now() - i.createdAt.getTime() < STARTING_GRACE_MS;
      if (i.provider !== PaymentGateway.BANORTE) return false;
      const meta = (i.metadata as { reference?: unknown; redirectUrl?: unknown } | null) ?? {};
      return Boolean(meta.reference || meta.redirectUrl || i.externalId);
    });
  }

  /**
   * ANTES de la transacción (hay red): de las órdenes PENDING que ocupan estos lugares, cuáles se pueden reemplazar.
   * Todas las condiciones juntas: (1) la orden es SUYA (misma prueba que retomar, sobre todos sus lugares); (2) en la
   * base no hay cobro iniciado (`paymentStartedInDb`); (3) si es CentumPay, la pasarela dice que esa venta NO está
   * pagada. Si no se puede comprobar (la pasarela no responde), NO se reemplaza: 409 con cómo retomarla.
   * La transacción vuelve a comprobar (2) bajo candado; lo que aquí no se pueda verificar jamás se reemplaza.
   */
  private async replaceableRivals(dto: ResumeRequest, holdIds: string[]): Promise<Set<string>> {
    const none = new Set<string>();
    if (!dto.untrustedRequest || (!dto.actorUserId && !dto.guestSessionId) || !holdIds.length) {
      return none;
    }
    const claimed = await this.prisma.seatHold.findMany({
      where: { id: { in: holdIds }, orderId: { not: null } },
      select: { orderId: true },
    });
    const ids = [...new Set(claimed.map((h) => h.orderId).filter((o): o is string => !!o))];
    if (!ids.length) return none;
    const rivals = await this.prisma.order.findMany({
      where: { id: { in: ids }, status: OrderStatus.PENDING, paymentId: null },
    });
    const verified = new Set<string>();
    for (const rival of rivals) {
      if (!isWebLikeChannel(rival.channel)) continue; // una venta de taquilla no se reemplaza desde el comprador
      const intents = await this.prisma.paymentIntent.findMany({ where: { orderId: rival.id } });
      if (this.paymentStartedInDb(rival, intents)) continue;
      const rivalHolds = holdIdsOfIntents([...intents].sort((a, b) => +b.createdAt - +a.createdAt));
      if (
        !(await this.isSameBuyer(rival, [...new Set([...holdIds, ...rivalHolds])], dto, {
          requireEmail: false,
        }))
      )
        continue;
      if (!(await this.centumNotPaid(intents))) continue;
      verified.add(rival.id);
    }
    return verified;
  }

  /** CentumPay: ninguna de sus ventas abiertas está pagada. Sin respuesta de la pasarela = no comprobado = false. */
  private async centumNotPaid(
    intents: Array<{
      provider: PaymentGateway;
      status: PaymentStatus;
      externalId: string | null;
      metadata: unknown;
    }>
  ) {
    for (const intent of intents) {
      if (intent.provider !== PaymentGateway.CENTUMPAY || intent.status !== PaymentStatus.PENDING)
        continue;
      if (!intent.externalId) continue; // la venta nunca llegó a crearse en la pasarela: no hay nada que cobrar
      const accountId = (intent.metadata as { gatewayAccountId?: unknown } | null)
        ?.gatewayAccountId;
      if (!this.gateways || typeof accountId !== 'string') return false;
      try {
        const found = await this.gateways.accountForWebhook(accountId);
        if (!found) return false;
        const result = await this.gateways.provider.capture(
          intent.externalId,
          undefined,
          found.account
        );
        if (result.success) return false; // ya la pagaron: el cobro existe, la orden no se toca
      } catch {
        return false; // no se pudo verificar: se protege el dinero, no el trámite
      }
    }
    return true;
  }

  /**
   * DENTRO de la transacción de la orden nueva: cancela las órdenes PENDING verificadas por `replaceableRivals`, con
   * candado de fila y la comprobación de «sin cobro iniciado» repetida. Sus intents NO se tocan: si el comprador paga
   * esa venta vieja de todos modos, la conciliación la encuentra, `completeOrder` ve la orden CANCELLED y la deja en
   * PENDING_REFUND con `payment.late_settlement` (dinero a devolver, con rastro, nunca perdido).
   */
  private async replacePendingOrders(
    tx: Prisma.TransactionClient,
    liveIds: string[],
    verified: Set<string>,
    replacedBy: { id: string; publicId: string }
  ) {
    // Las filas de estas órdenes ya están bloqueadas desde el inicio de la transacción (antes que los lugares: mismo orden
    // que `completeOrder`, para no interbloquear con un pago que llega a la vez).
    if (!liveIds.every((id) => verified.has(id))) return false;
    const orders = await tx.order.findMany({ where: { id: { in: liveIds } } });
    const intents = await tx.paymentIntent.findMany({ where: { orderId: { in: liveIds } } });
    for (const o of orders) {
      if (o.status !== OrderStatus.PENDING) return false;
      if (
        this.paymentStartedInDb(
          o,
          intents.filter((i) => i.orderId === o.id)
        )
      )
        return false;
    }
    const cancelled = await tx.order.updateMany({
      where: { id: { in: liveIds }, status: OrderStatus.PENDING, paymentId: null },
      data: { status: OrderStatus.CANCELLED },
    });
    if (cancelled.count !== liveIds.length) return false;
    // Marca las ventas viejas: la conciliación de CentumPay las sigue buscando más allá de su ventana normal, porque un
    // pago a una orden reemplazada es dinero a devolver y no puede quedar sin verse (payment.service reconcileCentumPay).
    for (const i of intents) {
      if (i.status !== PaymentStatus.PENDING) continue;
      await tx.paymentIntent.update({
        where: { id: i.id },
        data: {
          metadata: {
            ...((i.metadata as Record<string, unknown> | null) ?? {}),
            replacedByOrderId: replacedBy.id,
          },
        },
      });
    }
    for (const o of orders) {
      await tx.auditEvent.create({
        data: {
          action: 'order.replaced',
          entityType: 'Order',
          entityId: o.id,
          organizationId: o.organizationId,
          metadata: {
            publicId: o.publicId,
            replacedByOrderId: replacedBy.id,
            replacedByPublicId: replacedBy.publicId,
            previousTotal: Number(o.totalAmount),
            reason: 'buyer_changed_payment',
            note: 'Cancelada porque el mismo comprador la reabrió con otro método, meses o cupón. Si llega un pago a esta orden queda en PENDING_REFUND (payment.late_settlement).',
          },
        },
      });
    }
    return true;
  }

  /**
   * 409 de «esos lugares ya están en otra orden». A quien se comprueba que es el dueño de esa orden se le da con qué
   * retomarla (`resume`); a cualquier otro, solo que elija otros lugares: nada de la orden ajena.
   */
  private async conflictForHolds(rivalOrderId: string, dto: ResumeRequest) {
    if (!dto.actorUserId && !dto.guestSessionId) return holdsInAnotherOrder();
    const rival = await this.prisma.order.findUnique({ where: { id: rivalOrderId } });
    const resumed = rival
      ? await this.resumeForBuyer(rival, dto, { sameHolds: false, checkExpectedTotal: true })
      : null;
    if (!resumed) return holdsInAnotherOrder();
    return holdsInAnotherOrder({
      publicId: resumed.publicId,
      status: resumed.status,
      expiresAt: resumed.expiresAt,
      accessToken: resumed.accessToken,
      deviceToken: resumed.deviceToken,
      totalAmount: resumed.totalAmount,
      currency: resumed.currency,
      ...(resumed.paymentAction ? { paymentAction: resumed.paymentAction } : {}),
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
          omit: { quote: false },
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
      omit: { quote: false },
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
      devolucion: devolucionDe(order, { conQuien: false }),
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
    const via = await this.assertOrderAccess(order, requester, { enlaceDeTaquilla: true });
    // Enlace firmado de la taquilla (order-share-token.ts): solo ve la compra.
    const deTaquilla = via === 'link' && esEnlaceFirmado(requester.accessToken);
    // Con solo el enlace del correo se ve la compra, no los códigos de los boletos:
    // esos piden el teléfono confirmado (código de 6 dígitos al correo).
    const deviceVerified = via === 'account' || verifyDeviceToken(requester.deviceToken, order.id);
    // El token nunca vuelve en una lectura: solo se entregó al crear la orden.
    // Lo interno de la caja (desglose del cobro, cajero, folio del aparato) no es del comprador.
    const {
      accessTokenHash: _hash,
      accessTokenAt: _issuedAt,
      accessTokenPrevHash: _prev,
      posOps: _posOps,
      cashierId: _cashierId,
      clientSaleId: _clientSaleId,
      // Comisión de la plataforma y a quién va cada cargo: datos del organizador, no del comprador.
      commissionAmount: _commission,
      chargeLines: _chargeLines,
      ...safe
    } = order;
    void _prev;
    void _posOps;
    void _cashierId;
    void _clientSaleId;
    void _commission;
    void _chargeLines;
    // Auditoría 19-12-2026: `ticket.code` se teclea en la puerta; el comprador original
    // no debe verlo en boletos que ya transfirió o revendió.
    const held = new Set(
      (await this.ticketsHeldByRequester(order, requester, via)).map((t) => t.id)
    );
    const items = safe.items.map((item) => ({
      ...item,
      tickets: item.tickets.map((t) =>
        held.has(t.id)
          ? deviceVerified
            ? t
            : { ...t, code: null }
          : // Ni el código ni de quién es ahora.
            { ...t, code: null, buyerName: null, buyerEmail: null, transferred: true }
      ),
    }));
    const policies = await this.deadlineDaysByOrg([order.organizationId]);
    // Con el enlace de la taquilla, una orden reembolsada, cancelada o con todos sus boletos transferidos enseña solo su
    // estado: ni boletos ni datos de quién compró ni del reembolso.
    const boletos = order.items.reduce((n, item) => n + item.tickets.length, 0);
    if (
      deTaquilla &&
      (order.status === OrderStatus.REFUNDED ||
        order.status === OrderStatus.CANCELLED ||
        (boletos > 0 && held.size === 0))
    ) {
      // Lista cerrada: solo lo que dice qué evento era y en qué quedó la compra. Ni montos, ni reembolso, ni ids.
      return {
        publicId: order.publicId,
        status: order.status,
        currency: order.currency,
        createdAt: order.createdAt,
        // Del evento, solo lo que se lee en pantalla: ni ids, ni dirección, ni configuración.
        event: {
          title: order.event.title,
          slug: order.event.slug,
          startsAt: order.event.startsAt,
          status: order.event.status,
          venue: order.event.venue
            ? { name: order.event.venue.name, city: order.event.venue.city }
            : null,
        },
        items: [],
        refunds: [],
        devolucion: null,
        pendingPayment: null,
        soloEstado: true,
        todoTransferido:
          order.status !== OrderStatus.REFUNDED && order.status !== OrderStatus.CANCELLED,
        deviceVerified: false,
      };
    }
    return {
      ...safe,
      // El enlace se reenvía por WhatsApp: abre la compra, pero no dice el correo ni el teléfono de quien compró.
      ...(via === 'link' ? { buyerEmail: null, buyerPhone: null } : {}),
      items:
        via === 'link'
          ? items.map((item) => ({
              ...item,
              tickets: item.tickets.map((t) => ({ ...t, buyerEmail: null })),
            }))
          : items,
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
      include: { event: { select: { title: true, organizationId: true, esMuestra: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    // Un reintento abre una venta en la pasarela real: la muestra no la tiene.
    assertNotSample(order.event, 'payment');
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
    let holdsUntil = new Date(Math.min(...holds.map((h) => h.expiresAt.getTime())));
    const account = this.gateways ? await this.gateways.accountForSale(order.organizationId) : null;
    if (!account || !this.gateways) {
      throw new ConflictException('El pago con tarjeta no está disponible en este momento.');
    }

    const attempt = intents.length + 1;
    let vencian: AntesDelCobro = new Map();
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
        // Otro intento de cobro real: el apartado alcanza para resolverlo, sin pasar del tope.
        const { antes, hasta } = await alargarParaCobro(tx, holdIds);
        vencian = antes;
        if (hasta) {
          holdsUntil = hasta;
          await tx.order.update({ where: { id: order.id }, data: { expiresAt: hasta } });
        }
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
        ...acortarSinCobro(this.prisma, order.id, vencian),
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

  async authorizeBuyerAction(
    publicId: string,
    requester: OrderRequester,
    /** Solo pedir y confirmar el código del teléfono aceptan el enlace de la taquilla (el código llega al correo). */
    opts: { enlaceDeTaquilla?: boolean } = {}
  ) {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        organizationId: true,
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
    await this.assertOrderAccess(order, requester, opts);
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
   * Concede acceso al dueño de la orden, al correo del comprador **ya verificado** o a quien
   * presente el token de acceso vigente que se envió por correo.
   */
  async assertOrderAccess(
    order: {
      id?: string;
      organizationId?: string;
      userId: string | null;
      buyerEmail: string;
      accessTokenHash: string | null;
      accessTokenAt: Date | null;
      accessTokenPrevHash?: string | null;
    },
    requester: OrderRequester,
    /** Solo la vista de la compra acepta el enlace firmado de la taquilla; las acciones del comprador, no. */
    opts: { enlaceDeTaquilla?: boolean } = {}
  ): Promise<'account' | 'link'> {
    if (requester.userId && order.userId === requester.userId) return 'account';

    // El correo de la sesión no basta: se pregunta a la base si la cuenta probó que es suyo.
    const account = requester.userId ? await accountEmail(this.prisma, requester.userId) : null;
    if (account?.verified && sameEmail(account.verified, order.buyerEmail)) return 'account';

    if (
      opts.enlaceDeTaquilla &&
      esEnlaceFirmado(requester.accessToken) &&
      order.id &&
      order.organizationId &&
      enlaceAbre(requester.accessToken, {
        id: order.id,
        organizationId: order.organizationId,
        accessTokenAt: order.accessTokenAt,
      })
    ) {
      return 'link';
    }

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

    if (account && !account.verified && sameEmail(account.email, order.buyerEmail)) {
      throw new ForbiddenException(emailNotVerifiedBody());
    }
    throw new ForbiddenException('No tienes acceso a esta orden');
  }

  /**
   * Enlace de la orden para la taquilla: firmado y aparte (order-share-token.ts). No rota el token del comprador, así
   * que su enlace del correo sigue abriendo. Vence DIAS_TRAS_EL_EVENTO después del evento.
   */
  async mintStaffShareLink(orderId: string): Promise<{ shareUrl: string }> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        publicId: true,
        organizationId: true,
        accessTokenAt: true,
        event: { select: { startsAt: true, endsAt: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    // Sin token de acceso (cuenta borrada): la compra ya no se comparte.
    if (!order.accessTokenAt)
      throw new BadRequestException('Esta compra ya no se puede compartir.');
    const vence = venceElEnlace(order.event.endsAt ?? order.event.startsAt);
    return { shareUrl: orderShareUrl(order.publicId, firmarEnlace(order, vence)) };
  }

  /**
   * Enlace de comprador rotando su token (lo usa el correo de confirmación)
   * (`{WEB_URL}/orders/{publicId}?t=…`). El texto del token solo existe al crearlo, así
   * que se rota como en el correo de confirmación: el anterior sigue valiendo 24 h.
   * Abre la orden, no los boletos: para ver el QR sigue pidiendo el código del correo.
   */
  async mintShareLink(orderId: string): Promise<{ shareUrl: string; accessToken: string }> {
    const token = randomBytes(32).toString('base64url');
    // Compare-and-swap: dos rotaciones a la vez (dos repeticiones de la misma llave, un 409 y una repetición) leían el
    // mismo hash anterior y la segunda dejaba muerto el token que la primera ya había entregado.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const previous = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { publicId: true, accessTokenHash: true },
      });
      if (!previous) throw new NotFoundException('Order not found');
      const swapped = await this.prisma.order.updateMany({
        where: { id: orderId, accessTokenHash: previous.accessTokenHash ?? null },
        data: {
          accessTokenHash: this.hashToken(token),
          accessTokenAt: new Date(),
          accessTokenPrevHash: previous.accessTokenHash ?? null,
        },
      });
      if (swapped.count === 1) {
        return { shareUrl: orderShareUrl(previous.publicId, token), accessToken: token };
      }
    }
    throw new ConflictException({
      statusCode: 409,
      code: 'ORDER_ACCESS_BUSY',
      message: 'No se pudo renovar el enlace de la orden; intenta de nuevo.',
    });
  }

  /**
   * QR, cartera y PDF: la credencial de entrada. Con cuenta basta la sesión; con
   * el enlace del correo hace falta además el teléfono confirmado (Adam, 19-12-2026:
   * «si no cualquiera con ese link puede entrar»).
   */
  async assertTicketAccess(
    order: Parameters<OrdersService['assertOrderAccess']>[0] & { id: string },
    requester: OrderRequester
  ): Promise<'account' | 'link'> {
    // El enlace de la taquilla también llega aquí: igual que el del correo, pide el teléfono confirmado.
    const via = await this.assertOrderAccess(order, requester, { enlaceDeTaquilla: true });
    if (via === 'account' || verifyDeviceToken(requester.deviceToken, order.id)) return via;
    throw new ForbiddenException({
      statusCode: 403,
      code: DEVICE_REQUIRED_CODE,
      message:
        'Confirma este teléfono con el código que te mandamos al correo para ver tus boletos.',
    });
  }

  /**
   * Cuenta sin dueño donde esperan las compras de invitado de un correo que alguien registró sin probarlo. Sin
   * contraseña, sin correo real y con nombre al azar: nadie puede entrar ni reservarla de antemano.
   */
  private async holdingAccount(email: string, buyerName: string): Promise<string> {
    const previous = await this.prisma.order.findFirst({
      where: {
        buyerEmail: emailEquals(email),
        user: { email: { endsWith: GUEST_HOLDING_DOMAIN } },
      },
      select: { userId: true },
    });
    if (previous) return previous.userId;
    const created = await this.prisma.user.create({
      data: {
        email: `guest-${randomBytes(12).toString('hex')}${GUEST_HOLDING_DOMAIN}`,
        firstName: buyerName.split(' ')[0] || 'Guest',
        lastName: buyerName.split(' ').slice(1).join(' ') || 'Buyer',
      },
    });
    return created.id;
  }

  private tokenMatches(token: string, expectedHash: string) {
    const digest = Buffer.from(this.hashToken(token));
    const expected = Buffer.from(expectedHash);
    return digest.length === expected.length && timingSafeEqual(digest, expected);
  }

  async listForUser(userId: string) {
    const account = await accountEmail(this.prisma, userId);
    const verified = account?.verified ?? null;
    const orders = await this.prisma.order.findMany({
      // Por correo solo si está verificado; lo comprado con la cuenta es suyo siempre.
      where: verified ? { OR: [{ userId }, { buyerEmail: emailEquals(verified) }] } : { userId },
      orderBy: { createdAt: 'desc' },
      // Antes 50: un comprador frecuente perdía sus órdenes viejas sin aviso.
      take: 200,
      include: {
        payment: { select: { currency: true } },
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            // Zona horaria del evento: «Mis boletos» muestra la hora del evento en su zona.
            timezone: true,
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
    const holders = await holdersOf(
      this.prisma,
      orders.flatMap((order) =>
        order.items.flatMap((item) => item.tickets.map((t) => ({ id: t.id, order })))
      )
    );
    const me = { userId, verified };
    // `payment` solo se lee para la moneda de lo devuelto: no viaja en la lista del comprador.
    return orders.map(({ payment, ...order }) => ({
      ...order,
      event: { ...order.event, artwork: liteArtworkOf(order.event.artwork) },
      // Un boleto que ya cambió de portador (transferido o revendido) se marca y va sin código: `ticket.code` se
      // teclea en la puerta. Tampoco se dice de quién es ahora. Mismo trato que `getForRequester`.
      items: order.items.map((item) => ({
        ...item,
        tickets: item.tickets.map(({ buyerEmail, ...ticket }) =>
          isMine(me, holders.get(ticket.id), buyerEmail, order.buyerEmail)
            ? ticket
            : { ...ticket, code: null, buyerName: null, transferred: true }
        ),
      })),
      refunds: order.refunds.map(toBuyerRefund),
      devolucion: devolucionDe({ ...order, payment }, { conQuien: false }),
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
   * Con cuenta: es suyo si es el titular (`common/ticket-holder`) o si el portador es su correo ya verificado.
   * Con el enlace del correo de compra: los que siguen a nombre del correo de la orden.
   */
  private async ticketsHeldByRequester(
    order: Awaited<ReturnType<OrdersService['getByPublicId']>>,
    requester: OrderRequester,
    via: 'account' | 'link'
  ) {
    const tickets = order.items.flatMap((i) => i.tickets);
    const portador = (t: (typeof tickets)[number]) => t.buyerEmail ?? order.buyerEmail;
    const holders = await holdersOf(
      this.prisma,
      tickets.map((t) => ({ id: t.id, order: order as HolderOrder }))
    );
    if (via === 'link' || !requester.userId) {
      return tickets.filter(
        (t) =>
          sameEmail(portador(t), order.buyerEmail) &&
          !givenAway(holders.get(t.id), order as HolderOrder)
      );
    }
    const account = await accountEmail(this.prisma, requester.userId);
    const me = { userId: requester.userId, verified: account?.verified ?? null };
    return tickets.filter((t) => isMine(me, holders.get(t.id), t.buyerEmail, order.buyerEmail));
  }

  async getQrCodesForOrder(publicId: string, requester: OrderRequester) {
    const order = await this.getByPublicId(publicId);
    // Los QR son la credencial de entrada: mismo control que la orden.
    const via = await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    // Única fuente de la clave de firma; en producción exige TICKET_QR_SECRET
    // propio, igual que el escáner que va a verificar estos QR.
    const secret = requireTicketQrSecret();
    const tickets = await this.ticketsHeldByRequester(order, requester, via);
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
    const via = await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }

    const secret = requireTicketQrSecret();
    const tickets = await this.ticketsHeldByRequester(order, requester, via);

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
            timezone: (order.event as { timezone?: string | null }).timezone ?? null,
            venue: order.event.venue?.name ?? null,
          },
      /** Segundos que dura cada ventana; el telefono usa el mismo valor. */
      rotationSeconds: QR_ROTATION_SECONDS,
      tickets: tickets.map((t) => {
        const fields = walletTicketFields(
          t,
          offerByTicket.get(t.id) ?? null,
          accessZones,
          eventRow?.metadata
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
    const account = await accountEmail(this.prisma, userId);
    if (!account) throw new NotFoundException('Usuario no encontrado');
    const me = { userId, verified: account.verified };

    const secret = requireTicketQrSecret();
    // Candidatos: lo comprado con la cuenta, lo recibido por transferencia y, solo con el correo verificado, lo que
    // está a nombre de ese correo. Quién es hoy el titular se decide abajo.
    const byEmail = account.verified ? emailEquals(account.verified) : null;
    const candidates = await this.prisma.ticket.findMany({
      where: {
        status: { in: [TicketStatus.SOLD, TicketStatus.USED] },
        OR: [
          { orderItem: { order: { userId } } },
          { transfers: { some: { status: 'ACCEPTED', toUserId: userId } } },
          ...(byEmail
            ? [
                { buyerEmail: byEmail },
                { buyerEmail: null, orderItem: { order: { buyerEmail: byEmail } } },
              ]
            : []),
        ],
      },
      include: {
        event: { select: WALLET_EVENT_SELECT },
        offer: { select: { zone: true } },
        orderItem: {
          select: {
            buyerTypeName: true,
            order: { select: HOLDER_ORDER_SELECT },
          },
        },
      },
      orderBy: { event: { startsAt: 'asc' } },
      // Con holgura: parte de los candidatos pueden haberse regalado ya.
      take: 600,
    });
    const holders = await holdersOf(
      this.prisma,
      candidates.map((t) => ({ id: t.id, order: t.orderItem?.order }))
    );
    const tickets = candidates
      .filter((t) => isMine(me, holders.get(t.id), t.buyerEmail, t.orderItem?.order?.buyerEmail))
      .slice(0, 200);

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
      // Las apps muestran «confirma tu correo» sin dejar de enseñar lo comprado con la cuenta.
      emailVerificationRequired: account.verificationPending,
      events: [...porEvento.values()].map(({ event, tickets: ts }) => ({
        event: walletEventView(event),
        tickets: ts.map((t) => {
          const accessZones = event.venue?.id ? (zonesByVenue.get(event.venue.id) ?? []) : [];
          const fields = walletTicketFields(
            t,
            (t as { offer?: { zone?: string } }).offer?.zone ?? null,
            accessZones,
            event.metadata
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
    const via = await this.assertTicketAccess(order, requester);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    // Auditoría 19-12-2026: el PDF traía TODOS los boletos de la orden con su código,
    // también los que ya se transfirieron; el ex-dueño seguía teniendo la credencial.
    const held = new Set(
      (await this.ticketsHeldByRequester(order, requester, via)).map((t) => t.id)
    );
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
      sample: isSample(order.event),
    });
  }

  async requestCfdiForBuyer(
    publicId: string,
    userId: string,
    data: { receptorRfc: string; receptorNombre: string; receptorUsoCfdi?: string }
  ) {
    const account = await accountEmail(this.prisma, userId);
    if (!account) throw new BadRequestException('User required');
    const order = await this.getByPublicId(publicId);
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('Order not completed');
    }
    if (order.userId !== userId && !sameEmail(account.verified, order.buyerEmail)) {
      if (sameEmail(account.email, order.buyerEmail)) {
        throw new ForbiddenException(emailNotVerifiedBody());
      }
      throw new BadRequestException('Not your order');
    }

    return this.billing.stampOrderInvoice(order.organizationId, {
      orderId: order.id,
      receptorRfc: data.receptorRfc,
      receptorNombre: data.receptorNombre,
      receptorUsoCfdi: data.receptorUsoCfdi,
    });
  }
}

/** Venta de demostración de un evento de muestra: se arma aquí mismo; no se llama a ninguna pasarela. */
function sampleIntent(orderId: string, publicId: string) {
  const intentId = `muestra_${orderId}`;
  return {
    intentId,
    externalId: intentId,
    status: 'requires_action' as const,
    redirectUrl: `${getBanorteConfig().returnUrl.replace(/\/$/, '')}/orders/${publicId}/pago?result=ok&demo=1`,
    metadata: { type: 'CARD', demo: true, muestra: true },
  };
}
