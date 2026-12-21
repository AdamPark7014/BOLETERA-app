import type { LodThresholds } from '@boletera/venue-engine';

/** Con tantas butacas visibles o menos, se dibujan una por una desde un zoom bajo. */
export const SEATS_LEGIBLES = 6000;

/**
 * Los bloques agrupados («clusters») de un nivel de 2,000 butacas se leen como manchas, no como filas: si lo
 * que se ve es poco, se dibuja butaca por butaca desde mucho más lejos. `undefined` = umbrales de siempre.
 */
export function umbralesLod(butacasVisibles: number): LodThresholds | undefined {
  return butacasVisibles <= SEATS_LEGIBLES ? { clusters: 0.12, seats: 0.12 } : undefined;
}
