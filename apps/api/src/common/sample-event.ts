import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Evento de muestra (`Event.esMuestra`): se puede comprar de principio a fin con pago de demostración, y nada de eso es
 * dinero, entrada ni aviso de verdad. El candado está en el servidor:
 *  - cobro: solo la confirmación de demostración (ninguna pasarela real, aunque esté encendida);
 *  - sin correos ni factura, fuera de reportes de dinero, cortes, liquidaciones y tableros de ventas;
 *  - la taquilla y la puerta lo rechazan;
 *  - el boleto dice «Muestra, no válido».
 *
 * La marca la pone solo la semilla (fuera del repo); ninguna ruta de la API la enciende ni la apaga.
 */
export const SAMPLE_LABEL = 'Muestra, no válido';

/** Fuente de la confirmación de pago que acepta una orden de muestra (`completeOrder`). */
export const SAMPLE_PAYMENT_SOURCE = 'demo_confirm';

/** Filtro de la relación `event` que deja fuera la muestra; va dentro de `event: {…}` si ya hay otro filtro. */
export const REAL_EVENT = { esMuestra: false } as const;

/** `where` de lo que cuelga de un evento (órdenes, boletos) sin la muestra. */
export const REAL_ORDERS = { event: REAL_EVENT } as const;

/** SQL crudo: la orden con alias `o` no es de un evento de muestra. */
export const REAL_ORDER_SQL = Prisma.raw(
  'NOT EXISTS (SELECT 1 FROM "Event" se WHERE se.id = o."eventId" AND se."esMuestra")'
);

const REFUSALS = {
  channel:
    'Es un evento de muestra: no se vende en taquilla ni se emiten cortesías. Solo se compra en la tienda con pago de demostración.',
  payment: 'Es un evento de muestra: solo se acepta el pago de demostración con tarjeta.',
  promo: 'Es un evento de muestra: no se aplican códigos.',
  gate: 'Boleto de muestra, no válido para entrar.',
  invoice: 'Las compras de muestra no se facturan.',
  refund: 'Las compras de muestra no tienen dinero que devolver.',
  transfer: 'Los boletos de muestra no se pueden transferir ni revender.',
  season: 'Un abono no puede incluir funciones de muestra.',
  notice: 'Es un evento de muestra: no se mandan correos.',
  device:
    'Boleto de muestra: ábrelo en el mismo navegador o teléfono donde lo compraste. No se mandan códigos por correo.',
} as const;

export type SampleRefusal = keyof typeof REFUSALS;

export function sampleRefusal(kind: SampleRefusal): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    code: 'EVENT_IS_SAMPLE',
    message: REFUSALS[kind],
  });
}

export function isSample(event: { esMuestra?: boolean | null } | null | undefined): boolean {
  return event?.esMuestra === true;
}

/** Lanza si el evento es de muestra. */
export function assertNotSample(
  event: { esMuestra?: boolean | null } | null | undefined,
  kind: SampleRefusal
): void {
  if (isSample(event)) throw sampleRefusal(kind);
}
