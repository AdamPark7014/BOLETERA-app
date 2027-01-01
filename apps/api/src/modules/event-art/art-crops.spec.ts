import type { ArtFocal } from './art-types';
import {
  MAX_UPSCALE,
  VARIANTS,
  boxToRect,
  cutsText,
  intersects,
  isGroupShot,
  keepBox,
  planCover,
  planGazeCover,
  planGroupCover,
  planPairCrop,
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

  describe('fotos de grupo', () => {
    const src = { width: 2500, height: 1870 };
    const heads = [
      { x: 0.225, y: 0.17, w: 0.065, h: 0.1 },
      { x: 0.34, y: 0.115, w: 0.08, h: 0.095 },
      { x: 0.52, y: 0.105, w: 0.075, h: 0.11 },
      { x: 0.685, y: 0.145, w: 0.08, h: 0.11 },
      { x: 0.805, y: 0.105, w: 0.085, h: 0.14 },
    ];
    const focal: ArtFocal = {
      x: 0.38,
      y: 0.165,
      face: heads[1],
      faces: heads,
      subject: { x: 0.2, y: 0.1, w: 0.7, h: 0.88 },
      by: 'ia',
    };

    it('una persona al fondo, mucho más chica que el protagonista, no vuelve de grupo un retrato', () => {
      const portrait: ArtFocal = {
        ...focal,
        face: { x: 0.4, y: 0.1, w: 0.2, h: 0.2 },
        faces: [
          { x: 0.4, y: 0.1, w: 0.2, h: 0.2 },
          { x: 0.8, y: 0.3, w: 0.05, h: 0.07 },
        ],
      };
      expect(isGroupShot(portrait)).toBe(false);
      // Alguien de tamaño parecido pero mucho más abajo (un músico de fondo) tampoco: es un retrato.
      const withBackground: ArtFocal = {
        ...portrait,
        faces: [
          { x: 0.56, y: 0.05, w: 0.1, h: 0.13 },
          { x: 0.74, y: 0.35, w: 0.1, h: 0.07 },
        ],
      };
      expect(isGroupShot(withBackground)).toBe(false);
      // Una cabeza que la IA «ve» en un arreglo de flores: de tamaño parecido y a menos de 0.16 del alto de la
      // foto, pero a más de una cabeza de distancia vertical, así que no es la misma fila (Boaventura).
      const ghost: ArtFocal = {
        ...portrait,
        face: { x: 0.555, y: 0.03, w: 0.1, h: 0.11 },
        faces: [
          { x: 0.555, y: 0.03, w: 0.1, h: 0.11 },
          { x: 0.75, y: 0.17, w: 0.1, h: 0.1 },
        ],
      };
      expect(isGroupShot(ghost)).toBe(false);
      // Dos personas lado a lado (centros a media cabeza) sí son una pareja.
      const pair: ArtFocal = {
        ...portrait,
        faces: [
          { x: 0.3, y: 0.1, w: 0.1, h: 0.13 },
          { x: 0.5, y: 0.14, w: 0.1, h: 0.13 },
        ],
      };
      expect(isGroupShot(pair)).toBe(true);
      expect(isGroupShot(focal)).toBe(true);
    });

    it('la ventana nunca deja una cabeza a medias: entera adentro o entera afuera, y el protagonista adentro', () => {
      for (const ratio of [9 / 19.5, 3 / 4, 4 / 5, 1, 0.83]) {
        const win = planGroupCover(src, focal, ratio, { x: 0.5, y: 0.3 });
        expect(win.width).toBeGreaterThan(0);
        for (const h of heads) {
          const r = boxToRect(h, src);
          const overlaps = r.left + r.width > win.left && r.left < win.left + win.width;
          const inside = r.left >= win.left && r.left + r.width <= win.left + win.width;
          expect(!overlaps || inside).toBe(true);
        }
        const main = boxToRect(heads[1], src);
        expect(main.left).toBeGreaterThanOrEqual(win.left);
        expect(main.left + main.width).toBeLessThanOrEqual(win.left + win.width);
      }
    });

    it('aunque la IA corra cada cabeza hasta 0.035 del ancho, la cabeza de verdad no queda a medias en el borde', () => {
      const phone = VARIANTS.find((v) => v.name === 'phone')!;
      const cuts = (win: { left: number; width: number }, idx: number) => {
        const r = boxToRect(heads[idx], src);
        const overlaps = r.left + r.width > win.left && r.left < win.left + win.width;
        const inside = r.left >= win.left && r.left + r.width <= win.left + win.width;
        return overlaps && !inside;
      };
      for (const shifts of [
        [0.035, -0.035, 0.035, -0.035, 0.035],
        [-0.035, 0.035, -0.035, 0.035, -0.035],
        [0.03, 0.03, -0.03, -0.03, 0],
      ]) {
        const reported: ArtFocal = {
          ...focal,
          face: { ...heads[1], x: heads[1].x + shifts[1] },
          faces: heads.map((h, i) => ({ ...h, x: h.x + shifts[i] })),
        };
        // Tarjeta y cartel (ventanas anchas): ninguna cabeza se corta.
        for (const ratio of [4 / 5, 3 / 4]) {
          const win = planGroupCover(src, reported, ratio, phone.focus);
          heads.forEach((_, i) => expect(cuts(win, i)).toBe(false));
        }
        // Celular (ventana angosta y gente pegada): al menos el protagonista queda entero.
        expect(cuts(planGroupCover(src, reported, phone.ratio, phone.focus), 1)).toBe(false);
      }
    });

    it('ícono de grupo: dos caras completas (el protagonista y quien está del lado hacia donde mira) y nadie más a medias', () => {
      const inside = (
        win: { left: number; width: number; top: number; height: number },
        idx: number
      ) => {
        const r = boxToRect(heads[idx], src);
        return (
          r.left >= win.left &&
          r.left + r.width <= win.left + win.width &&
          r.top >= win.top &&
          r.top + r.height <= win.top + win.height
        );
      };
      const overlaps = (win: { left: number; width: number }, idx: number) => {
        const r = boxToRect(heads[idx], src);
        return r.left + r.width > win.left && r.left < win.left + win.width;
      };
      // Mira a la izquierda: la pareja es el protagonista (índice 1) y la persona de su izquierda (índice 0).
      const left = planPairCrop(src, { ...focal, gaze: 'left' }, 1)!;
      expect(left.width).toBe(left.height);
      expect(inside(left, 0) && inside(left, 1)).toBe(true);
      expect(overlaps(left, 3) || overlaps(left, 4)).toBe(false);
      // Mira a la derecha: la pareja es el protagonista y la persona de su derecha (índice 2).
      const right = planPairCrop(src, { ...focal, gaze: 'right' }, 1)!;
      expect(inside(right, 1) && inside(right, 2)).toBe(true);
      expect(overlaps(right, 4)).toBe(false);
      expect(right.left + right.width / 2).toBeGreaterThan(left.left + left.width / 2);
      // Un retrato (una sola persona) no es de grupo.
      expect(planPairCrop(src, { ...focal, faces: undefined }, 1)).toBeNull();
    });

    it('en el celular la ventana deja aire entre su borde y la cabeza de afuera más cercana (no asoma media cara)', () => {
      const phone = VARIANTS.find((v) => v.name === 'phone')!;
      // Caso real de Mamma Mia: cinco cabezas en fila, el protagonista es el tercero.
      const row = [0.295, 0.4, 0.565, 0.71, 0.85].map((cx) => ({
        x: cx - 0.035,
        y: 0.14,
        w: 0.07,
        h: 0.12,
      }));
      const real: ArtFocal = { ...focal, face: row[2], faces: row, x: 0.565, y: 0.2 };
      const win = planGroupCover(src, real, phone.ratio, phone.focus);
      const gaps = row
        .map((h) => boxToRect(h, src))
        .filter((r) => r.left + r.width <= win.left || r.left >= win.left + win.width)
        .map((r) => Math.max(win.left - (r.left + r.width), r.left - (win.left + win.width)));
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(src.width * 0.03);
    });

    it('en el celular la ventana es a toda la altura y deja a las personas principales grandes', () => {
      const phone = VARIANTS.find((v) => v.name === 'phone')!;
      const win = planGroupCover(src, focal, phone.ratio, phone.focus);
      expect(win.height).toBe(src.height);
      expect(planMode(src, win, phone).mode).toBe('recorte');
    });
  });

  describe('ícono con mirada', () => {
    const src = { width: 2000, height: 3000 };
    const icon = VARIANTS.find((v) => v.name === 'icon')!;
    // Boaventura: cantante de perfil, mira a la izquierda; el micrófono queda del lado hacia donde mira.
    const focal: ArtFocal = {
      x: 0.62,
      y: 0.08,
      face: { x: 0.56, y: 0.02, w: 0.12, h: 0.12 },
      subject: { x: 0.3, y: 0.02, w: 0.5, h: 0.88 },
      gaze: 'left',
      by: 'ia',
    };
    const mirror = (f: ArtFocal): ArtFocal => {
      const flip = <T extends { x: number; w: number }>(b: T | undefined) =>
        b ? { ...b, x: 1 - b.x - b.w } : b;
      return {
        ...f,
        x: 1 - f.x,
        face: flip(f.face),
        subject: flip(f.subject),
        gaze: f.gaze === 'left' ? 'right' : 'left',
      };
    };
    const win = (f: ArtFocal) =>
      planGazeCover(src, f, icon.ratio, icon.focus, { faceFraction: icon.faceFraction });

    it('deja aire hacia donde mira, la cabeza entera y 12 % del otro lado', () => {
      const w = win(focal);
      const keep = boxToRect(keepBox(focal)!, src);
      // Entera adentro.
      expect(keep.left).toBeGreaterThanOrEqual(w.left);
      expect(keep.left + keep.width).toBeLessThanOrEqual(w.left + w.width);
      // Aire hacia donde mira (izquierda): al menos 0.9 del ancho de la cabeza.
      expect(keep.left - w.left).toBeGreaterThanOrEqual(keep.width * 0.9);
      // Margen del otro lado: al menos 12 % de la ventana.
      expect(w.left + w.width - (keep.left + keep.width)).toBeGreaterThanOrEqual(
        w.width * 0.12 - 1
      );
      // El micrófono (a la izquierda de la cabeza, dentro del sujeto) queda adentro.
      const subject = boxToRect(focal.subject!, src);
      expect(w.left).toBeLessThanOrEqual(subject.left + (keep.left - subject.left) * 0.4);
    });

    it('con la foto en espejo el recorte es el espejo exacto', () => {
      const a = win(focal);
      const b = win(mirror(focal));
      expect(b.width).toBe(a.width);
      expect(b.top).toBe(a.top);
      expect(Math.abs(b.left - (src.width - (a.left + a.width)))).toBeLessThanOrEqual(1);
    });

    it('sin mirada fiable es el recorte centrado de siempre', () => {
      const none: ArtFocal = { ...focal, gaze: undefined };
      expect(win(none)).toEqual(
        planCover(src, none, icon.ratio, icon.focus, { faceFraction: icon.faceFraction })
      );
    });

    it('si la cara está pegada al borde de la foto no se sale de ella', () => {
      const edge: ArtFocal = {
        ...focal,
        x: 0.1,
        face: { x: 0.04, y: 0.02, w: 0.12, h: 0.12 },
        subject: { x: 0.02, y: 0.02, w: 0.5, h: 0.88 },
        gaze: 'left',
      };
      const w = win(edge);
      expect(w.left).toBeGreaterThanOrEqual(0);
      expect(w.left + w.width).toBeLessThanOrEqual(src.width);
    });
  });
});

describe('portada en pantallas de doble densidad', () => {
  const web = VARIANTS.find((v) => v.name === 'web')!;
  const cubre = (width: number) => ({ left: 0, top: 0, width, height: width / web.ratio });
  it('con una foto grande guarda hasta 3200 px y nunca más que la foto', () => {
    expect(planMode({ width: 4000, height: 2250 }, cubre(4000), web).width).toBe(3200);
    expect(planMode({ width: 2400, height: 1350 }, cubre(2400), web).width).toBe(2400);
  });
});
