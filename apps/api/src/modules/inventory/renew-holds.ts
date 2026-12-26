import { BadRequestException, ConflictException } from '@nestjs/common';
import { HoldStatus, Prisma } from '@prisma/client';
import { TOPE_APARTADO_MS } from '../../common/hold-payment-window';
import { puedeCobrarEste } from '../../common/seat-paying';
import { apartadoEsDelComprador, HOLD_NOT_YOURS, type Comprador } from '../orders/hold-claim';

/**
 * Renovar el apartado sin soltarlo (25-12-2026).
 *
 * El mismo apartado se alarga un plazo (el del evento o el del canal) contado desde ahora. Solo si sigue vivo, es de quien
 * lo pide y nadie lo está pagando: uno vencido no revive. Para que nadie retenga lugares sin fin hay un tope total,
 * contado desde que se apartó por primera vez (`SeatHold.createdAt`).
 */

/**
 * Tope total: dos plazos normales desde el primer apartado (web 30 min, caja 10, o 2× el del evento), y nunca más de 45 min.
 * Además, los clientes solo piden renovar si la persona sigue activa en el pago.
 */
export const HOLD_RENEW_MAX_FACTOR = 2;

/** Hasta cuándo se puede alargar, contado desde el primer apartado. */
export function topeDeRenovacion(apartadoEn: number, plazoMs: number) {
  return apartadoEn + Math.min(plazoMs * HOLD_RENEW_MAX_FACTOR, TOPE_APARTADO_MS);
}

export const HOLD_EXPIRED_CODE = 'HOLD_EXPIRED';
/** Ya se vendieron con este apartado: no es un vencimiento y no hay que pedir que se compre otra vez. */
export const HOLD_CONVERTED_CODE = 'HOLD_CONVERTED';
export const HOLD_RENEW_LIMIT_CODE = 'HOLD_RENEW_LIMIT';

/** Cota de ids por llamada: la venta más grande de caja. */
const MAX_IDS = 100;

/** Quién pide: el comprador (sesión firmada o cuenta) o la misma cajera en el mismo turno. */
export type QuienPide =
  | { comprador: Comprador }
  | { caja: { cashierId: string; sessionId: string } };

export function idsDeApartados(valor: unknown): string[] {
  const lista = typeof valor === 'string' ? valor.split(',') : Array.isArray(valor) ? valor : [];
  const ids = [...new Set(lista.filter((id): id is string => typeof id === 'string' && !!id))];
  if (!ids.length || ids.length > MAX_IDS) {
    throw new BadRequestException(`Manda de 1 a ${MAX_IDS} apartados`);
  }
  return ids;
}

export function apartadoNoEsTuyo(message: string) {
  return new ConflictException({ statusCode: 409, code: HOLD_NOT_YOURS, message });
}

function apartadoVencido() {
  return new ConflictException({
    statusCode: 409,
    code: HOLD_EXPIRED_CODE,
    message: 'El apartado venció. Elige tus lugares de nuevo.',
  });
}

/** Los apartados pedidos, todos vivos y de quien pide. Lo ajeno se contesta antes: de otro no se dice ni su estado. */
export async function apartadoPropio(
  db: Pick<Prisma.TransactionClient, 'seatHold'>,
  ids: string[],
  quien: QuienPide
) {
  const holds = await db.seatHold.findMany({ where: { id: { in: ids } } });
  if (holds.length !== ids.length) throw apartadoVencido();

  const esSuyo = (h: (typeof holds)[number]) => {
    if ('caja' in quien) return puedeCobrarEste(quien.caja, h);
    const { userId, sessionId } = quien.comprador;
    return !!(userId || sessionId) && apartadoEsDelComprador(h, quien.comprador);
  };
  if (!holds.every(esSuyo)) {
    throw apartadoNoEsTuyo(
      'caja' in quien
        ? 'Ese apartado es de otra caja o de otro turno.'
        : 'Ese apartado no vale para esta compra. Vuelve al evento y elige de nuevo.'
    );
  }

  if (holds.some((h) => h.status === HoldStatus.CONVERTED)) {
    throw new ConflictException({
      statusCode: 409,
      code: HOLD_CONVERTED_CODE,
      message: 'Esos lugares ya se compraron.',
    });
  }
  const ahora = Date.now();
  if (holds.some((h) => h.status !== HoldStatus.ACTIVE || h.expiresAt.getTime() <= ahora)) {
    throw apartadoVencido();
  }
  if (new Set(holds.map((h) => h.eventId)).size > 1) {
    throw new BadRequestException('Los apartados son de eventos distintos');
  }
  return holds;
}

/**
 * El vencimiento al renovar: un plazo desde ahora, sin pasar del tope y sin acortar lo que ya había. `null` = ya está en
 * el tope y no se alarga más.
 */
export function nuevoVencimiento(p: {
  ahora: number;
  vence: number;
  apartadoEn: number;
  plazoMs: number;
}): number | null {
  const tope = topeDeRenovacion(p.apartadoEn, p.plazoMs);
  if (p.vence >= tope) return null;
  return Math.max(p.vence, Math.min(p.ahora + p.plazoMs, tope));
}
