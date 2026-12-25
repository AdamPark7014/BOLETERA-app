import { PaymentStatus, type Prisma } from '@prisma/client';

/**
 * Intento de pago abierto: PENDING y sin vencer. Mientras una orden tenga uno, sus lugares no se sueltan ni la orden se
 * cancela: el cobro todavía puede entrar. No basta mirar `Order.status`: una orden FAILED conserva abiertos los intentos
 * anteriores del reintento de tarjeta y `completeOrder` también la liquida (25-12-2026).
 */
export function openPaymentWhere(
  orderId: string,
  now = new Date()
): Prisma.PaymentIntentWhereInput {
  return {
    orderId,
    status: PaymentStatus.PENDING,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}
