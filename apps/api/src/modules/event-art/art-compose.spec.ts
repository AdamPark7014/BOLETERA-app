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

/**
 * Retrato chico de estudio (el caso de muchos artistas en Deezer): fondo azul liso, rostro con tono de piel,
 * camisa blanca y un suéter ROJO que ocupa la parte baja.
 */
async function studioPortrait() {
  const w = 640;
  const h = 640;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="${w}" height="${h}" fill="#1f4f7a"/>
    <path d="M0 ${h} L0 430 Q160 360 320 400 Q480 360 ${w} 430 L${w} ${h} Z" fill="#c01818"/>
    <path d="M250 400 L390 400 L330 ${h} L310 ${h} Z" fill="#f4f4f4"/>
    <ellipse cx="320" cy="250" rx="85" ry="110" fill="#d9a183"/></svg>`;
  const src = await normalizeSource(
    await sharp(Buffer.from(svg)).jpeg({ quality: 94 }).toBuffer(),
    {
      minSide: 300,
    }
  );
  const face = { x: 0.4, y: 0.17, w: 0.2, h: 0.3 };
  const focal: ArtFocal = {
    x: 0.5,
    y: 0.32,
    face,
    subject: { x: 0.1, y: 0.1, w: 0.8, h: 0.9 },
    by: 'ia',
  };
  const palette = await computePalette(src.buffer);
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

async function pixelsOf(jpeg: Buffer) {
  const { data, info: meta } = await sharp(jpeg)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => {
    const i = (Math.round(y) * meta.width + Math.round(x)) * 3;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
  };
}

describe('art-compose: retrato chico se funde con el fondo real del retrato', () => {
  jest.setTimeout(60000);

  it('banner: a los lados el fondo prolonga el azul del retrato, sin rojo ni manchas de la ropa', async () => {
    const ctx = await studioPortrait();
    const banner = VARIANTS.find((v) => v.name === 'banner')!;
    const r = await renderVariant(ctx, banner, 'clean');
    expect(r.mode).toBe('compuesto');
    expect(r.photo!.left).toBeGreaterThan(r.width * 0.2); // la foto no llena el cuadro: hay hueco a los lados
    const at = await pixelsOf(r.jpeg);
    const holeRight = r.photo!.left;
    for (const fy of [0.1, 0.35, 0.6, 0.85, 0.97]) {
      for (const fx of [0.05, 0.3, 0.6, 0.9]) {
        const p = at(holeRight * fx, r.height * fy);
        // Nada rojizo: ni el suéter ni un resplandor de su color.
        expect([fx, fy, p.r - p.b < 14]).toEqual([fx, fy, true]);
      }
    }
    // Cerca de la foto el hueco es el azul del retrato (no negro plano).
    const near = at(holeRight * 0.92, r.height * 0.4);
    expect(near.b).toBeGreaterThan(near.r + 12);
    expect(near.b).toBeGreaterThan(30);
  });

  it('celular: arriba y abajo de la foto el fondo es el azul del retrato, sin bandas negras ni rojo', async () => {
    const ctx = await studioPortrait();
    const phone = VARIANTS.find((v) => v.name === 'phone')!;
    for (const kind of ['clean', 'titled'] as const) {
      const r = await renderVariant(ctx, phone, kind, info);
      const at = await pixelsOf(r.jpeg);
      const photo = r.photo!;
      const samples: Array<[number, number]> = [];
      // La franja de arriba, si la foto no empieza en el borde.
      if (photo.top > 30)
        samples.push([r.width * 0.5, photo.top * 0.5], [r.width * 0.1, photo.top * 0.5]);
      // Los lados, si la foto no llena el ancho.
      if (photo.left > 30) samples.push([photo.left * 0.5, r.height * 0.2]);
      expect(samples.length).toBeGreaterThan(0); // si no hay franja, la prueba no demostraría nada
      for (const [x, y] of samples) {
        const p = at(x, y);
        expect([kind, x, y, p.r - p.b < 14]).toEqual([kind, x, y, true]);
        expect([kind, x, y, p.b > 22]).toEqual([kind, x, y, true]);
      }
      // Fundido: el fondo pegado al borde de arriba de la foto es el mismo azul que el del retrato.
      const bandEdge = at(r.width * 0.5, photo.top - 8);
      const inside = at(photo.left + photo.width * 0.08, photo.top + photo.height * 0.2);
      for (const c of ['r', 'g', 'b'] as const)
        expect([kind, c, Math.abs(bandEdge[c] - inside[c]) <= 32]).toEqual([kind, c, true]);
      // Debajo de la foto (si hay espacio antes del texto) tampoco aparece el rojo del suéter.
      const below = photo.top + photo.height + 6;
      if (kind === 'clean' && below < r.height - 10) {
        const p = at(r.width * 0.5, below);
        expect(p.r - p.b).toBeLessThan(14);
      }
    }
  });

  it('fondo de estudio sin color claro (retrato sobre gris): el hueco queda neutro, nunca con un color de la ropa', async () => {
    const w = 640;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}">
      <rect width="${w}" height="${w}" fill="#3a3a3c"/>
      <path d="M0 ${w} L0 430 Q160 360 320 400 Q480 360 ${w} 430 L${w} ${w} Z" fill="#c01818"/>
      <ellipse cx="320" cy="250" rx="85" ry="110" fill="#d9a183"/></svg>`;
    const src = await normalizeSource(
      await sharp(Buffer.from(svg)).jpeg({ quality: 94 }).toBuffer(),
      {
        minSide: 300,
      }
    );
    const base = await studioPortrait();
    const ctx = { ...base, src, palette: await computePalette(src.buffer) };
    const banner = VARIANTS.find((v) => v.name === 'banner')!;
    const r = await renderVariant(ctx, banner, 'clean');
    const at = await pixelsOf(r.jpeg);
    for (const fy of [0.2, 0.6, 0.95]) {
      const p = at(r.photo!.left * 0.5, r.height * fy);
      expect(p.r - p.b).toBeLessThan(14);
    }
  });
});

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
