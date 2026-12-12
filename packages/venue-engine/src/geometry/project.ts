import type {
  ResolvedVenueScene,
  ProjectedScene2D,
  ProjectedScene3D,
  ProjectedSeat3D,
  SectionPlate3D,
} from './types';

/** Project resolved geometry into SVG/plan drawables (identity in map space). */
export function projectTo2D(scene: ResolvedVenueScene): ProjectedScene2D {
  return {
    seats: scene.seats.map((s) => ({
      id: s.id,
      sectionId: s.sectionId,
      levelId: s.levelId,
      x: s.x,
      y: s.y,
      rotation: s.rotation ?? s.rotation3d.y,
      label: s.label,
      row: s.row,
      color: s.sectionColor,
      tier: s.tier,
      visibility: s.visibility,
    })),
    sections: scene.sections,
    stage: scene.stage,
    aisles: scene.aisles,
    obstacles: scene.obstacles,
    stairs: scene.stairs,
    exits: scene.exits,
    furniture: scene.furniture,
    bounds: scene.bounds,
  };
}

/** Tope de butacas que se proyectan al 3D (estadio grande). */
export const MAX_SEATS_3D = 60000;

/**
 * Paso típico entre butacas vecinas en el plano (mediana de la distancia a la más cercana de
 * una muestra). Sirve para dibujar butacas y gradas del tamaño correcto a cualquier escala.
 */
export function estimateSeatSize(seats: { x: number; y: number }[]): number {
  if (seats.length < 2) return 22;
  const step = Math.max(1, Math.floor(seats.length / 160));
  const sample = seats.filter((_, i) => i % step === 0);
  const cell = 60;
  const grid = new Map<string, { x: number; y: number }[]>();
  for (const s of seats) {
    const k = `${Math.floor(s.x / cell)},${Math.floor(s.y / cell)}`;
    const list = grid.get(k) ?? [];
    list.push(s);
    grid.set(k, list);
  }
  const dists: number[] = [];
  for (const s of sample) {
    let best = Infinity;
    const gx = Math.floor(s.x / cell);
    const gy = Math.floor(s.y / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const o of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
          if (o === s) continue;
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d > 0.5 && d < best) best = d;
        }
    if (Number.isFinite(best)) dists.push(best);
  }
  if (!dists.length) return 22;
  dists.sort((a, b) => a - b);
  return dists[Math.floor(dists.length / 2)]!;
}

export type ProjectTo3DOptions = {
  maxSeats?: number;
  /** Target world size for the longer plan axis */
  worldSpan?: number;
  /**
   * Fallback elevation per row index when seats lack authored elevation
   * (already applied in resolve; kept as scale factor for world Y).
   */
  elevationScale?: number;
};

/** Shared plan→world frame so overlays stay aligned with projected seats. */
export type PlanProjectionFrame = {
  scale: number;
  cx: number;
  cy: number;
  elevScale: number;
  minY: number;
  maxY: number;
};

export function getPlanProjectionFrame(
  scene: ResolvedVenueScene,
  opts?: ProjectTo3DOptions
): PlanProjectionFrame | null {
  // Sin tope práctico: un recinto real tiene miles de butacas (antes se cortaba en 1,200 y el
  // 3D enseñaba una sola zona).
  const max = opts?.maxSeats ?? MAX_SEATS_3D;
  const worldSpan = opts?.worldSpan ?? 13;
  const list = scene.seats.slice(0, max);
  if (list.length < 1) return null;

  const xs = list.map((s) => s.x);
  const ys = list.map((s) => s.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = worldSpan / Math.max(w, h);
  // La altura usa la misma escala que el plano: con un factor fijo un recinto grande salía
  // aplastado o, uno chico, con gradas de pared.
  const elevScale = opts?.elevationScale ?? scale;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { scale, cx, cy, elevScale, minY, maxY };
}

export function mapPointToWorld3D(
  frame: PlanProjectionFrame,
  x: number,
  y: number,
  elevY = 0.08
): [number, number, number] {
  return [(x - frame.cx) * frame.scale, elevY, (y - frame.cy) * frame.scale];
}

/**
 * Uniform plan projection: map (x,y) → world (px,pz), elevation → py.
 * Does not invent bowl wedges — visualization must not re-layout.
 */
export function projectTo3D(
  scene: ResolvedVenueScene,
  opts?: ProjectTo3DOptions
): ProjectedScene3D {
  const frame = getPlanProjectionFrame(scene, opts);

  if (!frame) {
    return {
      seats: [],
      plates: [],
      stageZ: -6.6,
      aisles: [],
      obstacles: [],
      stairs: [],
      exits: [],
      furniture: [],
      focusPoints: [],
    };
  }

  const { scale, cx, cy, elevScale, minY } = frame;
  const max = opts?.maxSeats ?? MAX_SEATS_3D;
  const list = scene.seats.slice(0, max);

  const stage = scene.stage;
  const stageWorld = stage
    ? {
        x: (stage.x + stage.width / 2 - cx) * scale,
        // Base del escenario en el piso; su alto real va aparte (antes flotaba 0.35 arriba).
        y: 0,
        height: Math.max(0.05, (stage.elevation ?? 40) * elevScale),
        // Con fondo conocido, el centro del escenario (antes se tomaba su borde trasero).
        z: (stage.y + (stage.depth ?? 0) / 2 - cy) * scale,
        width: stage.width * scale,
        depth: stage.depth ? stage.depth * scale : Math.max(1.2, stage.width * scale * 0.22),
        rotation: ((stage.rotation ?? 0) * Math.PI) / 180,
      }
    : undefined;

  const stageZ = stageWorld?.z ?? (minY - cy) * scale - 1.4;
  const stageTarget = stageWorld ? { x: stageWorld.x, z: stageWorld.z } : { x: 0, z: stageZ };

  const bySection = new Map<string, typeof list>();
  for (const s of list) {
    const arr = bySection.get(s.sectionId) ?? [];
    arr.push(s);
    bySection.set(s.sectionId, arr);
  }

  const plates: SectionPlate3D[] = [];
  const seats: ProjectedSeat3D[] = [];

  Array.from(bySection.entries()).forEach(([key, group], secIdx) => {
    const color = group[0]?.sectionColor ?? '#737373';
    const gxs = group.map((s) => s.x);
    const gys = group.map((s) => s.y);
    const gMinX = Math.min(...gxs);
    const gMaxX = Math.max(...gxs);
    const gMinY = Math.min(...gys);
    const gMaxY = Math.max(...gys);
    const gcx = (gMinX + gMaxX) / 2;
    const gcy = (gMinY + gMaxY) / 2;

    plates.push({
      name: group[0]?.sectionName ?? key,
      color,
      levelId: group[0]?.levelId,
      center: [(gcx - cx) * scale, 0.04, (gcy - cy) * scale],
      width: Math.max((gMaxX - gMinX) * scale, 1.2),
      depth: Math.max((gMaxY - gMinY) * scale, 1.0),
      rotY: 0,
      height: 0.1,
    });

    for (const seat of group) {
      const px = (seat.x - cx) * scale;
      const pz = (seat.y - cy) * scale;
      const authoredElev = seat.elevation ?? seat.position.y;
      const py = 0.16 + authoredElev * elevScale;

      // La butaca 3D mira a −z con rotY = 0, es decir, mira hacia (−sin rotY, −cos rotY).
      const towardStage = Math.atan2(px - stageTarget.x, pz - stageTarget.z);
      const yawDeg = seat.rotation3d.y;
      const hasAuthoredYaw = seat.rotation != null || seat.rotation3d.y !== 0;
      let rotY = towardStage;
      if (hasAuthoredYaw && Number.isFinite(yawDeg)) {
        // El giro del plano 2D va en sentido de las manecillas con «y» hacia abajo: en 3D es π − giro.
        // Así la fila queda paralela a su curva; si aun así diera la espalda al escenario (plantillas con
        // otra convención), se voltea media vuelta. Antes se usaba el giro tal cual y en las arenas
        // hasta la mitad de las butacas quedaban volteadas.
        const authored = Math.PI - (yawDeg * Math.PI) / 180;
        const fx = -Math.sin(authored);
        const fz = -Math.cos(authored);
        const tx = stageTarget.x - px;
        const tz = stageTarget.z - pz;
        rotY = fx * tx + fz * tz >= 0 ? authored : authored + Math.PI;
      }
      const rotX = ((seat.rotation3d.x || 0) * Math.PI) / 180;
      const rotZ = ((seat.rotation3d.z || 0) * Math.PI) / 180;

      seats.push({
        id: seat.id,
        label: seat.label,
        section: seat.sectionName,
        row: seat.row,
        color,
        tier: seat.tier,
        levelId: seat.levelId,
        px,
        py,
        pz,
        rotX,
        rotY,
        rotZ,
        rowIndex: seat.rowIndex,
        sectionIndex: secIdx,
        visibility: seat.visibility,
      });
    }
  });

  const aisles = scene.aisles.map((a) => ({
    id: a.id,
    width: a.width,
    levelId: a.levelId,
    points: a.points.map(
      ([x, y]) => [(x - cx) * scale, 0.02, (y - cy) * scale] as [number, number, number]
    ),
  }));

  const obstacles = scene.obstacles.map((o) => ({
    id: o.id,
    type: o.type,
    height: o.height ?? 1.2,
    levelId: o.levelId,
    points: o.points.map(
      ([x, y]) => [(x - cx) * scale, 0.02, (y - cy) * scale] as [number, number, number]
    ),
  }));

  const stairs = scene.stairs.map((s) => ({
    id: s.id,
    kind: s.kind ?? 'stairs',
    width: s.width,
    fromLevelId: s.fromLevelId,
    toLevelId: s.toLevelId,
    points: s.points.map(
      ([x, y]) => [(x - cx) * scale, 0.04, (y - cy) * scale] as [number, number, number]
    ),
  }));

  const exits = scene.exits.map((e) => ({
    id: e.id,
    label: e.label,
    width: e.width,
    levelId: e.levelId,
    points: e.points.map(
      ([x, y]) => [(x - cx) * scale, 0.05, (y - cy) * scale] as [number, number, number]
    ),
  }));

  const furniture = (scene.furniture ?? []).map((f) => {
    const elev = f.type === 'led' ? 1.4 : f.type === 'speaker' ? 0.9 : 0.55;
    return {
      id: f.id,
      type: f.type,
      label: f.type,
      rotation: f.rotation,
      levelId: f.levelId,
      position: [(f.x - cx) * scale, elev, (f.y - cy) * scale] as [number, number, number],
    };
  });

  const defaultFocusZ = (stage?.elevation ?? 40) * elevScale + 1.1;
  const focusPoints = (scene.map.venue?.focusPoints ?? []).map((f) => ({
    id: f.id,
    label: f.label,
    levelId: f.levelId,
    position: [
      (f.x - cx) * scale,
      f.z != null && Number.isFinite(f.z) ? f.z * elevScale + 0.35 : defaultFocusZ,
      (f.y - cy) * scale,
    ] as [number, number, number],
  }));

  return {
    seats,
    plates,
    stageZ,
    seatSize: estimateSeatSize(list) * scale,
    stage: stageWorld,
    aisles,
    obstacles,
    stairs,
    exits,
    furniture,
    focusPoints,
  };
}
