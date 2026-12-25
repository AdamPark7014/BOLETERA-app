import { dinero } from '../inicio/fechas.ts';

/** El precio como se anuncia en la tienda nueva: sin «.00» cuando es redondo ($650, $582.44). */
export function precioCorto(monto: number, moneda = 'MXN'): string {
  return dinero(monto, moneda).replace(/\.00(?=\D*$)/, '');
}
