/**
 * Lo que se le dice al cajero de cada venta de la cola: el consejo, el botón y si puede resolverla a mano.
 *
 * Pega `queue-review.ts` (puro, probado con node) con los textos de `@boletera/shared` (`reviewAdvice`, `reviewActionLabel`,
 * `canResolveByHand`), que son los mismos de Android. Vive aparte porque `@boletera/shared` solo se carga por el bundler.
 */
import {
  canResolveByHand,
  checkoutConflictFromBody,
  reviewActionLabel,
  reviewAdvice,
  type CheckoutConflict,
} from '@boletera/shared';
import { money } from './cash';
import { montoDeVenta, tenderDePayload, yaResuelta, type VentaEnCola } from './queue-review';

/** El conflicto de la venta: el motivo que guardó el servidor o, si está en proceso, `ORDER_PENDING`. Sin motivo legible, null. */
export function conflictoDeFila(v: VentaEnCola): CheckoutConflict | null {
  if (v.revision) return checkoutConflictFromBody(v.revision);
  if (v.pending) {
    return { kind: 'ORDER_PENDING', publicId: v.pending.publicId ?? null, message: null };
  }
  return null;
}

/**
 * El consejo con la forma de pago de la venta (`tender` sale del payload: partes de pago → mixto, tarjeta o efectivo).
 * Una venta guardada con una versión anterior no trae el motivo ni el monto: se da el consejo genérico sin inventar cifras.
 */
export function consejoDeFila(v: VentaEnCola): string {
  if (yaResuelta(v)) return 'No entregues boletos de esta venta. Quítala de la lista.';
  const conflict = conflictoDeFila(v);
  const tender = tenderDePayload(v.payload);
  const amount = montoDeVenta(v);
  if (amount == null && (!conflict || conflict.kind === 'ORDER_FAILED')) {
    return tender === 'CASH'
      ? 'No se registró esta venta. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero.'
      : 'No se registró esta venta. El cliente ya pagó: avisa a tu supervisor antes de devolverle el dinero o anular el cobro en la terminal.';
  }
  return reviewAdvice(conflict, amount ?? 0, money, tender);
}

/** El botón principal de la venta: «Ya devolví», «Ya la resolví», «Confirmar $B y enviar» o «Reintentar ahora». */
export function etiquetaDeAccion(v: VentaEnCola): string {
  return reviewActionLabel(conflictoDeFila(v), money);
}

/** `false` si está en proceso: el servidor todavía puede completarla. */
export function sePuedeResolverAMano(v: VentaEnCola): boolean {
  return canResolveByHand(conflictoDeFila(v));
}

/** La pregunta antes de «Ya devolví» / «Ya la resolví» (misma de Android). El total cambiado no lleva: su botón ya lo dice. */
export function preguntaDeResolver(v: VentaEnCola): string | null {
  const conflict = conflictoDeFila(v);
  if (conflict?.kind === 'ORDER_PENDING' || conflict?.kind === 'TOTAL_CHANGED') return null;
  if (conflict?.kind === 'REFUND_REQUIRED') {
    return `¿Ya le devolviste ${money(conflict.refundAmount)} al cliente?`;
  }
  return '¿Ya resolviste esta venta con el cliente?';
}
