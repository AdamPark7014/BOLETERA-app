import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  EventStatus,
  Currency,
  SalesChannel,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
  OrderStatus,
  RefundReason,
  RefundStatus,
  TicketStatus,
  HoldStatus,
  Prisma,
} from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import {
  getProvider,
  initDefaultProviders,
  BanorteProvider,
  demoPaymentsAllowed,
  getBanorteConfig,
  getBanorteIpnEndpoints,
  validateBanorteProductionConfig,
} from '@boletera/payments';
import { PaymentGatewayService } from './payment-gateway.service';
import { generateTicketCode } from '@boletera/crypto';
import { liberarBoletos } from '../../common/liberar-boleto';
import { AuditService } from '../../common/audit.service';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { fueCambioDeBoletos, isMixedPayment, paymentSplit } from '../../common/payment-parts';
import { claveDeCobro, cobrosDuplicadosPendientes } from '../../common/cobros-duplicados';
import {
  bloquearVenta,
  bloquearVentaDeOrden,
  claveDeCaja,
  claveDeVenta,
  devueltoSinEspejo,
  registrarVenta,
  saldarOrden,
} from '../../common/venta-de-caja';
import {
  cuentaDeVenta,
  enCentavos,
  enPesos,
  esCobroDeCaja,
  loComprometido,
} from '../../common/dinero-de-venta';
import { COMPENSATION_NOTE_PREFIX } from '../notification/refund-policy';
import { DB_RETRY_ATTEMPTS, isRetryableDbConflict, withDbRetry } from '../../common/db-retry';
import { methodPricesEnabled, priceMethodGroup } from '../../common/method-price';
import { paymentDeadline } from '../../common/payment-window';
import {
  REAL_ORDERS,
  SAMPLE_PAYMENT_SOURCE,
  assertNotSample,
  isSample,
  sampleRefusal,
} from '../../common/sample-event';
import { esRechazoConfirmado } from '../../common/seat-paying';
import { registrarRechazoBanorte } from './banorte-rechazo';
import { makeOrderItemPicker } from '../../common/order-item-picker';
import {
  deadlinesFromSettings,
  mergeDeadlineSettings,
  type DeadlinePatch,
} from '../notification/refund-policy';
import {
  chargeableMethods,
  checkoutMethodOffered,
  mergeMethodSettings,
  methodsFromSettings,
  offeredCheckoutMethods,
  type MethodPatch,
} from './payment-methods';
import { msiConfigFromSettings, type MsiPlan } from '../../common/msi';
import { PrismaService } from '../prisma/prisma.service';
import { ACCION_ENTREGA } from '../orders/paid-delivery';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';
import { NotificationService } from '../notification/notification.service';
import { WaitlistService } from '../waitlist/waitlist.service';

initDefaultProviders();

/** Ventas viejas de órdenes reemplazadas que se vuelven a consultar por corrida de conciliación (ver reconcileCentumPay). */
const REPLACED_BATCH = 10;

/**
 * Tolerancia al comparar importes (un centavo).
 *
 * Se exporta para que cualquier lectura que contraste COBRADO vs. ESPERADO
 * (la tabla de órdenes del admin, la conciliación) use exactamente el mismo
 * umbral que la emisión: si difirieran, la pantalla marcaría descuadres que el
 * motor considera cuadrados, y al revés.
 */
export const SETTLEMENT_TOLERANCE = 0.01;

/**
 * Vigencia del intent por método de pago.
 *
 * Sin una fecha límite escrita en el intent nadie sabía, al llegar el abono, si
 * la reserva seguía viva (F1-03). `PaymentIntent.expiresAt` existía en el
 * esquema y jamás se escribía.
 *
 * La ventana vive en `common/payment-window.ts` porque tiene que ser LA MISMA
 * que gobierna el hold de butaca y la caducidad de la orden: si el intent dura
 * más que el hold, le prometemos al comprador un plazo que el inventario no
 * respeta, y cada pago tardío se convierte en una devolución.
 */

type SettlementBlockAction =
  | 'payment.late_settlement'
  | 'payment.settlement_mismatch'
  | 'order.insufficient_inventory';

/**
 * El dinero entró pero NO se puede emitir.
 *
 * Se lanza dentro de la transacción de `completeOrder` para abortarla: la orden
 * queda intacta (sin boletos, sin Payment) y el manejador externo la marca
 * PENDING_REFUND, asienta el cobro y audita el motivo. Marcar la orden dentro de la misma
 * transacción sería inútil: el rollback borraría también esa marca.
 */
/** Estados desde los que un cobro que no se puede emitir manda la orden a «por devolver». */
const REFUNDABLE_FROM: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.FAILED,
  OrderStatus.CANCELLED,
];

export class SettlementBlockedError extends Error {
  constructor(
    readonly action: SettlementBlockAction,
    message: string,
    readonly metadata: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SettlementBlockedError';
  }
}

/**
 * Qué apartados pagó una orden. La reserva vive en el intent que creó la orden: un intent posterior (reintentar el pago)
 * no repite `holdIds`, así que se busca el más reciente que sí las traiga. `intents` va del más nuevo al más viejo.
 */
export function apartadosDeLaOrden<T extends { metadata: unknown }>(intents: T[]) {
  const intentWithHolds = intents.find((i) => {
    const meta = i.metadata as Record<string, unknown> | null;
    return Array.isArray(meta?.holdIds) && (meta.holdIds as string[]).length > 0;
  });
  const pendingIntent = intentWithHolds ?? intents[0];
  const intentMeta = (pendingIntent?.metadata as Record<string, unknown>) ?? {};
  const holdIds = Array.isArray(intentMeta.holdIds) ? (intentMeta.holdIds as string[]) : [];
  const metaItems = Array.isArray(intentMeta.items)
    ? (intentMeta.items as { offerId: string; holdIds: string[] }[])
    : [];
  const holdToOffer = new Map<string, string>();
  for (const item of metaItems) {
    for (const hid of item.holdIds ?? []) holdToOffer.set(hid, item.offerId);
  }
  return { pendingIntent, holdIds, holdToOffer };
}

/**
 * La otra orden EN CURSO que reclamó alguno de estos apartados, o `null`: esos lugares ya son de esa compra. La usan
 * `completeOrder` y la entrega a mano.
 */
export async function ordenQueReclamo(
  tx: Prisma.TransactionClient,
  orderId: string,
  holds: Array<{ orderId: string | null }>
): Promise<{ publicId: string } | null> {
  const claimedBy = [
    ...new Set(holds.map((h) => h.orderId).filter((o): o is string => !!o && o !== orderId)),
  ];
  if (!claimedBy.length) return null;
  return tx.order.findFirst({
    where: { id: { in: claimedBy }, status: OrderStatus.PENDING },
    select: { publicId: true },
  });
}

/**
 * Cobro que NO es una orden de boletos (hoy: compra de membresía) y que se paga
 * por este mismo camino: intent Banorte → IPN o confirmación demo → `Payment`.
 * No hay una segunda pasarela: el módulo dueño solo dice qué se compró y qué
 * se activa al confirmarse el cobro.
 */
export type ExternalCharge = {
  id: string;
  publicId: string;
  organizationId: string;
  status: OrderStatus;
  /** Importe esperado (de la base, nunca del cliente). */
  amount: number;
  currency: Currency;
  paymentMethod: PaymentMethod;
};

export interface ExternalChargeHandler {
  /** Prefijo de la clave de idempotencia del intent (`<kind>:<id>`). */
  readonly kind: string;
  /** Busca por id o publicId EXACTOS; `null` si la referencia no es suya. */
  find(reference: string): Promise<ExternalCharge | null>;
  /**
   * Pasa el cobro a COMPLETED con un update condicional por estado dentro de la
   * transacción. `false` = ya lo completó otro IPN (duplicado o concurrente).
   */
  claim(tx: Prisma.TransactionClient, id: string): Promise<boolean>;
  /** Activa lo comprado, dentro de la misma transacción que crea el `Payment`. */
  activate(tx: Prisma.TransactionClient, charge: ExternalCharge, paymentId: string): Promise<void>;
  markFailed(id: string): Promise<void>;
  /** El dinero entró pero no se puede activar: queda para devolución. */
  markPendingRefund(id: string, action: string, metadata: Record<string, unknown>): Promise<void>;
}

/**
 * Lo lanza `ExternalChargeHandler.activate` cuando el cobro entró pero no se
 * puede activar (p. ej. el plan se llenó mientras se pagaba): la transacción
 * se revierte y el cobro queda PENDING_REFUND, como una orden sin inventario.
 */
export class ExternalChargeBlockedError extends Error {
  constructor(
    readonly action: string,
    message: string,
    readonly metadata: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'ExternalChargeBlockedError';
  }
}

/**
 * Modo estricto de conciliación de importes.
 *
 * DELIBERADO: por defecto (`PAYMENT_STRICT_SETTLEMENT` ausente o 'false') un
 * descuadre se audita y la venta continúa. Los nombres reales de los campos de
 * importe del IPN Banorte (IMPORTE / MONEDA / …) dependen del manual Payworks de
 * cada afiliación; hasta confirmarlos contra tráfico real, bloquear por defecto
 * convertiría un simple campo mal nombrado (importe `undefined` → 0) en una
 * caída total de la venta. Una vez validados los campos, poner la variable en
 * 'true' para que el descuadre bloquee la emisión.
 */
function isStrictSettlementMode(): boolean {
  return process.env.PAYMENT_STRICT_SETTLEMENT === 'true';
}

export type PasoCobroDuplicado = 'autorizar' | 'devuelto' | 'mismo';

const ACCION_COBRO_DUPLICADO: Record<PasoCobroDuplicado, string> = {
  autorizar: 'payment.duplicate_refund_authorized',
  devuelto: 'payment.duplicate_refunded',
  mismo: 'payment.duplicate_dismissed',
};

@Injectable()
export class PaymentService {
  private logger = new Logger(PaymentService.name);
  private readonly centumChecks = new Map<string, number>();
  private banorte = getProvider('banorte') as BanorteProvider;

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
    private campaigns: CampaignExecutionService,
    private audit: AuditService,
    @Optional() private waitlist?: WaitlistService,
    @Optional() private gateways?: PaymentGatewayService
  ) {}

  /**
   * Conciliación de CentumPay: consulta `token_status` de las ventas pendientes
   * recientes y completa o falla la orden. Es el camino principal en Black
   * Ticket (los avisos de pago del comercio van a ExperienceBT).
   */
  async reconcileCentumPay(limit = 50) {
    if (!this.gateways) return { checked: 0, completed: 0, failed: 0 };
    const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
    // Las ventas de órdenes REEMPLAZADAS por el comprador (metadata.replacedByOrderId) se buscan hasta que vence su token
    // (24 h por omisión) y un margen: un pago ahí es dinero a devolver y no puede quedar sin verse.
    const sinceReplaced = new Date(Date.now() - 36 * 60 * 60 * 1000);
    const intents = await this.prisma.paymentIntent.findMany({
      where: {
        provider: PaymentGateway.CENTUMPAY,
        status: PaymentStatus.PENDING,
        createdAt: { gte: since },
        orderId: { not: null },
        NOT: { externalId: { startsWith: 'pending_' } },
      },
      // Rotan por `updatedAt` (la que se acaba de mirar pasa al final): una venta que nadie paga nunca sale de PENDING,
      // y con `createdAt asc` las 50 más viejas sin pagar se consultaban siempre y dejaban sin conciliar un pago nuevo.
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
    // Reserva APARTE y acotada para las ventas viejas de órdenes reemplazadas: una venta así no sale de PENDING mientras
    // nadie la paga, y en la misma consulta que las nuevas (más viejas = primero) llenaban el lote de 50 y dejaban sin
    // conciliar los pagos de verdad. Rotan por `updatedAt` (la que se acaba de mirar pasa al final), así que todas se
    // ven aunque sean muchas, a costa de a lo más REPLACED_BATCH consultas extra por corrida.
    const replacedIntents = await this.prisma.paymentIntent.findMany({
      where: {
        provider: PaymentGateway.CENTUMPAY,
        status: PaymentStatus.PENDING,
        createdAt: { gte: sinceReplaced, lt: since },
        orderId: { not: null },
        NOT: { externalId: { startsWith: 'pending_' } },
        metadata: { path: ['replacedByOrderId'], string_contains: '' },
      },
      orderBy: { updatedAt: 'asc' },
      take: Math.min(REPLACED_BATCH, limit),
    });
    let completed = 0;
    let failed = 0;
    for (const intent of [...intents, ...replacedIntents]) {
      const outcome = await this.settleCentumPayIntent(intent);
      if (outcome === 'completed') completed++;
      else if (outcome === 'failed') failed++;
      else {
        await this.prisma.paymentIntent
          .update({ where: { id: intent.id }, data: { updatedAt: new Date() } })
          .catch((error: unknown) =>
            // Sin este turno la venta se vuelve a mirar antes que las demás, no se pierde: solo se avisa.
            this.logger.warn(
              `Conciliación CentumPay: no se pudo rotar el intent ${intent.id}: ${error instanceof Error ? error.message : error}`
            )
          );
      }
    }
    return { checked: intents.length + replacedIntents.length, completed, failed };
  }

  /** Consulta una venta en CentumPay y completa o falla su orden. */
  private async settleCentumPayIntent(intent: {
    id: string;
    externalId: string | null;
    orderId: string | null;
    metadata: Prisma.JsonValue | null;
  }): Promise<'completed' | 'failed' | 'pending'> {
    const meta = (intent.metadata as Record<string, unknown> | null) ?? {};
    const accountId = typeof meta.gatewayAccountId === 'string' ? meta.gatewayAccountId : '';
    if (!this.gateways || !intent.externalId || !intent.orderId || !accountId) return 'pending';
    try {
      const found = await this.gateways.accountForWebhook(accountId);
      if (!found) return 'pending';
      const order = await this.prisma.order.findUnique({ where: { id: intent.orderId } });
      if (!order) return 'pending';
      const result = await this.gateways.provider.capture(
        intent.externalId,
        undefined,
        found.account
      );
      if (result.success) {
        await this.completeOrder(order.id, intent.externalId, {
          source: 'centumpay_reconcile',
          gateway: PaymentGateway.CENTUMPAY,
        });
        return 'completed';
      }
      if (esRechazoConfirmado(result.errorCode)) {
        await this.prisma.paymentIntent.update({
          where: { id: intent.id },
          data: { status: PaymentStatus.FAILED },
        });
        // Solo el rechazo de la venta vigente falla la orden: si el comprador ya abrió otro intento,
        // el rechazo viejo no se lo tumba. Los lugares no se sueltan aquí; solo al vencer el apartado.
        await this.failOrderIfLatestCentum(order.id, { id: intent.id });
        return 'failed';
      }
    } catch (error) {
      this.logger.warn(
        `Conciliación CentumPay ${intent.id}: ${error instanceof Error ? error.message : error}`
      );
    }
    return 'pending';
  }

  /**
   * El comprador está viendo el pago incrustado: pregunta por SU orden para
   * pasarlo a sus boletos en cuanto se aprueba, sin esperar al worker. Cada
   * orden consulta a CentumPay como mucho una vez cada 4 segundos.
   */
  async checkCentumPayOrder(publicId: string): Promise<{ status: OrderStatus }> {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== OrderStatus.PENDING) return { status: order.status };
    const now = Date.now();
    if (now - (this.centumChecks.get(order.id) ?? 0) < 3800) return { status: order.status };
    if (this.centumChecks.size > 5000) this.centumChecks.clear();
    this.centumChecks.set(order.id, now);
    const intent = await this.prisma.paymentIntent.findFirst({
      where: {
        orderId: order.id,
        provider: PaymentGateway.CENTUMPAY,
        status: PaymentStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!intent) return { status: order.status };
    await this.settleCentumPayIntent(intent);
    const fresh = await this.prisma.order.findUnique({
      where: { id: order.id },
      select: { status: true },
    });
    return { status: fresh?.status ?? order.status };
  }

  /**
   * Aviso de venta de CentumPay. El proveedor valida `auth` con las llaves de
   * ESA cuenta y consulta `token_status`; la orden se ubica por el token de la
   * venta (firmado) y solo si es de la organización dueña de la cuenta.
   */
  async handleCentumPayWebhook(accountId: string, body: unknown) {
    const found = this.gateways ? await this.gateways.accountForWebhook(accountId) : null;
    if (!found || !this.gateways) throw new NotFoundException('Cuenta de pasarela desconocida');
    let result;
    try {
      result = await this.gateways.provider.handleWebhook(
        { body, headers: {} },
        undefined,
        found.account
      );
    } catch (error) {
      this.logger.warn(
        `CentumPay webhook rechazado (${accountId}): ${error instanceof Error ? error.message : error}`
      );
      throw new BadRequestException('Invalid payment webhook');
    }
    if (!result.intentId) return { received: true };
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { provider: PaymentGateway.CENTUMPAY, externalId: result.intentId },
      orderBy: { createdAt: 'desc' },
      select: { orderId: true, metadata: true },
    });
    // La venta debe haberse creado con ESTA cuenta (la cuenta puede ser la
    // predeterminada que usan varias organizaciones).
    const meta = (intent?.metadata as Record<string, unknown> | null) ?? {};
    const order =
      intent?.orderId && meta.gatewayAccountId === accountId
        ? await this.prisma.order.findUnique({ where: { id: intent.orderId } })
        : null;
    if (!order) {
      this.logger.warn(`CentumPay webhook: ninguna orden de esta cuenta con el token recibido`);
      return { received: true };
    }
    if (result.status === 'completed') {
      await this.completeOrder(order.id, result.intentId, {
        amount: result.amount,
        currency: result.currency,
        rawCode: result.rawCode,
        source: 'centumpay_webhook',
        gateway: PaymentGateway.CENTUMPAY,
      });
    } else if (result.status === 'failed') {
      // Un rechazo de una venta anterior no tumba el reintento que el comprador ya abrió.
      await this.failOrderIfLatestCentum(order.id, { externalId: result.intentId });
    }
    return { received: true, status: result.status };
  }

  /**
   * Rechazo de CentumPay: la orden pasa a FAILED solo si la venta rechazada es la última de la orden.
   * Bloquea la fila de la orden para no cruzarse con un reintento que se está abriendo
   * (`OrdersService.retryCardPayment` toma el mismo bloqueo).
   */
  private async failOrderIfLatestCentum(
    orderId: string,
    declined: { id?: string; externalId?: string | null }
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const latest = await tx.paymentIntent.findFirst({
        where: { orderId, provider: PaymentGateway.CENTUMPAY },
        orderBy: { createdAt: 'desc' },
        select: { id: true, externalId: true },
      });
      const isLatest =
        !latest ||
        (declined.id !== undefined
          ? latest.id === declined.id
          : latest.externalId === declined.externalId);
      if (!isLatest) return;
      await tx.order.updateMany({
        where: { id: orderId, status: OrderStatus.PENDING },
        data: { status: OrderStatus.FAILED },
      });
    });
  }

  /**
   * `amount` y `currency` del cuerpo se IGNORAN a propósito (F1-06): el importe
   * a cobrar es siempre `Order.totalAmount` de la base. Antes el cliente elegía
   * cuánto pagar por su propia orden. Se mantienen en la firma solo para no
   * romper a los llamadores existentes.
   */
  async createPaymentIntent(data: {
    orderId: string;
    /** @deprecated ignorado: se usa Order.totalAmount */
    amount?: number;
    /** @deprecated ignorado: se usa Order.currency */
    currency?: string;
    buyerEmail: string;
    buyerName: string;
    paymentMethod?: string;
    publicId?: string;
    /** Stable key so retries do not create a second Banorte intent. */
    idempotencyKey?: string;
  }) {
    const order = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      include: { event: true },
    });
    if (!order) throw new BadRequestException('Order not found');
    assertNotSample(order.event, 'payment');
    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException('Order must be PENDING');
    }

    const amount = Number(order.totalAmount);
    if (
      data.amount !== undefined &&
      Math.abs(Number(data.amount) - amount) > SETTLEMENT_TOLERANCE
    ) {
      this.logger.warn(
        `Intent ${order.publicId}: el cliente pidió cobrar ${data.amount} y la orden vale ${amount}; se cobra el total de la orden.`
      );
    }

    const idempotencyKey = data.idempotencyKey?.trim() || `order:${data.orderId}`;
    // La ruta es pública y la llave la escribe quien llama: se guarda con la orden delante, así no choca con la de otra
    // orden, con la de una caja (`org:llave`) ni con la de un abono o una membresía (`tipo:id`).
    const llave = `intent:${data.orderId}:${idempotencyKey}`;
    // El cobro de esta orden con esa llave: el de aquí, el que abrió `createOrder` o uno anterior al 25-12-2026.
    let existing = null;
    for (const k of [llave, `${order.event.organizationId}:${idempotencyKey}`, idempotencyKey]) {
      const row = await this.prisma.paymentIntent.findUnique({ where: { idempotencyKey: k } });
      if (row?.orderId === data.orderId) {
        existing = row;
        break;
      }
    }
    if (existing) {
      const meta = (existing.metadata ?? {}) as Record<string, unknown>;
      return {
        intentId: String(meta.intentId ?? existing.externalId),
        status: 'pending' as const,
        redirectUrl: typeof meta.redirectUrl === 'string' ? meta.redirectUrl : undefined,
        reference: typeof meta.reference === 'string' ? meta.reference : undefined,
        metadata: meta,
        amount: Number(existing.amount),
        currency: existing.currency,
        expiresAt: existing.expiresAt,
        gateway: 'BANORTE',
        settlement: 'Cuenta Banorte del comercio',
        replayed: true,
      };
    }

    const method = (data.paymentMethod ?? order.paymentMethod ?? 'CARD').toUpperCase();
    // El total de la orden se calculó con su forma de pago: con otra el precio puede ser distinto.
    if (
      methodPricesEnabled() &&
      priceMethodGroup(method) !== priceMethodGroup(order.paymentMethod)
    ) {
      throw new ConflictException(
        'El precio depende de la forma de pago. Vuelve a tu compra y elige cómo pagar.'
      );
    }
    if (method === 'CARD' || method === 'SPEI' || method === 'OXXO') {
      const org = await this.prisma.organization.findUnique({
        where: { id: order.event.organizationId },
        select: { settings: true },
      });
      if (!checkoutMethodOffered(org?.settings, method)) {
        throw new ForbiddenException(`El método de pago ${method} no está disponible`);
      }
    }
    // Banorte sin credenciales no cobra: en el servidor no se abre un cobro de mentira.
    if (getBanorteConfig().isDemo && !demoPaymentsAllowed()) {
      throw new ForbiddenException('Este método de pago no está disponible por ahora.');
    }
    const intent = await this.banorte.createIntent({
      amount,
      currency: order.currency,
      orderId: data.orderId,
      channel: 'WEB',
      buyerEmail: data.buyerEmail,
      buyerName: data.buyerName,
      paymentMethod: method as 'CARD' | 'SPEI' | 'OXXO',
      // La pasarela recuerda intents por llave: la misma que se guarda.
      idempotencyKey: llave,
      metadata: { publicId: data.publicId ?? order.publicId },
    });

    const expiresAt = paymentDeadline(method);

    try {
      await this.prisma.paymentIntent.create({
        data: {
          orderId: data.orderId,
          provider: PaymentGateway.BANORTE,
          externalId: intent.externalId ?? intent.intentId,
          amount,
          currency: order.currency,
          status: PaymentStatus.PENDING,
          channel: order.channel,
          expiresAt,
          idempotencyKey: llave,
          metadata: {
            intentId: intent.intentId,
            redirectUrl: intent.redirectUrl,
            reference: intent.reference,
            ...(intent.metadata as object),
          },
        },
      });
    } catch (e) {
      // Race: another request wrote the same key — replay that row.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const raced = await this.prisma.paymentIntent.findUnique({
          where: { idempotencyKey: llave },
        });
        if (raced) {
          const meta = (raced.metadata ?? {}) as Record<string, unknown>;
          return {
            intentId: String(meta.intentId ?? raced.externalId),
            status: 'pending' as const,
            redirectUrl: typeof meta.redirectUrl === 'string' ? meta.redirectUrl : undefined,
            reference: typeof meta.reference === 'string' ? meta.reference : undefined,
            metadata: meta,
            amount: Number(raced.amount),
            currency: raced.currency,
            expiresAt: raced.expiresAt,
            gateway: 'BANORTE',
            settlement: 'Cuenta Banorte del comercio',
            replayed: true,
          };
        }
      }
      throw e;
    }

    return {
      intentId: intent.intentId,
      status: intent.status,
      redirectUrl: intent.redirectUrl,
      reference: intent.reference,
      metadata: intent.metadata,
      amount,
      currency: order.currency,
      expiresAt,
      gateway: 'BANORTE',
      settlement: 'Cuenta Banorte del comercio',
    };
  }

  /**
   * Confirmación manual (solo demo/desarrollo).
   *
   * F1-06: `cfg.isDemo` es simplemente `!BANORTE_MERCHANT_ID`; un secreto mal
   * inyectado en el despliegue activaba el modo demo en producción y esta ruta
   * completaba órdenes sin cobro. La barrera es ahora NODE_ENV, evaluada ANTES
   * de mirar la configuración del gateway.
   */
  async confirmBanortePayment(data: { orderId: string; intentId?: string; externalId?: string }) {
    // El servidor corre con NODE_ENV=staging: !== 'production' no bastaba (auditoría 19-12-2026).
    if (process.env.NODE_ENV === 'production' || !demoPaymentsAllowed()) {
      throw new ForbiddenException(
        'La confirmación manual está deshabilitada en producción: el pago se confirma por IPN Banorte.'
      );
    }

    const order = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      include: { items: true, event: true },
    });
    if (!order) {
      // Cobro que no es una orden de boletos (membresía): mismo camino demo.
      const external = await this.findExternalCharge(data.orderId);
      if (!external) throw new NotFoundException('Order not found');
      if (external.charge.status === OrderStatus.COMPLETED) {
        return { charge: external.charge, alreadyCompleted: true };
      }
      if (getBanorteConfig().isDemo) {
        return this.settleExternalCharge(
          external.handler,
          external.charge,
          data.externalId ?? data.intentId ?? `banorte_demo_${external.charge.publicId}`,
          {
            amount: external.charge.amount,
            currency: external.charge.currency,
            source: 'demo_confirm',
          }
        );
      }
      throw new BadRequestException(
        'En producción la confirmación llega vía IPN Banorte (webhook).'
      );
    }
    if (order.status === OrderStatus.COMPLETED) {
      return { order, alreadyCompleted: true };
    }

    const cfg = getBanorteConfig();
    if (cfg.isDemo) {
      return this.completeOrder(
        order.id,
        data.externalId ?? data.intentId ?? `banorte_demo_${order.id}`,
        // En demo no hay liquidación real: se asume el total de la orden.
        { amount: Number(order.totalAmount), currency: order.currency, source: 'demo_confirm' }
      );
    }

    throw new BadRequestException('En producción la confirmación llega vía IPN Banorte (webhook).');
  }

  /**
   * ¿Existe la confirmación del comprador? Solo con la pasarela en demo y fuera
   * de producción. En cualquier otro caso la ruta no existe (404), para no
   * anunciar en producción que hay un atajo de pago.
   */
  isBuyerDemoConfirmAvailable(): boolean {
    return demoPaymentsAllowed() && getBanorteConfig().isDemo;
  }

  /**
   * Confirmación demo pedida por el propio comprador (orden o membresía). El
   * llamador YA acreditó que la compra es suya; aquí solo se reusa el camino de
   * `confirmBanortePayment`. Devuelve el estado, nunca la orden completa (que
   * trae el hash del token de acceso).
   */
  async confirmBuyerDemoPurchase(
    chargeId: string,
    publicId: string
  ): Promise<{ publicId: string; status: string }> {
    // La muestra se paga con la confirmación de demostración en cualquier entorno.
    if (!this.isBuyerDemoConfirmAvailable()) {
      return this.confirmSamplePurchase(chargeId, publicId);
    }
    await this.confirmBanortePayment({
      orderId: chargeId,
      externalId: `banorte_demo_${publicId}`,
    });
    // Las formas de respuesta de órdenes y cobros externos difieren: el estado
    // se relee de la base para devolver siempre lo mismo.
    const order = await this.prisma.order.findUnique({
      where: { id: chargeId },
      select: { status: true },
    });
    if (order) return { publicId, status: order.status };
    const external = await this.findExternalCharge(chargeId);
    return { publicId, status: external?.charge.status ?? OrderStatus.COMPLETED };
  }

  /** ¿La orden es de un evento de muestra? */
  async isSampleOrder(publicId: string): Promise<boolean> {
    const order = await this.prisma.order.findUnique({
      where: { publicId },
      select: { event: { select: { esMuestra: true } } },
    });
    return isSample(order?.event);
  }

  /** Confirma la compra de un evento de muestra aunque la pasarela demo esté apagada; cualquier otra cosa, 404. */
  private async confirmSamplePurchase(
    orderId: string,
    publicId: string
  ): Promise<{ publicId: string; status: string }> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        totalAmount: true,
        currency: true,
        event: { select: { esMuestra: true } },
      },
    });
    if (!order || !isSample(order.event)) throw new NotFoundException();
    if (order.status !== OrderStatus.COMPLETED) {
      await this.completeOrder(orderId, `muestra_demo_${publicId}`, {
        amount: Number(order.totalAmount),
        currency: order.currency,
        source: SAMPLE_PAYMENT_SOURCE,
      });
    }
    const done = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    return { publicId, status: done?.status ?? OrderStatus.COMPLETED };
  }

  // ==================== COBROS QUE NO SON ÓRDENES (membresías) ==============

  private externalHandlers: ExternalChargeHandler[] = [];

  /** El módulo dueño (p. ej. membresías) se registra al arrancar. */
  registerExternalCharge(handler: ExternalChargeHandler) {
    if (!this.externalHandlers.some((h) => h.kind === handler.kind)) {
      this.externalHandlers.push(handler);
    }
  }

  /**
   * Resuelve una referencia del banco a un cobro externo: id o publicId exactos
   * en cada handler, o el externalId del intent (como en las órdenes).
   */
  private async findExternalCharge(
    reference: string
  ): Promise<{ handler: ExternalChargeHandler; charge: ExternalCharge } | null> {
    if (!reference || this.externalHandlers.length === 0) return null;
    for (const handler of this.externalHandlers) {
      const charge = await handler.find(reference);
      if (charge) return { handler, charge };
    }
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { externalId: reference, orderId: null },
      orderBy: { createdAt: 'desc' },
      select: { idempotencyKey: true },
    });
    const key = intent?.idempotencyKey ?? '';
    const handler = this.externalHandlers.find((h) => key.startsWith(`${h.kind}:`));
    if (!handler) return null;
    const charge = await handler.find(key.slice(handler.kind.length + 1));
    return charge ? { handler, charge } : null;
  }

  /**
   * Intent Banorte de un cobro externo. Mismas reglas que `createPaymentIntent`:
   * método ofrecido por la organización, importe de la base, misma ventana de
   * pago y misma tabla `PaymentIntent` (sin `orderId`, clave `<kind>:<id>`).
   */
  async createExternalPaymentIntent(
    handler: ExternalChargeHandler,
    charge: ExternalCharge,
    buyer: { email: string; name: string }
  ) {
    const idempotencyKey = `${handler.kind}:${charge.id}`;
    const replay = (row: {
      metadata: Prisma.JsonValue;
      externalId: string | null;
      amount: Decimal;
      currency: Currency;
      expiresAt: Date | null;
    }) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        intentId: String(meta.intentId ?? row.externalId),
        status: 'pending' as const,
        redirectUrl: typeof meta.redirectUrl === 'string' ? meta.redirectUrl : undefined,
        reference: typeof meta.reference === 'string' ? meta.reference : undefined,
        metadata: meta,
        amount: Number(row.amount),
        currency: row.currency,
        expiresAt: row.expiresAt,
        gateway: 'BANORTE',
        replayed: true,
      };
    };
    const existing = await this.prisma.paymentIntent.findUnique({ where: { idempotencyKey } });
    if (existing) return replay(existing);

    const method = String(charge.paymentMethod ?? 'CARD').toUpperCase();
    if (method !== 'CARD' && method !== 'SPEI' && method !== 'OXXO') {
      throw new BadRequestException(`El método de pago ${method} no está disponible`);
    }
    const org = await this.prisma.organization.findUnique({
      where: { id: charge.organizationId },
      select: { settings: true },
    });
    if (!checkoutMethodOffered(org?.settings, method)) {
      throw new ForbiddenException(`El método de pago ${method} no está disponible`);
    }
    const intent = await this.banorte.createIntent({
      amount: charge.amount,
      currency: charge.currency,
      orderId: charge.id,
      channel: 'WEB',
      buyerEmail: buyer.email,
      buyerName: buyer.name,
      paymentMethod: method,
      idempotencyKey,
      metadata: { publicId: charge.publicId },
    });
    const expiresAt = paymentDeadline(method);
    try {
      await this.prisma.paymentIntent.create({
        data: {
          orderId: null,
          provider: PaymentGateway.BANORTE,
          externalId: intent.externalId ?? intent.intentId,
          amount: charge.amount,
          currency: charge.currency,
          status: PaymentStatus.PENDING,
          channel: 'WEB',
          expiresAt,
          idempotencyKey,
          metadata: {
            intentId: intent.intentId,
            redirectUrl: intent.redirectUrl,
            reference: intent.reference,
            externalKind: handler.kind,
            externalChargeId: charge.id,
            ...(intent.metadata as object),
          },
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const raced = await this.prisma.paymentIntent.findUnique({ where: { idempotencyKey } });
        if (raced) return replay(raced);
      }
      throw e;
    }
    return {
      intentId: intent.intentId,
      status: intent.status,
      redirectUrl: intent.redirectUrl,
      reference: intent.reference,
      metadata: intent.metadata,
      amount: charge.amount,
      currency: charge.currency,
      expiresAt,
      gateway: 'BANORTE',
    };
  }

  /**
   * Asienta el cobro de un cargo externo. Idempotente ante IPN duplicado o
   * concurrente: el primer paso es el update condicional por estado del handler
   * (una fila bloqueada; el segundo ve 0 filas) y `Payment.externalId` es único.
   * Lo cobrado se coteja contra lo debido igual que en `completeOrder`.
   */
  async settleExternalCharge(
    handler: ExternalChargeHandler,
    charge: ExternalCharge,
    externalId: string,
    settlement: { amount?: number; currency?: string; rawCode?: string; source?: string } = {}
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const claimed = await handler.claim(tx, charge.id);
        if (!claimed) return { charge, alreadyCompleted: true };

        const mismatch = this.describeSettlementMismatch(
          charge.currency,
          charge.amount,
          settlement
        );
        if (mismatch) {
          const detail = {
            chargePublicId: charge.publicId,
            kind: handler.kind,
            reason: mismatch,
            expectedAmount: charge.amount,
            settledAmount: settlement.amount ?? null,
            expectedCurrency: charge.currency,
            settledCurrency: settlement.currency ?? null,
            rawCode: settlement.rawCode ?? null,
            source: settlement.source ?? 'unknown',
          };
          if (isStrictSettlementMode()) {
            throw new ExternalChargeBlockedError(
              'payment.settlement_mismatch',
              `Descuadre de liquidación en ${charge.publicId}: ${mismatch}. No se activa; requiere devolución.`,
              detail
            );
          }
          this.logger.error(
            `Descuadre de liquidación (modo observación) en ${charge.publicId}: ${mismatch}`
          );
          await tx.auditEvent.create({
            data: {
              action: 'payment.settlement_mismatch',
              entityType: 'MembershipCheckout',
              entityId: charge.id,
              organizationId: charge.organizationId,
              metadata: { ...detail, externalId, observationMode: true },
            },
          });
        }

        const payment = await tx.payment.create({
          data: {
            gateway: PaymentGateway.BANORTE,
            externalId,
            status: PaymentStatus.COMPLETED,
            amount: settlement.amount ?? charge.amount,
            currency: charge.currency,
            method: charge.paymentMethod,
            processedAt: new Date(),
            metadata: {
              source: settlement.source ?? 'banorte_direct',
              externalKind: handler.kind,
              externalChargeId: charge.id,
              expectedAmount: charge.amount,
              settledAmount: settlement.amount ?? null,
              settlementAmountKnown: settlement.amount !== undefined,
              settledCurrency: settlement.currency ?? null,
              rawCode: settlement.rawCode ?? null,
              settlementMismatch: mismatch,
            },
          },
        });
        await tx.paymentIntent.updateMany({
          where: { idempotencyKey: `${handler.kind}:${charge.id}`, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.COMPLETED },
        });
        await handler.activate(tx, charge, payment.id);
        this.logger.log(`Banorte: cobro ${handler.kind} ${charge.publicId} asentado`);
        return {
          charge: { ...charge, status: OrderStatus.COMPLETED },
          payment,
          alreadyCompleted: false,
        };
      });
    } catch (error) {
      if (error instanceof ExternalChargeBlockedError) {
        try {
          await handler.markPendingRefund(charge.id, error.action, {
            ...error.metadata,
            externalId,
            message: error.message,
          });
        } catch (e) {
          this.logger.error(`No se pudo marcar PENDING_REFUND ${charge.publicId}: ${e}`);
        }
        throw new ConflictException(error.message);
      }
      // IPN concurrente que perdió la carrera por Payment.externalId único.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { charge, alreadyCompleted: true };
      }
      throw error;
    }
  }

  /** Descripción del descuadre entre lo cobrado y lo debido, o `null` si cuadra. */
  private describeSettlementMismatch(
    orderCurrency: string,
    expectedAmount: number,
    settlement: { amount?: number; currency?: string }
  ): string | null {
    if (
      settlement.amount !== undefined &&
      Math.abs(settlement.amount - expectedAmount) > SETTLEMENT_TOLERANCE
    ) {
      return `importe liquidado ${settlement.amount} ≠ total de la orden ${expectedAmount}`;
    }
    if (settlement.currency && settlement.currency !== orderCurrency) {
      return `moneda liquidada ${settlement.currency} ≠ moneda de la orden ${orderCurrency}`;
    }
    return null;
  }

  /**
   * ¿Este cobro ya dejó rastro de «hay que devolver» en esa orden? Cuenta lo que anotó `markOrderPendingRefund` y los avisos
   * de cobro de más. NO cuenta el aviso de fallo pasajero de la base (`order.settlement_failed` con `refundRequired: false`):
   * ese solo dice que la liquidación se abortó, no que el cobro quedó anotado para devolver; si contara, un cobro duplicado
   * real que llega después se quedaba en un 409 sin rastro y nadie lo devolvía.
   */
  private async hasRefundTrace(
    tx: Prisma.TransactionClient,
    orderId: string,
    externalId: string
  ): Promise<boolean> {
    const found = await tx.auditEvent.findFirst({
      where: {
        entityId: orderId,
        OR: [
          { metadata: { path: ['externalId'], equals: externalId } },
          { metadata: { path: ['duplicateExternalId'], equals: externalId } },
        ],
        NOT: {
          action: 'order.settlement_failed',
          metadata: { path: ['refundRequired'], equals: false },
        },
      },
      select: { id: true },
    });
    return !!found;
  }

  /**
   * Deja la orden en PENDING_REFUND y audita por qué no se pudo emitir.
   *
   * Se ejecuta FUERA de la transacción de `completeOrder` (que ya hizo rollback):
   * el cobro existe en Banorte pero no hay boletos, así que la orden tiene que
   * quedar marcada para devolución manual y el motivo tiene que sobrevivir.
   */
  private async markOrderPendingRefund(
    orderId: string,
    externalId: string,
    blocked: SettlementBlockedError,
    settlement: {
      amount?: number;
      currency?: string;
      source?: string;
      gateway?: PaymentGateway;
    } = {}
  ) {
    // Se llena solo cuando la orden pasa AQUÍ a «por devolver»: un aviso repetido del banco no vuelve a escribir.
    let aviso: { email: string; amount: number; currency: string } | null = null;
    try {
      await this.prisma.$transaction(async (tx) => {
        // Bajo el candado de la orden, y la marca con su rastro en la MISMA transacción: otro aviso del mismo cobro nunca
        // ve «por devolver» sin su rastro (lo tomaba por un segundo cobro), y una orden que otro aviso YA completó no se
        // degrada a «por devolver» con sus boletos emitidos.
        await bloquearVentaDeOrden(tx, orderId);
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            clientSaleId: true,
            publicId: true,
            organizationId: true,
            status: true,
            paymentId: true,
            totalAmount: true,
            currency: true,
            paymentMethod: true,
            buyerEmail: true,
            channel: true,
            payment: { select: { externalId: true } },
          },
        });
        aviso = null;
        if (!order) return;
        const metadata = {
          amount: settlement.amount ?? null,
          ...blocked.metadata,
          externalId,
          message: blocked.message,
          markedAt: new Date().toISOString(),
        };
        if (REFUNDABLE_FROM.includes(order.status)) {
          // Sin `Payment` el panel decía «devolver $0.00» y ningún reembolso se podía registrar.
          let paymentId = order.paymentId;
          if (
            !paymentId &&
            externalId &&
            !(await tx.payment.findUnique({ where: { externalId }, select: { id: true } }))
          ) {
            const moneda = settlement.currency as Currency;
            const payment = await tx.payment.create({
              data: {
                gateway: settlement.gateway ?? PaymentGateway.BANORTE,
                externalId,
                status: PaymentStatus.COMPLETED,
                amount:
                  settlement.amount && settlement.amount > 0
                    ? settlement.amount
                    : order.totalAmount,
                currency: Object.values(Currency).includes(moneda) ? moneda : order.currency,
                method: order.paymentMethod,
                processedAt: new Date(),
                metadata: { source: settlement.source ?? 'banorte_direct', withoutTickets: true },
              },
            });
            paymentId = payment.id;
          }
          await tx.order.updateMany({
            where: { id: order.id, status: { in: REFUNDABLE_FROM } },
            data: { status: OrderStatus.PENDING_REFUND, paymentId },
          });
          // La caja pudo haber devuelto este dinero antes de que llegara el cobro: se compensa aquí.
          if (claveDeCaja(order)) await saldarOrden(tx, order.id);
          // En caja no se manda correo: la persona está enfrente y la cajera le devuelve ahí mismo.
          if (
            order.status !== OrderStatus.PENDING_REFUND &&
            order.channel !== SalesChannel.TAQUILLA &&
            isRealBuyerEmail(order.buyerEmail)
          ) {
            // El monto y su moneda salen juntos: si manda la pasarela, con la moneda de la pasarela.
            const moneda = settlement.currency as Currency;
            aviso = {
              email: order.buyerEmail,
              amount: Number(settlement.amount || order.totalAmount),
              currency:
                settlement.amount && Object.values(Currency).includes(moneda)
                  ? moneda
                  : order.currency,
            };
          }
          await tx.auditEvent.create({
            data: {
              action: blocked.action,
              entityType: 'Order',
              entityId: order.id,
              organizationId: order.organizationId,
              metadata,
            },
          });
          return;
        }
        // Este MISMO cobro es el que completó la orden (otro aviso suyo, p. ej. la consulta del comprador, llegó primero): no es
        // dinero de más. Anotarlo como «duplicado» hacía que el panel dijera «se cobró dos veces» y alguien devolviera dinero bueno.
        if (order.payment?.externalId && order.payment.externalId === externalId) {
          this.logger.warn(
            `[${blocked.action}] ${order.publicId}: el cobro ${externalId} ya completó la orden; no es un cobro de más.`
          );
          return;
        }
        // La orden ya está completada, devuelta o ya esperando devolución: este cobro es dinero de más. La orden NO se toca;
        // queda su rastro (una sola vez por cobro) para que alguien lo devuelva.
        if (await this.hasRefundTrace(tx, order.id, externalId)) return;
        await tx.auditEvent.create({
          data: {
            action: 'payment.duplicate_settlement',
            entityType: 'Order',
            entityId: order.id,
            organizationId: order.organizationId,
            metadata: {
              ...metadata,
              previousStatus: order.status,
              blockedAs: blocked.action,
              action: 'refund_required',
            },
          },
        });
      });
      this.logger.error(`[${blocked.action}] ${blocked.message}`);
    } catch (e) {
      // Nunca tapar el motivo original con un fallo al auditar.
      this.logger.error(
        `No se pudo marcar PENDING_REFUND la orden ${orderId} tras ${blocked.action}: ${e}`
      );
      return;
    }
    const porAvisar = aviso as { email: string; amount: number; currency: string } | null;
    if (!porAvisar) return;
    try {
      await this.notifications.enqueuePendingRefund(
        orderId,
        porAvisar.email,
        porAvisar.amount,
        porAvisar.currency
      );
    } catch (e) {
      this.logger.error(`No se pudo encolar el aviso de la orden ${orderId}: ${e}`);
    }
  }

  /**
   * Por qué este cobro no puede emitir aunque los lugares estén libres; `null` = sí puede. `tardio`: la orden ya se
   * había dado por rechazada o vencida, o sus apartados se habían soltado.
   */
  async motivoParaNoEmitir(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      eventId: string;
      userId: string;
      buyerEmail: string;
      buyerName: string | null;
      channel: SalesChannel;
      cashierId: string | null;
      createdAt: Date;
      event: { status: EventStatus; startsAt: Date; endsAt: Date | null };
      items: Array<{ offerId: string }>;
    },
    { tardio, sesiones }: { tardio: boolean; sesiones: string[] }
  ): Promise<string | null> {
    // Un evento cancelado nunca emite: la cancelación solo devuelve las órdenes que ya tenían boletos.
    if (order.event.status === EventStatus.CANCELLED) return 'el evento está cancelado';
    const caja = order.channel === SalesChannel.TAQUILLA || !!order.cashierId;
    if (tardio) {
      if ((order.event.endsAt ?? order.event.startsAt) < new Date()) return 'el evento ya pasó';
      // En caja no se reconoce al comprador (la sesión es la del turno) y pudo pagar de otra forma antes o después de
      // que entrara la tarjeta: un cobro que llega tarde no emite solo.
      if (caja) return 'es una venta de caja y el cobro llegó tarde';
    }
    if (caja) return null;

    // Nunca dos cobros con boletos para la misma compra: misma persona (cuenta, navegador o correo) y misma zona,
    // pagada mientras esta orden seguía abierta.
    const correo = isRealBuyerEmail(order.buyerEmail) ? order.buyerEmail.toLowerCase() : null;
    const delNavegador = sesiones.length
      ? (
          await tx.seatHold.findMany({
            where: {
              eventId: order.eventId,
              sessionId: { in: sesiones },
              cashierId: null,
              orderId: { not: null },
            },
            select: { orderId: true },
          })
        ).map((h) => h.orderId as string)
      : [];
    const candidatas = await tx.order.findMany({
      where: {
        id: { not: order.id },
        eventId: order.eventId,
        completedAt: { gt: order.createdAt },
        status: { in: [OrderStatus.COMPLETED, OrderStatus.PARTIALLY_REFUNDED] },
        // Una cortesía o una reventa no son pagar otra vez esta compra.
        channel: { notIn: [SalesChannel.COURTESY, SalesChannel.RESALE] },
        items: { some: { offerId: { in: order.items.map((i) => i.offerId) } } },
        OR: [
          { userId: order.userId, cashierId: null },
          { id: { in: delNavegador }, cashierId: null },
          ...(correo
            ? [{ buyerEmail: { equals: order.buyerEmail, mode: 'insensitive' as const } }]
            : []),
        ],
      },
      select: {
        id: true,
        publicId: true,
        userId: true,
        buyerEmail: true,
        buyerName: true,
        cashierId: true,
      },
    });
    // En un navegador compartido compran personas distintas: ahí además tiene que ser el mismo nombre.
    const nombre = (valor: string | null) =>
      (valor ?? '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    // «Sin distinguir mayúsculas» es ILIKE, donde «_» hace de comodín: el correo se confirma aquí.
    const pagadas = candidatas.filter(
      (o) =>
        (!o.cashierId &&
          (o.userId === order.userId ||
            (delNavegador.includes(o.id) && nombre(o.buyerName) === nombre(order.buyerName)))) ||
        o.buyerEmail.toLowerCase() === correo
    );
    if (!pagadas.length) return null;
    let otra: (typeof pagadas)[number] | undefined = pagadas[0];
    // En una venta a tiempo solo sobra si la otra salió de un cobro tardío o se entregó a mano (las dos pudieron pasar
    // mientras esta esperaba su pago): dos compras normales a la vez son dos compras.
    if (!tardio) {
      const emitida = await tx.auditEvent.findFirst({
        where: {
          action: { in: ['payment.late_issued', ACCION_ENTREGA] },
          entityId: { in: pagadas.map((p) => p.id) },
        },
        select: { entityId: true },
      });
      otra = pagadas.find((p) => p.id === emitida?.entityId);
    }
    return otra ? `quien pagó ya tiene esa compra pagada en ${otra.publicId}` : null;
  }

  /** Un apartado que ya se soltó: se retoma solo si el lugar está libre o lo volvió a apartar la misma persona. */
  async retomarLugar(
    tx: Prisma.TransactionClient,
    order: { id: string; eventId: string; publicId: string },
    hold: {
      id: string;
      seatId: string | null;
      sessionId: string | null;
      userId: string | null;
      cashierId: string | null;
    },
    offerId: string | null | undefined
  ): Promise<void> {
    const perdido = (detalle: string) =>
      new SettlementBlockedError(
        'payment.late_settlement',
        `Pago tardío en ${order.publicId}: ${detalle}. No se emiten boletos; el cobro debe devolverse.`,
        { orderPublicId: order.publicId, holdId: hold.id, seatId: hold.seatId }
      );

    if (!hold.seatId) {
      // Admisión general: basta con que quede un boleto libre de su zona.
      const tomado = offerId
        ? await tx.$queryRaw<Array<{ id: string }>>`
            UPDATE "Ticket" SET status = 'HELD'::"TicketStatus", "updatedAt" = now()
             WHERE id = (
               SELECT id FROM "Ticket"
                WHERE "eventId" = ${order.eventId} AND "offerId" = ${offerId} AND "seatId" IS NULL
                  AND status = 'AVAILABLE'::"TicketStatus"
                ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
             )
            RETURNING id`
        : [];
      if (tomado.length !== 1) throw perdido('ya no queda lugar libre en su zona');
      return;
    }

    // Si al republicar el plano la butaca pasó a otra zona, ya no es lo que se pagó.
    const butaca = { eventId: order.eventId, seatId: hold.seatId, ...(offerId ? { offerId } : {}) };
    const activo = await tx.seatHold.findFirst({
      where: { eventId: order.eventId, seatId: hold.seatId, status: HoldStatus.ACTIVE },
    });
    if (!activo) {
      const tomado = await tx.ticket.updateMany({
        where: { ...butaca, status: TicketStatus.AVAILABLE },
        data: { status: TicketStatus.HELD },
      });
      if (tomado.count !== 1) throw perdido('su asiento ya no está libre en su zona');
      return;
    }
    // En caja la sesión es la del turno, igual para todos sus clientes: nunca identifica a una persona.
    const mismaPersona =
      !hold.cashierId &&
      !activo.cashierId &&
      ((!!hold.sessionId && activo.sessionId === hold.sessionId) ||
        (!!hold.userId && activo.userId === hold.userId));
    // Con otra orden encima solo si esa ya falló o se canceló; en curso o pagada, el lugar es de esa compra.
    const sinOtraCompra =
      !activo.orderId ||
      activo.orderId === order.id ||
      !!(await tx.order.findFirst({
        where: { id: activo.orderId, status: { in: [OrderStatus.FAILED, OrderStatus.CANCELLED] } },
        select: { id: true },
      }));
    if (!mismaPersona || !sinOtraCompra)
      throw perdido('su asiento lo tiene otra persona u otra compra');
    // Con condición: si en este instante venció y lo tomó otra persona, no se le quita.
    const suyo = await tx.seatHold.updateMany({
      where: { id: activo.id, status: HoldStatus.ACTIVE },
      data: { status: HoldStatus.CONVERTED, orderId: order.id },
    });
    const apartado = await tx.ticket.count({ where: { ...butaca, status: TicketStatus.HELD } });
    if (suyo.count !== 1 || apartado !== 1) throw perdido('su asiento cambió de manos o de zona');
  }

  /**
   * Convierte en boletos vendidos los apartados de una orden ya cobrada, dentro de la transacción y con los candados de
   * quien llama. Lanza `SettlementBlockedError` (y todo se deshace) si no alcanza exactamente para lo pagado. La usan
   * `completeOrder` y la entrega a mano de una compra cobrada sin boletos.
   */
  async convertirApartados(
    tx: Prisma.TransactionClient,
    order: {
      publicId: string;
      eventId: string;
      buyerEmail: string;
      buyerName: string | null;
    },
    items: Array<{ id: string; offerId: string; quantity: number }>,
    holds: Array<{ id: string; seatId: string | null; offerId: string | null }>,
    holdToOffer: Map<string, string>
  ): Promise<void> {
    // Una zona puede tener varias partidas (general y tipos de comprador): cada boleto entra a
    // la primera que aún no llega a su cantidad.
    const pickItem = makeOrderItemPicker(items);

    // Primero se resuelve la oferta de cada reserva y después se convierte SIEMPRE por oferta (y por id): dos órdenes de
    // las mismas ofertas en otro orden (A→B contra B→A) se bloqueaban a medias y Postgres abortaba una, con el dinero
    // ya cobrado. Mismo orden que la liquidación síncrona de taquilla.
    const resolvedHolds: Array<{ hold: (typeof holds)[number]; offerId: string }> = [];
    for (const hold of holds) {
      let offerId = holdToOffer.get(hold.id) || hold.offerId || undefined;
      if (!offerId && hold.seatId) {
        const ticket = await tx.ticket.findFirst({
          where: { eventId: order.eventId, seatId: hold.seatId },
          select: { offerId: true },
        });
        offerId = ticket?.offerId;
      }
      if (!offerId) {
        // Sin oferta no se sabe qué boleto emitir ni qué contador ajustar.
        throw new SettlementBlockedError(
          'order.insufficient_inventory',
          `No se pudo determinar la oferta de la reserva ${hold.id} en ${order.publicId}. No se emite; el cobro debe devolverse.`,
          { orderPublicId: order.publicId, holdId: hold.id, seatId: hold.seatId ?? null }
        );
      }
      resolvedHolds.push({ hold, offerId });
    }
    resolvedHolds.sort((a, b) =>
      a.offerId !== b.offerId ? (a.offerId < b.offerId ? -1 : 1) : a.hold.id < b.hold.id ? -1 : 1
    );

    for (const { hold, offerId } of resolvedHolds) {
      await tx.seatHold.update({
        where: { id: hold.id },
        data: { status: HoldStatus.CONVERTED },
      });
      const orderItem = pickItem(offerId) ?? items[0];

      if (hold.seatId) {
        /*
         * F1-02(b): el `updateMany` no filtraba por estado, así que reasignaba
         * un asiento ya SOLD a otro comprador. Ahora solo convierte lo que
         * sigue HELD y comprueba que efectivamente cambió una fila.
         */
        const assigned = await tx.ticket.updateMany({
          where: {
            eventId: order.eventId,
            seatId: hold.seatId,
            status: TicketStatus.HELD,
          },
          data: {
            status: TicketStatus.SOLD,
            buyerEmail: order.buyerEmail,
            buyerName: order.buyerName,
            code: generateTicketCode(),
            orderItemId: orderItem?.id,
          },
        });
        if (assigned.count !== 1) {
          throw new SettlementBlockedError(
            'order.insufficient_inventory',
            `El asiento reservado en ${order.publicId} ya no está disponible (${assigned.count} boletos HELD para el asiento). No se emite; el cobro debe devolverse.`,
            {
              orderPublicId: order.publicId,
              holdId: hold.id,
              seatId: hold.seatId,
              matchedTickets: assigned.count,
              ocupado: true,
            }
          );
        }
      } else {
        // Un solo UPDATE que elige y toma un boleto HELD con SKIP LOCKED (como la venta de taquilla): antes se leía uno
        // con findFirst y se actualizaba por id, así que dos liquidaciones de la misma oferta a la vez leían el MISMO
        // boleto y la segunda se lo quitaba a la primera (orden pagada sin boleto).
        const taken = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "Ticket"
           SET status = 'SOLD'::"TicketStatus",
               "buyerEmail" = ${order.buyerEmail},
               "buyerName" = ${order.buyerName},
               code = ${generateTicketCode()},
               "orderItemId" = ${orderItem?.id ?? null},
               "updatedAt" = now()
         WHERE id = (
           SELECT id FROM "Ticket"
            WHERE "eventId" = ${order.eventId}
              AND "offerId" = ${offerId}
              AND "seatId" IS NULL
              AND status = 'HELD'::"TicketStatus"
            ORDER BY id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
        RETURNING id`;
        if (taken.length !== 1) {
          throw new SettlementBlockedError(
            'order.insufficient_inventory',
            `No queda inventario reservado para la oferta ${offerId} en ${order.publicId}. No se emite; el cobro debe devolverse.`,
            { orderPublicId: order.publicId, holdId: hold.id, offerId, ocupado: true }
          );
        }
      }

      await tx.offer.update({
        where: { id: offerId },
        data: {
          soldQuantity: { increment: 1 },
          remainingQuantity: { decrement: 1 },
        },
      });
    }

    /*
     * F1-02(c): aquí se ACUÑABAN boletos para cubrir el hueco entre lo
     * vendido y lo reservado, sin mirar `remainingQuantity`. Un pago tardío
     * sin reservas vivas generaba boletos de la nada y dejaba el contador en
     * negativo. Ahora un hueco es motivo de devolución, no de emisión.
     */
    for (const item of items) {
      const issued = await tx.ticket.count({
        where: { orderItemId: item.id, status: TicketStatus.SOLD },
      });
      if (issued < item.quantity) {
        throw new SettlementBlockedError(
          'order.insufficient_inventory',
          `La orden ${order.publicId} pagó ${item.quantity} boletos de la oferta ${item.offerId} pero solo hay ${issued} reservados. No se emite inventario que no estaba reservado; el cobro debe devolverse.`,
          {
            orderPublicId: order.publicId,
            orderItemId: item.id,
            offerId: item.offerId,
            requestedQuantity: item.quantity,
            issuedQuantity: issued,
          }
        );
      }
    }
  }

  /**
   * Avisa de una compra recién emitida (correo, uso de promoción y lealtad). El cobro ya está cerrado: un fallo aquí
   * no lanza, se anota y el correo se reenvía desde el panel.
   */
  async avisarCompraEmitida(order: {
    id: string;
    publicId: string;
    eventId: string;
    userId: string;
    buyerEmail: string;
    buyerName: string;
    promotionId: string | null;
  }): Promise<void> {
    // El cobro ya está confirmado y cerrado: un fallo al avisar al comprador no puede
    // devolver 5xx al banco (reintentaría el IPN y ya no encontraría qué avisar). Si la
    // cola no responde, `NotificationService` deja el aviso en el buzón; si ni eso se
    // pudo, queda registrado aquí y el correo se reenvía desde el panel de la orden.
    try {
      await this.notifications.enqueueOrderConfirmation(
        order.id,
        order.buyerEmail,
        order.buyerName
      );
    } catch (error) {
      this.logger.error(
        `Orden ${order.publicId} cobrada, pero no se pudo encolar la confirmación: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    if (order.promotionId) {
      const promo = await this.prisma.promotion.findUnique({
        where: { id: order.promotionId },
      });
      if (promo) {
        await this.campaigns.recordPromotionUse(order.eventId, promo.code);
      }
    }
    try {
      await this.campaigns.awardLoyaltyForPaidOrder(order.userId, order.eventId);
    } catch (error) {
      this.logger.error(
        `Orden ${order.publicId} cobrada, pero no se guardó el saldo de lealtad: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  /**
   * Emite los boletos de una orden pagada.
   *
   * `settlement` es lo que el banco declara haber cobrado. Si no cuadra con
   * `Order.totalAmount`, o si la reserva ya no está viva, o si el inventario
   * reservado desapareció, NO se emite nada: la orden queda PENDING_REFUND.
   */
  async completeOrder(
    orderId: string,
    externalId: string,
    settlement: {
      amount?: number;
      currency?: string;
      rawCode?: string;
      source?: string;
      /** Quién cobró; por omisión Banorte. */
      gateway?: PaymentGateway;
    } = {}
  ) {
    let sample = false;
    const result = await withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          // Candado de la orden ANTES de leerla: si el comprador la reemplaza (cancela) a la vez que llega este pago,
          // uno espera al otro y ve el estado ya confirmado. Sin esto la lectura vieja (PENDING) pisaba la cancelación y
          // la orden «revivía» con los lugares de la nueva. Mismo orden que el reemplazo: primero la orden, luego los
          // lugares.
          // En caja, antes que el de la orden va el candado de la venta (`common/venta-de-caja.ts`).
          const venta = await tx.order.findUnique({
            where: { id: orderId },
            select: { organizationId: true, clientSaleId: true, channel: true },
          });
          const clientSaleId = venta ? claveDeCaja(venta) : undefined;
          if (venta && clientSaleId) await bloquearVenta(tx, venta.organizationId, clientSaleId);
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
          const order = await tx.order.findUnique({
            where: { id: orderId },
            include: { items: { include: { offer: true } }, event: true },
          });
          if (!order) throw new NotFoundException('Order not found');
          // Muestra: solo la confirmación de demostración completa la orden. Ningún aviso de pasarela, conciliación ni
          // confirmación manual, aunque el cobro real esté encendido.
          sample = isSample(order.event);
          if (sample && settlement.source !== SAMPLE_PAYMENT_SOURCE) throw sampleRefusal('payment');
          if (order.status === OrderStatus.COMPLETED) {
            const paid = await tx.payment.findFirst({ where: { id: order.paymentId ?? '' } });
            // Otra venta de la misma orden también se cobró (p. ej. tras un reintento con otra
            // tarjeta): los boletos ya salieron, ese segundo cobro se devuelve. Queda rastro, UNA vez: el aviso repetido
            // del mismo cobro (otro webhook, la conciliación, o el reintento de esta misma transacción) no suma otra fila.
            if (
              paid?.externalId &&
              externalId &&
              paid.externalId !== externalId &&
              !(await this.hasRefundTrace(tx, order.id, externalId))
            ) {
              this.logger.error(
                `Cobro duplicado en ${order.publicId}: ${externalId} llegó con la orden ya pagada (${paid.externalId}). Devolver.`
              );
              await this.audit.log({
                action: 'payment.duplicate_settlement',
                entityType: 'Order',
                entityId: order.id,
                organizationId: order.organizationId,
                metadata: {
                  orderPublicId: order.publicId,
                  paidExternalId: paid.externalId,
                  duplicateExternalId: externalId,
                  amount: settlement.amount ?? null,
                  source: settlement.source ?? 'unknown',
                  action: 'refund_required',
                },
              });
            }
            return {
              order,
              payment: paid,
              tickets: [],
              alreadyCompleted: true,
            };
          }
          /*
           * Solo se completa lo que sigue esperando pago. REFUNDED, CANCELLED o
           * PENDING_REFUND son terminales: un abono posterior es dinero a devolver,
           * nunca una emisión.
           */
          const intents = await tx.paymentIntent.findMany({
            where: { orderId },
            orderBy: { createdAt: 'desc' },
          });
          // Cancelada nada más porque venció (`expire-pending-orders` lo anota en el intento): un cobro tardío todavía
          // puede recuperar sus lugares. Reemplazada o cancelada a mano, no: ese dinero se devuelve.
          // Cancelada con cobro asentado: se cobró sin boletos y ya se devolvió. Es terminal, como una reembolsada; sin
          // esto el aviso repetido del banco la revivía.
          const devuelta = order.status === OrderStatus.CANCELLED && !!order.paymentId;
          const vencida =
            !devuelta &&
            order.status === OrderStatus.CANCELLED &&
            intents.some(
              (i) => (i.metadata as Record<string, unknown> | null)?.cancelledReason === 'expired'
            );
          if (order.status === OrderStatus.CANCELLED && !vencida && !devuelta) {
            throw new SettlementBlockedError(
              'payment.late_settlement',
              `Pago tardío en ${order.publicId}: la orden ya estaba cancelada. No se emiten boletos; requiere devolución.`,
              {
                previousStatus: order.status,
                expectedAmount: Number(order.totalAmount),
                settledAmount: settlement.amount ?? null,
                settledCurrency: settlement.currency ?? null,
                source: settlement.source ?? 'unknown',
              }
            );
          }
          if (
            order.status !== OrderStatus.PENDING &&
            order.status !== OrderStatus.FAILED &&
            !vencida
          ) {
            // Un SEGUNDO cobro distinto a una orden que ya espera devolución también es dinero a devolver: deja rastro
            // (el primero ya lo dejó `markOrderPendingRefund`). El mismo cobro repetido por la conciliación no se vuelve a anotar.
            const paidAlready =
              devuelta ||
              order.status === OrderStatus.REFUNDED ||
              order.status === OrderStatus.PARTIALLY_REFUNDED
                ? await tx.payment.findFirst({
                    where: { id: order.paymentId ?? '' },
                    select: { externalId: true },
                  })
                : null;
            if (
              externalId &&
              // El aviso repetido del MISMO cobro que ya se devolvió no es un segundo cobro.
              paidAlready?.externalId !== externalId &&
              (devuelta ||
                order.status === OrderStatus.PENDING_REFUND ||
                order.status === OrderStatus.REFUNDED ||
                order.status === OrderStatus.PARTIALLY_REFUNDED)
            ) {
              // Cualquier rastro de ESTE cobro (late_settlement, settlement_mismatch, insufficient_inventory…): el que dejó
              // `markOrderPendingRefund` al mandar la orden a devolución.
              const seen = await this.hasRefundTrace(tx, order.id, externalId);
              if (!seen) {
                await this.audit.log({
                  action: 'payment.duplicate_settlement',
                  entityType: 'Order',
                  entityId: order.id,
                  organizationId: order.organizationId,
                  metadata: {
                    orderPublicId: order.publicId,
                    externalId,
                    previousStatus: order.status,
                    amount: settlement.amount ?? null,
                    source: settlement.source ?? 'unknown',
                    action: 'refund_required',
                  },
                });
              }
            }
            throw new ConflictException(
              `La orden ${order.publicId} está en estado ${order.status}; un pago posterior requiere devolución, no emisión.`
            );
          }

          // --- F1-05: lo cobrado contra lo debido -------------------------------
          const expectedAmount = Number(order.totalAmount);
          const mismatch = this.describeSettlementMismatch(
            order.currency,
            expectedAmount,
            settlement
          );
          if (mismatch) {
            const detail = {
              orderPublicId: order.publicId,
              reason: mismatch,
              expectedAmount,
              settledAmount: settlement.amount ?? null,
              expectedCurrency: order.currency,
              settledCurrency: settlement.currency ?? null,
              rawCode: settlement.rawCode ?? null,
              source: settlement.source ?? 'unknown',
            };
            if (isStrictSettlementMode()) {
              throw new SettlementBlockedError(
                'payment.settlement_mismatch',
                `Descuadre de liquidación en ${order.publicId}: ${mismatch}. No se emiten boletos; requiere devolución.`,
                detail
              );
            }
            // Modo observación: se audita y la venta continúa (ver isStrictSettlementMode).
            this.logger.error(
              `Descuadre de liquidación (modo observación) en ${order.publicId}: ${mismatch}`
            );
            await tx.auditEvent.create({
              data: {
                action: 'payment.settlement_mismatch',
                entityType: 'Order',
                entityId: order.id,
                organizationId: order.organizationId,
                metadata: { ...detail, externalId, observationMode: true },
              },
            });
          }

          const { pendingIntent, holdIds, holdToOffer } = apartadosDeLaOrden(intents);

          // Un cobro a destiempo se liquida a solas en su evento, y los de a tiempo en paralelo entre sí: sin esto, el
          // tardío y el de su reintento preguntaban a la vez «¿ya tiene esa compra pagada?» y los dos emitían. Va antes
          // de los lugares, para que no se interbloqueen.
          const llave = `cobro:${order.eventId}`;
          const aSolas =
            order.status !== OrderStatus.PENDING ||
            (await tx.seatHold.count({
              where: { id: { in: holdIds }, status: HoldStatus.ACTIVE },
            })) < holdIds.length;
          if (aSolas) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${llave}))`;
          else await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${llave}))`;

          // Candado de los lugares (por id, el mismo orden que `claimHolds`) ANTES de leerlos: sin él, otra orden podía
          // reclamarlos entre esta lectura y la conversión de abajo, y esta orden los convertía encima del reclamo ajeno.
          if (holdIds.length) {
            await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${Prisma.join(
              [...holdIds].sort()
            )}) ORDER BY id FOR UPDATE`;
          }

          // --- F1-03: solo se emite lo que sigue siendo de quien pagó o está libre -------
          const holds = holdIds.length
            ? await tx.seatHold.findMany({
                where: { id: { in: holdIds }, eventId: order.eventId },
              })
            : [];
          const perdidos = holds.filter((h) => h.status !== HoldStatus.ACTIVE);
          // Un apartado que falta, o que ya se convirtió en boletos de otra compra, no se recupera.
          if (
            holds.length !== holdIds.length ||
            perdidos.some((h) => h.status === HoldStatus.CONVERTED)
          ) {
            const alive = new Set(holds.filter((h) => !perdidos.includes(h)).map((h) => h.id));
            throw new SettlementBlockedError(
              'payment.late_settlement',
              `Pago tardío en ${order.publicId}: ${holdIds.length - alive.size} de ${holdIds.length} ` +
                `reservas ya se usaron o no existen. No se emiten boletos; el cobro debe devolverse.`,
              {
                orderPublicId: order.publicId,
                expectedHolds: holdIds.length,
                activeHolds: alive.size,
                lostHoldIds: holdIds.filter((id) => !alive.has(id)),
                intentExpiresAt: pendingIntent?.expiresAt ?? null,
                settledAmount: settlement.amount ?? null,
              }
            );
          }

          // Otra orden EN CURSO reclamó estos mismos lugares (esta quedó FAILED y el comprador abrió otra): no se le
          // quitan. Este cobro es dinero a devolver, con rastro, y la otra orden sigue su camino.
          const rival = await ordenQueReclamo(tx, order.id, holds);
          if (rival) {
            throw new SettlementBlockedError(
              'payment.late_settlement',
              `Pago tardío en ${order.publicId}: sus lugares ya están en la orden ${rival.publicId}. ` +
                `No se emiten boletos; el cobro debe devolverse.`,
              {
                orderPublicId: order.publicId,
                previousStatus: order.status,
                takenByOrderPublicId: rival.publicId,
                settledAmount: settlement.amount ?? null,
              }
            );
          }

          // Cobro fuera de su camino normal: la orden ya se había dado por rechazada o vencida, o sus apartados se
          // soltaron. Se emite solo si todo sigue libre (o es suyo) y no es pagar dos veces lo mismo.
          const tardio = order.status !== OrderStatus.PENDING || perdidos.length > 0;
          // Sus apartados se soltaron justo ahora: se pide el candado a solas antes de preguntar.
          if (tardio && !aSolas) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${llave}))`;
          }
          const motivo = await this.motivoParaNoEmitir(tx, order, {
            tardio,
            sesiones: holds.flatMap((h) => (h.sessionId && !h.cashierId ? [h.sessionId] : [])),
          });
          if (motivo) {
            throw new SettlementBlockedError(
              'payment.late_settlement',
              `${tardio ? 'Pago tardío' : 'Cobro'} en ${order.publicId}: ${motivo}. No se emiten boletos; ` +
                `el cobro debe devolverse.`,
              {
                orderPublicId: order.publicId,
                previousStatus: order.status,
                settledAmount: settlement.amount ?? null,
              }
            );
          }
          // Los lugares soltados se retoman por id; si uno falla, la transacción entera se deshace.
          for (const hold of [...perdidos].sort((a, b) => (a.id < b.id ? -1 : 1))) {
            await this.retomarLugar(tx, order, hold, holdToOffer.get(hold.id) ?? hold.offerId);
          }

          /*
           * F1-05: el Payment guarda el importe LIQUIDADO. Antes guardaba
           * `order.totalAmount` (el esperado), de modo que ningún informe podía
           * detectar un cobro parcial: el sistema siempre "cuadraba" consigo mismo.
           */
          const payment = await tx.payment.create({
            data: {
              gateway: settlement.gateway ?? PaymentGateway.BANORTE,
              externalId,
              status: PaymentStatus.COMPLETED,
              amount: settlement.amount ?? expectedAmount,
              currency: order.currency,
              method: order.paymentMethod,
              processedAt: new Date(),
              metadata: {
                source: settlement.source ?? 'banorte_direct',
                expectedAmount,
                settledAmount: settlement.amount ?? null,
                settlementAmountKnown: settlement.amount !== undefined,
                settledCurrency: settlement.currency ?? null,
                rawCode: settlement.rawCode ?? null,
                settlementMismatch: mismatch,
              },
            },
          });

          if (clientSaleId) {
            const fila = await tx.posVenta.findUnique({
              where: claveDeVenta(order.organizationId, clientSaleId),
              select: { cerradaEn: true, cerradaPor: true },
            });
            // La caja ya cerró esta venta: no salen boletos; el cobro se devuelve o compensa lo ya devuelto.
            if (fila?.cerradaEn) {
              throw new SettlementBlockedError(
                'payment.late_settlement',
                `Pago tardío en ${order.publicId}: la venta de caja ya estaba cerrada (${fila.cerradaPor}). ` +
                  `No se emiten boletos; el cobro debe devolverse.`,
                { orderPublicId: order.publicId, settledAmount: settlement.amount ?? null }
              );
            }
          }

          const updatedOrder = await tx.order.update({
            where: { id: orderId },
            data: {
              status: OrderStatus.COMPLETED,
              paymentId: payment.id,
              completedAt: new Date(),
            },
            include: { items: true },
          });

          await this.convertirApartados(tx, order, updatedOrder.items, holds, holdToOffer);
          if (clientSaleId) await registrarVenta(tx, { ...order, clientSaleId });

          // Se cierran todos los intents vivos de la orden, no solo el último; y el que se cobró, aunque se hubiera
          // dado por fallido o vencido.
          await tx.paymentIntent.updateMany({
            where: { orderId, OR: [{ status: PaymentStatus.PENDING }, { externalId }] },
            data: { status: PaymentStatus.COMPLETED },
          });

          if (tardio) {
            await tx.auditEvent.create({
              data: {
                action: 'payment.late_issued',
                entityType: 'Order',
                entityId: order.id,
                organizationId: order.organizationId,
                metadata: {
                  orderPublicId: order.publicId,
                  // No es «externalId»: esa llave marca cobros con rastro de devolución (`hasRefundTrace`).
                  paidExternalId: externalId,
                  previousStatus: order.status,
                  recoveredHoldIds: perdidos.map((h) => h.id),
                  source: settlement.source ?? 'unknown',
                },
              },
            });
          }

          const tickets = await tx.ticket.findMany({
            where: { orderItemId: { in: updatedOrder.items.map((i) => i.id) } },
          });

          this.logger.log(`Banorte: order ${orderId} completed, ${tickets.length} tickets`);
          return { order: updatedOrder, payment, tickets, alreadyCompleted: false };
        }),
      {
        onRetry: (attempt, error) =>
          this.logger.warn(
            `Liquidación de la orden ${orderId}: la base abortó la transacción (${error instanceof Error ? error.message : error}); reintento ${attempt}. El cobro NO se repite.`
          ),
      }
    ).catch(async (error: unknown): Promise<never> => {
      if (error instanceof SettlementBlockedError) {
        await this.markOrderPendingRefund(orderId, externalId, error, settlement);
        throw new ConflictException(error.message);
      }
      if (isRetryableDbConflict(error)) {
        // Se agotaron los reintentos: el error sube (la pasarela vuelve a avisar y la conciliación lo recoge: la orden y el
        // intent siguen PENDING), pero queda rastro visible para que nadie tenga que adivinar por qué no salió el boleto.
        this.logger.error(
          `Liquidación de la orden ${orderId} (cobro ${externalId}) abortada por la base tras ${DB_RETRY_ATTEMPTS} intentos: ${error instanceof Error ? error.message : error}`
        );
        const row = await this.prisma.order
          .findUnique({ where: { id: orderId }, select: { publicId: true, organizationId: true } })
          .catch(() => null);
        await this.audit
          .log({
            action: 'order.settlement_failed',
            entityType: 'Order',
            entityId: orderId,
            organizationId: row?.organizationId ?? undefined,
            metadata: {
              publicId: row?.publicId ?? null,
              externalId,
              reasonCode: 'db_conflict',
              refundRequired: false,
              retryable: true,
              source: settlement.source ?? 'unknown',
            },
          })
          .catch(() => undefined);
      }
      throw error;
    });

    // Reintento idempotente del IPN: no se reenvía la confirmación al comprador.
    if (result.alreadyCompleted) return result;
    // Muestra: ni correo, ni uso de promoción, ni saldo de lealtad.
    if (sample) return result;

    await this.avisarCompraEmitida(result.order);
    return result;
  }

  /**
   * Reembolso por el gateway (panel y app).
   *
   * Auditoría de dinero 20-12-2026 (hilo de la app):
   * - Antes no tenía candado: dos clics devolvían dos veces. Ahora el importe se RESERVA primero
   *   (fila `Refund` PENDING) bajo `SELECT … FOR UPDATE` de la orden, así que el segundo clic ve
   *   lo ya comprometido; con la misma `Idempotency-Key` devuelve el primer reembolso.
   * - Sin importe devolvía todo lo cobrado aunque ya hubiera parciales; ahora devuelve lo que
   *   queda y no acepta más de lo que queda.
   * - «Completo» suma lo ya devuelto: el último parcial que cubre el cobro libera los boletos y
   *   el aviso ya no dice «parcial».
   * La llamada a Banorte va FUERA de la transacción (red), sobre la reserva ya guardada.
   */
  async createRefund(data: {
    orderId: string;
    reason: string;
    amount?: number;
    notes?: string;
    requestedBy?: string;
    /** When set (non-SUPER_ADMIN scope), order must belong to this org. */
    organizationId?: string | null;
    /** Cabecera `Idempotency-Key`: el mismo envío repetido devuelve el primer reembolso. */
    idempotencyKey?: string | null;
  }) {
    const requestedBy = data.requestedBy ?? 'admin';
    const idempotencyKey = data.idempotencyKey?.trim().slice(0, 200) || null;
    if (data.amount !== undefined && data.amount !== null) {
      if (typeof data.amount !== 'number' || !Number.isFinite(data.amount) || data.amount <= 0) {
        throw new BadRequestException('El importe del reembolso debe ser positivo');
      }
      if (Math.round(data.amount * 100) !== data.amount * 100) {
        throw new BadRequestException('El importe va en pesos con hasta 2 decimales');
      }
    }

    const reserved = await this.prisma.$transaction(async (tx) => {
      const deCaja = await bloquearVentaDeOrden(tx, data.orderId);
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${data.orderId} FOR UPDATE`;
      // Lo que la caja ya devolvió queda primero como reembolso de la orden.
      if (deCaja) await saldarOrden(tx, data.orderId);
      const order = await tx.order.findUnique({
        where: { id: data.orderId },
        include: {
          payment: true,
          refunds: { select: { id: true, amount: true, status: true, notes: true } },
          event: { select: { esMuestra: true } },
        },
      });
      if (!order) throw new BadRequestException('No payment found');
      if (data.organizationId && order.organizationId !== data.organizationId) {
        throw new ForbiddenException('Organization access denied');
      }
      assertNotSample(order.event, 'refund');
      order.payment ??= await this.asentarCobroSinBoletos(tx, order);
      if (!order.payment) throw new BadRequestException('No payment found');

      if (idempotencyKey) {
        const seen = await tx.auditEvent.findFirst({
          where: {
            action: 'REFUND_RESERVED',
            entityType: 'Refund',
            organizationId: order.organizationId,
            metadata: { path: ['idempotencyKey'], equals: idempotencyKey },
          },
          select: { entityId: true },
        });
        if (seen?.entityId) {
          const previous = await tx.refund.findUnique({ where: { id: seen.entityId } });
          if (previous && previous.orderId === order.id)
            return { replay: previous, order } as const;
          throw new BadRequestException('Esa Idempotency-Key ya se usó en otra orden');
        }
      }

      if (
        order.status !== OrderStatus.COMPLETED &&
        order.status !== OrderStatus.PARTIALLY_REFUNDED &&
        order.status !== OrderStatus.PENDING_REFUND &&
        !this.deshechaConDeuda(order)
      ) {
        throw new BadRequestException('Only completed orders can be refunded');
      }

      /*
       * Se devuelve lo COBRADO, no lo facturado. Desde F1-05 `Payment.amount` es
       * el importe liquidado por el banco y puede diferir de `Order.totalAmount`.
       */
      const charged = new Decimal(order.payment.amount);
      const { committed, remaining } = this.refundableAmount(
        charged,
        order.refunds,
        await devueltoSinEspejo(tx, order)
      );
      if (remaining.lessThanOrEqualTo(SETTLEMENT_TOLERANCE)) {
        throw new BadRequestException(
          `La orden ${order.publicId} ya tiene comprometido todo lo cobrado (${committed} de ${charged})`
        );
      }
      const amount =
        data.amount !== undefined && data.amount !== null ? new Decimal(data.amount) : remaining;
      if (amount.minus(remaining).greaterThan(SETTLEMENT_TOLERANCE)) {
        throw new BadRequestException(
          `El reembolso (${amount}) excede lo pendiente de devolver (${remaining}) sobre un cobro de ${charged}`
        );
      }
      // Doble envío sin Idempotency-Key (panel web): mismo importe, misma persona, en menos de
      // 60 s → se devuelve el primero en vez de reservar otro.
      if (!idempotencyKey) {
        const twin = await tx.refund.findFirst({
          where: {
            orderId: order.id,
            requestedBy,
            amount,
            status: { in: [RefundStatus.PENDING, RefundStatus.COMPLETED] },
            requestedAt: { gte: new Date(Date.now() - 60_000) },
          },
          orderBy: { requestedAt: 'desc' },
        });
        if (twin) return { replay: twin, order } as const;
      }
      const refund = await tx.refund.create({
        data: {
          orderId: order.id,
          amount,
          reason: 'CUSTOMER_REQUEST',
          status: RefundStatus.PENDING,
          requestedBy,
          notes: data.notes || 'Reservado: procesando con Banorte',
        },
      });
      await tx.auditEvent.create({
        data: {
          action: 'REFUND_RESERVED',
          entityType: 'Refund',
          entityId: refund.id,
          organizationId: order.organizationId,
          metadata: {
            orderId: order.id,
            amount: amount.toString(),
            chargedAmount: charged.toString(),
            previouslyCommitted: committed.toString(),
            requestedBy,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        },
      });
      return { refund, order, charged } as const;
    });

    if ('replay' in reserved) {
      const previous = reserved.replay;
      return {
        refund: previous,
        banorte: null,
        replayed: true,
        nextStep:
          previous.status !== RefundStatus.PENDING
            ? null
            : this.devolucionManual(reserved.order, previous.amount).aMano
              ? this.devolucionManual(reserved.order, previous.amount).instruccion
              : `Process refund in Banorte portal, then POST /api/v1/payments/refunds/${previous.id}/complete`,
      };
    }

    const { order } = reserved;
    const refundAmount = Number(reserved.refund.amount);
    const { aMano, instruccion } = this.devolucionManual(order, refundAmount);
    const result = aMano
      ? { success: false, refundId: '', error: instruccion }
      : await this.banorte.refund(order.payment!.externalId, refundAmount);

    let refund = reserved.refund;
    if (result.success) {
      const claimed = await this.prisma.refund.updateMany({
        where: { id: refund.id, status: RefundStatus.PENDING },
        data: {
          status: RefundStatus.COMPLETED,
          processedAt: new Date(),
          processedBy: requestedBy,
          notes: data.notes || 'Refund completed via Banorte',
        },
      });
      refund = (await this.prisma.refund.findUnique({ where: { id: refund.id } })) ?? refund;
      if (claimed.count === 1) {
        // «Completo» = lo ya DEVUELTO (otros COMPLETED) + este cubre lo cobrado.
        // Solo quien deja la orden completa dice «completo»: un aviso por reembolso.
        const { becameFull } = await this.applyRefundInventory(order.id);
        await this.notifyRefund(order.id, order.buyerEmail, refundAmount, {
          reason: data.reason,
          partial: !becameFull,
        });
      }
    } else {
      refund = await this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          // A mano, la instrucción va junto a la nota de quien pide: quien la cierra desde la cola solo ve la nota.
          notes:
            (aMano
              ? [data.notes, instruccion].filter(Boolean).join(' · ')
              : data.notes || result.error) ||
            'Pending manual Banorte portal refund — call POST /payments/refunds/:id/complete when done',
        },
      });
    }

    await this.prisma.auditEvent.create({
      data: {
        action: result.success ? 'REFUND_COMPLETED' : 'REFUND_REQUESTED',
        entityType: 'Refund',
        entityId: refund.id,
        organizationId: order.organizationId,
        metadata: {
          orderId: order.id,
          amount: refundAmount,
          banorteSuccess: result.success,
          banorteError: result.error,
          requestedBy,
        },
      },
    });

    return {
      refund,
      banorte: result,
      nextStep: result.success
        ? null
        : aMano
          ? instruccion
          : 'Process refund in Banorte portal, then POST /api/v1/payments/refunds/' +
            refund.id +
            '/complete',
    };
  }

  /**
   * Un segundo cobro lo resuelve una persona: aparta la devolución (`autorizar`), la hace en el portal del banco y la
   * marca (`devuelto`); o comprueba que era el mismo cargo con otra referencia (`mismo`). Aquí no se llama a ninguna
   * pasarela, no se crea un `Refund` (descuadraría la venta buena) ni se toca la orden.
   */
  async resolveDuplicateCharge(data: {
    orderId: string;
    organizationId?: string;
    externalId: string;
    paso: PasoCobroDuplicado;
    reference?: string;
    processedBy: string;
    userId?: string;
    esAdministrador?: boolean;
  }) {
    const { externalId, paso, processedBy } = data;
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: data.orderId, organizationId: data.organizationId },
        select: { id: true, organizationId: true },
      });
      if (!order) throw new NotFoundException('Orden no encontrada');
      // Dos personas a la vez: la segunda espera aquí y ya ve lo que hizo la primera.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      const cobro = (await cobrosDuplicadosPendientes(tx, { orderId: order.id })).find(
        (c) => c.externalId === externalId
      );
      if (!cobro) throw new ConflictException('Ese cobro no está pendiente de devolver');
      const respuesta = { externalId, monto: cobro.monto };
      // Apartada, solo la cierra quien la apartó (ya puede haber pagado en el banco). Un administrador puede tomarla
      // (`autorizar`), y solo entonces cerrarla.
      const deOtro = !!cobro.autorizado && cobro.autorizado.por !== processedBy;
      if (deOtro && !(paso === 'autorizar' && data.esAdministrador)) {
        throw new ConflictException(`La devolución ya la tiene ${cobro.autorizado!.por}`);
      }
      if (paso === 'autorizar' && cobro.autorizado && !deOtro) return respuesta;
      if (paso === 'devuelto' && !cobro.autorizado) {
        throw new ConflictException('Primero autoriza la devolución');
      }
      await tx.auditEvent.create({
        data: {
          action: ACCION_COBRO_DUPLICADO[paso],
          entityType: 'Order',
          entityId: order.id,
          // La de la orden: un administrador sin organización dejaba la constancia donde nadie la veía.
          organizationId: order.organizationId,
          userId: data.userId,
          metadata: {
            externalId,
            amount: cobro.monto,
            reference: data.reference || null,
            processedBy,
          },
        },
      });
      return respuesta;
    });
  }

  /** After staff completes Banorte portal refund, finalize order + inventory. */
  async completeManualRefund(
    refundId: string,
    processedBy: string,
    banorteReference?: string,
    organizationId?: string | null
  ) {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        order: {
          include: { payment: true, refunds: { select: { id: true, amount: true, status: true } } },
        },
      },
    });
    if (!refund) throw new NotFoundException('Refund not found');
    if (organizationId && refund.order.organizationId !== organizationId) {
      throw new ForbiddenException('Organization access denied');
    }
    if (refund.status === 'COMPLETED') {
      return { refund, alreadyCompleted: true };
    }
    if (refund.status !== 'PENDING') {
      throw new BadRequestException(
        `El reembolso está en estado ${refund.status}; no se puede cerrar`
      );
    }
    // «Por devolver» (cobrado sin boleto): la referencia no se exige, porque las apps ya publicadas y el panel no la piden.
    // Sin ella se cierra igual y queda marcado para revisar, con quién y cuándo (`processedBy` y `processedAt`).
    const referencia = banorteReference?.trim().slice(0, 100) || undefined;
    const sinReferencia = !referencia && refund.order.status === OrderStatus.PENDING_REFUND;
    const anotacion = referencia
      ? `Banorte ref: ${referencia}`
      : sinReferencia
        ? 'Sin referencia: por revisar'
        : null;

    // Cierre atómico: si dos personas lo cierran a la vez, solo una pasa (20-12-2026). La otra
    // recibe alreadyCompleted y no repite el aviso ni el inventario.
    const claimed = await this.prisma.refund.updateMany({
      where: { id: refundId, status: RefundStatus.PENDING },
      data: {
        status: RefundStatus.COMPLETED,
        processedBy,
        processedAt: new Date(),
        notes: [refund.notes, anotacion].filter(Boolean).join(' | '),
      },
    });
    const updated = await this.prisma.refund.findUnique({ where: { id: refundId } });
    if (claimed.count === 0) {
      return { refund: updated ?? refund, alreadyCompleted: true };
    }

    /*
     * "Completo" se mide contra lo COBRADO y con lo ya DEVUELTO (COMPLETED, este incluido):
     * dos parciales que juntos cubren el cobro también liberan butacas.
     */
    const { full, becameFull } = await this.applyRefundInventory(refund.orderId);

    await this.notifyRefund(refund.orderId, refund.order.buyerEmail, Number(refund.amount), {
      reason: referencia ? `Banorte ref: ${referencia}` : undefined,
      partial: !becameFull,
    });

    await this.prisma.auditEvent.create({
      data: {
        action: 'REFUND_MANUAL_COMPLETED',
        entityType: 'Refund',
        entityId: refundId,
        organizationId: refund.order.organizationId,
        metadata: {
          processedBy,
          banorteReference: referencia,
          ...(sinReferencia ? { sinReferencia } : {}),
        },
      },
    });

    return { refund: updated, inventoryReleased: full };
  }

  /**
   * Aviso de reembolso al comprador.
   *
   * Se aísla en su propio try/catch a propósito: el dinero ya se devolvió y el
   * inventario ya se liberó. Un SMTP caído no puede revertir eso ni propagar un
   * 500 al operador que acaba de procesar la devolución; queda en el log y en
   * la cola de fallidos de Bull.
   */
  private async notifyRefund(
    orderId: string,
    buyerEmail: string,
    amount: number,
    options?: { reason?: string; partial?: boolean }
  ) {
    try {
      await this.notifications.enqueueRefundNotification(orderId, buyerEmail, amount, options);
    } catch (error) {
      this.logger.error(
        `Reembolso ${orderId} procesado pero no se pudo encolar el aviso al comprador: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  /**
   * Devuelve el inventario de una orden reembolsada por completo.
   *
   * IDEMPOTENTE a propósito: la liberación desengancha el boleto de su
   * `orderItem` (`orderItemId: null`), así que una segunda pasada no encuentra
   * filas y no vuelve a mover contadores. Y los contadores de la oferta se
   * ajustan con las filas REALMENTE liberadas, no con `item.quantity`: si por
   * cualquier motivo se emitieron menos boletos de los comprados, descontar la
   * cantidad comprada dejaría `soldQuantity` en negativo y regalaría aforo.
   *
   * Un reembolso PARCIAL no libera nada: no sabemos qué butaca concreta
   * corresponde a la fracción devuelta. Solo cambia el estado de la orden.
   */
  private async applyRefundInventory(
    orderId: string
  ): Promise<{ full: boolean; becameFull: boolean }> {
    let eventId: string | null = null;
    let full = false;
    let becameFull = false;
    await this.prisma.$transaction(async (tx) => {
      // Candado y cálculo DENTRO (revisión 20-12-2026): dos cierres simultáneos dejaban la orden en
      // PARTIALLY_REFUNDED con los boletos ya liberados, o mandaban dos avisos de «completo».
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const orderMeta = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          eventId: true,
          status: true,
          totalAmount: true,
          organizationId: true,
          channel: true,
          clientSaleId: true,
          refundedAt: true,
          payment: { select: { amount: true } },
        },
      });
      eventId = orderMeta?.eventId ?? null;
      const charged = new Decimal(orderMeta?.payment?.amount ?? orderMeta?.totalAmount ?? 0);
      const done = await tx.refund.aggregate({
        _sum: { amount: true },
        where: {
          orderId,
          status: RefundStatus.COMPLETED,
          OR: [{ notes: null }, { NOT: { notes: { startsWith: COMPENSATION_NOTE_PREFIX } } }],
        },
      });
      const enCaja = orderMeta ? await devueltoSinEspejo(tx, orderMeta) : 0;
      const { devuelto } = loComprometido(
        [{ status: 'COMPLETED', amount: done._sum.amount ?? 0 }],
        enCentavos(enCaja)
      );
      full = new Decimal(enPesos(devuelto)).greaterThanOrEqualTo(charged.minus(SETTLEMENT_TOLERANCE));
      // Cobrada sin boletos nunca fue venta: devuelta entera queda cancelada, no «reembolsada», para que ni las ventas
      // ni la liquidación del promotor la cuenten.
      const estado = orderMeta?.status;
      const cerrada = estado === OrderStatus.REFUNDED || estado === OrderStatus.CANCELLED;
      becameFull = full && !cerrada;

      // Nunca se baja de REFUNDED a parcial.
      if (!cerrada) {
        const sinBoletos =
          estado === OrderStatus.PENDING_REFUND || estado === OrderStatus.FAILED;
        const siguiente = sinBoletos
          ? full
            ? OrderStatus.CANCELLED
            : estado
          : full
            ? OrderStatus.REFUNDED
            : OrderStatus.PARTIALLY_REFUNDED;
        await tx.order.update({
          where: { id: orderId },
          data: { status: siguiente, refundedAt: new Date() },
        });
      } else if (estado === OrderStatus.CANCELLED && full && !orderMeta?.refundedAt) {
        await tx.order.update({ where: { id: orderId }, data: { refundedAt: new Date() } });
      }

      if (!full) return;

      const items = await tx.orderItem.findMany({
        where: { orderId },
        select: { id: true, offerId: true, quantity: true },
      });

      for (const item of items) {
        const released = await liberarBoletos(tx, { orderItemId: item.id });
        if (released === 0) continue;
        await tx.offer.update({
          where: { id: item.offerId },
          data: {
            soldQuantity: { decrement: released },
            remainingQuantity: { increment: released },
          },
        });
      }

      await tx.paymentIntent.updateMany({
        where: { orderId, status: { in: [PaymentStatus.PENDING, PaymentStatus.COMPLETED] } },
        data: { status: PaymentStatus.REFUNDED },
      });
    });

    // Reembolso total libera boletos al precio original: avisa a la lista de espera.
    if (becameFull && eventId) {
      void this.waitlist?.offerNext(eventId, { source: 'refund' }).catch(() => undefined);
    }
    return { full, becameFull };
  }

  /**
   * Reembolso que no se le pide al banco desde aquí (efectivo, CentumPay, o Banorte sin credenciales en producción, que en
   * demostración contesta «éxito»): queda PENDIENTE y una persona lo hace y lo cierra. `instruccion` dice cómo.
   */
  private devolucionManual(
    order: {
      status: OrderStatus;
      paymentMethod: PaymentMethod;
      totalAmount: Prisma.Decimal;
      posOps: Prisma.JsonValue;
      payment: { gateway: PaymentGateway; metadata: Prisma.JsonValue } | null;
    },
    importe: Prisma.Decimal | number
  ): { aMano: boolean; instruccion: string } {
    const gateway = order.payment?.gateway;
    const portal = gateway === PaymentGateway.CENTUMPAY ? 'CentumPay' : 'Banorte';
    // La venta de caja que no pudo emitir ya le dijo al cajero que devolviera el efectivo o anulara en la terminal: que
    // nadie lo devuelva otra vez, y menos el banco solo.
    const yaPedido =
      order.status === OrderStatus.PENDING_REFUND &&
      (order.payment?.metadata as { source?: unknown } | null)?.source === 'settlement_failed';
    const aMano =
      yaPedido ||
      gateway === PaymentGateway.CASH ||
      gateway === PaymentGateway.CENTUMPAY ||
      (getBanorteConfig().isDemo && !demoPaymentsAllowed());
    const cierre = 'y márcalo como completado en la orden.';
    const partes = paymentSplit(order);
    if (isMixedPayment(partes)) {
      const reparto = partes
        .map(
          (x) => `$${x.amount.toFixed(2)} ${x.method === 'CASH' ? 'en efectivo' : 'con tarjeta'}`
        )
        .join(' y ');
      const aviso = yaPedido ? 'La caja ya pidió devolver este dinero: confirma qué entregó. ' : '';
      return {
        aMano: true,
        instruccion:
          `${aviso}Devuelve $${Number(importe).toFixed(2)} (venta mixta: ${reparto}); no devuelvas por una vía más ` +
          `de lo que entró por ella, contando lo ya devuelto, ${cierre}`,
      };
    }
    if (gateway === PaymentGateway.CASH) {
      return {
        aMano,
        instruccion: yaPedido
          ? `La caja ya pidió devolver este efectivo: confirma que no se haya entregado ${cierre}`
          : `Devuelve el efectivo al cliente ${cierre}`,
      };
    }
    return {
      aMano,
      instruccion: yaPedido
        ? `La caja ya pidió anular este cobro en la terminal: confirma que no se haya anulado antes de devolverlo ${cierre}`
        : `Devuélvelo en el portal de ${portal} ${cierre}`,
    };
  }

  /**
   * Órdenes que nacieron «por devolver» sin `Payment` (venta de caja que no pudo emitir, antes del 25-12-2026): el cobro
   * consta en su intent. Se asienta aquí, bajo el candado de la orden, para que la devolución se pueda registrar.
   */
  private async asentarCobroSinBoletos(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      status: OrderStatus;
      totalAmount: Prisma.Decimal;
      currency: Currency;
      paymentMethod: PaymentMethod;
      posOps: Prisma.JsonValue;
    }
  ) {
    if (order.status !== OrderStatus.PENDING_REFUND || Number(order.totalAmount) <= 0) return null;
    // Un cambio de boletos que falló no cobró el total de la venta nueva: no se le inventa un cobro.
    if (fueCambioDeBoletos(order.posOps)) return null;
    const intent = await tx.paymentIntent.findFirst({
      where: { orderId: order.id, status: PaymentStatus.COMPLETED, externalId: { not: null } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!intent?.externalId) return null;
    const usado = await tx.payment.findUnique({
      where: { externalId: intent.externalId },
      select: { id: true },
    });
    if (usado) return null;
    const cobro = await tx.payment.create({
      data: {
        gateway: intent.provider,
        externalId: intent.externalId,
        status: PaymentStatus.COMPLETED,
        amount: order.totalAmount,
        currency: order.currency,
        method: order.paymentMethod,
        processedAt: intent.updatedAt,
        metadata: { source: 'settlement_failed', withoutTickets: true },
      },
    });
    await tx.order.update({ where: { id: order.id }, data: { paymentId: cobro.id } });
    return cobro;
  }

  /**
   * Lo que queda por devolver de una orden.
   *
   * Se calcula sobre `Payment.amount` (lo REALMENTE liquidado por el banco), no
   * sobre `Order.totalAmount` (lo esperado). Desde F1-05 pueden diferir: si el
   * banco liquidó de menos y devolviéramos el total facturado, estaríamos
   * regalando la diferencia. Los reembolsos PENDING también cuentan: están
   * comprometidos aunque el portal Banorte aún no los haya cerrado.
   */
  private refundableAmount(
    charged: Decimal,
    refunds: { amount: Decimal; status: RefundStatus; notes?: string | null }[],
    /** Devuelto en caja y todavía sin reembolso en la orden. */
    enCaja = 0
  ) {
    const { devuelto, enCurso } = loComprometido(refunds, enCentavos(enCaja));
    const committed = new Decimal(enPesos(devuelto + enCurso));
    return { committed, remaining: charged.minus(committed) };
  }

  /** Deshecha o fallida con su cobro y sin devolver: se debe, así que se puede reembolsar. */
  private deshechaConDeuda(order: {
    status: OrderStatus;
    totalAmount: Prisma.Decimal;
    posOps?: Prisma.JsonValue;
    payment: { amount: Prisma.Decimal; status?: PaymentStatus } | null;
    refunds?: { amount: Prisma.Decimal; status: RefundStatus; notes?: string | null }[];
  }) {
    if (order.status !== OrderStatus.CANCELLED && order.status !== OrderStatus.FAILED) return false;
    return esCobroDeCaja(order) && (cuentaDeVenta({ orden: order }).porDevolver ?? 0) > 0;
  }

  /**
   * Asienta un reembolso YA liquidado fuera del gateway (portal Banorte, caja de
   * taquilla, contracargo aceptado) y libera el inventario.
   *
   * Existe porque `admin.service.manualRefund` creaba el `Refund`, marcaba la
   * orden REFUNDED y ahí acababa: los boletos se quedaban SOLD para siempre y
   * esas butacas no se volvían a vender nunca. Toda ruta de reembolso —
   * gateway, portal manual o asiento contable — pasa ahora por
   * `applyRefundInventory`.
   *
   * No llama a Banorte: el dinero ya salió por otro medio. Para disparar la
   * devolución en el gateway use `createRefund`.
   */
  async recordSettledRefund(data: {
    orderId: string;
    amount?: number;
    reason?: RefundReason;
    notes?: string;
    requestedBy: string;
    /** Si viene, la orden debe pertenecer a esa organización (aislamiento multi-tenant). */
    organizationId?: string;
  }) {
    // Candado por orden (20-12-2026): dos asientos simultáneos no pasan los dos la validación.
    const locked = await this.prisma.$transaction(async (tx) => {
      const deCaja = await bloquearVentaDeOrden(tx, data.orderId);
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${data.orderId} FOR UPDATE`;
      if (deCaja) await saldarOrden(tx, data.orderId);
      const order = await tx.order.findUnique({
        where: { id: data.orderId },
        include: {
          payment: true,
          refunds: { select: { amount: true, status: true, notes: true } },
          event: { select: { esMuestra: true } },
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      // Mismo 404 que "no existe": no se confirma la existencia de órdenes ajenas.
      if (data.organizationId && order.organizationId !== data.organizationId) {
        throw new NotFoundException('Order not found');
      }
      assertNotSample(order.event, 'refund');
      order.payment ??= await this.asentarCobroSinBoletos(tx, order);
      if (!order.payment) {
        throw new BadRequestException('La orden no tiene cobro asentado: no hay nada que devolver');
      }
      if (
        order.status !== OrderStatus.COMPLETED &&
        order.status !== OrderStatus.PARTIALLY_REFUNDED &&
        order.status !== OrderStatus.PENDING_REFUND &&
        !this.deshechaConDeuda(order)
      ) {
        throw new BadRequestException(
          `La orden ${order.publicId} está en estado ${order.status}; solo se reembolsa lo cobrado`
        );
      }

      const charged = new Decimal(order.payment.amount);
      const { committed, remaining } = this.refundableAmount(
        charged,
        order.refunds,
        await devueltoSinEspejo(tx, order)
      );
      if (remaining.lessThanOrEqualTo(SETTLEMENT_TOLERANCE)) {
        throw new BadRequestException(
          `La orden ${order.publicId} ya tiene comprometido todo lo cobrado (${committed} de ${charged})`
        );
      }

      const refundAmount = data.amount !== undefined ? new Decimal(data.amount) : remaining;
      if (refundAmount.lessThanOrEqualTo(0)) {
        throw new BadRequestException('El importe del reembolso debe ser positivo');
      }
      if (refundAmount.minus(remaining).greaterThan(SETTLEMENT_TOLERANCE)) {
        throw new BadRequestException(
          `El reembolso (${refundAmount}) excede lo pendiente de devolver (${remaining}) ` +
            `sobre un cobro liquidado de ${charged}`
        );
      }

      const refund = await tx.refund.create({
        data: {
          orderId: order.id,
          amount: refundAmount,
          reason: data.reason ?? 'CUSTOMER_REQUEST',
          status: RefundStatus.COMPLETED,
          requestedBy: data.requestedBy,
          processedBy: data.requestedBy,
          processedAt: new Date(),
          notes: data.notes ?? 'Reembolso liquidado fuera del gateway y asentado por staff',
        },
      });
      return { order, charged, committed, refundAmount, refund };
    });
    const { order, charged, committed, refundAmount, refund } = locked;

    // "Completo" = lo DEVUELTO (COMPLETED, este incluido) cubre lo cobrado: libera butacas.
    const { full: fullRefund, becameFull } = await this.applyRefundInventory(order.id);

    await this.prisma.auditEvent.create({
      data: {
        action: 'REFUND_MANUAL_RECORDED',
        entityType: 'Refund',
        entityId: refund.id,
        organizationId: order.organizationId,
        metadata: {
          orderId: order.id,
          orderPublicId: order.publicId,
          amount: refundAmount.toString(),
          chargedAmount: charged.toString(),
          previouslyCommitted: committed.toString(),
          currency: order.payment.currency,
          fullRefund,
          inventoryReleased: fullRefund,
          requestedBy: data.requestedBy,
        },
      },
    });

    await this.notifyRefund(order.id, order.buyerEmail, refundAmount.toNumber(), {
      reason: data.reason,
      partial: !becameFull,
    });

    return {
      refund,
      orderPublicId: order.publicId,
      chargedAmount: charged.toString(),
      totalRefunded: committed.plus(refundAmount).toString(),
      remainingRefundable: charged.minus(committed).minus(refundAmount).toString(),
      currency: order.payment.currency,
      fullRefund,
      inventoryReleased: fullRefund,
    };
  }

  async handleBanorteWebhook(payload: unknown, signature?: string) {
    const result = await this.banorte.handleWebhook!(payload, signature);
    if (!result.orderId) {
      this.logger.warn('Banorte webhook without orderId');
      return { received: true };
    }

    const reference = String(result.orderId);
    /*
     * F1-26: el respaldo era `publicId: { contains: reference }`, que casa
     * cualquier orden cuyo publicId contenga la cadena — un IPN podía completar
     * la orden de otro comprador. Solo se aceptan coincidencias exactas: id,
     * publicId o el externalId del intent (que es lo que Banorte devuelve
     * cuando REFERENCIA viaja saneada).
     */
    let order = await this.prisma.order.findUnique({ where: { id: reference } });
    if (!order) {
      order = await this.prisma.order.findUnique({ where: { publicId: reference } });
    }
    if (!order) {
      const intent = await this.prisma.paymentIntent.findFirst({
        where: { externalId: reference },
        orderBy: { createdAt: 'desc' },
        select: { orderId: true },
      });
      if (intent?.orderId) {
        order = await this.prisma.order.findUnique({ where: { id: intent.orderId } });
      }
    }

    if (!order) {
      // Mismo IPN para los cobros que no son órdenes (membresías).
      const external = await this.findExternalCharge(reference);
      if (external) {
        if (result.status === 'completed') {
          await this.settleExternalCharge(
            external.handler,
            external.charge,
            result.intentId ?? `banorte_${external.charge.id}`,
            {
              amount: result.amount,
              currency: result.currency,
              rawCode: result.rawCode,
              source: 'banorte_ipn',
            }
          );
        } else if (result.status === 'declined' || result.status === 'failed') {
          await external.handler.markFailed(external.charge.id);
        } else if (result.unrecognized) {
          this.logger.warn(
            `Banorte webhook ${reference}: estado desconocido («${result.rawCode || 'sin estado'}»); el cobro sigue pendiente.`
          );
        }
        return { received: true, status: result.status };
      }
      this.logger.warn(
        `Banorte webhook: ninguna orden coincide exactamente con la referencia "${reference}"; no se actúa.`
      );
      return { received: true };
    }

    if (result.status === 'completed') {
      await this.completeOrder(order.id, result.intentId ?? `banorte_${order.id}`, {
        amount: result.amount,
        currency: result.currency,
        rawCode: result.rawCode,
        source: 'banorte_ipn',
      });
    } else if (result.status === 'declined' || result.status === 'failed') {
      const intentId = await this.intentoRechazado(order.id, [reference, result.intentId]);
      await registrarRechazoBanorte(this.prisma, order.id, intentId, {
        rejectedCode: result.rawCode ?? null,
        rejectedBy: 'banorte_ipn',
        rejectedAt: new Date().toISOString(),
      });
    } else if (result.unrecognized) {
      this.logger.warn(
        `Banorte webhook ${order.publicId}: estado desconocido («${result.rawCode || 'sin estado'}»); la orden sigue pendiente.`
      );
    }

    return { received: true, status: result.status };
  }

  /**
   * A qué intento de Banorte se refiere un rechazo: el que el aviso nombra; si solo trae la orden, el único que tiene.
   * Con varios no se adivina (podría ser el aviso repetido de uno viejo) y todo queda pendiente, con aviso.
   */
  private async intentoRechazado(orderId: string, refs: Array<string | undefined>) {
    const intents = await this.prisma.paymentIntent.findMany({
      where: { orderId, provider: PaymentGateway.BANORTE },
      select: { id: true, externalId: true },
    });
    const nombrado = intents.find((i) => i.externalId && refs.includes(i.externalId));
    if (nombrado) return nombrado.id;
    if (intents.length === 1) return intents[0]!.id;
    if (intents.length) {
      this.logger.warn(
        `Banorte webhook: rechazo sin intento identificable en la orden ${orderId}; sigue pendiente.`
      );
    }
    return null;
  }

  /**
   * Estado de pago de una orden para la URL de retorno del navegador.
   * Solo lectura e idempotente: no completa nada (F1-06). Devuelve `null` si la
   * referencia no existe y no expone importes: es una ruta sin autenticar.
   */
  async getOrderPaymentStatus(orderIdOrPublicId: string) {
    const order =
      (await this.prisma.order.findUnique({
        where: { id: orderIdOrPublicId },
        select: { id: true, publicId: true, status: true },
      })) ??
      (await this.prisma.order.findUnique({
        where: { publicId: orderIdOrPublicId },
        select: { id: true, publicId: true, status: true },
      }));
    if (!order) return null;
    return {
      publicId: order.publicId,
      status: order.status,
      paid: order.status === OrderStatus.COMPLETED,
    };
  }

  // ==================== LECTURAS DE OPERACIÓN (soporte / conciliación) =======

  /**
   * Cola de reembolsos.
   *
   * Antes no existía ningún GET: el admin armaba la lista de pendientes pidiendo
   * orden por orden. Trae lo necesario para operar sin una segunda petición:
   * folio, importe cobrado, importe devuelto, quién lo pidió, quién lo cerró y
   * cuánto lleva esperando.
   *
   * COSTE: `Refund` no tiene `organizationId` (esquema congelado), así que el
   * aislamiento multi-tenant se resuelve con un filtro sobre la relación
   * `order` — un join contra `Order(organizationId)`, que sí está indexado. El
   * orden por `requestedAt` no tiene índice en `Refund`: con volumen alto habrá
   * que añadir `@@index([status, requestedAt])`.
   */
  async listRefunds(params: {
    organizationId?: string | null;
    status?: RefundStatus;
    eventId?: string;
    cursor?: string;
    limit?: number;
    sort?: 'oldest' | 'newest';
  }) {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const orderFilter: Prisma.OrderWhereInput = {};
    if (params.organizationId) orderFilter.organizationId = params.organizationId;
    if (params.eventId) orderFilter.eventId = params.eventId;

    const where: Prisma.RefundWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(Object.keys(orderFilter).length ? { order: orderFilter } : {}),
    };

    const rows = await this.prisma.refund.findMany({
      where,
      // `id` como desempate: `requestedAt` puede repetirse y el cursor necesita
      // un orden total o se saltan/repiten filas entre páginas.
      orderBy:
        params.sort === 'oldest'
          ? [{ requestedAt: 'asc' }, { id: 'asc' }]
          : [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        amount: true,
        reason: true,
        status: true,
        notes: true,
        requestedBy: true,
        processedBy: true,
        requestedAt: true,
        processedAt: true,
        order: {
          select: {
            id: true,
            publicId: true,
            status: true,
            currency: true,
            totalAmount: true,
            buyerEmail: true,
            buyerName: true,
            organizationId: true,
            event: { select: { id: true, title: true, slug: true } },
            payment: {
              select: {
                amount: true,
                currency: true,
                status: true,
                gateway: true,
                externalId: true,
              },
            },
          },
        },
      },
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const now = Date.now();

    return {
      data: page.map((r) => ({
        id: r.id,
        amount: r.amount.toString(),
        // El importe no lleva moneda propia: `Refund` no tiene columna
        // `currency`, se hereda del cobro (o de la orden si no hubo Payment).
        currency: r.order.payment?.currency ?? r.order.currency,
        reason: r.reason,
        status: r.status,
        notes: r.notes,
        requestedBy: r.requestedBy,
        processedBy: r.processedBy,
        requestedAt: r.requestedAt,
        processedAt: r.processedAt,
        pendingForHours:
          r.status === RefundStatus.PENDING
            ? Math.round(((now - r.requestedAt.getTime()) / 3_600_000) * 10) / 10
            : null,
        order: {
          id: r.order.id,
          publicId: r.order.publicId,
          status: r.order.status,
          buyerEmail: r.order.buyerEmail,
          buyerName: r.order.buyerName,
          organizationId: r.order.organizationId,
          expectedAmount: r.order.totalAmount.toString(),
          chargedAmount: r.order.payment ? r.order.payment.amount.toString() : null,
          paymentStatus: r.order.payment?.status ?? null,
          gateway: r.order.payment?.gateway ?? null,
          gatewayReference: r.order.payment?.externalId ?? null,
          event: r.order.event,
        },
      })),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
      hasMore,
      limit,
    };
  }

  /**
   * Conciliación por periodo: esperado vs. liquidado vs. reembolsado, por moneda.
   *
   * Los `AuditEvent` de `payment.settlement_mismatch` no se podían consultar, así
   * que el descuadre se recalculaba a ojo en pantalla. Aquí se cuadra de verdad:
   * `expected` sale de `Order.totalAmount`, `settled` de `Payment.amount` (lo que
   * el banco declaró haber cobrado) y `refunded` de los `Refund` COMPLETED.
   *
   * COSTE: no hay forma de agregar `Payment.amount` por organización con
   * `groupBy` (Payment no tiene tenant ni fecha de orden), así que se recorren
   * las órdenes de la ventana por lotes. La ventana se apoya en
   * `Order(createdAt)` y el recorrido está acotado: si se supera el tope se
   * devuelve `truncated: true` en lugar de una consulta que muera con volumen.
   */
  async reconciliationReport(params: {
    organizationId?: string | null;
    eventId?: string;
    from?: string;
    to?: string;
  }) {
    const to = params.to ? new Date(params.to) : new Date();
    const from = params.from
      ? new Date(params.from)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Rango de fechas inválido (usa ISO 8601)');
    }

    const where: Prisma.OrderWhereInput = {
      createdAt: { gte: from, lte: to },
      // Todo estado en el que el dinero YA entró: PENDING_REFUND incluido, que
      // es precisamente el cobro sin emisión que hay que detectar y devolver.
      OR: [
        {
          status: {
            in: [
              OrderStatus.COMPLETED,
              OrderStatus.PARTIALLY_REFUNDED,
              OrderStatus.REFUNDED,
              OrderStatus.PENDING_REFUND,
            ],
          },
        },
        // Lo cobrado sin boletos y ya devuelto queda cancelado: su cobro y su devolución siguen en el banco.
        { status: OrderStatus.CANCELLED, payment: { isNot: null } },
      ],
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      ...(params.eventId ? { eventId: params.eventId } : {}),
      // El pago de demostración de un evento de muestra no es dinero que cuadrar.
      ...REAL_ORDERS,
    };

    type Bucket = {
      currency: string;
      orders: number;
      expected: Decimal;
      settled: Decimal;
      refunded: Decimal;
      pendingRefunds: Decimal;
      ordersWithoutPayment: number;
      mismatchedOrders: number;
    };
    const buckets = new Map<string, Bucket>();
    const bucketFor = (currency: string) => {
      let b = buckets.get(currency);
      if (!b) {
        b = {
          currency,
          orders: 0,
          expected: new Decimal(0),
          settled: new Decimal(0),
          refunded: new Decimal(0),
          pendingRefunds: new Decimal(0),
          ordersWithoutPayment: 0,
          mismatchedOrders: 0,
        };
        buckets.set(currency, b);
      }
      return b;
    };

    const BATCH_SIZE = 500;
    const MAX_BATCHES = 100; // 50 000 órdenes por informe
    const mismatches: {
      orderId: string;
      publicId: string;
      status: OrderStatus;
      reason: string;
      expected: string;
      settled: string | null;
      difference: string | null;
      expectedCurrency: string;
      settledCurrency: string | null;
      createdAt: Date;
      /** Cancelada cuyo dinero ya volvió: la pantalla no la nombra solo «Cancelada». */
      devuelta?: boolean;
    }[] = [];
    let cursor: string | undefined;
    let truncated = false;
    let scanned = 0;

    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const orders = await this.prisma.order.findMany({
        where,
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          publicId: true,
          status: true,
          currency: true,
          totalAmount: true,
          createdAt: true,
          payment: { select: { amount: true, currency: true } },
          refunds: { select: { amount: true, status: true } },
        },
      });
      if (orders.length === 0) break;
      scanned += orders.length;
      cursor = orders[orders.length - 1]!.id;

      for (const o of orders) {
        const b = bucketFor(o.currency);
        b.orders += 1;
        b.expected = b.expected.plus(o.totalAmount);

        for (const r of o.refunds) {
          if (r.status === RefundStatus.COMPLETED) b.refunded = b.refunded.plus(r.amount);
          else if (r.status === RefundStatus.PENDING) {
            b.pendingRefunds = b.pendingRefunds.plus(r.amount);
          }
        }

        if (!o.payment) {
          b.ordersWithoutPayment += 1;
          if (mismatches.length < 100) {
            mismatches.push({
              orderId: o.id,
              publicId: o.publicId,
              status: o.status,
              reason: 'orden sin Payment asociado',
              expected: o.totalAmount.toString(),
              settled: null,
              difference: null,
              expectedCurrency: o.currency,
              settledCurrency: null,
              createdAt: o.createdAt,
            });
          }
          continue;
        }

        const settled = new Decimal(o.payment.amount);
        b.settled = b.settled.plus(settled);
        const diff = settled.minus(o.totalAmount);
        const currencyMismatch = o.payment.currency !== o.currency;
        if (diff.abs().greaterThan(SETTLEMENT_TOLERANCE) || currencyMismatch) {
          b.mismatchedOrders += 1;
          if (mismatches.length < 100) {
            mismatches.push({
              orderId: o.id,
              publicId: o.publicId,
              status: o.status,
              devuelta:
                o.status === OrderStatus.CANCELLED &&
                o.refunds.some((r) => r.status === RefundStatus.COMPLETED),
              reason: currencyMismatch
                ? `moneda liquidada ${o.payment.currency} ≠ moneda de la orden ${o.currency}`
                : 'importe liquidado ≠ total de la orden',
              expected: o.totalAmount.toString(),
              settled: settled.toString(),
              difference: diff.toString(),
              expectedCurrency: o.currency,
              settledCurrency: o.payment.currency,
              createdAt: o.createdAt,
            });
          }
        }
      }

      if (orders.length < BATCH_SIZE) break;
      if (batch === MAX_BATCHES - 1) truncated = true;
    }

    const byCurrency = [...buckets.values()].map((b) => ({
      currency: b.currency,
      orders: b.orders,
      expected: b.expected.toString(),
      settled: b.settled.toString(),
      refunded: b.refunded.toString(),
      pendingRefunds: b.pendingRefunds.toString(),
      /** liquidado − esperado: negativo = se cobró de menos. */
      difference: b.settled.minus(b.expected).toString(),
      /** Lo que debería quedar en la cuenta tras devoluciones. */
      net: b.settled.minus(b.refunded).toString(),
      ordersWithoutPayment: b.ordersWithoutPayment,
      mismatchedOrders: b.mismatchedOrders,
      balanced: b.settled.minus(b.expected).abs().lessThanOrEqualTo(SETTLEMENT_TOLERANCE),
    }));

    return {
      period: { from, to },
      scope: {
        organizationId: params.organizationId ?? null,
        eventId: params.eventId ?? null,
      },
      byCurrency,
      // Se cortan a 100 para no devolver un informe ilegible; el conteo real por
      // moneda vive en `byCurrency[].mismatchedOrders`.
      mismatches,
      mismatchesTruncated: mismatches.length >= 100,
      ordersScanned: scanned,
      truncated,
      note: truncated
        ? `Se alcanzó el tope de ${BATCH_SIZE * MAX_BATCHES} órdenes: acota el periodo para cuadrar el resto.`
        : null,
      strictSettlementMode: isStrictSettlementMode(),
      generatedAt: new Date(),
    };
  }

  /**
   * Incidencias de liquidación auditadas (`payment.settlement_mismatch`,
   * `payment.late_settlement`, `order.insufficient_inventory`).
   *
   * COSTE: `AuditEvent` no tiene índice por `action`; la consulta se apoya en
   * `@@index([organizationId])` / `@@index([createdAt])` y filtra `action` sobre
   * ese subconjunto, por eso la ventana temporal es obligatoria en la práctica
   * (por defecto 30 días).
   */
  async listSettlementIncidents(params: {
    organizationId?: string | null;
    action?: string;
    entityId?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  }) {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const KNOWN_ACTIONS = [
      'payment.settlement_mismatch',
      'payment.late_settlement',
      'payment.duplicate_settlement',
      'order.insufficient_inventory',
      'order.settlement_failed',
      // El cobro lanzó un error y NO sabemos si se hizo: revisarlo en la pasarela antes de devolver o volver a cobrar.
      'order.capture_uncertain',
    ];
    if (params.action && !KNOWN_ACTIONS.includes(params.action)) {
      throw new BadRequestException(`action debe ser una de: ${KNOWN_ACTIONS.join(', ')}`);
    }
    const to = params.to ? new Date(params.to) : new Date();
    const from = params.from
      ? new Date(params.from)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const rows = await this.prisma.auditEvent.findMany({
      where: {
        action: params.action ? params.action : { in: KNOWN_ACTIONS },
        ...(params.entityId ? { entityId: params.entityId } : {}),
        ...(params.organizationId ? { organizationId: params.organizationId } : {}),
        createdAt: { gte: from, lte: to },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    // Se pide devolver solo lo mismo que ofrece la ficha: ni lo ya cerrado ni el cobro de la venta.
    const repetidos = page.filter((r) => r.action === 'payment.duplicate_settlement');
    const ids = repetidos.flatMap((r) => (r.entityId ? [r.entityId] : []));
    const pendientes = new Set(
      (ids.length ? await cobrosDuplicadosPendientes(this.prisma, { orderIds: ids }) : []).map(
        (c) => `${c.orderId}:${c.externalId}`
      )
    );
    const devuelto = (r: (typeof page)[number]) => {
      const clave = r.action === 'payment.duplicate_settlement' ? claveDeCobro(r) : null;
      return clave !== null && !pendientes.has(clave);
    };

    return {
      data: page.filter((r) => !devuelto(r)),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
      hasMore,
      limit,
      period: { from, to },
    };
  }

  /**
   * Config pública. Sin `eventId`, los tres métodos de hoy.
   * Con evento, omite el que la organización guardó en falso. No toca
   * credenciales, CLABE ni el modo demo/vivo.
   */
  async getPublicMsiConfig(eventId?: string) {
    if (!eventId?.trim()) {
      const cfg = msiConfigFromSettings(null);
      return { minTotal: cfg.minTotal, plans: cfg.plans };
    }
    const event = await this.prisma.event.findUnique({
      where: { id: eventId.trim() },
      select: { organization: { select: { settings: true } } },
    });
    const cfg = msiConfigFromSettings(event?.organization?.settings ?? null);
    return { minTotal: cfg.minTotal, plans: cfg.plans };
  }

  async readMsiSettings(organizationId: string | null) {
    if (!organizationId) return msiConfigFromSettings(null);
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return msiConfigFromSettings(org.settings);
  }

  async saveMsiSettings(
    organizationId: string,
    body: { minTotal?: number; plans?: number[] },
    actorId?: string
  ) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const current =
      typeof org.settings === 'object' && org.settings !== null && !Array.isArray(org.settings)
        ? { ...(org.settings as Record<string, unknown>) }
        : {};
    const prevMsi =
      typeof current.msi === 'object' && current.msi !== null && !Array.isArray(current.msi)
        ? { ...(current.msi as Record<string, unknown>) }
        : {};
    if (body.minTotal !== undefined) {
      const n = Number(body.minTotal);
      if (!Number.isFinite(n) || n < 1) throw new BadRequestException('Monto mínimo MSI inválido');
      prevMsi.minTotal = n;
    }
    if (body.plans !== undefined) {
      if (!Array.isArray(body.plans) || body.plans.length === 0) {
        throw new BadRequestException('Indica al menos un plazo MSI');
      }
      const plans = [...new Set(body.plans.map(Number))].filter((p) =>
        [1, 3, 6, 9, 12].includes(p)
      ) as MsiPlan[];
      if (!plans.length) throw new BadRequestException('Plazos MSI inválidos');
      if (!plans.includes(1)) plans.unshift(1);
      prevMsi.plans = plans.sort((a, b) => a - b);
    }
    current.msi = prevMsi;
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: current as Prisma.InputJsonValue },
    });
    await this.audit.log({
      action: 'PAYMENT_MSI_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      organizationId,
      userId: actorId,
      metadata: prevMsi,
    });
    return msiConfigFromSettings(current);
  }

  async getPublicConfig(eventId?: string) {
    const config = this.getBanortePublicConfig();
    const id = eventId?.trim();
    if (!id || id.length > 128) return config;
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: {
        organizationId: true,
        esMuestra: true,
        organization: { select: { settings: true } },
      },
    });
    if (!event) return config;
    // Muestra: solo tarjeta de demostración, sin importar qué pasarela esté encendida.
    if (isSample(event)) {
      return {
        ...config,
        demo: true,
        mode: 'demo' as const,
        productionReady: false,
        methods: ['CARD'],
        settlement: 'Evento de muestra: no hay cobro',
        buyerNote: 'Evento de muestra: el pago es de demostración, no se hace ningún cargo.',
        accountClabeMasked: null,
      };
    }
    const account = (await this.gateways?.accountForSale(event.organizationId)) ?? null;
    const methods = chargeableMethods(offeredCheckoutMethods(event.organization.settings), {
      // En producción Banorte no acepta el modo demo: sin llaves no cobra.
      banorte: !config.demo || process.env.NODE_ENV !== 'production',
      centumpay: Boolean(account),
    });
    if (!account) return { ...config, methods };
    const test = Boolean(account.testMode);
    return {
      ...config,
      methods,
      gateway: 'CENTUMPAY',
      demo: test,
      mode: test ? ('demo' as const) : ('live' as const),
      productionReady: !test,
      settlement: test ? 'CentumPay en modo pruebas' : 'Cobro con CentumPay',
      buyerNote: test
        ? 'Entorno de prueba: puedes completar el flujo sin cargo real. No uses datos de tarjeta reales.'
        : 'El cobro se procesa en la ventana segura de CentumPay.',
    };
  }

  /** Interruptores de la organización. Sin fila, los tres siguen activos. */
  async readCheckoutMethods(organizationId: string | null) {
    if (!organizationId) return methodsFromSettings(null);
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return methodsFromSettings(org.settings);
  }

  /**
   * Guarda en `Organization.settings` solo tarjeta, SPEI y OXXO.
   * No escribe llaves, CLABE, modo Banorte, tasas ni plazos.
   */
  async saveCheckoutMethods(organizationId: string, body: MethodPatch, actorId?: string) {
    const patch: MethodPatch = {};
    if (body.tarjeta !== undefined) patch.tarjeta = requireMethodFlag(body.tarjeta, 'Tarjeta');
    if (body.SPEI !== undefined) patch.SPEI = requireMethodFlag(body.SPEI, 'SPEI');
    if (body.OXXO !== undefined) patch.OXXO = requireMethodFlag(body.OXXO, 'OXXO');
    if (patch.tarjeta === undefined && patch.SPEI === undefined && patch.OXXO === undefined) {
      throw new BadRequestException('No hay métodos que guardar');
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const settings = mergeMethodSettings(org.settings, patch);
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: settings as Prisma.InputJsonValue },
    });
    await this.audit.log({
      action: 'PAYMENT_METHODS_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      organizationId,
      userId: actorId,
      metadata: patch as Record<string, unknown>,
    });
    return methodsFromSettings(settings);
  }

  getBanortePublicConfig() {
    const cfg = getBanorteConfig();
    const validation = validateBanorteProductionConfig();
    const ipn = getBanorteIpnEndpoints();
    const demo = cfg.isDemo;
    return {
      gateway: 'BANORTE',
      demo,
      mode: demo ? ('demo' as const) : ('live' as const),
      productionReady: validation.ready && !demo,
      methods: ['CARD', 'SPEI', 'OXXO'],
      settlement: demo
        ? 'Modo demo — no hay cobro real ni liquidación Banorte'
        : 'Depósito directo en cuenta Banorte empresarial del promotor',
      buyerNote: demo
        ? 'Entorno de prueba: puedes completar el flujo sin cargo real. No uses datos de tarjeta reales.'
        : 'El cobro se procesa con Banorte Payworks / SPEI / OXXO hacia la cuenta del promotor.',
      accountClabeMasked:
        !demo && cfg.accountClabe
          ? `${cfg.accountClabe.slice(0, 4)}…${cfg.accountClabe.slice(-4)}`
          : null,
      validation: {
        ready: validation.ready,
        demo: validation.demo,
        missing: validation.missing,
        warnings: validation.warnings,
      },
      ipn: {
        webhookUrl: ipn.webhookUrl,
        returnUrlBase: ipn.returnUrlBase,
        cancelUrl: ipn.cancelUrl,
        webhookSecretConfigured: ipn.webhookSecretConfigured,
        signatureHeaders: [...ipn.signatureHeaders],
      },
    };
  }

  validateBanorteSetup() {
    const validation = validateBanorteProductionConfig();
    const ipn = getBanorteIpnEndpoints();
    return {
      ...validation,
      checkedAt: new Date().toISOString(),
      ipn: {
        webhookUrl: ipn.webhookUrl,
        returnUrlBase: ipn.returnUrlBase,
        cancelUrl: ipn.cancelUrl,
        webhookSecretConfigured: ipn.webhookSecretConfigured,
        signatureHeaders: [...ipn.signatureHeaders],
        registerHint:
          'Registra la URL IPN en el portal Banorte Payworks y firma con BANORTE_WEBHOOK_SECRET.',
      },
    };
  }

  /** Plazos efectivos de la organización. Sin fila, los defaults de hoy. */
  async readDeadlinePolicy(organizationId: string | null) {
    if (!organizationId) return deadlinesFromSettings(null);
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return deadlinesFromSettings(org.settings);
  }

  /**
   * Guarda en `Organization.settings` solo los plazos que llegan.
   * No toca el cierre en Banorte ni el resto del JSON.
   */
  async saveDeadlinePolicy(organizationId: string, body: DeadlinePatch, actorId?: string) {
    const patch: DeadlinePatch = {};
    if (body.settlementBusinessDays !== undefined) {
      patch.settlementBusinessDays = requirePolicyDays(
        body.settlementBusinessDays,
        'Días para cerrar'
      );
    }
    if (body.bankBusinessDays !== undefined) {
      patch.bankBusinessDays = requirePolicyDays(body.bankBusinessDays, 'Días del banco');
    }
    if (body.transferDeadlineDays !== undefined) {
      patch.transferDeadlineDays = requirePolicyDays(
        body.transferDeadlineDays,
        'Plazo de transferencia'
      );
    }
    if (
      patch.settlementBusinessDays === undefined &&
      patch.bankBusinessDays === undefined &&
      patch.transferDeadlineDays === undefined
    ) {
      throw new BadRequestException('No hay plazos que guardar');
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const settings = mergeDeadlineSettings(org.settings, patch);
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: settings as Prisma.InputJsonValue },
    });
    await this.audit.log({
      action: 'DEADLINE_POLICY_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      organizationId,
      userId: actorId,
      metadata: patch as Record<string, unknown>,
    });
    return deadlinesFromSettings(settings);
  }
}

function requireMethodFlag(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new BadRequestException(`${label} tiene que ser sí o no`);
  }
  return value;
}

function requirePolicyDays(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 90) {
    throw new BadRequestException(`${label} tiene que ser un entero de 1 a 90`);
  }
  return value;
}
