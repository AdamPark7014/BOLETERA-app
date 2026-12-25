import { BadRequestException, ConflictException } from '@nestjs/common';
import { HoldStatus, OrderStatus, Prisma } from '@prisma/client';

/**
 * Reclamo de apartados por orden (21-12-2026).
 *
 * Un hold sigue ACTIVE mientras su orden está PENDING, así que dos órdenes con llaves de idempotencia distintas (otra
 * pestaña, la app, un reintento) podían tomar los mismos lugares. Con captura inmediata la segunda cobraba y reventaba
 * en la liquidación (`El boleto del asiento … ya no está disponible`): dinero cobrado sin boleto.
 *
 * Ahora la orden reclama sus holds (`SeatHold.orderId`) DENTRO de la transacción que la crea, antes de tocar ninguna
 * pasarela. La segunda orden recibe 409 con código estable.
 *
 * El reclamo vale solo mientras la orden que lo hizo siga PENDING:
 *  - pago rechazado (FAILED), orden cancelada o vencida: otra orden puede tomarlos (otra tarjeta, otra compra);
 *  - hold vencido, liberado o convertido: ya no es ACTIVE, nada que reclamar;
 *  - la misma orden puede volver a reclamarlos (reintento de tarjeta, mismo hold);
 *  - el comprador que cambia método, meses o cupón con los mismos lugares no se queda atrapado hasta el vencimiento:
 *    `replace` (ver `OrdersService.replacePendingOrders`) cancela la orden vieja EN ESTA transacción, solo si se
 *    comprobó que es suya y que no hay pago en curso ni capturado; si no, 409.
 */

/** Código estable del 409: web y apps deciden por él, no por el texto. */
export const HOLDS_IN_ANOTHER_ORDER = 'HOLDS_IN_ANOTHER_ORDER';

export const HOLDS_IN_ANOTHER_ORDER_MESSAGE =
  'Esos lugares ya están en otra compra en curso. Elige otros lugares para continuar.';

/**
 * Lo que lanza la transacción. No es HTTP a propósito: quien la atrapa decide qué se le puede decir al solicitante
 * (la orden ajena nunca se revela a quien no es su comprador).
 */
export class HoldsClaimedError extends Error {
  constructor(readonly rivalOrderId: string) {
    super(HOLDS_IN_ANOTHER_ORDER);
    this.name = 'HoldsClaimedError';
  }
}

/** 409 `HOLDS_IN_ANOTHER_ORDER`. `resume` solo va cuando se comprobó que quien pide es el mismo comprador. */
export function holdsInAnotherOrder(resume?: Record<string, unknown>) {
  return new ConflictException({
    statusCode: 409,
    code: HOLDS_IN_ANOTHER_ORDER,
    message: HOLDS_IN_ANOTHER_ORDER_MESSAGE,
    ...(resume ? { resume } : {}),
  });
}

/**
 * Reclama `holdIds` para `orderId`. Va en la misma transacción que crea la orden.
 *
 * `FOR UPDATE` sobre las filas, en orden estable: la segunda transacción espera aquí a que termine la primera y luego
 * lee su reclamo ya confirmado; sin el bloqueo las dos leerían «libre» y reclamarían a la vez.
 */
export async function claimHolds(
  tx: Prisma.TransactionClient,
  p: {
    orderId: string;
    eventId: string;
    holdIds: string[];
    /**
     * Órdenes PENDING que ocupan estos lugares: devuelve `true` si las canceló todas dentro de esta transacción.
     * Sin esto (o con `false`) el reclamo falla con 409.
     */
    replace?: (tx: Prisma.TransactionClient, liveOrderIds: string[]) => Promise<boolean>;
  }
): Promise<void> {
  const ids = [...new Set(p.holdIds)].sort();
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  const rows = await tx.seatHold.findMany({
    where: {
      id: { in: ids },
      eventId: p.eventId,
      status: HoldStatus.ACTIVE,
      expiresAt: { gt: new Date() },
    },
    select: { id: true, orderId: true },
  });
  // Pudieron vencer entre que se leyeron al armar la orden y este bloqueo.
  if (rows.length !== ids.length) throw new BadRequestException('Invalid or expired holds');
  const rivals = [
    ...new Set(rows.map((r) => r.orderId).filter((o): o is string => !!o && o !== p.orderId)),
  ];
  if (rivals.length) {
    const live = await tx.order.findMany({
      where: { id: { in: rivals }, status: OrderStatus.PENDING },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (live.length) {
      const replaced = p.replace
        ? await p.replace(
            tx,
            live.map((o) => o.id)
          )
        : false;
      if (!replaced) throw new HoldsClaimedError(live[0]!.id);
    }
  }
  await tx.seatHold.updateMany({ where: { id: { in: ids } }, data: { orderId: p.orderId } });
}
