import { COMPOSE_UPSCALE, MAX_UPSCALE, VARIANTS, intersects } from './art-crops';
import { renderVariant, buildTextBlock } from './art-compose';
import { posterTexts, type PosterInfo } from './art-copy';
import { computePalette, normalizeSource } from './image-io';
import type { ArtAnalysis, ArtFocal } from './art-types';

import sharp from 'sharp';

const info: PosterInfo = {
  title: 'Daniel Boaventura · En Casa Tour (función de prueba)',
  headliner: 'Daniel Boaventura',
  startsAt: new Date('2027-02-28T03:00:00Z'),
  timeZone: 'America/Mexico_City',
  venueName: 'Auditorio Metropolitano',
  city: 'Puebla',
  category: 'MUSIC',
};

/** Foto de prueba: fondo oscuro, una «cara» color piel y un cuerpo debajo. */
async function fixture(
  width: number,
  height: number,
  face: { x: number; y: number; w: number; h: number }
) {
  const px = (b: typeof face) => ({
    x: Math.round(b.x * width),
    y: Math.round(b.y * height),
    w: Math.round(b.w * width),
    h: Math.round(b.h * height),
  });
  const f = px(face);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#14161f"/>
    <rect x="${f.x - f.w / 2}" y="${f.y + f.h}" width="${f.w * 2}" height="${height - f.y - f.h}" fill="#2a2f45"/>
    <ellipse cx="${f.x + f.w / 2}" cy="${f.y + f.h / 2}" rx="${f.w / 2}" ry="${f.h / 2}" fill="#d9a183"/></svg>`;
  const src = await normalizeSource(
    await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer(),
    { minSide: 300 }
  );
  const palette = await computePalette(src.buffer);
  const focal: ArtFocal = {
    x: face.x + face.w / 2,
    y: face.y + face.h / 2,
    face,
    subject: { x: face.x - face.w / 2, y: face.y, w: face.w * 2, h: 1 - face.y },
    by: 'ia',
  };
  const analysis: ArtAnalysis = {
    subject: 'persona',
    people: 1,
    hasText: false,
    textBox: null,
    freeZone: 'left',
    icon: 'mic',
    eventKind: 'concierto',
    usable: true,
    by: 'ia',
  };
  return { src, palette, focal, analysis };
}

describe('art-compose', () => {
  jest.setTimeout(60000);

  it('en todos los formatos y tamaños de foto la cara no se tapa ni se corta, y la foto no se agranda de más', async () => {
    const cases = [
      { w: 1920, h: 2880, face: { x: 0.44, y: 0.03, w: 0.18, h: 0.13 } },
      { w: 1000, h: 1000, face: { x: 0.25, y: 0.06, w: 0.46, h: 0.46 } },
      { w: 600, h: 400, face: { x: 0.4, y: 0.2, w: 0.2, h: 0.3 } },
    ];
    for (const c of cases) {
      const ctx = await fixture(c.w, c.h, c.face);
      for (const spec of VARIANTS) {
        for (const kind of ['clean', 'titled'] as const) {
          if (kind === 'titled' && !spec.titled) continue;
          const r = await renderVariant(ctx, spec, kind, info);
          const label = `${c.w}x${c.h} ${spec.name}-${kind} (${r.mode}/${r.layout})`;
          const meta = await sharp(r.jpeg).metadata();
          expect([label, meta.width, meta.height]).toEqual([label, r.width, r.height]);
          expect(Math.abs(r.width / r.height - spec.ratio)).toBeLessThan(0.01);
          // Nitidez: una foto compuesta no pasa de 1.15x; una recortada no pasa de 1.35x ni del tamaño nominal.
          if (r.mode === 'compuesto') {
            expect([label, r.photo.width / ctx.src.width <= COMPOSE_UPSCALE + 0.02]).toEqual([
              label,
              true,
            ]);
          } else {
            expect([label, r.width <= spec.nominalW]).toEqual([label, true]);
            expect([label, r.width <= Math.ceil(ctx.src.width * MAX_UPSCALE) + 1]).toEqual([
              label,
              true,
            ]);
          }
          // La cara queda completa y sin texto encima.
          if (r.face && r.text) expect([label, intersects(r.face, r.text)]).toEqual([label, false]);
          if (r.face) {
            expect([label, r.face.left >= -1 && r.face.left + r.face.width <= r.width + 1]).toEqual(
              [label, true]
            );
          }
        }
      }
    }
  });

  it('el bloque de texto cabe en el cuadro en todos los formatos con texto', () => {
    const texts = posterTexts(info);
    for (const spec of VARIANTS.filter((v) => v.titled)) {
      const W = 1200;
      const H = Math.round(W / spec.ratio);
      const block = buildTextBlock(texts, spec, W, H, '#A68A6B', false);
      expect(block.rect.left).toBeGreaterThanOrEqual(0);
      expect(block.rect.left + block.rect.width).toBeLessThanOrEqual(W);
      expect(block.rect.top).toBeGreaterThanOrEqual(0);
      expect(block.rect.top + block.rect.height).toBeLessThanOrEqual(H);
      expect(block.svg).not.toContain('prueba');
    }
  });

  it('un logo con transparencia se compone sobre fondo liso, sin recortarlo', async () => {
    const png = await sharp({
      create: { width: 500, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 300, height: 300, channels: 3, background: '#cc2233' },
          })
            .png()
            .toBuffer(),
          left: 100,
          top: 100,
        },
      ])
      .png()
      .toBuffer();
    const src = await normalizeSource(png, { minSide: 300 });
    const palette = await computePalette(src.buffer);
    const ctx = {
      src,
      palette,
      focal: { x: 0.5, y: 0.5, face: null, subject: null, by: 'atencion' } as ArtFocal,
      analysis: {
        subject: 'logo',
        people: 0,
        hasText: false,
        textBox: null,
        freeZone: 'none',
        icon: 'music',
        eventKind: 'otro',
        usable: true,
        by: 'ia',
      } as ArtAnalysis,
    };
    const spec = VARIANTS.find((v) => v.name === 'poster')!;
    const r = await renderVariant(ctx, spec, 'titled', info);
    expect(r.mode).toBe('compuesto');
    expect(r.photo.width).toBeGreaterThan(0);
  });
});
