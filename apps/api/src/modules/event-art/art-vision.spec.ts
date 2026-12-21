import {
  attentionFocal,
  averageMain,
  focalFrom,
  gazeFrom,
  headShaped,
  headsFrom,
  interpretVision,
  mergeFaces,
  sanitizeBox,
  withHeadShapes,
  withRuler,
} from './art-vision';

import type { ArtVisionResult } from './art-vision';
import type { Box } from './art-types';
import sharp from 'sharp';

const base = {
  subject: 'persona' as const,
  people: 1,
  hasFace: true,
  face: { x: 0.4, y: 0.1, w: 0.2, h: 0.2 },
  subjectBox: { x: 0.3, y: 0.05, w: 0.4, h: 0.9 },
  hasText: false,
  textBox: { x: 0, y: 0, w: 0, h: 0 },
  freeZone: 'left' as const,
  icon: 'mic' as const,
  eventKind: 'concierto',
  usable: true,
};

describe('art-vision', () => {
  it('descarta cajas basura de la IA', () => {
    expect(sanitizeBox(null)).toBeNull();
    expect(sanitizeBox({ x: 0, y: 0, w: 0, h: 0 })).toBeNull();
    expect(sanitizeBox({ x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    expect(sanitizeBox({ x: Number.NaN, y: 0, w: 0.4, h: 0.4 })).toEqual({
      x: 0,
      y: 0,
      w: 0.4,
      h: 0.4,
    });
    const edge = sanitizeBox({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 })!;
    expect(edge.x + edge.w).toBeLessThanOrEqual(1);
    expect(edge.y + edge.h).toBeLessThanOrEqual(1);
  });

  it('el punto focal cae en la cara y la caja del sujeto siempre la abarca', () => {
    const r = interpretVision({ ...base, subjectBox: { x: 0.6, y: 0.5, w: 0.3, h: 0.4 } });
    const f = r.focal;
    expect(f.face).toEqual(base.face);
    expect(f.x).toBeGreaterThan(0.35);
    expect(f.x).toBeLessThan(0.65);
    expect(f.subject!.x).toBeLessThanOrEqual(base.face.x);
    expect(f.subject!.x + f.subject!.w).toBeGreaterThanOrEqual(base.face.x + base.face.w);
  });

  it('sin cara usa el sujeto; sin nada, el centro', () => {
    expect(focalFrom(null, { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 'ia').x).toBeCloseTo(0.4, 1);
    const c = focalFrom(null, null, 'atencion');
    expect(c.x).toBeCloseTo(0.5, 1);
  });

  it('las letras propias de la imagen se guardan solo si la IA dice que hay', () => {
    const none = interpretVision({
      ...base,
      hasText: false,
      textBox: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 },
    });
    expect(none.analysis.textBox).toBeNull();
    const some = interpretVision({
      ...base,
      hasText: true,
      textBox: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 },
    });
    expect(some.analysis.hasText).toBe(true);
    expect(some.analysis.textBox).toEqual({ x: 0.1, y: 0.1, w: 0.5, h: 0.1 });
  });

  it('sin IA, el respaldo propio encuentra a la persona (no el centro de la foto)', async () => {
    // Fondo oscuro con un óvalo color piel arriba a la izquierda.
    const w = 400;
    const h = 600;
    const blob = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#0a0a12"/>` +
        `<ellipse cx="110" cy="130" rx="55" ry="70" fill="#d9a183"/></svg>`
    );
    const buffer = await sharp(blob).jpeg().toBuffer();
    const r = await attentionFocal({
      buffer,
      width: w,
      height: h,
      hasAlpha: false,
      format: 'jpeg',
    });
    expect(r.focal.by).toBe('atencion');
    expect(r.focal.x).toBeLessThan(0.45);
    expect(r.focal.y).toBeLessThan(0.4);
  });

  it('las cabezas de un grupo: cajas válidas, sin repetir, ordenadas de izquierda a derecha y con el protagonista incluido', () => {
    const main = { x: 0.34, y: 0.12, w: 0.08, h: 0.1 };
    const heads = headsFrom(
      [
        { x: 0.6, y: 0.1, w: 0.07, h: 0.1 },
        { x: 0.2, y: 0.17, w: 0.06, h: 0.1 },
        { x: 0.2, y: 0.17, w: 0.06, h: 0.1 },
        { x: 0, y: 0, w: 0, h: 0 },
        { x: 0.1, y: 0.1, w: 0.9, h: 0.9 },
      ],
      main
    );
    expect(heads.map((h) => h.x)).toEqual([0.2, 0.34, 0.6]);
    expect(headsFrom(undefined, null)).toEqual([]);
    expect(
      headsFrom(
        Array.from({ length: 12 }, (_, i) => ({ x: i * 0.08, y: 0.2, w: 0.05, h: 0.08 })),
        null
      )
    ).toHaveLength(8);
  });

  it('solo se guardan las cabezas (faces) si hay dos o más; con una sola queda la cara de siempre', () => {
    const group = interpretVision({
      ...base,
      people: 3,
      faces: [
        { x: 0.1, y: 0.2, w: 0.07, h: 0.1 },
        { x: 0.4, y: 0.1, w: 0.2, h: 0.2 },
        { x: 0.7, y: 0.18, w: 0.08, h: 0.1 },
      ],
    });
    expect(group.focal.faces).toHaveLength(3);
    const solo = interpretVision({ ...base, faces: [{ x: 0.4, y: 0.1, w: 0.2, h: 0.2 }] });
    expect(solo.focal.faces).toBeUndefined();
    expect(interpretVision({ ...base }).focal.faces).toBeUndefined();
  });

  it('la regla agrega bandas con números y una cuadrícula, y deja la foto en su sitio', async () => {
    const photo = await sharp({
      create: { width: 400, height: 300, channels: 3, background: '#203040' },
    })
      .jpeg({ quality: 95 })
      .toBuffer();
    const ruled = await withRuler(photo, 400, 300);
    const meta = await sharp(ruled).metadata();
    expect(meta.width).toBe(400 + 38);
    expect(meta.height).toBe(300 + 26);
    const { data, info } = await sharp(ruled).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    // Sobre la línea del 50 % (x = 38 + 200) hay amarillo; entre líneas el color de la foto sigue igual.
    const [r, g, b] = px(38 + 200, 26 + 20);
    expect(r).toBeGreaterThan(120);
    expect(g).toBeGreaterThan(110);
    expect(b).toBeLessThan(120);
    const [r2, g2, b2] = px(38 + 20, 26 + 20);
    expect(Math.abs(r2 - 0x20) + Math.abs(g2 - 0x30) + Math.abs(b2 - 0x40)).toBeLessThan(24);
    // La banda de arriba tiene números (píxeles claros), y el rincón sin nada es negro.
    let bright = 0;
    for (let x = 38; x < info.width; x++)
      for (let y = 0; y < 26; y++) if (px(x, y)[0] > 150) bright++;
    expect(bright).toBeGreaterThan(80);
    expect(px(3, 3)).toEqual([0, 0, 0]);
  });

  it('dos lecturas de un grupo se juntan: las que coinciden se promedian y las que solo salen en una se conservan', () => {
    const head = (cx: number, cy = 0.2) => ({ x: cx - 0.035, y: cy - 0.05, w: 0.07, h: 0.1 });
    const merged = mergeFaces(
      [head(0.3), head(0.46), head(0.575), head(0.855)],
      [head(0.3), head(0.405), head(0.565), head(0.855)]
    );
    const centers = merged.map((m) => Math.round((m.x + m.w / 2) * 1000) / 1000);
    expect(centers).toEqual([0.3, 0.405, 0.46, 0.57, 0.855]);
    // Una lectura vacía deja la otra tal cual, ordenada de izquierda a derecha.
    expect(mergeFaces([head(0.7), head(0.2)], []).map((m) => m.x)).toEqual([
      head(0.2).x,
      head(0.7).x,
    ]);
  });

  describe('forma de la cabeza', () => {
    it('alarga hacia abajo una caja más ancha que alta (barbilla tapada por el micrófono)', () => {
      // El caso real de una banda: cara en 3000×2000, caja 0.12 × 0.14 (360 × 280 px, más ancha que alta).
      const box = headShaped({ x: 0.5, y: 0.2, w: 0.12, h: 0.14 }, 3000, 2000);
      expect(box.x).toBe(0.5);
      expect(box.y).toBe(0.2);
      expect(box.h * 2000).toBeCloseTo(1.3 * 360, 0);
    });

    it('no toca una caja que ya tiene forma de cabeza, ni sale de la imagen', () => {
      const fine = { x: 0.52, y: 0.03, w: 0.1, h: 0.1 }; // 200 × 300 px en 2000×3000
      expect(headShaped(fine, 2000, 3000)).toEqual(fine);
      const low = headShaped({ x: 0.4, y: 0.9, w: 0.2, h: 0.05 }, 2000, 2000);
      expect(low.y + low.h).toBeLessThanOrEqual(1);
    });

    it('el punto focal y el sujeto siguen a la cara alargada, y las cabezas del grupo también', () => {
      const face = { x: 0.5, y: 0.2, w: 0.12, h: 0.14 };
      const result = withHeadShapes(
        {
          analysis: {} as never,
          focal: {
            x: 0.56,
            y: 0.27,
            face,
            subject: { x: 0.47, y: 0.2, w: 0.4, h: 0.2 },
            faces: [face, { x: 0.1, y: 0.3, w: 0.05, h: 0.06 }],
            by: 'ia',
          },
        },
        3000,
        2000
      );
      expect(result.focal.face!.h).toBeGreaterThan(0.14);
      expect(result.focal.y).toBeCloseTo(result.focal.face!.y + result.focal.face!.h / 2, 5);
      expect(result.focal.subject!.y + result.focal.subject!.h).toBeGreaterThanOrEqual(
        result.focal.face!.y + result.focal.face!.h
      );
      expect(result.focal.faces).toHaveLength(2);
      expect(result.focal.faces![1].h).toBeGreaterThan(0.06);
    });
  });

  describe('dos lecturas de un solo protagonista', () => {
    const reading = (face: Box, gaze?: 'left' | 'right'): ArtVisionResult => ({
      analysis: {} as never,
      focal: {
        ...focalFrom(face, { x: 0.4, y: 0.2, w: 0.4, h: 0.8 }, 'ia'),
        ...(gaze ? { gaze } : {}),
      },
    });

    it('promedia la cara cuando las dos lecturas hablan de la misma persona', () => {
      const merged = averageMain(
        reading({ x: 0.5, y: 0.2, w: 0.12, h: 0.234 }),
        reading({ x: 0.5, y: 0.3, w: 0.12, h: 0.2 })
      );
      expect(merged.focal.face!.y).toBeCloseTo(0.25, 5);
      expect(merged.focal.face!.h).toBeCloseTo(0.217, 3);
      expect(merged.focal.y).toBeCloseTo(0.25 + 0.217 / 2, 3);
    });

    it('si la otra lectura apunta a otra persona, vale la primera', () => {
      const first = reading({ x: 0.5, y: 0.2, w: 0.12, h: 0.2 });
      const merged = averageMain(first, reading({ x: 0.1, y: 0.6, w: 0.12, h: 0.2 }));
      expect(merged).toBe(first);
    });

    it('la mirada solo se conserva si las dos coinciden', () => {
      const face = { x: 0.5, y: 0.2, w: 0.12, h: 0.2 };
      expect(averageMain(reading(face, 'left'), reading(face, 'left')).focal.gaze).toBe('left');
      expect(averageMain(reading(face, 'left'), reading(face, 'right')).focal.gaze).toBeUndefined();
      expect(averageMain(reading(face, 'left'), reading(face)).focal.gaze).toBeUndefined();
    });
  });

  describe('mirada', () => {
    const face = { x: 0.52, y: 0.05, w: 0.12, h: 0.12 };
    it('solo vale si la mirada y la nariz coinciden, en coordenadas de la imagen', () => {
      // La nariz queda a la izquierda del centro de la cara (0.58): mira a la izquierda de la imagen.
      expect(gazeFrom('left', 0.48, face)).toBe('left');
      expect(gazeFrom('right', 0.68, face)).toBe('right');
      // Se contradicen (la mirada invertida): se centra.
      expect(gazeFrom('right', 0.48, face)).toBeUndefined();
      expect(gazeFrom('left', 0.68, face)).toBeUndefined();
      // La nariz casi al centro, sin nariz o de frente: se centra.
      expect(gazeFrom('left', 0.575, face)).toBeUndefined();
      expect(gazeFrom('left', -1, face)).toBeUndefined();
      expect(gazeFrom('left', undefined, face)).toBeUndefined();
      expect(gazeFrom('front', 0.48, face)).toBeUndefined();
    });

    it('el análisis solo lleva la mirada cuando la nariz la confirma', () => {
      const withFace = { ...base, hasFace: true, face, faces: [], gaze: 'left' as const };
      expect(interpretVision({ ...withFace, noseX: 0.48 }).focal.gaze).toBe('left');
      expect(interpretVision({ ...withFace, noseX: 0.68 }).focal.gaze).toBeUndefined();
      expect(interpretVision({ ...withFace, noseX: undefined }).focal.gaze).toBeUndefined();
    });
  });
});
