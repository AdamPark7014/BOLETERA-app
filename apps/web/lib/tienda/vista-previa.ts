// Ver la tienda nueva en un solo teléfono, con la tienda de siempre para los demás. Se prueba con node --test.

import { createHash, timingSafeEqual } from 'node:crypto';

export const GALLETA_VISTA = 'bt-vista-nueva';
/** Dos semanas: alcanza para revisarla con calma y se apaga sola. */
export const VISTA_SEGUNDOS = 14 * 24 * 60 * 60;
/** Una clave corta se adivina: con menos de esto, la vista previa queda apagada. */
const CLAVE_MINIMA = 24;

const huella = (texto: string) => createHash('sha256').update(texto).digest('hex');

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const sirve = (clave: string | undefined): clave is string =>
  Boolean(clave && clave.length >= CLAVE_MINIMA);

/** Lo que se guarda en el teléfono si la clave de la liga es la del servidor; `null` si no lo es o si está apagada. */
export function pasePara(
  recibida: string | null | undefined,
  clave: string | undefined
): string | null {
  if (!sirve(clave) || !recibida) return null;
  return iguales(huella(recibida), huella(clave)) ? huella(clave) : null;
}

/** Si el pase guardado sigue valiendo. Cambiar la clave del servidor los apaga todos. */
export function paseVale(pase: string | null | undefined, clave: string | undefined): boolean {
  return sirve(clave) && Boolean(pase) && iguales(pase!, huella(clave));
}
