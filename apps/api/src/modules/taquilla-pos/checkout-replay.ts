import { ConflictException, HttpException } from '@nestjs/common';
import { orderFailedConflict, refundRequiredConflict } from '../orders/settlement-conflicts';
import { roundMoney2 } from './pos-org-settings';

/**
 * Repetir `POST /taquilla/checkout` con la misma `clientSaleId` (respuesta perdida, doble toque, dos peticiones a la vez)
 * debe devolver LA MISMA venta, nunca volver a apartar ni a cobrar. Estas dos funciones son puras: dicen qué contestar
 * según la orden que ya existe con esa llave.
 */

/** Lo que se lee de la orden ya creada con esa llave. */
export type CheckoutReplayOrder = {
  id: string;
  publicId: string;
  status: string;
  totalAmount: unknown;
  subtotal: unknown;
  fees: unknown;
  taxAmount: unknown;
  currency: unknown;
  paymentMethod: unknown;
  posOps: unknown;
  createdAt: Date;
  items: Array<{ quantity: number }>;
};

type PaymentPart = { method: 'CASH' | 'CARD' | 'COMP'; amount: number };

/**
 * Si la orden NO es una venta vigente, el 409 que la describe (los mismos códigos de la cola sin señal):
 * `SETTLEMENT_REFUND_REQUIRED`, `ORDER_FAILED` (también CANCELLED: nunca hay venta que conservar) y `ORDER_PENDING`
 * (sigue en proceso: se reintenta). `null` = salió (COMPLETED) o ya la devolvió el cajero: se contesta con la venta.
 */
export function checkoutReplayProblem(order: CheckoutReplayOrder): HttpException | null {
  switch (order.status) {
    case 'PENDING_REFUND':
      return refundRequiredConflict({
        publicId: order.publicId,
        totalAmount: roundMoney2(Number(order.totalAmount)),
        currency: String(order.currency),
        paymentMethod: String(order.paymentMethod ?? ''),
        reason: 'replay',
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
      });
    default:
      return null;
  }
}

/**
 * La respuesta de la primera vez, reconstruida de la orden guardada: mismos campos, mismo `publicId`. `shareUrl` es null
 * (el token del enlace solo existe en claro al crear; se pide con `orders/:id/share-link`) y no hay `holdExpiresAt`
 * (los apartados ya se consumieron).
 */
export function checkoutReplayResponse(order: CheckoutReplayOrder) {
  const ops = (
    order.posOps && typeof order.posOps === 'object' && !Array.isArray(order.posOps)
      ? order.posOps
      : {}
  ) as Record<string, unknown>;
  const isComp = ops.isComp === true;
  const mixed = ops.mixed === true;
  const parts: PaymentPart[] = Array.isArray(ops.paymentParts)
    ? (ops.paymentParts as PaymentPart[]).filter(
        (p) => p && typeof p.method === 'string' && Number.isFinite(Number(p.amount))
      )
    : [];
  const total = Number(order.totalAmount);
  const cardTotal = parts
    .filter((p) => p.method === 'CARD')
    .reduce((s, p) => s + Number(p.amount), 0);
  const money = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    orderId: order.id,
    publicId: order.publicId,
    shareUrl: null as string | null,
    total,
    subtotal: Number(order.subtotal),
    fees: Number(order.fees),
    taxes: Number(order.taxAmount),
    quantity: order.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
    processingTime: '0.00s',
    paymentMethod: isComp ? 'COMP' : mixed ? 'MIXED' : String(order.paymentMethod ?? ''),
    paymentParts: parts.length ? parts : undefined,
    cashDue: isComp ? 0 : roundMoney2(Math.max(0, total - cardTotal)),
    cashReceived: money(ops.cashReceived),
    changeGiven: money(ops.changeGiven),
    status: order.status,
    holdExpiresAt: undefined as Date | undefined,
    isComp,
  };
}

/** Qué hacer con un cobro que la caja no pudo cerrar, según la orden (o su ausencia) con esa llave. */
export type SaleReviewDecision = 'SOLD' | 'PENDING' | 'RELEASE';

/**
 * Revisión con supervisor (24-12-2026): `SOLD` = la venta sí quedó (no se cobra otra vez); `PENDING` = el servidor aún
 * la tiene en proceso (no se libera: podría terminar); `RELEASE` = no hay venta vigente (no existe, falló, se canceló o
 * el servidor ya pide devolverla): la caja se libera y lo cobrado queda como devolución pendiente.
 */
export function saleReviewDecision(order: { status: string } | null): SaleReviewDecision {
  if (!order) return 'RELEASE';
  switch (order.status) {
    case 'PENDING':
      return 'PENDING';
    case 'FAILED':
    case 'CANCELLED':
    case 'PENDING_REFUND':
      return 'RELEASE';
    default:
      return 'SOLD';
  }
}
