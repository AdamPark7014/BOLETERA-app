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

/**
 * Tienda en grande (va en negro y dorado): tonos apagados que se distinguen entre sí, del gris de «ocupado» y del
 * dorado de lo elegido. Del precio más alto al más bajo; mismo precio, mismo color. Es la única lista: la usan el plano,
 * el 3D, las leyendas y los dibujos de la muestra. Tienen que distinguirse también en 3D, donde la luz es fría: una perla
 * azulada se veía igual que el azul niebla.
 */
export const SOBRIOS = [
  '#A8DCCB', // menta
  '#B79CC9', // malva
  '#8FA9D6', // azul niebla
  '#C68C94', // rosa viejo
  '#9DAA7C', // oliva
  '#8A86BF', // índigo
  '#A98F86', // topo
  '#6FAFC4', // petróleo
];

export function tonosSobrios(ofertas: readonly OfertaDelPlano[]): Map<string, string> {
  const escalones = [...new Set(ofertas.map(precioDe))].sort((a, b) => b - a);
  return new Map(
    ofertas.map((o) => [o.id, SOBRIOS[escalones.indexOf(precioDe(o)) % SOBRIOS.length]!])
  );
}

export type PrecioDeColor = {
  precio: number;
  color: string;
  /** Cuántas secciones cuestan eso. */
  secciones: number;
};

/** La leyenda: un renglón por precio, del más caro al más barato, con el color que lleva en el plano. */
export function leyendaDePrecios(
  ofertas: readonly OfertaDelPlano[],
  tonos: ReadonlyMap<string, string>
): PrecioDeColor[] {
  const porPrecio = new Map<number, { color: string; secciones: number }>();
  for (const o of ofertas) {
    const precio = precioDe(o);
    const color = tonos.get(o.id);
    if (!(precio > 0 && color)) continue;
    const ya = porPrecio.get(precio);
    if (ya) ya.secciones += 1;
    else porPrecio.set(precio, { color, secciones: 1 });
  }
  return [...porPrecio]
    .map(([precio, e]) => ({ precio, ...e }))
    .sort((a, b) => b.precio - a.precio);
}
