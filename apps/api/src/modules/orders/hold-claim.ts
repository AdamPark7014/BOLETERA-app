import { BadRequestException, ConflictException } from '@nestjs/common';
import { HoldStatus, OrderStatus, Prisma } from '@prisma/client';
import { bloquearApartados, puedeReclamarse } from '../../common/seat-paying';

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
 * Por la vía pública, además, el apartado tiene que ser de quien compra (`apartadoEsDelComprador`).
 *
 * El reclamo vale mientras la orden que lo hizo siga PENDING:
 *  - pago rechazado (FAILED): solo el MISMO comprador los retoma con otra tarjeta u otro método, y nunca si la captura
 *    quedó sin respuesta (`puedeReclamarse`, common/seat-paying.ts);
 *  - orden cancelada o vencida: otra orden puede tomarlos;
 *  - hold vencido, liberado o convertido: ya no es ACTIVE, nada que reclamar;
 *  - la misma orden puede volver a reclamarlos (reintento de tarjeta, mismo hold);
 *  - el comprador que cambia método, meses o cupón con los mismos lugares no se queda atrapado hasta el vencimiento:
 *    `replace` (ver `OrdersService.replacePendingOrders`) cancela la orden vieja EN ESTA transacción, solo si se
 *    comprobó que es suya y que no hay pago en curso ni capturado; si no, 409.
 */

/** Código estable del 409: ese apartado lo hizo otra sesión, otra cuenta o una caja. */
export const HOLD_NOT_YOURS = 'HOLD_NOT_YOURS';

export type Comprador = {
  /** `sub` del JWT verificado. */
  userId?: string;
  /** Sesión de invitado del header `x-session-id`, verificada por el servidor. */
  sessionId?: string;
};

/**
 * ¿El apartado es de quien compra por la vía pública? Basta una prueba: la sesión con la que se apartó (sin cuenta, o
 * antes de entrar a ella) o la cuenta que apartó (aunque la sesión ya sea otra). Lo de una caja nunca: se cobra en
 * `/taquilla/checkout`, que exige el mismo cajero y el mismo turno (`puedeCobrarEste`).
 */
export function apartadoEsDelComprador(
  apartado: { sessionId: string | null; userId: string | null; cashierId: string | null },
  comprador: Comprador
): boolean {
  if (apartado.cashierId) return false;
  // Sin dueño anotado no hay contra qué comparar (`createHold` siempre anota uno: sesión, cuenta o cajero).
  if (!apartado.sessionId && !apartado.userId) return true;
  return (
    (!!apartado.sessionId && apartado.sessionId === comprador.sessionId) ||
    (!!apartado.userId && apartado.userId === comprador.userId)
  );
}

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

/** Las órdenes FAILED que tenían los lugares solo los ceden a su mismo comprador (`puedeReclamarse`). */
async function assertFallidasCeden(
  tx: Prisma.TransactionClient,
  rivals: string[],
  rows: Array<{ sessionId: string | null }>,
  p: { orderId: string; guestSessionId?: string }
) {
  const fallidas = await tx.order.findMany({
    where: { id: { in: rivals }, status: OrderStatus.FAILED },
    select: { id: true, status: true, userId: true, buyerEmail: true, cashierId: true },
  });
  if (!fallidas.length) return;
  const nueva = await tx.order.findUniqueOrThrow({
    where: { id: p.orderId },
    select: { userId: true, buyerEmail: true, cashierId: true },
  });
  const intentos = await tx.paymentIntent.findMany({
    where: { orderId: { in: fallidas.map((o) => o.id) } },
    select: { orderId: true, status: true, metadata: true },
  });
  const tieneLaSesion = !!p.guestSessionId && rows.every((r) => r.sessionId === p.guestSessionId);
  const ajena = fallidas.find((o) => {
    const suyos = intentos.filter((i) => i.orderId === o.id);
    return !puedeReclamarse(o, suyos, { ...nueva, tieneLaSesion });
  });
  if (ajena) throw new HoldsClaimedError(ajena.id);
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
    /** Sesión de invitado FIRMADA de quien compra: si apartó todos los lugares, es el mismo comprador. */
    guestSessionId?: string;
    /** Quién compra por la vía pública: cada apartado tiene que ser suyo (409). Sin él (taquilla, cortesías) no se mira. */
    comprador?: Comprador;
    /**
     * Órdenes PENDING que ocupan estos lugares: devuelve `true` si las canceló todas dentro de esta transacción.
     * Sin esto (o con `false`) el reclamo falla con 409.
     */
    replace?: (tx: Prisma.TransactionClient, liveOrderIds: string[]) => Promise<boolean>;
  }
): Promise<void> {
  const ids = [...new Set(p.holdIds)].sort();
  if (!ids.length) return;
  await bloquearApartados(tx, ids);
  const rows = await tx.seatHold.findMany({
    where: {
      id: { in: ids },
      eventId: p.eventId,
      status: HoldStatus.ACTIVE,
      expiresAt: { gt: new Date() },
    },
    select: { id: true, orderId: true, sessionId: true, userId: true, cashierId: true },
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
    await assertFallidasCeden(tx, rivals, rows, p);
  }
  // Va al final: a quien pide lugares que ya están en otra orden se le contesta eso, sea suyo el apartado o no.
  const { comprador } = p;
  if (comprador && !rows.every((r) => apartadoEsDelComprador(r, comprador))) {
    // 409 y no 403: web y apps ya saben mostrar el texto de un 409 y ofrecer elegir de nuevo. El texto dice «apartado»
    // y no «sesión» porque Android clasifica por palabras (`PagoDecisiones.kt`).
    throw new ConflictException({
      statusCode: 409,
      code: HOLD_NOT_YOURS,
      message: 'Ese apartado no vale para esta compra. Vuelve al evento y elige de nuevo.',
    });
  }
  await tx.seatHold.updateMany({ where: { id: { in: ids } }, data: { orderId: p.orderId } });
}
