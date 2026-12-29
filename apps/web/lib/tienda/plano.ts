// Qué significa cada color del plano. Con un solo precio hay un solo color de «libre»; con varios, uno por precio.
// Se prueba con node --test.

import { zoneFamily } from '../zone-family.ts';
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

/** «301» y «302» seguidas son «301 a 302»; las sueltas van con coma: «103 a 107, 114 a 118». */
export function rangoDeSecciones(codigos: readonly string[]): string {
  const nums = codigos.map(Number);
  if (!nums.length || nums.some((n) => !Number.isInteger(n))) return codigos.join(', ');
  const orden = [...new Set(nums)].sort((a, b) => a - b);
  const tramos: [number, number][] = [];
  for (const n of orden) {
    const ultimo = tramos.at(-1);
    if (ultimo && n === ultimo[1] + 1) ultimo[1] = n;
    else tramos.push([n, n]);
  }
  return tramos.map(([a, b]) => (a === b ? `${a}` : `${a}\u00a0a\u00a0${b}`)).join(', ');
}

export type EscalonDeZona = PrecioDeColor & {
  /** Qué secciones cuestan eso, por su número. Vacío si alguna no lo tiene. */
  cuales: string;
  /** Todas las de ese precio avisan «visibilidad limitada». */
  limitada: boolean;
};

/** Los precios de una zona y qué secciones son de cada uno: «6 secciones» no le dice a nadie dónde se va a sentar. */
export function escalonesDeZona(
  ofertas: readonly (OfertaDelPlano & { name?: string | null; zone: string })[],
  tonos: ReadonlyMap<string, string>
): EscalonDeZona[] {
  return leyendaDePrecios(ofertas, tonos).map((e) => {
    const partes = ofertas
      .filter((o) => precioDe(o) === e.precio)
      .map((o) => zoneFamily(o.name || o.zone));
    const codigos = partes.flatMap((p) => (p.code ? [p.code] : []));
    return {
      ...e,
      cuales: codigos.length === partes.length ? rangoDeSecciones(codigos) : '',
      limitada: partes.every((p) => p.note !== null),
    };
  });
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
