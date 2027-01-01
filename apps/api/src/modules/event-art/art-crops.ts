/**
 * Geometría de los recortes (pura, sin imágenes): qué parte de la foto entra en cada formato para que el
 * punto focal quede donde debe y nunca se corte la cabeza. `art-compose.ts` la usa para dibujar.
 */
import type { ArtFocal, ArtVariantName, Box } from './art-types';

export type Rect = { left: number; top: number; width: number; height: number };

export type VariantSpec = {
  name: ArtVariantName;
  /** «3:4». */
  ratioLabel: string;
  ratio: number;
  /** Ancho del archivo grande cuando la foto da para tanto. */
  nominalW: number;
  /** Tope del recorte si la foto da para más que el nominal (pantallas de doble densidad). Nunca se agranda. */
  maxW?: number;
  /** Menos que esto (2x de una pantalla típica) se ve borroso: la foto se compone en vez de recortarse. */
  minMasterW: number;
  /** Anchos sugeridos (1x, 2x, 3x…); siempre dentro de `ART_WIDTHS`. */
  widths: number[];
  /** Si lleva versión con título, fecha y recinto. */
  titled: boolean;
  /** Dónde cae el punto focal dentro del recorte (0 a 1). */
  focus: { x: number; y: number };
  /** Lo mismo cuando lleva texto: la cara sube para dejar el pie libre. */
  titledFocus: { x: number; y: number };
  /** Si es mayor que 0, el recorte se cierra hasta que la cara ocupe esa fracción del ancho (icono). */
  faceFraction?: number;
  /** Lo mismo para la versión con título (el celular acerca el retrato: cara y torso llenan el tercio de arriba). */
  titledFaceFraction?: number;
  /** De qué lado va el texto en la versión con título. */
  textSide: 'bottom' | 'left';
  /** Foto de grupo en un cuadro angosto: se recorta a las personas principales a toda la altura, sin cortar a nadie. */
  groupCrop?: boolean;
};

export const VARIANTS: VariantSpec[] = [
  {
    name: 'icon',
    ratioLabel: '1:1',
    ratio: 1,
    nominalW: 768,
    minMasterW: 256,
    widths: [128, 256, 384, 768],
    titled: false,
    focus: { x: 0.5, y: 0.46 },
    titledFocus: { x: 0.5, y: 0.46 },
    faceFraction: 0.42,
    textSide: 'bottom',
  },
  {
    name: 'card',
    ratioLabel: '4:5',
    ratio: 4 / 5,
    nominalW: 1080,
    minMasterW: 640,
    widths: [320, 640, 960, 1080],
    titled: true,
    focus: { x: 0.5, y: 0.4 },
    titledFocus: { x: 0.5, y: 0.3 },
    textSide: 'bottom',
  },
  {
    name: 'poster',
    ratioLabel: '3:4',
    ratio: 3 / 4,
    nominalW: 1200,
    minMasterW: 720,
    widths: [360, 720, 1080, 1200],
    titled: true,
    focus: { x: 0.5, y: 0.4 },
    titledFocus: { x: 0.5, y: 0.3 },
    textSide: 'bottom',
  },
  {
    name: 'phone',
    ratioLabel: '9:19.5',
    ratio: 9 / 19.5,
    nominalW: 1170,
    minMasterW: 780,
    widths: [390, 780, 1170],
    titled: true,
    focus: { x: 0.5, y: 0.36 },
    titledFocus: { x: 0.5, y: 0.3 },
    faceFraction: 0.46,
    titledFaceFraction: 0.46,
    textSide: 'bottom',
    groupCrop: true,
  },
  {
    name: 'tablet',
    ratioLabel: '4:3',
    ratio: 4 / 3,
    nominalW: 1600,
    minMasterW: 1024,
    widths: [512, 1024, 1600],
    titled: false,
    focus: { x: 0.5, y: 0.38 },
    titledFocus: { x: 0.5, y: 0.38 },
    textSide: 'left',
  },
  {
    name: 'web',
    ratioLabel: '16:9',
    ratio: 16 / 9,
    nominalW: 1920,
    minMasterW: 1280,
    maxW: 3200,
    widths: [640, 1280, 1920, 2560],
    titled: true,
    focus: { x: 0.64, y: 0.38 },
    titledFocus: { x: 0.5, y: 0.4 },
    textSide: 'left',
  },
  {
    name: 'banner',
    ratioLabel: '12:5',
    ratio: 12 / 5,
    nominalW: 2400,
    minMasterW: 1440,
    widths: [960, 1920, 2400],
    titled: false,
    focus: { x: 0.68, y: 0.36 },
    titledFocus: { x: 0.68, y: 0.36 },
    textSide: 'left',
  },
];

/**
 * Cuánto se permite agrandar la foto respecto a sus píxeles reales antes de componerla en vez de recortarla: nada (Adam,
 * 25-12-2026: la portada se veía «toda pixeleada»). El archivo grande nunca pasa de los píxeles reales del recorte.
 */
export const MAX_UPSCALE = 1;
/** En una composición la foto se dibuja con esta ampliación máxima: se ve nítida. */
export const COMPOSE_UPSCALE = 1.15;

export function boxToRect(box: Box, size: { width: number; height: number }): Rect {
  return {
    left: box.x * size.width,
    top: box.y * size.height,
    width: box.w * size.width,
    height: box.h * size.height,
  };
}

export function intersects(a: Rect, b: Rect): boolean {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

/** Zona que no se debe tapar ni cortar: la cara con aire arriba (cabello) y a los lados. */
export function keepBox(focal: ArtFocal): Box | null {
  const face = focal.face;
  if (!face) {
    // Sin cara (un logo, el ícono del arte de respaldo): si el sujeto es chico, ese es el que no se tapa.
    const subject = focal.subject;
    return subject && subject.w * subject.h <= 0.35 ? subject : null;
  }
  const x = Math.max(0, face.x - 0.3 * face.w);
  const y = Math.max(0, face.y - 0.4 * face.h);
  const r = Math.min(1, face.x + face.w * 1.3);
  const b = Math.min(1, face.y + face.h * 1.15);
  return { x, y, w: r - x, h: b - y };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Cabezas de todos los que salen (la del protagonista si es el único). */
export function headsOf(focal: ArtFocal): Box[] {
  if (focal.faces && focal.faces.length >= 2) return focal.faces;
  return focal.face ? [focal.face] : [];
}

/**
 * ¿Es foto de grupo? Dos o más cabezas de tamaño parecido y a la misma altura (una persona al fondo, más chica
 * o mucho más abajo que el protagonista, no vuelve «de grupo» un retrato).
 */
export function isGroupShot(focal: ArtFocal): boolean {
  const heads = headsOf(focal);
  if (heads.length < 2) return false;
  const widest = heads.reduce((a, b) => (b.w > a.w ? b : a));
  // Gente en la misma fila: alguien mucho más abajo (el público, un músico de fondo, una cabeza que la IA «ve» en un
  // arreglo de flores) no vuelve «de grupo» un retrato. La fila se mide en cabezas: los centros a menos de 0.8 del alto
  // de la cabeza (y nunca más de 0.16 del alto de la foto).
  const rowY = widest.y + widest.h / 2;
  return (
    heads.filter(
      (h) =>
        h.w >= widest.w * 0.6 &&
        Math.abs(h.y + h.h / 2 - rowY) <= Math.min(0.16, 0.8 * Math.max(h.h, widest.h))
    ).length >= 2
  );
}

/** El protagonista es la cabeza de la lista más cercana a su caja (la IA no repite las cajas al número). */
function mainHeadIndex(rects: Rect[], mainRect: Rect | null): number {
  if (!mainRect) return -1;
  let idx = -1;
  let nearest = Infinity;
  rects.forEach((r, i) => {
    const d = Math.hypot(
      r.left + r.width / 2 - (mainRect.left + mainRect.width / 2),
      r.top + r.height / 2 - (mainRect.top + mainRect.height / 2)
    );
    if (d < nearest) {
      nearest = d;
      idx = i;
    }
  });
  return idx;
}

/**
 * Recorte de ícono para una foto de grupo: dos caras completas (el protagonista y quien está a su lado, del lado
 * hacia donde mira si se sabe), con aire alrededor y sin dejar a nadie más a medias en el borde. Devuelve null si
 * no es foto de grupo.
 */
export function planPairCrop(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number
): Rect | null {
  const heads = headsOf(focal);
  if (!isGroupShot(focal) || heads.length < 2) return null;
  const rects = heads.map((h) => boxToRect(h, src));
  const mainRect = focal.face ? boxToRect(focal.face, src) : null;
  const mainIdx = Math.max(0, mainHeadIndex(rects, mainRect));
  const main = rects[mainIdx];
  const mid = (r: Rect) => r.left + r.width / 2;
  const others = rects.map((r, i) => ({ r, i })).filter((o) => o.i !== mainIdx);
  const towards =
    focal.gaze === 'left'
      ? others.filter((o) => mid(o.r) < mid(main))
      : focal.gaze === 'right'
        ? others.filter((o) => mid(o.r) > mid(main))
        : [];
  const pool = towards.length ? towards : others;
  const mate = pool.reduce((a, b) =>
    Math.abs(mid(a.r) - mid(main)) <= Math.abs(mid(b.r) - mid(main)) ? a : b
  );
  const left = Math.min(main.left, mate.r.left);
  const right = Math.max(main.left + main.width, mate.r.left + mate.r.width);
  const top = Math.min(main.top, mate.r.top);
  const bottom = Math.max(main.top + main.height, mate.r.top + mate.r.height);
  const pad = src.width * 0.06;
  /** Mejor posición horizontal para una ventana de ese ancho y cuántas cabezas ajenas quedan a medias. */
  const attempt = (width: number) => {
    const height = Math.min(src.height, width / ratio);
    const w = height * ratio;
    const winTop = clamp(Math.round(top - height * 0.2), 0, src.height - Math.round(height));
    const lo = clamp(right + pad - w, 0, src.width - w);
    const hi = clamp(left - pad, 0, src.width - w);
    let bestX = clamp((left + right) / 2 - w / 2, 0, src.width - w);
    let bestScore = -Infinity;
    let bestCuts = Infinity;
    const steps = 40;
    for (let k = 0; k <= steps; k++) {
      const x = lo <= hi ? lo + ((hi - lo) * k) / steps : bestX;
      let score = -Math.abs((left + right) / 2 - (x + w / 2)) / w;
      let cuts = 0;
      for (const o of others) {
        if (o.i === mate.i) continue;
        const r = o.r;
        if (r.top + r.height <= winTop || r.top >= winTop + height) continue;
        const overlaps = r.left + r.width + pad * 0.5 > x && r.left - pad * 0.5 < x + w;
        const inside = r.left - pad * 0.5 >= x && r.left + r.width + pad * 0.5 <= x + w;
        if (overlaps && !inside) {
          cuts++;
          score -= 4;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestCuts = cuts;
      }
    }
    return {
      rect: {
        left: Math.round(bestX),
        top: winTop,
        width: Math.round(w),
        height: Math.round(height),
      },
      cuts: bestCuts,
    };
  };
  // Lo más cerrado que deje a nadie más a medias: se prueba cada vez más ancho hasta que quepa la pareja con aire
  // sin cortar a otra cabeza (si no hay manera, la última, que es la más ancha).
  const base = Math.max((bottom - top) * 2.6 * ratio, src.width * 0.2);
  const widths = [1.5, 1.8, 2.2, 2.7].map((f) =>
    Math.min(src.width, Math.max((right - left) * f, base))
  );
  let chosen = attempt(widths[0]);
  for (const w of widths) {
    chosen = attempt(w);
    if (chosen.cuts === 0) break;
  }
  if (chosen.rect.width > src.width) return null;
  return chosen.rect;
}

/**
 * Recorte de una foto de grupo: la ventana más grande con la proporción `ratio`, puesta donde queden completas
 * la cabeza del protagonista y las de quienes están a su lado, sin dejar a nadie cortado por el borde.
 * Una cabeza o está entera adentro o está entera afuera. Solo mueve la ventana a lo ancho; arriba y abajo
 * sigue lo que haría `planCover`.
 */
export function planGroupCover(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number,
  focus: { x: number; y: number },
  options: { text?: Box | null; faceFraction?: number } = {}
): Rect {
  const base = planCover(src, focal, ratio, focus, options);
  const heads = headsOf(focal);
  if (!isGroupShot(focal) || base.width >= src.width - 2) return base;
  const main = focal.face;
  const rects = heads.map((h) => boxToRect(h, src));
  const mainRect = main ? boxToRect(main, src) : null;
  const mainIdx = mainHeadIndex(rects, mainRect);
  // La IA ubica cada cabeza con un error de hasta ~0.04 del ancho de la foto (~0.07 sin regla): cada caja se
  // agranda con una holgura y se busca la ventana donde ninguna cabeza agrandada queda a medias en el borde.
  // Se empieza con la holgura grande y, si la geometría no deja (ventana angosta y gente pegada, como en el
  // celular), se baja la holgura hasta que sí o hasta usar la caja tal cual. Siempre debe quedar adentro el
  // protagonista.
  const scan = (pad: number, frame: Rect) => {
    let best = frame;
    let bestScore = -Infinity;
    let bestCut = Infinity;
    let hasMain = false;
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const left = Math.round(((src.width - frame.width) * i) / steps);
      const win: Rect = { ...frame, left };
      let score = 0;
      let cut = 0;
      let main = false;
      let insideSpan: [number, number] | null = null;
      rects.forEach((r, idx) => {
        const x0 = r.left - pad;
        const x1 = r.left + r.width + pad;
        const overlaps = x1 > win.left && x0 < win.left + win.width;
        const inside = x0 >= win.left && x1 <= win.left + win.width;
        const insideY = r.top >= win.top && r.top + r.height <= win.top + win.height;
        const isMain = idx === mainIdx;
        const dist = mainRect
          ? Math.abs(r.left + r.width / 2 - (mainRect.left + mainRect.width / 2))
          : 0;
        const weight = isMain ? 6 : 1.5 / (1 + dist / (frame.width * 0.5));
        if (inside && insideY) {
          score += weight;
          if (isMain) main = true;
          insideSpan = insideSpan
            ? [Math.min(insideSpan[0], r.left), Math.max(insideSpan[1], r.left + r.width)]
            : [r.left, r.left + r.width];
        } else if (overlaps) {
          score -= weight * 4;
          cut++;
        }
      });
      // A igualdad, el grupo que queda adentro va al centro de la ventana.
      if (insideSpan) {
        const mid = (insideSpan[0] + insideSpan[1]) / 2;
        score -= (Math.abs(mid - (win.left + win.width / 2)) / win.width) * 0.8;
      }
      if (score > bestScore) {
        bestScore = score;
        best = win;
        bestCut = cut;
        hasMain = main;
      }
    }
    return { win: best, cut: bestCut, main: hasMain };
  };
  const pads = [0.07, 0.045, 0.02, 0].map((f) => Math.round(src.width * f));
  /** Distancia del borde de la ventana a la cabeza de afuera más cercana (la caja de la IA puede quedarse corta). */
  const clearance = (win: Rect) => {
    let gap = Infinity;
    for (const r of rects) {
      if (r.top + r.height <= win.top || r.top >= win.top + win.height) continue;
      const g = Math.max(win.left - (r.left + r.width), r.left - (win.left + win.width));
      if (g >= 0) gap = Math.min(gap, g);
    }
    return gap;
  };
  const plan = (frame: Rect) => {
    let chosen = scan(pads[pads.length - 1], frame);
    for (const pad of pads) {
      const attempt = scan(pad, frame);
      if (attempt.cut === 0 && (attempt.main || !mainRect)) {
        chosen = attempt;
        break;
      }
    }
    return chosen;
  };
  // Si la ventana a toda su medida deja a alguien de afuera casi pegado al borde (puede asomar media cara si la IA
  // lo ubicó un poco corrido), se acerca un poco: ventana más chica, mismo arriba, y se queda la primera que da aire.
  const wanted = src.width * 0.03;
  let result = plan(base);
  let resultGap = result.cut === 0 ? clearance(result.win) : -1;
  if (resultGap < wanted && mainRect) {
    for (const zoom of [0.93, 0.86, 0.8]) {
      const frame: Rect = {
        ...base,
        width: Math.round(base.width * zoom),
        height: Math.round(base.height * zoom),
      };
      const attempt = plan(frame);
      if (attempt.cut !== 0 || !attempt.main) continue;
      const gap = clearance(attempt.win);
      if (gap > resultGap) {
        result = attempt;
        resultGap = gap;
      }
      if (gap >= wanted) break;
    }
  }
  return result.win;
}

/**
 * Recorte de la foto (en píxeles de la foto) con la proporción `ratio`, lo más grande posible, con el
 * punto focal en `focus` y la zona de la cara completa dentro.
 */
export function planCover(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number,
  focus: { x: number; y: number },
  options: { faceFraction?: number; text?: Box | null; minWidth?: number } = {}
): Rect {
  let cw: number;
  let ch: number;
  if (src.width / src.height > ratio) {
    ch = src.height;
    cw = ch * ratio;
  } else {
    cw = src.width;
    ch = cw / ratio;
  }
  if (options.faceFraction && focal.face) {
    const want = (focal.face.w * src.width) / options.faceFraction;
    // El acercamiento a la cara nunca deja la ventana con menos píxeles que el archivo que va a salir de ella.
    cw = clamp(want, Math.max(cw * 0.3, Math.min(options.minWidth ?? 0, cw)), cw);
    ch = cw / ratio;
  }
  const fx = focal.x * src.width;
  const fy = focal.y * src.height;
  let left = fx - focus.x * cw;
  let top = fy - focus.y * ch;

  const keep = keepBox(focal);
  if (keep) {
    const k = boxToRect(keep, src);
    // Si la zona de la cara cabe en el recorte, se obliga a quedar dentro.
    if (k.width <= cw) left = clamp(left, k.left + k.width - cw, k.left);
    if (k.height <= ch) top = clamp(top, k.top + k.height - ch, k.top);
  }
  left = clamp(left, 0, Math.max(0, src.width - cw));
  top = clamp(top, 0, Math.max(0, src.height - ch));
  if (options.text) {
    ({ left, top } = avoidCuttingText(
      src,
      { left, top, width: cw, height: ch },
      options.text,
      keep
    ));
  }
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.min(Math.round(cw), src.width - Math.round(left)),
    height: Math.min(Math.round(ch), src.height - Math.round(top)),
  };
}

/** Margen de la cara hacia el lado contrario al que mira (fracción del ancho de la ventana). */
export const GAZE_FAR_MARGIN = 0.12;

/**
 * Ícono con un protagonista: su cabeza ocupa entre 40 y 60 % del alto de la ventana (más chica es medio cuerpo con
 * la cara perdida; más grande, un acercamiento sin aire). El tamaño se saca de la cabeza, nunca de la zona de
 * cuidado ni del aire que pide la mirada: esos solo mueven la ventana. Si la foto no alcanza (pocos píxeles de
 * alto en la cabeza o ventana ya del ancho de la foto), la ventana más grande que da la foto.
 */
export const ICON_HEAD_MIN = 0.4;
export const ICON_HEAD_MAX = 0.6;

/** Fracción del alto de la ventana que ocupa la cabeza del protagonista (0 si no hay cara). */
export function iconHeadFraction(
  src: { width: number; height: number },
  focal: ArtFocal,
  win: { width: number; height: number }
): number {
  return focal.face ? (focal.face.h * src.height) / win.height : 0;
}

/**
 * Ícono de una persona que mira hacia un lado (en coordenadas de la imagen): se le deja aire hacia donde mira, lo
 * que su cuerpo extiende de ese lado (micrófono, mano, instrumento: hasta 1.5 caras, mínimo 0.9) y del otro lado
 * un margen de 12 % de la ventana. La cara siempre entera. Si no hay mirada fiable, es el recorte centrado de
 * `planCover`.
 */
export function planGazeCover(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number,
  focus: { x: number; y: number },
  options: { faceFraction?: number; text?: Box | null } = {}
): Rect {
  const maxWidth = Math.min(src.width, src.height * ratio);
  // Tamaño por la cabeza: 40 a 60 % del alto de la ventana.
  const byHead = (cw: number): number => {
    if (!focal.face) return cw;
    const headPx = focal.face.h * src.height;
    return Math.min(
      maxWidth,
      clamp(cw, (headPx * ratio) / ICON_HEAD_MAX, (headPx * ratio) / ICON_HEAD_MIN)
    );
  };
  const faceFractionFor = (cw: number) => ((focal.face?.w ?? 0) * src.width) / cw;
  let base = planCover(src, focal, ratio, focus, options);
  if (focal.face) {
    const sized = byHead(base.width);
    if (Math.abs(sized - base.width) > 1) {
      base = planCover(src, focal, ratio, focus, {
        ...options,
        faceFraction: faceFractionFor(sized),
      });
    }
  }
  if (!focal.face || (focal.gaze !== 'left' && focal.gaze !== 'right')) return base;
  const dir = focal.gaze === 'left' ? -1 : 1;
  // La caja de la IA suele quedarse corta (pelo y orejas): se usa la zona de cuidado, que le da aire alrededor.
  const zone = boxToRect(keepBox(focal) ?? focal.face, src);
  // Una cabeza de perfil o de tres cuartos se extiende hacia donde mira (nariz, cabello, oreja) más de lo que
  // suele marcar la IA: la zona de cuidado crece de ese lado.
  const grow = zone.width * 0.35;
  const face: Rect =
    dir < 0
      ? {
          ...zone,
          left: Math.max(0, zone.left - grow),
          width: zone.width + Math.min(grow, zone.left),
        }
      : { ...zone, width: zone.width + Math.min(grow, src.width - zone.left - zone.width) };
  const subject = focal.subject ? boxToRect(focal.subject, src) : null;
  const extent = subject
    ? dir < 0
      ? face.left - subject.left
      : subject.left + subject.width - (face.left + face.width)
    : 0;
  const reach = clamp(extent, face.width * 0.9, face.width * 1.5);
  // Ancho que necesita la ventana: aire + cara, con el margen del otro lado en 12 %.
  const needed = (reach + face.width) / (1 - GAZE_FAR_MARGIN);
  // El aire que pide la mirada solo agranda la ventana hasta el 40 % de cabeza; más allá, la ventana se queda
  // y el aire se reparte dentro de ella.
  const wanted = byHead(Math.min(maxWidth, Math.max(base.width, needed)));
  const framed =
    Math.abs(wanted - base.width) > 1
      ? planCover(src, focal, ratio, focus, {
          ...options,
          // planCover mide el ancho de la ventana contra la caja de la IA, no contra la zona de cuidado.
          faceFraction: faceFractionFor(wanted),
        })
      : base;
  const cw = framed.width;
  const far = GAZE_FAR_MARGIN * cw;
  const air = Math.min(reach, cw - face.width - far);
  const faceStart = face.left;
  const faceEnd = face.left + face.width;
  // Posiciones posibles: aire hacia donde mira y margen del otro lado. Se queda la del centro del intervalo.
  const lo = dir < 0 ? faceEnd + far - cw : faceEnd + air - cw;
  const hi = dir < 0 ? faceStart - air : faceStart - far;
  const left = clamp(lo <= hi ? (lo + hi) / 2 : (lo + hi) / 2, 0, Math.max(0, src.width - cw));
  return { ...framed, left: Math.round(left) };
}

/**
 * Ventana del ícono. Un protagonista: `planGazeCover` (cabeza entre 40 y 60 % del alto). Un grupo (cabezas en la
 * misma fila): la pareja más cerrada con dos caras completas.
 */
export function planIconCover(
  src: { width: number; height: number },
  focal: ArtFocal,
  ratio: number,
  focus: { x: number; y: number },
  options: {
    faceFraction?: number;
    groupFaceFraction?: number;
    text?: Box | null;
    group?: boolean;
  } = {}
): Rect {
  if (options.group) {
    const pair = planPairCrop(src, focal, ratio);
    if (pair) return pair;
    return planGroupCover(src, focal, ratio, focus, {
      text: options.text,
      faceFraction: options.groupFaceFraction,
    });
  }
  return planGazeCover(src, focal, ratio, focus, {
    faceFraction: options.faceFraction,
    text: options.text,
  });
}

/**
 * Las letras que ya trae la imagen no se cortan: o entran completas en el recorte o quedan completamente
 * fuera. Se prueba mover el recorte para incluirlas y, si no se puede, para excluirlas, sin perder la cara.
 */
function avoidCuttingText(
  src: { width: number; height: number },
  crop: Rect,
  text: Box,
  keep: Box | null
): { left: number; top: number } {
  const t = boxToRect(text, src);
  const k = keep ? boxToRect(keep, src) : null;
  const inside = (r: Rect, c: Rect) =>
    r.left >= c.left - 2 &&
    r.top >= c.top - 2 &&
    r.left + r.width <= c.left + c.width + 2 &&
    r.top + r.height <= c.top + c.height + 2;
  let holdsKeep = (c: Rect) => !k || inside(k, c);
  const bounded = (c: Rect): Rect => ({
    ...c,
    left: clamp(c.left, 0, Math.max(0, src.width - c.width)),
    top: clamp(c.top, 0, Math.max(0, src.height - c.height)),
  });
  const ok = (c: Rect) => (inside(t, c) || !intersects(t, c)) && holdsKeep(c);
  if (ok(crop)) return { left: crop.left, top: crop.top };

  const candidates: Rect[] = [];
  // Incluir: mover el recorte hasta que abarque las letras.
  if (t.width <= crop.width && t.height <= crop.height) {
    candidates.push(
      bounded({ ...crop, left: t.left + t.width - crop.width }),
      bounded({ ...crop, left: t.left }),
      bounded({ ...crop, top: t.top }),
      bounded({ ...crop, top: t.top + t.height - crop.height }),
      bounded({
        ...crop,
        left: t.left + (t.width - crop.width) / 2,
        top: t.top + (t.height - crop.height) / 2,
      })
    );
    // Se mueve solo en el eje que hace falta (el otro se conserva).
    candidates.unshift(
      bounded({
        ...crop,
        left: clamp(crop.left, t.left + t.width - crop.width, t.left),
        top: clamp(crop.top, t.top + t.height - crop.height, t.top),
      })
    );
  }
  // Excluir: el recorte empieza donde terminan las letras o termina donde empiezan.
  candidates.push(
    bounded({ ...crop, top: t.top + t.height }),
    bounded({ ...crop, top: t.top - crop.height }),
    bounded({ ...crop, left: t.left + t.width }),
    bounded({ ...crop, left: t.left - crop.width })
  );
  let best = candidates.find(ok);
  if (!best && k) {
    // Sin poder cuidar el aire alrededor de la cabeza y las letras a la vez, manda que ninguna letra quede
    // a medias y que la cara quede completa (sin el margen extra).
    const tight: Rect = {
      left: k.left + k.width * 0.12,
      top: k.top + k.height * 0.3,
      width: k.width * 0.76,
      height: k.height * 0.7,
    };
    holdsKeep = (c: Rect) => inside(tight, c);
    best = candidates.find(ok);
  }
  return best ? { left: best.left, top: best.top } : { left: crop.left, top: crop.top };
}

/** ¿El recorte deja una letra a medias? Si sí, no sirve y la imagen se compone entera. */
export function cutsText(
  src: { width: number; height: number },
  crop: Rect,
  text: Box | null | undefined
): boolean {
  if (!text) return false;
  const t = boxToRect(text, src);
  const inside =
    t.left >= crop.left - 2 &&
    t.top >= crop.top - 2 &&
    t.left + t.width <= crop.left + crop.width + 2 &&
    t.top + t.height <= crop.top + crop.height + 2;
  return intersects(t, crop) && !inside;
}

export type ModePlan =
  | { mode: 'recorte'; width: number; height: number }
  | { mode: 'compuesto'; width: number; height: number };

/**
 * ¿La foto da para llenar el cuadro? Con 1.35 veces de ampliación como máximo, sí; si no, el cuadro se
 * compone con la foto nítida sobre su propio fondo (nunca se estira una foto chica a pantalla completa).
 */
export function planMode(
  src: { width: number; height: number },
  cover: Rect,
  spec: VariantSpec,
  options: { cutsText?: boolean } = {}
): ModePlan {
  const masterW = Math.min(spec.maxW ?? spec.nominalW, Math.floor(cover.width * MAX_UPSCALE));
  if (masterW >= spec.minMasterW && !options.cutsText) {
    const width = Math.max(masterW, spec.minMasterW);
    return { mode: 'recorte', width, height: Math.round(width / spec.ratio) };
  }
  // Compuesto: la foto cabe sin pasar de 1.15x, así que el cuadro no puede ser más grande que ella.
  const srcRatio = src.width / src.height;
  const fitsWidth = srcRatio >= spec.ratio; // la foto es más ancha que el cuadro: manda el ancho
  const limit = fitsWidth ? src.width * COMPOSE_UPSCALE : src.height * COMPOSE_UPSCALE * spec.ratio;
  const width = Math.round(clamp(limit, spec.minMasterW, spec.nominalW));
  return { mode: 'compuesto', width, height: Math.round(width / spec.ratio) };
}

/** Anchos de la lista del formato que no pasan del tamaño real del archivo grande. */
export function usableWidths(spec: VariantSpec, masterWidth: number): number[] {
  const list = spec.widths.filter((w) => w <= masterWidth);
  return list.length ? list : [masterWidth];
}
