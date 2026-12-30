import {
  Injectable,
  Logger,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  HttpException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import { EventStatus, Prisma, SalesChannel, type PosVenta } from '@prisma/client';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService, orderShareUrl } from '../orders/orders.service';
import { orderFailedConflict, refundRequiredConflict } from '../orders/settlement-conflicts';
import { liberarBoletos } from '../../common/liberar-boleto';
import { MOTIVO_VENTA, motivoObligatorio } from '../../common/motivo';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { sameEmail } from '../../common/email-match';
import { BuyerSelfServiceService } from '../orders/buyer-self-service.service';
import { OrderDeviceService } from '../orders/order-device.service';
import { isDevRuntime } from '../../common/runtime';
import { eventTimeZone } from '@boletera/shared';
import { isMixedPayment, paymentMethodOfOrder, paymentSplit } from '../../common/payment-parts';
import { mergePosOrgSettings, posOrgSettingsFrom, roundMoney2 } from './pos-org-settings';
import { zonesOfSale } from './sale-zones';
import {
  checkoutReplayProblem,
  checkoutReplayResponse,
  saleReviewDecision,
} from './checkout-replay';
import { aclararAnteriores, clavesAnteriores, siYaSeVendieron } from './ventas-anteriores';
import { REAL_EVENT, assertNotSample } from '../../common/sample-event';
import { NOTA_DE_CAJA } from '../../common/sales';
import { apartadosPagando, puedeCobrarEste } from '../../common/seat-paying';
import { methodPricesEnabled } from '../../common/method-price';
import { devolucionDe } from '../../common/devolucion';
import {
  ORDEN_DE_VENTA,
  VENTA_CERRADA,
  bloquearVenta,
  claveDeCaja,
  claveDeVenta,
  cuentaDe,
  datosDeOrden,
  efectivoDeOrden,
  estadoDe,
  exigirSinReembolsoEnCurso,
  formaDeVenta,
  leerVenta,
  leerVentaBloqueada,
  leerVentas,
  registrarPendientes,
  turnoAbiertoDe,
  turnoVivo,
  saldarOrden,
  ventaCerrada,
  vistaDeVenta,
  type VistaDeVenta,
} from '../../common/venta-de-caja';
import {
  ESTADOS_SIN_BOLETOS,
  cobroAsentado,
  registraDevoluciones,
  cuentaDeVenta,
  decidirResolucion,
  efectivoDelTurno,
  enCentavos,
  enPesos,
  loComprometido,
  type EstadoDeVenta,
  type Forma,
  type VentaDelCajon,
} from '../../common/dinero-de-venta';
import {
  CIERRE_CON_DEVOLUCIONES_SIN_REGISTRAR,
  CIERRE_CON_PENDIENTES,
  CIERRE_DESDE_PANEL,
  CORTE_CON_VENTAS_SIN_CERRAR,
  VENTA_ATENDIDA,
  SUBIDA_VIVE_MS,
  VENTA_PENDIENTE,
  VENTA_SUBIENDO,
  VENTA_YA_RESUELTA,
  ventasPendientes,
  type VentaPendiente,
} from './pendientes';

/** La venta la anotó otra caja u otro cajero. */
const ventaAjena = () =>
  new ConflictException({
    statusCode: 409,
    code: 'TRANSICION_INVALIDA',
    message:
      'Esa venta la anotó otra caja u otro cajero: la registra quien la cobró, o un gerente con su PIN.',
  });

/** Lo que la venta de la cola dice haber cobrado; `null` si no lo dice. */
const montoDeLaCola = (co: {
  expectedTotal?: unknown;
  paymentParts?: Array<{ amount?: unknown }>;
  cashReceived?: unknown;
  changeGiven?: unknown;
}) => {
  const n = (v: unknown) => (Number(v) > 0 ? Number(v) : 0);
  const partes = Array.isArray(co.paymentParts)
    ? co.paymentParts.reduce((s, p) => s + n(p?.amount), 0)
    : 0;
  const monto = n(co.expectedTotal) || partes || n(co.cashReceived) - n(co.changeGiven);
  return monto > 0 ? roundMoney2(monto) : null;
};

/**
 * Dos peticiones de cobro con la misma `clientSaleId` a la vez: cuánto espera la perdedora a que la ganadora cree su orden
 * y a que termine de cobrarla, cada cuánto vuelve a mirar y hasta qué edad de la orden vale la pena esperar.
 */
const CHECKOUT_TWIN_CREATE_WAIT_MS = 2_000;
const CHECKOUT_TWIN_PENDING_WAIT_MS = 4_000;
const CHECKOUT_TWIN_POLL_MS = 120;
const CHECKOUT_TWIN_RECENT_MS = 15_000;
/**
 * Una venta de caja que sigue PENDING pasado este tiempo ya no la está cobrando nadie: la petición que la creó murió
 * entre crear la orden y liquidarla (ninguna dura minutos; los apartados de caja viven 5). La revisión con supervisor
 * la cierra (`closeStalePosOrder`) en vez de dejar la caja esperando las 24 h del barrido del worker.
 */
export const POS_PENDING_STALE_MS = 10 * 60_000;

/** La venta anotada con su estado de hoy (se calcula, no se guarda). */
type FilaAlDia = PosVenta & { estado: EstadoDeVenta; conBoletos?: boolean };

/** Tope de fallos del PIN de gerente por organización y tiempo de bloqueo. */
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

/** El turno de caja en que se hizo la venta, si la orden lo guarda. */
function turnoDeLaOrden(order: { posOps?: unknown }): string | undefined {
  const sessionId = (order.posOps as { sessionId?: unknown } | null | undefined)?.sessionId;
  return typeof sessionId === 'string' && sessionId ? sessionId : undefined;
}

/** El corte archivado lo lee cualquier cajero: de las ventas sin registrar solo van cuántas y cuánto. */
function sinDetalleDeVentas<T>(report: T): T {
  if (!report || typeof report !== 'object') return report;
  const limpio = { ...report } as Record<string, unknown>;
  for (const campo of ['pendientes', 'ventasSinCerrar']) {
    const marca = limpio[campo] as { ventas?: unknown } | undefined;
    if (!marca?.ventas) continue;
    const { ventas: _detalle, ...resumen } = marca;
    limpio[campo] = resumen;
  }
  return limpio as T;
}

/** Una venta sin señal que NO se pudo sincronizar (respuesta aditiva de POST /taquilla/offline/sync/:terminalId). */
export type OfflineSyncFailure = {
  clientSaleId?: string;
  /** Código del 409 si lo hubo: SETTLEMENT_REFUND_REQUIRED, ORDER_FAILED, ORDER_PENDING, ORDER_TOTAL_CHANGED… */
  code?: string;
  message: string;
  publicId?: string;
  refundAmount?: number;
  currency?: string;
  paymentMethod?: string;
  expectedTotal?: number;
  total?: number;
  /** ORDER_PENDING: hasta cuándo puede seguir «en proceso» (ISO). */
  expiresAt?: string;
  /**
   * El estado HTTP del error (4xx: el servidor dijo que no; 5xx: falla pasajera, la caja la reintenta con la misma clave).
   * Un error que no es HttpException (base de datos, tiempo agotado) va como 500.
   */
  status?: number;
};

/** Los tipos de comprador de la venta, en la zona de la venta. Mismas reglas que la web (common/buyer-types.ts). */
function tiposDeLaVenta(data: {
  offerId: string;
  buyerTypes?: Array<{ buyerTypeId: string; quantity: number }>;
}) {
  return Array.isArray(data.buyerTypes)
    ? data.buyerTypes
        .filter((b) => b && typeof b.buyerTypeId === 'string')
        .map((b) => ({
          buyerTypeId: b.buyerTypeId,
          offerId: data.offerId,
          quantity: Number(b.quantity) || 0,
        }))
    : undefined;
}

/** Nombre y correo con los que entra la venta de caja si la persona no los dio. */
function compradorDeLaVenta(
  data: { buyerName?: string; buyerEmail?: string; compReason?: string },
  terminalId: string,
  isComp: boolean
) {
  return {
    buyerName:
      data.buyerName?.trim() || (isComp ? `Comp · ${data.compReason || 'house'}` : 'Taquilla'),
    buyerEmail: data.buyerEmail?.trim() || `taquilla+${terminalId}@pos.boletera.local`,
  };
}

/** En centavos enteros: comparar pesos con decimales binarios deja pasar o frena de más. */
const centavos = (n: number) => Math.round(n * 100);

type ParteDePago = { method: 'CASH' | 'CARD' | 'COMP'; amount: number };

/** Junta las partes de la misma forma de pago (en centavos). */
function unaPorForma(partes: ParteDePago[]): ParteDePago[] {
  const porForma = new Map<ParteDePago['method'], number>();
  for (const p of partes)
    porForma.set(p.method, (porForma.get(p.method) ?? 0) + centavos(p.amount));
  return [...porForma].map(([method, n]) => ({ method, amount: n / 100 }));
}

/**
 * Sin `totalEnsayado` (apps de antes, venta sin red) no se pide nada: se cobra como siempre. Vacío o nulo cuentan como
 * ausente (`Number('')` es 0 y daba 409 a todo). Cualquier número se compara (uno negativo nunca coincide: 409); algo que
 * no es un número no se ignora, se rechaza.
 */
function totalEnsayadoDe(data: { totalEnsayado?: unknown }): { totalEnsayado?: number } {
  const crudo = data.totalEnsayado;
  if (crudo == null || (typeof crudo === 'string' && crudo.trim() === '')) return {};
  // Decimal simple: `Number('0x10')` o `Number('1e2')` no son un importe escrito por una caja.
  const total =
    typeof crudo === 'number'
      ? crudo
      : typeof crudo === 'string' && /^-?\d+(\.\d+)?$/.test(crudo.trim())
        ? Number(crudo)
        : NaN;
  if (!Number.isFinite(total)) {
    throw new BadRequestException({
      code: 'INVALID_BODY',
      message: 'El total ensayado no es un número. No se hizo la venta.',
    });
  }
  return { totalEnsayado: total };
}

@Injectable()
export class TaquillaPosService {
  private logger = new Logger(TaquillaPosService.name);

  constructor(
    private prisma: PrismaService,
    private inventory: InventoryService,
    private orders: OrdersService,
    private selfService?: BuyerSelfServiceService,
    private device?: OrderDeviceService
  ) {}

  async initializeTerminal(data: {
    organizationId: string;
    locationName: string;
    terminalName: string;
    hardwareConfig?: Record<string, string>;
  }) {
    const existing = await this.prisma.posTerminal.findFirst({
      where: {
        organizationId: data.organizationId,
        locationName: data.locationName,
        status: 'READY',
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return existing;
    }

    const terminal = await this.prisma.posTerminal.create({
      data: {
        organizationId: data.organizationId,
        name: data.terminalName,
        locationName: data.locationName,
        status: 'READY',
        hardwareConfig: data.hardwareConfig ?? {},
        lastSyncAt: new Date(),
      },
    });
    this.logger.log(`Terminal initialized: ${terminal.id}`);
    return terminal;
  }

  async startCashierSession(terminalId: string, cashierId: string, openingCash = 0) {
    const active = await this.prisma.posCashierSession.findFirst({
      where: { terminalId, cashierId, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
    });
    if (active) {
      const meta = (active.metadata as Record<string, unknown>) || {};
      return {
        sessionId: active.id,
        status: 'ACTIVE',
        startedAt: active.startedAt,
        openingCash: Number(meta.openingCash ?? openingCash),
        resumed: true,
      };
    }

    const terminal = await this.prisma.posTerminal.findUnique({ where: { id: terminalId } });
    if (!terminal) throw new BadRequestException('Terminal not found');

    const session = await this.prisma.posCashierSession.create({
      data: {
        terminalId,
        cashierId,
        status: 'ACTIVE',
        metadata: {
          openingCash,
          transactionCount: 0,
        },
      },
    });

    await this.prisma.cashierShift.create({
      data: {
        userId: cashierId,
        organizationId: terminal.organizationId,
        openingCash: new Decimal(openingCash),
        metadata: { posSessionId: session.id, terminalId },
      },
    });

    return {
      sessionId: session.id,
      status: 'ACTIVE',
      startedAt: session.startedAt,
      openingCash,
      resumed: false,
    };
  }

  /**
   * Funciones que vende ESTA taquilla: las de la organización del cajero
   * (JWT), no las del dominio. Antes se usaba `/discovery/events` (tenant por
   * host) y un cajero de Arena Norte veía y vendía funciones de otra empresa.
   */
  async listPosEvents(organizationId?: string) {
    let lookbackHours = posOrgSettingsFrom(null).eventsLookbackHours;
    if (organizationId) {
      const org = await this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { settings: true },
      });
      lookbackHours = posOrgSettingsFrom(org?.settings).eventsLookbackHours;
    }
    const events = await this.prisma.event.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        ...REAL_EVENT,
        status: { in: [EventStatus.SCHEDULED, EventStatus.LIVE] },
        startsAt: { gte: new Date(Date.now() - lookbackHours * 3600 * 1000) },
      },
      orderBy: { startsAt: 'asc' },
      take: 100,
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        image: true,
        bannerImage: true,
        startsAt: true,
        timezone: true,
        venue: { select: { name: true, timezone: true } },
        offers: {
          where: { isAvailable: true },
          orderBy: [{ basePrice: 'desc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            zone: true,
            basePrice: true,
            totalQuantity: true,
            remainingQuantity: true,
            isAvailable: true,
          },
        },
        // Tipos de comprador activos: el cajero los ofrece en ventanilla (INAPAM, Niño…).
        buyerTypes: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            discountPercent: true,
            offerIds: true,
            maxPerOrder: true,
            requiresGeneral: true,
            doorNote: true,
          },
        },
      },
    });
    // `timezone`: la zona en que se dice la hora de la función (Event.timezone; si falta, la del recinto y al final la de
    // la plataforma). La taquilla, la puerta y el promotor escriben «20:00» y «hora de Cancún» con ella (21-12-2026).
    return events.map((e) => ({ ...e, timezone: eventTimeZone(e) }));
  }

  /**
   * La venta sólo puede salir de una terminal de la organización del cajero y
   * para una función de esa misma organización.
   */
  /**
   * Auditoría 19-12-2026: las operaciones por id (anular, cambiar, retiro de caja,
   * relevo, cierre, modo sin red, analítica) no cotejaban la organización: un cajero
   * de una empresa operaba terminales, turnos y órdenes de otra. `organizationId`
   * vacío = SUPER_ADMIN.
   */
  async assertTerminalInOrg(terminalId: string, organizationId?: string) {
    const terminal = await this.prisma.posTerminal.findUnique({
      where: { id: String(terminalId ?? '') },
      select: { id: true, organizationId: true },
    });
    // 400, no 404, mientras se usen las apps 1.1.0: el iPhone 1.1.0 solo olvida la terminal guardada con 400
    // «Terminal no encontrada» (TaquillaLogica.swift); con 404 la caja no abre. Lo de otra organización responde lo
    // mismo que lo que no existe.
    if (!terminal) throw new BadRequestException('Terminal no encontrada');
    if (organizationId && terminal.organizationId !== organizationId) {
      throw new BadRequestException('Terminal no encontrada');
    }
    return terminal;
  }

  async assertSessionInOrg(sessionId: string, organizationId?: string) {
    const session = await this.prisma.posCashierSession.findUnique({
      where: { id: String(sessionId ?? '') },
      include: { terminal: { select: { organizationId: true } } },
    });
    if (!session) throw new NotFoundException('Turno no encontrado');
    if (organizationId && session.terminal?.organizationId !== organizationId) {
      throw new NotFoundException('Turno no encontrado');
    }
    return session;
  }

  async assertOrderInOrg(orderId: string, organizationId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: String(orderId ?? '') },
      select: { id: true, organizationId: true },
    });
    if (!order || (organizationId && order.organizationId !== organizationId)) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  async assertEventInOrg(eventId: string, organizationId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: String(eventId ?? '') },
      select: { id: true, organizationId: true },
    });
    if (!event || event.organizationId !== organizationId) {
      throw new BadRequestException('Función no encontrada');
    }
    return event;
  }

  private async assertSaleScope(terminalId: string, eventId: string, organizationId?: string) {
    const [terminal, event] = await Promise.all([
      this.prisma.posTerminal.findUnique({
        where: { id: terminalId },
        select: { organizationId: true },
      }),
      this.prisma.event.findUnique({
        where: { id: eventId },
        select: { organizationId: true, esMuestra: true },
      }),
    ]);
    // Lo de otra organización se contesta igual que lo que no existe. Con `code`: las cajas solo toman por «servidor
    // anterior» un 404 que no lo trae.
    const noEncontrada = (code: string, message: string) =>
      new NotFoundException({ statusCode: 404, error: 'Not Found', code, message });
    // La terminal va en 400 (como en la 1.1.0, que solo así la olvida), con el mismo `code`.
    if (!terminal || (organizationId && terminal.organizationId !== organizationId)) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'TERMINAL_NOT_FOUND',
        message: 'Terminal no encontrada',
      });
    }
    if (!event || event.organizationId !== terminal.organizationId) {
      throw noEncontrada('FUNCION_NOT_FOUND', 'Función no encontrada');
    }
    assertNotSample(event, 'channel');
    return terminal.organizationId;
  }

  /**
   * ¿Ya existe una venta con esta `clientSaleId` (respuesta perdida, doble toque, dos peticiones a la vez)? Si salió,
   * devuelve LA MISMA respuesta de la primera vez; si no es una venta vigente, lanza el 409 que la describe
   * (`checkoutReplayProblem`); si no hay ninguna, `null`. Nunca aparta, cobra ni manda correo.
   *
   * Dos peticiones simultáneas con la misma llave: la que pierde la carrera espera un momento a que la ganadora cree
   * (`waitForCreate`) y termine (`waitForPending`) su orden, y contesta con ella; nunca con «lugar ocupado».
   */
  private async checkoutReplay(
    organizationId: string,
    clientSaleId: string,
    opts: { waitForCreate: boolean; waitForPending: boolean }
  ) {
    const startedAt = Date.now();
    for (;;) {
      const order = await this.prisma.order.findUnique({
        where: { organizationId_clientSaleId: { organizationId, clientSaleId } },
        select: {
          id: true,
          publicId: true,
          status: true,
          totalAmount: true,
          subtotal: true,
          fees: true,
          taxAmount: true,
          currency: true,
          paymentMethod: true,
          posOps: true,
          createdAt: true,
          items: { select: { quantity: true } },
        },
      });
      const waited = Date.now() - startedAt;
      if (!order) {
        if (!opts.waitForCreate || waited >= CHECKOUT_TWIN_CREATE_WAIT_MS) return null;
      } else if (
        order.status === 'PENDING' &&
        opts.waitForPending &&
        waited < CHECKOUT_TWIN_PENDING_WAIT_MS &&
        // Solo una venta de hace segundos puede estar a medias; una vieja «en proceso» se contesta de inmediato.
        Date.now() - order.createdAt.getTime() < CHECKOUT_TWIN_RECENT_MS
      ) {
        // la ganadora aún no termina de cobrar: se vuelve a mirar
      } else {
        const problem = checkoutReplayProblem(order);
        if (problem) throw problem;
        return checkoutReplayResponse(order);
      }
      await new Promise((resolve) => setTimeout(resolve, CHECKOUT_TWIN_POLL_MS));
    }
  }

  /** Los apartados que ESTA petición creó y ya no hacen falta (la venta la hizo otra con la misma llave). */
  private async dropNewHolds(holds: { holds: { id: string }[] }, createdHere: boolean) {
    if (!createdHere) return;
    await Promise.allSettled(holds.holds.map((h) => this.inventory.releaseHold(h.id)));
  }

  /**
   * La venta no se hizo y el servidor lo rechazó de forma definitiva (cualquier 4xx: total cambiado, tope por correo,
   * cupo, datos inválidos): los apartados que ESTA llamada creó se sueltan. Sin esto cada intento fallido dejaba esos
   * lugares apartados hasta que vencieran y la caja veía «lugar ocupado» en butacas libres. Un 5xx o un error sin estado
   * no suelta nada (no se sabe si la orden llegó a crearse; el vencimiento los libera). Los apartados que el cajero ya
   * traía (`holdIds`) no se tocan: son suyos y reenviará con ellos.
   */
  private async rethrowReleasingNewHolds(
    error: unknown,
    holds: { holds: { id: string }[] },
    createdHere: boolean
  ): Promise<never> {
    const status = error instanceof HttpException ? error.getStatus() : 0;
    if (createdHere && status >= 400 && status < 500) {
      await Promise.allSettled(holds.holds.map((h) => this.inventory.releaseHold(h.id)));
    }
    throw error;
  }

  async quickCheckout(
    terminalId: string,
    sessionId: string,
    data: {
      eventId: string;
      offerId: string;
      quantity?: number;
      seatIds?: string[];
      paymentMethod: 'CASH' | 'CARD' | 'CHECK' | 'COMP';
      discountCode?: string;
      discountPercent?: number;
      cashierId?: string;
      buyerName?: string;
      buyerEmail?: string;
      buyerPhone?: string;
      isComp?: boolean;
      compReason?: string;
      managerPin?: string;
      clientSaleId?: string;
      /** Ventas de esta caja sin respuesta: se aclaran antes de cobrar esta. */
      ventasSinRespuesta?: string[];
      holdIds?: string[];
      /** Partes del cobro (efectivo + tarjeta). Se guardan en Order.posOps. */
      paymentParts?: Array<{ method: 'CASH' | 'CARD' | 'COMP'; amount: number }>;
      /** Mixto sin repartir (ver `formaDePago`). */
      mixed?: boolean;
      cashReceived?: number;
      changeGiven?: number;
      /** Total que el cajero confirmó en pantalla (opcional): si el real lo supera, 409 ORDER_TOTAL_CHANGED. */
      expectedTotal?: number;
      /** El total del ensayo, ya dado a la terminal: si la orden saldría distinta (arriba o abajo), 409. */
      totalEnsayado?: number;
      /** Tipos de comprador de la venta; la zona es la de la venta (`offerId`). */
      buyerTypes?: Array<{ buyerTypeId: string; quantity: number }>;
      /** La caja registra lo que devuelve. */
      registraDevoluciones?: boolean;
    },
    organizationId?: string,
    opts: {
      actorId?: string;
      allowClosedSession?: boolean;
      exchangeOf?: string;
      /** Venta sin red por cantidad: las butacas que se le mostraron al cajero, si todavía se pueden apartar. */
      butacas?: string[];
      /** Venta de la cola: el dinero ya se cobró; forma de pago y partes como siempre, sin ensayo. */
      sinRed?: boolean;
    } = {}
  ) {
    const startTime = Date.now();
    const isComp = data.isComp || data.paymentMethod === 'COMP';

    const saleOrgId = await this.assertSaleScope(terminalId, data.eventId, organizationId);

    // Auditoría 19-12-2026: la venta salía sin turno abierto y con el cajero que
    // dijera el cuerpo. Ahora el turno debe existir en esta terminal, estar abierto
    // (las ventas sin red se aceptan al sincronizar aunque ya se haya cerrado) y ser
    // de quien vende; el cajero de la orden es siempre el del turno.
    // La misma venta repetida se contesta aunque el turno ya no exista o sea de otra terminal (24-12, tercera revisión:
    // tras un cobro incierto con el turno borrado, el 400 hacía que la caja armara otra clave aunque la orden existía).
    const clientSaleId = data.clientSaleId?.trim() || undefined;
    const waitForTwin = !opts.allowClosedSession;
    // La venta que la caja anotó («Ya cobré»), antes que su orden: cerrada contesta eso y no lo que diga la orden.
    const anotada = clientSaleId ? await this.filaDeCaja(saleOrgId, clientSaleId) : null;
    // La 1.1.0 no conoce estos códigos: solo los recibe la caja que registra lo que devuelve.
    const registraLoQueDevuelve = data.registraDevoluciones === true;
    if (
      registraLoQueDevuelve &&
      anotada &&
      !anotada.conBoletos &&
      VENTA_CERRADA.includes(anotada.estado)
    ) {
      // Con lo que todavía se debe, para que la caja abra «Devuelve».
      throw ventaCerrada(
        anotada.estado,
        anotada.estado === 'POR_DEVOLVER'
          ? await leerVenta(this.prisma, saleOrgId, clientSaleId!)
          : undefined
      );
    }
    if (clientSaleId) {
      const again = await this.checkoutReplay(saleOrgId, clientSaleId, {
        waitForCreate: false,
        waitForPending: waitForTwin,
      });
      if (again) return again;
    }
    // La cola sin red tiene su propio camino (queda pendiente y alguien la atiende): ahí nada se da por perdido.
    const porRechazar = opts.sinRed ? null : anotada;
    // Lo que este cobro dice haber recibido, si fue todo en efectivo: queda en la venta si se rechaza en firme.
    const enEfectivo =
      data.paymentMethod === 'CASH' &&
      !data.mixed &&
      (data.paymentParts ?? []).every((p) => p.method === 'CASH') &&
      Number(data.expectedTotal) > 0
        ? roundMoney2(Number(data.expectedTotal))
        : null;

    const saleSession = await this.prisma.posCashierSession.findUnique({
      where: { id: String(sessionId ?? '') },
      select: { id: true, terminalId: true, cashierId: true, status: true },
    });
    if (!saleSession || saleSession.terminalId !== terminalId) {
      throw new BadRequestException('Abre tu turno en esta terminal antes de vender.');
    }

    // Antes de cualquier rechazo: otra caja no puede dar por perdida, ni quedarse, la venta que alguien más anotó.
    if (
      anotada?.estado === 'SIN_REGISTRAR' &&
      (anotada.cashierId !== saleSession.cashierId || anotada.terminalId !== terminalId)
    ) {
      if (!data.managerPin) throw ventaAjena();
      await this.assertManagerPin(saleOrgId, data.managerPin);
    }

    // La misma venta repetida (respuesta perdida, doble toque), ANTES de revisar si el turno sigue abierto y es de quien
    // vende (24-12, revisor frío: si el turno se cerró tras un cobro incierto, el reintento recibía 400 y la caja armaba
    // otra clave aunque la orden ya existía): se contesta con la de la primera vez ANTES de apartar y de
    // pedir el PIN. Antes se apartaba primero y el reintento recibía «lugar ocupado» (con `holdIds`, «apartados vencidos»;
    // con `quantity`, apartaba de nuevo y dejaba un apartado huérfano). La cola sin señal no espera: ya revisó su llave.
    if (saleSession.status !== 'ACTIVE' && !opts.allowClosedSession) {
      await this.rechazarEnFirme(porRechazar, 'El turno se cerró antes de registrarla', enEfectivo);
      throw new BadRequestException('El turno está cerrado. Abre uno nuevo para vender.');
    }
    if (opts.actorId && saleSession.cashierId !== opts.actorId) {
      await this.rechazarEnFirme(porRechazar, 'La intentó registrar otro cajero', enEfectivo);
      throw new ForbiddenException('Ese turno es de otro cajero.');
    }
    data = { ...data, cashierId: saleSession.cashierId };
    // Con la venta anotada la terminal ya cobró y las anteriores se aclararon en el ensayo: aquí solo se registra.
    if (!anotada && !opts.sinRed) {
      await aclararAnteriores(
        this.prisma,
        { organizationId: saleOrgId, terminalId, sessionId, cashierId: saleSession.cashierId },
        clavesAnteriores(data.ventasSinRespuesta, clientSaleId)
      );
    }
    if (porRechazar?.limiteRegistro && porRechazar.limiteRegistro.getTime() < Date.now()) {
      await this.rechazarEnFirme(porRechazar, 'Pasó el tiempo del apartado', enEfectivo);
    }

    if (isComp) {
      const terminal = await this.prisma.posTerminal.findUnique({ where: { id: terminalId } });
      if (!terminal) throw new BadRequestException('Terminal not found');
      await this.assertManagerPin(terminal.organizationId, data.managerPin);
    }

    const { paymentParts, mixed, cashPart, cardPart, primaryMethod } = this.formaDePago(
      data,
      isComp,
      opts.sinRed
    );
    // Solo el ensayo puede ir sin repartir: cobrado así saldría con precio de tarjeta y guardado como efectivo, y el
    // corte lo esperaría todo en el cajón. Antes de apartar o crear nada.
    if (mixed && !paymentParts.length) {
      throw new BadRequestException({
        code: 'PAYMENT_PARTS_REQUIRED',
        message: 'Falta cuánto va en efectivo y cuánto con tarjeta. No se hizo la venta.',
      });
    }
    const ensayado = opts.sinRed ? {} : totalEnsayadoDe(data);

    let holds: { holds: { id: string }[]; expiresAt: Date };
    let reapartados: string[] = [];
    try {
      // Cobrada y con el apartado vencido, antes del límite: el servidor vuelve a apartar los MISMOS lugares.
      if (porRechazar?.estado === 'SIN_REGISTRAR' && data.holdIds?.length) {
        const otra = await this.reapartarASolas(
          saleOrgId,
          porRechazar.clientSaleId,
          { eventId: data.eventId, offerId: data.offerId, holdIds: data.holdIds },
          { cashierId: saleSession.cashierId, sessionId }
        );
        reapartados = otra.nuevos;
        data = { ...data, holdIds: otra.holdIds };
      }
      if (data.holdIds?.length) {
        const existing = await this.apartadosDeLaVenta(
          data,
          { cashierId: saleSession.cashierId, sessionId },
          saleOrgId
        );
        holds = { holds: existing, expiresAt: existing[0]?.expiresAt ?? new Date() };
      } else if (opts.butacas?.length) {
        const pedido = {
          eventId: data.eventId,
          offerId: data.offerId,
          sessionId,
          channel: SalesChannel.TAQUILLA,
          cashierId: data.cashierId,
        };
        // Se apartan todas o ninguna: si otro las tiene, la venta toma la cantidad donde haya lugar.
        holds = await this.inventory
          .createHold({ ...pedido, seatIds: opts.butacas })
          .catch(() => this.inventory.createHold({ ...pedido, quantity: data.quantity ?? 1 }));
      } else if (data.seatIds?.length) {
        holds = await this.inventory.createHold({
          eventId: data.eventId,
          offerId: data.offerId,
          seatIds: data.seatIds,
          sessionId,
          channel: SalesChannel.TAQUILLA,
          cashierId: data.cashierId,
        });
      } else {
        const qty = data.quantity ?? 1;
        holds = await this.inventory.createHold({
          eventId: data.eventId,
          offerId: data.offerId,
          quantity: qty,
          sessionId,
          channel: SalesChannel.TAQUILLA,
          cashierId: data.cashierId,
        });
      }
    } catch (e) {
      // Dos peticiones a la vez con la misma llave: la que perdió el apartado (lugar ocupado, apartados ya tomados) no
      // contesta «ocupado»; espera a que la ganadora cree su orden y contesta con esa venta (o ORDER_PENDING). Sin
      // orden para esa llave, el error es el de siempre.
      if (clientSaleId && e instanceof HttpException) {
        const again = await this.checkoutReplay(saleOrgId, clientSaleId, {
          waitForCreate: waitForTwin && e instanceof ConflictException,
          waitForPending: waitForTwin,
        });
        if (again) return again;
      }
      await Promise.allSettled(reapartados.map((id) => this.inventory.releaseHold(id)));
      // Solo lo vendido es definitivo: apartado por otro o pagándose es pasajero y se reintenta con la misma venta.
      if (
        porRechazar &&
        e instanceof HttpException &&
        e.getStatus() < 500 &&
        (await this.lugarPerdido(data, porRechazar))
      ) {
        await this.rechazarEnFirme(porRechazar, 'Ya no estaban libres los mismos lugares', enEfectivo);
      }
      throw e;
    }

    const { buyerName, buyerEmail } = compradorDeLaVenta(data, terminalId, isComp);

    const idempotencyKey = data.clientSaleId || `pos-${sessionId}-${data.eventId}-${Date.now()}`;

    const createdHere = reapartados.length > 0 || !data.holdIds?.length;
    let order: Awaited<ReturnType<OrdersService['createOrder']>> | undefined;
    try {
      order = await this.orders.createOrder({
        eventId: data.eventId,
        offerId: data.offerId,
        holdIds: holds.holds.map((h) => h.id),
        // Mismas reglas que la web (common/buyer-types.ts): zona, máximo y «con un general».
        buyerTypes: tiposDeLaVenta(data),
        buyerName,
        buyerEmail,
        buyerPhone: data.buyerPhone,
        paymentMethod: isComp ? 'COMP' : primaryMethod === 'COMP' ? 'CASH' : primaryMethod,
        promotionCode: data.discountCode,
        channel: SalesChannel.TAQUILLA,
        cashierId: data.cashierId,
        idempotencyKey,
        isComp,
        compReason: data.compReason,
        // Lo que el cajero confirmó en pantalla: si el total real lo supera, 409 ORDER_TOTAL_CHANGED (ver order-total.ts).
        ...(data.expectedTotal != null && Number.isFinite(Number(data.expectedTotal))
          ? { expectedTotal: Number(data.expectedTotal) }
          : {}),
        posOps: {
          clientSaleId: data.clientSaleId,
          // Cobro de caja de esta versión: deshecho o fallido, sigue debiendo (ver dinero-de-venta.ts).
          cobroDeCaja: true,
          ...(data.registraDevoluciones === true ? { registraDevoluciones: true } : {}),
          // La orden nueva de un cambio: lo dice el servidor (ver esCambioDeBoletos), nunca la pantalla.
          ...(opts.exchangeOf ? { exchangeOf: opts.exchangeOf } : {}),
          terminalId,
          sessionId,
          seatIds: data.seatIds,
          discountPercent: data.discountPercent,
          ...(paymentParts.length ? { paymentParts } : {}),
          ...(mixed ? { mixed: true } : {}),
          ...(data.cashReceived != null && Number.isFinite(Number(data.cashReceived))
            ? { cashReceived: Number(data.cashReceived) }
            : {}),
          ...(data.changeGiven != null && Number.isFinite(Number(data.changeGiven))
            ? { changeGiven: Number(data.changeGiven) }
            : {}),
          ...(cashPart > 0 || cardPart > 0 ? { cashPart, cardPart } : {}),
        },
        ...ensayado,
      });
    } catch (e) {
      // La otra petición con la misma llave ya hizo la venta (la orden existe, o los apartados ya son de su orden): esa
      // venta es la respuesta, y lo que apartó ESTA petición sobra. Sin orden para la llave, el error es el de siempre.
      const totalChanged =
        (e as { getResponse?: () => { code?: string } })?.getResponse?.()?.code ===
        'ORDER_TOTAL_CHANGED';
      if (totalChanged && porRechazar?.estado === 'SIN_REGISTRAR') {
        await this.dropNewHolds(holds, createdHere);
        await this.rechazarEnFirme(porRechazar, 'El total cambió: la terminal cobró otra cifra', enEfectivo);
      }
      if (clientSaleId && e instanceof HttpException && !totalChanged) {
        let again: Awaited<ReturnType<TaquillaPosService['checkoutReplay']>> = null;
        try {
          again = await this.checkoutReplay(saleOrgId, clientSaleId, {
            waitForCreate: false,
            waitForPending: waitForTwin,
          });
        } catch (problem) {
          await this.dropNewHolds(holds, createdHere);
          throw problem;
        }
        if (again) {
          await this.dropNewHolds(holds, createdHere);
          return again;
        }
      }
      return await this.rethrowReleasingNewHolds(e, holds, createdHere);
    }
    if (!order) throw new BadRequestException('No se pudo crear la orden');

    // `createOrder` devuelve la venta de siempre cuando la llave ya existe (la otra petición ganó la carrera por un
    // instante). Lo apartado aquí no es de esa orden: se suelta y se contesta con ella, sin repetir ajustes ni efectos.
    if (clientSaleId && createdHere) {
      const claimed = await this.prisma.seatHold.count({
        where: { id: { in: holds.holds.map((h) => h.id) }, orderId: order.id },
      });
      if (claimed === 0) {
        await this.dropNewHolds(holds, createdHere);
        const again = await this.checkoutReplay(saleOrgId, clientSaleId, {
          waitForCreate: false,
          waitForPending: waitForTwin,
        });
        if (again) return again;
      }
    }

    // Las partes del cobro deben cuadrar con el total real (corte Z).
    if (!isComp && paymentParts.length > 0) {
      const total = roundMoney2(Number(order.totalAmount));
      const partsSum = roundMoney2(paymentParts.reduce((s, p) => s + p.amount, 0));
      if (Math.abs(partsSum - total) > 0.009) {
        if (paymentParts.length >= 2) {
          // 19-12-2026: la terminal bancaria ya cobró la parte con tarjeta cuando llega
          // esta venta. Rechazarla dejaba el cargo hecho y sin boletos. Si la tarjeta no
          // pasa del total, la diferencia se ajusta en el efectivo (la pantalla la muestra
          // con `cashDue`); solo si la tarjeta cobró de más se anula y se avisa.
          const cardTotal = roundMoney2(
            paymentParts.filter((p) => p.method === 'CARD').reduce((sum, p) => sum + p.amount, 0)
          );
          if (cardTotal > total + 0.009) {
            // Una sola vía: a la caja que registra lo que devuelve le queda la deuda; a las demás se les pide cancelar
            // en la terminal y no queda deuda. La cola sin red no tiene a quién pedírselo: queda la deuda.
            const registra = data.registraDevoluciones === true;
            const cancela = !registra && !opts.sinRed;
            await this.abortFreshPosSale(order.id, {
              organizationId: saleOrgId,
              clientSaleId,
              tarjeta: cardTotal,
              efectivo: roundMoney2(partsSum - cardTotal),
              cancela,
            });
            const dicho =
              `la tarjeta cobró $${cardTotal.toFixed(2)} ` + `y la venta es de $${total.toFixed(2)}.`;
            if (registra) {
              throw new ConflictException({
                statusCode: 409,
                code: 'VENTA_POR_DEVOLVER',
                message: `La venta no quedó: ${dicho} Devuelve lo cobrado y registra la devolución.`,
                refundAmount: roundMoney2(partsSum),
                paymentMethod: partsSum - cardTotal > 0.009 ? 'MIXED' : 'CARD',
                currency: String((order as { currency?: unknown }).currency ?? 'MXN'),
                publicId: order.publicId,
              });
            }
            throw new BadRequestException(
              `Las partes del pago no suman el total cobrado: ${dicho} ` +
                (cancela ? 'Cancela ese cobro en la terminal.' : 'Queda por devolver.')
            );
          }
          const cashNeeded = roundMoney2(total - cardTotal);
          const adjusted = paymentParts
            .filter((p) => p.method === 'CARD')
            .concat(cashNeeded > 0 ? [{ method: 'CASH' as const, amount: cashNeeded }] : []);
          paymentParts.splice(0, paymentParts.length, ...adjusted);
        } else {
          paymentParts[0] = { ...paymentParts[0], amount: total };
        }
        const prev = ((order as { posOps?: Record<string, unknown> }).posOps || {}) as Record<
          string,
          unknown
        >;
        const cashP = paymentParts.find((p) => p.method === 'CASH')?.amount ?? 0;
        const cardP = paymentParts.find((p) => p.method === 'CARD')?.amount ?? 0;
        await this.prisma.order.update({
          where: { id: order.id },
          data: {
            posOps: {
              ...prev,
              paymentParts,
              cashPart: cashP,
              cardPart: cardP,
              partsAdjustedFrom: partsSum,
            },
          } as never,
        });
      }
    }

    // El cambio lo calcula el servidor con el total real: la pantalla lo calculaba sobre su
    // cotización, y si esa traía cargos de otro canal el cajero entregaba de menos.
    let changeGiven: number | undefined;
    const cashReceived =
      data.cashReceived != null && Number.isFinite(Number(data.cashReceived))
        ? roundMoney2(Number(data.cashReceived))
        : undefined;
    if (!isComp && cashReceived != null && (primaryMethod === 'CASH' || cashPart > 0)) {
      const total = roundMoney2(Number(order.totalAmount));
      const cardShare = mixed ? (paymentParts.find((p) => p.method === 'CARD')?.amount ?? 0) : 0;
      const cashDue = roundMoney2(Math.max(0, total - cardShare));
      changeGiven = roundMoney2(Math.max(0, cashReceived - cashDue));
      const clientChange =
        data.changeGiven != null && Number.isFinite(Number(data.changeGiven))
          ? roundMoney2(Number(data.changeGiven))
          : undefined;
      if (clientChange !== changeGiven) {
        const prev = ((order as { posOps?: Record<string, unknown> }).posOps || {}) as Record<
          string,
          unknown
        >;
        await this.prisma.order.update({
          where: { id: order.id },
          data: {
            posOps: {
              ...prev,
              ...(paymentParts.length
                ? {
                    paymentParts,
                    cashPart: paymentParts.find((p) => p.method === 'CASH')?.amount ?? 0,
                    cardPart: paymentParts.find((p) => p.method === 'CARD')?.amount ?? 0,
                  }
                : {}),
              cashReceived,
              changeGiven,
              ...(clientChange != null ? { changeGivenClient: clientChange } : {}),
            },
          } as never,
        });
      }
    }

    const processingTime = (Date.now() - startTime) / 1000;
    this.logger.log(`POS checkout ${processingTime.toFixed(2)}s → ${order.publicId}`);

    // Enlace para mandarle la compra al cliente por WhatsApp o correo. Solo el token de la
    // orden: el `deviceToken` NO sale de aquí, así que el QR sigue pidiendo el código del correo.
    const accessToken = (order as { accessToken?: string }).accessToken ?? null;
    return {
      orderId: order.id,
      publicId: order.publicId,
      /** `{WEB_URL}/orders/{publicId}?t=…`; null si fue una repetición (pedir `orders/:id/share-link`). */
      shareUrl: accessToken ? orderShareUrl(order.publicId, accessToken) : null,
      total: Number(order.totalAmount),
      subtotal: Number(order.subtotal),
      fees: Number(order.fees),
      taxes: Number(order.taxAmount),
      quantity: data.seatIds?.length ?? data.quantity ?? holds.holds.length,
      processingTime: `${processingTime.toFixed(2)}s`,
      paymentMethod: isComp ? 'COMP' : mixed ? 'MIXED' : primaryMethod,
      paymentParts: paymentParts.length ? paymentParts : undefined,
      // Lo que el cajero debe tener en efectivo (total menos tarjeta), ya con el total real.
      cashDue: isComp
        ? 0
        : roundMoney2(
            Math.max(
              0,
              Number(order.totalAmount) -
                paymentParts
                  .filter((p) => p.method === 'CARD')
                  .reduce((sum, p) => sum + p.amount, 0)
            )
          ),
      cashReceived: data.cashReceived,
      changeGiven,
      status: order.status,
      holdExpiresAt: holds.expiresAt,
      isComp,
    };
  }

  /** Partes del cobro y con qué método entra la orden (la mixta va como efectivo para el corte). */
  /**
   * La MISMA regla para ensayar y para cobrar:
   * - si vienen partes, mandan las partes: mixto solo si dos llevan dinero; con una sola, se cobra en su forma;
   * - sin partes, `mixed: true` (el ensayo antes de repartir) es mixto.
   */
  private formaDePago(
    data: {
      paymentMethod: 'CASH' | 'CARD' | 'CHECK' | 'COMP';
      paymentParts?: Array<{ method: 'CASH' | 'CARD' | 'COMP'; amount: number }>;
      mixed?: boolean;
    },
    isComp: boolean,
    /** La cola sin red: las partes tal cual y `paymentMethod` manda, como antes del ensayo. */
    sinRed = false
  ) {
    const redondeadas = (data.paymentParts ?? [])
      .map((p) => ({
        method: p.method,
        amount: Math.round((Number(p.amount) + Number.EPSILON) * 100) / 100,
      }))
      .filter((p) => Number.isFinite(p.amount) && p.amount > 0);
    // Una parte por forma: [efectivo 100, efectivo 350] es un pago en efectivo, no un mixto.
    const paymentParts = sinRed ? redondeadas : unaPorForma(redondeadas);
    const formas = paymentParts.filter((p) => p.method !== 'COMP');
    const mixed =
      !isComp &&
      (sinRed
        ? formas.length >= 2
        : paymentParts.length
          ? isMixedPayment(paymentParts)
          : data.mixed === true);
    const unica = !sinRed && formas.length === 1 ? formas[0].method : undefined;
    const pedida = unica === 'CASH' || unica === 'CARD' ? unica : data.paymentMethod;
    // El enum de Order no tiene MIXED: si hay efectivo en el mixto usamos CASH
    // (caja); si solo tarjeta, CARD. Las partes reales viven en posOps.
    const cashPart = paymentParts.find((p) => p.method === 'CASH')?.amount ?? 0;
    const cardPart = paymentParts.find((p) => p.method === 'CARD')?.amount ?? 0;
    const primaryMethod: 'CASH' | 'CARD' | 'COMP' = isComp
      ? 'COMP'
      : mixed
        ? cashPart > 0 || !paymentParts.length
          ? 'CASH'
          : 'CARD'
        : pedida === 'CHECK'
          ? 'CASH'
          : pedida;

    return { paymentParts, mixed, cashPart, cardPart, primaryMethod };
  }

  /** Los apartados que manda la caja: vivos, suyos y los de esta venta (misma función, zona, cantidad y butacas). */
  private async apartadosDeLaVenta(
    data: {
      eventId: string;
      offerId: string;
      holdIds?: string[];
      seatIds?: string[];
      quantity?: number;
    },
    venta: { cashierId: string; sessionId: string },
    organizationId: string
  ) {
    const noSeVende = (que: string) =>
      new BadRequestException({
        code: 'HOLDS_MISMATCH',
        message: `${que}. No se hizo la venta: quita los lugares y vuelve a apartarlos.`,
      });
    if (new Set(data.holdIds).size !== data.holdIds.length) {
      throw noSeVende('La venta repite un lugar apartado');
    }
    const existing = await this.prisma.seatHold.findMany({
      where: { id: { in: data.holdIds }, status: 'ACTIVE', event: { organizationId } },
    });
    if (existing.length !== data.holdIds.length) {
      // De otra organización (o inventado) se contesta como lo que no existe; vencido o soltado, como siempre.
      const deAqui = await this.prisma.seatHold.findMany({
        where: { id: { in: data.holdIds }, event: { organizationId } },
        select: { id: true, status: true, orderId: true, cashierId: true, sessionId: true },
      });
      if (deAqui.length !== data.holdIds.length) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'HOLD_NOT_FOUND',
          message: 'Apartado no encontrado',
        });
      }
      await siYaSeVendieron(
        this.prisma,
        deAqui.filter((h) => puedeCobrarEste(venta, h))
      );
      throw new BadRequestException('Some holds expired or missing');
    }
    if (!existing.every((h) => puedeCobrarEste(venta, h))) {
      throw new ForbiddenException(
        'Ese apartado es de otra caja o de otro turno: que lo suelte quien lo apartó y vuelve a apartarlo.'
      );
    }
    // Se vende lo apartado: si la pantalla dice otra función, otra zona, otra cantidad u otras butacas, se cobraría una
    // cosa y saldría otra (la orden toma la zona y el precio del apartado, no los de la pantalla).
    const deOtro = existing.some((h) => h.eventId !== data.eventId || h.offerId !== data.offerId);
    const butacas = new Set(existing.map((h) => h.seatId));
    const pedidas = [...new Set(data.seatIds ?? [])];
    const cantidad = pedidas.length || (data.quantity == null ? null : Number(data.quantity));
    if (deOtro || cantidad !== existing.length || pedidas.some((id) => !butacas.has(id))) {
      throw noSeVende(
        deOtro
          ? 'Los lugares apartados son de otra zona o de otra función'
          : cantidad == null
            ? 'La venta no dice cuántos lugares son'
            : `Los lugares apartados (${existing.length}) no son los de la venta (${cantidad})`
      );
    }
    return existing;
  }

  /**
   * Lo que se cobraría por esta venta, sin crear nada (ni orden, ni pago, ni apartado, ni bitácora, ni comprador): la
   * caja lo pide antes de tocar la terminal y lo manda de vuelta como `totalEnsayado` al cobrar. Usa la misma
   * preparación que `createOrder`, con la cotización guardada del apartado y su tope.
   */
  async ensayarCobro(
    terminalId: string,
    sessionId: string,
    data: {
      eventId: string;
      offerId: string;
      holdIds?: string[];
      seatIds?: string[];
      quantity?: number;
      paymentMethod: 'CASH' | 'CARD' | 'CHECK' | 'COMP';
      paymentParts?: Array<{ method: 'CASH' | 'CARD' | 'COMP'; amount: number }>;
      mixed?: boolean;
      discountCode?: string;
      buyerTypes?: Array<{ buyerTypeId: string; quantity: number }>;
      buyerName?: string;
      buyerEmail?: string;
      isComp?: boolean;
      clientSaleId?: string;
      ventasSinRespuesta?: string[];
    },
    organizationId?: string,
    actorId?: string
  ) {
    const orgId = await this.assertSaleScope(terminalId, data.eventId, organizationId);
    const turno = await this.prisma.posCashierSession.findUnique({
      where: { id: String(sessionId ?? '') },
      select: { terminalId: true, cashierId: true, status: true },
    });
    if (!turno || turno.terminalId !== terminalId) {
      throw new BadRequestException('Abre tu turno en esta terminal antes de vender.');
    }
    if (turno.status !== 'ACTIVE') {
      throw new BadRequestException('El turno está cerrado. Abre uno nuevo para vender.');
    }
    if (actorId && turno.cashierId !== actorId) {
      throw new ForbiddenException('Ese turno es de otro cajero.');
    }
    if (data.isComp || data.paymentMethod === 'COMP') {
      throw new BadRequestException('Las cortesías no pasan por la terminal.');
    }
    if (!data.holdIds?.length) {
      throw new BadRequestException({
        code: 'HOLDS_REQUIRED',
        message: 'Aparta los lugares antes de calcular el cobro.',
      });
    }
    // Antes de tocar la terminal: si una venta anterior sí quedó, no se cobra otra.
    await aclararAnteriores(
      this.prisma,
      { organizationId: orgId, terminalId, sessionId, cashierId: turno.cashierId },
      clavesAnteriores(data.ventasSinRespuesta, data.clientSaleId?.trim())
    );
    const { paymentParts, mixed, primaryMethod } = this.formaDePago(data, false);
    const apartados = await this.apartadosDeLaVenta(
      data,
      { cashierId: turno.cashierId, sessionId },
      orgId
    );
    const { buyerName, buyerEmail } = compradorDeLaVenta(data, terminalId, false);
    const cuenta = await this.orders.ensayarOrden({
      eventId: data.eventId,
      offerId: data.offerId,
      holdIds: apartados.map((h) => h.id),
      buyerTypes: tiposDeLaVenta(data),
      buyerName,
      buyerEmail,
      paymentMethod: primaryMethod,
      promotionCode: data.discountCode,
      channel: SalesChannel.TAQUILLA,
      cashierId: turno.cashierId,
      ...(mixed ? { posOps: { mixed: true } } : {}),
    });
    const sumar = (partes: typeof paymentParts) =>
      partes.reduce((n, p) => n + centavos(p.amount), 0);
    const tarjeta = sumar(paymentParts.filter((p) => p.method === 'CARD'));
    const partes = paymentParts.length ? sumar(paymentParts) : null;
    const total = centavos(cuenta.total);
    return {
      ...cuenta,
      /** Precio con el que se cotizó: con precio por forma de pago, la mixta paga el de tarjeta. */
      pricedAs: mixed && methodPricesEnabled() ? ('CARD' as const) : primaryMethod,
      partsSum: partes === null ? null : partes / 100,
      /** En mixto ya repartido, ni un centavo de más ni de menos antes de tocar la terminal. */
      partsMatch: !mixed || partes === null || partes === total,
      /** Lo que va en efectivo; 0 en un mixto que todavía no se reparte (la caja web lo recibe como número). */
      cashDue: mixed
        ? partes === null
          ? 0
          : Math.max(0, total - tarjeta) / 100
        : primaryMethod === 'CASH'
          ? cuenta.total
          : 0,
    };
  }

  async createPosHold(data: {
    terminalId: string;
    sessionId: string;
    eventId: string;
    offerId?: string;
    seatIds?: string[];
    quantity?: number;
    cashierId?: string;
    organizationId?: string;
    heredaDe?: unknown;
  }) {
    await this.assertSaleScope(data.terminalId, data.eventId, data.organizationId);
    const heredaDe = Array.isArray(data.heredaDe)
      ? data.heredaDe.filter((id): id is string => typeof id === 'string' && !!id).slice(0, 100)
      : undefined;
    const result = await this.inventory.createHold({
      eventId: data.eventId,
      offerId: data.offerId,
      seatIds: data.seatIds,
      quantity: data.quantity,
      sessionId: data.sessionId,
      channel: SalesChannel.TAQUILLA,
      cashierId: data.cashierId,
      heredaDe,
    });
    // Las butacas que el servidor apartó (también en venta por cantidad): la caja las congela con la venta para que,
    // si el apartado vence, nunca se registre con otras.
    return {
      holdIds: result.holds.map((h) => h.id),
      seatIds: result.holds.map((h) => h.seatId).filter((id): id is string => !!id),
      expiresAt: result.expiresAt,
      ttlSeconds: Math.max(0, Math.floor((+result.expiresAt - Date.now()) / 1000)),
    };
  }

  async releaseHolds(
    holdIds: string[],
    organizationId: string | undefined,
    operator: { userId: string; role?: string },
    reason?: string
  ) {
    // Con motivo escrito (el plano de apartados) valen los permisos del personal. Sin motivo es la caja quitando lugares
    // de su venta en curso: solo lo que apartó ella en un turno abierto, y la bitácora lo anota así.
    const escrito = typeof reason === 'string' ? reason.trim() : reason;
    const motivo = escrito ? motivoObligatorio(escrito) : MOTIVO_VENTA;
    if (!Array.isArray(holdIds) || holdIds.length > 200) {
      throw new BadRequestException('Manda de 1 a 200 apartados');
    }
    const soloDeLaVenta = escrito
      ? undefined
      : {
          cashierId: operator.userId,
          sessionIds: (
            await this.prisma.posCashierSession.findMany({
              where: { cashierId: operator.userId, status: 'ACTIVE' },
              select: { id: true },
            })
          ).map((turno) => turno.id),
        };
    // Todo o nada (400/409/403/404 con los lugares que lo impiden). Una caja solo suelta lo que apartó ella; un apartado de
    // otra organización cuenta como inexistente, y sin organización solo pasa SUPER_ADMIN.
    const { released } = await this.inventory.releaseHoldsAsStaff(
      holdIds,
      {
        staff: true,
        staffRole: operator.role,
        staffOrganizationId: organizationId,
        userId: operator.userId,
      },
      { organizationId, soloDeLaVenta, bitacora: { action: 'POS_HOLDS_RELEASE', reason: motivo } }
    );
    return { released };
  }

  /** @deprecated Prefer checkout which completes CASH/CARD in one step */
  async processPayment(
    orderId: string,
    data: {
      method: 'CASH' | 'CARD' | 'CHECK';
      amount: number;
      cardDetails?: { lastFour: string; brand: string };
    }
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new BadRequestException('Order not found');
    return {
      paymentId: order.paymentId,
      status: order.status,
      amount: data.amount,
      legacy: true,
      note: 'Use POST /taquilla/checkout — payment is captured during order creation',
    };
  }

  /**
   * «Enviar por correo» desde la caja: reenvía los boletos al correo guardado de la venta. Mismas reglas que el enlace
   * (organización, venta cobrada, el gerente de recinto solo las suyas) y además un correo real.
   */
  async sendTickets(
    orderId: string,
    organizationId?: string,
    actorId?: string,
    soloDeCajero?: string
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, organizationId: true, status: true, cashierId: true, buyerEmail: true },
    });
    if (!order || (organizationId && order.organizationId !== organizationId)) {
      throw new BadRequestException('Order not found');
    }
    if (soloDeCajero && order.cashierId !== soloDeCajero) {
      throw new BadRequestException('Order not found');
    }
    if (order.status !== 'COMPLETED') {
      throw new BadRequestException('Solo se envía una venta cobrada.');
    }
    if (!isRealBuyerEmail(order.buyerEmail)) {
      throw new BadRequestException('Primero escribe el correo del comprador.');
    }
    if (!this.selfService) throw new Error('BuyerSelfServiceService no disponible');
    const r = await this.selfService.resendTicketsAsStaff(order.id);
    this.logger.log(
      `POS envío de boletos por correo, orden ${order.id} (por ${actorId ?? 'desconocido'})`
    );
    return { orderId: order.id, sentTo: r.sentTo };
  }

  /** Enlace firmado de la compra para WhatsApp o copiar; no cambia el enlace del correo del comprador. */
  async shareLink(
    orderId: string,
    organizationId?: string,
    actorId?: string,
    /** Con valor, solo la venta que cobró esa persona: la página del enlace enseña al comprador. */
    soloDeCajero?: string
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        organizationId: true,
        status: true,
        channel: true,
        cashierId: true,
        buyerEmail: true,
      },
    });
    if (!order || (organizationId && order.organizationId !== organizationId)) {
      throw new BadRequestException('Order not found');
    }
    if (soloDeCajero && order.cashierId !== soloDeCajero) {
      throw new BadRequestException('Order not found');
    }
    if (order.status !== 'COMPLETED') {
      throw new BadRequestException('Solo se comparte una venta cobrada.');
    }
    // Firmado y aparte: no rota el token del comprador (su enlace del correo sigue abriendo).
    const link = await this.orders.mintStaffShareLink(order.id);
    this.logger.log(`POS enlace nuevo de la orden ${order.id} (por ${actorId ?? 'desconocido'})`);
    // El enlace solo enseña la compra: para abrir los boletos (QR, PDF, cartera) pide el código que llega al correo
    // (regla de Adam, 19-12-2026). Sin correo real, la caja lo pide ahí mismo u ofrece imprimir.
    return {
      orderId: order.id,
      shareUrl: link.shareUrl,
      necesitaCorreo: !isRealBuyerEmail(order.buyerEmail),
    };
  }

  /**
   * Pone o corrige el correo (y nombre o teléfono) del comprador de una venta de taquilla ya
   * cobrada, para que le llegue el código de 6 dígitos del QR. Misma organización, auditado
   * con el valor anterior. No toca boletos ni dinero.
   */
  async updateBuyer(
    orderId: string,
    data: { email?: string; name?: string; phone?: string },
    organizationId?: string,
    actorId?: string,
    /** Con valor, solo se toca la venta que cobró esa persona; otra contesta igual que una que no existe. */
    soloDeCajero?: string,
    /** Con valor, quien lo pide es ADMIN o SUPER_ADMIN: puede cambiar un correo real por otro (queda su id). */
    administrador?: { userId: string; role: string }
  ) {
    const email = String(data?.email ?? '')
      .trim()
      .toLowerCase();
    if (!isRealBuyerEmail(email) || email.length > 255) {
      throw new BadRequestException('Escribe un correo válido.');
    }
    const name = data?.name === undefined ? undefined : String(data.name).trim().slice(0, 120);
    let phone: string | null | undefined;
    if (data?.phone !== undefined) {
      const digits = String(data.phone).replace(/\D/g, '');
      if (digits && digits.length < 10)
        throw new BadRequestException('El teléfono va a 10 dígitos.');
      phone = digits ? `+52${digits.slice(-10)}` : null;
    }
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        publicId: true,
        organizationId: true,
        status: true,
        channel: true,
        cashierId: true,
        buyerEmail: true,
        buyerName: true,
        buyerPhone: true,
      },
    });
    if (!order || (organizationId && order.organizationId !== organizationId)) {
      throw new NotFoundException('Order not found');
    }
    if (soloDeCajero && order.cashierId !== soloDeCajero) {
      throw new NotFoundException('Order not found');
    }
    if (order.channel !== SalesChannel.TAQUILLA && order.channel !== SalesChannel.COURTESY) {
      throw new BadRequestException('Solo se corrigen ventas de taquilla.');
    }
    if (order.status !== 'COMPLETED') {
      throw new BadRequestException('Solo se corrige una venta cobrada.');
    }
    // Un correo real ya recibió los boletos (PDF con sus códigos), así que cambiarlo por otro desde la caja sería una
    // forma de quedarse con ellos: solo un administrador, y sin mover boletos. Corregirlo al momento desde la caja
    // necesita antes cambiar las claves de los boletos (pendiente). Poner el mismo correo (nombre o teléfono) sí.
    const teniaCorreoReal = isRealBuyerEmail(order.buyerEmail);
    const cambiaCorreo = !sameEmail(order.buyerEmail, email);
    let via: 'relleno' | 'administrador' | 'mismo-correo' = 'mismo-correo';
    if (!teniaCorreoReal) via = 'relleno';
    else if (cambiaCorreo) {
      if (!administrador) {
        throw new ForbiddenException(
          'Esta venta ya tiene correo. Para cambiarlo, pídeselo a un administrador.'
        );
      }
      via = 'administrador';
    }
    // Solo desde el correo de relleno (que nunca recibió nada) los boletos pasan al correo nuevo; los usados o
    // transferidos no se tocan. Sin esto, el enlace y el QR decían que los boletos eran de otra persona.
    let boletosMovidos = 0;
    const updated = await this.prisma.$transaction(async (tx) => {
      // Solo si el correo sigue siendo el que se revisó: dos cambios a la vez no se pisan.
      const escrito = await tx.order.updateMany({
        where: { id: order.id, buyerEmail: order.buyerEmail },
        data: {
          buyerEmail: email,
          ...(name ? { buyerName: name } : {}),
          ...(phone !== undefined ? { buyerPhone: phone } : {}),
        },
      });
      if (escrito.count !== 1) {
        throw new ConflictException('El correo de esta venta acaba de cambiar. Vuelve a abrirla.');
      }
      const o = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: { id: true, publicId: true, buyerEmail: true, buyerName: true, buyerPhone: true },
      });
      if (via === 'relleno') {
        const movidos = await tx.ticket.updateMany({
          where: {
            orderItem: { orderId: order.id },
            buyerEmail: order.buyerEmail,
            status: 'SOLD',
            checkedInAt: null,
            usedAt: null,
          },
          data: { buyerEmail: email, ...(name ? { buyerName: name } : {}) },
        });
        boletosMovidos = movidos?.count ?? 0;
      }
      // En la misma transacción: sin auditoría no hay cambio.
      await tx.auditEvent.create({
        data: {
          action: 'pos.order_buyer_updated',
          entityType: 'Order',
          entityId: order.id,
          organizationId: order.organizationId,
          userId: actorId,
          metadata: {
            before: { email: order.buyerEmail, name: order.buyerName, phone: order.buyerPhone },
            after: { email: o.buyerEmail, name: o.buyerName, phone: o.buyerPhone },
            via,
            boletosMovidos,
            ...(administrador ? { hechoPor: administrador } : {}),
          },
        },
      });
      return o;
    });
    // El código que se mandó al correo anterior ya no abre nada.
    if (cambiaCorreo) await this.device?.olvidarCodigo(order.id);
    return {
      orderId: updated.id,
      publicId: updated.publicId,
      buyerEmail: updated.buyerEmail,
      buyerName: updated.buyerName,
      buyerPhone: updated.buyerPhone,
    };
  }

  async generateReceipt(orderId: string, terminalId: string, organizationId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        event: true,
        items: { include: { tickets: true } },
      },
    });
    if (!order || (organizationId && order.organizationId !== organizationId)) {
      throw new BadRequestException('Order not found');
    }
    const ops = ((order as { posOps?: Record<string, unknown> }).posOps ?? {}) as {
      isComp?: boolean;
      mixed?: boolean;
      paymentParts?: Array<{ method: string; amount: number }>;
      cashReceived?: number;
      changeGiven?: number;
    };
    const isComp = Boolean(ops.isComp);
    const mixed = Boolean(ops.mixed) || (ops.paymentParts?.length ?? 0) >= 2;

    return {
      receiptNumber: `RCP-${order.publicId}`,
      orderId: order.id,
      publicId: order.publicId,
      // Hora de la VENTA, no de la consulta: una reimpresión decía la hora en
      // que se reimprimió como si fuera la de la compra.
      timestamp: (order.completedAt ?? order.createdAt).toISOString(),
      // Zona en que se imprime esa hora: la del evento (taquilla en Cancún = hora de Cancún).
      timezone: eventTimeZone({ timezone: order.event.timezone }),
      terminalId,
      eventName: order.event.title,
      quantity: order.items.reduce((s, i) => s + i.quantity, 0),
      subtotal: Number(order.subtotal),
      fees: Number(order.fees),
      taxes: Number(order.taxAmount),
      total: Number(order.totalAmount),
      // La cortesía se guarda como CASH a $0 (el enum no tiene COMP); el
      // ticket debe decir cortesía, no efectivo. Mixto = partes en posOps.
      paymentMethod: isComp ? 'COMP' : mixed ? 'MIXED' : order.paymentMethod,
      paymentParts: Array.isArray(ops.paymentParts) ? ops.paymentParts : undefined,
      cashReceived: ops.cashReceived,
      changeGiven: ops.changeGiven,
      ticketCodes: order.items.flatMap((item) =>
        item.tickets.map((t) => ({
          barcode: t.code,
          // El tipo de comprador va impreso: el portero lo revisa contra la credencial.
          seatInfo:
            ([t.section, t.row, t.seatNumber].filter(Boolean).join('-') || 'GA') +
            (item.buyerTypeName ? ` · ${item.buyerTypeName}` : ''),
        }))
      ),
    };
  }

  async scanBarcode(
    _terminalId: string,
    rawBarcode: string,
    organizationId?: string,
    role?: string
  ) {
    // El folio que ve e imprime el cajero es «RCP-ORD-…»: se acepta tal cual.
    const barcode = rawBarcode.trim().replace(/^RCP-/i, '');
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        OR: [{ code: barcode }, { id: barcode }],
        ...(organizationId ? { event: { organizationId } } : {}),
      },
      include: {
        event: { select: { title: true } },
        orderItem: {
          include: {
            order: {
              select: {
                id: true,
                publicId: true,
                paymentMethod: true,
                totalAmount: true,
                status: true,
                cashierId: true,
                posOps: true,
              },
            },
          },
        },
      },
    });

    if (!ticket) {
      const order = await this.prisma.order.findFirst({
        where: {
          OR: [{ publicId: barcode }, { id: barcode }],
          ...(organizationId ? { organizationId } : {}),
        },
        include: {
          event: { select: { title: true } },
          items: { include: { tickets: true } },
          payment: { select: { currency: true } },
          refunds: true,
        },
      });
      if (!order) throw new BadRequestException('Ticket or order not found');
      const first = order.items.flatMap((i) => i.tickets)[0];
      return {
        ticketId: first?.id,
        status: order.status,
        // El escáner de puerta no tiene por qué saber quién del equipo devolvió el dinero.
        devolucion: devolucionDe(order, { conQuien: role !== 'SCANNER' }),
        eventId: order.eventId,
        eventTitle: order.event.title,
        seatInfo: 'ORDER',
        valid: order.status === 'COMPLETED',
        orderId: order.id,
        publicId: order.publicId,
        // Mixta: `MIXED` (igual que el recibo y el cobro) y las partes; el enum de la orden solo dice CASH.
        paymentMethod: paymentMethodOfOrder(order),
        paymentParts: paymentSplit(order),
        total: Number(order.totalAmount),
        tickets: order.items.flatMap((i) =>
          i.tickets.map((t) => ({
            code: t.code,
            status: t.status,
            seatInfo: [t.section, t.row, t.seatNumber].filter(Boolean).join('-') || 'GA',
          }))
        ),
      };
    }

    return {
      ticketId: ticket.id,
      status: ticket.status,
      eventId: ticket.eventId,
      eventTitle: ticket.event.title,
      seatInfo: [ticket.section, ticket.row, ticket.seatNumber].filter(Boolean).join('-') || 'GA',
      valid: ticket.status === 'SOLD',
      orderId: ticket.orderItem?.order?.id,
      publicId: ticket.orderItem?.order?.publicId,
      paymentMethod: ticket.orderItem?.order
        ? paymentMethodOfOrder(ticket.orderItem.order)
        : undefined,
      paymentParts: ticket.orderItem?.order ? paymentSplit(ticket.orderItem.order) : undefined,
      total: ticket.orderItem?.order ? Number(ticket.orderItem.order.totalAmount) : undefined,
    };
  }

  async voidOrder(data: {
    orderId: string;
    sessionId?: string;
    cashierId?: string;
    reason?: string;
    managerPin?: string;
  }) {
    const order = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      include: { items: true },
    });
    if (!order) throw new BadRequestException('Order not found');
    await this.assertVoidable(order, data);

    const nextStatus = order.status === 'COMPLETED' ? 'REFUNDED' : 'CANCELLED';

    await this.prisma.$transaction(async (tx) => {
      // Solo una anulación gana: con dos toques seguidos, la segunda no devuelve el inventario
      // ni registra el reembolso otra vez.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: nextStatus },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Esta venta ya se anuló o se cambió.');
      }
      for (const item of order.items) {
        // Suelta el boleto subiendo su clave: el QR que el comprador tiene en el teléfono deja de abrir.
        const liberados = await liberarBoletos(tx, { orderItemId: item.id });
        // Vuelve a la venta solo lo que se soltó de verdad: lo que ya es de otra compra (reventa) no.
        if (item.offerId && liberados) {
          await tx.offer.update({
            where: { id: item.offerId },
            data: {
              soldQuantity: { decrement: liberados },
              remainingQuantity: { increment: liberados },
            },
          });
        }
      }
      if (order.status === 'COMPLETED' && Number(order.totalAmount) > 0) {
        await tx.refund.create({
          data: {
            orderId: order.id,
            amount: order.totalAmount,
            reason: 'CUSTOMER_CHANGED_MIND',
            status: 'COMPLETED',
            notes: data.reason || 'Void desde taquilla',
            requestedBy: data.cashierId || 'taquilla',
            processedAt: new Date(),
          },
        });
      }
    });

    this.logger.log(`POS void ${order.publicId}: ${data.reason || 'void'}`);
    // `paymentParts`: de qué se devuelve cada parte (la venta mixta se pagó en efectivo y con tarjeta). Aditivo.
    return {
      orderId: order.id,
      publicId: order.publicId,
      status: nextStatus,
      paymentParts: paymentSplit(order),
    };
  }

  /** Reglas para anular una venta de taquilla. El cambio de boletos las revisa antes de vender lo nuevo. */
  private async assertVoidable(
    order: {
      channel: SalesChannel;
      cashierId: string | null;
      status: string;
      organizationId: string;
      createdAt: Date;
      posOps?: unknown;
    },
    data: { sessionId?: string; cashierId?: string; managerPin?: string }
  ) {
    if (order.channel !== SalesChannel.TAQUILLA && order.channel !== SalesChannel.COURTESY) {
      throw new ForbiddenException('Only taquilla orders can be voided here');
    }
    // Sin cajero anotado tampoco es suya.
    if (data.cashierId && order.cashierId !== data.cashierId) {
      throw new ForbiddenException('Order belongs to another cashier');
    }
    if (order.status !== 'COMPLETED' && order.status !== 'PENDING') {
      throw new BadRequestException(`Cannot void order in status ${order.status}`);
    }

    await this.assertManagerPin(order.organizationId, data.managerPin);

    if (data.sessionId) {
      const session = await this.prisma.posCashierSession.findUnique({
        where: { id: data.sessionId },
      });
      if (!session || session.status !== 'ACTIVE') {
        throw new BadRequestException('Active session required to void');
      }
      if (order.createdAt < session.startedAt) {
        throw new BadRequestException('Can only void sales from the current shift');
      }
      // Una venta sin red que subió después de cerrar su turno tiene fecha de hoy, pero su dinero quedó en aquel corte:
      // devolverlo de este cajón lo dejaría corto.
      const suTurno = turnoDeLaOrden(order);
      if (suTurno && suTurno !== data.sessionId) {
        const suyo = await this.prisma.posCashierSession.findUnique({
          where: { id: suTurno },
          select: { endedAt: true },
        });
        if (suyo?.endedAt && order.createdAt > suyo.endedAt) {
          throw new BadRequestException(
            'Esa venta es de un turno ya cerrado (subió tarde): no se anula ni se cambia en este. Pídelo a administración.'
          );
        }
      }
    }
  }

  async syncInventory(terminalId: string, eventId: string) {
    const availability = await this.inventory.getAvailability(eventId);
    await this.prisma.posTerminal.update({
      where: { id: terminalId },
      data: {
        lastSyncAt: new Date(),
        cacheMetadata: availability,
      },
    });
    return availability;
  }

  async enableOfflineMode(terminalId: string) {
    await this.prisma.posTerminal.update({
      where: { id: terminalId },
      data: { offlineMode: true },
    });
    return { mode: 'OFFLINE', status: 'QUEUED' };
  }

  /**
   * Una venta hecha sin red no alcanzó a soltar sus lugares: siguen apartados a nombre de la caja y el apartado nuevo
   * respondía «lugar ocupado», con el efectivo ya cobrado. Antes de apartar se sueltan los VIVOS de ese mismo cajero y
   * turno sobre lo que se vende; nunca los de otro ni los que se están pagando.
   */
  private async soltarLoDeLaVenta(
    terminal: { id: string; organizationId: string },
    sessionId: string,
    venta: { eventId: string; offerId: string; seatIds?: string[]; quantity?: number },
    actorId?: string,
    /** Los apartados que tenía esa venta al guardarse: por cantidad, se sueltan esos y ningún otro. */
    deLaVenta?: string[]
  ): Promise<string[] | undefined> {
    const turno = await this.prisma.posCashierSession.findUnique({
      where: { id: String(sessionId ?? '') },
      select: { terminalId: true, cashierId: true },
    });
    // Si el cobro la va a rechazar (turno de otra terminal o de otra persona), no se toca nada.
    if (!turno || turno.terminalId !== terminal.id) return;
    if (actorId && turno.cashierId !== actorId) return;

    const butacas = venta.seatIds ?? [];
    // La caja manda siempre su lista, vacía si la venta se guardó sin apartados: entonces no hay nada suyo que soltar.
    // Sin lista es la cola de una app o de una versión anterior.
    const exactos = !butacas.length && Array.isArray(deLaVenta);
    if (exactos && !deLaVenta!.length) return;
    const suyos = exactos ? deLaVenta!.map(String) : [];
    const mios = await this.prisma.seatHold.findMany({
      where: {
        status: 'ACTIVE',
        cashierId: turno.cashierId,
        sessionId,
        eventId: venta.eventId,
        // Con su lista manda la lista: en un plano, «mejor disponible» aparta butacas aunque la venta vaya por cantidad.
        ...(butacas.length
          ? { seatId: { in: butacas } }
          : exactos
            ? { id: { in: suyos } }
            : { offerId: venta.offerId, seatId: null }),
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    const pagando = new Set(
      mios.length
        ? (
            await apartadosPagando(
              this.prisma,
              mios.map((h) => h.id)
            )
          ).map((h) => h.id)
        : []
    );
    const libres = mios.map((h) => h.id).filter((id) => !pagando.has(id));
    // Por cantidad sin la lista (cola de una app o versión anterior): solo tantos como lleva la venta, los más viejos.
    const soltar =
      butacas.length || exactos ? libres : libres.slice(0, Number(venta.quantity) || 1);
    if (soltar.length) {
      await this.inventory.releaseHoldsAsStaff(
        soltar,
        {
          staff: true,
          staffRole: 'TAQUILLA',
          staffOrganizationId: terminal.organizationId,
          userId: turno.cashierId,
        },
        {
          organizationId: terminal.organizationId,
          soloDeLaVenta: { cashierId: turno.cashierId, sessionIds: [sessionId] },
          bitacora: { action: 'POS_HOLDS_RELEASE', reason: 'Venta sin red: se vuelven a apartar' },
        }
      );
    }
    if (!exactos) return;
    // La venta se guardó por cantidad, pero al cajero se le mostraron estas butacas: se intentan primero.
    const apartadas = await this.prisma.seatHold.findMany({
      where: {
        id: { in: suyos },
        cashierId: turno.cashierId,
        sessionId,
        eventId: venta.eventId,
        offerId: venta.offerId,
      },
      select: { seatId: true },
    });
    const asientos = [...new Set(apartadas.flatMap((h) => (h.seatId ? [h.seatId] : [])))];
    return asientos.length && asientos.length === Number(venta.quantity) ? asientos : undefined;
  }

  async syncOfflineTransactions(
    terminalId: string,
    transactions: Array<{ checkoutData: unknown; sessionId: string; clientSaleId?: string }>,
    organizationId?: string,
    actorId?: string
  ) {
    const terminal = await this.prisma.posTerminal.findUnique({ where: { id: terminalId } });
    if (!terminal) throw new BadRequestException('Terminal not found');
    if (organizationId && terminal.organizationId !== organizationId) {
      throw new ForbiddenException('La terminal es de otra organización');
    }

    let synced = 0;
    const failed: string[] = [];
    // Un registro por venta que NO quedó sincronizada, con el código del 409 si lo hubo (aditivo: `errors` no cambia).
    const failures: OfflineSyncFailure[] = [];
    const yaResuelta = (clientSaleId: string, nota: string) => {
      const message = `Esta venta ya se resolvió y no se registra: ${nota}`;
      failures.push({ clientSaleId, code: VENTA_YA_RESUELTA, message, status: 409 });
      failed.push(message);
    };
    for (const txn of transactions) {
      let marca: string | undefined;
      try {
        const data = txn.checkoutData as {
          eventId: string;
          offerId: string;
          quantity?: number;
          seatIds?: string[];
          paymentMethod: 'CASH' | 'CARD' | 'COMP';
          buyerName?: string;
          buyerEmail?: string;
          buyerPhone?: string;
          clientSaleId?: string;
          paymentParts?: Array<{ method: 'CASH' | 'CARD' | 'COMP'; amount: number }>;
          cashReceived?: number;
          changeGiven?: number;
        };
        const clientSaleId = (txn.clientSaleId || data.clientSaleId)?.trim() || undefined;
        if (!clientSaleId) {
          failed.push('offline sale missing clientSaleId');
          failures.push({ message: 'offline sale missing clientSaleId' });
          continue;
        }
        // Durable unique (organizationId, clientSaleId) — not a last-N JSON scan.
        const existing = await this.prisma.order.findUnique({
          where: {
            organizationId_clientSaleId: {
              organizationId: terminal.organizationId,
              clientSaleId,
            },
          },
          select: {
            id: true,
            status: true,
            publicId: true,
            totalAmount: true,
            currency: true,
            paymentMethod: true,
            expiresAt: true,
          },
        });
        if (existing) {
          // Ya dada por devuelta y sin venta en pie: se contesta eso, no «devuelve el efectivo» otra vez.
          const nota =
            saleReviewDecision(existing) === 'RELEASE'
              ? await this.ventaResuelta(terminal.organizationId, clientSaleId)
              : null;
          if (nota !== null) {
            yaResuelta(clientSaleId, nota);
            continue;
          }
          // Que exista una orden con esa llave NO es que la venta salió: una fallida o «por devolver» sigue siendo una venta
          // cobrada al cliente que alguien debe resolver; contarla como sincronizada la sacaba de la cola sin avisar.
          const problem = this.offlineExistingProblem(existing);
          if (problem) {
            // La orden quedó deshecha y la venta se cobró: que ese dinero no se pierda de vista.
            if (existing.status === 'FAILED' || existing.status === 'CANCELLED') {
              await this.anotarSinSubir(terminal, txn, clientSaleId, problem.message, actorId);
            }
            failures.push(this.offlineFailure(clientSaleId, problem));
            failed.push(problem.message);
          } else {
            synced++;
          }
          continue;
        }
        // A solas con esta venta: o ya la resolvieron y no se sube, o queda marcada «subiendo» y nadie la da por devuelta.
        const resuelta = await this.aSolasConLaVenta(
          terminal.organizationId,
          clientSaleId,
          async (tx) => {
            const nota = await this.ventaResuelta(terminal.organizationId, clientSaleId, tx);
            if (nota !== null) return nota;
            const fila = await tx.posVenta.findUnique({
              where: claveDeVenta(terminal.organizationId, clientSaleId),
              select: { cerradaEn: true, motivo: true },
            });
            if (fila?.cerradaEn) return fila.motivo ?? '';
            ({ id: marca } = await tx.auditEvent.create({
              data: {
                organizationId: terminal.organizationId,
                userId: actorId,
                action: VENTA_SUBIENDO,
                entityType: VENTA_PENDIENTE,
                entityId: clientSaleId,
              },
              select: { id: true },
            }));
            return null;
          }
        );
        if (resuelta !== null) {
          yaResuelta(clientSaleId, resuelta);
          continue;
        }
        // Las colas viejas traen apartados ya vencidos («Some holds expired» con el efectivo cobrado): se aparta de nuevo
        // por butacas o cantidad. Sin ninguna de las dos se deja como vino, para que el cobro la rechace.
        const { holdIds: susApartados, ...sinApartados } = data as typeof data & {
          holdIds?: string[];
        };
        const venta = data.seatIds?.length || data.quantity != null ? sinApartados : data;
        const susButacas = await this.soltarLoDeLaVenta(
          terminal,
          txn.sessionId,
          venta,
          actorId,
          susApartados
        );
        await this.quickCheckout(
          terminalId,
          txn.sessionId,
          {
            ...venta,
            clientSaleId,
          },
          organizationId,
          // El dinero ya se cobró: forma de pago como siempre, sin total del ensayo ni marca de mixto.
          { actorId, allowClosedSession: true, butacas: susButacas, sinRed: true }
        );
        synced++;
      } catch (e) {
        // Race: another sync created the same sale between findUnique and create.
        const msg = (e as Error).message || '';
        const clientSaleId =
          (
            txn.clientSaleId ||
            (txn.checkoutData as { clientSaleId?: string } | undefined)?.clientSaleId
          )?.trim() || undefined;
        if (clientSaleId && this.isClientSaleConflict(e)) {
          const dup = await this.prisma.order.findUnique({
            where: {
              organizationId_clientSaleId: {
                organizationId: terminal.organizationId,
                clientSaleId,
              },
            },
            select: {
              id: true,
              status: true,
              publicId: true,
              totalAmount: true,
              currency: true,
              paymentMethod: true,
              expiresAt: true,
            },
          });
          if (dup) {
            const problem = this.offlineExistingProblem(dup);
            if (problem) {
              failures.push(this.offlineFailure(clientSaleId, problem));
              failed.push(problem.message);
            } else {
              synced++;
            }
            continue;
          }
        }
        if (clientSaleId) {
          await this.anotarSinSubir(terminal, txn, clientSaleId, msg, actorId);
        }
        failed.push(msg);
        failures.push(this.offlineFailure(clientSaleId, e));
        this.logger.error(`Offline sync failed: ${msg}`);
      } finally {
        if (marca) {
          await this.prisma.auditEvent
            .deleteMany({ where: { id: marca } })
            .catch((e: Error) => this.logger.warn(`Marca de subida sin borrar: ${e.message}`));
        }
      }
    }
    await this.prisma.posTerminal.update({
      where: { id: terminalId },
      data: { offlineMode: false, lastSyncAt: new Date() },
    });
    return { synced, failed: failed.length, errors: failed, failures, mode: 'ONLINE' as const };
  }

  async getSessionSummary(
    sessionId: string | undefined,
    organizationId?: string,
    cashierId?: string,
    /** Cajero de base (TAQUILLA): solo lee SU caja. Supervisores y administradores leen las de su organización. */
    onlyOwnSession = false
  ) {
    // Sin ?sessionId= (la app abre el resumen sin saber el id): el turno abierto de quien
    // pregunta. Antes Prisma recibía id undefined y respondía 500 (20-12-2026).
    const id = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : undefined;
    if (!id && !cashierId) throw new BadRequestException('Falta sessionId');
    const session = id
      ? await this.prisma.posCashierSession.findUnique({
          where: { id },
          include: { terminal: true },
        })
      : await this.prisma.posCashierSession.findFirst({
          where: { cashierId, status: 'ACTIVE' },
          orderBy: { startedAt: 'desc' },
          include: { terminal: true },
        });
    if (!session && !id) throw new NotFoundException('No tienes un turno abierto');
    if (!session) throw new BadRequestException('Session not found');
    if (
      organizationId &&
      session.terminal?.organizationId &&
      session.terminal.organizationId !== organizationId
    ) {
      throw new ForbiddenException('El turno es de otra organización');
    }
    // Un cajero de base lee su caja, no la de un compañero aunque conozca el id del turno.
    if (onlyOwnSession && cashierId && session.cashierId !== cashierId) {
      throw new ForbiddenException('Ese turno es de otro cajero');
    }

    let cashVariancePinThreshold = posOrgSettingsFrom(null).cashVariancePinThreshold;
    if (session.terminal?.organizationId) {
      const org = await this.prisma.organization.findUnique({
        where: { id: session.terminal.organizationId },
        select: { settings: true },
      });
      cashVariancePinThreshold = posOrgSettingsFrom(org?.settings).cashVariancePinThreshold;
    }

    const meta = (session.metadata as Record<string, unknown>) || {};
    const openingCash = Number(meta.openingCash ?? 0);
    const cashDrops = (Array.isArray(meta.cashDrops) ? meta.cashDrops : []) as Array<{
      amount: number;
    }>;
    const dropsTotal = cashDrops.reduce((s, d) => s + Number(d.amount || 0), 0);

    const org = session.terminal?.organizationId ?? '';
    const delPeriodo = await this.prisma.order.findMany({
      where: {
        ...(org ? { organizationId: org } : {}),
        // Las cortesías se crean con canal COURTESY: filtrando sólo TAQUILLA el
        // corte decía «Cortesías 0» aunque el turno hubiera regalado boletos.
        channel: { in: [SalesChannel.TAQUILLA, SalesChannel.COURTESY] },
        status: 'COMPLETED',
        createdAt: { gte: session.startedAt },
        cashierId: session.cashierId,
      },
      include: {
        event: { select: { title: true } },
        items: {
          select: {
            quantity: true,
            offerId: true,
            offer: { select: { name: true, zone: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    // El cajón se mueve por efectivo: cada venta cuenta en el turno que la cobró, con boletos o sin ellos, y lo
    // devuelto en el turno que lo devolvió.
    const porDevolver = await this.prisma.order.findMany({
      where: {
        organizationId: org,
        channel: SalesChannel.TAQUILLA,
        status: 'PENDING_REFUND',
        cashierId: session.cashierId,
        createdAt: { gte: session.startedAt },
      },
      select: ORDEN_DE_VENTA,
    });
    const filas = await this.prisma.posVenta.findMany({
      where: {
        organizationId: org,
        OR: [
          { sessionId: session.id },
          {
            clientSaleId: {
              in: [...delPeriodo, ...porDevolver].flatMap((o) => o.clientSaleId ?? []),
            },
          },
        ],
      },
      select: { clientSaleId: true, sessionId: true, efectivo: true, registraDevoluciones: true },
    });
    const devoluciones = await this.prisma.posDevolucion.findMany({
      where: this.devolucionesDelTurno(session),
      select: {
        sessionId: true,
        delCajon: true,
        clientSaleId: true,
        monto: true,
        porRegistrar: true,
        efectivoSinPin: true,
      },
    });
    // Cobrado sin boletos solo entra al cajón si la caja que cobró registra lo que devuelve, o si la salida ya está
    // anotada en este turno: las demás lo devuelven en pantalla sin decirlo y contarlo les inventaba un faltante.
    const salio = new Set(
      devoluciones.filter((d) => Number(d.delCajon) > 0).map((d) => d.clientSaleId)
    );
    const cobradaEn = new Map(filas.map((f) => [f.clientSaleId, f.sessionId]));
    // Cada venta cuenta entera, dinero y formas de pago, en el turno que la cobró: el de su fila o el de su orden.
    const orders = delPeriodo.filter((o) => {
      const turno = cobradaEn.get(o.clientSaleId ?? '') ?? turnoDeLaOrden(o);
      return !turno || turno === session.id;
    });
    const enLaLista = new Set<string>(orders.flatMap((o) => o.clientSaleId ?? []));
    // Cobradas en este turno y fuera de la lista: sin boletos, o vendidas más tarde en otro.
    const faltan = filas.filter((f) => f.sessionId === session.id && !enLaLista.has(f.clientSaleId));
    const otras = faltan.length
      ? await this.prisma.order.findMany({
          where: { organizationId: org, clientSaleId: { in: faltan.map((f) => f.clientSaleId) } },
          select: ORDEN_DE_VENTA,
        })
      : [];
    // Las vendidas más tarde en otro turno son de este: dinero y formas de pago juntos.
    const tardias = otras.filter((o) => o.status === 'COMPLETED');
    const delCajon: VentaDelCajon[] = [];
    // Lo reembolsado desde el panel: los espejos de caja ya van en las salidas del turno.
    const fueraDeCaja = (o?: (typeof otras)[number]) =>
      loComprometido(o?.refunds?.filter((r) => !r.notes?.startsWith(NOTA_DE_CAJA))).devuelto;

    let cardSales = 0;
    let compCount = 0;
    const byMethod: Record<string, number> = {};

    for (const o of [...orders, ...tardias]) {
      const anotarEfectivo = (amt: number) =>
        delCajon.push({
          clave: o.clientSaleId ?? o.id,
          turno: session.id,
          efectivo: enCentavos(amt),
          vendida: true,
        });
      const ops = (
        o as {
          posOps?: {
            isComp?: boolean;
            paymentParts?: Array<{ method?: string; amount?: number }>;
          };
        }
      ).posOps;
      if (ops?.isComp || Number(o.totalAmount) === 0) {
        compCount += 1;
        continue;
      }
      const parts = Array.isArray(ops?.paymentParts)
        ? ops!.paymentParts!.filter(
            (p) => p && Number.isFinite(Number(p.amount)) && Number(p.amount) > 0
          )
        : [];
      if (parts.length >= 1) {
        let enEfectivo = 0;
        for (const p of parts) {
          const m = String(p.method || '').toUpperCase() || 'CASH';
          const amt = Number(p.amount);
          byMethod[m] = (byMethod[m] ?? 0) + amt;
          if (m === 'CASH') enEfectivo += amt;
          if (m === 'CARD') cardSales += amt;
        }
        anotarEfectivo(enEfectivo);
        continue;
      }
      const m = o.paymentMethod;
      const amt = Number(o.totalAmount);
      byMethod[m] = (byMethod[m] ?? 0) + amt;
      anotarEfectivo(m === 'CASH' ? amt : 0);
      if (m === 'CARD') cardSales += amt;
    }

    // Sin boletos: su efectivo entra si la caja que cobró registra lo que devuelve, o si ya salió en este turno.
    for (const f of faltan) {
      const orden = otras.find((o) => o.clientSaleId === f.clientSaleId);
      if (['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(orden?.status ?? '')) continue;
      if (!(f.registraDevoluciones || registraDevoluciones(orden) || salio.has(f.clientSaleId))) {
        continue;
      }
      delCajon.push({
        clave: f.clientSaleId,
        turno: session.id,
        efectivo: enCentavos(
          orden && cobroAsentado(orden.payment) ? efectivoDeOrden(orden) : (f.efectivo ?? 0)
        ),
        vendida: false,
        devueltoFuera: fueraDeCaja(orden),
      });
    }
    // Cobradas en efectivo que no se pudieron emitir y que la caja no anotó.
    for (const o of porDevolver) {
      if (o.status !== 'PENDING_REFUND' || turnoDeLaOrden(o) !== session.id) continue;
      if (!cobroAsentado(o.payment)) continue;
      if (o.clientSaleId && cobradaEn.has(o.clientSaleId)) continue;
      if (!registraDevoluciones(o) && !salio.has(o.clientSaleId ?? '')) continue;
      delCajon.push({
        clave: o.clientSaleId ?? o.id,
        turno: session.id,
        efectivo: enCentavos(efectivoDeOrden(o)),
        vendida: false,
        devueltoFuera: fueraDeCaja(o),
      });
    }
    const cajon = efectivoDelTurno(session.id, delCajon, devoluciones);
    const cashSales = enPesos(cajon.conBoletos);
    const efectivoSinBoleto = enPesos(cajon.sinBoleto);
    const devueltoEnCaja = enPesos(cajon.devuelto);

    // Por registrar: lo que todavía se debe de las ventas del turno sin boletos, y lo que en este turno se devolvió sin
    // conexión y el gerente no ha registrado.
    const claves = new Set<string>(
      filas.filter((f) => f.sessionId === session.id).map((f) => f.clientSaleId)
    );
    for (const o of porDevolver) {
      if (o.clientSaleId && turnoDeLaOrden(o) === session.id) claves.add(o.clientSaleId);
    }
    let porRegistrar = 0;
    const cuales = new Set<string>();
    for (const [clave, leida] of await leerVentas(this.prisma, org, [...claves])) {
      const { porDevolver: debe } = cuentaDe(leida);
      if (debe !== 0) cuales.add(clave);
      porRegistrar += debe ?? 0;
    }
    for (const d of devoluciones) {
      if (!d.porRegistrar) continue;
      cuales.add(d.clientSaleId);
      porRegistrar += enCentavos(d.monto ?? 0);
    }
    const devolucionesPorRegistrar = enPesos(porRegistrar);
    const devolucionesPorRegistrarCuantas = cuales.size;

    const vendidas = [...orders, ...tardias];
    const totalRevenue = vendidas.reduce((sum, o) => sum + Number(o.totalAmount), 0);
    const expectedCash = roundMoney2(
      openingCash + cashSales + efectivoSinBoleto - devueltoEnCaja - dropsTotal
    );

    return {
      totalTransactions: vendidas.length,
      totalRevenue,
      byMethod,
      cashSales,
      cardSales,
      compCount,
      openingCash,
      cashDrops,
      dropsTotal,
      expectedCash,
      /** Cobrado en este turno y sin boletos: ya va dentro de lo esperado. */
      efectivoSinBoleto,
      devueltoEnCaja,
      /** Efectivo de ventas rechazadas devuelto en este turno con un toque, sin PIN: cuántas. */
      devolucionesSinPin: devoluciones.filter((d) => d.efectivoSinPin).length,
      /** Devoluciones que faltan por registrar (por hacer o hechas sin conexión): importe y de cuántas ventas. */
      devolucionesPorRegistrar,
      devolucionesPorRegistrarCuantas,
      /** Las ventas sin boletos cuyo efectivo ya está contado: la caja no pide apartarlo. */
      contadasSinBoleto: cajon.contadasSinBoleto,
      cashVariancePinThreshold,
      startTime: session.startedAt,
      endTime: new Date(),
      recentSales: orders.slice(0, 12).map((o) => ({
        orderId: o.id,
        publicId: o.publicId,
        eventTitle: o.event.title,
        total: Number(o.totalAmount),
        paymentMethod: o.paymentMethod,
        /**
         * Cómo se pagó (aditivo, 21-12-2026): la orden mixta queda con `paymentMethod` CASH (o CARD) porque el enum no
         * tiene «mixto»; aquí van las partes reales. Una venta normal trae una sola parte con todo el total y una
         * cortesía, `[]`. Mixta = dos partes con monto.
         */
        paymentParts: paymentSplit(o),
        quantity: o.items.reduce((s, i) => s + i.quantity, 0),
        /** Zona(s) de la venta: «Platea baja» o «Platea baja + Luneta»; `zones` trae el desglose. */
        ...zonesOfSale(o.items),
        createdAt: o.createdAt.toISOString(),
        isComp: Boolean((o as { posOps?: { isComp?: boolean } }).posOps?.isComp),
        /** null cuando la venta se hizo sin correo (`taquilla+…@pos.boletera.local`). */
        buyerEmail: isRealBuyerEmail(o.buyerEmail) ? o.buyerEmail : null,
      })),
    };
  }

  /**
   * Las salidas de un turno, más lo devuelto sin conexión que quedó fuera de turno mientras estaba abierto: eso no resta
   * de su efectivo, pero se ve y se cierra con PIN.
   */
  private devolucionesDelTurno(s: {
    id: string;
    terminalId: string;
    cashierId: string;
    startedAt: Date;
    endedAt?: Date | null;
  }): Prisma.PosDevolucionWhereInput {
    return {
      OR: [
        { sessionId: s.id },
        {
          sessionId: null,
          porRegistrar: true,
          terminalId: s.terminalId,
          userId: s.cashierId,
          createdAt: { gte: s.startedAt, ...(s.endedAt ? { lte: s.endedAt } : {}) },
        },
      ],
    };
  }

  /**
   * Cierra desde el panel una caja que se quedó abierta. Es el corte de siempre (efectivo contado, PIN si la diferencia lo
   * pide) con dos cosas más: el motivo es obligatorio y la bitácora dice quién la cerró. No toca ventas ni cortes hechos.
   */
  async closeOpenSession(
    sessionId: string,
    por: string,
    data: { closingCashCounted?: unknown; motivo?: unknown; managerPin?: string }
  ) {
    const motivo = motivoObligatorio(data.motivo);
    // `Number('')` es 0: un campo vacío no puede pasar por «conté cero».
    if (typeof data.closingCashCounted !== 'number') {
      throw new BadRequestException('Cuenta el efectivo de la caja para cerrar el turno.');
    }
    return await this.endCashierSession(
      sessionId,
      por,
      data.closingCashCounted,
      data.managerPin,
      undefined,
      undefined,
      undefined,
      motivo
    );
  }

  async endCashierSession(
    sessionId: string,
    cashierId: string,
    closingCashCounted?: number,
    managerPin?: string,
    pendientes?: unknown,
    motivo?: string,
    /** La caja no pudo leer su lista de ventas sin red: cerrar así pide lo mismo y queda dicho. */
    sinLeer?: boolean,
    /** Motivo de quien la cierra desde el panel (`closeOpenSession`); la caja no lo manda. */
    motivoPanel?: string
  ) {
    const session = await this.prisma.posCashierSession.findUnique({
      where: { id: sessionId },
      include: { terminal: true },
    });
    if (!session) throw new BadRequestException('Session not found');
    if (session.status !== 'ACTIVE') {
      throw new BadRequestException('Ese turno ya está cerrado.');
    }
    // Auditoría 19-12-2026: sin conteo se cerraba con lo esperado y el corte Z nunca
    // mostraba faltante. Ahora el efectivo contado es obligatorio.
    if (
      closingCashCounted === undefined ||
      closingCashCounted === null ||
      !Number.isFinite(Number(closingCashCounted)) ||
      Number(closingCashCounted) < 0
    ) {
      throw new BadRequestException('Cuenta el efectivo de la caja para cerrar el turno.');
    }
    // El turno es de quien lo abrió, aunque lo cierre un supervisor.
    const cerradoPor = cashierId;
    cashierId = session.cashierId;

    // Lo devuelto sin conexión que ningún gerente ha registrado: ese turno se cierra con PIN de gerente. Una caja que no
    // anota sin red (1.1.0) no deja esas filas y su cierre no cambia; lo que solo falta devolver no cuenta aquí.
    const devuelto = async (db: Prisma.TransactionClient) => {
      const filas = await db.posDevolucion.findMany({
        where: this.devolucionesDelTurno(session),
        select: { clientSaleId: true, monto: true, delCajon: true, porRegistrar: true, tipo: true },
      });
      const cajon = filas.reduce((suma, d) => suma + enCentavos(d.delCajon ?? 0), 0);
      // También las ventas y anulaciones nuevas.
      const ventas = await db.posVenta.findMany({
        where: { sessionId },
        select: { clientSaleId: true, efectivo: true, cerradaEn: true, registraDevoluciones: true },
        orderBy: { clientSaleId: 'asc' },
      });
      const ordenes = await db.order.findMany({
        where: {
          organizationId: session.terminal.organizationId,
          channel: { in: [SalesChannel.TAQUILLA, SalesChannel.COURTESY] },
          cashierId: session.cashierId,
          createdAt: { gte: session.startedAt },
        },
        select: { id: true, status: true, totalAmount: true, posOps: true },
        orderBy: { id: 'asc' },
      });
      const porRegistrar = filas.filter((d) => d.porRegistrar).length;
      // ¿Mandó algo en este turno una caja que registra lo que devuelve? Las filas que se arman solas
      // (la cola que no subió, un sale-review sin orden) y lo que resuelve el panel no cuentan.
      // Dinero que sí salió del cajón cuenta siempre: el panel y la 1.1.0 nunca lo sacan.
      const cajaNueva =
        cajon > 0 ||
        filas.some((d) => d.tipo === 'CAJA') ||
        ventas.some((v) => v.registraDevoluciones) ||
        ordenes.some((o) => registraDevoluciones(o));
      const vistas = ordenes.map((o) => [o.id, o.status, o.totalAmount]);
      const foto = JSON.stringify([filas.length, cajon, porRegistrar, ventas, vistas]);
      return { filas, cajaNueva, foto };
    };
    const antes = await devuelto(this.prisma);
    const anotadas = antes.filas.filter((d) => d.porRegistrar);
    const sinAsentar = anotadas.length
      ? {
          cuantas: new Set(anotadas.map((d) => d.clientSaleId)).size,
          monto: enPesos(anotadas.reduce((suma, d) => suma + enCentavos(d.monto ?? 0), 0)),
        }
      : undefined;
    if (sinAsentar && !managerPin) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PIN_GERENTE_REQUERIDO',
        message: `Devoluciones sin registrar: ${sinAsentar.cuantas} por $${sinAsentar.monto.toFixed(2)}. Cierra con el PIN de gerente o pídele que las registre.`,
        ...sinAsentar,
      });
    }

    // Con ventas sin registrar, el corte lo autoriza un gerente y dice por qué.
    const sinRegistrar = ventasPendientes(pendientes);
    const conPendientes = sinRegistrar.length > 0 || sinLeer === true;
    const porQue = conPendientes ? motivoObligatorio(motivo) : '';
    if (conPendientes) {
      if (!managerPin) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'PIN_REQUERIDO',
          message: 'Cerrar con ventas por revisar pide el PIN de gerente.',
        });
      }
      await this.assertManagerPin(session.terminal.organizationId, managerPin);
    } else if (sinAsentar) {
      await this.assertManagerPin(session.terminal.organizationId, managerPin);
    }

    const summary = await this.getSessionSummary(sessionId);
    const counted = Number(closingCashCounted);
    const variance = counted - summary.expectedCash;

    const orgForPin = await this.prisma.organization.findUnique({
      where: { id: session.terminal.organizationId },
      select: { settings: true },
    });
    const varianceThreshold = posOrgSettingsFrom(orgForPin?.settings).cashVariancePinThreshold;
    if (Math.abs(variance) > varianceThreshold) {
      // Sin PIN todavía (corte ciego: la caja no ve la diferencia): se pide sin contarlo como intento fallido.
      if (!managerPin) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'PIN_REQUERIDO',
          message: 'La diferencia pide PIN de gerente para cerrar.',
        });
      }
      if (!conPendientes && !sinAsentar) {
        await this.assertManagerPin(session.terminal.organizationId, managerPin);
      }
    }

    const marca = conPendientes
      ? {
          cuantas: sinRegistrar.length,
          total: roundMoney2(sinRegistrar.reduce((suma, v) => suma + v.total, 0)),
          motivo: porQue,
          ventas: sinRegistrar,
          ...(sinLeer ? { sinLeer: true } : {}),
        }
      : undefined;
    // Lo que el servidor tiene sin cerrar de este turno va en el corte aunque la caja no lo mande.
    const sinCerrar = await this.ventasSinCerrar(
      session.terminal.organizationId,
      sessionId,
      session.terminalId
    ).catch((e) => {
      // El corte nunca se detiene por esto: las ventas siguen en el servidor y en la lista del turno.
      this.logger.error(`Corte ${sessionId}: ventas sin cerrar sin leer: ${(e as Error).message}`);
      return undefined;
    });
    const report = {
      sessionId,
      cashierId,
      startTime: session.startedAt,
      endTime: new Date().toISOString(),
      totalTransactions: summary.totalTransactions,
      totalRevenue: summary.totalRevenue,
      byMethod: summary.byMethod,
      cashSales: summary.cashSales,
      cardSales: summary.cardSales,
      compCount: summary.compCount,
      openingCash: summary.openingCash,
      dropsTotal: summary.dropsTotal,
      efectivoSinBoleto: summary.efectivoSinBoleto,
      devueltoEnCaja: summary.devueltoEnCaja,
      devolucionesSinPin: summary.devolucionesSinPin,
      devolucionesPorRegistrar: summary.devolucionesPorRegistrar,
      devolucionesPorRegistrarCuantas: summary.devolucionesPorRegistrarCuantas,
      expectedCash: summary.expectedCash,
      closingCashCounted: counted,
      variance,
      zReport: true,
      status: 'CLOSED',
      ...(marca ? { pendientes: marca } : {}),
      ...(sinCerrar ? { ventasSinCerrar: sinCerrar } : {}),
      ...(motivoPanel ? { cerradoDesdePanel: { por: cerradoPor, motivo: motivoPanel } } : {}),
    };

    const avisos: { action: string; detalle: Prisma.InputJsonObject; userId?: string }[] = [
      ...(motivoPanel
        ? [
            {
              action: CIERRE_DESDE_PANEL,
              // Esta la firma quien la cerró, no el cajero del turno.
              userId: cerradoPor,
              detalle: {
                motivo: motivoPanel,
                cajero: cashierId,
                abiertaDesde: session.startedAt.toISOString(),
                esperado: summary.expectedCash,
                contado: counted,
                diferencia: roundMoney2(variance),
              },
            },
          ]
        : []),
      ...(marca ? [{ action: CIERRE_CON_PENDIENTES, detalle: marca }] : []),
      ...(sinCerrar ? [{ action: CORTE_CON_VENTAS_SIN_CERRAR, detalle: sinCerrar }] : []),
      // El PIN es de la organización: queda quién mandó el cierre con él.
      ...(sinAsentar
        ? [
            {
              action: CIERRE_CON_DEVOLUCIONES_SIN_REGISTRAR,
              detalle: { ...sinAsentar, autorizadoCon: 'PIN de gerente', cerradoPor, cajero: cashierId },
            },
          ]
        : []),
    ];
    await this.prisma.$transaction(async (tx) => {
      // Toma el turno: espera la devolución que se esté anotando y después ya no entra ninguna sin PIN.
      const tomado = await tx.posCashierSession.updateMany({
        where: { id: sessionId, status: 'ACTIVE' },
        data: { status: 'CLOSED' },
      });
      if (!tomado.count) throw new BadRequestException('Ese turno ya está cerrado.');
      // Un turno de la 1.1.0 cierra como siempre: ese código no lo conoce.
      const despues = await devuelto(tx);
      if (despues.cajaNueva && despues.foto !== antes.foto) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'CORTE_CAMBIO',
          message: 'Hubo una venta, anulación o devolución mientras cerrabas: vuelve a cerrar el turno.',
        });
      }
      // Juntos: no puede quedar cerrado sin que administración se entere.
      for (const { action, detalle, userId } of avisos) {
        await tx.auditEvent.create({
          data: {
            organizationId: session.terminal.organizationId,
            userId: userId ?? cashierId,
            action,
            entityType: 'PosCashierSession',
            entityId: sessionId,
            metadata: { caja: session.terminal.name, ...detalle },
          },
        });
      }
      await tx.posCashierSession.update({
        where: { id: sessionId },
        data: { status: 'CLOSED', endedAt: new Date(), metadata: report },
      });
    });

    const shift = await this.prisma.cashierShift.findFirst({
      where: { userId: cashierId, closedAt: null },
      orderBy: { openedAt: 'desc' },
    });
    if (shift) {
      await this.prisma.cashierShift.update({
        where: { id: shift.id },
        data: {
          closedAt: new Date(),
          closingCash: new Decimal(counted),
          totalSales: new Decimal(summary.totalRevenue),
          metadata: {
            ...(typeof shift.metadata === 'object' && shift.metadata ? shift.metadata : {}),
            ...report,
          },
        },
      });
    }

    return report;
  }

  /**
   * Sin texto: lo que falta entregar de las funciones de hoy en adelante, la más próxima primero.
   * Las ventas de la propia taquilla no salen (el boleto se dio al cobrar). Sin organización no
   * hay lista: nunca se enumeran órdenes de todas.
   */
  private async pendingPickupIds(organizationId: string): Promise<string[]> {
    const since = new Date(Date.now() - 12 * 60 * 60 * 1000);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT o.id
        FROM "Order" o
        JOIN "Event" e ON e.id = o."eventId"
       WHERE o."organizationId" = ${organizationId}
         AND o.status = 'COMPLETED'::"OrderStatus"
         AND o.channel <> 'TAQUILLA'::"SalesChannel"
         AND e."startsAt" >= ${since}
         AND (o."posOps"->>'pickedUpAt') IS NULL
       ORDER BY e."startsAt" ASC, o."createdAt" DESC
       LIMIT 20`;
    return rows.map((row) => row.id);
  }

  async willcallLookup(q?: string, organizationId?: string) {
    const needle = (typeof q === 'string' ? q : '').trim().replace(/^RCP-/i, '');
    if (!needle && !organizationId) throw new BadRequestException('Query required');
    const pendingIds = needle ? null : await this.pendingPickupIds(organizationId as string);
    if (pendingIds?.length === 0) return [];

    const orders = await this.prisma.order.findMany({
      where: {
        status: 'COMPLETED',
        ...(organizationId ? { organizationId } : {}),
        ...(pendingIds
          ? { id: { in: pendingIds } }
          : {
              OR: [
                { publicId: { contains: needle, mode: 'insensitive' } },
                { buyerEmail: { contains: needle, mode: 'insensitive' } },
                { buyerName: { contains: needle, mode: 'insensitive' } },
                { items: { some: { tickets: { some: { code: needle } } } } },
              ],
            }),
      },
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        event: { select: { id: true, title: true, startsAt: true } },
        items: {
          include: {
            tickets: {
              select: {
                id: true,
                code: true,
                status: true,
                section: true,
                row: true,
                seatNumber: true,
              },
            },
          },
        },
      },
    });

    if (pendingIds) orders.sort((a, b) => pendingIds.indexOf(a.id) - pendingIds.indexOf(b.id));

    return orders.map((o) => {
      const ops = ((o as { posOps?: Record<string, unknown> }).posOps || {}) as {
        pickedUpAt?: string;
        pickedUpBy?: string;
      };
      return {
        orderId: o.id,
        publicId: o.publicId,
        buyerName: o.buyerName,
        buyerEmail: o.buyerEmail,
        total: Number(o.totalAmount),
        eventTitle: o.event.title,
        eventStartsAt: o.event.startsAt,
        channel: o.channel,
        pickedUpAt: ops.pickedUpAt || null,
        pickedUpBy: ops.pickedUpBy || null,
        tickets: o.items.flatMap((i) =>
          i.tickets.map((t) => ({
            code: t.code,
            status: t.status,
            seatInfo: [t.section, t.row, t.seatNumber].filter(Boolean).join('-') || 'GA',
          }))
        ),
      };
    });
  }

  async willcallFulfill(
    orderId: string,
    cashierId: string,
    terminalId?: string,
    organizationId?: string
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'COMPLETED') {
      throw new BadRequestException('Completed order required');
    }
    if (organizationId && order.organizationId !== organizationId) {
      // Misma respuesta que "no existe": no se confirma que el folio sea de otra org.
      throw new BadRequestException('Completed order required');
    }
    const prev = ((order as { posOps?: Record<string, unknown> }).posOps || {}) as Record<
      string,
      unknown
    >;
    if (prev.pickedUpAt) throw this.alreadyPickedUp(prev.pickedUpAt);
    const posOps = {
      ...prev,
      pickedUpAt: new Date().toISOString(),
      pickedUpBy: cashierId,
      pickupTerminalId: terminalId,
    };
    // Dos ventanillas a la vez: solo escribe quien leyó la orden sin cambios.
    const claimed = await this.prisma.order.updateMany({
      where: { id: orderId, updatedAt: order.updatedAt },
      data: { posOps } as never,
    });
    if (claimed.count !== 1) {
      const now = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { posOps: true },
      });
      const at = (now?.posOps as Record<string, unknown> | null)?.pickedUpAt;
      if (at) throw this.alreadyPickedUp(at);
      throw new ConflictException('La orden cambió mientras la entregabas. Búscala de nuevo.');
    }
    return { orderId, publicId: order.publicId, ...posOps };
  }

  private alreadyPickedUp(at: unknown) {
    const when = new Date(String(at));
    const text = Number.isNaN(when.getTime())
      ? ''
      : ` el ${new Intl.DateTimeFormat('es-MX', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'America/Mexico_City',
        }).format(when)}`;
    return new ConflictException(`Estos boletos ya se entregaron${text}.`);
  }

  async exchange(data: {
    orderId: string;
    sessionId: string;
    terminalId: string;
    cashierId: string;
    newOfferId?: string;
    newSeatIds?: string[];
    quantity?: number;
    paymentMethod: 'CASH' | 'CARD';
    managerPin?: string;
  }) {
    const old = await this.prisma.order.findUnique({
      where: { id: data.orderId },
      include: { items: true, event: true },
    });
    if (!old || old.status !== 'COMPLETED') {
      throw new BadRequestException('Completed order required');
    }
    // Primero se vende lo nuevo y solo después se anula lo viejo. Al revés, si el lugar nuevo ya
    // se había vendido, el cliente se quedaba sin ninguno de los dos.
    await this.assertVoidable(old, data);

    const offerId = data.newOfferId || old.items[0]?.offerId;
    if (!offerId) throw new BadRequestException('Offer required for exchange');

    const result = await this.quickCheckout(
      data.terminalId,
      data.sessionId,
      {
        eventId: old.eventId,
        offerId,
        seatIds: data.newSeatIds,
        quantity:
          data.quantity || data.newSeatIds?.length || old.items.reduce((s, i) => s + i.quantity, 0),
        paymentMethod: data.paymentMethod,
        cashierId: data.cashierId,
        buyerName: old.buyerName,
        buyerEmail: old.buyerEmail,
        buyerPhone: old.buyerPhone || undefined,
        clientSaleId: `exch-${old.id}-${randomUUID()}`,
      },
      undefined,
      { exchangeOf: old.id }
    );

    try {
      await this.voidOrder({
        orderId: old.id,
        sessionId: data.sessionId,
        cashierId: data.cashierId,
        reason: 'Exchange / upgrade',
        managerPin: data.managerPin,
      });
    } catch (err) {
      await this.abortFreshPosSale(result.orderId);
      throw err;
    }

    return {
      ...result,
      exchangedFrom: old.publicId,
      previousTotal: Number(old.totalAmount),
      delta: result.total - Number(old.totalAmount),
    };
  }

  async addCashDrop(
    sessionId: string,
    amount: number,
    cashierId: string,
    note?: string,
    managerPin?: string
  ) {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Invalid drop amount');
    }
    const session = await this.prisma.posCashierSession.findUnique({
      where: { id: sessionId },
      include: { terminal: true },
    });
    if (!session || session.status !== 'ACTIVE') {
      throw new BadRequestException('Active session required');
    }
    await this.assertManagerPin(session.terminal.organizationId, managerPin);
    const meta = (session.metadata as Record<string, unknown>) || {};
    const cashDrops = Array.isArray(meta.cashDrops) ? [...(meta.cashDrops as object[])] : [];
    cashDrops.push({
      amount,
      note: note || '',
      cashierId,
      at: new Date().toISOString(),
    });
    await this.prisma.posCashierSession.update({
      where: { id: sessionId },
      data: { metadata: { ...meta, cashDrops } },
    });
    return this.getSessionSummary(sessionId);
  }

  async setManagerPin(organizationId: string, pin: string, currentPin?: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new BadRequestException('Organization not found');
    const settings = ((org as { settings?: Record<string, unknown> }).settings || {}) as {
      managerPinHash?: string;
    };
    if (settings.managerPinHash) {
      await this.assertManagerPin(organizationId, currentPin);
    }
    const hash = this.hashPin(pin);
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: { ...settings, managerPinHash: hash } } as never,
    });
    return { ok: true };
  }

  /**
   * Revisión con supervisor de un cobro que la caja no pudo cerrar (24-12-2026): con el PIN del gerente se busca la
   * venta por su clave en el servidor y se dice qué hacer (`saleReviewDecision`). Nunca aparta ni cobra; deja un
   * registro con quién lo hizo, qué se encontró y cuánto pasó a devolución pendiente. Una venta que sigue PENDING
   * desde hace más de `POS_PENDING_STALE_MS` se cierra (`closeStalePosOrder`) y se libera: sin eso la caja quedaba
   * bloqueada hasta que el worker la cancelara, 24 h después de su vencimiento.
   */
  async reviewSale(
    data: {
      terminalId: string;
      clientSaleId: string;
      managerPin?: string;
      cashToRefund?: number;
      cardToRefund?: number;
      /** El turno que cobró; sin él, el abierto en la caja. */
      sessionId?: string;
      registraDevoluciones?: boolean;
    },
    organizationId: string | undefined,
    actorId: string
  ) {
    const terminal = await this.assertTerminalInOrg(data.terminalId, organizationId);
    await this.assertManagerPin(terminal.organizationId, data.managerPin);
    const clientSaleId = String(data.clientSaleId ?? '').trim();
    if (!clientSaleId) throw new BadRequestException('Falta la clave de la venta');
    let order = await this.prisma.order.findUnique({
      where: {
        organizationId_clientSaleId: { organizationId: terminal.organizationId, clientSaleId },
      },
      select: {
        id: true,
        publicId: true,
        status: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
      },
    });
    let closedStale = false;
    if (
      order?.status === 'PENDING' &&
      order.createdAt instanceof Date &&
      Date.now() - order.createdAt.getTime() >= POS_PENDING_STALE_MS
    ) {
      const closed = await this.closeStalePosOrder(order.id);
      closedStale = closed === 'CANCELLED';
      order.status = closed as typeof order.status;
    }
    let decision = saleReviewDecision(order);
    const monto = (n: unknown) => roundMoney2(Math.max(0, Number(n) || 0));
    let venta: VistaDeVenta | null = null;
    if (decision === 'RELEASE') {
      // Con el candado de la venta: ningún cobro con esta clave puede estar creando la orden, y el que llegue después
      // encuentra la venta anulada.
      const cierre = await this.aSolasConLaVenta(terminal.organizationId, clientSaleId, (tx) =>
        this.anularVenta(tx, {
          organizationId: terminal.organizationId,
          clientSaleId,
          terminalId: terminal.id,
          actorId,
          cash: monto(data.cashToRefund),
          card: monto(data.cardToRefund),
          // Cero y cero dichos por la caja: no cobró. Sin decirlos, el monto queda por confirmar.
          sinCobro: data.cashToRefund === 0 && data.cardToRefund === 0,
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : undefined,
          registra: data.registraDevoluciones === true,
        })
      );
      decision = cierre.decision;
      if (cierre.order) order = cierre.order;
      venta = cierre.venta;
    }
    await this.prisma.auditEvent.create({
      data: {
        action: 'POS_SALE_REVIEW',
        entityType: 'PosSale',
        entityId: clientSaleId,
        organizationId: terminal.organizationId,
        userId: actorId,
        metadata: {
          terminalId: terminal.id,
          decision,
          orderStatus: order?.status ?? null,
          publicId: order?.publicId ?? null,
          ...(closedStale ? { closedStalePending: true } : {}),
          cashToRefund: decision === 'RELEASE' ? monto(data.cashToRefund) : 0,
          cardToRefund: decision === 'RELEASE' ? monto(data.cardToRefund) : 0,
        },
      },
    });
    return {
      decision,
      publicId: order?.publicId ?? null,
      status: order?.status ?? null,
      totalAmount: order ? roundMoney2(Number(order.totalAmount)) : null,
      currency: order ? String(order.currency) : null,
      venta,
    };
  }

  /** Dentro del candado: si de verdad no hay venta vigente, la venta queda cerrada por el gerente. */
  private async anularVenta(
    tx: Prisma.TransactionClient,
    p: {
      organizationId: string;
      clientSaleId: string;
      terminalId: string;
      actorId: string;
      cash: number;
      card: number;
      sinCobro: boolean;
      sessionId?: string;
      registra: boolean;
    }
  ) {
    const where = claveDeVenta(p.organizationId, p.clientSaleId);
    const order = await tx.order.findUnique({
      where,
      select: { ...ORDEN_DE_VENTA, createdAt: true },
    });
    const decision = saleReviewDecision(order);
    if (decision !== 'RELEASE') return { decision, order, venta: null };
    const cerrada = {
      motivo: 'Liberada por el gerente en la caja',
      cerradaEn: new Date(),
      cerradaPor: 'GERENTE' as const,
      cerradaUsuario: p.actorId,
      orderId: order?.id ?? null,
    };
    const fila = await tx.posVenta.findUnique({ where });
    const delTurno = { id: true, cashierId: true, status: true } as const;
    const abierto = await tx.posCashierSession.findFirst({
      where: { terminalId: p.terminalId, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
      select: delTurno,
    });
    // El turno que queda escrito en la fila se toma antes de escribir: no se cierra mientras se anota.
    // La señal «registra lo que devuelve» solo vale si ese turno sigue abierto y es de quien revisa.
    const senalDe = async (sessionId: string | null | undefined) => {
      const vivo = await turnoVivo(tx, sessionId);
      return p.registra && vivo?.terminalId === p.terminalId ? { registraDevoluciones: true } : {};
    };
    if (!fila) {
      const turno =
        (p.sessionId
          ? await tx.posCashierSession.findFirst({
              where: { id: p.sessionId, terminalId: p.terminalId },
              select: delTurno,
            })
          : null) ?? abierto;
      const deOrden = order ? datosDeOrden(order) : null;
      // Con orden, el turno que cuenta es el suyo, no el de la caja que la revisa.
      const senal = await senalDe(deOrden ? deOrden.sessionId : turno?.id);
      await tx.posVenta.create({
        data: {
          ...cerrada,
          ...senal,
          organizationId: p.organizationId,
          clientSaleId: p.clientSaleId,
          terminalId: p.terminalId,
          sessionId: turno?.id ?? null,
          cashierId: turno?.cashierId ?? null,
          // Sin cobro dicho por la caja, cero. Sin montos dichos queda «por confirmar», nunca en cero por no saberlo.
          ...(p.sinCobro
            ? { monto: 0, sinCobro: true }
            : { monto: roundMoney2(p.cash + p.card) || null, efectivo: p.cash }),
          forma: p.card > 0 && p.cash > 0 ? 'MIXED' : p.card > 0 ? 'CARD' : 'CASH',
          holdIds: [],
          // Con orden, monto, forma y dueño son los suyos, diga lo que diga la caja: nunca «sin cobro».
          ...deOrden,
        },
      });
    } else if (!fila.cerradaEn) {
      const deOrden = order ? datosDeOrden(order) : null;
      const senal = await senalDe(fila.sessionId ?? deOrden?.sessionId);
      await tx.posVenta.update({
        where: { id: fila.id },
        data: {
          ...(deOrden
            ? {
                ...deOrden,
                // Sin asiento manda lo que la terminal dijo; el turno que la cobró no cambia.
                ...(cobroAsentado(order!.payment) || fila.monto == null
                  ? {}
                  : { monto: fila.monto, efectivo: fila.efectivo }),
                sessionId: fila.sessionId ?? deOrden.sessionId,
              }
            : {}),
          ...cerrada,
          ...senal,
        },
      });
    }
    const leida = await leerVenta(tx, p.organizationId, p.clientSaleId);
    return { decision, order, venta: vistaDeVenta({ ...leida, venta: leida.venta! }) };
  }

  /**
   * Las ventas del turno que el servidor no da por vendidas ni devueltas (sin registrar, por devolver, anuladas), y las
   * declaradas sin cobro, con su monto, referencia y motivo. `undefined` = el turno no deja ninguna.
   */
  private async ventasSinCerrar(organizationId: string, sessionId: string, terminalId: string) {
    const abiertas: EstadoDeVenta[] = ['SIN_REGISTRAR', 'POR_DEVOLVER', 'ANULADA'];
    const filas = await this.prisma.posVenta.findMany({
      // También las que quedaron sin turno en esta caja.
      where: { organizationId, OR: [{ sessionId }, { sessionId: null, terminalId }] },
      orderBy: { createdAt: 'asc' },
      select: { clientSaleId: true },
    });
    const leidas = await leerVentas(
      this.prisma,
      organizationId,
      filas.map((f) => f.clientSaleId)
    );
    const ventas = filas.flatMap((f) => {
      const leida = leidas.get(f.clientSaleId)!;
      if (!leida.venta) return [];
      const venta = vistaDeVenta({ ...leida, venta: leida.venta });
      return abiertas.includes(venta.estado) ? [venta] : [];
    });
    if (!ventas.length) return undefined;
    const conCobro = ventas.filter((v) => !v.sinCobro);
    // Lo que falta por registrar o por devolver; lo ya devuelto a medias no vuelve a contar.
    const pendiente = (v: VistaDeVenta) =>
      v.estado === 'SIN_REGISTRAR' || v.porDevolver == null
        ? v.monto
        : roundMoney2(v.porDevolver + v.porRegistrar);
    const porMoneda = new Map<string, number>();
    for (const v of conCobro) {
      const monto = pendiente(v);
      if (monto == null) continue;
      porMoneda.set(v.moneda, roundMoney2((porMoneda.get(v.moneda) ?? 0) + monto));
    }
    return {
      cuantas: conCobro.length,
      montos: [...porMoneda].map(([currency, amount]) => ({ currency, amount })),
      porConfirmar: conCobro.filter((v) => pendiente(v) == null).length,
      sinCobro: ventas.length - conCobro.length,
      ventas: ventas.map((v) => ({
        clientSaleId: v.clientSaleId,
        estado: v.estado,
        monto: v.monto,
        porDevolver: v.porDevolver,
        moneda: v.moneda,
        forma: v.forma,
        referencia: v.referencia,
        sinReferenciaMotivo: v.sinReferenciaMotivo,
        motivo: v.motivo,
        sinCobro: v.sinCobro,
      })),
    };
  }

  /** La venta anotada con su estado de hoy (lectura sin candados). */
  private async filaDeCaja(organizationId: string, clientSaleId: string): Promise<FilaAlDia | null> {
    const where = claveDeVenta(organizationId, clientSaleId);
    if (!(await this.prisma.posVenta.findUnique({ where }))) return null;
    const leida = await leerVenta(this.prisma, organizationId, clientSaleId);
    return leida.venta
      ? { ...leida.venta, estado: estadoDe(leida), conBoletos: cuentaDe(leida).conBoletos }
      : null;
  }

  /**
   * El servidor rechaza en firme una venta anotada: queda por devolver y contesta 409. Si otra petición con la misma
   * clave ya la vendió (o la tiene en proceso), no toca nada y manda el error de siempre.
   */
  private async rechazarEnFirme(
    anotada: FilaAlDia | null,
    motivo: string,
    enEfectivo: number | null
  ) {
    if (anotada?.estado !== 'SIN_REGISTRAR') return;
    const { organizationId, clientSaleId } = anotada;
    const estado = await this.aSolasConLaVenta(organizationId, clientSaleId, async (tx) => {
      const leida = await leerVenta(tx, organizationId, clientSaleId);
      const suOrden = leida.orden?.status;
      if (suOrden && !(ESTADOS_SIN_BOLETOS as readonly string[]).includes(suOrden)) return null;
      if (leida.venta && !leida.venta.cerradaEn) {
        leida.venta = await tx.posVenta.update({
          where: { id: leida.venta.id },
          data: {
            cerradaEn: new Date(),
            cerradaPor: 'SERVIDOR',
            motivo,
            ...(enEfectivo ? { rechazadaEnEfectivo: enEfectivo } : {}),
          },
        });
      }
      return { estado: estadoDe(leida), leida };
    });
    if (estado && VENTA_CERRADA.includes(estado.estado)) {
      throw ventaCerrada(estado.estado, estado.leida);
    }
  }

  /**
   * Vuelve a apartar con el candado de la venta: dos intentos a la vez no se quitan los lugares entre sí. El segundo usa
   * lo que apartó el primero, que queda en la fila.
   */
  private reapartarASolas(
    organizationId: string,
    clientSaleId: string,
    data: { eventId: string; offerId: string; holdIds: string[] },
    venta: { cashierId: string; sessionId: string }
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearVenta(tx, organizationId, clientSaleId);
        const fila = await tx.posVenta.findUnique({
          where: claveDeVenta(organizationId, clientSaleId),
          select: { id: true, holdIds: true },
        });
        const actuales = fila?.holdIds?.length ? fila.holdIds : data.holdIds;
        if (!(await this.apartadosVencidos(actuales))) return { holdIds: actuales, nuevos: [] };
        const nuevos = await this.reapartar(
          { ...data, holdIds: actuales },
          venta,
          organizationId
        );
        if (!fila || !nuevos) return { holdIds: data.holdIds, nuevos: [] as string[] };
        await tx.posVenta.update({ where: { id: fila.id }, data: { holdIds: nuevos } });
        return { holdIds: nuevos, nuevos };
      },
      { timeout: 20_000 }
    );
  }

  /** Definitivo: el lugar ya se vendió o se retiró. Apartado por otro o pagándose todavía puede volver. */
  private async lugarPerdido(
    data: { eventId: string; offerId: string; seatIds?: string[]; quantity?: number },
    anotada: PosVenta
  ) {
    const apartados = anotada.holdIds?.length
      ? await this.prisma.seatHold.findMany({
          where: { id: { in: anotada.holdIds }, eventId: data.eventId },
          select: { seatId: true },
        })
      : [];
    const butacas = [
      ...new Set(
        data.seatIds?.length
          ? data.seatIds
          : apartados.map((h) => h.seatId).filter((s): s is string => !!s)
      ),
    ];
    const vivo = { in: ['AVAILABLE' as const, 'HELD' as const] };
    if (butacas.length) {
      const vivas = await this.prisma.ticket.findMany({
        where: { eventId: data.eventId, seatId: { in: butacas }, status: vivo },
        select: { seatId: true },
      });
      return new Set(vivas.map((t) => t.seatId)).size < butacas.length;
    }
    const cuantos = apartados.length || Number(data.quantity) || 1;
    const quedan = await this.prisma.ticket.count({
      where: { eventId: data.eventId, offerId: data.offerId, status: vivo },
    });
    return quedan < cuantos;
  }

  private async apartadosVencidos(holdIds: string[]) {
    const vivos = await this.prisma.seatHold.count({
      where: { id: { in: holdIds }, status: 'ACTIVE', expiresAt: { gt: new Date() } },
    });
    return vivos < new Set(holdIds).size;
  }

  /**
   * Los mismos lugares de la venta, apartados otra vez (conservan su reloj y su tope de 45 min). Nunca otros: si alguno
   * ya no está libre, lanza. `null` = esos apartados no son de esta venta; contesta la revisión de siempre.
   */
  private async reapartar(
    data: { eventId: string; offerId: string; holdIds?: string[] },
    venta: { cashierId: string; sessionId: string },
    organizationId: string
  ): Promise<string[] | null> {
    const ids = [...new Set(data.holdIds)];
    const antes = await this.prisma.seatHold.findMany({
      where: {
        id: { in: ids },
        eventId: data.eventId,
        offerId: data.offerId,
        sessionId: venta.sessionId,
        cashierId: venta.cashierId,
        event: { organizationId },
      },
      select: { id: true, status: true, seatId: true },
    });
    if (antes.length !== ids.length || antes.some((h) => h.status === 'CONVERTED')) return null;
    await Promise.allSettled(
      antes.filter((h) => h.status === 'ACTIVE').map((h) => this.inventory.releaseHold(h.id))
    );
    const butacas = antes.map((h) => h.seatId).filter((s): s is string => !!s);
    const nuevo = await this.inventory.createHold({
      eventId: data.eventId,
      offerId: data.offerId,
      ...(butacas.length === antes.length ? { seatIds: butacas } : { quantity: antes.length }),
      sessionId: venta.sessionId,
      channel: SalesChannel.TAQUILLA,
      cashierId: venta.cashierId,
      heredaDe: ids,
    });
    return nuevo.holds.map((h) => h.id);
  }

  /**
   * Cierra una venta de caja PENDING abandonada. Toma el mismo candado que la liquidación (`SELECT … FOR UPDATE` sobre
   * la orden) y solo cancela si sigue PENDING: si la liquidación ganó, la orden ya está COMPLETED y se devuelve eso; si
   * la liquidación llega después, encuentra la orden cancelada y la pasa a «por devolver» (nunca vende sin cobro ni cobra
   * sin venta). Los apartados vencen solos; aquí no se sueltan para no pisar un lugar que ya apartó otra caja.
   */
  private async closeStalePosOrder(orderId: string): Promise<string> {
    return await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findUnique({
        where: { id: orderId },
        select: { status: true },
      });
      if (current?.status !== 'PENDING') return String(current?.status ?? 'CANCELLED');
      const moved = await tx.order.updateMany({
        where: { id: orderId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      if (moved.count !== 1) return 'CANCELLED';
      await tx.paymentIntent.updateMany({
        where: { orderId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      return 'CANCELLED';
    });
  }

  async verifyManagerPin(organizationId: string, pin: string) {
    await this.assertManagerPin(organizationId, pin);
    return { ok: true };
  }

  /**
   * Una venta de la cola que no se pudo registrar ya se cobró: queda SIN_REGISTRAR con su monto, a la vista en las ventas
   * del turno y en el corte, hasta que suba o alguien la resuelva. Si no se puede anotar, la cola la conserva igual.
   */
  private async anotarSinSubir(
    terminal: { id: string; organizationId: string },
    txn: { sessionId: string; checkoutData: unknown },
    clientSaleId: string,
    porque: string,
    quienSube?: string
  ) {
    try {
      const co = (txn.checkoutData ?? {}) as Parameters<typeof montoDeLaCola>[0] & {
        eventId?: string;
        paymentMethod?: string;
        registraDevoluciones?: boolean;
      };
      const turno = await this.prisma.posCashierSession.findUnique({
        where: { id: String(txn.sessionId ?? '') },
        select: { id: true, terminalId: true, cashierId: true },
      });
      const evento = await this.prisma.event.findFirst({
        where: { id: String(co.eventId ?? ''), organizationId: terminal.organizationId },
        select: { currency: true },
      });
      const suyo = turno?.terminalId === terminal.id ? turno : null;
      const formas = new Set((co.paymentParts ?? []).map((p) => (p as { method?: string }).method));
      const motivo = `No se pudo registrar al subirla: ${porque}`.slice(0, 300);
      const where = claveDeVenta(terminal.organizationId, clientSaleId);
      await this.aSolasConLaVenta(terminal.organizationId, clientSaleId, async (tx) => {
        const fila = await tx.posVenta.findUnique({ where });
        if (fila) {
          if (!fila.cerradaEn) {
            await tx.posVenta.update({ where: { id: fila.id }, data: { motivo } });
          }
          return;
        }
        // Con orden viva contesta ella. Deshecha y sin reembolsar (cobró de más, se cerró por vieja), ese dinero no
        // quedaría a la vista en ningún lado: se anota y la cuenta dice que se debe.
        const orden = await tx.order.findUnique({ where, select: ORDEN_DE_VENTA });
        const deshecha =
          orden?.status === 'FAILED' || (orden?.status === 'CANCELLED' && !orden.refundedAt);
        if (orden && !deshecha) return;
        const monto = montoDeLaCola(co);
        const efectivo = efectivoDeOrden({
          paymentMethod: co.paymentMethod ?? 'CASH',
          posOps: { paymentParts: co.paymentParts },
          totalAmount: monto ?? 0,
        });
        const deOrden = orden ? datosDeOrden(orden) : null;
        await tx.posVenta.create({
          data: {
            organizationId: terminal.organizationId,
            clientSaleId,
            terminalId: terminal.id,
            sessionId: suyo?.id ?? null,
            // Nunca sin cajero: con él, quien cobró la puede volver a subir sin PIN.
            cashierId: turno?.cashierId ?? quienSube ?? null,
            monto,
            efectivo,
            ...(evento?.currency ? { moneda: evento.currency } : {}),
            forma:
              formas.has('CASH') && formas.has('CARD')
                ? 'MIXED'
                : co.paymentMethod === 'CARD'
                  ? 'CARD'
                  : 'CASH',
            motivo,
            holdIds: [],
            ...(co.registraDevoluciones === true ? { registraDevoluciones: true } : {}),
            // Con orden, forma y dueño son los suyos; el monto, el del asiento o lo que cobró la caja. `orderId` queda
            // vacío: solo lo pone quien la registra.
            ...(deOrden
              ? {
                  ...deOrden,
                  ...(cobroAsentado(orden!.payment) || monto == null ? {} : { monto, efectivo }),
                  sessionId: suyo?.id ?? deOrden.sessionId,
                  orderId: null,
                }
              : {}),
          },
        });
      });
    } catch (e) {
      this.logger.warn(`Venta sin red sin anotar (${clientSaleId}): ${(e as Error).message}`);
    }
  }

  async handoff(data: {
    sessionId: string;
    fromCashierId: string;
    toCashierId: string;
    openingCash?: number;
    closingCashCounted?: number;
    managerPin?: string;
  }) {
    const session = await this.prisma.posCashierSession.findUnique({
      where: { id: data.sessionId },
      include: { terminal: true },
    });
    if (!session) throw new BadRequestException('Session not found');
    await this.assertManagerPin(session.terminal.organizationId, data.managerPin);

    // El cajero entrante se escribe como id o correo. Se resuelve ANTES de
    // cerrar: antes un correo llegaba tal cual a `cashierShift.userId` (FK a
    // User), fallaba DESPUÉS de cerrar el turno saliente y la caja quedaba sin
    // turno abierto.
    const wanted = data.toCashierId?.trim() ?? '';
    const incoming = wanted
      ? await this.prisma.user.findFirst({
          where: {
            organizationId: session.terminal.organizationId,
            OR: [{ id: wanted }, { email: { equals: wanted, mode: 'insensitive' } }],
          },
          select: { id: true },
        })
      : null;
    if (!incoming) {
      throw new BadRequestException(
        'El cajero entrante no existe en esta organización. Escribe su correo.'
      );
    }

    const closed = await this.endCashierSession(
      data.sessionId,
      session.cashierId,
      data.closingCashCounted,
      data.managerPin
    );

    const next = await this.startCashierSession(
      session.terminalId,
      incoming.id,
      data.openingCash ?? closed.expectedCash
    );

    return { closed, next };
  }

  /**
   * «Esperan tu decisión»: las ventas sin red que algún corte dejó sin registrar. Salen de la lista cuando la venta sube
   * (orden cobrada o ya devuelta) o cuando alguien la atiende con una nota.
   */
  async listPendingSales(organizationId: string) {
    const cierres = await this.prisma.auditEvent.findMany({
      where: { organizationId, action: CIERRE_CON_PENDIENTES },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const esperan = new Map<
      string,
      VentaPendiente & {
        sessionId: string | null;
        caja: string | null;
        cajeroId: string;
        cerradoEn: Date;
        motivoCierre: string;
      }
    >();
    for (const cierre of cierres) {
      const meta = (cierre.metadata ?? {}) as {
        caja?: string;
        motivo?: string;
        ventas?: unknown;
      };
      for (const venta of ventasPendientes(meta.ventas)) {
        // El corte más reciente manda (la venta puede venir en dos).
        if (esperan.has(venta.clientSaleId)) continue;
        esperan.set(venta.clientSaleId, {
          ...venta,
          sessionId: cierre.entityId,
          caja: meta.caja ?? null,
          cajeroId: cierre.userId ?? '',
          cerradoEn: cierre.createdAt,
          motivoCierre: meta.motivo ?? '',
        });
      }
    }
    // Devueltas en una caja sin conexión: esperan al gerente aunque ningún corte las haya dejado.
    const sinRegistrar = await this.prisma.posDevolucion.findMany({
      where: { organizationId, porRegistrar: true },
      orderBy: { createdAt: 'asc' },
    });
    const deCaja = new Map<string, number>();
    for (const d of sinRegistrar) {
      deCaja.set(d.clientSaleId, (deCaja.get(d.clientSaleId) ?? 0) + enCentavos(d.monto ?? 0));
    }
    const sueltas = [...deCaja.keys()].filter((id) => !esperan.has(id));
    if (sueltas.length) {
      const [ventas, cajas] = await Promise.all([
        this.prisma.posVenta.findMany({
          where: { organizationId, clientSaleId: { in: sueltas } },
        }),
        this.prisma.posTerminal.findMany({
          where: { organizationId },
          select: { id: true, name: true },
        }),
      ]);
      for (const venta of ventas) {
        const d = sinRegistrar.find((x) => x.clientSaleId === venta.clientSaleId)!;
        esperan.set(venta.clientSaleId, {
          clientSaleId: venta.clientSaleId,
          total: Number(venta.monto ?? 0),
          forma: venta.forma as Forma,
          creada: venta.createdAt.toISOString(),
          razon: 'Devuelta en la caja sin conexión: falta que un gerente la registre.',
          sessionId: d.sessionId,
          caja: cajas.find((c) => c.id === d.terminalId)?.name ?? null,
          cajeroId: d.userId,
          cerradoEn: d.createdAt,
          motivoCierre: 'devolución sin registrar',
        });
      }
    }
    const ids = [...esperan.keys()];
    if (!ids.length) return [];
    const [registradas, atendidas] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          organizationId,
          clientSaleId: { in: ids },
          status: { in: ['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED'] },
        },
        select: { clientSaleId: true },
      }),
      this.prisma.auditEvent.findMany({
        where: { organizationId, action: VENTA_ATENDIDA, entityId: { in: ids } },
        select: { entityId: true },
      }),
    ]);
    // Con una devolución sin registrar siguen en la lista, digan lo que digan.
    for (const id of [
      ...registradas.map((o) => o.clientSaleId ?? ''),
      ...atendidas.map((a) => a.entityId ?? ''),
    ]) {
      if (!deCaja.has(id)) esperan.delete(id);
    }
    const quien = (v: { vendedorId?: string; cajeroId: string }) => v.vendedorId ?? v.cajeroId;
    const nombres = await this.cashierNames([...esperan.values()].map(quien));
    return [...esperan.values()].map((v) => ({
      ...v,
      cajero: nombres.get(quien(v)) ?? null,
      ...(deCaja.has(v.clientSaleId) ? { porRegistrar: enPesos(deCaja.get(v.clientSaleId)!) } : {}),
    }));
  }

  /** La nota con la que alguien ya resolvió esa venta sin red; `null` si nadie lo ha hecho. */
  /** Subir una venta sin red y darla por devuelta no se cruzan: cada lado decide a solas, en una transacción corta. */
  private aSolasConLaVenta<T>(
    organizationId: string,
    clientSaleId: string,
    decidir: (tx: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await bloquearVenta(tx, organizationId, clientSaleId);
      return decidir(tx);
    });
  }

  /**
   * Anota que la venta sin red ya se resolvió (el dinero se devolvió): asienta solo lo que se debe en este momento; si
   * después llega más dinero, la venta vuelve a deber. No se anota si la caja la está subiendo ni si el servidor ya la
   * tiene. Ver la marca `VENTA_SUBIENDO` en la sincronización.
   */
  private async darPorResuelta(
    organizationId: string,
    clientSaleId: string,
    userId: string,
    metadata: Prisma.InputJsonObject
  ) {
    const clave = { organizationId_clientSaleId: { organizationId, clientSaleId } };
    // Una venta que se quedó a medias hace rato se cierra, igual que en la revisión de la caja.
    const atorada = await this.prisma.order.findUnique({
      where: clave,
      select: { id: true, status: true, createdAt: true },
    });
    if (
      atorada?.status === 'PENDING' &&
      Date.now() - atorada.createdAt.getTime() >= POS_PENDING_STALE_MS
    ) {
      await this.closeStalePosOrder(atorada.id);
    }
    await this.aSolasConLaVenta(organizationId, clientSaleId, async (tx) => {
      // La marca de subida se lee antes que la orden: si la subida termina en medio, la orden ya se ve.
      const subiendo = await tx.auditEvent.findFirst({
        where: {
          organizationId,
          action: VENTA_SUBIENDO,
          entityId: clientSaleId,
          createdAt: { gt: new Date(Date.now() - SUBIDA_VIVE_MS) },
        },
        select: { id: true },
      });
      // Con el candado de la orden, como los reembolsos del panel: el dinero sale una sola vez.
      const leida = await leerVentaBloqueada(tx, organizationId, clientSaleId);
      const { orden } = leida;
      const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
      const declarado = Number(metadata.total) > 0 ? enCentavos(metadata.total) : null;
      // La cuenta de la venta ya dada por cerrada: lo que se debe en este momento.
      const cuenta = cuentaDeVenta({
        orden,
        venta: {
          ...(leida.venta ?? { monto: declarado == null ? null : enPesos(declarado) }),
          cerradaEn: true,
        },
        devoluciones: leida.devoluciones,
      });
      const atendida = (await this.ventaResuelta(organizationId, clientSaleId, tx)) !== null;
      // Resuelta antes y sin dinero nuevo: no hay nada que hacer.
      if (atendida && cuenta.porDevolver === 0 && !cuenta.porRegistrar) return;
      if (subiendo) {
        throw new ConflictException({
          statusCode: 409,
          code: 'SALE_SYNCING',
          message:
            'Esa venta se está subiendo ahora. No devuelvas el dinero: espera un momento y vuelve a revisar.',
        });
      }
      const decision = saleReviewDecision(orden);
      if (decision !== 'RELEASE') {
        throw new ConflictException(
          decision === 'PENDING'
            ? {
                statusCode: 409,
                code: 'ORDER_PENDING',
                publicId: orden?.publicId,
                message:
                  'La venta sigue en proceso en el servidor: todavía no devuelvas el dinero. Vuelve a revisar en unos minutos.',
              }
            : {
                statusCode: 409,
                code: 'SALE_REGISTERED',
                publicId: orden?.publicId,
                message:
                  'El servidor sí tiene esta venta: no devuelvas el dinero. Búscala en Buscar.',
              }
        );
      }
      exigirSinReembolsoEnCurso(cuenta);
      // El turno que cobró lo dice el servidor; el que manda la caja solo vale para una venta que no conocía.
      const cobro = leida.venta?.sessionId ?? (orden ? (turnoDeLaOrden(orden) ?? null) : null);
      const dicho =
        !cobro && texto(metadata.terminalId)
          ? await tx.posCashierSession.findFirst({
              where: {
                id: texto(metadata.sessionId) ?? '',
                terminalId: texto(metadata.terminalId)!,
              },
              select: { id: true },
            })
          : null;
      const suTurno = cobro ?? dicho?.id ?? null;
      // El candado del turno va antes de escribir en él: no se cierra mientras se resuelve.
      const vivo = await turnoVivo(tx, suTurno);
      if (!atendida) {
        await tx.auditEvent.create({
          data: {
            organizationId,
            userId,
            action: VENTA_ATENDIDA,
            entityType: VENTA_PENDIENTE,
            entityId: clientSaleId,
            metadata: { ...metadata, ...(metadata.desde === 'caja' ? { sessionId: suTurno } : {}) },
          },
        });
      }
      const desdeCaja = metadata.desde === 'caja';
      const terminalId = texto(metadata.terminalId);
      const cierre = {
        cerradaEn: new Date(),
        cerradaPor: 'DEVOLUCION' as const,
        cerradaUsuario: userId,
      };
      let venta = leida.venta;
      if (!venta) {
        const forma = texto(metadata.forma) ?? 'CASH';
        const monto = declarado == null ? null : enPesos(declarado);
        venta = await tx.posVenta.create({
          data: {
            ...cierre,
            organizationId,
            clientSaleId,
            terminalId,
            sessionId: suTurno,
            monto,
            efectivo: forma === 'CASH' ? (monto ?? 0) : 0,
            forma,
            motivo: texto(metadata.nota),
            holdIds: [],
            // Con orden, monto, forma y dueño son los suyos.
            ...(orden ? datosDeOrden(orden) : {}),
          },
        });
      } else if (!venta.cerradaEn) {
        venta = await tx.posVenta.update({ where: { id: venta.id }, data: cierre });
      }
      const resolucion = decidirResolucion(cuenta, declarado);
      if (resolucion.tipo === 'ASENTAR') {
        const forma = orden ? formaDeVenta(orden) : (venta.forma as Forma);
        // Del cajón sale solo si se resolvió en la caja y la venta entró en efectivo.
        const delCajon =
          !desdeCaja || resolucion.monto == null
            ? 0
            : forma === 'CASH'
              ? resolucion.monto
              : forma === 'MIXED'
                ? Math.min(resolucion.monto, enCentavos(venta.efectivo))
                : 0;
        // La salida cae en el turno que cobró; si ya cerró, el efectivo sale del cajón de ahora.
        const cobroVivo = desdeCaja ? vivo : null;
        const turno =
          cobroVivo ??
          (delCajon > 0 && terminalId ? await turnoAbiertoDe(tx, terminalId, userId) : null);
        await tx.posDevolucion.create({
          data: {
            organizationId,
            clientSaleId,
            llave: `resuelta:${leida.devoluciones.length + 1}`,
            tipo: 'RESUELTA',
            monto: resolucion.monto == null ? null : enPesos(resolucion.monto),
            delCajon: enPesos(delCajon),
            moneda: venta.moneda,
            forma,
            motivo: texto(metadata.nota),
            terminalId: desdeCaja ? terminalId : null,
            sessionId: turno?.id ?? null,
            userId,
          },
        });
      }
      // Resolverla registra también lo que se devolvió sin conexión.
      await registrarPendientes(tx, organizationId, clientSaleId, userId, texto(metadata.nota));
      if (orden) await saldarOrden(tx, orden.id);
    });
  }

  private async ventaResuelta(
    organizationId: string,
    clientSaleId: string,
    db: Prisma.TransactionClient = this.prisma
  ) {
    const hecha = await db.auditEvent.findFirst({
      where: { organizationId, action: VENTA_ATENDIDA, entityId: clientSaleId },
      select: { metadata: true },
    });
    if (!hecha) return null;
    return String((hecha.metadata as { nota?: unknown } | null)?.nota ?? '');
  }

  /**
   * La caja devuelve el dinero o anula una venta sin red que el servidor no aceptó: PIN de gerente y motivo, queda en la
   * bitácora y esa venta ya no se puede registrar. Si el servidor sí la tiene, no se deja: el dinero no se devuelve.
   */
  async resolvePendingSale(
    data: {
      terminalId: string;
      clientSaleId: string;
      managerPin?: string;
      motivo?: string;
      sessionId?: string;
      total?: number;
      forma?: string;
      detalle?: string;
    },
    organizationId: string | undefined,
    actorId: string
  ) {
    const terminal = await this.assertTerminalInOrg(data.terminalId, organizationId);
    const nota = motivoObligatorio(data.motivo);
    await this.assertManagerPin(terminal.organizationId, data.managerPin);
    const [venta] = ventasPendientes([data]);
    if (!venta) throw new BadRequestException('Falta la clave de la venta');
    const order = await this.prisma.order.findUnique({
      where: {
        organizationId_clientSaleId: {
          organizationId: terminal.organizationId,
          clientSaleId: venta.clientSaleId,
        },
      },
      select: { status: true, publicId: true },
    });
    if (saleReviewDecision(order) !== 'RELEASE') {
      throw new ConflictException({
        statusCode: 409,
        code: 'SALE_REGISTERED',
        publicId: order?.publicId,
        message: 'El servidor sí tiene esta venta: no devuelvas el dinero. Búscala en Buscar.',
      });
    }
    // Aunque ya conste atendida: si llegó dinero nuevo, se vuelve a resolver.
    await this.darPorResuelta(terminal.organizationId, venta.clientSaleId, actorId, {
      nota,
      desde: 'caja',
      terminalId: terminal.id,
      sessionId: data.sessionId ?? null,
      total: venta.total,
      forma: venta.forma,
      detalle: venta.detalle ?? null,
    });
    return { ok: true };
  }

  /** Administración ya decidió qué hacer con esa venta: deja nota y sale de la lista. */
  async attendPendingSale(
    organizationId: string,
    clientSaleId: string,
    userId: string,
    nota?: string
  ) {
    const texto = motivoObligatorio(nota);
    const esperan = await this.listPendingSales(organizationId);
    let venta: { total: number; forma: string } | undefined = esperan.find(
      (v) => v.clientSaleId === clientSaleId
    );
    if (!venta) {
      // Atendida antes, pero llegó dinero después: sigue esperando que alguien lo resuelva.
      const leida = await leerVenta(this.prisma, organizationId, clientSaleId);
      if (leida.venta && cuentaDe(leida).porDevolver !== 0) {
        venta = { total: Number(leida.venta.monto ?? 0), forma: leida.venta.forma };
      }
    }
    if (!venta) throw new NotFoundException('Esa venta ya no espera decisión.');
    await this.darPorResuelta(organizationId, clientSaleId, userId, {
      nota: texto,
      total: venta.total,
      forma: venta.forma,
    });
    return { ok: true };
  }

  async listZReports(organizationId: string, take = 30) {
    const terminals = await this.prisma.posTerminal.findMany({
      where: { organizationId },
      select: { id: true, name: true },
    });
    const ids = terminals.map((t) => t.id);
    const sessions = await this.prisma.posCashierSession.findMany({
      where: { terminalId: { in: ids }, status: 'CLOSED' },
      orderBy: { endedAt: 'desc' },
      take,
    });
    const nombres = await this.cashierNames(sessions.map((s) => s.cashierId));
    const despues = await this.despuesDelCorte(organizationId, sessions);
    return sessions.map((s) => ({
      sessionId: s.id,
      terminalId: s.terminalId,
      terminalName: terminals.find((t) => t.id === s.terminalId)?.name,
      cashierId: s.cashierId,
      /** Quién cerró el turno (el cajero de la sesión). */
      cashierName: nombres.get(s.cashierId) ?? null,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      report: sinDetalleDeVentas(s.metadata),
      ...despues.get(s.id),
    }));
  }

  /**
   * Lo que un corte ya cerrado no trae y hace falta para cuadrar el efectivo que se apartó: ventas sin red de ese turno
   * que subieron después (`registradasDespues`) y las que se resolvieron en la caja (`resueltas`).
   */
  private async despuesDelCorte(
    organizationId: string,
    sessions: Array<{ id: string; cashierId: string; startedAt: Date; endedAt: Date | null }>
  ) {
    const fin = new Map(sessions.flatMap((s) => (s.endedAt ? [[s.id, s.endedAt] as const] : [])));
    const out = new Map<
      string,
      {
        registradasDespues?: { cuantas: number; efectivo: number };
        resueltas?: { cuantas: number; total: number };
      }
    >();
    if (!fin.size) return out;
    const desde = new Date(Math.min(...[...fin.values()].map((d) => d.getTime())));
    const abiertos = new Date(Math.min(...sessions.map((s) => +(s.startedAt ?? desde))));
    const [ordenes, resueltas] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          organizationId,
          channel: SalesChannel.TAQUILLA,
          status: 'COMPLETED',
          cashierId: { in: sessions.map((s) => s.cashierId) },
          createdAt: { gt: desde },
        },
        select: {
          createdAt: true,
          totalAmount: true,
          paymentMethod: true,
          posOps: true,
        },
      }),
      this.prisma.auditEvent.findMany({
        where: {
          organizationId,
          action: VENTA_ATENDIDA,
          entityType: VENTA_PENDIENTE,
          // Se resuelve durante el turno o después: desde que abrió el más viejo de la lista.
          createdAt: { gte: abiertos },
        },
        select: { metadata: true },
      }),
    ]);
    for (const o of ordenes) {
      const turno = turnoDeLaOrden(o);
      const cerrado = turno ? fin.get(turno) : undefined;
      if (!turno || !cerrado || o.createdAt <= cerrado) continue;
      const efectivo = paymentSplit(o)
        .filter((p) => p.method === 'CASH')
        .reduce((s, p) => s + p.amount, 0);
      const fila = out.get(turno) ?? {};
      const antes = fila.registradasDespues ?? { cuantas: 0, efectivo: 0 };
      out.set(turno, {
        ...fila,
        registradasDespues: {
          cuantas: antes.cuantas + 1,
          efectivo: roundMoney2(antes.efectivo + efectivo),
        },
      });
    }
    for (const r of resueltas) {
      const meta = (r.metadata ?? {}) as { desde?: string; sessionId?: string; total?: number };
      if (meta.desde !== 'caja' || !meta.sessionId || !fin.has(meta.sessionId)) continue;
      const fila = out.get(meta.sessionId) ?? {};
      const antes = fila.resueltas ?? { cuantas: 0, total: 0 };
      out.set(meta.sessionId, {
        ...fila,
        resueltas: {
          cuantas: antes.cuantas + 1,
          total: roundMoney2(antes.total + Number(meta.total ?? 0)),
        },
      });
    }
    return out;
  }

  /** Nombre visible de cada cajero («Ana López»), para listas del panel. */
  private async cashierNames(ids: string[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter(Boolean))];
    if (!unicos.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: unicos } },
      select: { id: true, firstName: true, lastName: true },
    });
    return new Map(
      users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || 'Sin nombre'])
    );
  }

  /**
   * Cajas abiertas ahora en la organización (panel: módulo Taquilla). Por turno: caja, cajero, desde cuándo, fondo
   * inicial y lo vendido hasta el momento (órdenes completadas del cajero desde que abrió, como el corte).
   */
  async listOpenSessions(organizationId: string) {
    const terminals = await this.prisma.posTerminal.findMany({
      where: { organizationId },
      select: { id: true, name: true },
    });
    if (!terminals.length) return [];
    const sessions = await this.prisma.posCashierSession.findMany({
      where: { terminalId: { in: terminals.map((t) => t.id) }, status: 'ACTIVE' },
      orderBy: { startedAt: 'asc' },
      take: 50,
    });
    const nombres = await this.cashierNames(sessions.map((s) => s.cashierId));
    return await Promise.all(
      sessions.map(async (s) => {
        const meta = (s.metadata as Record<string, unknown>) || {};
        const ventas = await this.prisma.order.aggregate({
          where: {
            channel: { in: [SalesChannel.TAQUILLA, SalesChannel.COURTESY] },
            status: 'COMPLETED',
            createdAt: { gte: s.startedAt },
            cashierId: s.cashierId,
          },
          _count: { _all: true },
          _sum: { totalAmount: true },
        });
        return {
          sessionId: s.id,
          terminalId: s.terminalId,
          terminalName: terminals.find((t) => t.id === s.terminalId)?.name ?? null,
          cashierId: s.cashierId,
          cashierName: nombres.get(s.cashierId) ?? null,
          startedAt: s.startedAt,
          openingCash: Number(meta.openingCash ?? 0),
          salesCount: ventas._count._all,
          salesTotal: Number(ventas._sum.totalAmount ?? 0),
        };
      })
    );
  }

  private hashPin(pin: string) {
    return createHash('sha256').update(`boletera-mgr:${pin}`).digest('hex');
  }

  /**
   * Una orden que ya existe con esa clientSaleId: ¿la venta salió o sigue sin resolverse? Devuelve el 409 que la describe, o
   * `null` si está resuelta (completada, o ya devuelta por el cajero). PENDING = sigue en proceso: se deja en la cola y
   * se vuelve a intentar, no se da por sincronizada. CANCELLED nunca es una venta vigente: se llega ahí desde PENDING o
   * FAILED (el barrido del worker 24 h después de vencer, «cancelar orden» del panel, reemplazo de la orden) o porque la
   * propia taquilla deshizo una venta recién hecha (`abortFreshPosSale`, `voidOrder`). En todos los casos no hay venta que
   * conservar, así que se avisa igual que FAILED en lugar de descartarla de la cola.
   */
  private offlineExistingProblem(order: {
    status: string;
    publicId: string;
    totalAmount: unknown;
    currency: unknown;
    paymentMethod: unknown;
    expiresAt?: unknown;
  }): HttpException | null {
    switch (order.status) {
      case 'PENDING_REFUND':
        return refundRequiredConflict({
          publicId: order.publicId,
          totalAmount: roundMoney2(Number(order.totalAmount)),
          currency: String(order.currency),
          paymentMethod: String(order.paymentMethod ?? ''),
          reason: 'offline_sync',
        });
      case 'FAILED':
      case 'CANCELLED':
        return orderFailedConflict(order.publicId);
      case 'PENDING':
        return new ConflictException({
          statusCode: 409,
          code: 'ORDER_PENDING',
          message: `La venta ${order.publicId} sigue en proceso. Se volverá a intentar.`,
          publicId: order.publicId,
          // Aditivo: hasta cuándo puede seguir así. Pasada esa hora el worker la cancela 24 h después; la caja puede
          // pasarla a «Por revisar» sin esperar a que se resuelva sola.
          ...(order.expiresAt instanceof Date && Number.isFinite(order.expiresAt.getTime())
            ? { expiresAt: order.expiresAt.toISOString() }
            : {}),
        });
      default:
        return null;
    }
  }

  /** Un fallo de sincronización para la app: el `code` y los datos del 409, si los trae; si no, solo el texto. */
  private offlineFailure(clientSaleId: string | undefined, error: unknown): OfflineSyncFailure {
    const body = error instanceof HttpException ? error.getResponse() : undefined;
    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const raw = obj.message ?? (typeof body === 'string' ? body : undefined);
    const message = Array.isArray(raw)
      ? raw.map(String).join('; ')
      : typeof raw === 'string'
        ? raw
        : error instanceof Error
          ? error.message
          : String(error);
    const out: OfflineSyncFailure = {
      clientSaleId,
      message,
      status: error instanceof HttpException ? error.getStatus() : 500,
    };
    if (typeof obj.code === 'string') out.code = obj.code;
    if (typeof obj.publicId === 'string') out.publicId = obj.publicId;
    if (typeof obj.expiresAt === 'string') out.expiresAt = obj.expiresAt;
    if (typeof obj.currency === 'string') out.currency = obj.currency;
    if (typeof obj.paymentMethod === 'string') out.paymentMethod = obj.paymentMethod;
    for (const k of ['refundAmount', 'expectedTotal', 'total'] as const) {
      if (typeof obj[k] === 'number') out[k] = obj[k] as number;
    }
    return out;
  }

  private isClientSaleConflict(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const target = e.meta?.target;
      const hay = Array.isArray(target) ? target.join(',') : String(target ?? '');
      return hay.includes('clientSaleId') || hay.includes('idempotencyKey');
    }
    // OrdersService may surface the race as ConflictException after catching P2002.
    const msg = e instanceof Error ? e.message : '';
    return /idempotenc|clientSaleId|ya existe una orden/i.test(msg);
  }

  private async assertManagerPin(organizationId: string, pin?: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new BadRequestException('Organization not found');
    const settings = ((org as { settings?: { managerPinHash?: string } }).settings || {}) as {
      managerPinHash?: string;
    };
    // Fuera de la laptop no hay PIN por omisión: el servidor corre con NODE_ENV=staging y
    // `=== 'production'` dejaba pasar 2468 en cortesías, retiros y cierres (auditoría 19-12-2026).
    if (!isDevRuntime() && !settings.managerPinHash) {
      throw new ForbiddenException(
        'Configura el PIN de gerente en Ajustes antes de autorizar retiros o cierres.'
      );
    }
    // Un PIN de 4 dígitos son 10,000 combinaciones: sin tope se adivina en minutos
    // (auditoría 19-12-2026). 5 fallos seguidos por organización lo bloquean 15 min.
    const lock = this.pinFailures.get(organizationId);
    if (lock && lock.until > Date.now()) {
      throw new ForbiddenException(
        'Demasiados intentos con el PIN de gerente. Espera 15 minutos o pide al administrador que lo cambie.'
      );
    }
    // Demo / first-run solo en la laptop
    const expected = settings.managerPinHash || this.hashPin('2468');
    if (!pin || this.hashPin(pin) !== expected) {
      const fails =
        (lock && lock.until > 0 && lock.until <= Date.now() ? 0 : (lock?.fails ?? 0)) + 1;
      this.pinFailures.set(organizationId, {
        fails,
        until: fails >= PIN_MAX_FAILS ? Date.now() + PIN_LOCK_MS : 0,
      });
      throw new ForbiddenException('PIN de gerente inválido');
    }
    this.pinFailures.delete(organizationId);
  }

  /** Fallos de PIN por organización (un solo proceso de API; se reinicia al desplegar). */
  private readonly pinFailures = new Map<string, { fails: number; until: number }>();

  async getPosSettings(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });
    if (!org) throw new BadRequestException('Organization not found');
    return posOrgSettingsFrom(org.settings);
  }

  async updatePosSettings(
    organizationId: string,
    patch: {
      posCashVariancePinThreshold?: number;
      posEventsLookbackHours?: number;
      posBlindCount?: boolean;
    },
    actorId?: string
  ) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new BadRequestException('Organization not found');
    let next: Record<string, unknown>;
    try {
      next = mergePosOrgSettings((org as { settings?: unknown }).settings, patch);
    } catch (e) {
      throw new BadRequestException((e as Error).message || 'Ajustes de taquilla inválidos');
    }
    const antes = posOrgSettingsFrom((org as { settings?: unknown }).settings).blindCount;
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { settings: next } as never,
    });
    const despues = posOrgSettingsFrom(next);
    // Quién prende o apaga el corte ciego queda en la bitácora de auditoría (solo cuando cambia).
    if (patch.posBlindCount !== undefined && despues.blindCount !== antes) {
      await this.prisma.auditEvent.create({
        data: {
          action: despues.blindCount ? 'POS_BLIND_COUNT_ON' : 'POS_BLIND_COUNT_OFF',
          entityType: 'Organization',
          entityId: organizationId,
          organizationId,
          userId: actorId ?? null,
          metadata: { antes, despues: despues.blindCount },
        },
      });
    }
    return despues;
  }

  /**
   * Anula una venta recién creada cuando las partes de pago no cuadran.
   * Sin PIN: es corrección de integridad del sistema, no un void de cajero.
   */
  private async abortFreshPosSale(
    orderId: string,
    /**
     * La tarjeta cobró de más. `cancela`: la caja cancela ese cobro en la terminal y no queda deuda; si no, lo que entró
     * (tarjeta y efectivo) queda por devolver, en la misma transacción.
     */
    sobrecobro?: {
      organizationId: string;
      clientSaleId?: string;
      tarjeta: number;
      efectivo: number;
      cancela: boolean;
    }
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, payment: { select: { metadata: true } } },
    });
    if (!order) return;
    await this.prisma.$transaction(async (tx) => {
      // El candado de la venta va siempre primero.
      if (sobrecobro) {
        const { organizationId, clientSaleId, tarjeta, cancela } = sobrecobro;
        const efectivo = cancela ? 0 : sobrecobro.efectivo;
        const entro = roundMoney2(tarjeta + efectivo);
        if (clientSaleId) await bloquearVenta(tx, organizationId, clientSaleId);
        // Lo que se debe lo dice el dinero que entró: la terminal y la caja, no el total de la venta.
        if (order.paymentId) {
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
          await tx.payment.update({
            where: { id: order.paymentId },
            data: {
              amount: entro,
              ...(cancela ? { status: 'CANCELLED' as const } : {}),
              metadata: {
                ...((order.payment?.metadata as Record<string, unknown> | null) ?? {}),
                source: cancela ? 'sobrecobro-por-cancelar' : 'sobrecobro',
                totalDeLaVenta: Number(order.totalAmount),
              },
            },
          });
        }
        // La venta queda como lo que de verdad entró.
        await tx.order.update({
          where: { id: orderId },
          data: {
            paymentMethod: 'CARD',
            posOps: {
              ...((order.posOps as Record<string, unknown> | null) ?? {}),
              mixed: efectivo > 0,
              cashPart: efectivo,
              cardPart: tarjeta,
              paymentParts: [
                ...(efectivo > 0 ? [{ method: 'CASH', amount: efectivo }] : []),
                { method: 'CARD', amount: tarjeta },
              ],
            },
          },
        });
        if (clientSaleId) {
          const where = { organizationId, clientSaleId, cerradaEn: null };
          // Si la caja cancela el cargo no hay venta ni deuda: la fila se cierra, no se borra.
          if (cancela) {
            await tx.posVenta.updateMany({
              where,
              data: {
                cerradaEn: new Date(),
                cerradaPor: 'SERVIDOR',
                sinCobro: true,
                efectivo: 0,
                orderId,
                motivo: 'La tarjeta cobró de más: se pidió cancelar el cargo en la terminal',
              },
            });
          } else {
            const deuda = {
              cerradaEn: new Date(),
              cerradaPor: 'SERVIDOR' as const,
              monto: entro,
              efectivo,
              forma: efectivo > 0 ? 'MIXED' : 'CARD',
              orderId,
              motivo: 'La tarjeta cobró más que la venta',
            };
            const puestas = await tx.posVenta.updateMany({ where, data: deuda });
            const llave = claveDeVenta(organizationId, clientSaleId);
            if (!puestas?.count && !(await tx.posVenta.findUnique({ where: llave }))) {
              const suya = await tx.order.findUnique({
                where: { id: orderId },
                select: ORDEN_DE_VENTA,
              });
              if (suya) {
                await tx.posVenta.create({
                  data: {
                    ...datosDeOrden(suya),
                    ...deuda,
                    organizationId,
                    clientSaleId,
                    holdIds: [],
                  },
                });
              }
            }
          }
        }
      } else {
        // Un cambio que no terminó: su venta nueva no se cobró aparte, no queda como dinero en el cajón.
        await tx.posVenta.deleteMany({
          where: { orderId: order.id, clientSaleId: { startsWith: 'exch-' } },
        });
      }
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'CANCELLED' },
      });
      for (const item of order.items) {
        // Suelta el boleto subiendo su clave: el QR que el comprador tiene en el teléfono deja de abrir.
        const liberados = await liberarBoletos(tx, { orderItemId: item.id });
        // Vuelve a la venta solo lo que se soltó de verdad: lo que ya es de otra compra (reventa) no.
        if (item.offerId && liberados) {
          await tx.offer.update({
            where: { id: item.offerId },
            data: {
              soldQuantity: { decrement: liberados },
              remainingQuantity: { increment: liberados },
            },
          });
        }
      }
    });
    this.logger.warn(`POS abort ${order.publicId}: venta nueva deshecha`);
  }

  async getTerminalAnalytics(terminalId: string, period: 'TODAY' | 'WEEK' | 'MONTH') {
    const terminal = await this.prisma.posTerminal.findUnique({ where: { id: terminalId } });
    if (!terminal) throw new BadRequestException('Terminal not found');

    const now = new Date();
    let since = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (period === 'WEEK') since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (period === 'MONTH') since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const sessions = await this.prisma.posCashierSession.findMany({
      where: { terminalId },
      select: { cashierId: true },
    });
    const cashierIds = [...new Set(sessions.map((s) => s.cashierId))];

    // Siempre acotado a la organización de la terminal. Antes, una terminal sin turnos quitaba el filtro de cajero y
    // sumaba las ventas de taquilla de TODAS las organizaciones.
    const orders = cashierIds.length
      ? await this.prisma.order.findMany({
          where: {
            organizationId: terminal.organizationId,
            channel: SalesChannel.TAQUILLA,
            createdAt: { gte: since },
            status: 'COMPLETED',
            cashierId: { in: cashierIds },
          },
          select: { totalAmount: true },
        })
      : [];

    const totalRevenue = orders.reduce((s, o) => s + Number(o.totalAmount), 0);
    return {
      terminalId,
      terminalName: terminal.name,
      period,
      transactions: orders.length,
      totalRevenue,
      averageTransactionValue: orders.length ? totalRevenue / orders.length : 0,
    };
  }
}
