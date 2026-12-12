/**
 * Zonas con número de sección: «Gradería 2do nivel · 204» pertenece a la familia
 * «Gradería 2do nivel» y su código es «204». En un recinto grande hay decenas de
 * secciones con el mismo precio: la lista las agrupa por familia y el mapa rotula
 * solo el código, como en los planos de arena.
 */
export function zoneFamily(name: string): { family: string; code: string | null } {
  const i = name.lastIndexOf(' · ');
  if (i <= 0) return { family: name, code: null };
  return { family: name.slice(0, i), code: name.slice(i + 3) };
}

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
