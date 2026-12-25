/**
 * Entrada de imágenes: valida lo que se descargó (o subió el promotor), lo deja en un archivo fuente
 * normalizado y saca sus colores. Nada del contenido original se conserva (metadatos, GPS, perfil de color
 * raro): lo que sale de aquí es una imagen limpia de lado mayor ≤ 3000 px.
 */
import type { ArtPalette } from './art-types';

export const BRAND_CHAMPAGNE = '#A68A6B';

export class ImageRejected extends Error {}

export type SourceImage = {
  buffer: Buffer;
  width: number;
  height: number;
  /** PNG con transparencia (logos): se compone sobre un fondo, no se recorta como foto. */
  hasAlpha: boolean;
  format: 'jpeg' | 'png';
};

/** Lado mayor que se guarda de la foto de origen: alcanza para un cartel ancho de 2400 px sin agrandar. */
const MAX_SIDE = 4000;
const MIN_SIDE = 300;

export async function normalizeSource(
  input: Buffer,
  options: { minSide?: number } = {}
): Promise<SourceImage> {
  const sharp = (await import('sharp')).default;
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: 120_000_000, failOn: 'error' }).metadata();
  } catch {
    throw new ImageRejected('El archivo no es una imagen válida');
  }
  if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format))
    throw new ImageRejected('Solo JPG, PNG o WebP');
  if (!meta.width || !meta.height) throw new ImageRejected('Imagen sin tamaño');
  // EXIF puede girar la foto: el tamaño útil es el ya girado.
  const turned = (meta.orientation ?? 1) >= 5;
  const [w0, h0] = turned ? [meta.height, meta.width] : [meta.width, meta.height];
  if (Math.min(w0, h0) < (options.minSide ?? MIN_SIDE))
    throw new ImageRejected(`La imagen es muy chica (${w0}×${h0})`);

  const hasAlpha = Boolean(meta.hasAlpha) && (await hasRealTransparency(sharp, input));
  const base = sharp(input, { limitInputPixels: 120_000_000 })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true });
  const { data, info } = hasAlpha
    ? await base.png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true })
    : await base
        .flatten({ background: '#000000' })
        .jpeg({ quality: 92, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
  return {
    buffer: data,
    width: info.width,
    height: info.height,
    hasAlpha,
    format: hasAlpha ? 'png' : 'jpeg',
  };
}

/** Un PNG «con alfa» puede ser opaco: solo es logo si de verdad deja ver el fondo. */
async function hasRealTransparency(sharp: typeof import('sharp'), input: Buffer): Promise<boolean> {
  const { data } = await sharp(input)
    .resize(64, 64, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 200) clear++;
  return clear / (data.length / 4) > 0.04;
}

// ---------------------------------------------------------------------------------------------------------
// Color

export function hex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

export function parseHex(color: string): [number, number, number] {
  const n = parseInt(color.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function saturation([r, g, b]: [number, number, number]): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/** Matiz del dorado de la marca: el tema del evento cae aquí cuando el arte no tiene un color que se lea. */
export const BRAND_HUE = 38;

/** Matiz (0 a 359) de un color RGB. */
export function rgbToHue([r, g, b]: [number, number, number]): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360) % 360;
}

export function hueOfHex(color: string): number {
  return rgbToHue(parseHex(color));
}

export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return hex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

/** Colores del arte, en pocos pasos y sin IA: cubetas de 4 bits sobre una miniatura. */
export async function computePalette(buffer: Buffer): Promise<ArtPalette> {
  const sharp = (await import('sharp')).default;
  const { data } = await sharp(buffer)
    .flatten({ background: '#000000' })
    .resize(64, 64, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  type Bucket = { n: number; r: number; g: number; b: number };
  const buckets = new Map<number, Bucket>();
  const total = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cur.n++;
    cur.r += data[i];
    cur.g += data[i + 1];
    cur.b += data[i + 2];
    buckets.set(key, cur);
  }
  const rows = [...buckets.values()]
    .map((b) => {
      const rgb: [number, number, number] = [b.r / b.n, b.g / b.n, b.b / b.n];
      return { share: b.n / total, rgb, lum: luminance(rgb), sat: saturation(rgb) };
    })
    .sort((a, b) => b.share - a.share);

  const dominantRow = rows[0];
  const significant = rows.filter((r) => r.share >= 0.015);
  const dark = [...significant].sort((a, b) => a.lum - b.lum)[0] ?? dominantRow;
  const light = [...significant].sort((a, b) => b.lum - a.lum)[0] ?? dominantRow;
  const vivid = rows
    .filter((r) => r.share >= 0.008 && r.sat >= 0.38 && r.lum >= 0.05 && r.lum <= 0.7)
    .sort((a, b) => b.share * b.sat - a.share * a.sat)[0];

  const distinct: string[] = [];
  for (const r of rows) {
    const h = hex(...r.rgb);
    if (distinct.every((d) => colorDistance(parseHex(d), r.rgb) > 60)) distinct.push(h);
    if (distinct.length >= 5) break;
  }
  // Tema del evento: el matiz del color vivo del arte; si el arte es oscuro, el del color con tinte que más pesa
  // (el azul de un escenario, el vino de una cortina); si no hay ninguno, el dorado de la marca.
  const tint = rows
    .filter((r) => r.share >= 0.01 && r.sat >= 0.35 && r.lum >= 0.004)
    .sort((a, b) => b.share * b.sat - a.share * a.sat)[0];
  const hue = vivid ? rgbToHue(vivid.rgb) : tint ? rgbToHue(tint.rgb) : BRAND_HUE;
  return {
    dominant: hex(...dominantRow.rgb),
    accent: vivid ? hex(...vivid.rgb) : BRAND_CHAMPAGNE,
    hue,
    dark: hex(...dark.rgb),
    light: hex(...light.rgb),
    text: '#ffffff',
    colors: distinct,
  };
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Color de fondo para degradados bajo el texto: el oscuro del arte, bajado hasta que el blanco se lea. */
export function shadeColor(palette: ArtPalette): string {
  let color = palette.dark;
  // Fondos casi negros y casi sin tinte se quedan negros; los que tienen color lo conservan, oscurecido.
  for (let i = 0; i < 8; i++) {
    if (luminance(parseHex(color)) <= 0.035) break;
    color = mix(color, '#000000', 0.25);
  }
  return color;
}

/** Acento para el texto: el del arte si contrasta contra el fondo oscuro; si no, el dorado champaña. */
export function textAccent(palette: ArtPalette, background: string): string {
  const bg = parseHex(background);
  const candidate = parseHex(palette.accent);
  if (palette.accent !== BRAND_CHAMPAGNE && contrast(candidate, bg) >= 4.5) return palette.accent;
  return BRAND_CHAMPAGNE;
}
