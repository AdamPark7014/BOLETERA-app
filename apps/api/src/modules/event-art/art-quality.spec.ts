import sharp from 'sharp';
import {
  measureQuality,
  pickBest,
  scoreQuality,
  sharpnessAndNoise,
  type ArtQuality,
} from './art-quality';
import { normalizeSource } from './image-io';

/** Imagen de prueba con bordes marcados (nítida) en el tamaño pedido. */
async function sharpPhoto(w: number, h: number) {
  const bars = Array.from({ length: 14 }, (_, i) => {
    const x = Math.round((i / 14) * w);
    return `<rect x="${x}" y="0" width="${Math.round(w / 28)}" height="${h}" fill="${i % 2 ? '#e8d9c8' : '#27303f'}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#5a6a80"/>${bars}
    <ellipse cx="${w / 2}" cy="${h * 0.3}" rx="${w * 0.12}" ry="${h * 0.1}" fill="#d9a183"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

const q = (score: number): { quality: ArtQuality } => ({
  quality: { score, minSide: 0, sharpness: 0, noise: 0, light: 0 },
});

describe('calidad de la imagen candidata', () => {
  it('una foto desenfocada mide menos nitidez que la misma foto enfocada', async () => {
    const crisp = await normalizeSource(await sharpPhoto(1400, 1800), { minSide: 100 });
    const blurredBuf = await sharp(crisp.buffer).blur(6).jpeg().toBuffer();
    const blurred = await normalizeSource(blurredBuf, { minSide: 100 });
    const a = await measureQuality(crisp);
    const b = await measureQuality(blurred);
    expect(a.sharpness).toBeGreaterThan(b.sharpness + 0.2);
    expect(a.score).toBeGreaterThan(b.score);
  });

  it('el grano no se confunde con nitidez: el ruido baja la nota aunque suba la varianza', async () => {
    const base = await sharp(await sharpPhoto(1400, 1800))
      .blur(4)
      .jpeg()
      .toBuffer();
    const meta = await sharp(base).metadata();
    const noise = await sharp({
      create: {
        width: meta.width!,
        height: meta.height!,
        channels: 3,
        background: '#808080',
        noise: { type: 'gaussian', mean: 128, sigma: 40 },
      },
    })
      .jpeg()
      .toBuffer();
    const noisyBuf = await sharp(base)
      .composite([{ input: noise, blend: 'overlay' }])
      .jpeg({ quality: 95 })
      .toBuffer();
    const clean = await measureQuality(await normalizeSource(base, { minSide: 100 }));
    const noisy = await measureQuality(await normalizeSource(noisyBuf, { minSide: 100 }));
    expect(noisy.noise).toBeLessThan(clean.noise);
  });

  it('una imagen de más resolución puntúa más que una chica del mismo contenido', async () => {
    const big = await measureQuality(
      await normalizeSource(await sharpPhoto(1800, 2400), { minSide: 100 })
    );
    const small = await measureQuality(
      await normalizeSource(await sharpPhoto(600, 800), { minSide: 100 })
    );
    expect(big.minSide).toBe(1800);
    expect(big.score).toBeGreaterThan(small.score);
  });

  it('la varianza del laplaciano y el sigma de ruido salen de la imagen en grises', () => {
    const flat = Buffer.alloc(64 * 64, 100);
    expect(sharpnessAndNoise(flat, 64, 64)).toEqual({ lapVariance: 0, sigma: 0 });
    const checker = Buffer.alloc(64 * 64);
    for (let i = 0; i < checker.length; i++) checker[i] = (i + Math.floor(i / 64)) % 2 ? 255 : 0;
    const m = sharpnessAndNoise(checker, 64, 64);
    expect(m.lapVariance).toBeGreaterThanOrEqual(0);
    expect(m.sigma).toBeGreaterThan(10);
  });

  it('un concierto oscuro no se castiga de más, pero una cara casi negra sí pierde puntos', () => {
    const base = { minSide: 1500, lapVariance: 300, sigma: 1 };
    const dim = scoreQuality({ ...base, faceLuma: 0.14 });
    const lit = scoreQuality({ ...base, faceLuma: 0.4 });
    const black = scoreQuality({ ...base, faceLuma: 0.03 });
    expect(lit.score - dim.score).toBeLessThan(0.07);
    expect(dim.score).toBeGreaterThan(black.score + 0.08);
  });

  it('pickBest: la primera se queda salvo que otra gane por el margen', () => {
    expect(pickBest([])).toBe(-1);
    expect(pickBest([q(0.6), q(0.63)])).toBe(0);
    expect(pickBest([q(0.6), q(0.7)])).toBe(1);
    expect(pickBest([q(0.6), q(0.66), q(0.72)])).toBe(2);
    expect(pickBest([q(0.7), q(0.5)])).toBe(0);
  });
});
