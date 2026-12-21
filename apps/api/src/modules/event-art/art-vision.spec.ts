import { attentionFocal, focalFrom, headsFrom, interpretVision, sanitizeBox } from './art-vision';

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
});
