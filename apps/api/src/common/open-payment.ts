import { PaymentGateway, PaymentStatus, type Prisma } from '@prisma/client';

/**
 * Cuándo un intento de pago sigue ABIERTO, es decir, el cobro todavía puede entrar y emitir boletos. Una sola regla para
 * la conciliación, soltar apartados, cancelar la orden y el reclamo de lugares (25-12-2026).
 *
 * El plazo del comprador (`expiresAt`) NO basta: la conciliación de CentumPay sigue preguntando por la venta horas después
 * (el token vive 24 h) y, si la encuentra pagada, completa la orden. Para que un intento abandonado no retenga el lugar
 * esas horas, al soltar o cancelar se pregunta al banco en ese momento (`PaymentService.settleExpiredIntents`).
 */

/** Cuánto consulta la conciliación una venta de CentumPay desde que se creó su intento. */
export const RECONCILE_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Las ventas de órdenes REEMPLAZADAS por el comprador (`metadata.replacedByOrderId`) se buscan hasta que vence su token
 * (24 h por omisión) y un margen: un pago ahí es dinero a devolver y no puede quedar sin verse.
 */
export const REPLACED_RECONCILE_WINDOW_MS = 36 * 60 * 60 * 1000;

/** Filtro de un intento de orden reemplazada (`OrdersService.replacePendingOrders`). */
export const REPLACED_INTENT: Prisma.PaymentIntentWhereInput = {
  metadata: { path: ['replacedByOrderId'], string_contains: '' },
};

/** Las ventas de CentumPay que la conciliación consulta. `reconcileCentumPay` usa esta misma condición. */
export function centumReconcilableWhere(
  createdAt: Prisma.DateTimeFilter
): Prisma.PaymentIntentWhereInput {
  return {
    provider: PaymentGateway.CENTUMPAY,
    status: PaymentStatus.PENDING,
    createdAt,
    orderId: { not: null },
    NOT: { externalId: { startsWith: 'pending_' } },
  };
}

/**
 * Intentos PENDING dentro del plazo del comprador o que la conciliación todavía consulta. Sin plazo, cuenta lo que dure la
 * ventana de la conciliación desde que se creó (nunca para siempre). No basta mirar `Order.status`: una orden FAILED
 * conserva abiertos los intentos anteriores del reintento de tarjeta y `completeOrder` también la liquida.
 */
export function openPaymentWhere(
  orderId: string | Prisma.StringNullableFilter,
  now = new Date()
): Prisma.PaymentIntentWhereInput {
  const recent = { gte: new Date(now.getTime() - RECONCILE_WINDOW_MS) };
  const replaced = { gte: new Date(now.getTime() - REPLACED_RECONCILE_WINDOW_MS) };
  return {
    orderId,
    status: PaymentStatus.PENDING,
    OR: [
      { expiresAt: { gt: now } },
      { expiresAt: null, createdAt: recent },
      centumReconcilableWhere(recent),
      { AND: [centumReconcilableWhere(replaced), REPLACED_INTENT] },
    ],
  };
}

/**
 * Marca en `metadata`: con el plazo del comprador vencido, el banco contestó que la venta no se había cobrado. Ya no
 * retiene el lugar, pero sigue PENDING para que la conciliación la mire (un pago tardío se ve y va a devolución).
 */
export const UNPAID_CONFIRMED = 'unpaidConfirmedAt';

export function confirmedUnpaid(metadata: Prisma.JsonValue | null | undefined): boolean {
  return typeof (metadata as Record<string, unknown> | null)?.[UNPAID_CONFIRMED] === 'string';
}

/** Intentos abiertos de una orden (o de varias). La marca se filtra aquí: en SQL, un JSON sin la llave se perdería. */
export async function findOpenIntents(
  db: Pick<Prisma.TransactionClient, 'paymentIntent'>,
  orderId: string | Prisma.StringNullableFilter,
  now = new Date()
) {
  const rows = await db.paymentIntent.findMany({
    where: openPaymentWhere(orderId, now),
    select: {
      id: true,
      orderId: true,
      externalId: true,
      createdAt: true,
      expiresAt: true,
      metadata: true,
    },
  });
  return rows.filter((i) => !confirmedUnpaid(i.metadata));
}

/** Hasta cuándo puede pagar el comprador: su plazo; sin plazo, la ventana de la conciliación desde que se creó. */
export function buyerDeadline(intent: { createdAt: Date; expiresAt: Date | null }): Date {
  return intent.expiresAt ?? new Date(intent.createdAt.getTime() + RECONCILE_WINDOW_MS);
}

/** La hora desde la que ya se puede volver a intentar soltar o cancelar. */
export function latestDeadline(
  intents: Array<{ createdAt: Date; expiresAt: Date | null }>
): string {
  return new Date(Math.max(...intents.map((i) => buyerDeadline(i).getTime()))).toISOString();
}

/** 409 cuando el plazo del comprador venció pero el banco no contesta: no se suelta nada sin saberlo. */
export const UNCONFIRMED_PAYMENT = {
  statusCode: 409,
  code: 'PAYMENT_UNCONFIRMED',
  message: 'No pudimos confirmar con el banco; vuelve a revisar en unos minutos',
  /** Segundos. */
  retryAfter: 180,
} as const;
