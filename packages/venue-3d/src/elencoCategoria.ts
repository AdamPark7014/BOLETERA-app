/**
 * Quién se ve en el escenario según el tipo de evento (solo dibujo realista).
 *
 * Un piano y tres músicos en una comedia o en un partido es información falsa. Por eso el elenco depende de la categoría del evento:
 *  - música (concierto, festival): el elenco musical;
 *  - comedia (comedia, stand-up): un micrófono de pie y un banco alto;
 *  - todo lo demás, y también cuando la app no manda la categoría: el escenario vacío, con su luz.
 *
 * Es matemática pura (sin three ni React) para probarla con `node --test`.
 */

export type ElencoTipo = 'musica' | 'comedia' | 'ninguno';
export type RecintoTipo = 'sala' | 'arena';

/** Categorías de la base (`EventCategory`) y sus nombres comunes en español e inglés, sin acentos ni mayúsculas. */
const MUSICA = [
  'music',
  'musica',
  'concert',
  'concierto',
  'festival',
  'recital',
  'orquesta',
  'sinfonic',
];
const COMEDIA = ['comedy', 'comedia', 'standup', 'stand-up', 'stand up', 'humor', 'monologo'];

function limpia(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Qué elenco dibujar para una categoría (`MUSIC`, `COMEDY`, `STANDUP`, `SPORTS`…). Sin categoría: escenario vacío. */
export function elencoDeCategoria(categoria?: string | null): ElencoTipo {
  if (typeof categoria !== 'string') return 'ninguno';
  const c = limpia(categoria);
  if (!c) return 'ninguno';
  if (COMEDIA.some((k) => c.includes(k))) return 'comedia';
  if (MUSICA.some((k) => c.includes(k))) return 'musica';
  return 'ninguno';
}

/** Con más de estas butacas el recinto es una arena (sin proscenio, telones ni ciclorama); con menos, una sala de teatro o auditorio. */
export const BUTACAS_ARENA = 9000;

export function tipoDeRecinto(butacas: number, tipoEscenario?: string): RecintoTipo {
  if (tipoEscenario === 'field') return 'arena';
  return butacas > BUTACAS_ARENA ? 'arena' : 'sala';
}
