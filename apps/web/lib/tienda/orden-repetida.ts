import { ordenMuerta } from '../checkout-attempt.ts';

/**
 * Una llave de idempotencia repetida hace que el API devuelva la orden que ya existe en vez de abrir otra. Si esa
 * orden quedó con un total distinto del que el comprador acaba de aprobar, lo que se hace depende de EN QUÉ ESTADO
 * está: nunca se le dice «toca pagar otra vez» sobre una compra que ya se pagó o que ya tiene un cobro en marcha.
 */

export type OrdenRepetida = {
  status?: string | null;
  totalAmount?: string | number | null;
};

export type DecisionRepetida =
  /** Mismo total (o no hay con qué comparar): se sigue como siempre, hacia su pago o su página. */
  | { tipo: 'seguir' }
  /** Ya se pagó (o se reembolsó): se lleva al comprador a SU compra, sin pedirle pagar otra vez. */
  | { tipo: 'ir-a-su-compra'; motivo: 'pagada' }
  /**
   * Pendiente (o un estado que no conocemos): no se suelta la llave ni se invita a pagar. Con un cobro en marcha o una
   * referencia entregada el API no cancela la orden, responde 409 con cómo retomarla; sin cobro, la cancela él al crear
   * la nueva. Aquí nunca se decide por `order.payment`: el API solo lo llena al liquidar.
   */
  | { tipo: 'sin-cobro' }
  /** Fallida o cancelada: no cobra y no se puede retomar; su llave se suelta y se intenta de nuevo con una orden nueva. */
  | { tipo: 'reintentar' };

const SIN_MAS_COBRO = new Set(['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']);

export function decidirOrdenRepetida(
  orden: OrdenRepetida,
  totalAprobado: number | null
): DecisionRepetida {
  const deLaOrden = Number(orden.totalAmount);
  if (totalAprobado == null || orden.totalAmount == null || !Number.isFinite(deLaOrden)) {
    return { tipo: 'seguir' };
  }
  if (Math.abs(deLaOrden - totalAprobado) < 0.01) return { tipo: 'seguir' };

  const estado = orden.status ?? undefined;
  if (estado && SIN_MAS_COBRO.has(estado)) return { tipo: 'ir-a-su-compra', motivo: 'pagada' };
  if (ordenMuerta(estado)) return { tipo: 'reintentar' };
  // PENDING, o un estado que no conocemos: ante la duda nunca se invita a pagar otra vez.
  return { tipo: 'sin-cobro' };
}
