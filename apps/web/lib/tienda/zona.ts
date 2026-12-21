/**
 * Zona horaria de un evento. Un evento se lee en la hora de SU recinto (Cancún, Tijuana…), no en la del navegador y
 * tampoco en la de México por costumbre: un comprador en Madrid que mira un show en Cancún debe ver la hora que
 * marca el reloj de Cancún. Módulo puro y sin imports de otros paquetes, para que lo prueben `node --test`.
 */

export const ZONA_PLATAFORMA = 'America/Mexico_City';

const validas = new Map<string, boolean>();

function conoce(zona: string): boolean {
  const antes = validas.get(zona);
  if (antes != null) return antes;
  let ok = true;
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: zona });
  } catch {
    ok = false;
  }
  validas.set(zona, ok);
  return ok;
}

/** Zona IANA válida, o la de la plataforma si falta o `Intl` no la conoce (nunca debe tirar una pantalla). */
export function zonaValida(zona: string | null | undefined): string {
  const limpia = typeof zona === 'string' ? zona.trim() : '';
  if (!limpia || limpia === ZONA_PLATAFORMA) return ZONA_PLATAFORMA;
  return conoce(limpia) ? limpia : ZONA_PLATAFORMA;
}

export type ConZona = {
  timezone?: string | null;
  /** El recinto puede venir como objeto (con su zona) o solo como nombre (cuenta, billetera): ahí no hay zona. */
  venue?: { timezone?: string | null } | string | null;
} | null;

/**
 * La zona que manda la API para el evento: la del evento (la misma que imprimen el correo y el PDF), solo si falta la
 * de su recinto, y si tampoco hay, la de la plataforma. Nunca se invierte el orden: en eventos viejos difieren.
 */
export function zonaDelEvento(evento: ConZona | undefined): string {
  const recinto = typeof evento?.venue === 'object' ? evento.venue?.timezone : null;
  return zonaValida(evento?.timezone ?? recinto);
}

/** `true` cuando el evento NO se lee en la hora de Ciudad de México: ahí hay que decir «hora de Cancún». */
export function esOtraZona(zona: string | null | undefined): boolean {
  return zonaValida(zona) !== ZONA_PLATAFORMA;
}
