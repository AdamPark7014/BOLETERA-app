/**
 * Calidad de una imagen candidata: qué tan bien se va a ver una vez recortada en los siete formatos.
 *
 * Solo se usa para DESEMPATAR entre imágenes que ya tienen permiso claro (licencia abierta): nunca vuelve
 * elegible una imagen sin permiso. Mide cuatro cosas, cada una de 0 a 1:
 *  - resolución útil: el lado menor frente a ~1200 px (lo que pide el formato más exigente);
 *  - nitidez: varianza del laplaciano a 512 px, descontando lo que aporta el ruido (si no, el grano parecería nitidez);
 *  - ruido: estimador de Immerkaer (sigma) a 512 px;
 *  - luz en el sujeto: mediana de luminancia donde está lo que llama la atención (un concierto es oscuro y
 *    debe verse oscuro: solo se castiga lo que ya es casi negro).
 */
import { medianLuma } from './art-enhance';
import { attentionFocal } from './art-vision';
import type { Box } from './art-types';
import type { SourceImage } from './image-io';

export type ArtQuality = {
  /** 0 a 1; solo sirve para comparar imágenes de la misma búsqueda. */
  score: number;
  /** Lado menor en píxeles. */
  minSide: number;
  sharpness: number;
  noise: number;
  light: number;
};

/** Pesos: la resolución manda porque un recorte de celular o de banner agranda mucho. */
const WEIGHTS = { resolution: 0.4, sharpness: 0.28, noise: 0.14, light: 0.18 } as const;
/** Lado menor con el que ya no se gana nada. */
const FULL_RESOLUTION = 1200;
/** La alternativa tiene que ganar por al menos esto para quitarle el lugar a la primera de la lista. */
export const MIN_QUALITY_MARGIN = 0.05;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Laplaciano de 4 vecinos: varianza y sigma de ruido (Immerkaer) sobre una imagen en grises. */
export function sharpnessAndNoise(
  gray: Uint8Array | Buffer,
  width: number,
  height: number
): { lapVariance: number; sigma: number } {
  if (width < 5 || height < 5) return { lapVariance: 0, sigma: 0 };
  let sum = 0;
  let sumSq = 0;
  let absImm = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = gray[i];
      const lap = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * c;
      sum += lap;
      sumSq += lap * lap;
      // Máscara de Immerkaer: insensible a bordes y estructura, responde al ruido.
      const imm =
        gray[i - width - 1] -
        2 * gray[i - width] +
        gray[i - width + 1] -
        2 * gray[i - 1] +
        4 * c -
        2 * gray[i + 1] +
        gray[i + width - 1] -
        2 * gray[i + width] +
        gray[i + width + 1];
      absImm += Math.abs(imm);
      n++;
    }
  }
  const mean = sum / n;
  return {
    lapVariance: Math.max(0, sumSq / n - mean * mean),
    sigma: Math.sqrt(Math.PI / 2) * (absImm / (6 * n)),
  };
}

/** Pasa las medidas crudas a 0..1 y las pondera. Separado para probarlo sin imágenes. */
export function scoreQuality(raw: {
  minSide: number;
  lapVariance: number;
  sigma: number;
  faceLuma: number | null;
}): ArtQuality {
  const resolution = clamp01(raw.minSide / FULL_RESOLUTION);
  // La varianza del laplaciano del ruido blanco es ~20 sigma²: se descuenta para no premiar el grano.
  const real = Math.max(0, raw.lapVariance - 20 * raw.sigma * raw.sigma);
  const sharpness = clamp01((Math.log10(real + 1) - 0.7) / (2.4 - 0.7));
  const noise = clamp01(1 - raw.sigma / 8);
  // Sin sujeto medible no se castiga ni se premia.
  const light = raw.faceLuma === null ? 0.7 : clamp01(raw.faceLuma / 0.22);
  const score =
    WEIGHTS.resolution * resolution +
    WEIGHTS.sharpness * sharpness +
    WEIGHTS.noise * noise +
    WEIGHTS.light * light;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    score: r(score),
    minSide: raw.minSide,
    sharpness: r(sharpness),
    noise: r(noise),
    light: r(light),
  };
}

export async function measureQuality(image: SourceImage): Promise<ArtQuality> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(image.buffer)
    .flatten({ background: '#000000' })
    .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { lapVariance, sigma } = sharpnessAndNoise(data, info.width, info.height);
  let faceLuma: number | null = null;
  try {
    const attention = await attentionFocal(image);
    // Sin cara ni sujeto claro, la zona central (donde cae casi siempre lo importante).
    const box: Box = attention.focal.face ??
      attention.focal.subject ?? { x: 0.2, y: 0.1, w: 0.6, h: 0.7 };
    faceLuma = await medianLuma(image.buffer, box);
  } catch {
    faceLuma = null;
  }
  return scoreQuality({
    minSide: Math.min(image.width, image.height),
    lapVariance,
    sigma,
    faceLuma,
  });
}

/**
 * Elige entre candidatos ya aceptables. `items[0]` es la opción por defecto (la que mandaba por orden de
 * fuente); otra solo la reemplaza si gana por más del margen. Devuelve el índice elegido.
 */
export function pickBest(items: { quality: ArtQuality }[], margin = MIN_QUALITY_MARGIN): number {
  if (items.length === 0) return -1;
  let best = 0;
  for (let i = 1; i < items.length; i++) {
    if (items[i].quality.score > items[best].quality.score) best = i;
  }
  return items[best].quality.score - items[0].quality.score >= margin ? best : 0;
}
