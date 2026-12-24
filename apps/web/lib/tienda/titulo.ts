// Título del evento partido para la portada: una línea chica y el nombre grande. Sin imports: se prueba con node --test.

export type TituloPartido = {
  /** Palabras de apoyo, en letra chica con tracking («Daniel», «Noche de»). Vacío si el título no se parte. */
  primero: string;
  /** Lo que va en grande («Boaventura», «Jazz»). */
  grande: string;
  /** Qué tan largo es lo grande: ajusta el tamaño de la letra. */
  largo: 'normal' | 'largo' | 'enorme';
};

const NUMERICA = /^[\d.,°º]+$/;

/**
 * Parte un título solo cuando queda bien: de 2 a 4 palabras, y la última (o las dos últimas) caben a tamaño grande.
 * «Daniel Boaventura» → Daniel / Boaventura; «Noche de Jazz» → Noche de / Jazz; un título de 120 letras no se parte.
 */
export function partirTitulo(titulo: string): TituloPartido {
  // El «·» va pegado a la palabra anterior (espacio que no se corta): así nunca abre un renglón.
  const limpio = titulo.replace(/\s+/g, ' ').replace(/ ·/g, '\u00A0·').trim();
  const palabras = limpio.split(' ').filter(Boolean);
  let primero = '';
  let grande = limpio;
  if (palabras.length >= 2 && palabras.length <= 4) {
    const ultima = palabras[palabras.length - 1]!;
    if (!NUMERICA.test(ultima) && ultima.length >= 3 && ultima.length <= 14) {
      primero = palabras.slice(0, -1).join(' ');
      grande = ultima;
    } else {
      const dos = palabras.slice(-2).join(' ');
      if (dos.length <= 16) {
        primero = palabras.slice(0, -2).join(' ');
        grande = dos;
      }
    }
  }
  const n = grande.length;
  const largo = n <= 12 ? 'normal' : n <= 24 ? 'largo' : 'enorme';
  return { primero, grande, largo };
}

// Ancho de cada letra, en em, de Archivo 800 al 112 % de ancho con -0.02em de tracking y en mayúsculas (medido en el
// navegador). Sirve para calcular la letra del título de la portada sin esperar a que cargue la fuente.
const ANCHO_EM: Record<string, number> = {
  A: 0.816,
  B: 0.806,
  C: 0.823,
  D: 0.821,
  E: 0.758,
  F: 0.696,
  G: 0.89,
  H: 0.864,
  I: 0.33,
  J: 0.66,
  K: 0.837,
  L: 0.666,
  M: 1.006,
  N: 0.863,
  O: 0.887,
  P: 0.756,
  Q: 0.887,
  R: 0.818,
  S: 0.759,
  T: 0.738,
  U: 0.852,
  V: 0.793,
  W: 1.071,
  X: 0.814,
  Y: 0.801,
  Z: 0.746,
  Á: 0.816,
  É: 0.758,
  Í: 0.33,
  Ó: 0.887,
  Ú: 0.852,
  Ü: 0.852,
  Ñ: 0.863,
  0: 0.682,
  1: 0.643,
  2: 0.681,
  3: 0.684,
  4: 0.68,
  5: 0.684,
  6: 0.685,
  7: 0.654,
  8: 0.691,
  9: 0.685,
  ' ': 0.224,
  '\u00A0': 0.224,
  '.': 0.313,
  ',': 0.313,
  '-': 0.353,
  "'": 0.251,
  '&': 0.885,
  '!': 0.315,
  '?': 0.641,
  ':': 0.319,
  ';': 0.322,
  '(': 0.353,
  ')': 0.353,
  '/': 0.285,
  '+': 0.671,
  '·': 0.354,
  '°': 0.38,
  '"': 0.476,
};
const ANCHO_DESCONOCIDO = 0.85;

/** Cuántas «em» ocupa una línea de este texto en mayúsculas. */
export function anchoLineaEm(texto: string): number {
  let total = 0;
  for (const ch of texto.toUpperCase()) total += ANCHO_EM[ch] ?? ANCHO_DESCONOCIDO;
  return total;
}

/**
 * Ancho que debe caber en la columna: una sola línea, o, si son varias palabras y es largo, lo que ocupa su palabra
 * más ancha o la mitad del total (el título se parte en dos renglones).
 */
export function anchoTituloEm(texto: string): number {
  const total = anchoLineaEm(texto);
  const palabras = texto.split(' ').filter(Boolean);
  if (palabras.length < 2 || total <= 9) return total;
  return Math.max(...palabras.map(anchoLineaEm), total * 0.56);
}
