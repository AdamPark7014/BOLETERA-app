/*
 * Color por zona en el visor 3D de la app.
 *
 * `oro` sigue la idea de SISTEMA-V2 §5.3 (rampa dorada del plano 2D de la app: más claro y más dorado = más caro),
 * ajustada a la franja de luz que el visor deja pasar (`toneZoneColor`: luminosidad 0.46–0.62, saturación ≤ 0.62),
 * porque en 3D la butaca se ve con luces y sombras y la rampa 2D tal cual (de #3A3326 a #E9D3A3) se aplastaría.
 * `categorias` es la paleta de la web (un tono por escalón de precio), para recintos con muchas zonas.
 */
import type { Paleta } from './tipos';

const ESCALONES_WEB = [
  '#E58A9A',
  '#B79BE8',
  '#73ABE3',
  '#5CC3AE',
  '#A6CB78',
  '#E0B07A',
  '#9FB0C2',
  '#D08FC6',
];

/**
 * De la zona más barata a la más cara: del taupe apagado al champaña. Se calcula en HSL (tono 28°→44°, saturación
 * 0.16→0.62, luminosidad 0.47→0.62), justo dentro de lo que `toneZoneColor` deja pasar: así cada escalón conserva su
 * diferencia en pantalla (con la rampa 2D tal cual, los tres primeros escalones salían del mismo color).
 */
const RAMPA_ORO = ['#8B7765', '#A3825C', '#B9935B', '#CCA65C', '#DABA62'];

const GRISES = [
  '#9DB4CC',
  '#B7A6C9',
  '#93BFAE',
  '#D3C3A5',
  '#C9A3A3',
  '#A9B3BD',
  '#C4C9A0',
  '#8FA7B8',
];

function aRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function aHex(rgb: number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Mezcla `a` con `b` (t = 0 → a, t = 1 → b). */
export function mezclar(a: string, b: string, t: number): string {
  const x = aRgb(a);
  const y = aRgb(b);
  return aHex(x.map((v, i) => v + (y[i]! - v) * t));
}

function rampa(stops: string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mezclar(stops[i]!, stops[i + 1]!, x - i);
}

export interface OfertaPrecio {
  id: string;
  precio: number;
  color?: string;
}

/** Id de oferta → color. Mismo precio, mismo color; estable para el mismo listado. */
export function coloresPorOferta(
  ofertas: readonly OfertaPrecio[],
  paleta: Paleta
): Map<string, string> {
  const tonos = new Map<string, string>();
  if (!ofertas.length) return tonos;
  const precios = ofertas.map((o) => o.precio);
  const min = Math.min(...precios);
  const max = Math.max(...precios);
  const escalones = [...new Set(precios)].sort((a, b) => a - b);
  ofertas.forEach((o, i) => {
    if (o.color && /^#[0-9a-f]{6}$/i.test(o.color)) {
      tonos.set(o.id, o.color);
      return;
    }
    if (max <= min) {
      tonos.set(o.id, paleta === 'oro' ? RAMPA_ORO[3]! : GRISES[i % GRISES.length]!);
      return;
    }
    if (paleta === 'oro') {
      // Por posición del escalón (no por el precio en bruto): un recinto con un solo VIP carísimo no deja
      // a todas las demás zonas del mismo tono.
      const k = escalones.indexOf(o.precio);
      tonos.set(o.id, rampa(RAMPA_ORO, escalones.length === 1 ? 0.5 : k / (escalones.length - 1)));
      return;
    }
    const masCaroPrimero = [...escalones].reverse();
    tonos.set(
      o.id,
      masCaroPrimero.length <= ESCALONES_WEB.length
        ? ESCALONES_WEB[masCaroPrimero.indexOf(o.precio)]!
        : rampa(
            ['#6F7F8F', '#8C9DB0', '#A9B9C9', '#C7D2DC', '#E3E8EC'],
            (o.precio - min) / (max - min)
          )
    );
  });
  return tonos;
}
