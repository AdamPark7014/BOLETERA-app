import { COMPOSE_UPSCALE, MAX_UPSCALE, VARIANTS, intersects } from './art-crops';
import {
  renderVariant,
  buildTextBlock,
  blurredBackdrop,
  edgeSmear,
  featherAlpha,
  gradientSvg,
} from './art-compose';
import { posterTexts, type PosterInfo } from './art-copy';
import { measureText } from './art-text';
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
            expect([label, r.width <= (spec.maxW ?? spec.nominalW)]).toEqual([label, true]);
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

  it('una mayúscula con acento en el primer renglón del nombre no se encima con el rótulo de arriba', () => {
    const wide = VARIANTS.find((v) => v.name === 'web')!;
    const W = 1920;
    const H = Math.round(W / wide.ratio);
    const base = {
      ...posterTexts(info),
      kicker: 'DEPORTES',
      subtitle: 'AMISTOSO',
      guests: undefined,
    };
    const plain = buildTextBlock(
      { ...base, headline: 'MEXICO VS ESTADOS UNIDOS' },
      wide,
      W,
      H,
      '#A68A6B',
      false
    );
    const accented = buildTextBlock(
      { ...base, headline: 'MÉXICO VS ESTADOS UNIDOS' },
      wide,
      W,
      H,
      '#A68A6B',
      false
    );
    // El bloque con acento es más alto (el aire extra que le deja el acento arriba).
    expect(accented.rect.height).toBeGreaterThan(plain.rect.height + 15);
    // «CLUB AMÉRICA VS PUMAS UNAM»: el acento cae en el segundo renglón y el rótulo recibe el mismo aire.
    const club = buildTextBlock(
      { ...base, headline: 'CLUB AMÉRICA VS PUMAS UNAM' },
      wide,
      W,
      H,
      '#A68A6B',
      false
    );
    const clubPlain = buildTextBlock(
      { ...base, headline: 'CLUB AMERICA VS PUMAS UNAM' },
      wide,
      W,
      H,
      '#A68A6B',
      false
    );
    expect(club.rect.height).toBeGreaterThan(clubPlain.rect.height + 15);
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

/**
 * Foto de grupo horizontal (obra de teatro): cinco personas de pie en fila, con la cabeza a distinta altura.
 * Las cajas de las cabezas son las que daría la IA.
 */
async function groupPhoto(width = 2500, height = 1870) {
  const heads = [
    { x: 0.225, y: 0.17, w: 0.065, h: 0.1 },
    { x: 0.34, y: 0.115, w: 0.08, h: 0.095 },
    { x: 0.52, y: 0.105, w: 0.075, h: 0.11 },
    { x: 0.685, y: 0.145, w: 0.08, h: 0.11 },
    { x: 0.805, y: 0.105, w: 0.085, h: 0.14 },
  ];
  const people = heads
    .map((h) => {
      const cx = (h.x + h.w / 2) * width;
      const top = (h.y + h.h) * height;
      return `<rect x="${cx - h.w * width * 0.9}" y="${top}" width="${h.w * width * 1.8}" height="${height - top}" fill="#d8d2c4"/>
        <ellipse cx="${cx}" cy="${(h.y + h.h / 2) * height}" rx="${(h.w * width) / 2}" ry="${(h.h * height) / 2}" fill="#d9a183"/>`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#0f1b3d"/>${people}</svg>`;
  const src = await normalizeSource(
    await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer(),
    {
      minSide: 300,
    }
  );
  const palette = await computePalette(src.buffer);
  const main = heads[1];
  const focal: ArtFocal = {
    x: main.x + main.w / 2,
    y: main.y + main.h / 2,
    face: main,
    faces: heads,
    subject: { x: 0.2, y: 0.1, w: 0.7, h: 0.88 },
    by: 'ia',
  };
  const analysis: ArtAnalysis = {
    subject: 'grupo',
    people: 5,
    hasText: false,
    textBox: null,
    freeZone: 'top',
    icon: 'theater',
    eventKind: 'teatro',
    usable: true,
    by: 'ia',
  };
  return { src, palette, focal, analysis };
}

describe('art-compose: foto de grupo', () => {
  jest.setTimeout(120000);
  const titledInfo: PosterInfo = {
    ...info,
    title: 'Mamma Mia!',
    headliner: undefined,
    category: 'THEATER',
  };

  it('en ningún formato con texto una cabeza queda bajo las letras o la etiqueta, y ninguna queda cortada por el borde', async () => {
    const ctx = await groupPhoto();
    for (const spec of VARIANTS) {
      for (const kind of ['clean', 'titled'] as const) {
        if (kind === 'titled' && !spec.titled) continue;
        const r = await renderVariant(ctx, spec, kind, kind === 'titled' ? titledInfo : undefined);
        const frame = { left: 0, top: 0, width: r.width, height: r.height };
        const heads = r.heads ?? [];
        expect(heads).toHaveLength(5);
        const visible = heads.filter((h) => intersects(h, frame));
        expect(visible.length).toBeGreaterThanOrEqual(2);
        for (const h of visible) {
          // Entera adentro: ni un borde la corta.
          expect(h.left).toBeGreaterThanOrEqual(-2);
          expect(h.top).toBeGreaterThanOrEqual(-2);
          expect(h.left + h.width).toBeLessThanOrEqual(r.width + 2);
          expect(h.top + h.height).toBeLessThanOrEqual(r.height + 2);
          if (r.text)
            expect({ spec: spec.name, hit: intersects(h, r.text) }).toEqual({
              spec: spec.name,
              hit: false,
            });
        }
      }
    }
  });

  it('las cabezas que se informan caen sobre las caras de verdad (el mapa de coordenadas es correcto)', async () => {
    const ctx = await groupPhoto();
    for (const name of ['phone', 'web', 'card'] as const) {
      const spec = VARIANTS.find((v) => v.name === name)!;
      const r = await renderVariant(ctx, spec, 'clean');
      const at = await pixelsOf(r.jpeg);
      const frame = { left: 0, top: 0, width: r.width, height: r.height };
      for (const h of (r.heads ?? []).filter((x) => intersects(x, frame))) {
        const p = at(h.left + h.width / 2, h.top + h.height / 2);
        expect(skinLike(p)).toBe(true);
      }
    }
  });

  it('celular: foto de grupo horizontal se recorta a las personas principales a toda la altura, sin encoger al grupo', async () => {
    const ctx = await groupPhoto();
    const phone = VARIANTS.find((v) => v.name === 'phone')!;
    const r = await renderVariant(ctx, phone, 'titled', titledInfo);
    expect(r.mode).toBe('recorte');
    expect(r.layout).toBe('completa');
    const frame = { left: 0, top: 0, width: r.width, height: r.height };
    const visible = (r.heads ?? []).filter((h) => intersects(h, frame));
    expect(visible.length).toBeGreaterThanOrEqual(2);
    expect(visible.length).toBeLessThanOrEqual(3);
    // Se ven grandes: cada cabeza ocupa al menos el 14 % del ancho (antes eran manchas del 7 %).
    for (const h of visible) expect(h.width / r.width).toBeGreaterThan(0.14);
    // La foto llena todo el cuadro: no hay bandas.
    expect(r.photo).toEqual({ left: 0, top: 0, width: r.width, height: r.height });
  });

  it('web con texto a la izquierda: la foto se corre a la derecha del texto y el fondo se prolonga a la izquierda', async () => {
    const ctx = await groupPhoto();
    const web = VARIANTS.find((v) => v.name === 'web')!;
    const r = await renderVariant(ctx, web, 'titled', titledInfo);
    expect(r.layout).toBe('derecha');
    expect(r.photo.left).toBeGreaterThanOrEqual((r.text?.left ?? 0) + (r.text?.width ?? 0));
    expect(r.photo.left + r.photo.width).toBe(r.width);
    const frame = { left: 0, top: 0, width: r.width, height: r.height };
    const visible = (r.heads ?? []).filter((h) => intersects(h, frame));
    expect(visible.length).toBeGreaterThanOrEqual(3);
  });
});

/** Tono de piel de las cabezas de prueba (#d9a183), con holgura por la compresión y el degradado. */
function skinLike(p: { r: number; g: number; b: number }) {
  return p.r > 170 && p.r - p.b > 40 && p.r > p.g && p.g > p.b;
}

describe('art-compose: fondo que continúa bajo el texto', () => {
  it('el borde de la foto se prolonga a la izquierda: sin salto en el empalme, más oscuro hacia el cuadro y sin manchas claras', async () => {
    const sharp = (await import('sharp')).default;
    const rw = 300;
    const rh = 120;
    // Foto con luz magenta arriba, una prenda blanca en medio y piso oscuro abajo.
    const photo = Buffer.alloc(rw * rh * 3);
    for (let y = 0; y < rh; y++)
      for (let x = 0; x < rw; x++) {
        const i = (y * rw + x) * 3;
        const [r, g, b] = y < 30 ? [200, 40, 120] : y < 80 ? [250, 250, 250] : [20, 18, 24];
        photo[i] = r;
        photo[i + 1] = g;
        photo[i + 2] = b;
      }
    const region = { left: 400, top: 0, width: rw, height: rh };
    const out = await edgeSmear(photo, region, 700, rh, '#101018', 400);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const luma = (c: number[]) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    expect(info.width).toBe(400);
    // Nada más claro que un fondo (la prenda blanca no deja una mancha gris clara).
    for (let y = 0; y < rh; y += 7)
      for (let x = 0; x < 400; x += 20) expect(luma(px(x, y))).toBeLessThan(0.36);
    // Se oscurece hacia el borde del cuadro (izquierda) y conserva el tono magenta arriba en el empalme.
    expect(luma(px(2, 10))).toBeLessThan(luma(px(397, 10)));
    const [r, g, b] = px(397, 8);
    expect(r).toBeGreaterThan(g + 25);
    expect(b).toBeGreaterThan(g);
    // Sin saltos bruscos de una columna a la siguiente.
    for (let x = 1; x < 400; x++)
      expect(Math.abs(luma(px(x, 60)) - luma(px(x - 1, 60)))).toBeLessThan(0.03);
  });
});

describe('art-compose: degradado por fila', () => {
  it('el borde izquierdo puede ser corto en una fila (la cara) y largo en otra (el cuerpo)', () => {
    const w = 200;
    const h = 4;
    const alpha = featherAlpha(w, h, { top: 0, bottom: 0, left: 100, right: 0 }, [8, 8, 100, 100]);
    const at = (x: number, y: number) => alpha[y * w + x];
    // Fila corta: a 20 px ya es opaca; fila larga: sigue translúcida.
    expect(at(20, 0)).toBe(255);
    expect(at(20, 3)).toBeLessThan(80);
    // Las dos terminan opacas y arrancan transparentes.
    expect(at(0, 0)).toBe(0);
    expect(at(0, 3)).toBe(0);
    expect(at(150, 3)).toBe(255);
    // Sin lista por fila se comporta como antes.
    const plain = featherAlpha(w, h, { top: 0, bottom: 0, left: 100, right: 0 });
    expect(plain[50]).toBe(plain[3 * w + 50]);
  });
});

describe('art-compose: nada oscurece una cabeza', () => {
  const phone = VARIANTS.find((v) => v.name === 'phone')!;
  const text = { left: 40, top: 900, width: 400, height: 200 };
  it('el velo de arriba no llega a una cabeza que está pegada al borde', () => {
    // Cabeza a 4 % de la altura: el velo normal (16 %) taparía la cara, así que no hay velo.
    const near = gradientSvg(540, 1170, '#101018', phone, text, '', 50);
    expect(near).not.toContain('fill="url(#t)"');
    // Cabeza más abajo: el velo existe pero termina antes de ella.
    const lower = gradientSvg(540, 1170, '#101018', phone, text, '', 150);
    const rect = lower.match(/<rect x="0" y="0" width="540" height="(\d+)" fill="url\(#t\)"/);
    expect(rect).not.toBeNull();
    expect(Number(rect![1])).toBeLessThanOrEqual(150 - Math.round(1170 * 0.02));
    // Sin cabeza cerca, el velo de siempre.
    const free = gradientSvg(540, 1170, '#101018', phone, text, '');
    expect(free).toContain(`height="${Math.round(1170 * 0.16)}" fill="url(#t)"`);
  });

  it('el fondo de una foto angosta es la propia foto desenfocada y oscura, no un gris plano', async () => {
    // Mitad izquierda roja, mitad derecha azul, ambas brillantes.
    const left = await sharp({
      create: { width: 200, height: 200, channels: 3, background: '#ff2010' },
    })
      .png()
      .toBuffer();
    const right = await sharp({
      create: { width: 200, height: 200, channels: 3, background: '#1020ff' },
    })
      .png()
      .toBuffer();
    const src = await sharp({
      create: { width: 400, height: 200, channels: 3, background: '#000' },
    })
      .composite([
        { input: left, left: 0, top: 0 },
        { input: right, left: 200, top: 0 },
      ])
      .jpeg()
      .toBuffer();
    const out = await blurredBackdrop(src, 1200, 500, '#101018');
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 500]);
    const px = async (x: number, y: number) => {
      const { data } = await sharp(out)
        .extract({ left: x, top: y, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [data[0], data[1], data[2]];
    };
    const l = await px(330, 250);
    const r = await px(870, 250);
    expect(l[0]).toBeGreaterThan(l[2] + 20); // sigue siendo rojizo a la izquierda
    expect(r[2]).toBeGreaterThan(r[0] + 20); // y azulado a la derecha
    expect(Math.max(...l, ...r)).toBeLessThan(150); // oscuro: nunca compite con la foto
    const corner = await px(5, 5);
    expect(corner[0] + corner[1] + corner[2]).toBeLessThan(l[0] + l[1] + l[2]); // las orillas se oscurecen
  });

  it('ícono: con una segunda cabeza falsa a la misma altura la cabeza sigue ocupando 40 a 60 % del alto', async () => {
    const icon = VARIANTS.find((v) => v.name === 'icon')!;
    const face = { x: 0.54, y: 0.035, w: 0.1, h: 0.12 };
    const ctx = await fixture(1000, 1500, face);
    // La IA «vio» otra cabeza en un arreglo de flores: parece un grupo y su pareja abre el ícono a medio cuerpo.
    const ghost = { x: 0.75, y: 0.17, w: 0.1, h: 0.09 };
    const focal: ArtFocal = { ...ctx.focal, faces: [face, ghost], gaze: 'left' };
    const r = await renderVariant({ ...ctx, focal }, icon, 'clean');
    expect(r.face).toBeTruthy();
    const frac = r.face!.height / r.height;
    expect(frac).toBeGreaterThanOrEqual(0.38);
    expect(frac).toBeLessThanOrEqual(0.62);
  });

  it('un retrato con la cabeza pegada al borde de arriba se compone para dejarle aire en tarjeta y cartel', async () => {
    const card = VARIANTS.find((v) => v.name === 'card')!;
    const poster = VARIANTS.find((v) => v.name === 'poster')!;
    // Cara grande cuyo cabello ya toca el borde de arriba de la propia foto (el caso de Alejandro Fernández).
    const tight = await fixture(750, 1080, { x: 0.27, y: 0.03, w: 0.52, h: 0.52 });
    const ctx = { ...tight, analysis: tight.analysis };
    const web = VARIANTS.find((v) => v.name === 'web')!;
    const tablet = VARIANTS.find((v) => v.name === 'tablet')!;
    for (const spec of [card, poster, web, tablet]) {
      const r = await renderVariant(ctx, spec, 'titled', info);
      expect(r.mode).toBe('compuesto');
      // La foto ya no empieza pegada al borde de arriba: queda aire sobre el cabello.
      expect(r.photo!.top).toBeGreaterThan(r.height * 0.025);
    }
    // El mismo tamaño con aire de sobra arriba sigue siendo un recorte.
    const roomy = await fixture(750, 1080, { x: 0.35, y: 0.2, w: 0.3, h: 0.25 });
    const r2 = await renderVariant({ ...roomy, analysis: roomy.analysis }, card, 'titled', info);
    expect(r2.mode).toBe('recorte');
  });

  it('el degradado de abajo arranca antes para cubrir lo que asoma junto al título, sin subir hasta una cabeza', () => {
    const start = (svg: string) => Number(svg.match(/id="g"[^>]*y1="(\d+)"/)![1]);
    const H = 1600;
    const block = { left: 90, top: 1040, width: 900, height: 480 };
    const free = start(gradientSvg(1200, H, '#101018', phone, block, ''));
    expect(free).toBe(block.top - Math.round(H * 0.34));
    // La cabeza llega hasta 0.5 de la altura: el degradado no arranca más arriba que 3 % bajo ella.
    const lowHead = start(gradientSvg(1200, H, '#101018', phone, block, '', 100, 0.5 * H));
    expect(lowHead).toBeGreaterThanOrEqual(Math.round(0.5 * H + H * 0.03));
    // Cabeza arriba: queda el arranque normal.
    const highHead = start(gradientSvg(1200, H, '#101018', phone, block, '', 100, 0.25 * H));
    expect(highHead).toBe(free);
  });

  describe('nombres largos en el cartel (sin foto)', () => {
    const TITULOS: Array<[string, string]> = [
      ['una palabra larga', 'Extraordinariamente'],
      ['la del borrador de prueba', 'Concierto de prueba'],
      [
        'muchos nombres',
        'Los Ángeles Azules, Grupo Firme, Banda MS, La Adictiva, Intocable y Los Tigres del Norte',
      ],
      [
        '80 caracteres',
        'Gran Festival Internacional de Música Electrónica y Cultura Urbana de Puebla',
      ],
      [
        'palabra larga entre otras',
        'Electroencefalografistas anónimos reunidos extraordinariamente',
      ],
      [
        'más de 160 caracteres',
        'Festival Nacional de la Canción Ranchera, el Mariachi Tradicional, la Banda Sinaloense, el Son Jarocho y la Música Norteña de Todos los Estados de la República Mexicana',
      ],
    ];

    for (const [nombre, titulo] of TITULOS) {
      it(`${nombre}: ninguna palabra se parte, máximo 4 renglones y «…» solo al final, en todos los tamaños con texto`, () => {
        const words = posterTexts({ ...info, title: titulo, headliner: undefined })
          .headline.split(' ')
          .filter(Boolean);
        for (const spec of VARIANTS.filter((v) => v.titled)) {
          for (const W of [spec.name === 'phone' ? 1080 : 1200, spec.nominalW]) {
            const H = Math.round(W / spec.ratio);
            const block = buildTextBlock(
              { ...posterTexts({ ...info, title: titulo, headliner: undefined }), guests: '' },
              spec,
              W,
              H,
              '#A68A6B',
              false
            );
            const lines = block.headlineLines;
            const where = `${nombre} · ${spec.name} · ${W}`;
            expect([where, lines.length >= 1 && lines.length <= 4]).toEqual([where, true]);
            // Cada renglón, completo y con su palabra entera.
            const shown = lines.join(' ').replace(/…$/, '').split(' ').filter(Boolean);
            const truncated = lines.join(' ').endsWith('…');
            expect([where, shown]).toEqual([where, words.slice(0, shown.length)]);
            if (!truncated) expect([where, shown.length]).toEqual([where, words.length]);
            // «…» solo en el último renglón y pegado a una palabra.
            for (const line of lines.slice(0, -1)) expect(line).not.toContain('…');
            // Cada renglón cabe a lo ancho del bloque.
            const wide = spec.textSide === 'left';
            const padX = Math.round(W * (wide ? 0.06 : 0.075));
            const contentW = Math.round(wide ? W * 0.44 : W - padX * 2);
            const u = wide ? H / 960 : W / (spec.name === 'phone' ? 1080 : 1200);
            for (const line of lines) {
              expect([
                where,
                measureText(line, {
                  face: 'display',
                  size: block.headlineSize,
                  tracking: -1 * u,
                }) <=
                  contentW + 0.5,
              ]).toEqual([where, true]);
            }
            // Y el bloque entero queda dentro del cuadro.
            expect(block.rect.top).toBeGreaterThanOrEqual(0);
            expect(block.rect.top + block.rect.height).toBeLessThanOrEqual(H);
          }
        }
      });
    }

    it('el nombre de una sola palabra larga baja de tamaño en vez de partirse', () => {
      const spec = VARIANTS.find((v) => v.name === 'phone')!;
      const texts = posterTexts({ ...info, title: 'Extraordinariamente', headliner: undefined });
      const normal = buildTextBlock(
        { ...texts, headline: 'CONCIERTO' },
        spec,
        1080,
        2340,
        '#A68A6B',
        false
      );
      const larga = buildTextBlock(texts, spec, 1080, 2340, '#A68A6B', false);
      expect(larga.headlineLines).toEqual(['EXTRAORDINARIAMENTE']);
      expect(larga.headlineSize).toBeLessThan(normal.headlineSize);
    });
  });

  it('el degradado de arriba se acorta solo en las columnas de la cabeza', () => {
    const w = 120;
    const h = 40;
    const cols = Array.from({ length: w }, (_, x) => (x >= 40 && x < 80 ? 0 : 30));
    const alpha = featherAlpha(w, h, { top: 30, bottom: 0, left: 0, right: 0 }, undefined, cols);
    const at = (x: number, y: number) => alpha[y * w + x];
    // Bajo la cabeza: opaco desde la primera fila. Fuera de ella: translúcido arriba.
    expect(at(60, 0)).toBe(255);
    expect(at(10, 0)).toBeLessThan(5);
    expect(at(10, 35)).toBe(255);
  });
});
