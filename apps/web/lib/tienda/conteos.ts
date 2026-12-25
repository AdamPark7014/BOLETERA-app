// Cuántos eventos se anuncian en cada categoría, ciudad y recinto. La búsqueda cuenta espectáculos (no funciones) y es a
// donde llevan los enlaces: todas las pantallas usan su cuenta para que el número coincida al llegar. Sin imports.

export type Facetas = {
  categories?: { key: string; count: number }[];
  cities?: { name: string; count: number }[];
  venues?: { slug: string; count: number }[];
};

type Cuentas = {
  categorias: { clave: string; cuenta: number }[];
  ciudades: { nombre: string; cuenta: number }[];
  recintos: { slug: string; eventos: number }[];
};

/**
 * La portada con las cuentas de la búsqueda; lo que la búsqueda no mencione se queda como venía. Con ciudad elegida
 * la categoría que la búsqueda no menciona no tiene nada ahí: se quita en vez de enseñar la cuenta del país.
 */
export function conConteos<P extends Cuentas>(
  p: P,
  f: Facetas | null | undefined,
  enCiudad = false
): P {
  if (!f) return p;
  const cat = new Map((f.categories ?? []).map((c) => [c.key, c.count]));
  const ciu = new Map((f.cities ?? []).map((c) => [c.name, c.count]));
  const rec = new Map((f.venues ?? []).map((v) => [v.slug, v.count]));
  return {
    ...p,
    categorias: p.categorias
      .map((c) => ({
        ...c,
        cuenta: cat.get(c.clave) ?? (enCiudad && f.categories ? 0 : c.cuenta),
      }))
      .filter((c) => c.cuenta > 0),
    ciudades: p.ciudades.map((c) => ({ ...c, cuenta: ciu.get(c.nombre) ?? c.cuenta })),
    recintos: p.recintos.map((r) => ({ ...r, eventos: rec.get(r.slug) ?? r.eventos })),
  };
}

/** Los recintos del API con la cuenta de la búsqueda. */
export function recintosContados<R extends { slug: string; eventCount?: number }>(
  lista: R[],
  f: Facetas | null | undefined
): R[] {
  const rec = new Map((f?.venues ?? []).map((v) => [v.slug, v.count]));
  return lista.map((r) => ({ ...r, eventCount: rec.get(r.slug) ?? r.eventCount }));
}
