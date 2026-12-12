import type { SeatMapSection, SeatMapSeat } from '@boletera/shared';

/**
 * Transformación libre de una sección del plano: girar, ensanchar, dar fondo, inclinar, curvar
 * y reflejar. Todo se mide en el marco de la propia sección mirando al escenario: «ancho» es a lo
 * largo de las filas y «fondo» hacia atrás, así que curvar siempre abre el abanico hacia el
 * escenario, venga la sección de donde venga. Las butacas giran con la deformación: cada una
 * sigue mirando hacia donde miraba su fila.
 */
export type SectionTransform = {
  /** Giro en grados (sentido del reloj en pantalla). */
  rotate: number;
  /** Ancho a lo largo de las filas, 1 = igual. */
  width: number;
  /** Fondo (separación entre filas), 1 = igual. */
  depth: number;
  /** Inclinación de las filas en grados (paralelogramo). */
  skew: number;
  /** Curvatura en grados que abarca toda la sección; positivo abraza el escenario. */
  bend: number;
  /** Reflejo de izquierda a derecha. */
  mirror: boolean;
};

export const IDENTITY_TRANSFORM: SectionTransform = {
  rotate: 0,
  width: 1,
  depth: 1,
  skew: 0,
  bend: 0,
  mirror: false,
};

export type Pt = { x: number; y: number };

export function isIdentityTransform(t: SectionTransform): boolean {
  return (
    t.rotate === 0 && t.width === 1 && t.depth === 1 && t.skew === 0 && t.bend === 0 && !t.mirror
  );
}

/** Solo giro: los bloques paramétricos pueden seguir vivos (se gira su origen y su orientación). */
export function isRigidTransform(t: SectionTransform): boolean {
  return t.width === 1 && t.depth === 1 && t.skew === 0 && t.bend === 0 && !t.mirror;
}

const RAD = Math.PI / 180;
const q = (n: number) => Math.round(n * 100) / 100;

/** Orientación (convención del plano: 0 = mira hacia arriba, +90 = mira a la derecha). */
export function facingDeg(from: Pt, to: Pt): number {
  return Math.atan2(to.x - from.x, -(to.y - from.y)) / RAD;
}

function facingVec(deg: number): Pt {
  return { x: Math.sin(deg * RAD), y: -Math.cos(deg * RAD) };
}

export function sectionPivot(sec: SeatMapSection): Pt {
  const pts: Pt[] = sec.seats.length
    ? sec.seats
    : (sec.shape?.points ?? []).map(([x, y]) => ({ x, y }));
  if (!pts.length) return { x: 0, y: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * Marco local de la sección: origen en el pivote, eje −v hacia el escenario. Devuelve el ángulo
 * del marco y el ancho a lo largo de las filas (para que la curvatura no dependa del tamaño).
 */
export function sectionFrame(sec: SeatMapSection, stage: Pt | null, pivot = sectionPivot(sec)) {
  const beta = stage ? facingDeg(pivot, stage) : 0;
  const c = Math.cos(-beta * RAD);
  const s = Math.sin(-beta * RAD);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  const pts: Pt[] = sec.seats.length
    ? sec.seats
    : (sec.shape?.points ?? []).map(([x, y]) => ({ x, y }));
  for (const p of pts) {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    const u = dx * c - dy * s;
    const v = dx * s + dy * c;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  if (!Number.isFinite(minU)) {
    minU = maxU = minV = maxV = 0;
  }
  return { pivot, beta, minU, maxU, minV, maxV };
}

/** Función punto → punto de la transformación (en coordenadas del plano). */
export function makeTransformer(
  t: SectionTransform,
  frame: ReturnType<typeof sectionFrame>
): (p: Pt) => Pt {
  const { pivot, beta } = frame;
  const toL = { c: Math.cos(-beta * RAD), s: Math.sin(-beta * RAD) };
  const back = beta + t.rotate;
  const toW = { c: Math.cos(back * RAD), s: Math.sin(back * RAD) };
  const span = Math.max(1, frame.maxU - frame.minU);
  const theta = t.bend * RAD;
  const front = frame.minV * t.depth;
  const deep = Math.max(1, (frame.maxV - frame.minV) * t.depth);
  let R = Math.abs(theta) > 1e-4 ? (span * t.width) / theta : 0;
  // Curva hacia atrás: el centro queda detrás de la sección; nunca dentro de ella (se doblaría).
  if (R < 0) R = Math.min(R, -deep * 1.1);
  const k = Math.tan(Math.max(-75, Math.min(75, t.skew)) * RAD);
  return (p) => {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    let u = dx * toL.c - dy * toL.s;
    let v = dx * toL.s + dy * toL.c;
    if (t.mirror) u = -u;
    u *= t.width;
    v *= t.depth;
    u += v * k;
    if (R !== 0) {
      // Abanico: cada fila se vuelve un arco con centro del lado del escenario, medido desde la
      // primera fila (así ninguna fila cruza el centro y se voltea).
      const a = u / R;
      const r = R + (v - front);
      u = r * Math.sin(a);
      v = front + r * Math.cos(a) - R;
    }
    return {
      x: pivot.x + u * toW.c - v * toW.s,
      y: pivot.y + u * toW.s + v * toW.c,
    };
  };
}

function placeSeat(seat: SeatMapSeat, x: number, y: number, rot: number): SeatMapSeat {
  const elev = seat.elevation ?? seat.position?.y ?? 0;
  const rotation = q((((rot % 360) + 540) % 360) - 180);
  return {
    ...seat,
    x: q(x),
    y: q(y),
    rotation,
    position: { x: q(x), y: elev, z: q(y) },
    rotation3d: { x: seat.rotation3d?.x ?? 0, y: rotation, z: seat.rotation3d?.z ?? 0 },
    coord3d: {
      x: q(x),
      y: elev,
      z: q(y),
      pitch: seat.rotation3d?.x ?? seat.coord3d?.pitch,
      roll: seat.rotation3d?.z ?? seat.coord3d?.roll,
    },
  };
}

/**
 * Aplica la transformación a butacas, contorno y bloques de una sección. Con giro puro los
 * bloques paramétricos se conservan; con cualquier deformación la sección pasa a forma libre
 * (los bloques ya no describen las butacas).
 */
export function transformSection(
  sec: SeatMapSection,
  t: SectionTransform,
  stage: Pt | null,
  frame = sectionFrame(sec, stage)
): SeatMapSection {
  if (isIdentityTransform(t)) return sec;
  const f = makeTransformer(t, frame);
  const seats = sec.seats.map((seat) => {
    const p = f(seat);
    // La orientación sigue a la fila: se transforma un punto un poco delante de la butaca.
    const face = facingVec(seat.rotation ?? seat.rotation3d?.y ?? frame.beta);
    const ahead = f({ x: seat.x + face.x * 4, y: seat.y + face.y * 4 });
    return placeSeat(seat, p.x, p.y, facingDeg(p, ahead));
  });
  const shape = sec.shape?.points
    ? {
        ...sec.shape,
        // Con deformación se densifica el contorno para que sus lados también se curven.
        points: densify(sec.shape.points, isRigidTransform(t) ? 1 : 12).map(([x, y]) => {
          const p = f({ x, y });
          return [q(p.x), q(p.y)] as [number, number];
        }),
      }
    : sec.shape;
  let blocks = sec.blocks;
  if (blocks?.length) {
    if (isRigidTransform(t)) {
      blocks = blocks.map((b) => {
        const o = f(b.origin);
        return { ...b, origin: { x: q(o.x), y: q(o.y) }, yaw: q((b.yaw ?? 0) + t.rotate) };
      });
    } else {
      blocks = undefined;
    }
  }
  return { ...sec, seats, shape, blocks };
}

function densify(points: [number, number][], n: number): [number, number][] {
  if (n <= 1 || points.length < 2) return points;
  const out: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  return out;
}

/** Gira cada butaca para que mire al escenario sin moverla. */
export function faceSectionToStage(sec: SeatMapSection, stage: Pt): SeatMapSection {
  return {
    ...sec,
    seats: sec.seats.map((seat) => placeSeat(seat, seat.x, seat.y, facingDeg(seat, stage))),
  };
}
