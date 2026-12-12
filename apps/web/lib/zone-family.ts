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

/** El nombre sin el aviso de vista: «Platea 101 · Visibilidad limitada» → «Platea 101». */
export function withoutNote(name: string): string {
  return name
    .split(' · ')
    .filter((p) => !NOTE.test(p))
    .join(' · ');
}
