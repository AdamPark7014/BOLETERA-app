import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { sinMarcaSinRespuesta } from '../../common/seat-paying';

/**
 * Banorte dijo que NO cobró. El intento queda FAILED sin la marca de «sin respuesta» (así cuenta como rechazado, ver
 * `seat-paying.ts`) y la orden solo pasa a FAILED si ese era su intento más reciente: un rechazo viejo no tumba el
 * reintento que el comprador ya abrió. Sin saber cuál intento fue (`null`) y habiendo intentos, no se toca nada.
 */
export async function registrarRechazoBanorte(
  prisma: PrismaService,
  orderId: string,
  intentId: string | null,
  /** Qué se anota en el intento (código, quién lo dijo, cuándo). */
  rastro: Prisma.InputJsonObject
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Mismo candado que el reintento y la liquidación.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const latest = await tx.paymentIntent.findFirst({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (intentId) {
      const actual = await tx.paymentIntent.findUnique({
        where: { id: intentId },
        select: { metadata: true },
      });
      // También el que ya se había dado por fallido sin respuesta o cancelado: ahora hay respuesta. Condicionado: si el
      // aviso de cobro llegó antes, el rechazo no lo pisa.
      await tx.paymentIntent.updateMany({
        where: {
          id: intentId,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED, PaymentStatus.CANCELLED] },
        },
        data: {
          status: PaymentStatus.FAILED,
          metadata: { ...sinMarcaSinRespuesta(actual?.metadata), ...rastro },
        },
      });
    }
    if (latest && latest.id !== intentId) return;
    await tx.order.updateMany({
      where: { id: orderId, status: OrderStatus.PENDING },
      data: { status: OrderStatus.FAILED },
    });
  });
}
