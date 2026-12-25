import {
  BRAND_CHAMPAGNE,
  BRAND_HUE,
  ImageRejected,
  computePalette,
  contrast,
  luminance,
  normalizeSource,
  hueOfHex,
  parseHex,
  shadeColor,
  textAccent,
} from './image-io';

import sharp from 'sharp';

async function solid(
  w: number,
  h: number,
  color: string,
  format: 'jpeg' | 'png' | 'webp' = 'jpeg'
) {
  const base = sharp({ create: { width: w, height: h, channels: 3, background: color } });
  return base[format]().toBuffer();
}

describe('image-io', () => {
  it('acepta jpeg, png y webp y entrega jpeg limpio', async () => {
    for (const f of ['jpeg', 'png', 'webp'] as const) {
      const out = await normalizeSource(await solid(600, 400, '#3366aa', f), { minSide: 300 });
      expect(out.width).toBe(600);
      expect(out.height).toBe(400);
      expect(out.hasAlpha).toBe(false);
      expect((await sharp(out.buffer).metadata()).format).toBe('jpeg');
    }
  });

  it('rechaza lo que no es imagen y lo que es muy chico', async () => {
    await expect(
      normalizeSource(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { minSide: 100 })
    ).rejects.toBeInstanceOf(ImageRejected);
    await expect(normalizeSource(Buffer.from('GIF89a'), { minSide: 100 })).rejects.toBeInstanceOf(
      ImageRejected
    );
    await expect(
      normalizeSource(await solid(200, 200, '#fff'), { minSide: 500 })
    ).rejects.toBeInstanceOf(ImageRejected);
  });

  it('reduce lo gigante a 4000 px como máximo', async () => {
    const out = await normalizeSource(await solid(5000, 3000, '#222'), { minSide: 300 });
    expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(4000);
  });

  it('un png con transparencia real se marca como logo', async () => {
    const png = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: await solid(200, 200, '#ff0000'), left: 100, top: 100 }])
      .png()
      .toBuffer();
    const out = await normalizeSource(png, { minSide: 300 });
    expect(out.hasAlpha).toBe(true);
  });

  it('la paleta da un fondo oscuro y un acento legible; sin color usa el dorado de la marca', async () => {
    const gray = await computePalette(await solid(200, 200, '#101010'));
    expect(gray.accent.toUpperCase()).toBe(BRAND_CHAMPAGNE);
    const red = await computePalette(await solid(200, 200, '#c71f1f'));
    const redShade = parseHex(shadeColor(red));
    expect(luminance(redShade)).toBeLessThanOrEqual(0.04);
    expect(redShade[0]).toBeGreaterThan(redShade[1]);
    const shade = shadeColor(gray);
    expect(contrast(parseHex('#ffffff'), parseHex(shade))).toBeGreaterThan(12);
  });

  it('el acento del arte solo se usa si contrasta; si no, dorado', async () => {
    const palette = await computePalette(await solid(200, 200, '#c71f1f'));
    const onDark = textAccent(palette, '#0a0a0a');
    expect(contrast(parseHex(onDark), parseHex('#0a0a0a'))).toBeGreaterThanOrEqual(4.5);
    const dim = { ...palette, accent: '#101820' };
    expect(textAccent(dim, '#0a0a0a').toUpperCase()).toBe(BRAND_CHAMPAGNE);
  });

  it('el matiz del tema sale del color vivo del arte y cae al dorado si el arte es gris o negro', async () => {
    expect(hueOfHex('#ff0000')).toBe(0);
    expect(hueOfHex('#00ff00')).toBe(120);
    expect(hueOfHex('#0000ff')).toBe(240);
    const azul = await computePalette(await solid(120, 120, '#1f4fd8'));
    expect(azul.hue).toBeGreaterThan(215);
    expect(azul.hue).toBeLessThan(230);
    const gris = await computePalette(await solid(120, 120, '#555555'));
    expect(gris.hue).toBe(BRAND_HUE);
    expect(BRAND_HUE).toBe(38);
  });
});
