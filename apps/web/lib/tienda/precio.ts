import { dinero } from '../inicio/fechas.ts';

/** El precio como se anuncia en la tienda nueva: siempre con centavos, igual que en el plano y en el pago. */
export function precioCorto(monto: number, moneda = 'MXN'): string {
  return dinero(monto, moneda);
}
