/** Precio de cada sección del plano al publicar: el que escribió el promotor. Aquí no se inventa ninguno. */

type OfertaConPrecio = { id: string; name: string; zone: string; precio: number };
type SeccionDelPlano = { slug: string; name: string };

const llano = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Zonas escritas a mano o por la IA («VIP», «Balcón») que son una sección del plano (`vip`, `balcon`): sección → oferta.
 * Solo cuando no hay duda: una oferta para una sección que todavía no tiene la suya.
 */
export function ofertasPorNombre(
  secciones: SeccionDelPlano[],
  ofertas: OfertaConPrecio[]
): Map<string, string> {
  const conOferta = new Set(ofertas.map((o) => o.zone));
  const slugs = new Set(secciones.map((s) => s.slug));
  const libres = ofertas.filter((o) => !slugs.has(o.zone) && o.precio > 0);
  const pares = new Map<string, string>();
  for (const seccion of secciones) {
    if (conOferta.has(seccion.slug)) continue;
    const nombres = [llano(seccion.name), llano(seccion.slug)];
    const iguales = secciones.filter((s) => llano(s.name) === nombres[0]);
    const suyas = libres.filter(
      (o) => nombres.includes(llano(o.zone)) || nombres.includes(llano(o.name))
    );
    if (iguales.length === 1 && suyas.length === 1 && ![...pares.values()].includes(suyas[0].id)) {
      pares.set(seccion.slug, suyas[0].id);
    }
  }
  return pares;
}

/**
 * Precio de una sección que nadie ha tasado: el más bajo que escribió el promotor, o el más alto si es preferente. Antes
 * se multiplicaba (0.7 y 1.5) y salían a la venta precios que nadie había puesto. Sin ningún precio, `null`.
 */
export function precioDeSeccionNueva(categoria: string, escritos: number[]): number | null {
  const validos = escritos.filter((p) => Number.isFinite(p) && p > 0);
  if (!validos.length) return null;
  return categoria === 'premium' ? Math.max(...validos) : Math.min(...validos);
}
