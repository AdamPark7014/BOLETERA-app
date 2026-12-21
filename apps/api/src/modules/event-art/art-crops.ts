/**
 * Geometría de los recortes (pura, sin imágenes): qué parte de la foto entra en cada formato para que el
 * punto focal quede donde debe y nunca se corte la cabeza. `art-compose.ts` la usa para dibujar.
 */
import type { ArtFocal, ArtVariantName, Box } from './art-types';

export type Rect = { left: number; top: number; width: number; height: number };

export type VariantSpec = {
  name: ArtVariantName;
  /** «3:4». */
  ratioLabel: string;
  ratio: number;
  /** Ancho del archivo grande cuando la foto da para tanto. */
  nominalW: number;
  /** Menos que esto (2x de una pantalla típica) se ve borroso: la foto se compone en vez de recortarse. */
  minMasterW: number;
  /** Anchos sugeridos (1x, 2x, 3x…); siempre dentro de `ART_WIDTHS`. */
  widths: number[];
  /** Si lleva versión con título, fecha y recinto. */
  titled: boolean;
  /** Dónde cae el punto focal dentro del recorte (0 a 1). */
  focus: { x: number; y: number };
  /** Lo mismo cuando lleva texto: la cara sube para dejar el pie libre. */
  titledFocus: { x: number; y: number };
  /** Si es mayor que 0, el recorte se cierra hasta que la cara ocupe esa fracción del ancho (icono). */
  faceFraction?: number;
  /** Lo mismo para la versión con título (el celular acerca el retrato: cara y torso llenan el tercio de arriba). */
  titledFaceFraction?: number;
  /** De qué lado va el texto en la versión con título. */
  textSide: 'bottom' | 'left';
};

export const VARIANTS: VariantSpec[] = [
  {
    name: 'icon',
    ratioLabel: '1:1',
    ratio: 1,
    nominalW: 768,
    minMasterW: 256,
    widths: [128, 256, 384, 768],
    titled: false,
    focus: { x: 0.5, y: 0.46 },
    titledFocus: { x: 0.5, y: 0.46 },
    faceFraction: 0.42,
    textSide: 'bottom',
  },
  {
    name: 'card',
    ratioLabel: '4:5',
    ratio: 4 / 5,
    nominalW: 1080,
    minMasterW: 640,
    widths: [320, 640, 960, 1080],
    titled: true,
    focus: { x: 0.5, y: 0.4 },
    titledFocus: { x: 0.5, y: 0.3 },
    textSide: 'bottom',
  },
  {
    name: 'poster',
    ratioLabel: '3:4',
    ratio: 3 / 4,
    nominalW: 1200,
    minMasterW: 720,
    widths: [360, 720, 1080, 1200],
    titled: true,
    focus: { x: 0.5, y: 0.4 },
    titledFocus: { x: 0.5, y: 0.3 },
    textSide: 'bottom',
  },
  {
    name: 'phone',
    ratioLabel: '9:19.5',
    ratio: 9 / 19.5,
    nominalW: 1170,
    minMasterW: 780,
    widths: [390, 780, 1170],
    titled: true,
    focus: { x: 0.5, y: 0.36 },
    titledFocus: { x: 0.5, y: 0.3 },
    faceFraction: 0.46,
    titledFaceFraction: 0.46,
    textSide: 'bottom',
  },
  {
    name: 'tablet',
    ratioLabel: '4:3',
    ratio: 4 / 3,
    nominalW: 1600,
    minMasterW: 1024,
    widths: [512, 1024, 1600],
    titled: false,
    focus: { x: 0.5, y: 0.38 },
    titledFocus: { x: 0.5, y: 0.38 },
    textSide: 'left',
  },
  {
    name: 'web',
    ratioLabel: '16:9',
    ratio: 16 / 9,
    nominalW: 1920,
    minMasterW: 1280,
    widths: [640, 1280, 1920],
    titled: true,
    focus: { x: 0.64, y: 0.38 },
    titledFocus: { x: 0.5, y: 0.4 },
    textSide: 'left',
  },
  {
    name: 'banner',
    ratioLabel: '12:5',
    ratio: 12 / 5,
    nominalW: 2400,
    minMasterW: 1440,
    widths: [960, 1920, 2400],
    titled: false,
    focus: { x: 0.68, y: 0.36 },
    titledFocus: { x: 0.68, y: 0.36 },
    textSide: 'left',
  },
];

/** Cuánto se permite agrandar la foto respecto a sus píxeles reales antes de componerla en vez de recortarla. */
export const MAX_UPSCALE = 1.35;
/** En una composición la foto se dibuja con esta ampliación máxima: se ve nítida. */
export const COMPOSE_UPSCALE = 1.15;

export function boxToRect(box: Box, size: { width: number; height: number }): Rect {
  return {
    left: box.x * size.width,
    top: box.y * size.height,
    width: box.w * size.width,
    height: box.h * size.height,
  };
}

export function intersects(a: Rect, b: Rect): boolean {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

/** Zona que no se debe tapar ni cortar: la cara con aire arriba (cabello) y a los lados. */
export function keepBox(focal: ArtFocal): Box | null {
  const face = focal.face;
  if (!face) {
    // Sin cara (un logo, el ícono del arte de respaldo): si el sujeto es chico, ese es el que no se tapa.
    const subject = focal.subject;
    return subject && subject.w * subject.h <= 0.35 ? subject : null;
  }
  const x = Math.max(0, face.x - 0.3 * face.w);
  const y = Math.max(0, face.y - 0.4 * face.h);
  const r = Math.min(1, face.x + face.w * 1.3);
  const b = Math.min(1, face.y + face.h * 1.15);
  return { x, y, w: r - x, h: b - y };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Recorte de la foto (en píxeles de la foto) con la proporción `ratio`, lo más grande posible, con el
 * punto focal en `focus` y la zona de la cara completa dentro.
 */
export function planCover(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number,
  focus: { x: number; y: number },
  options: { faceFraction?: number; text?: Box | null } = {}
): Rect {
  let cw: number;
  let ch: number;
  if (src.width / src.height > ratio) {
    ch = src.height;
    cw = ch * ratio;
  } else {
    cw = src.width;
    ch = cw / ratio;
  }
  if (options.faceFraction && focal.face) {
    const want = (focal.face.w * src.width) / options.faceFraction;
    cw = clamp(want, cw * 0.3, cw);
    ch = cw / ratio;
  }
  const fx = focal.x * src.width;
  const fy = focal.y * src.height;
  let left = fx - focus.x * cw;
  let top = fy - focus.y * ch;

  const keep = keepBox(focal);
  if (keep) {
    const k = boxToRect(keep, src);
    // Si la zona de la cara cabe en el recorte, se obliga a quedar dentro.
    if (k.width <= cw) left = clamp(left, k.left + k.width - cw, k.left);
    if (k.height <= ch) top = clamp(top, k.top + k.height - ch, k.top);
  }
  left = clamp(left, 0, Math.max(0, src.width - cw));
  top = clamp(top, 0, Math.max(0, src.height - ch));
  if (options.text) {
    ({ left, top } = avoidCuttingText(
      src,
      { left, top, width: cw, height: ch },
      options.text,
      keep
    ));
  }
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.min(Math.round(cw), src.width - Math.round(left)),
    height: Math.min(Math.round(ch), src.height - Math.round(top)),
  };
}

/**
 * Las letras que ya trae la imagen no se cortan: o entran completas en el recorte o quedan completamente
 * fuera. Se prueba mover el recorte para incluirlas y, si no se puede, para excluirlas, sin perder la cara.
 */
function avoidCuttingText(
  src: { width: number; height: number },
  crop: Rect,
  text: Box,
  keep: Box | null
): { left: number; top: number } {
  const t = boxToRect(text, src);
  const k = keep ? boxToRect(keep, src) : null;
  const inside = (r: Rect, c: Rect) =>
    r.left >= c.left - 2 &&
    r.top >= c.top - 2 &&
    r.left + r.width <= c.left + c.width + 2 &&
    r.top + r.height <= c.top + c.height + 2;
  let holdsKeep = (c: Rect) => !k || inside(k, c);
  const bounded = (c: Rect): Rect => ({
    ...c,
    left: clamp(c.left, 0, Math.max(0, src.width - c.width)),
    top: clamp(c.top, 0, Math.max(0, src.height - c.height)),
  });
  const ok = (c: Rect) => (inside(t, c) || !intersects(t, c)) && holdsKeep(c);
  if (ok(crop)) return { left: crop.left, top: crop.top };

  const candidates: Rect[] = [];
  // Incluir: mover el recorte hasta que abarque las letras.
  if (t.width <= crop.width && t.height <= crop.height) {
    candidates.push(
      bounded({ ...crop, left: t.left + t.width - crop.width }),
      bounded({ ...crop, left: t.left }),
      bounded({ ...crop, top: t.top }),
      bounded({ ...crop, top: t.top + t.height - crop.height }),
      bounded({
        ...crop,
        left: t.left + (t.width - crop.width) / 2,
        top: t.top + (t.height - crop.height) / 2,
      })
    );
    // Se mueve solo en el eje que hace falta (el otro se conserva).
    candidates.unshift(
      bounded({
        ...crop,
        left: clamp(crop.left, t.left + t.width - crop.width, t.left),
        top: clamp(crop.top, t.top + t.height - crop.height, t.top),
      })
    );
  }
  // Excluir: el recorte empieza donde terminan las letras o termina donde empiezan.
  candidates.push(
    bounded({ ...crop, top: t.top + t.height }),
    bounded({ ...crop, top: t.top - crop.height }),
    bounded({ ...crop, left: t.left + t.width }),
    bounded({ ...crop, left: t.left - crop.width })
  );
  let best = candidates.find(ok);
  if (!best && k) {
    // Sin poder cuidar el aire alrededor de la cabeza y las letras a la vez, manda que ninguna letra quede
    // a medias y que la cara quede completa (sin el margen extra).
    const tight: Rect = {
      left: k.left + k.width * 0.12,
      top: k.top + k.height * 0.3,
      width: k.width * 0.76,
      height: k.height * 0.7,
    };
    holdsKeep = (c: Rect) => inside(tight, c);
    best = candidates.find(ok);
  }
  return best ? { left: best.left, top: best.top } : { left: crop.left, top: crop.top };
}

/** ¿El recorte deja una letra a medias? Si sí, no sirve y la imagen se compone entera. */
export function cutsText(
  src: { width: number; height: number },
  crop: Rect,
  text: Box | null | undefined
): boolean {
  if (!text) return false;
  const t = boxToRect(text, src);
  const inside =
    t.left >= crop.left - 2 &&
    t.top >= crop.top - 2 &&
    t.left + t.width <= crop.left + crop.width + 2 &&
    t.top + t.height <= crop.top + crop.height + 2;
  return intersects(t, crop) && !inside;
}

export type ModePlan =
  | { mode: 'recorte'; width: number; height: number }
  | { mode: 'compuesto'; width: number; height: number };

/**
 * ¿La foto da para llenar el cuadro? Con 1.35 veces de ampliación como máximo, sí; si no, el cuadro se
 * compone con la foto nítida sobre su propio fondo (nunca se estira una foto chica a pantalla completa).
 */
export function planMode(
  src: { width: number; height: number },
  cover: Rect,
  spec: VariantSpec,
  options: { cutsText?: boolean } = {}
): ModePlan {
  const masterW = Math.min(spec.nominalW, Math.floor(cover.width * MAX_UPSCALE));
  if (masterW >= spec.minMasterW && !options.cutsText) {
    const width = Math.max(masterW, spec.minMasterW);
    return { mode: 'recorte', width, height: Math.round(width / spec.ratio) };
  }
  // Compuesto: la foto cabe sin pasar de 1.15x, así que el cuadro no puede ser más grande que ella.
  const srcRatio = src.width / src.height;
  const fitsWidth = srcRatio >= spec.ratio; // la foto es más ancha que el cuadro: manda el ancho
  const limit = fitsWidth ? src.width * COMPOSE_UPSCALE : src.height * COMPOSE_UPSCALE * spec.ratio;
  const width = Math.round(clamp(limit, spec.minMasterW, spec.nominalW));
  return { mode: 'compuesto', width, height: Math.round(width / spec.ratio) };
}

/** Anchos de la lista del formato que no pasan del tamaño real del archivo grande. */
export function usableWidths(spec: VariantSpec, masterWidth: number): number[] {
  const list = spec.widths.filter((w) => w <= masterWidth);
  return list.length ? list : [masterWidth];
}
