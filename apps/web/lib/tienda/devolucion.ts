/** `devolucion` del API: orden cancelada cuyo dinero ya volvió. Al comprador no se le dice quién del personal. */
export type Devolucion = { monto: number; moneda: string; fecha: string };

export const DEVUELTA = 'Cancelada · dinero devuelto';

export function fraseDevolucion(monto: string, fecha: string): string {
  return `Devueltos ${monto} el ${fecha} por el organizador.`;
}
