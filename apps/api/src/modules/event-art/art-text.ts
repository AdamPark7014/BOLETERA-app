/**
 * Texto del cartel convertido en trazos (paths) con las fuentes de la marca (Archivo y Roboto, en
 * `apps/api/assets/fonts`): el servidor no necesita tener ninguna letra instalada, el resultado es igual
 * en Windows y en Linux, y el ancho de cada línea se MIDE con las métricas reales de la fuente (con
 * kerning), no se adivina por número de caracteres.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkitModule from 'fontkit';

// fontkit no trae tipos; se usa lo mínimo: openSync, layout, glyph.path.
const fontkit = fontkitModule as unknown as {
  openSync: (path: string) => FontkitFont;
};

type FontkitPath = {
  transform: (a: number, b: number, c: number, d: number, e: number, f: number) => FontkitPath;
  toSVG: () => string;
};
type FontkitFont = {
  unitsPerEm: number;
  capHeight: number;
  layout: (text: string) => {
    glyphs: Array<{ path: FontkitPath }>;
    positions: Array<{ xAdvance: number; xOffset: number; yOffset: number }>;
  };
};

export type FontFace = 'display' | 'titulo' | 'medium' | 'bold';

const FILES: Record<FontFace, string> = {
  display: 'BT-Archivo-Display.ttf',
  titulo: 'BT-Archivo-Titulo.ttf',
  medium: 'BT-Roboto-Medium.ttf',
  bold: 'BT-Roboto-Bold.ttf',
};

/** Funciona desde `src` (pruebas) y desde `dist` (producción): las dos están a la misma altura de `assets`. */
export function fontsDir(): string {
  const candidates = [
    process.env.ART_FONTS_DIR,
    join(__dirname, '..', '..', '..', 'assets', 'fonts'),
    join(process.cwd(), 'assets', 'fonts'),
    join(process.cwd(), 'apps', 'api', 'assets', 'fonts'),
  ].filter((p): p is string => Boolean(p));
  const found = candidates.find((p) => existsSync(join(p, FILES.display)));
  if (!found) throw new Error('No se encontraron las fuentes de la marca (apps/api/assets/fonts)');
  return found;
}

const loaded = new Map<FontFace, FontkitFont>();
function font(face: FontFace): FontkitFont {
  let f = loaded.get(face);
  if (!f) {
    f = fontkit.openSync(join(fontsDir(), FILES[face]));
    loaded.set(face, f);
  }
  return f;
}

export type TextStyle = { face: FontFace; size: number; tracking?: number };

/** Alto de las mayúsculas: sirve para centrar y para reservar espacio sin adivinar. */
export function capHeight(face: FontFace, size: number): number {
  const f = font(face);
  return (f.capHeight / f.unitsPerEm) * size;
}

export function measureText(text: string, style: TextStyle): number {
  if (!text) return 0;
  const f = font(style.face);
  const run = f.layout(text);
  const scale = style.size / f.unitsPerEm;
  let width = 0;
  for (const p of run.positions) width += p.xAdvance * scale + (style.tracking ?? 0);
  return Math.max(0, width - (style.tracking ?? 0));
}

export type PlacedText = { svg: string; width: number };

/** Una línea de texto como `<path>`; `x` es el borde izquierdo (o derecho/centro según `anchor`), `y` la línea base. */
export function textPath(
  text: string,
  style: TextStyle,
  x: number,
  y: number,
  options: { fill: string; opacity?: number; anchor?: 'start' | 'middle' | 'end' } = {
    fill: '#fff',
  }
): PlacedText {
  const f = font(style.face);
  const run = f.layout(text);
  const scale = style.size / f.unitsPerEm;
  const tracking = style.tracking ?? 0;
  const width = measureText(text, style);
  const start =
    options.anchor === 'middle' ? x - width / 2 : options.anchor === 'end' ? x - width : x;
  let pen = start;
  const parts: string[] = [];
  run.glyphs.forEach((glyph, i) => {
    const pos = run.positions[i];
    const d = glyph.path
      .transform(scale, 0, 0, -scale, pen + pos.xOffset * scale, y - pos.yOffset * scale)
      .toSVG();
    if (d) parts.push(d);
    pen += pos.xAdvance * scale + tracking;
  });
  const opacity =
    options.opacity !== undefined && options.opacity < 1
      ? ` fill-opacity="${options.opacity}"`
      : '';
  return { svg: `<path fill="${options.fill}"${opacity} d="${parts.join('')}"/>`, width };
}

/** Parte un texto en líneas por palabra con el ancho real; una palabra más larga que el ancho se queda sola. */
export function wrapByWidth(text: string, style: TextStyle, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && measureText(`${last} ${word}`, style) <= maxWidth) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

export type FittedBlock = {
  lines: string[];
  size: number;
  lineHeight: number;
  width: number;
  /** El texto no cupo ni al tamaño más chico y se recortó al final con «…». */
  truncated?: boolean;
};

const ELLIPSIS = '…';

/**
 * El tamaño más grande (hasta `maxSize`) con el que el texto cabe en `maxWidth` y en `maxLines` líneas.
 *
 * - **Nunca se parte una palabra**: si la palabra más larga no cabe, se baja el tamaño hasta que quepa
 *   (aunque pase del tamaño mínimo recomendado).
 * - Primero se baja hasta `minSize`; de ahí hasta el piso (`floorRatio` de `minSize`, 0.6 por omisión) solo para
 *   no pasar de `maxLines`.
 * - Si aun al piso hay más líneas de las permitidas, se recorta **al final**: las últimas palabras se quitan y la
 *   última línea termina en «…». Nunca se pone «…» en medio ni dentro de una palabra.
 */
export function fitBlock(
  text: string,
  face: FontFace,
  maxWidth: number,
  options: {
    maxSize: number;
    minSize: number;
    maxLines: number;
    tracking?: number;
    leading?: number;
    floorRatio?: number;
  }
): FittedBlock {
  const leading = options.leading ?? 1.0;
  const tracking = options.tracking ?? 0;
  const attempt = (size: number, source = text): FittedBlock => {
    const style = { face, size, tracking };
    const lines = wrapByWidth(source, style, maxWidth);
    const width = Math.max(0, ...lines.map((l) => measureText(l, style)));
    return { lines, size, lineHeight: size * leading, width };
  };
  const step = (size: number) => Math.max(1, Math.round(size * 0.03));
  const floor = Math.max(8, Math.round(options.minSize * (options.floorRatio ?? 0.6)));
  const fits = (r: FittedBlock) => r.width <= maxWidth && r.lines.length <= options.maxLines;

  for (let size = options.maxSize; size >= floor; size -= step(size)) {
    const r = attempt(size);
    if (fits(r)) return r;
  }
  // Ni al piso cabe: primero la palabra más larga (nunca se parte), después el recorte del final.
  let size = floor;
  let r = attempt(size);
  while (r.width > maxWidth && size > 8) {
    size -= step(size);
    r = attempt(size);
  }
  while (r.lines.length > options.maxLines) {
    const style = { face, size, tracking };
    const kept = r.lines.slice(0, options.maxLines);
    const words = kept[kept.length - 1].split(' ');
    let last = '';
    for (let n = words.length; n >= 1; n--) {
      const candidate = `${words.slice(0, n).join(' ')}${ELLIPSIS}`;
      if (measureText(candidate, style) <= maxWidth) {
        last = candidate;
        break;
      }
    }
    if (last) {
      const lines = [...kept.slice(0, -1), last];
      const width = Math.max(0, ...lines.map((l) => measureText(l, style)));
      return { lines, size, lineHeight: size * leading, width, truncated: true };
    }
    // Ni una palabra con «…» cabe en la última línea: un poco más chico y se vuelve a intentar.
    if (size <= 8) break;
    size -= step(size);
    r = attempt(size);
  }
  return r;
}
