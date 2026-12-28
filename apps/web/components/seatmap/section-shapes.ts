/**
 * Polígonos de sección: lo que se pinta cuando el zoom está bajo.
 *
 * Con 45.000 butacas, alejado no tiene sentido dibujar butacas (cada una
 * mediría menos de 3 px y sería ruido); se pinta un polígono por sección
 * coloreado por ocupación. Eso baja el trabajo por frame de 45.000 rectángulos
 * a ~30 polígonos, y es lo que hace viable el recinto completo en un móvil.
 *
 * El polígono sale de la forma dibujada a mano en el editor (`section.shape`)
 * cuando existe; si no, del casco convexo de sus butacas, calculado UNA vez.
 */

import type { Bounds, RenderSeat } from './types';

export type SectionShape = {
  id: string;
  name: string;
  slug: string;
  color: string;
  levelId?: string;
  /** Polígono en coordenadas de mundo, ya cerrado implícitamente. */
  points: [number, number][];
  centroid: [number, number];
  bounds: Bounds;
  seatCount: number;
  /** Índices dentro del array plano de butacas (para contar sin buscar por id). */
  seatIndexes: number[];
  /** Tienda en grande: la mancha sigue las filas (una línea por tramo, de este ancho) y no se encima con la vecina. */
  bandas?: Bandas;
};

export type Bandas = {
  lineas: [number, number][][];
  ancho: number;
  /** De lejos: la orilla de la zona de una sola pieza. Las puntas redondas de cada fila la dejaban en sierra. */
  contorno?: [number, number][];
};

type SectionInput = {
  id: string;
  name: string;
  slug: string;
  color: string;
  levelId?: string;
  shape?: { points: [number, number][] } | undefined;
};

/** Casco convexo (monotone chain). O(n log n) y sólo se corre una vez por mapa. */
export function convexHull(points: readonly [number, number][]): [number, number][] {
  if (points.length < 4) return [...points];
  const sorted = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));

  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: [number, number][] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * El casco de un bloque rectangular de butacas pasa por los CENTROS de las
 * butacas del borde, así que la mitad de cada asiento del perímetro queda
 * fuera. Se infla el polígono desde su centroide para que la mancha cubra las
 * butacas de verdad.
 */
function inflate(
  points: [number, number][],
  centroid: [number, number],
  pad: number
): [number, number][] {
  return points.map(([x, y]) => {
    const dx = x - centroid[0];
    const dy = y - centroid[1];
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * pad, y + (dy / len) * pad] as [number, number];
  });
}

/**
 * Las filas de una zona como líneas. El casco convexo de un graderío curvo tapa las butacas de la zona de enfrente;
 * trazar cada fila con grosor deja cada butaca dentro de la banda de su zona y el pasillo entre zonas a la vista.
 */
export function bandasDeFilas(seats: readonly RenderSeat[], seatPitch: number): Bandas {
  const filas = new Map<string, RenderSeat[]>();
  for (const s of seats) {
    const fila = filas.get(s.row ?? '');
    if (fila) fila.push(s);
    else filas.set(s.row ?? '', [s]);
  }

  // Separación real entre filas: de una muestra de butacas, la más cercana de otra fila.
  const distancias: number[] = [];
  const paso = Math.max(1, Math.floor(seats.length / 60));
  for (let i = 0; i < seats.length; i += paso) {
    const a = seats[i]!;
    let cerca = Infinity;
    for (const b of seats) {
      if (b.row === a.row) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < cerca) cerca = d;
    }
    if (cerca <= seatPitch * 1.8) distancias.push(cerca);
  }
  distancias.sort((a, b) => a - b);
  const entreFilas = distancias[Math.floor(distancias.length / 2)] ?? 0;
  const ancho = Math.max(seatPitch * 1.25, entreFilas * 1.12);

  const lineas: [number, number][][] = [];
  const enteras: [number, number][][] = [];
  for (const fila of filas.values()) {
    // Orden a lo largo de la fila: proyectada sobre la recta entre sus dos butacas más separadas.
    const lejos = (de: RenderSeat) =>
      fila.reduce((m, s) =>
        Math.hypot(s.x - de.x, s.y - de.y) > Math.hypot(m.x - de.x, m.y - de.y) ? s : m
      );
    const a = lejos(fila[0]!);
    const b = lejos(a);
    const orden = [...fila].sort((p, q) => (p.x - q.x) * (b.x - a.x) + (p.y - q.y) * (b.y - a.y));
    enteras.push(orden.map((s) => [s.x, s.y]));
    let tramo: [number, number][] = [];
    for (const s of orden) {
      const previa = tramo[tramo.length - 1];
      // Un hueco de pasillo corta la línea en todas las filas. Con el corte más alto, en un mismo pasillo unas filas
      // quedaban unidas (hueco de 2 pasos) y otras no (3), y la banda salía con agujeros negros.
      if (previa && Math.hypot(s.x - previa[0], s.y - previa[1]) > seatPitch * 1.6) {
        lineas.push(tramo);
        tramo = [];
      }
      tramo.push([s.x, s.y]);
    }
    if (tramo.length) lineas.push(tramo);
  }
  return { lineas, ancho, contorno: contornoDeFilas(enteras, seatPitch) };
}

/** Primera fila, una orilla, última fila y la otra orilla; las orillas van rectas si las filas casi se alinean. */
function contornoDeFilas(
  filas: readonly [number, number][][],
  seatPitch: number
): [number, number][] | undefined {
  if (filas.length < 2) return undefined;
  const medio = (f: [number, number][]) => f[Math.floor(f.length / 2)]!;
  const dist = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const lejos = (de: [number, number]) =>
    filas.map(medio).reduce((m, p) => (dist(p, de) > dist(m, de) ? p : m));
  const a = lejos(medio(filas[0]!));
  const b = lejos(a);
  if (dist(a, b) < 1) return undefined;
  const avance = (p: [number, number]) =>
    (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
  const orden = [...filas].sort((p, q) => avance(medio(p)) - avance(medio(q)));
  const larga = orden.reduce((m, f) => (f.length > m.length ? f : m));
  const rumbo = [
    larga[larga.length - 1]![0] - larga[0]![0],
    larga[larga.length - 1]![1] - larga[0]![1],
  ];
  // Todas las filas corren hacia el mismo lado; si no, las dos orillas se cruzarían.
  const lados = orden.map((f) => {
    const u = f[f.length - 1]!;
    const giro = (u[0] - f[0]![0]) * rumbo[0]! + (u[1] - f[0]![1]) * rumbo[1]!;
    return giro < 0 ? [...f].reverse() : f;
  });
  const orilla = (puntos: [number, number][]) => {
    const p = puntos[0]!;
    const q = puntos[puntos.length - 1]!;
    const largo = dist(p, q) || 1;
    const recta = puntos.every(
      ([x, y]) =>
        Math.abs((q[0] - p[0]) * (p[1] - y) - (p[0] - x) * (q[1] - p[1])) / largo <= seatPitch * 1.2
    );
    return recta ? [] : puntos.slice(1, -1);
  };
  return [
    ...lados[0]!,
    ...orilla(lados.map((f) => f[f.length - 1]!)),
    ...[...lados[lados.length - 1]!].reverse(),
    ...orilla(lados.map((f) => f[0]!)).reverse(),
  ];
}

export function buildSectionShapes(
  sections: readonly SectionInput[],
  seats: readonly RenderSeat[],
  seatPitch: number,
  porFilas = false
): SectionShape[] {
  const indexesBySection = new Map<string, number[]>();
  for (let i = 0; i < seats.length; i++) {
    const list = indexesBySection.get(seats[i].sectionId);
    if (list) list.push(i);
    else indexesBySection.set(seats[i].sectionId, [i]);
  }

  const shapes: SectionShape[] = [];
  for (const section of sections) {
    const indexes = indexesBySection.get(section.id) ?? [];
    if (!indexes.length && !section.shape?.points?.length) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let sumX = 0;
    let sumY = 0;
    const pts: [number, number][] = [];
    for (const i of indexes) {
      const s = seats[i];
      pts.push([s.x, s.y]);
      sumX += s.x;
      sumY += s.y;
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }

    const authored = section.shape?.points ?? [];
    for (const [x, y] of authored) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minX)) continue;

    let centroid: [number, number] = indexes.length
      ? [sumX / indexes.length, sumY / indexes.length]
      : [(minX + maxX) / 2, (minY + maxY) / 2];

    const bandas =
      porFilas && indexes.length && authored.length < 3
        ? bandasDeFilas(
            indexes.map((i) => seats[i]!),
            seatPitch
          )
        : undefined;
    if (bandas) {
      // El rótulo va sobre una butaca de la zona: el promedio de un graderío curvo cae en la zona de enfrente.
      const [cx, cy] = centroid;
      const medio = indexes.reduce((m, i) =>
        Math.hypot(seats[i]!.x - cx, seats[i]!.y - cy) <
        Math.hypot(seats[m]!.x - cx, seats[m]!.y - cy)
          ? i
          : m
      );
      centroid = [seats[medio]!.x, seats[medio]!.y];
    }

    const polygon =
      authored.length >= 3 ? authored : inflate(convexHull(pts), centroid, seatPitch * 0.7);

    shapes.push({
      id: section.id,
      name: section.name,
      slug: section.slug,
      color: section.color || '#5b9fd4',
      levelId: section.levelId,
      points: polygon.length >= 3 ? polygon : rectPolygon(minX, minY, maxX, maxY),
      centroid,
      bounds: {
        minX,
        minY,
        maxX,
        maxY,
        width: Math.max(maxX - minX, 1),
        height: Math.max(maxY - minY, 1),
      },
      seatCount: indexes.length,
      seatIndexes: indexes,
      bandas,
    });
  }
  return shapes;
}

function rectPolygon(minX: number, minY: number, maxX: number, maxY: number): [number, number][] {
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

/** Ray casting. Se usa para «toqué esta zona» cuando el zoom es bajo. */
export function pointInPolygon(x: number, y: number, poly: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
