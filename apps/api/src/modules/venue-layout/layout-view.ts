import type { SeatMapData, SeatMapSection } from '@boletera/shared';

/**
 * Vistas ligeras del mapa (20-12-2026). La respuesta completa de `venues/:id/layout` pesaba unos
 * 7 MB porque el mapa va dos veces: en `layout.mapData` y en las filas `layout.sections` (con
 * cada butaca). Las apps piden:
 * - `view=light`: igual que siempre, sin las filas `layout.sections` (el mapa sigue en `mapData`).
 * - `view=summary`: sin butacas; por zona, su aforo y su caja (para una miniatura) y los totales.
 * Sin `view`, la respuesta no cambia (el editor web la usa).
 */
export type LayoutView = 'full' | 'light' | 'summary';

export function readLayoutView(raw: unknown): LayoutView {
  return raw === 'light' || raw === 'summary' ? raw : 'full';
}

export function summarizeMap(map: SeatMapData | null | undefined) {
  const sections = (map?.sections ?? []).map((s: SeatMapSection) => {
    const seats = Array.isArray(s.seats) ? s.seats : [];
    let box: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
    for (const seat of seats) {
      if (typeof seat?.x !== 'number' || typeof seat?.y !== 'number') continue;
      box = box
        ? {
            minX: Math.min(box.minX, seat.x),
            minY: Math.min(box.minY, seat.y),
            maxX: Math.max(box.maxX, seat.x),
            maxY: Math.max(box.maxY, seat.y),
          }
        : { minX: seat.x, minY: seat.y, maxX: seat.x, maxY: seat.y };
    }
    return {
      id: s.id,
      slug: s.slug,
      name: s.name,
      color: s.color,
      seatCount: seats.length,
      capacity: seats.length > 0 ? seats.length : Number(s.capacity ?? 0),
      generalAdmission: seats.length === 0,
      priceRank: s.priceRank ?? null,
      levelId: s.levelId ?? null,
      box,
      // Zonas con butacas casi nunca traen contorno dibujado: se calcula el casco de sus butacas
      // para que la miniatura de una arena no salga como rectángulos encimados (20-12-2026).
      shape: s.shape ?? seatHull(seats),
      shapeSource: s.shape ? 'authored' : seats.length >= 3 ? 'hull' : null,
    };
  });
  return {
    version: map?.version ?? null,
    viewport: map?.viewport ?? null,
    stage: map?.venue?.stage ?? null,
    sectionCount: sections.length,
    seatCount: sections.reduce((a, s) => a + s.seatCount, 0),
    capacity: sections.reduce((a, s) => a + s.capacity, 0),
    sections,
  };
}

type LayoutResult = {
  venue: unknown;
  layout: { mapData?: unknown; sections?: unknown } & Record<string, unknown>;
} & Record<string, unknown>;

export function shapeLayout<T extends LayoutResult>(result: T, view: LayoutView) {
  if (view === 'full' || !result?.layout) return result;
  const { sections: _rows, mapData, ...layout } = result.layout;
  if (view === 'light') return { ...result, layout: { ...layout, mapData } };
  return { ...result, layout: { ...layout, summary: summarizeMap(mapData as SeatMapData) } };
}

/** Casco convexo (monotone chain) de las butacas, con 2 decimales. Null con menos de 3 puntos. */
export function seatHull(
  seats: { x?: unknown; y?: unknown }[]
): { points: [number, number][] } | null {
  const pts = seats
    .filter((p) => typeof p?.x === 'number' && typeof p?.y === 'number')
    .map((p) => [p.x as number, p.y as number] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return null;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0)
      upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (hull.length < 3) return null;
  return { points: hull.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) };
}
