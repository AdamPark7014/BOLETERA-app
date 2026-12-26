/**
 * «Pagó y no recibió boletos»: cuándo una compra cobrada sin boletos se puede entregar a mano y cuándo solo queda
 * reembolsar. Sin base de datos: aquí van las reglas y los textos.
 */
import {
  EventStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
  SalesChannel,
} from '@prisma/client';
import { isSample } from '../../common/sample-event';

/** Acciones de auditoría de la entrega a mano. La primera cuenta en la protección contra compra doble. */
export const ACCION_ENTREGA = 'order.paid_delivery';
export const ACCION_ENTREGA_FALLIDA = 'order.paid_delivery_blocked';

export type LugarEntrega = {
  zona: string;
  fila: string | null;
  asiento: string | null;
  libre: boolean;
};

export type Entrega = {
  publicId: string;
  boletos: number;
  lugares: Omit<LugarEntrega, 'libre'>[];
  /** null si la compra no dejó un correo de verdad. */
  correo: string | null;
  entregadaEn: string;
  entregadaPor: string | null;
};

export type Revision = {
  puedeEntregar: boolean;
  /** Por qué no: solo queda reembolsar. */
  motivo: string | null;
  /** Se puede, pero pide confirmarlo antes. */
  aviso: string | null;
  lugares: LugarEntrega[];
  entregada: Entrega | null;
};

/** Con una devolución registrada (abierta o cerrada, con o sin referencia) solo queda reembolsar. */
export function soloReembolso(orden: { refunds: { status: RefundStatus }[] }): string | null {
  if (orden.refunds.some((r) => r.status !== RefundStatus.FAILED)) {
    return 'Ya hay una devolución registrada de esta orden.';
  }
  return null;
}

/** Por qué una entrega ya hecha no se presenta como entregada; null si sigue en pie. */
export function motivoYaNoEntregada(orden: {
  status: OrderStatus;
  refunds: { status: RefundStatus }[];
}): string | null {
  const devuelta =
    orden.status === OrderStatus.REFUNDED ||
    orden.status === OrderStatus.PARTIALLY_REFUNDED ||
    orden.refunds.some((r) => r.status === RefundStatus.COMPLETED);
  if (devuelta) return YA_DEVUELTA;
  // Solo pedida: el dinero todavía no sale.
  return orden.status !== OrderStatus.COMPLETED || soloReembolso(orden)
    ? DEVOLUCION_EN_CURSO
    : null;
}

export type OrdenPorEntregar = {
  status: OrderStatus;
  channel: SalesChannel;
  cashierId: string | null;
  currency: string;
  totalAmount: Prisma.Decimal;
  refunds: { status: RefundStatus }[];
  payment: { status: PaymentStatus; amount: Prisma.Decimal; currency: string } | null;
  event: {
    status: EventStatus;
    startsAt: Date;
    endsAt: Date | null;
    esMuestra?: boolean | null;
  };
};

/** Motivo para no entregar que no depende de los lugares; null = por aquí no hay impedimento. */
export function motivoNoEntregar(orden: OrdenPorEntregar, ahora: Date): string | null {
  if (orden.status !== OrderStatus.PENDING_REFUND) {
    return 'Esta orden no está cobrada sin boletos.';
  }
  const devolucion = soloReembolso(orden);
  if (devolucion) return devolucion;
  // En caja el dinero se devuelve en la ventanilla y ese «Ya lo devolví» no llega al servidor: entregar aquí podría
  // regalar los boletos.
  if (orden.channel === SalesChannel.TAQUILLA || orden.cashierId) return VENTA_DE_CAJA;
  if (isSample(orden.event)) return 'Es un evento de muestra.';
  if (orden.event.status === EventStatus.CANCELLED) return 'El evento está cancelado.';
  if (orden.event.status === EventStatus.DRAFT) return 'El evento no está publicado.';
  if (orden.event.status === EventStatus.COMPLETED) return 'El evento ya terminó.';
  if ((orden.event.endsAt ?? orden.event.startsAt) < ahora) return 'El evento ya pasó.';
  const cobro = orden.payment;
  if (!cobro || cobro.status !== PaymentStatus.COMPLETED) {
    return 'No hay un cobro asentado de esta orden.';
  }
  if (
    cobro.currency !== orden.currency ||
    Math.abs(Number(cobro.amount) - Number(orden.totalAmount)) > 0.01
  ) {
    return 'Lo cobrado no es el total de la orden.';
  }
  return null;
}

export const VENTA_DE_CAJA = 'Es una venta de caja: el dinero se devuelve en la caja.';
export const SIN_LUGARES = 'No se sabe qué lugares pagó esta orden.';
export const LUGAR_OCUPADO = 'Sus lugares ya no están libres.';
export const NO_CUADRA = 'Los boletos no cuadran con lo pagado: solo queda devolver el dinero.';
export const YA_DEVUELTA = 'Esta orden ya se devolvió.';
export const DEVOLUCION_EN_CURSO = 'Esta orden tiene una devolución en curso.';
