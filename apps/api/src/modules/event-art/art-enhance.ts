/**
 * Por omisión la foto NO se toca: un concierto es oscuro y así debe verse. Solo cuando el ROSTRO (no la imagen
 * entera) está muy oscuro se permite una exposición mínima, de hasta ×1.2:
 *
 *  - Un único factor aplicado igual a rojo, verde y azul de cada píxel: las proporciones de color no cambian,
 *    así que el matiz de la piel y de la ropa tampoco. Las altas luces se respetan con una rodilla suave y
 *    ningún canal pasa de 250.
 *  - Nada de contraste local, tinte, resplandores ni suavizado: la luz y el contraste para el texto los ponen
 *    los velos de la plantilla, no filtros sobre la cara.
 *  - Red de seguridad: si tras aclarar hay más canales quemados o la piel cambió de tono, se descarta y se usa
 *    la foto original. Ante la duda, sin mejora.
 *
 * Solo se considera para fotos encontradas en internet (nunca el arte del promotor ni una portada de disco).
 */
import type { ArtAnalysis, Box } from './art-types';
import type { SourceImage } from './image-io';

export type EnhanceResult = {
  image: SourceImage;
  applied: boolean;
  /** Mediana de luminosidad del rostro (0 a 1) antes y después. */
  before: number;
  after: number;
  /** Factor de exposición aplicado (1 = ninguno). */
  gain: number;
  /** Por qué no se aplicó, si no se aplicó. */
  skipped?: 'sin-rostro' | 'rostro-claro' | 'transparente' | 'sin-ganancia' | 'verificacion';
};

/** El rostro solo se considera «muy oscuro» por debajo de esta mediana de luminosidad. */
export const FACE_DARK_MEDIAN = 0.16;
/** A dónde se busca llevar esa mediana. */
export const FACE_TARGET_MEDIAN = 0.2;
/** Tope de la exposición: más que esto ya no es «mínima». */
export const MAX_GAIN = 1.2;
/** Menos que esto no vale la pena tocar la foto. */
const MIN_GAIN = 1.06;
/** Ningún canal pasa de aquí al aclarar. */
const CEILING = 250;
/** Cuánto puede subir la fracción de píxeles con un canal quemado. */
const MAX_CLIPPED_RISE = 0.002;
/** Cuánto puede cambiar el matiz de la piel, en grados. */
const MAX_SKIN_HUE_SHIFT = 2.5;

const luma = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Matiz en grados (0 a 360) de un color RGB 0 a 255. */
export function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** 0 a 1: qué tanto un color parece piel (rosado-anaranjado, saturación media, brillo medio). */
export function skinness(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  const sat = (max - min) / max;
  const y = luma(r, g, b);
  if (r < g || g < b * 0.92) return 0; // el rojo manda y el azul es lo más bajo
  const hue = hueOf(r, g, b);
  const hueOk =
    hue >= 4 && hue <= 46
      ? 1
      : hue > 46 && hue < 56
        ? (56 - hue) / 10
        : hue < 4
          ? Math.max(0, (hue + 2) / 6)
          : 0;
  const satOk =
    Math.min(1, Math.max(0, (sat - 0.2) / 0.12)) * Math.min(1, Math.max(0, (0.72 - sat) / 0.1));
  const lumOk =
    Math.min(1, Math.max(0, (y - 0.1) / 0.08)) * Math.min(1, Math.max(0, (0.9 - y) / 0.1));
  return hueOk * satOk * lumOk;
}

export type Verification = {
  ok: boolean;
  /** Fracción de píxeles con algún canal ≥ 253, antes y después. */
  clippedBefore: number;
  clippedAfter: number;
  skinPixels: number;
  /** Cambio medio del matiz de los píxeles de piel, en grados. */
  skinHueShift: number;
};

/** Compara dos buffers RGB crudos del mismo tamaño: ¿se quemaron canales o cambió el tono de la piel? */
export function verifyEnhancement(before: Uint8Array, after: Uint8Array): Verification {
  const px = Math.floor(before.length / 3);
  const step = 5;
  let sampled = 0;
  let clipB = 0;
  let clipA = 0;
  let skin = 0;
  let shift = 0;
  for (let p = 0; p < px; p += step) {
    const i = p * 3;
    sampled++;
    if (before[i] >= 253 || before[i + 1] >= 253 || before[i + 2] >= 253) clipB++;
    if (after[i] >= 253 || after[i + 1] >= 253 || after[i + 2] >= 253) clipA++;
    if (skinness(before[i], before[i + 1], before[i + 2]) >= 0.6) {
      skin++;
      const hb = hueOf(before[i], before[i + 1], before[i + 2]);
      const ha = hueOf(after[i], after[i + 1], after[i + 2]);
      const d = Math.abs(hb - ha);
      shift += Math.min(d, 360 - d);
    }
  }
  const clippedBefore = sampled ? clipB / sampled : 0;
  const clippedAfter = sampled ? clipA / sampled : 0;
  const skinHueShift = skin ? shift / skin : 0;
  const ok =
    clippedAfter - clippedBefore <= MAX_CLIPPED_RISE &&
    (skin < 20 || skinHueShift <= MAX_SKIN_HUE_SHIFT);
  return { ok, clippedBefore, clippedAfter, skinPixels: skin, skinHueShift };
}

/** Mediana de luminosidad (0 a 1) de una caja normalizada de la imagen; null si la caja no sirve. */
export async function medianLuma(buffer: Buffer, box: Box | null): Promise<number | null> {
  if (!box || box.w <= 0.01 || box.h <= 0.01) return null;
  const sharp = (await import('sharp')).default;
  const meta = await sharp(buffer).metadata();
  if (!meta.width || !meta.height) return null;
  const left = Math.max(0, Math.round(box.x * meta.width));
  const top = Math.max(0, Math.round(box.y * meta.height));
  const width = Math.min(meta.width - left, Math.round(box.w * meta.width));
  const height = Math.min(meta.height - top, Math.round(box.h * meta.height));
  if (width < 8 || height < 8) return null;
  const { data } = await sharp(buffer)
    .flatten({ background: '#000000' })
    .extract({ left, top, width, height })
    .resize(96, 96, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const values: number[] = [];
  for (let i = 0; i < data.length; i += 3) values.push(luma(data[i], data[i + 1], data[i + 2]));
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

/** ¿Vale la pena aclarar esta foto? Solo las de internet, de personas o escena, sin letras propias. */
export function wantsEnhance(
  sourceKind: string,
  analysis: Pick<ArtAnalysis, 'subject' | 'hasText'>
): boolean {
  if (sourceKind !== 'commons' && sourceKind !== 'deezer') return false;
  if (analysis.hasText) return false;
  return ['persona', 'grupo', 'equipo', 'escena', 'obra', 'otro'].includes(analysis.subject);
}

export async function enhanceExposure(src: SourceImage, face: Box | null): Promise<EnhanceResult> {
  const median = await medianLuma(src.buffer, face);
  const keep = (skipped: EnhanceResult['skipped']): EnhanceResult => ({
    image: src,
    applied: false,
    before: median ?? 0,
    after: median ?? 0,
    gain: 1,
    skipped,
  });
  if (src.hasAlpha) return keep('transparente');
  // Sin rostro medible no hay con qué decidir: la foto se queda como está.
  if (median === null) return keep('sin-rostro');
  if (median >= FACE_DARK_MEDIAN) return keep('rostro-claro');
  const gain = Math.min(MAX_GAIN, FACE_TARGET_MEDIAN / Math.max(median, 0.001));
  if (gain < MIN_GAIN) return keep('sin-ganancia');

  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(src.buffer)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Rodilla suave: toda la fuerza en sombras y medios, nada en las altas luces. Es un solo factor por
    // píxel aplicado igual a los tres canales: las proporciones de color (el tono) no cambian.
    const y = luma(r, g, b);
    let k = 1 + (gain - 1) * (1 - smooth(0.3, 0.85, y));
    const peak = Math.max(r, g, b);
    if (peak * k > CEILING) k = Math.max(1, CEILING / peak);
    out[i] = Math.round(r * k);
    out[i + 1] = Math.round(g * k);
    out[i + 2] = Math.round(b * k);
  }
  const check = verifyEnhancement(data, out);
  if (!check.ok) return keep('verificacion');

  const buffer = await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } })
    .jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const after = (await medianLuma(buffer, face)) ?? median;
  return {
    image: { ...src, buffer, format: 'jpeg', hasAlpha: false },
    applied: true,
    before: median,
    after,
    gain: Math.round(gain * 100) / 100,
  };
}
