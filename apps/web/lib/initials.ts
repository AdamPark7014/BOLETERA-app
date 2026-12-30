/** Palabras que no distinguen: «Arena Monterrey» y «Auditorio Metropolitano» salían las dos como «AM». */
const COMMON = /^(de|del|la|el|los|las|y|arena|auditorio|teatro|estadio|foro|palacio|centro)$/i;

/** Iniciales para la miniatura cuando no hay foto: dos letras de lo que distingue al nombre. */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[\p{L}\d]/u.test(w));
  const own = words.filter((w) => !COMMON.test(w));
  const [first = '', second = ''] = own.length ? own : words;
  return (second ? first[0] + second[0] : first.slice(0, 2)).toUpperCase();
}

/**
 * Iniciales de una lista sin repetidas: si dos nombres dan las mismas («Teatro de prueba» y «Foro de prueba»), llevan la
 * primera letra del nombre completo, que sí las distingue.
 */
export function initialsDistintas(names: readonly string[]): string[] {
  const cortas = names.map(initialsOf);
  return cortas.map((c, i) => {
    if (cortas.filter((x) => x === c).length < 2) return c;
    const primera = names[i]!.trim().charAt(0).toUpperCase();
    return primera + c.charAt(0);
  });
}
