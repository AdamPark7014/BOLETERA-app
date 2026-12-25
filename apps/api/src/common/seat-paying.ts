import { ConflictException } from '@nestjs/common';
import { HoldStatus, OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { normalizeEmail } from '../modules/orders/order-resume';

/**
 * «El asiento se está pagando» (25-12-2026). Un solo criterio para soltar (panel y taquilla), cancelar desde el panel,
 * la conciliación y el reclamo de apartados al comprar. Solo lee lo YA registrado: aquí no se pregunta nada al banco.
 *
 * Soltar y cancelar (`puedeSoltarse`): solo cuando el proveedor dijo en firme que NO cobró en CADA intento de cada orden
 * ligada al apartado. Pendiente, desconocido, sin respuesta, cancelado o vencido → sigue pagando.
 *
 * Reclamar (`puedeReclamarse`) difiere a propósito: el MISMO comprador retoma su orden FAILED por rechazo sin esperar a
 * que se cierren sus ventas viejas en la pasarela (otra tarjeta, otro método). La compra no se atora. Si una vieja se
 * cobrara tarde, `completeOrder` la deja a devolver cuando los lugares ya se vendieron o los tiene otra orden en curso;
 * si siguen libres, se los entrega al mismo comprador que pagó. Una captura sin respuesta no se cede.
 */

export const SEAT_PAYING_CODE = 'SEAT_PAYING';

/** Clave en `PaymentIntent.metadata`: la captura falló sin que el proveedor dijera que NO cobró. */
const SIN_RESPUESTA = 'captureUnconfirmed';

/** El dinero ya entró (y va o fue de regreso): no queda ningún cobro en camino. */
const YA_COBRADA: OrderStatus[] = [
  OrderStatus.REFUNDED,
  OrderStatus.PARTIALLY_REFUNDED,
  OrderStatus.PENDING_REFUND,
];

type Intento = { status: PaymentStatus; metadata: unknown };

type Comprador = { userId: string | null; buyerEmail: string | null; cashierId: string | null };

const comoObjeto = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Solo el rechazo definitivo del proveedor. `CANCELLED`, `EXPIRED`, sin confirmar o desconocido no cuentan. */
export function esRechazoConfirmado(errorCode: string | null | undefined): boolean {
  return errorCode === 'DECLINED';
}

/** Lo que se añade al intento que se da por FAILED cuando la captura no quedó rechazada en firme. */
export function marcaSinRespuesta(metadata: unknown, errorCode: string | null | undefined) {
  if (esRechazoConfirmado(errorCode)) return {};
  return {
    metadata: {
      ...comoObjeto(metadata),
      [SIN_RESPUESTA]: errorCode || 'UNKNOWN',
    } as Prisma.InputJsonObject,
  };
}

/** El proveedor dijo después que NO cobró: se quita la marca y el intento pasa a contar como rechazado. */
export function sinMarcaSinRespuesta(metadata: unknown): Prisma.InputJsonObject {
  const resto = { ...comoObjeto(metadata) };
  delete resto[SIN_RESPUESTA];
  return resto as Prisma.InputJsonObject;
}

const sinRespuesta = (intento: Intento) => Boolean(comoObjeto(intento.metadata)[SIN_RESPUESTA]);

/** FAILED sin la marca: rechazo del proveedor, o la venta nunca llegó a crearse en la pasarela. */
const rechazado = (intento: Intento) =>
  intento.status === PaymentStatus.FAILED && !sinRespuesta(intento);

/** ¿Los lugares de esta orden se pueden soltar sin arriesgar un pago en camino? */
export function puedeSoltarse(
  orden: { status: OrderStatus; paymentId?: string | null },
  intentos: Intento[]
): boolean {
  if (YA_COBRADA.includes(orden.status)) return true;
  // Cancelada con cobro asentado: se cobró sin boletos y ya se devolvió.
  if (orden.status === OrderStatus.CANCELLED && orden.paymentId) return true;
  if (orden.status === OrderStatus.PENDING) return false;
  // Cancelada (reemplazada por otro método, o desde el panel): su enlace o referencia puede seguir vivo. Sin ninguna
  // venta abierta no hay nada que esperar.
  if (orden.status === OrderStatus.CANCELLED) return intentos.every(rechazado);
  return intentos.length > 0 && intentos.every(rechazado);
}

/** Quién suelta apartados ajenos (Adam, 25-12-2026): solo administración. */
const ADMINISTRA_APARTADOS = ['ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER'];

/** Una caja suelta únicamente lo que apartó ella: nada de otra caja ni de un comprador en línea. */
export function puedeSoltarEste(
  quien: { role?: string; userId?: string },
  apartado: { cashierId: string | null }
): boolean {
  if (ADMINISTRA_APARTADOS.includes(quien.role ?? '')) return true;
  return !!quien.userId && apartado.cashierId === quien.userId;
}

/**
 * Taquilla cobra solo lo que apartó ese cajero en ese turno. Si otra caja debe cobrarlo, quien lo apartó lo suelta y se
 * vuelve a apartar.
 */
export function puedeCobrarEste(
  venta: { cashierId: string; sessionId: string },
  apartado: { cashierId: string | null; sessionId: string | null }
): boolean {
  return apartado.cashierId === venta.cashierId && apartado.sessionId === venta.sessionId;
}

/** ¿Una orden nueva puede quedarse con los lugares que tenía `anterior`? (ver la nota de arriba) */
export function puedeReclamarse(
  anterior: Comprador & { status: OrderStatus },
  intentos: Intento[],
  nueva: Comprador & { tieneLaSesion: boolean }
): boolean {
  if (anterior.status === OrderStatus.PENDING) return false;
  if (anterior.status !== OrderStatus.FAILED) return true;
  if (intentos.some(sinRespuesta)) return false;
  const correo = normalizeEmail(anterior.buyerEmail);
  return (
    nueva.tieneLaSesion ||
    (!!anterior.userId && anterior.userId === nueva.userId) ||
    (!!anterior.cashierId && anterior.cashierId === nueva.cashierId) ||
    (!!correo && correo === normalizeEmail(nueva.buyerEmail))
  );
}

/**
 * Candado de fila, en orden estable: el mismo de `claimHolds` y `completeOrder`. Quien llega después espera aquí y lee
 * lo que el primero ya confirmó.
 */
export async function bloquearApartados(tx: Prisma.TransactionClient, holdIds: string[]) {
  const ids = [...new Set(holdIds)].sort();
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
}

/**
 * De estos apartados VIVOS, los que tienen un pago que aún puede entrar. Mira la orden que los reclamó
 * (`SeatHold.orderId`) y toda orden que los guardó en su intento: que el reclamo cambie de dueño no quita que la
 * anterior pueda cobrar. Para decidir algo con la respuesta, las filas van bloqueadas antes (`bloquearApartados`).
 */
export async function apartadosPagando(tx: Prisma.TransactionClient, holdIds: string[]) {
  if (!holdIds.length) return [];
  const vivos = await tx.seatHold.findMany({
    where: { id: { in: holdIds }, status: HoldStatus.ACTIVE },
    select: { id: true, orderId: true, expiresAt: true },
  });
  if (!vivos.length) return [];

  const porIntento = await tx.$queryRaw<Array<{ holdId: string; orderId: string }>>`
    SELECT DISTINCT h.id AS "holdId", o.id AS "orderId"
      FROM "SeatHold" h
      JOIN "Order" o ON o."eventId" = h."eventId"
       AND o.status IN ('PENDING'::"OrderStatus", 'FAILED'::"OrderStatus", 'CANCELLED'::"OrderStatus")
      JOIN "PaymentIntent" pi ON pi."orderId" = o.id AND pi.metadata -> 'holdIds' ? h.id
     WHERE h.id IN (${Prisma.join(vivos.map((h) => h.id))})`;

  const ligas = new Map(vivos.map((h) => [h.id, new Set(h.orderId ? [h.orderId] : [])]));
  for (const row of porIntento) ligas.get(row.holdId)?.add(row.orderId);
  const orderIds = [...new Set([...ligas.values()].flatMap((set) => [...set]))];
  if (!orderIds.length) return [];

  const ordenes = await tx.order.findMany({
    where: { id: { in: orderIds } },
    select: { id: true, status: true, paymentId: true },
  });
  const intentos = await tx.paymentIntent.findMany({
    where: { orderId: { in: orderIds } },
    select: { orderId: true, status: true, metadata: true },
  });
  const abiertas = new Set(
    ordenes
      .filter(
        (o) =>
          !puedeSoltarse(
            o,
            intentos.filter((i) => i.orderId === o.id)
          )
      )
      .map((o) => o.id)
  );
  return vivos.filter((h) => [...(ligas.get(h.id) ?? [])].some((id) => abiertas.has(id)));
}

/** 409 «Está pagando», con la hora en que los apartados vencen si el pago no entra. */
export function asientoPagando(apartados: Array<{ id: string; expiresAt: Date }>) {
  const ultimo = Math.max(...apartados.map((a) => a.expiresAt.getTime()));
  return new ConflictException({
    statusCode: 409,
    code: SEAT_PAYING_CODE,
    message:
      'Está pagando: no se puede soltar. Se libera si el pago se rechaza o cuando venza el apartado.',
    venceEn: new Date(ultimo).toISOString(),
    apartados: apartados.map((a) => ({ holdId: a.id, venceEn: a.expiresAt.toISOString() })),
  });
}
