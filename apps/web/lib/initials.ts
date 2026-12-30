/** Palabras que no distinguen: «Arena Monterrey» y «Auditorio Metropolitano» salían las dos como «AM». */
const COMMON = /^(de|del|la|el|los|las|y|arena|auditorio|teatro|estadio|foro|palacio|centro)$/i;
const ENLACES = /^(de|del|la|el|los|las|y)$/i;

function siglas(name: string, saltar: RegExp): string {
  const words = name.split(/\s+/).filter((w) => /^[\p{L}\d]/u.test(w));
  const own = words.filter((w) => !saltar.test(w));
  const [first = '', second = ''] = own.length ? own : words;
  return (second ? first[0] + second[0] : first.slice(0, 2)).toUpperCase();
}

/** Iniciales para la miniatura cuando no hay foto: dos letras de lo que distingue al nombre. */
export function initialsOf(name: string): string {
  return siglas(name, COMMON);
}

/**
 * Iniciales de una lista: las de siempre («Auditorio Metropolitano» es «AM», «Teatro de prueba» es «TP»). Si dos nombres
 * dan las mismas, cada uno lleva las de lo que lo distingue («Arena Monterrey» y «Auditorio Metropolitano»: «MO» y «ME»).
 */
export function initialsDistintas(names: readonly string[]): string[] {
  const todas = names.map((n) => siglas(n, ENLACES));
  return todas.map((s, i) =>
    todas.filter((x) => x === s).length > 1 ? initialsOf(names[i] ?? '') : s
  );
}
