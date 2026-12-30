import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { bloquearVenta, claveDeVenta, formaDeVenta } from '../../common/venta-de-caja';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Que un cobro sin respuesta no se vuelva dos ventas (30-12-2026). La caja mandó una venta, no supo en qué quedó y el
 * cajero la cambió (otra forma de pago, otros lugares): la clave nueva no la reconoce nadie. Lo decide el servidor antes de
 * cobrar la nueva: si la anterior quedó, lo dice; si no llegó, la cierra para que ya no pueda entrar tarde.
 */

const VENDIDA: readonly string[] = ['COMPLETED', 'PARTIALLY_REFUNDED'];
/** Una caja no arrastra más ventas sin respuesta que estas. */
const MAX_ANTERIORES = 10;
const ESPERA_MS = 4_000;
const CADA_MS = 150;
/** Pasado esto, una orden «en proceso» no va a contestar en lo que dura la espera. */
const RECIENTE_MS = 15_000;

const ORDEN = {
  id: true,
  publicId: true,
  clientSaleId: true,
  status: true,
  cashierId: true,
  totalAmount: true,
  currency: true,
  paymentMethod: true,
  posOps: true,
  createdAt: true,
} as const;
type Orden = Prisma.OrderGetPayload<{ select: typeof ORDEN }>;

const FORMAS = { CASH: 'en efectivo', CARD: 'con tarjeta', MIXED: 'en pago mixto' } as const;

/** «BT-12 por $500.00 en efectivo». */
function cual(orden: Orden) {
  const total = Number(orden.totalAmount);
  return total > 0
    ? `${orden.publicId} por $${total.toFixed(2)} ${FORMAS[formaDeVenta(orden)]}`
    : orden.publicId;
}

const datos = (orden: Orden) => ({
  clientSaleId: orden.clientSaleId,
  publicId: orden.publicId,
  total: Number(orden.totalAmount),
  currency: String(orden.currency),
  paymentMethod: formaDeVenta(orden),
});

/**
 * Los lugares que manda la caja ya se vendieron en otra venta suya. 422 y no 400 ni 409: las apps publicadas toman esos dos
 * como «vencido» u «ocupado» y vuelven a apartar, que es justo la venta doble.
 */
export async function siYaSeVendieron(
  db: Pick<PrismaService, 'order'>,
  apartados: Array<{ status: string; orderId: string | null }>
) {
  const ids = [
    ...new Set(
      apartados.flatMap((a) => (a.status === 'CONVERTED' && a.orderId ? [a.orderId] : []))
    ),
  ];
  if (!ids.length) return;
  const orden = await db.order.findFirst({
    where: { id: { in: ids }, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] } },
    select: ORDEN,
  });
  if (!orden) return;
  throw new UnprocessableEntityException({
    statusCode: 422,
    code: 'HOLDS_ALREADY_SOLD',
    message: `Estos lugares ya se vendieron en la venta ${cual(orden)}. No vuelvas a cobrar: ábrela en Buscar y entrega sus boletos.`,
    ...datos(orden),
  });
}

/** Las claves que la caja dice no saber en qué quedaron, sin repetir y sin la de esta venta. */
export function clavesAnteriores(crudo: unknown, actual?: string) {
  if (!Array.isArray(crudo)) return [];
  const claves = crudo.flatMap((c) => (typeof c === 'string' && c.trim() ? [c.trim()] : []));
  return [...new Set(claves)]
    .filter((c) => c.length <= 80 && c !== actual)
    .slice(0, MAX_ANTERIORES);
}

type Quien = { organizationId: string; terminalId: string; sessionId: string; cashierId: string };

async function leerOrden(db: Pick<Prisma.TransactionClient, 'order'>, q: Quien, clave: string) {
  return db.order.findUnique({ where: claveDeVenta(q.organizationId, clave), select: ORDEN });
}

/**
 * Antes de cobrar una venta nueva, aclara las anteriores sin respuesta. Lanza 409 si alguna quedó vendida
 * (`VENTA_ANTERIOR_REGISTRADA`), sigue en proceso (`VENTA_ANTERIOR_EN_PROCESO`) o se cobró sin boletos
 * (`VENTA_ANTERIOR_POR_DEVOLVER`); la caja la enseña y quita esa clave. La que nunca llegó queda cerrada sin cobro.
 */
export async function aclararAnteriores(prisma: PrismaService, q: Quien, claves: string[]) {
  for (const clave of claves) {
    const hasta = Date.now() + ESPERA_MS;
    let orden = await leerOrden(prisma, q, clave);
    while (
      orden?.status === 'PENDING' &&
      Date.now() < hasta &&
      Date.now() - orden.createdAt.getTime() < RECIENTE_MS
    ) {
      await new Promise((r) => setTimeout(r, CADA_MS));
      orden = await leerOrden(prisma, q, clave);
    }
    orden ??= await cerrarSinCobro(prisma, q, clave);
    // De otro cajero no se dice nada: esa clave no es suya.
    if (!orden || orden.cashierId !== q.cashierId) continue;
    if (VENDIDA.includes(orden.status)) {
      throw new ConflictException({
        statusCode: 409,
        code: 'VENTA_ANTERIOR_REGISTRADA',
        message: `La venta anterior sí quedó: ${cual(orden)}. No se cobró la nueva.`,
        ...datos(orden),
      });
    }
    if (orden.status === 'PENDING') {
      throw new ConflictException({
        statusCode: 409,
        code: 'VENTA_ANTERIOR_EN_PROCESO',
        message: `La venta anterior ${orden.publicId} sigue en proceso. No se cobró la nueva: espera un momento y vuelve a intentar.`,
        ...datos(orden),
      });
    }
    if (orden.status === 'PENDING_REFUND') {
      throw new ConflictException({
        statusCode: 409,
        code: 'VENTA_ANTERIOR_POR_DEVOLVER',
        message: `La venta anterior ${cual(orden)} se cobró y no dio boletos: hay que devolver ese dinero. No se cobró la nueva.`,
        ...datos(orden),
      });
    }
  }
}

/**
 * La que no tiene orden se cierra con el candado de la venta: si llega tarde, `exigirVentaAbierta` la rechaza
 * (solo a la caja con `registraDevoluciones`; la que manda esta lista siempre lo lleva). Devuelve la
 * orden si entró justo antes. La que la caja anotó como cobrada no se toca: ese dinero lo resuelve su propio camino.
 */
function cerrarSinCobro(prisma: PrismaService, q: Quien, clave: string) {
  return prisma.$transaction(async (tx) => {
    await bloquearVenta(tx, q.organizationId, clave);
    const orden = await leerOrden(tx, q, clave);
    if (orden) return orden;
    const where = claveDeVenta(q.organizationId, clave);
    if (await tx.posVenta.findUnique({ where, select: { id: true } })) return null;
    await tx.posVenta.create({
      data: {
        organizationId: q.organizationId,
        clientSaleId: clave,
        terminalId: q.terminalId,
        sessionId: q.sessionId,
        cashierId: q.cashierId,
        monto: 0,
        sinCobro: true,
        forma: 'CASH',
        holdIds: [],
        cerradaEn: new Date(),
        cerradaPor: 'SERVIDOR',
        motivo: 'No llegó al servidor y el cajero siguió con otra venta',
      },
    });
    return null;
  });
}
