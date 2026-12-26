import { OrderStatus, Prisma, RefundStatus, SalesChannel } from '@prisma/client';
import { REAL_EVENT } from './sample-event';

/**
 * Regla única de ventas (20-12-2026). Antes cada pantalla contaba distinto: unas solo COMPLETED y otras
 * COMPLETED menos todos los reembolsos del periodo, así que «ventas» y «neto» no cuadraban entre el tablero, Hoy,
 * Reportes, la analítica y el portal del promotor.
 *
 *  - Venta = orden pagada que sigue en pie: COMPLETED o PARTIALLY_REFUNDED. Su bruto es `totalAmount` completo.
 *    REFUNDED, CANCELLED, PENDING_REFUND, FAILED y PENDING no son venta.
 *  - Reembolsos = los COMPLETED de ESAS mismas órdenes, sin importar qué día se procesaron. Así nunca se resta algo
 *    que no se sumó (un reembolso total ya sacó la orden del bruto; uno de una orden de otro periodo no es de este).
 *  - Neto = bruto − comisión − esos reembolsos. Comisión = la guardada en la orden o, si no hay, la tasa de la
 *    organización.
 *
 * Todas las consultas de cifras de venta usan estas ayudas. Donde COMPLETED significa otra cosa (límites de compra,
 * fraude, reventa, membresías, abonos, conciliación, recordatorios, factura, corte de taquilla) no se usan.
 */
export const SOLD_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.COMPLETED,
  OrderStatus.PARTIALLY_REFUNDED,
];

/** `where.status` de Prisma para las órdenes que cuentan como venta. */
export const SOLD_ORDERS = { in: SOLD_ORDER_STATUSES } as const;

/** Lo mismo para SQL crudo: `o.status IN (${SOLD_ORDER_STATUS_SQL})`. Son literales del enum, no entrada de usuario. */
export const SOLD_ORDER_STATUS_SQL = Prisma.raw(
  SOLD_ORDER_STATUSES.map((s) => `'${s}'`).join(', ')
);

/** `refunds` de una orden vendida: solo los ya procesados, que son lo que se resta del neto. */
export const COUNTED_REFUNDS = {
  where: { status: RefundStatus.COMPLETED },
  select: { amount: true },
} as const;

/** Con esto empieza la nota del reembolso que deja una devolución de caja. */
export const NOTA_DE_CAJA = 'Devuelto en caja';

/**
 * Fuera de las cifras de reembolsos: lo devuelto en caja de un cobro cuya orden nunca fue venta (quedó sin boletos).
 */
export const SIN_DEVOLUCIONES_DE_NO_VENTAS: Prisma.RefundWhereInput = {
  OR: [
    { notes: null },
    { NOT: { notes: { startsWith: NOTA_DE_CAJA } } },
    {
      order: {
        status: { notIn: [OrderStatus.PENDING_REFUND, OrderStatus.CANCELLED, OrderStatus.FAILED] },
      },
    },
  ],
};

export function isSoldOrderStatus(status: string): boolean {
  return (SOLD_ORDER_STATUSES as string[]).includes(status);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

type OrderMoney = { totalAmount: unknown; commissionAmount?: unknown };
type CommissionRow = { commissionAmount?: unknown; totalAmount?: unknown };

/**
 * Comisión de la plataforma de una orden: SIEMPRE la guardada en la orden, también si es 0. `Order.commissionAmount`
 * no admite nulo y toda ruta que crea órdenes lo escribe (`orders.service` con el cobro congelado; la reventa con su
 * cargo), así que ya no hay respaldo con la tasa actual de la organización: aplicarla a una orden vieja con 0 le
 * inventaba una comisión que nunca se cobró.
 */
export function orderCommission(order: CommissionRow): number {
  return Number(order.commissionAmount ?? 0);
}

/** Suma de la comisión guardada en cada orden. */
export function sumOrderCommission(orders: CommissionRow[]): number {
  let commission = 0;
  for (const order of orders) commission += orderCommission(order);
  return commission;
}

/** Reembolsos COMPLETED de las órdenes dadas (cargadas con `refunds: COUNTED_REFUNDS`). */
export function sumOrderRefunds(orders: { refunds?: { amount: unknown }[] }[]): number {
  let refunds = 0;
  for (const order of orders) {
    for (const refund of order.refunds ?? []) refunds += Number(refund.amount);
  }
  return refunds;
}

/**
 * Neto del organizador: ventas − comisión − reembolsos de esas ventas. Es la misma cuenta del tablero, de Hoy, de
 * Reportes y de Liquidaciones (`settlements.byEvent`), así que ninguna pantalla contradice a otra.
 */
export function netOfSales(gross: number, commission: number, refunds: number): number {
  return Math.round((gross - commission - refunds) * 100) / 100;
}

export type SalesFigures = { gross: number; commission: number; refunds: number; net: number };

/** Bruto, comisión, reembolsos y neto de órdenes vendidas, a centavos. */
export function salesFigures(
  orders: (OrderMoney & { refunds?: { amount: unknown }[] })[]
): SalesFigures {
  const gross = round2(orders.reduce((sum, o) => sum + Number(o.totalAmount), 0));
  const commission = round2(sumOrderCommission(orders));
  const refunds = round2(sumOrderRefunds(orders));
  return { gross, commission, refunds, net: netOfSales(gross, commission, refunds) };
}

/** Rango de fechas de una consulta de Prisma. */
export type SoldAtRange = { gte?: Date; lte?: Date; lt?: Date };

/**
 * Fecha de venta única: la del PAGO (`completedAt`); la de creación solo si la orden no tiene pago
 * registrado. Antes Hoy filtraba por pago, el tablero y los reportes por creación y el panel por creación en hora del
 * servidor: una orden creada ayer y pagada hoy era de ayer en unas pantallas y de hoy en otras.
 * Se usa como `where: { ...soldAtWhere(rango), status: SOLD_ORDERS }` (no combinar con otro `OR` en el mismo nivel).
 */
export function soldAtWhere(range: SoldAtRange) {
  return { OR: [{ completedAt: range }, { completedAt: null, createdAt: range }] };
}

/** La misma fecha de venta, para una orden ya leída. */
export function soldAtOf(order: { completedAt?: Date | null; createdAt: Date }): Date {
  return order.completedAt ?? order.createdAt;
}

/**
 * SEGUNDA REGLA — liquidaciones (flujo de caja). Una liquidación es dinero que se paga al promotor, así que no usa la
 * regla de las gráficas sino la del dinero que entró y salió del periodo:
 *
 *  - Entra: toda orden COBRADA en el periodo con boletos emitidos, aunque hoy esté REFUNDED (se cobró, y el reembolso
 *    se resta cuando se procesa). Pendientes, fallidas y canceladas nunca se cobraron; las PENDING_REFUND (cobradas
 *    pero sin boletos emitidos) no entran, y el reembolso de una orden que nunca entró tampoco se resta.
 *  - Sale: todo reembolso COMPLETED PROCESADO en el periodo, sea de la edad que sea su orden. Así un reembolso
 *    posterior a una liquidación se descuenta en la siguiente y ninguna orden ni reembolso cuenta dos veces.
 *  - La base es el boleto (partidas − descuento): los cargos de servicio y el IVA del comprador no son del promotor, y
 *    de cada reembolso solo se resta la parte del boleto.
 *  - La reventa no entra: ese dinero ya se le pagó al vendedor. Las cortesías tampoco (no hay cobro).
 */
export const SETTLEMENT_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.COMPLETED,
  OrderStatus.PARTIALLY_REFUNDED,
  OrderStatus.REFUNDED,
];

/** `where.status` de las órdenes que se liquidan. */
export const SETTLEMENT_ORDERS = { in: SETTLEMENT_ORDER_STATUSES } as const;

/** `where.channel` de lo que se liquida al promotor. */
export const SETTLEMENT_CHANNELS = {
  notIn: [SalesChannel.RESALE, SalesChannel.COURTESY],
} as { notIn: SalesChannel[] };

type TicketOrder = {
  totalAmount: unknown;
  discountAmount?: unknown;
  items?: { subtotal: unknown }[];
};

/** Boleto de la orden: sus partidas menos el descuento (el criterio del portal del promotor), sin cargos ni IVA. */
export function orderTicketRevenue(order: TicketOrder): number {
  const items = (order.items ?? []).reduce((sum, i) => sum + Number(i.subtotal), 0);
  return round2(Math.max(0, items - Number(order.discountAmount ?? 0)));
}

/**
 * Parte del boleto de un reembolso: lo devuelto se reparte entre boleto, cargos e IVA en la misma proporción en que
 * se cobró la orden. Un reembolso total devuelve exactamente el boleto; nunca más que el boleto ni que el reembolso.
 */
export function refundTicketPart(order: TicketOrder, refundAmount: unknown): number {
  const refund = Number(refundAmount);
  const total = Number(order.totalAmount);
  const ticket = orderTicketRevenue(order);
  if (!(refund > 0) || !(total > 0) || ticket <= 0) return 0;
  return round2(Math.min(ticket, refund, (refund * ticket) / total));
}

export type SettlementFigures = SalesFigures;

/**
 * Cuenta de una liquidación: `orders` cobradas en el periodo y `refunds` procesados en el periodo (cada uno con su
 * orden). La comisión es la guardada en cada orden, también si es 0.
 */
export function settlementFigures(
  orders: (TicketOrder & { commissionAmount?: unknown })[],
  refunds: { amount: unknown; order: TicketOrder }[]
): SettlementFigures {
  const gross = round2(orders.reduce((sum, o) => sum + orderTicketRevenue(o), 0));
  const commission = round2(sumOrderCommission(orders));
  const refunded = round2(refunds.reduce((sum, r) => sum + refundTicketPart(r.order, r.amount), 0));
  return { gross, commission, refunds: refunded, net: netOfSales(gross, commission, refunded) };
}

/**
 * Reembolsos que restan en una liquidación: los COMPLETED PROCESADOS en el periodo (`processedAt`; `requestedAt` si
 * falta), de cualquier orden que sí pudo entrar a una liquidación (mismos estados y canales), sin mirar su edad.
 */
export function settlementRefundWhere(
  organizationId: string,
  period: SoldAtRange,
  eventId?: string
) {
  return {
    status: RefundStatus.COMPLETED,
    OR: [{ processedAt: period }, { processedAt: null, requestedAt: period }],
    order: {
      organizationId,
      ...(eventId ? { eventId } : {}),
      status: SETTLEMENT_ORDERS,
      channel: SETTLEMENT_CHANNELS,
      event: REAL_EVENT,
    },
  };
}

/** Lo que hace falta de cada reembolso y su orden para `settlementFigures`. */
export const SETTLEMENT_REFUND_SELECT = {
  amount: true,
  order: {
    select: { totalAmount: true, discountAmount: true, items: { select: { subtotal: true } } },
  },
} as const;

const CHANNEL_LABELS: Record<string, string> = {
  WEB: 'Web',
  TAQUILLA: 'Taquilla',
  RESALE: 'Reventa',
  AFFILIATE: 'Enlace',
  MOBILE: 'App',
  API: 'API',
  ADMIN: 'Admin',
  PROMOTER: 'Promotor',
  COURTESY: 'Cortesía',
  CORPORATE: 'Corporativo',
  PHONE: 'Teléfono',
  INVITATION: 'Invitación',
  VIP: 'VIP',
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  COMPLETED: 'Completada',
  FAILED: 'Fallida',
  REFUNDED: 'Reembolsada',
  CANCELLED: 'Cancelada',
  PARTIALLY_REFUNDED: 'Reembolso parcial',
  PENDING_REFUND: 'Cobrado sin boleto, por reembolsar',
};

/** Canal con su nombre en español (reportes, CSV). Si no lo conoce, devuelve el código tal cual. */
export function salesChannelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel;
}

/** Estado de la orden con su nombre en español. Si no lo conoce, devuelve el código tal cual. */
export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}
