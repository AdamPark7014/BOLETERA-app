/**
 * Pintado en canvas 2D del mapa de butacas.
 *
 * Decisiones de rendimiento (el porqué, que el código no dice solo):
 *
 * · Dos canvas apilados. El de secciones sólo se repinta cuando cambia la
 *   transformación o un filtro; el de butacas se repinta además con cada delta
 *   del SSE. Separarlos evita reconstruir ~30 polígonos + texto en cada cambio
 *   de estado de una butaca suelta.
 * · Un `Path2D` por color. `fillStyle` es el cambio de estado más caro del
 *   contexto 2D; agrupando, 45.000 butacas caben en 4-6 `fill()`.
 * · Proyección manual (`x * scale + tx`) en vez de `ctx.scale()`. Así los
 *   grosores de línea y el tamaño de fuente van en píxeles CSS reales y no hay
 *   que dividir por la escala en cada trazo.
 * · `devicePixelRatio` con techo de 2: un móvil con DPR 3 y un canvas a pantalla
 *   completa serían ~2,2× más píxeles que a DPR 2, sin diferencia perceptible.
 */

import { cortesDe, renglonesCaben } from '@/lib/tienda/rotulo';
import type { SeatGrid } from './spatial-index';
import { forEachSeatInRect } from './spatial-index';
import { LADO_LUGAR, type LugaresDeZona } from './lugares-zona';
import type { SectionShape } from './section-shapes';
import type { RenderSeat, SeatStatus, ViewTransform } from './types';

/** Techo de densidad: por encima de 2 sólo se gasta memoria y fill-rate. */
export const MAX_DPR = 2;

export type CanvasSize = { width: number; height: number; dpr: number };

/**
 * Ajusta el buffer del canvas al tamaño CSS y deja el contexto en píxeles CSS.
 * Devuelve null si el navegador no da contexto 2D (el visor cae al selector
 * accesible, que no depende del canvas).
 */
export function prepareCanvas(
  canvas: HTMLCanvasElement,
  size: CanvasSize
): CanvasRenderingContext2D | null {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;
  const bw = Math.max(1, Math.round(size.width * size.dpr));
  const bh = Math.max(1, Math.round(size.height * size.dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  canvas.style.width = `${size.width}px`;
  canvas.style.height = `${size.height}px`;
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  return ctx;
}

export function resolveDpr(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(window.devicePixelRatio || 1, MAX_DPR);
}

// ---------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------

/**
 * Acepta `#rgb`, `#rrggbb` y `rgb(r,g,b)`: los heat del motor de venue
 * (`priceHeatColor`, `sightlineHeatColor`) devuelven la forma `rgb(...)`.
 */
function parseColor(color: string): [number, number, number] | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const raw = hex[1];
    if (raw.length === 3) {
      return [
        parseInt(raw[0] + raw[0], 16),
        parseInt(raw[1] + raw[1], 16),
        parseInt(raw[2] + raw[2], 16),
      ];
    }
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

/** Mezcla dos colores hex. `t=0` → a, `t=1` → b. */
export function mixColor(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return a;
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * k);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * k);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

export function withAlpha(color: string, alpha: number): string {
  const c = parseColor(color);
  if (!c) return color;
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

/** Negro o blanco, el que más contrasta con ese relleno. */
export function tintaSobre(relleno: string): '#0b0b0e' | '#ffffff' {
  const c = parseColor(relleno);
  if (!c) return '#ffffff';
  const [r, g, b] = c.map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0b0b0e' : '#ffffff';
}

// ---------------------------------------------------------------------------
// Capa de secciones (zoom bajo = esto ES el mapa)
// ---------------------------------------------------------------------------

export type SectionPaint = {
  shape: SectionShape;
  /** Relleno agregado ya calculado (color de zona teñido por ocupación). */
  fill: string;
  outline: string;
  dimmed: boolean;
  /** Nombre corto para la etiqueta. */
  title: string;
  /** Segunda línea: «312 libres», «Agotada»… */
  subtitle: string;
  /** Patrón diagonal además del color: daltonismo (WCAG 1.4.1). */
  hatched: boolean;
  /** Zona sin butaca numerada: un cuadrito por lugar de su cupo. */
  lugares?: LugaresDeZona;
};

let hatchPattern: CanvasPattern | null = null;

function getHatch(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (hatchPattern) return hatchPattern;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 8;
  tile.height = 8;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.strokeStyle = 'rgba(9,9,11,0.55)';
  tctx.lineWidth = 2;
  tctx.beginPath();
  tctx.moveTo(-2, 10);
  tctx.lineTo(10, -2);
  tctx.moveTo(2, 14);
  tctx.lineTo(14, 2);
  tctx.stroke();
  hatchPattern = ctx.createPattern(tile, 'repeat');
  return hatchPattern;
}

/**
 * El rectángulo de una zona suele pasar por el centro de su primera y última fila: las butacas salían mordiendo el
 * borde. Solo se abre a lo alto (a los lados ya van las letras de fila) y solo si es un rectángulo derecho.
 */
export function conHolgura(
  pts: readonly (readonly [number, number])[],
  aire: number
): readonly (readonly [number, number])[] {
  if (pts.length !== 4) return pts;
  const ys = [...new Set(pts.map((p) => p[1]))];
  const xs = new Set(pts.map((p) => p[0]));
  if (ys.length !== 2 || xs.size !== 2) return pts;
  const arriba = Math.min(...ys);
  return pts.map(([x, y]) => [x, y === arriba ? y - aire : y + aire] as const);
}

export function drawSectionLayer(
  ctx: CanvasRenderingContext2D,
  size: CanvasSize,
  view: ViewTransform,
  paints: readonly SectionPaint[],
  opts: {
    showLabels: boolean;
    faded: boolean;
    /** Opacidad de la mancha de zona cuando hay butacas encima (0.22 por omisión). */
    fadedAlpha?: number;
    /** Qué fracción de la opacidad conserva una zona apagada (0.3 por omisión). */
    dimFactor?: number;
    /** Tienda en grande: el nombre va impreso sobre su zona, sin placa negra. */
    rotuloImpreso?: boolean;
    /** Aire, en unidades del plano, que se le da arriba y abajo a una zona rectangular para no morder sus butacas. */
    holgura?: number;
  }
): void {
  ctx.clearRect(0, 0, size.width, size.height);
  const { scale, tx, ty } = view;
  // Con las butacas dibujadas encima, la mancha de zona pasa a ser contexto:
  // baja la opacidad para que no compita con el estado de cada asiento.
  const baseAlpha = opts.faded ? (opts.fadedAlpha ?? 0.22) : 0.92;
  const dimFactor = opts.dimFactor ?? 0.3;

  for (const paint of paints) {
    const pts = opts.holgura ? conHolgura(paint.shape.points, opts.holgura) : paint.shape.points;
    if (pts.length < 3) continue;
    const bandas = paint.shape.bandas;
    if (bandas) {
      const trazo = new Path2D();
      const entera = opts.faded ? undefined : bandas.contorno;
      if (entera) {
        entera.forEach(([x, y], i) =>
          i
            ? trazo.lineTo(x * scale + tx, y * scale + ty)
            : trazo.moveTo(x * scale + tx, y * scale + ty)
        );
        trazo.closePath();
      }
      for (const linea of entera ? [] : bandas.lineas) {
        const [x0, y0] = linea[0]!;
        trazo.moveTo(x0 * scale + tx, y0 * scale + ty);
        if (linea.length === 1) trazo.lineTo(x0 * scale + tx + 0.01, y0 * scale + ty);
        for (let i = 1; i < linea.length; i++) {
          trazo.lineTo(linea[i]![0] * scale + tx, linea[i]![1] * scale + ty);
        }
      }
      const grueso = bandas.ancho * scale;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Zona elegida: un filo claro alrededor de la banda.
      if (paint.outline !== '#000000' && !opts.faded) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paint.outline;
        ctx.lineWidth = grueso + 3;
        ctx.stroke(trazo);
      }
      // Con la zona de una pieza el color va opaco: relleno y filo se enciman y con transparencia se vería el doble.
      const alfa = paint.dimmed ? baseAlpha * dimFactor : baseAlpha;
      ctx.globalAlpha = entera && !paint.dimmed ? 1 : alfa;
      ctx.strokeStyle = paint.fill;
      ctx.lineWidth = grueso;
      ctx.stroke(trazo);
      if (entera) {
        ctx.fillStyle = paint.fill;
        ctx.fill(trazo);
      }
      const trama = paint.hatched && !opts.faded ? getHatch(ctx) : null;
      if (trama) {
        ctx.strokeStyle = trama;
        ctx.stroke(trazo);
        if (entera) {
          ctx.fillStyle = trama;
          ctx.fill(trazo);
        }
      }
      ctx.restore();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * scale + tx, pts[0][1] * scale + ty);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] * scale + tx, pts[i][1] * scale + ty);
    }
    ctx.closePath();

    ctx.globalAlpha = paint.dimmed ? baseAlpha * dimFactor : baseAlpha;
    ctx.fillStyle = paint.fill;
    ctx.fill();

    if (paint.hatched && !opts.faded) {
      const pattern = getHatch(ctx);
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fill();
      }
    }

    // Un cuadrito por lugar, en cuanto se alcanzan a distinguir. Son dibujo: la zona se compra por cantidad, no por lugar.
    const paso = (paint.lugares?.paso ?? 0) * scale;
    if (paint.lugares && paso >= 1.7) {
      const renglones = new Path2D();
      for (const linea of paint.lugares.lineas)
        linea.forEach(([x, y], i) =>
          i
            ? renglones.lineTo(x * scale + tx, y * scale + ty)
            : renglones.moveTo(x * scale + tx, y * scale + ty)
        );
      ctx.save();
      ctx.globalAlpha = paint.dimmed ? 0.12 : 0.36;
      ctx.strokeStyle = '#0b0b0e';
      ctx.lineCap = 'butt';
      ctx.lineWidth = paso * LADO_LUGAR;
      ctx.setLineDash([paso * LADO_LUGAR, paso * (1 - LADO_LUGAR)]);
      ctx.stroke(renglones);
      ctx.restore();
      ctx.beginPath();
      pts.forEach(([x, y], i) =>
        i ? ctx.lineTo(x * scale + tx, y * scale + ty) : ctx.moveTo(x * scale + tx, y * scale + ty)
      );
      ctx.closePath();
    }

    ctx.globalAlpha = paint.dimmed ? 0.25 : 1;
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = paint.outline;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (!opts.showLabels) return;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const TITLE_FONT = '600 12px Geist, Roboto, system-ui, -apple-system, "Segoe UI", sans-serif';
  const SUB_FONT = '500 10px Geist, Roboto, system-ui, -apple-system, "Segoe UI", sans-serif';
  // Etiquetas legibles a cualquier escala: se recortan al ancho de su zona,
  // pierden el subtítulo si no caben, nunca se salen del lienzo y no se
  // encimar unas con otras (gana la zona más grande).
  const drawn: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const order = paints
    .filter((p) => !p.dimmed && p.shape.points.length >= 3)
    .map((p) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y] of p.shape.points) {
        const sx = x * scale + tx;
        const sy = y * scale + ty;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
      // Área real del polígono (en pantalla): en una sección en diagonal la caja envolvente es mucho más ancha
      // que la sección, y el rótulo con precio se salía encima de las vecinas.
      let area = 0;
      const pts = p.shape.points;
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[(i + 1) % pts.length]!;
        area += x0 * y1 - x1 * y0;
      }
      area = (Math.abs(area) / 2) * scale * scale;
      return { paint: p, w: maxX - minX, h: maxY - minY, area };
    })
    .sort((a, b) => b.w * b.h - a.w * a.h);

  for (const { paint, w, h, area } of order) {
    if (opts.rotuloImpreso ? w < 18 || h < 12 : w < 28 || h < 14) continue;
    const [centroX, centroY] = paint.lugares?.rotulo ?? paint.shape.centroid;
    let cx = centroX * scale + tx;
    let cy = centroY * scale + ty;
    if (cx < -120 || cy < -60 || cx > size.width + 120 || cy > size.height + 60) continue;

    const room = Math.max(w * 1.1, 56);
    ctx.font = TITLE_FONT;
    // Nunca se corta un nombre con puntos: si no cabe a este acercamiento, aparece al acercar.
    const title = paint.title;
    const titleWidth = ctx.measureText(title).width;
    const impreso = opts.rotuloImpreso && !paint.hatched;
    // Las letras impresas no llevan placa: fuera de su sección, en tinta negra, se perdían sobre el fondo.
    const figura = impreso
      ? paint.shape.points.map(([x, y]) => [x * scale + tx, y * scale + ty] as const)
      : null;
    const cabeEntero =
      !figura || title.length <= 4 || renglonesCaben([titleWidth], cx, cy, 13, figura);
    if (figura && !cabeEntero) {
      const renglones = cortesDe(title).find((r) =>
        renglonesCaben(
          r.map((t) => ctx.measureText(t).width),
          cx,
          cy,
          13,
          figura
        )
      );
      if (!renglones) continue;
      ctx.font = TITLE_FONT.replace('600', '700');
      if (paint.lugares) {
        const ancho = Math.max(...renglones.map((t) => ctx.measureText(t).width)) + 8;
        const alto = renglones.length * 13 + 4;
        ctx.fillStyle = paint.fill;
        ctx.fillRect(cx - ancho / 2, cy - alto / 2, ancho, alto);
      }
      ctx.fillStyle = tintaSobre(paint.fill);
      renglones.forEach((t, i) =>
        ctx.fillText(t, cx, cy + 0.5 + (i - (renglones.length - 1) / 2) * 13)
      );
      continue;
    }
    if (impreso ? titleWidth > w || titleWidth * 13 > area : titleWidth + 16 > room) continue;
    ctx.font = SUB_FONT;
    const subWidth = ctx.measureText(paint.subtitle).width;
    const withSub =
      (paint.lugares?.grosor ?? h / scale) * scale >= 34 &&
      subWidth + 16 <= Math.min(room, area / Math.max(h, 1));
    const boxW = Math.max(titleWidth, withSub ? subWidth : 0) + (impreso ? 4 : 16);
    const boxH = withSub ? 32 : impreso ? 14 : 20;

    cx = Math.min(Math.max(cx, boxW / 2 + 4), size.width - boxW / 2 - 4);
    cy = Math.min(Math.max(cy, boxH / 2 + 4), size.height - boxH / 2 - 4);
    const rect = { x0: cx - boxW / 2, y0: cy - boxH / 2, x1: cx + boxW / 2, y1: cy + boxH / 2 };
    if (drawn.some((r) => rect.x0 < r.x1 && rect.x1 > r.x0 && rect.y0 < r.y1 && rect.y1 > r.y0)) {
      continue;
    }
    drawn.push(rect);

    if (impreso) {
      const tinta = tintaSobre(paint.fill);
      // Un hueco liso entre los cuadritos, para que el nombre se lea.
      if (paint.lugares) {
        ctx.fillStyle = paint.fill;
        ctx.fillRect(rect.x0 - 3, rect.y0 - 1, boxW + 6, boxH + 2);
      }
      ctx.fillStyle = tinta;
      ctx.font = TITLE_FONT.replace('600', '700');
      ctx.fillText(title, cx, withSub ? cy - 7 : cy + 0.5);
      if (withSub) {
        ctx.font = SUB_FONT.replace('500 10px', '600 11px');
        ctx.fillText(paint.subtitle, cx, cy + 8);
      }
      continue;
    }

    // Placa opaca detrás del texto: sobre el relleno de zona el contraste no
    // llegaría a 4.5:1 en las zonas claras.
    ctx.fillStyle = 'rgba(9,9,11,0.82)';
    roundRect(ctx, rect.x0, rect.y0, boxW, boxH, 6);
    ctx.fill();

    ctx.fillStyle = '#fafafa';
    ctx.font = TITLE_FONT;
    ctx.fillText(title, cx, withSub ? cy - 6 : cy + 0.5);
    if (withSub) {
      ctx.fillStyle = 'rgba(250,250,250,0.72)';
      ctx.font = SUB_FONT;
      ctx.fillText(paint.subtitle, cx, cy + 8);
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// Capa de butacas
// ---------------------------------------------------------------------------

export type SeatLayerInput = {
  seats: readonly RenderSeat[];
  grid: SeatGrid;
  /** Estado efectivo (incluye la selección local, que no viene del API). */
  statusAt: (index: number) => SeatStatus;
  /** Fuera de filtro: se pinta apagada y no es seleccionable. */
  dimmedAt: (index: number) => boolean;
  /** Color de relleno; lo decide el visor (heat de precio, de vista, zona…). */
  fillAt: (index: number, status: SeatStatus, dimmed: boolean) => string;
  /** Lado mayor de la butaca en píxeles CSS. */
  seatPx: number;
  /** Butaca con foco de teclado o bajo el cursor. */
  focusedIndex: number;
  /** Butacas perdidas en un 409: laten en ámbar hasta que el usuario reacciona. */
  conflictIndexes: readonly number[];
  /** 0..1, fase del latido del conflicto. */
  conflictPhase: number;
  /** Filtro «solo lugares accesibles»: el resto se apaga. */
  accessibleOnly: boolean;
  showLabels: boolean;
  /** Letra de cada fila, en sus dos extremos (nunca un número sobre cada butaca). */
  rowEnds?: readonly RowEnd[];
  /** Color del aro de la butaca elegida; con él lleva además una palomita. Sin él, aro blanco. */
  aro?: string;
};

/** Punto, fuera de la fila, donde va su letra. */
export type RowEnd = {
  x: number;
  y: number;
  label: string;
  /** Butacas de la fila, de esta punta a la otra: con la punta fuera de la vista, la letra va en la orilla. */
  fila: readonly number[];
};

/** Separación de la letra a la orilla del lienzo cuando la punta de su fila queda fuera de la vista. */
const ORILLA_PX = 14;

/**
 * Extremos de cada fila (por sección y fila), un paso de butaca hacia afuera, para rotular la
 * fila como lo hacen Ticketmaster o SeatGeek: la letra a los lados y el número en el detalle.
 */
export function computeRowEnds(
  seats: readonly RenderSeat[],
  seatPitch: number,
  /** Pasos de butaca que debe haber hasta la zona vecina para poner la letra. */
  holgura = 1.8
): RowEnd[] {
  const rows = new Map<string, number[]>();
  seats.forEach((seat, i) => {
    if (!seat.row) return;
    const key = `${seat.sectionId}|${seat.row}`;
    let list = rows.get(key);
    if (!list) rows.set(key, (list = []));
    list.push(i);
  });
  // Rejilla simple para no rotular encima de otra sección (pasillos angostos) ni de otra letra.
  const cell = Math.max(1, seatPitch);
  const keyOf = (x: number, y: number) => `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
  const occupied = new Map<string, number[]>();
  seats.forEach((seat, i) => {
    const k = keyOf(seat.x, seat.y);
    const list = occupied.get(k);
    if (list) list.push(i);
    else occupied.set(k, [i]);
  });
  const crowded = (x: number, y: number, sectionId: string) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        for (const i of occupied.get(`${gx}:${gy}`) ?? []) {
          const other = seats[i];
          // Junto a un pasillo entre zonas la letra estorba: solo en las orillas libres.
          const near = Math.hypot(other.x - x, other.y - y) < seatPitch * holgura;
          if (near && other.sectionId !== sectionId) return true;
        }
      }
    }
    return false;
  };
  const ends: RowEnd[] = [];
  const placed = new Map<string, RowEnd[]>();
  for (const list of rows.values()) {
    if (list.length < 2) continue;
    const first = seats[list[0]];
    const label = first.row ?? '';
    for (const [endIdx, nextIdx] of [
      [list[0], list[1]],
      [list[list.length - 1], list[list.length - 2]],
    ]) {
      const end = seats[endIdx];
      const next = seats[nextIdx];
      const dx = end.x - next.x;
      const dy = end.y - next.y;
      const len = Math.hypot(dx, dy) || 1;
      const x = end.x + (dx / len) * seatPitch * 0.95;
      const y = end.y + (dy / len) * seatPitch * 0.95;
      if (crowded(x, y, first.sectionId)) continue;
      const k = keyOf(x, y);
      const nearLabel = (placed.get(k) ?? []).some(
        (p) => Math.hypot(p.x - x, p.y - y) < seatPitch * 0.6
      );
      if (nearLabel) continue;
      const point = { x, y, label, fila: endIdx === list[0] ? list : [...list].reverse() };
      ends.push(point);
      const bucket = placed.get(k);
      if (bucket) bucket.push(point);
      else placed.set(k, [point]);
    }
  }
  return ends;
}

/**
 * Pinta las butacas visibles. Devuelve cuántas dibujó (para telemetría/tests).
 *
 * El recorrido va por celdas de la rejilla, no por el array completo: con zoom
 * alto se tocan cientos de butacas en vez de 45.000.
 */
export function drawSeatLayer(
  ctx: CanvasRenderingContext2D,
  size: CanvasSize,
  view: ViewTransform,
  input: SeatLayerInput
): number {
  ctx.clearRect(0, 0, size.width, size.height);
  const { scale, tx, ty } = view;
  const { seats, grid, seatPx } = input;

  // Punto redondo con aire entre butacas (≈ 70 % del paso), como los líderes: el cuadro
  // girado del tamaño del paso se encimaba con el vecino.
  const w = seatPx * 0.8;
  const h = w;
  const hw = w / 2;
  const hh = h / 2;
  // Margen de un asiento para que no aparezcan/desaparezcan en el borde.
  const pad = (Math.max(w, h) + 6) / scale;
  const worldMinX = (0 - tx) / scale - pad;
  const worldMinY = (0 - ty) / scale - pad;
  const worldMaxX = (size.width - tx) / scale + pad;
  const worldMaxY = (size.height - ty) / scale + pad;

  // Un path por color; se rellenan todos al final.
  const circlePaths = new Map<string, Path2D>();
  const heldMarks = new Path2D();
  const soldMarks = new Path2D();
  const restrictedMarks = new Path2D();
  const selectedRings = new Path2D();
  const palomitas = new Path2D();
  const accessibleRings = new Path2D();

  // Las marcas de forma (aspa, diagonal, anillo) sólo son legibles a partir de
  // ~7 px; por debajo sólo añadirían ruido y coste.
  const showMarks = seatPx >= 7;
  let drawn = 0;

  forEachSeatInRect(grid, worldMinX, worldMinY, worldMaxX, worldMaxY, (i) => {
    const seat = seats[i];
    const sx = seat.x * scale + tx;
    const sy = seat.y * scale + ty;
    if (sx < -w || sy < -h || sx > size.width + w || sy > size.height + h) return;

    const status = input.statusAt(i);
    const dimmed = input.dimmedAt(i) || (input.accessibleOnly && !seat.accessible);
    const fill = input.fillAt(i, status, dimmed);
    drawn += 1;

    let path = circlePaths.get(fill);
    if (!path) circlePaths.set(fill, (path = new Path2D()));
    path.moveTo(sx + hw, sy);
    path.arc(sx, sy, hw, 0, Math.PI * 2);
    // Lugar accesible: anillo blanco además del color (WCAG 1.4.1, no solo color).
    if (seat.accessible && showMarks && !dimmed) {
      accessibleRings.moveTo(sx + hw + 1.5, sy);
      accessibleRings.arc(sx, sy, hw + 1.5, 0, Math.PI * 2);
    }

    if (!showMarks || dimmed) return;

    if (status === 'held') {
      // Diagonal = apartada.
      heldMarks.moveTo(sx - hw * 0.6, sy + hh * 0.6);
      heldMarks.lineTo(sx + hw * 0.6, sy - hh * 0.6);
    } else if (status === 'sold' || status === 'blocked') {
      // Aspa = no disponible.
      soldMarks.moveTo(sx - hw * 0.55, sy - hh * 0.55);
      soldMarks.lineTo(sx + hw * 0.55, sy + hh * 0.55);
      soldMarks.moveTo(sx + hw * 0.55, sy - hh * 0.55);
      soldMarks.lineTo(sx - hw * 0.55, sy + hh * 0.55);
    } else if (status === 'selected') {
      selectedRings.moveTo(sx + hw + 2.5, sy);
      selectedRings.arc(sx, sy, hw + 2.5, 0, Math.PI * 2);
      if (input.aro && seatPx >= 14) {
        palomitas.moveTo(sx - hw * 0.42, sy + hh * 0.02);
        palomitas.lineTo(sx - hw * 0.1, sy + hh * 0.34);
        palomitas.lineTo(sx + hw * 0.46, sy - hh * 0.3);
      }
    }
    if (seat.restricted && status !== 'sold') {
      restrictedMarks.moveTo(sx - hw * 0.5, sy + hh * 0.75);
      restrictedMarks.lineTo(sx + hw * 0.5, sy + hh * 0.75);
    }
  });

  for (const [color, path] of circlePaths) {
    ctx.fillStyle = color;
    ctx.fill(path);
  }

  if (showMarks) {
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, seatPx * 0.09);
    ctx.strokeStyle = 'rgba(9,9,11,0.72)';
    ctx.stroke(heldMarks);
    ctx.strokeStyle = 'rgba(250,250,250,0.55)';
    ctx.stroke(soldMarks);
    ctx.strokeStyle = 'rgba(226,232,240,0.85)';
    ctx.lineWidth = Math.max(1, seatPx * 0.08);
    ctx.stroke(restrictedMarks);
    // Elegida: aro blanco con un halo oscuro debajo, para que se separe de las libres aunque sean claras (champaña).
    ctx.strokeStyle = 'rgba(9,9,11,0.88)';
    ctx.lineWidth = 5;
    ctx.stroke(selectedRings);
    ctx.strokeStyle = input.aro ?? '#FFFFFF';
    ctx.lineWidth = input.aro ? 3 : 2;
    ctx.stroke(selectedRings);
    ctx.strokeStyle = '#1A1205';
    ctx.lineWidth = Math.max(2, seatPx * 0.1);
    ctx.stroke(palomitas);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.2;
    ctx.stroke(accessibleRings);
  }

  if (input.showLabels && input.rowEnds?.length) {
    const tinta = input.aro ? 'rgba(250,250,250,0.86)' : 'rgba(250,250,250,0.72)';
    ctx.fillStyle = tinta;
    ctx.font = `${input.aro ? 600 : 500} ${Math.max(9, Math.min(12, seatPx * 0.55))}px Geist, Roboto, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const enOrilla: { label: string; x: number; y: number }[] = [];
    for (const end of input.rowEnds) {
      const ex = end.x * scale + tx;
      const ey = end.y * scale + ty;
      if (ex >= 0 && ex <= size.width) {
        if (ey >= 0 && ey <= size.height) ctx.fillText(end.label, ex, ey);
        continue;
      }
      // Acercado, la punta queda fuera: la letra se pega a la orilla, a la altura de la primera butaca a la vista.
      const orilla = ex < 0 ? ORILLA_PX : size.width - ORILLA_PX;
      const i = end.fila.find((n) => {
        const sx = seats[n].x * scale + tx;
        return ex < 0 ? sx >= orilla : sx <= orilla;
      });
      if (i === undefined) continue;
      const sx = seats[i].x * scale + tx;
      const sy = seats[i].y * scale + ty;
      if (Math.abs(sx - orilla) > seatPx * 2 || sy < 0 || sy > size.height) continue;
      enOrilla.push({ label: end.label, x: orilla, y: sy });
    }
    // Las butacas se desvanecen hacia la orilla y la letra va en limpio: se ve que la fila sigue, no que está cortada.
    for (const x of new Set(enOrilla.map((l) => l.x))) {
      const izq = x === ORILLA_PX;
      const borde = izq ? 0 : size.width;
      const dentro = izq ? ORILLA_PX * 4 : size.width - ORILLA_PX * 4;
      const velo = ctx.createLinearGradient(borde, 0, dentro, 0);
      velo.addColorStop(0, 'rgba(3,3,4,1)');
      velo.addColorStop(0.45, 'rgba(3,3,4,0.94)');
      velo.addColorStop(1, 'rgba(3,3,4,0)');
      ctx.fillStyle = velo;
      ctx.fillRect(Math.min(borde, dentro), 0, ORILLA_PX * 4, size.height);
    }
    ctx.fillStyle = '#fafafa';
    for (const l of enOrilla) ctx.fillText(l.label, l.x, l.y);
  }

  // Foco: anillo doble (oscuro + claro) para que se vea sobre cualquier relleno
  // — WCAG 2.4.11 pide que el indicador sea perceptible, no sólo que exista.
  if (input.focusedIndex >= 0 && input.focusedIndex < seats.length) {
    const seat = seats[input.focusedIndex];
    const sx = seat.x * scale + tx;
    const sy = seat.y * scale + ty;
    const r = Math.max(hw + 4, 8);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(9,9,11,0.9)';
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fafafa';
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (input.conflictIndexes.length) {
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(input.conflictPhase * Math.PI));
    ctx.strokeStyle = `rgba(251,146,60,${pulse.toFixed(3)})`;
    ctx.lineWidth = 3;
    for (const i of input.conflictIndexes) {
      if (i < 0 || i >= seats.length) continue;
      const seat = seats[i];
      const sx = seat.x * scale + tx;
      const sy = seat.y * scale + ty;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(hw + 6, 11), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return drawn;
}
