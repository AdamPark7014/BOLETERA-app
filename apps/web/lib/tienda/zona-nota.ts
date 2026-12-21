import { zoneNote } from '@boletera/shared';
import { zonaDelEvento, type ConZona } from './zona.ts';

/**
 * «hora de Cancún» para poner junto a la hora de un evento que NO es de la Ciudad de México; `null` si lo es (ahí no
 * hace falta decir nada). Vive aparte de `zona.ts` porque ese módulo es puro y se prueba sin el paquete compartido.
 */
export function notaDeHora(evento: ConZona | undefined): string | null {
  return zoneNote(zonaDelEvento(evento));
}
