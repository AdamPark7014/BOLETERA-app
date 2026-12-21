import {
  FACE_DARK_MEDIAN,
  MAX_GAIN,
  enhanceExposure,
  hueOf,
  medianLuma,
  skinness,
  verifyEnhancement,
  wantsEnhance,
} from './art-enhance';
import { normalizeSource, type SourceImage } from './image-io';

async function fromSvg(svg: string): Promise<SourceImage> {
  const sharp = (await import('sharp')).default;
  const buffer = await sharp(Buffer.from(svg))
    .jpeg({ quality: 97, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return normalizeSource(buffer, { minSide: 100 });
}

async function solid(w: number, h: number, c: { r: number; g: number; b: number }) {
  const sharp = (await import('sharp')).default;
  const buffer = await sharp({ create: { width: w, height: h, channels: 3, background: c } })
    .jpeg({ quality: 97, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return normalizeSource(buffer, { minSide: 100 });
}

const FACE_BOX = { x: 0.4, y: 0.16, w: 0.2, h: 0.16 };

/**
 * Escenario con un rostro en sombra muy profunda (mediana ≈ 0.09): fondo casi negro, cortina azul, saco gris
 * y un micrófono blanco que ya está en el límite (el caso que se quema si se aclara mal).
 */
async function darkFaceStage(faceColor = '#3a2219'): Promise<SourceImage> {
  const w = 600;
  const h = 800;
  return fromSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="${w}" height="${h}" fill="#060606"/>
    <rect x="0" y="0" width="120" height="${h}" fill="#10204a"/>
    <rect x="200" y="260" width="220" height="500" fill="#38383a"/>
    <ellipse cx="300" cy="190" rx="70" ry="85" fill="${faceColor}"/>
    <circle cx="430" cy="200" r="26" fill="#ffffff"/></svg>`);
}

/** Un concierto oscuro en conjunto, pero con el rostro bien iluminado por el reflector. */
const litFaceStage = () => darkFaceStage('#b07a62');

async function rawOf(img: SourceImage) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(img.buffer)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const at = (raw: { data: Buffer; width: number }, x: number, y: number) => {
  const i = (y * raw.width + x) * 3;
  return [raw.data[i], raw.data[i + 1], raw.data[i + 2]] as const;
};

const circularDiff = (a: number, b: number) => {
  const d = Math.abs(a - b);
  return Math.min(d, 360 - d);
};

jest.setTimeout(60000);

describe('art-enhance (exposición suave y uniforme)', () => {
  it('por omisión no se toca: un concierto oscuro con el rostro bien iluminado queda igual', async () => {
    const src = await litFaceStage();
    const median = await medianLuma(src.buffer, FACE_BOX);
    expect(median).toBeGreaterThan(FACE_DARK_MEDIAN);
    const result = await enhanceExposure(src, FACE_BOX);
    expect(result.applied).toBe(false);
    expect(result.skipped).toBe('rostro-claro');
    expect(result.image).toBe(src);
    expect(result.gain).toBe(1);
  });

  it('sin rostro medible no se decide nada: queda igual', async () => {
    const src = await darkFaceStage();
    for (const face of [null, { x: 0.4, y: 0.16, w: 0, h: 0 }]) {
      const result = await enhanceExposure(src, face);
      expect(result.applied).toBe(false);
      expect(result.skipped).toBe('sin-rostro');
      expect(result.image).toBe(src);
    }
  });

  it('solo con el rostro muy oscuro sube la exposición, y nunca más de ×1.2', async () => {
    const src = await darkFaceStage();
    const median = (await medianLuma(src.buffer, FACE_BOX))!;
    expect(median).toBeLessThan(FACE_DARK_MEDIAN);
    const result = await enhanceExposure(src, FACE_BOX);
    expect(result.applied).toBe(true);
    expect(MAX_GAIN).toBe(1.2);
    expect(result.gain).toBeGreaterThan(1);
    expect(result.gain).toBeLessThanOrEqual(1.2);
    expect(result.after).toBeGreaterThan(result.before);
    // La mediana del rostro sube a lo sumo ×1.2 (más un poco de redondeo de JPG).
    expect(result.after).toBeLessThanOrEqual(result.before * 1.2 + 0.01);
    expect(result.image.width).toBe(src.width);
    expect(result.image.height).toBe(src.height);
    expect(result.image.buffer).not.toBe(src.buffer);
  });

  it('no se queman canales: el micrófono blanco y las altas luces quedan igual', async () => {
    const src = await darkFaceStage();
    const result = await enhanceExposure(src, FACE_BOX);
    const before = await rawOf(src);
    const after = await rawOf(result.image);
    const [mb, ma] = [at(before, 430, 200), at(after, 430, 200)];
    for (let c = 0; c < 3; c++) expect(Math.abs(ma[c] - mb[c])).toBeLessThanOrEqual(3);
    // Ningún canal sube más de 250 en lo que ya estaba por debajo.
    const v = verifyEnhancement(before.data, after.data);
    expect(v.ok).toBe(true);
    expect(v.clippedAfter - v.clippedBefore).toBeLessThanOrEqual(0.002);
  });

  it('el tono no cambia: piel, saco y cortina conservan su matiz y solo suben de luz', async () => {
    const src = await darkFaceStage();
    const result = await enhanceExposure(src, FACE_BOX);
    const before = await rawOf(src);
    const after = await rawOf(result.image);
    for (const [x, y, name] of [
      [300, 190, 'piel'],
      [300, 600, 'saco'],
      [40, 400, 'cortina'],
    ] as const) {
      const [b, a] = [at(before, x, y), at(after, x, y)];
      expect([name, circularDiff(hueOf(...b), hueOf(...a)) <= 4]).toEqual([name, true]);
      expect([name, a[0] + a[1] + a[2] >= b[0] + b[1] + b[2]]).toEqual([name, true]);
    }
  });

  it('una foto clara o un negro plano se devuelven iguales', async () => {
    const clara = await solid(400, 500, { r: 190, g: 170, b: 150 });
    const r1 = await enhanceExposure(clara, { x: 0.3, y: 0.3, w: 0.4, h: 0.4 });
    expect(r1.applied).toBe(false);
    expect(r1.image).toBe(clara);
  });

  it('la verificación FALLA si se queman canales', async () => {
    const src = await darkFaceStage();
    const before = await rawOf(src);
    const burned = Buffer.from(before.data);
    // Un «aclarado» malo: todo ×3 con tope en 255 (sin rodilla).
    for (let i = 0; i < burned.length; i++) burned[i] = Math.min(255, burned[i] * 4);
    const v = verifyEnhancement(before.data, burned);
    expect(v.ok).toBe(false);
    expect(v.clippedAfter).toBeGreaterThan(v.clippedBefore + 0.002);
  });

  it('la verificación FALLA si la piel cambia de tono', async () => {
    const src = await darkFaceStage();
    const before = await rawOf(src);
    const shifted = Buffer.from(before.data);
    // Un filtro con tinte: menos verde y más azul en todo (la piel se vuelve rosada o morada).
    for (let i = 0; i < shifted.length; i += 3) {
      shifted[i] = Math.min(250, shifted[i] * 1.3);
      shifted[i + 1] = Math.round(shifted[i + 1] * 0.8);
      shifted[i + 2] = Math.min(250, shifted[i + 2] * 1.5);
    }
    const v = verifyEnhancement(before.data, shifted);
    expect(v.skinPixels).toBeGreaterThanOrEqual(20);
    expect(v.skinHueShift).toBeGreaterThan(2.5);
    expect(v.ok).toBe(false);
  });

  it('la verificación acepta un aclarado uniforme del mismo tono', async () => {
    const src = await darkFaceStage();
    const before = await rawOf(src);
    const uniform = Buffer.from(before.data);
    for (let i = 0; i < uniform.length; i++)
      uniform[i] = Math.min(250, Math.round(uniform[i] * 1.8));
    expect(verifyEnhancement(before.data, uniform).ok).toBe(true);
  });

  it('la piel se mide continua: rosada sí, tela gris de tinte cálido no, azul no', () => {
    expect(skinness(200, 140, 115)).toBeGreaterThan(0.8);
    expect(skinness(150, 100, 75)).toBeGreaterThan(0.8);
    expect(skinness(110, 104, 98)).toBeLessThan(0.1);
    expect(skinness(40, 60, 140)).toBe(0);
    expect(skinness(0, 0, 0)).toBe(0);
  });

  it('solo se aclaran fotos de internet de personas o escenas, nunca arte del promotor, portadas ni cartel con letras', () => {
    const persona = { subject: 'persona' as const, hasText: false };
    expect(wantsEnhance('commons', persona)).toBe(true);
    expect(wantsEnhance('deezer', persona)).toBe(true);
    expect(wantsEnhance('promotor', persona)).toBe(false);
    expect(wantsEnhance('itunes', persona)).toBe(false);
    expect(wantsEnhance('tipografia', persona)).toBe(false);
    expect(wantsEnhance('commons', { subject: 'persona', hasText: true })).toBe(false);
    expect(wantsEnhance('commons', { subject: 'logo', hasText: false })).toBe(false);
  });
});
