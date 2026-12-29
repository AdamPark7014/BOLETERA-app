/**
 * Zonas con número de sección: «Gradería 2do nivel · 204» pertenece a la familia
 * «Gradería 2do nivel» y su código es «204». En un recinto grande hay decenas de
 * secciones con el mismo precio: la lista las agrupa por familia y el mapa rotula
 * solo el código, como en los planos de arena.
 */
export function zoneFamily(name: string): {
  family: string;
  code: string | null;
  /** Aviso que viene pegado al nombre («Visibilidad limitada»): se muestra aparte, no como código. */
  note: string | null;
} {
  const parts = name.split(' · ').map((p) => p.trim());
  const notes = parts.filter((p) => NOTE.test(p));
  const core = parts.filter((p) => !NOTE.test(p));
  const note = notes.length ? notes.join(' · ') : null;
  if (core.length <= 1) {
    // «Platea 103»: el número final es la sección y «Platea» la familia.
    const m = /^(.*\D)\s+(\d{2,4}[A-Z]?)$/.exec(core[0] ?? '');
    if (m) return { family: m[1]!.trim(), code: m[2]!, note };
    return { family: core[0] ?? name, code: null, note };
  }
  return { family: core.slice(0, -1).join(' · '), code: core[core.length - 1]!, note };
}

/** Partes del nombre que describen la vista, no la sección. */
const NOTE = /visibilidad|vista (limitada|parcial|obstruida)/i;

export type ZoneGroup<T> = { family: string; items: T[] };

/** Agrupa en el orden dado; una familia aparece donde sale su primer miembro. */
export function groupByFamily<T>(list: readonly T[], nameOf: (item: T) => string): ZoneGroup<T>[] {
  const groups: ZoneGroup<T>[] = [];
  const byFamily = new Map<string, ZoneGroup<T>>();
  for (const item of list) {
    const { family } = zoneFamily(nameOf(item));
    let group = byFamily.get(family);
    if (!group) {
      group = { family, items: [] };
      byFamily.set(family, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** El lado de una zona: «Luneta Derecha», «Balcón Superior Central». */
const LADO = /\s+(central|centro|derech[oa]|izquierd[oa]|norte|sur|oriente|poniente)$/i;

/**
 * Junta los lados de una misma zona cuando cuestan lo mismo: «Luneta Central, Derecha e Izquierda» a un solo precio es
 * una fila, «Luneta»; el lado se elige en el plano. Con un precio distinto en algún lado se quedan separadas.
 */
export function juntarLados<T>(
  grupos: readonly ZoneGroup<T>[],
  precioDe: (item: T) => number
): ZoneGroup<T>[] {
  const base = (g: ZoneGroup<T>) => g.family.replace(LADO, '');
  const porBase = new Map<string, ZoneGroup<T>[]>();
  for (const g of grupos) porBase.set(base(g), [...(porBase.get(base(g)) ?? []), g]);
  return [...porBase].flatMap(([family, lados]) => {
    const precios = new Set(lados.flatMap((g) => g.items.map(precioDe)));
    return lados.length > 1 && precios.size === 1
      ? [{ family, items: lados.flatMap((g) => g.items) }]
      : lados;
  });
}

/** El nombre sin el aviso de vista: «Platea 101 · Visibilidad limitada» → «Platea 101». */
export function withoutNote(name: string): string {
  return name
    .split(' · ')
    .filter((p) => !NOTE.test(p))
    .join(' · ');
}

/**
 * Un nivel del recinto dicho con las palabras de sus zonas: «Nivel 100» con «Platea 103» y «Platea Preferente 110» es
 * «Platea», que es lo que dice la lista de precios. Sin palabra en común se queda con su nombre.
 */
export function nombreDeNivel(nombre: string, secciones: readonly string[]): string {
  const familias = [...new Set(secciones.map((s) => zoneFamily(s).family))].map((f) =>
    f.split(/\s+/)
  );
  const primera = familias[0];
  if (!primera) return nombre;
  let n = 0;
  while (n < primera.length && familias.every((f) => f[n] === primera[n])) n += 1;
  return primera.slice(0, n).join(' ') || nombre;
}
