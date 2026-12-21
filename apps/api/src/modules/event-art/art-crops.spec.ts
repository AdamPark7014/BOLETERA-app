import type { ArtFocal } from './art-types';
import {
  MAX_UPSCALE,
  VARIANTS,
  boxToRect,
  cutsText,
  intersects,
  keepBox,
  planCover,
  planMode,
  usableWidths,
} from './art-crops';

const src = { width: 1920, height: 2880 };
const focal: ArtFocal = {
  x: 0.53,
  y: 0.1,
  face: { x: 0.44, y: 0.03, w: 0.18, h: 0.13 },
  subject: { x: 0.24, y: 0.03, w: 0.52, h: 0.93 },
  by: 'ia',
};

describe('art-crops', () => {
  it('los siete formatos de la hoja de especificaciones existen', () => {
    expect(VARIANTS.map((v) => v.name).sort()).toEqual(
      ['banner', 'card', 'icon', 'phone', 'poster', 'tablet', 'web'].sort()
    );
    const ratio = (n: string) => VARIANTS.find((v) => v.name === n)!.ratio;
    expect(ratio('icon')).toBeCloseTo(1, 3);
    expect(ratio('card')).toBeCloseTo(4 / 5, 3);
    expect(ratio('poster')).toBeCloseTo(3 / 4, 3);
    expect(ratio('phone')).toBeCloseTo(9 / 19.5, 3);
    expect(ratio('tablet')).toBeCloseTo(4 / 3, 3);
    expect(ratio('web')).toBeCloseTo(16 / 9, 3);
    expect(ratio('banner')).toBeCloseTo(12 / 5, 3);
  });

  it('en ningún formato se corta la cabeza ni se sale de la foto', () => {
    const keep = boxToRect(keepBox(focal)!, src);
    for (const v of VARIANTS) {
      const c = planCover(src, focal, v.ratio, v.focus, { faceFraction: v.faceFraction });
      expect(c.left).toBeGreaterThanOrEqual(0);
      expect(c.top).toBeGreaterThanOrEqual(0);
      expect(c.left + c.width).toBeLessThanOrEqual(src.width);
      expect(c.top + c.height).toBeLessThanOrEqual(src.height);
      if (keep.width <= c.width && keep.height <= c.height) {
        expect(keep.left).toBeGreaterThanOrEqual(c.left - 1);
        expect(keep.top).toBeGreaterThanOrEqual(c.top - 1);
        expect(keep.left + keep.width).toBeLessThanOrEqual(c.left + c.width + 1);
        expect(keep.top + keep.height).toBeLessThanOrEqual(c.top + c.height + 1);
      }
      expect(c.width / c.height).toBeCloseTo(v.ratio, 1);
    }
  });

  it('una foto chica no se agranda a pantalla completa: se compone', () => {
    const small = { width: 400, height: 400 };
    const phone = VARIANTS.find((v) => v.name === 'phone')!;
    const cover = planCover(small, focal, phone.ratio, phone.focus);
    const plan = planMode(small, cover, phone);
    expect(plan.mode).toBe('compuesto');
    const big = planMode(src, planCover(src, focal, phone.ratio, phone.focus), phone);
    expect(big.mode).toBe('recorte');
    expect(big.width).toBeLessThanOrEqual(phone.nominalW);
  });

  it('el archivo recortado no pasa de 1.35 veces los píxeles de la foto', () => {
    const mid = { width: 900, height: 900 };
    for (const v of VARIANTS) {
      const cover = planCover(mid, focal, v.ratio, v.focus);
      const plan = planMode(mid, cover, v);
      if (plan.mode === 'recorte')
        expect(plan.width).toBeLessThanOrEqual(Math.floor(cover.width * MAX_UPSCALE));
    }
  });

  it('las letras que ya trae la imagen no se cortan a media palabra', () => {
    const cover = { width: 1200, height: 1200 };
    const text = { x: 0.03, y: 0.03, w: 0.71, h: 0.11 };
    const f: ArtFocal = {
      x: 0.55,
      y: 0.27,
      face: { x: 0.49, y: 0.18, w: 0.13, h: 0.17 },
      subject: { x: 0.36, y: 0.18, w: 0.46, h: 0.8 },
      by: 'ia',
    };
    for (const v of VARIANTS) {
      const c = planCover(cover, f, v.ratio, v.focus, { faceFraction: v.faceFraction, text });
      const t = boxToRect(text, cover);
      const inside =
        t.left >= c.left - 2 &&
        t.top >= c.top - 2 &&
        t.left + t.width <= c.left + c.width + 2 &&
        t.top + t.height <= c.top + c.height + 2;
      const plan = planMode(cover, c, v, { cutsText: cutsText(cover, c, text) });
      // O las letras quedan completas, o fuera, o el formato se compone con la imagen entera.
      expect(inside || !intersects(t, c) || plan.mode === 'compuesto').toBe(true);
    }
  });

  it('cutsText distingue completo, fuera y a medias', () => {
    const size = { width: 1000, height: 1000 };
    const text = { x: 0.1, y: 0.1, w: 0.4, h: 0.1 };
    expect(cutsText(size, { left: 0, top: 0, width: 1000, height: 1000 }, text)).toBe(false);
    expect(cutsText(size, { left: 0, top: 500, width: 1000, height: 500 }, text)).toBe(false);
    expect(cutsText(size, { left: 300, top: 0, width: 700, height: 1000 }, text)).toBe(true);
    expect(cutsText(size, { left: 0, top: 0, width: 1000, height: 1000 }, null)).toBe(false);
  });

  it('solo se ofrecen anchos que no pasan del archivo grande', () => {
    const web = VARIANTS.find((v) => v.name === 'web')!;
    expect(usableWidths(web, 1300).every((w) => w <= 1300)).toBe(true);
    expect(usableWidths(web, 100)).toEqual([100]);
  });
});
