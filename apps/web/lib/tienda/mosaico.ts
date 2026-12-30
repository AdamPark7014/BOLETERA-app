/** '' una casilla · 'g' grande (2×2) · 'h' ancha (2×1) · 'f' ancha del final, solo en seis columnas. */
export type FormaCartel = '' | 'g' | 'h' | 'f';

/**
 * Formas del mosaico: el primero ancho (2 casillas) y el segundo grande (4), como en la galería; con pocos eventos, todos
 * iguales. En seis columnas el último renglón queda completo: se elige qué formas de arriba dejan al menos medio renglón
 * y los últimos se ensanchan para cerrarlo.
 */
export function formasDe(total: number): FormaCartel[] {
  const formas = Array.from({ length: total }, (): FormaCartel => '');
  if (total < 6) return formas;
  const cabe = (extra: number) => {
    const resto = (total + extra) % 6;
    return resto === 0 || resto >= 3;
  };
  const extra = [4, 3, 1].find(cabe) ?? 4;
  if (extra !== 3) formas[0] = 'h';
  if (extra !== 1) formas[1] = 'g';
  const anchos = (6 - ((total + extra) % 6)) % 6;
  for (let i = 0; i < anchos; i++) formas[total - 1 - i] = 'f';
  return formas;
}
