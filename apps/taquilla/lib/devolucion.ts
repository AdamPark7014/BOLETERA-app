/** `devolucion` del API: orden cancelada cuyo dinero ya volvió (cuánto, cuándo y quién lo cerró). */
export type Devolucion = { monto: number; moneda: string; fecha: string; por?: string | null };

export const DEVUELTA = 'Cancelada · dinero devuelto';

export function fraseDevolucion(
  monto: string,
  fecha: string,
  por: string | null | undefined
): string {
  return `Devueltos ${monto} el ${fecha}${por ? ` por ${por}` : ''}.`;
}
