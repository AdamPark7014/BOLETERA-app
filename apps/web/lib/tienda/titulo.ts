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
  const limpio = titulo.replace(/\s+/g, ' ').trim();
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
