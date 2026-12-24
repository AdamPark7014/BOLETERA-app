// Qué significa cada color del plano. Con un solo precio hay un solo color de «libre»; con varios, uno por precio.
// Se prueba con node --test.

import { tonoDeRampa, tonosEvento } from './tonos.ts';

type OfertaDelPlano = { id: string; basePrice: string | number; allInPrice?: number | null };

const precioDe = (o: OfertaDelPlano): number => Number(o.allInPrice ?? o.basePrice) || 0;

/** Mapa id de oferta → color. Doce colores para doce zonas del mismo precio no decían nada. */
export function tonosDelPlano(
  ofertas: readonly OfertaDelPlano[],
  hue = 38,
  k = 1
): Map<string, string> {
  if (new Set(ofertas.map(precioDe)).size > 1) return tonosEvento(ofertas, hue, k);
  const unico = tonoDeRampa(hue, 0, k);
  return new Map(ofertas.map((o) => [o.id, unico]));
}

export type PrecioDeColor = { precio: number; color: string };

/** La leyenda: un renglón por precio, del más caro al más barato, con el color que lleva en el plano. */
export function leyendaDePrecios(
  ofertas: readonly OfertaDelPlano[],
  tonos: ReadonlyMap<string, string>
): PrecioDeColor[] {
  const porPrecio = new Map<number, string>();
  for (const o of ofertas) {
    const precio = precioDe(o);
    const color = tonos.get(o.id);
    if (precio > 0 && color && !porPrecio.has(precio)) porPrecio.set(precio, color);
  }
  return [...porPrecio]
    .map(([precio, color]) => ({ precio, color }))
    .sort((a, b) => b.precio - a.precio);
}
