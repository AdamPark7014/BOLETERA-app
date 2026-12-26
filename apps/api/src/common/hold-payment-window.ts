import { HoldStatus, type Prisma } from '@prisma/client';

/**
 * Apartado «en pago» (25-12-2026). Mientras un cobro REAL está en curso, el apartado no vence: ni el barrido ni otra
 * compra toman esos lugares. No es un estado nuevo: se alarga `SeatHold.expiresAt`, que ya respetan los barridos.
 *
 * Reglas: solo se alarga al iniciar un cobro (crear la orden, abrir otro intento, confirmar en caja antes de la terminal),
 * nunca al abrir o recargar el pago; y hay un tope absoluto de 45 min desde que se apartó (vale al apartar, renovar, cobrar
 * y volver a apartar en la caja), así que reintentar no retiene lugares sin fin. Si el cobro no llega a abrirse, el plazo
 * regresa a lo que ya se veía, nunca a menos. OXXO y SPEI conservan su fecha límite (horas), que se pone aparte.
 */

const minutos = (nombre: string, porDefecto: number) => {
  const n = Number(process.env[nombre]);
  return (Number.isFinite(n) && n > 0 ? n : porDefecto) * 60_000;
};

/** En línea: el reto 3-D Secure admite hasta 10 min; el resto es margen para la ventana del banco y su aviso. */
export const PAGO_EN_LINEA_MS = () => minutos('PAYMENT_HOLD_CARD_MINUTES', 15);
/** En caja: la terminal bancaria resuelve en segundos; cinco minutos cubren reintentar la tarjeta. */
export const PAGO_EN_CAJA_MS = () => minutos('PAYMENT_HOLD_POS_MINUTES', 5);
/** Tope absoluto desde que se apartó (`SeatHold.createdAt`). */
export const TOPE_APARTADO_MS = 45 * 60_000;
/** Si ni alargando queda esto, la caja no abre la terminal. */
export const MINIMO_PARA_TERMINAL_MS = 90_000;

export function vencimientoParaCobro(p: {
  ahora: number;
  vence: number;
  apartadoEn: number;
  ventanaMs: number;
}): number {
  return Math.max(p.vence, Math.min(p.ahora + p.ventanaMs, p.apartadoEn + TOPE_APARTADO_MS));
}

/** Lo que tenía cada apartado antes de iniciar el cobro: lo que la persona ya veía y cuándo se apartó. */
export type AntesDelCobro = Map<string, { veia: Date; apartadoEn: Date }>;

/**
 * Alarga lo apartado para un cobro real. Va dentro de la transacción del cobro, con los apartados ya reclamados.
 * `antes`: lo que tenía cada uno (lo mínimo a lo que puede volver si el cobro no abre). `hasta`: el primero que vence ahora.
 */
export async function alargarParaCobro(
  tx: Prisma.TransactionClient,
  holdIds: string[],
  ventanaMs = PAGO_EN_LINEA_MS()
): Promise<{ antes: AntesDelCobro; hasta: Date | null }> {
  if (!holdIds.length) return { antes: new Map(), hasta: null };
  const holds = await tx.seatHold.findMany({
    where: { id: { in: holdIds }, status: HoldStatus.ACTIVE },
    select: { id: true, createdAt: true, expiresAt: true },
  });
  const ahora = Date.now();
  const quedan: number[] = [];
  for (const h of holds) {
    const nuevo = vencimientoParaCobro({
      ahora,
      vence: h.expiresAt.getTime(),
      apartadoEn: h.createdAt.getTime(),
      ventanaMs,
    });
    quedan.push(nuevo);
    if (nuevo <= h.expiresAt.getTime()) continue;
    await tx.seatHold.updateMany({
      where: { id: h.id, status: HoldStatus.ACTIVE },
      data: { expiresAt: new Date(nuevo) },
    });
  }
  return {
    antes: new Map(holds.map((h) => [h.id, { veia: h.expiresAt, apartadoEn: h.createdAt }])),
    hasta: quedan.length ? new Date(Math.min(...quedan)) : null,
  };
}

/**
 * El cobro no se pudo abrir: el plazo largo regresa a lo que ya se veía, o a `hasta` si es más (sin pasar del tope). Solo
 * toca lo que sigue reclamado por ESA orden: si otra ya lo tomó, manda su plazo.
 */
export function acortarSinCobro(
  db: Pick<Prisma.TransactionClient, 'seatHold'>,
  orderId: string,
  antes: AntesDelCobro,
  hasta?: Date
) {
  return [...antes].map(([id, { veia, apartadoEn }]) => {
    const plazo = hasta ? Math.min(hasta.getTime(), apartadoEn.getTime() + TOPE_APARTADO_MS) : 0;
    const queda = new Date(Math.max(veia.getTime(), plazo));
    return db.seatHold.updateMany({
      where: { id, orderId, status: HoldStatus.ACTIVE, expiresAt: { gt: queda } },
      data: { expiresAt: queda },
    });
  });
}
