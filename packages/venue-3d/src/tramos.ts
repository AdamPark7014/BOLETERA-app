/** Letreros por tramo de secciones seguidas: «303 a 309». Sin imports: se prueba con node --test. */

export type Tramo<T> = { texto: string; secciones: T[] };

/**
 * Parte las secciones de un mismo nivel y color en tramos de números seguidos. `null` si alguna no trae número: ahí
 * se queda el nombre del nivel.
 */
export function tramosDe<T extends { codigo: string }>(secciones: readonly T[]): Tramo<T>[] | null {
  if (!secciones.length || secciones.some((s) => !/^\d+$/.test(s.codigo))) return null;
  const orden = [...secciones].sort((a, b) => Number(a.codigo) - Number(b.codigo));
  const tramos: T[][] = [];
  for (const s of orden) {
    const ultimo = tramos.at(-1);
    const previa = ultimo?.at(-1);
    if (ultimo && previa && Number(s.codigo) - Number(previa.codigo) <= 1) ultimo.push(s);
    else tramos.push([s]);
  }
  return tramos.map((t) => {
    const a = t[0]!.codigo;
    const b = t.at(-1)!.codigo;
    return { texto: a === b ? a : `${a} a ${b}`, secciones: t };
  });
}
