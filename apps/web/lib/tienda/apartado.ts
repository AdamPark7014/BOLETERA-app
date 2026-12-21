import type { ModoCompra } from './juntos.ts';

/** Mensaje cuando «Necesito un lugar accesible» no alcanza: el API contesta 400 «Not enough tickets available» y no aparta nada. */
export const SIN_ACCESIBLES_SUFICIENTES =
  'No hay suficientes lugares accesibles en esta zona. Prueba con menos boletos, con otra zona o elige por lista.';

/**
 * Cuerpo del apartado por cantidad. En zona general solo va la cantidad (no hay butacas que filtrar). En «mejor lugar»
 * se pide juntos y, si el comprador lo pidió, solo butacas accesibles: el API no aparta nada si no alcanzan.
 */
export function cuerpoApartadoPorCantidad(p: {
  eventId: string;
  offerId: string;
  quantity: number;
  modo: ModoCompra;
  accesible: boolean;
}): Record<string, unknown> {
  const base = { eventId: p.eventId, offerId: p.offerId, quantity: p.quantity };
  if (p.modo === 'ga') return base;
  return { ...base, contiguous: true, ...(p.accesible ? { accessible: true } : {}) };
}
