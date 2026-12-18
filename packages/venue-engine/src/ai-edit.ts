import type { SeatMapData, SeatMapSeat, SeatMapSection } from '@boletera/shared';
import { generateLayoutTemplate, type LayoutTemplateId } from './layout-templates';
import { computeMapBounds } from './map-utils';
import { auditAccessibility, generateAccessibleSpaces } from './geometry/accessibility';

/**
 * Editar un mapa hablando: la IA solo elige operaciones de esta lista y el motor las ejecuta.
 * El modelo nunca dibuja butacas ni ve coordenadas; lo que no se puede hacer se devuelve en `skipped`.
 */
export type MapEditOp =
  | { op: 'rename'; zone: string; name: string }
  | { op: 'remove'; zone: string }
  | { op: 'set_capacity'; zone: string; count: number }
  | { op: 'add_rows'; zone: string; count: number; side: 'front' | 'back' }
  | { op: 'remove_rows'; zone: string; count: number; side: 'front' | 'back' }
  | { op: 'move'; zone: string; side: MoveSide; meters: number }
  | { op: 'convert'; zone: string; seated: boolean; count?: number }
  | { op: 'merge'; zones: string[]; name: string }
  | { op: 'recolor'; zone: string; color: string }
  | { op: 'accessible'; zone?: string; count?: number }
  | {
      op: 'add_zone';
      name: string;
      seated: boolean;
      count: number;
      near?: string;
      side: PlaceSide;
      color?: string;
    }
  | {
      op: 'rebuild';
      template: LayoutTemplateId;
      count: number;
      sectionCount?: number;
      names?: string[];
    };

export type PlaceSide = 'front' | 'back' | 'left' | 'right';
export type MoveSide = 'to_stage' | 'from_stage' | 'left' | 'right';

/** Lo que la IA ve del mapa: una línea por zona, con una clave corta (`z1`). */
export type MapZoneSummary = {
  ref: string;
  name: string;
  seated: boolean;
  capacity: number;
  rows: number;
  /** Dónde queda respecto al escenario, visto por el público. */
  place: string;
  locked?: boolean;
};

export type MapEditResult = { map: SeatMapData; done: string[]; skipped: string[] };

type Point = { x: number; y: number };
type Rect = { minX: number; minY: number; maxX: number; maxY: number };
type Row = { label: string; seats: SeatMapSeat[]; center: Point };

const MAX_SEATS = 120_000;
const DEFAULT_SCALE = 40;
const SEAT_PITCH_M = 0.55;
const ROW_PITCH_M = 0.9;
const COLORS = ['#d4af37', '#5b8def', '#e0627a', '#3fb58f', '#a678f0', '#f08c3c', '#8fa3b8'];
const fmt = (value: number) => Math.round(value).toLocaleString('es-MX');

const zoneCapacity = (zone: SeatMapSection) => zone.seats.length || zone.capacity || 0;

const slugify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'zona';

function centroid(points: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function zonePoints(zone: SeatMapSection): Point[] {
  if (zone.seats.length) return zone.seats;
  return (zone.shape?.points ?? []).map(([x, y]) => ({ x, y }));
}

function box(points: readonly Point[]): Rect {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    b.minX = Math.min(b.minX, p.x);
    b.minY = Math.min(b.minY, p.y);
    b.maxX = Math.max(b.maxX, p.x);
    b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

const rectangle = (b: Rect): [number, number][] => [
  [b.minX, b.minY],
  [b.maxX, b.minY],
  [b.maxX, b.maxY],
  [b.minX, b.maxY],
];

function stageCenter(map: SeatMapData): Point {
  const stage = map.venue?.stage;
  if (stage) return { x: stage.x + stage.width / 2, y: stage.y + (stage.depth ?? 20) / 2 };
  const b = computeMapBounds(map, 0);
  return { x: (b.minX + b.maxX) / 2, y: b.minY };
}

/** Dirección que se aleja del escenario, alineada a un eje del plano. */
function awayFrom(stage: Point, at: Point): Point {
  const dx = at.x - stage.x;
  const dy = at.y - stage.y;
  if (Math.abs(dx) > Math.abs(dy)) return { x: Math.sign(dx), y: 0 };
  return { x: 0, y: Math.sign(dy) || 1 };
}

/** Derecha del público cuando mira al escenario (y crece hacia abajo en el plano). */
const rightOf = (away: Point): Point => ({ x: away.y || 0, y: -away.x || 0 });

/** Filas de una zona, de la más cercana al escenario a la más lejana. */
function rowsOf(zone: SeatMapSection, stage: Point): Row[] {
  const byLabel = new Map<string, SeatMapSeat[]>();
  for (const seat of zone.seats) {
    const label = seat.row ?? 'A';
    const row = byLabel.get(label);
    if (row) row.push(seat);
    else byLabel.set(label, [seat]);
  }
  const dist = (p: Point) => Math.hypot(p.x - stage.x, p.y - stage.y);
  return [...byLabel]
    .map(([label, seats]) => ({ label, seats, center: centroid(seats) }))
    .sort((a, b) => dist(a.center) - dist(b.center));
}

function letters(index: number): string {
  let out = '';
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
  }
  return out;
}

/** Siguientes etiquetas de fila libres, con el estilo de la zona (números o letras). */
function labelMaker(seats: readonly SeatMapSeat[]) {
  const used = new Set(seats.map((seat) => seat.row ?? 'A'));
  const numeric = used.size > 0 && [...used].every((label) => /^\d+$/.test(label));
  let i = numeric ? Math.max(...[...used].map(Number)) : 0;
  return () => {
    for (;;) {
      const label = numeric ? String(++i) : letters(i++);
      if (used.has(label)) continue;
      used.add(label);
      return label;
    }
  };
}

function shiftSeat(seat: SeatMapSeat, dx: number, dy: number, dz = 0): SeatMapSeat {
  const next: SeatMapSeat = { ...seat, x: seat.x + dx, y: seat.y + dy };
  if (seat.elevation !== undefined) next.elevation = seat.elevation + dz;
  if (seat.position) {
    next.position = { x: seat.position.x + dx, y: seat.position.y + dz, z: seat.position.z + dy };
  }
  if (seat.coord3d) {
    next.coord3d = {
      ...seat.coord3d,
      x: seat.coord3d.x + dx,
      y: seat.coord3d.y + dz,
      z: seat.coord3d.z + dy,
    };
  }
  return next;
}

/** `count` filas nuevas, copiando la forma de la fila de la orilla (las curvas siguen curvas). */
function grownRows(
  zone: SeatMapSection,
  count: number,
  side: 'front' | 'back',
  stage: Point,
  scale: number,
  ids: () => string
): SeatMapSeat[] {
  const rows = rowsOf(zone, stage);
  const edge = side === 'back' ? rows[rows.length - 1]! : rows[0]!;
  const inner = side === 'back' ? rows[rows.length - 2] : rows[1];
  const away = awayFrom(stage, edge.center);
  const sign = side === 'back' ? 1 : -1;
  const pitch = ROW_PITCH_M * scale * sign;
  let step: Point = { x: away.x * pitch, y: away.y * pitch };
  let rise = 0;
  if (inner) {
    const between = { x: edge.center.x - inner.center.x, y: edge.center.y - inner.center.y };
    const size = Math.hypot(between.x, between.y);
    // Un pasillo ancho o dos bloques con la misma letra dan pasos absurdos: ahí manda el paso normal.
    if (size > 0.5 * scale && size < 2 * scale) {
      step = between;
      rise = (edge.seats[0]!.elevation ?? 0) - (inner.seats[0]!.elevation ?? 0);
    }
  }
  const next = labelMaker(zone.seats);
  const out: SeatMapSeat[] = [];
  for (let i = 1; i <= count; i += 1) {
    const row = next();
    edge.seats.forEach((seat, j) => {
      const number = seat.label.includes('-') ? seat.label.split('-').pop()! : String(j + 1);
      out.push({
        ...shiftSeat(seat, step.x * i, step.y * i, rise * i),
        id: ids(),
        row,
        label: `${row}-${number}`,
      });
    });
  }
  return out;
}

function resizeZone(
  zone: SeatMapSection,
  count: number,
  stage: Point,
  scale: number,
  ids: () => string
): SeatMapSection {
  if (!zone.seats.length) return { ...zone, capacity: count };
  const rows = rowsOf(zone, stage);
  if (count <= zone.seats.length) {
    const kept = new Set(
      rows
        .flatMap((row) => row.seats)
        .slice(0, count)
        .map((seat) => seat.id)
    );
    return { ...zone, blocks: undefined, seats: zone.seats.filter((seat) => kept.has(seat.id)) };
  }
  const missing = count - zone.seats.length;
  const perRow = rows[rows.length - 1]!.seats.length;
  const grown = grownRows(zone, Math.ceil(missing / perRow), 'back', stage, scale, ids);
  return { ...zone, blocks: undefined, seats: [...zone.seats, ...grown.slice(0, missing)] };
}

/** Retícula de butacas centrada en `center`, con la fila A del lado del escenario. */
function grid(
  center: Point,
  away: Point,
  columns: number,
  count: number,
  scale: number,
  elevation: number,
  ids: () => string
): SeatMapSeat[] {
  const right = rightOf(away);
  const seatPitch = SEAT_PITCH_M * scale;
  const rowPitch = ROW_PITCH_M * scale;
  const width = (columns - 1) * seatPitch;
  const depth = (Math.ceil(count / columns) - 1) * rowPitch;
  const seats: SeatMapSeat[] = [];
  for (let i = 0; i < count; i += 1) {
    const r = Math.floor(i / columns);
    const along = (i % columns) * seatPitch - width / 2;
    const back = r * rowPitch - depth / 2;
    const x = center.x + right.x * along + away.x * back;
    const y = center.y + right.y * along + away.y * back;
    const row = letters(r);
    seats.push({
      id: ids(),
      label: `${row}-${(i % columns) + 1}`,
      row,
      x,
      y,
      elevation,
      position: { x, y: elevation, z: y },
    });
  }
  return seats;
}

function shiftZone(zone: SeatMapSection, dx: number, dy: number): SeatMapSection {
  return {
    ...zone,
    blocks: undefined,
    seats: zone.seats.map((seat) => shiftSeat(seat, dx, dy)),
    ...(zone.shape && {
      shape: { points: zone.shape.points.map(([x, y]): [number, number] => [x + dx, y + dy]) },
    }),
  };
}

/** ¿Alguna butaca queda encima de otra zona? Las de pie se comparan por su caja. */
function collides(a: SeatMapSection, b: SeatMapSection, scale: number): boolean {
  const pa = zonePoints(a);
  const pb = zonePoints(b);
  if (!pa.length || !pb.length) return false;
  const ba = box(pa);
  const bb = box(pb);
  const reach = 0.4 * scale;
  const grownB = {
    minX: bb.minX - reach,
    minY: bb.minY - reach,
    maxX: bb.maxX + reach,
    maxY: bb.maxY + reach,
  };
  if (!overlaps(ba, grownB)) return false;
  const inside = (p: Point, r: Rect) =>
    p.x > r.minX && p.x < r.maxX && p.y > r.minY && p.y < r.maxY;
  if (!a.seats.length && !b.seats.length) return overlaps(ba, bb);
  if (!a.seats.length) return pb.some((p) => inside(p, ba));
  if (!b.seats.length) return pa.some((p) => inside(p, bb));
  const cells = new Map<string, Point[]>();
  const cell = (v: number) => Math.floor(v / reach);
  for (const p of pb) {
    const key = `${cell(p.x)}:${cell(p.y)}`;
    const list = cells.get(key);
    if (list) list.push(p);
    else cells.set(key, [p]);
  }
  return pa.some((p) => {
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const near = cells.get(`${cell(p.x) + i}:${cell(p.y) + j}`);
        if (near?.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < reach)) return true;
      }
    }
    return false;
  });
}

const collisionKeys = (map: SeatMapData, scale: number) => {
  const out = new Map<string, string>();
  map.sections.forEach((a, i) => {
    for (const b of map.sections.slice(i + 1)) {
      if (collides(a, b, scale)) out.set(`${a.id}|${b.id}`, `«${a.name}» y «${b.name}»`);
    }
  });
  return out;
};

const overlaps = (a: Rect, b: Rect) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

function buildZone(
  map: SeatMapData,
  op: Extract<MapEditOp, { op: 'add_zone' }>,
  near: SeatMapSection | undefined,
  ids: () => string
): SeatMapSection {
  const scale = map.venue?.scale ?? DEFAULT_SCALE;
  const stage = stageCenter(map);
  const nearPoints = near ? zonePoints(near) : [];
  const ref: Rect = nearPoints.length ? box(nearPoints) : computeMapBounds(map, 0);
  const center = { x: (ref.minX + ref.maxX) / 2, y: (ref.minY + ref.maxY) / 2 };
  const away = awayFrom(stage, center);
  const right = rightOf(away);
  const dir = {
    back: away,
    front: { x: -away.x, y: -away.y },
    right,
    left: { x: -right.x, y: -right.y },
  }[op.side];

  const acrossX = right.x !== 0;
  const span = acrossX ? ref.maxX - ref.minX : ref.maxY - ref.minY;
  const natural = Math.max(1, Math.ceil(Math.sqrt(op.count * 1.8)));
  const lateral = op.side === 'left' || op.side === 'right';
  const fit = lateral ? natural : Math.max(8, Math.floor(span / (SEAT_PITCH_M * scale)) + 1);
  const columns = Math.min(op.count, fit, natural * 2, 60);
  // De pie: dos personas por metro cuadrado, en un rectángulo más ancho que hondo.
  const area = (op.count / 2) * scale * scale;
  const width = op.seated ? (columns - 1) * SEAT_PITCH_M * scale : Math.sqrt(area * 1.8);
  const depth = op.seated
    ? (Math.ceil(op.count / columns) - 1) * ROW_PITCH_M * scale
    : area / width;
  const half = acrossX ? { x: width / 2, y: depth / 2 } : { x: depth / 2, y: width / 2 };

  const gap = 1.4 * scale;
  let at = {
    x: center.x + dir.x * ((ref.maxX - ref.minX) / 2 + half.x + gap),
    y: center.y + dir.y * ((ref.maxY - ref.minY) / 2 + half.y + gap),
  };
  const taken = map.sections
    .map(zonePoints)
    .filter((points) => points.length > 0)
    .map(box);
  const s = map.venue?.stage;
  if (s) taken.push({ minX: s.x, minY: s.y, maxX: s.x + s.width, maxY: s.y + (s.depth ?? 20) });
  const around = (p: Point, pad: number): Rect => ({
    minX: p.x - half.x - pad,
    minY: p.y - half.y - pad,
    maxX: p.x + half.x + pad,
    maxY: p.y + half.y + pad,
  });
  // Hacia el escenario no siempre cabe: si choca, se busca lugar hacia atrás.
  const push = op.side === 'front' ? away : dir;
  for (let i = 0; i < 1000; i += 1) {
    const own = around(at, 0.5 * scale);
    if (!taken.some((rect) => overlaps(own, rect))) break;
    at = { x: at.x + push.x * scale, y: at.y + push.y * scale };
  }

  const elevation = near?.seats.length
    ? near.seats.reduce((sum, seat) => sum + (seat.elevation ?? 0), 0) / near.seats.length
    : 0;
  const used = new Set(map.sections.map((section) => section.color));
  return {
    id: ids(),
    name: op.name,
    slug: slugify(op.name),
    color: op.color ?? COLORS.find((color) => !used.has(color)) ?? COLORS[0]!,
    levelId: near?.levelId ?? map.venue?.levels?.[0]?.id,
    ...(op.seated
      ? { seats: grid(at, away, columns, op.count, scale, elevation, ids) }
      : { seats: [], capacity: op.count, shape: { points: rectangle(around(at, 0)) } }),
  };
}

/**
 * Cambia una zona que creció y recorre hacia atrás las que estorban, en cadena y todas lo mismo, para
 * que el plano conserve sus separaciones. Las que ya estaban encimadas antes no se tocan.
 */
function putWithRoom(
  map: SeatMapData,
  grown: SeatMapSection,
  side: 'front' | 'back',
  stage: Point,
  scale: number
): { map: SeatMapData; moved: string[] } {
  const before = map.sections.find((zone) => zone.id === grown.id)!;
  const old = new Set(before.seats.map((seat) => seat.id));
  const added = grown.seats.filter((seat) => !old.has(seat.id));
  const away = awayFrom(stage, centroid(before.seats));
  const along = (p: Point) => p.x * away.x + p.y * away.y;
  const reach = (points: readonly Point[], pick: 'min' | 'max') =>
    points.reduce(
      (best, p) => (pick === 'max' ? Math.max(best, along(p)) : Math.min(best, along(p))),
      pick === 'max' ? -Infinity : Infinity
    );
  const step =
    side === 'back'
      ? reach(added, 'max') - reach(before.seats, 'max')
      : reach(before.seats, 'min') - reach(added, 'min');
  const dx = away.x * step;
  const dy = away.y * step;
  const others = map.sections.filter((zone) => zone.id !== grown.id);
  const stageBox = map.venue?.stage;
  const hits = (zone: SeatMapSection, list: readonly SeatMapSection[]) =>
    list.filter((other) => collides(zone, other, scale) && !collides(before, other, scale));
  const extra = { ...grown, seats: added };
  const onStage =
    stageBox &&
    added.some(
      (p) =>
        p.x > stageBox.x &&
        p.x < stageBox.x + stageBox.width &&
        p.y > stageBox.y &&
        p.y < stageBox.y + (stageBox.depth ?? 20)
    );
  const place = new Map<string, SeatMapSection>();
  let start = extra;
  // Hacia el escenario no se empuja a nadie: si no hay hueco, la zona entera se recorre hacia atrás.
  if (side === 'front' && step > 0 && (onStage || hits(extra, others).length)) {
    start = shiftZone(grown, dx, dy);
    place.set(grown.id, start);
  } else {
    place.set(grown.id, grown);
  }
  const queue: SeatMapSection[] = step > 0 ? [start] : [];
  while (queue.length) {
    const current = queue.shift()!;
    for (const other of others) {
      if (other.locked || place.has(other.id)) continue;
      if (!collides(current, other, scale) || collides(before, other, scale)) continue;
      const original = map.sections.find((zone) => zone.id === current.id)!;
      if (collides(original, other, scale)) continue;
      const shifted = shiftZone(other, dx, dy);
      place.set(other.id, shifted);
      queue.push(shifted);
    }
  }
  const moved = [...place.values()].filter((zone) => zone.id !== grown.id).map((zone) => zone.name);
  return {
    map: { ...map, sections: map.sections.map((zone) => place.get(zone.id) ?? zone) },
    moved,
  };
}

function addAccessible(map: SeatMapData, zoneId: string | undefined, count: number): SeatMapData {
  const zones = map.sections.filter(
    (zone) => zone.seats.length > 1 && !zone.locked && (!zoneId || zone.id === zoneId)
  );
  const total = zones.reduce((sum, zone) => sum + zone.seats.length, 0);
  const share = new Map<string, number>();
  let left = count;
  for (const zone of [...zones].sort((a, b) => b.seats.length - a.seats.length)) {
    const own = Math.min(left, Math.ceil((zone.seats.length / total) * count));
    share.set(zone.id, own);
    left -= own;
  }
  return {
    ...map,
    sections: map.sections.map((zone) =>
      share.get(zone.id)
        ? generateAccessibleSpaces(zone, { count: share.get(zone.id) }).section
        : zone
    ),
  };
}

/** Al guardar, dos zonas con el mismo identificador de texto se confundirían entre sí. */
function uniqueSlugs(map: SeatMapData): SeatMapData {
  const used = new Set<string>();
  return {
    ...map,
    sections: map.sections.map((zone) => {
      const base = zone.slug || slugify(zone.name);
      let slug = base;
      for (let i = 2; used.has(slug); i += 1) slug = `${base}-${i}`;
      used.add(slug);
      return slug === zone.slug ? zone : { ...zone, slug };
    }),
  };
}

function convertZone(
  zone: SeatMapSection,
  seated: boolean,
  count: number,
  stage: Point,
  scale: number,
  ids: () => string
): SeatMapSection {
  const b = box(zonePoints(zone));
  if (!seated) {
    const pad = 0.3 * scale;
    const points = rectangle({
      minX: b.minX - pad,
      minY: b.minY - pad,
      maxX: b.maxX + pad,
      maxY: b.maxY + pad,
    });
    return { ...zone, seats: [], blocks: undefined, capacity: count, shape: { points } };
  }
  const center = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const away = awayFrom(stage, center);
  const acrossX = away.y !== 0;
  const width = acrossX ? b.maxX - b.minX : b.maxY - b.minY;
  const depth = acrossX ? b.maxY - b.minY : b.maxX - b.minX;
  const perRow = Math.max(1, Math.floor(width / (SEAT_PITCH_M * scale)));
  const room = perRow * Math.max(1, Math.floor(depth / (ROW_PITCH_M * scale)));
  // Si no caben a paso normal, crece parejo en ancho y fondo en vez de alargarse.
  const columns = room < count ? Math.ceil(perRow * Math.sqrt(count / room)) : perRow;
  const seats = grid(center, away, Math.min(columns, count), count, scale, 0, ids);
  return { ...zone, seats, blocks: undefined, capacity: undefined, shape: undefined };
}

function mergeSeats(zones: readonly SeatMapSection[]): SeatMapSeat[] {
  // Dos zonas pueden tener fila A: la segunda recibe otra etiqueta para que no haya butacas repetidas.
  const next = labelMaker(zones.flatMap((zone) => zone.seats));
  const used = new Set<string>();
  const out: SeatMapSeat[] = [];
  for (const zone of zones) {
    const own = new Map<string, string>();
    for (const seat of zone.seats) {
      const row = seat.row ?? 'A';
      if (!own.has(row)) own.set(row, used.has(row) ? next() : row);
      const label = own.get(row)!;
      out.push(
        label === row
          ? seat
          : { ...seat, row: label, label: `${label}-${seat.label.split('-').pop()}` }
      );
    }
    for (const label of own.values()) used.add(label);
  }
  return out;
}

/** Resumen corto del mapa para la IA. Las claves `z1…` siguen el orden de `map.sections`. */
export function summarizeMapForEdit(map: SeatMapData): MapZoneSummary[] {
  const stage = stageCenter(map);
  const centers = map.sections.map((zone) => {
    const points = zonePoints(zone);
    return points.length ? centroid(points) : stage;
  });
  const dists = centers.map((c) => Math.hypot(c.x - stage.x, c.y - stage.y));
  const sorted = [...dists].sort((a, b) => a - b);
  const b = computeMapBounds(map, 0);
  const middle = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const right = rightOf(awayFrom(stage, middle));
  const wide = right.x !== 0 ? b.width : b.height;
  return map.sections.map((zone, i) => {
    const c = centers[i]!;
    const rank = sorted.length > 1 ? sorted.indexOf(dists[i]!) / (sorted.length - 1) : 0;
    const depth = rank < 0.34 ? 'cerca del escenario' : rank < 0.67 ? 'en medio' : 'al fondo';
    const off = (c.x - stage.x) * right.x + (c.y - stage.y) * right.y;
    const side = Math.abs(off) <= wide * 0.15 ? 'centro' : off > 0 ? 'derecha' : 'izquierda';
    return {
      ref: `z${i + 1}`,
      name: zone.name,
      seated: zone.seats.length > 0,
      capacity: zoneCapacity(zone),
      rows: new Set(zone.seats.map((seat) => seat.row ?? 'A')).size,
      place: `${depth}, ${side}`,
      ...(zone.locked ? { locked: true } : {}),
    };
  });
}

const TEMPLATES: readonly LayoutTemplateId[] = ['arena', 'theater', 'stadium', 'festival'];
const MAX_ZONE = 60_000;

function sanitizeOp(o: Record<string, unknown>, zoneCount: number): MapEditOp | null {
  const isRef = (v: unknown): v is string => {
    const m = /^z(\d+)$/.exec(String(v ?? ''));
    return Boolean(m && Number(m[1]) >= 1 && Number(m[1]) <= zoneCount);
  };
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 60) : '');
  const int = (v: unknown, min: number, max: number) => {
    const x = Math.round(Number(v));
    return v !== undefined && v !== null && Number.isFinite(x) && x >= min && x <= max ? x : null;
  };
  const name = text(o.name);
  const color = /^#[0-9a-f]{6}$/i.test(String(o.color)) ? String(o.color) : undefined;
  const count = int(o.count, 1, MAX_ZONE);

  if (o.op === 'add_zone') {
    if (!name || !count || typeof o.seated !== 'boolean') return null;
    const side = (['front', 'back', 'left', 'right'] as const).find((s) => s === o.side) ?? 'back';
    const near = isRef(o.zone) ? { near: o.zone } : {};
    return {
      op: 'add_zone',
      name,
      seated: o.seated,
      count,
      side,
      ...near,
      ...(color && { color }),
    };
  }
  if (o.op === 'rebuild') {
    const template = TEMPLATES.find((t) => t === o.template);
    if (!template || !count || count < 20) return null;
    const names = Array.isArray(o.names) ? o.names.map(text).filter(Boolean).slice(0, 24) : [];
    const sectionCount = int(o.section_count, 2, 24) ?? undefined;
    return { op: 'rebuild', template, count, sectionCount, names };
  }
  if (o.op === 'accessible') {
    return { op: 'accessible', ...(isRef(o.zone) && { zone: o.zone }), ...(count && { count }) };
  }
  if (o.op === 'merge') {
    const zones = Array.isArray(o.zones) ? [...new Set(o.zones.filter(isRef))] : [];
    return zones.length > 1 && name ? { op: 'merge', zones, name } : null;
  }
  if (!isRef(o.zone)) return null;
  const zone = o.zone;
  switch (o.op) {
    case 'rename':
      return name ? { op: 'rename', zone, name } : null;
    case 'remove':
      return { op: 'remove', zone };
    case 'recolor':
      return color ? { op: 'recolor', zone, color } : null;
    case 'set_capacity':
      return count ? { op: 'set_capacity', zone, count } : null;
    case 'add_rows':
    case 'remove_rows':
      return count && count <= 100
        ? { op: o.op, zone, count, side: o.side === 'front' ? 'front' : 'back' }
        : null;
    case 'move': {
      const side = (['to_stage', 'from_stage', 'left', 'right'] as const).find((s) => s === o.side);
      const meters = Number(o.meters);
      return side && meters > 0 && meters <= 200 ? { op: 'move', zone, side, meters } : null;
    }
    case 'convert':
      return typeof o.seated === 'boolean'
        ? { op: 'convert', zone, seated: o.seated, ...(count && { count }) }
        : null;
    default:
      return null;
  }
}

/** Nunca se confía en la salida del modelo: lo que no cuadra con el mapa se descarta. */
export function sanitizeEditOps(raw: unknown, zoneCount: number): MapEditOp[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 40)
    .map((item) =>
      item && typeof item === 'object'
        ? sanitizeOp(item as Record<string, unknown>, zoneCount)
        : null
    )
    .filter((op): op is MapEditOp => op !== null);
}

/** Aplica las operaciones sobre una copia. Las claves siempre hablan del mapa original. */
export function applyMapEdits(
  source: SeatMapData,
  ops: readonly MapEditOp[],
  opts: { idPrefix?: string } = {}
): MapEditResult {
  const prefix = opts.idPrefix ?? `ia${Math.random().toString(36).slice(2, 10)}`;
  let counter = 0;
  const ids = () => `${prefix}-${(counter += 1)}`;
  const refs = new Map(source.sections.map((zone, i) => [`z${i + 1}`, zone.id]));
  const done: string[] = [];
  const skipped: string[] = [];
  const shifted = new Set<string>();
  let map: SeatMapData = { ...source, sections: [...source.sections] };
  const find = (ref: string | undefined) =>
    ref ? map.sections.find((zone) => zone.id === refs.get(ref)) : undefined;
  const put = (zone: SeatMapSection) => {
    map = { ...map, sections: map.sections.map((z) => (z.id === zone.id ? zone : z)) };
  };

  for (const op of ops) {
    if (op.op === 'rebuild') {
      if (map.sections.some((zone) => zone.locked)) {
        skipped.push('El mapa tiene zonas bloqueadas: no se puede rehacer completo.');
        continue;
      }
      const next = generateLayoutTemplate(op.template, {
        capacity: op.count,
        sectionCount: op.sectionCount,
        idPrefix: ids(),
      });
      next.sections = next.sections.map((zone, i) => {
        const name = op.names?.[i];
        return name ? { ...zone, name, slug: slugify(name) } : zone;
      });
      map = next;
      refs.clear();
      done.push(`Mapa nuevo con ${next.sections.length} zonas`);
      continue;
    }
    if (op.op === 'add_zone') {
      map = { ...map, sections: [...map.sections, buildZone(map, op, find(op.near), ids)] };
      done.push(`Zona nueva «${op.name}» con ${fmt(op.count)} lugares`);
      continue;
    }
    if (op.op === 'accessible') {
      const audit = auditAccessibility(map);
      const missing = op.count ?? audit.requiredWheelchairSpaces - audit.wheelchairSpaces;
      const before = audit.wheelchairSpaces;
      const next = missing > 0 ? addAccessible(map, find(op.zone)?.id, missing) : map;
      const added = auditAccessibility(next).wheelchairSpaces - before;
      if (added > 0) {
        map = next;
        done.push(
          `${added} ${added === 1 ? 'plaza' : 'plazas'} de silla de ruedas con acompañante`
        );
      } else {
        skipped.push(
          missing > 0
            ? 'No hay butacas libres para plazas de silla de ruedas.'
            : 'El mapa ya tiene las plazas de silla de ruedas que pide su aforo.'
        );
      }
      continue;
    }
    if (op.op === 'merge') {
      const zones = op.zones.map(find).filter((zone): zone is SeatMapSection => Boolean(zone));
      const names = zones.map((zone) => `«${zone.name}»`).join(' y ');
      if (zones.length < 2) skipped.push(`No se pudo formar «${op.name}»: falta una zona.`);
      else if (zones.some((zone) => zone.locked)) skipped.push(`${names}: hay una zona bloqueada.`);
      else if (zones.some((zone) => !zone.seats.length))
        skipped.push(`${names}: solo se unen zonas con butacas.`);
      else {
        const gone = new Set(zones.slice(1).map((zone) => zone.id));
        put({
          ...zones[0]!,
          name: op.name,
          slug: slugify(op.name),
          blocks: undefined,
          seats: mergeSeats(zones),
        });
        map = { ...map, sections: map.sections.filter((zone) => !gone.has(zone.id)) };
        done.push(`${names} ahora son «${op.name}»`);
      }
      continue;
    }

    const zone = find(op.zone);
    if (!zone) {
      skipped.push('Una de las zonas ya no está en el mapa.');
      continue;
    }
    if (zone.locked && op.op !== 'recolor') {
      skipped.push(`«${zone.name}» está bloqueada.`);
      continue;
    }
    const scale = map.venue?.scale ?? DEFAULT_SCALE;
    const stage = stageCenter(map);
    const before = zoneCapacity(zone);
    const grow = (from: SeatMapSection, to: SeatMapSection, side: 'front' | 'back') => {
      if (to.seats.length <= from.seats.length) return put(to);
      const result = putWithRoom(map, to, side, stage, scale);
      map = result.map;
      for (const name of result.moved) shifted.add(name);
    };
    switch (op.op) {
      case 'rename':
        put({ ...zone, name: op.name, slug: slugify(op.name) });
        done.push(`«${zone.name}» ahora se llama «${op.name}»`);
        break;
      case 'recolor':
        put({ ...zone, color: op.color });
        done.push(`Color nuevo en «${zone.name}»`);
        break;
      case 'remove':
        map = { ...map, sections: map.sections.filter((z) => z.id !== zone.id) };
        done.push(`Se quitó «${zone.name}» (${fmt(before)} lugares)`);
        break;
      case 'set_capacity':
        grow(zone, resizeZone(zone, op.count, stage, scale, ids), 'back');
        done.push(`«${zone.name}»: de ${fmt(before)} a ${fmt(op.count)} lugares`);
        break;
      case 'add_rows': {
        if (!zone.seats.length) {
          skipped.push(`«${zone.name}» es de pie: no tiene filas.`);
          break;
        }
        const grown = grownRows(zone, op.count, op.side, stage, scale, ids);
        grow(zone, { ...zone, blocks: undefined, seats: [...zone.seats, ...grown] }, op.side);
        done.push(
          `«${zone.name}»: ${op.count} ${op.count === 1 ? 'fila' : 'filas'} más (${fmt(before + grown.length)} lugares)`
        );
        break;
      }
      case 'remove_rows': {
        const rows = rowsOf(zone, stage);
        if (rows.length <= op.count) {
          skipped.push(`«${zone.name}» tiene ${rows.length} filas: no se quitaron ${op.count}.`);
          break;
        }
        const cut = op.side === 'back' ? rows.slice(-op.count) : rows.slice(0, op.count);
        const gone = new Set(cut.flatMap((row) => row.seats.map((seat) => seat.id)));
        const seats = zone.seats.filter((seat) => !gone.has(seat.id));
        put({ ...zone, blocks: undefined, seats });
        done.push(
          `«${zone.name}»: ${op.count} ${op.count === 1 ? 'fila' : 'filas'} menos (${fmt(seats.length)} lugares)`
        );
        break;
      }
      case 'move': {
        const points = zonePoints(zone);
        if (!points.length) {
          skipped.push(`«${zone.name}» no tiene dibujo que mover.`);
          break;
        }
        const away = awayFrom(stage, centroid(points));
        const right = rightOf(away);
        const dir = {
          from_stage: away,
          to_stage: { x: -away.x, y: -away.y },
          right,
          left: { x: -right.x, y: -right.y },
        }[op.side];
        const dx = dir.x * op.meters * scale;
        const dy = dir.y * op.meters * scale;
        put(shiftZone(zone, dx, dy));
        done.push(`«${zone.name}» se movió ${op.meters} m`);
        break;
      }
      case 'convert': {
        if (zone.seats.length > 0 === op.seated) {
          skipped.push(`«${zone.name}» ya es ${op.seated ? 'con butacas' : 'de pie'}.`);
          break;
        }
        const count = op.count ?? before;
        if (!zonePoints(zone).length || !count) {
          skipped.push(`«${zone.name}» no tiene dibujo.`);
          break;
        }
        put(convertZone(zone, op.seated, count, stage, scale, ids));
        done.push(
          `«${zone.name}» ahora es ${op.seated ? 'con butacas' : 'de pie'} (${fmt(count)} lugares)`
        );
        break;
      }
    }
  }

  const total = map.sections.reduce((sum, zone) => sum + zoneCapacity(zone), 0);
  if (total > MAX_SEATS) {
    return { map: source, done: [], skipped: [`El mapa pasaría de ${fmt(MAX_SEATS)} lugares.`] };
  }
  if (!done.length) return { map: source, done, skipped };
  if (shifted.size) {
    const names = [...shifted].map((name) => `«${name}»`).join(', ');
    done.push(`Se ${shifted.size === 1 ? 'recorrió' : 'recorrieron'} ${names} para hacer lugar`);
  }
  const scale = map.venue?.scale ?? DEFAULT_SCALE;
  const before = collisionKeys(source, scale);
  for (const [key, names] of collisionKeys(map, scale)) {
    if (!before.has(key)) skipped.push(`Revisa ${names}: quedaron encimadas.`);
  }
  map = uniqueSlugs(map);
  if (map.sections.length) {
    const b = computeMapBounds(map, 40);
    map = { ...map, viewport: { minX: b.minX, minY: b.minY, width: b.width, height: b.height } };
  }
  return { map, done, skipped };
}
