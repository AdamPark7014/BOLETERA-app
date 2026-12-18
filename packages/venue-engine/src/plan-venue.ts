import type { SeatMapData, SeatMapLevel, SeatMapSeat, SeatMapSection } from '@boletera/shared';
import { numberRow, rowLabelAt } from './geometry/numbering';
import {
  auditAccessibility,
  ensureAccessibleSpaces,
  generateAccessibleSpaces,
} from './geometry/accessibility';
import { REAL_VENUE_UNITS_PER_METER } from './real-venues';

/**
 * Plano a partir de un dibujo (foto, PDF o croquis del recinto).
 *
 * La IA solo LEE el dibujo y devuelve un `PlanBrief`: dónde está el escenario y qué zonas hay,
 * cada una como un polígono en coordenadas de 0 a 1000 sobre la imagen, si es de butacas o de
 * pie, su nivel y su escalón de precio. Este motor dibuja todo lo demás: escala real (butaca de
 * 50 cm, fila de 86 cm), filas concéntricas mirando al escenario recortadas a cada polígono,
 * pasillos, alturas por nivel y el aforo exacto que pidió el administrador.
 */

const M = REAL_VENUE_UNITS_PER_METER;
const SEAT_PITCH = 22;
const ROW_PITCH = 38;
/** Área de suelo que ocupa una butaca con su parte de pasillo, en unidades del mapa². */
const SEAT_FOOTPRINT = SEAT_PITCH * ROW_PITCH * 1.22;
/** Personas de pie por metro² en una pista general (norma habitual de 2 a 2.5). */
const GA_PER_M2 = 2.2;

export type PlanZone = {
  name: string;
  /** Polígono sobre la imagen, coordenadas 0–1000 (x a la derecha, y hacia abajo). */
  points: [number, number][];
  /** false = de pie (pista general): sin butacas, con aforo. */
  seated: boolean;
  /** 0 = piso, 1 = primer balcón o gradería… */
  level?: number;
  /** 1 = la más cara. */
  priceRank?: number;
  /** Aforo de la zona si el dibujo lo dice. */
  capacity?: number;
};

export type PlanBrief = {
  /** Aforo total que pidió el administrador (butacas + de pie). */
  capacity: number;
  /** Escenario o cancha como rectángulo sobre la imagen (0–1000). */
  stage: { x: number; y: number; width: number; height: number };
  stageKind?: 'stage' | 'field';
  zones: PlanZone[];
  /** Nombres de los niveles en orden (0 = piso). */
  levelNames?: string[];
};

const ZONE_TONES = ['#D8C08A', '#C6A56D', '#C9847A', '#B07A4F', '#9C86B8', '#8EAFD0', '#8EAE96'];

function polygonArea(points: [number, number][]) {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % points.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

function inside(x: number, y: number, poly: [number, number][]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function edgeDistance(x: number, y: number, poly: [number, number][]) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!;
    const [bx, by] = poly[(i + 1) % poly.length]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

function slugify(name: string, used: Set<string>) {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'zona';
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  used.add(slug);
  return slug;
}

/**
 * Llena un polígono con filas en arco alrededor del escenario. Cada fila es un círculo de
 * radio fijo (como en un recinto de verdad) recortado al polígono, con un margen de media
 * butaca a la orilla; los tramos sueltos de menos de 2 butacas se descartan.
 */
function fillPolygon(
  poly: [number, number][],
  focus: { x: number; y: number },
  opts: {
    prefix: string;
    elevation: number;
    rake: number;
    aisleEvery: number;
    /** Escenario o cancha (con su orilla): ahí nunca va una butaca. */
    exclude?: { x0: number; y0: number; x1: number; y1: number };
    /** Palcos angostos: sin margen a la orilla y con filas de una butaca. */
    tight?: boolean;
  }
): SeatMapSeat[] {
  const margin = opts.tight ? 0 : SEAT_PITCH * 0.55;
  const dists = poly.map(([x, y]) => Math.hypot(x - focus.x, y - focus.y));
  // Si el escenario cae dentro del polígono (gradas alrededor de una cancha) el radio mínimo
  // es 0: la primera fila arranca en la orilla interior.
  const rMin = inside(focus.x, focus.y, poly)
    ? SEAT_PITCH
    : Math.max(SEAT_PITCH, Math.min(...dists) * 0.98);
  const rMax = Math.max(...dists);
  const seats: SeatMapSeat[] = [];
  let rowIndex = 0;
  for (let r = rMin; r <= rMax; r += ROW_PITCH / 2) {
    const step = SEAT_PITCH / r;
    // Tramos contiguos de puntos dentro del polígono a lo largo del círculo.
    const runs: { a: number; x: number; y: number }[][] = [];
    let run: { a: number; x: number; y: number }[] = [];
    const n = Math.ceil((Math.PI * 2) / step);
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI + i * step;
      const x = focus.x + Math.cos(a) * r;
      const y = focus.y + Math.sin(a) * r;
      const ex = opts.exclude;
      const onStage = ex ? x > ex.x0 && x < ex.x1 && y > ex.y0 && y < ex.y1 : false;
      const ok = !onStage && inside(x, y, poly) && edgeDistance(x, y, poly) >= margin;
      if (ok) run.push({ a, x, y });
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    // El círculo da la vuelta en ±π: une el último tramo con el primero si se tocan.
    if (runs.length > 1) {
      const first = runs[0]!;
      const last = runs[runs.length - 1]!;
      if (
        first[0]!.a <= -Math.PI + step * 1.5 &&
        last[last.length - 1]!.a >= Math.PI - step * 1.5
      ) {
        runs[0] = [...last, ...first];
        runs.pop();
      }
    }
    const usable = runs.filter((rr) => rr.length >= (opts.tight ? 1 : 2));
    if (!usable.length) continue;
    // Solo cuenta como fila si quedó alguna butaca: así las letras no saltan.
    const label = rowLabelAt(rowIndex);
    const elevation = opts.elevation + rowIndex * opts.rake;
    let seq = 0;
    for (const rr of usable) {
      // Pasillo cada `aisleEvery` butacas en filas largas: una butaca libre en medio.
      const picked = rr.filter(
        (_, i) => opts.aisleEvery <= 0 || (i + 1) % (opts.aisleEvery + 1) !== 0
      );
      const numbers = numberRow(picked.length, label, { startSeatNumber: seq + 1 });
      picked.forEach((p, i) => {
        const yaw = (p.a * 180) / Math.PI + 90;
        seats.push({
          id: `${opts.prefix}-${label}-${numbers[i]!.number}`,
          label: numbers[i]!.label,
          row: label,
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          rotation: yaw,
          elevation,
          position: { x: p.x, y: elevation, z: p.y },
          rotation3d: { x: 0, y: yaw, z: 0 },
          coord3d: { x: p.x, y: elevation, z: p.y },
        });
      });
      seq += picked.length;
    }
    rowIndex += 1;
    r += ROW_PITCH / 2; // la siguiente fila va una fila completa detrás
  }
  return seats;
}

/** Quita butacas hasta `capacity`: primero de las zonas más baratas y más lejanas al escenario. */
function trimTo(sections: SeatMapSection[], capacity: number, focus: { x: number; y: number }) {
  const all = sections.flatMap((sec) => sec.seats.map((seat) => ({ sec, seat })));
  const excess = all.length - capacity;
  if (excess <= 0) return;
  all.sort(
    (a, b) =>
      (b.sec.priceRank ?? 9) - (a.sec.priceRank ?? 9) ||
      Math.hypot(b.seat.x - focus.x, b.seat.y - focus.y) -
        Math.hypot(a.seat.x - focus.x, a.seat.y - focus.y)
  );
  const drop = new Set(all.slice(0, excess).map((r) => r.seat));
  for (const sec of sections) sec.seats = sec.seats.filter((s) => !drop.has(s));
}

/**
 * Ajusta el total quitando a cada zona la misma proporción (sus butacas más lejanas). Antes todo salía de la
 * zona más barata y una grada chica podía desaparecer del mapa. Las de aforo escrito en el plano no se tocan.
 */
function trimEvenly(
  sections: SeatMapSection[],
  fixed: ReadonlySet<SeatMapSection>,
  capacity: number,
  focus: { x: number; y: number }
) {
  const free = sections.filter((sec) => !fixed.has(sec) && sec.seats.length > 0);
  const total = free.reduce((n, sec) => n + sec.seats.length, 0);
  const kept = sections.reduce((n, sec) => n + (fixed.has(sec) ? sec.seats.length : 0), 0);
  const target = capacity - kept;
  if (total <= target || target < free.length) return;
  const shares = free.map((sec) => {
    const exact = (sec.seats.length * target) / total;
    return { sec, count: Math.max(1, Math.floor(exact)), rest: exact % 1 };
  });
  let left = target - shares.reduce((n, s) => n + s.count, 0);
  for (const s of [...shares].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    s.count += 1;
    left -= 1;
  }
  for (const s of shares) trimTo([s.sec], s.count, focus);
}

/** Valida y acota un `PlanBrief` (sale de un modelo: nunca se confía en él). */
export function sanitizePlanBrief(raw: unknown, capacity: number): PlanBrief | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const clamp = (v: unknown) => Math.max(0, Math.min(1000, Number(v) || 0));
  const st = (o.stage ?? {}) as Record<string, unknown>;
  const stage = {
    x: clamp(st.x),
    y: clamp(st.y),
    width: Math.max(10, clamp(st.width)),
    height: Math.max(10, clamp(st.height)),
  };
  const zonesRaw = Array.isArray(o.zones) ? o.zones : [];
  const zones: PlanZone[] = [];
  for (const z of zonesRaw.slice(0, 60)) {
    if (!z || typeof z !== 'object') continue;
    const zz = z as Record<string, unknown>;
    const pts = Array.isArray(zz.points) ? zz.points : [];
    const points = pts
      .map((p) => (Array.isArray(p) ? ([clamp(p[0]), clamp(p[1])] as [number, number]) : null))
      .filter((p): p is [number, number] => Boolean(p))
      .slice(0, 64);
    if (points.length < 3 || polygonArea(points) < 40) continue;
    const name =
      String(zz.name ?? '')
        .trim()
        .slice(0, 40) || `Zona ${zones.length + 1}`;
    const level = Number(zz.level);
    const rank = Number(zz.priceRank);
    const cap = Number(zz.capacity);
    zones.push({
      name,
      points,
      seated: zz.seated !== false,
      level: Number.isFinite(level) ? Math.max(0, Math.min(4, Math.round(level))) : 0,
      priceRank: Number.isFinite(rank) ? Math.max(1, Math.min(8, Math.round(rank))) : undefined,
      capacity: Number.isFinite(cap) && cap > 0 ? Math.round(cap) : undefined,
    });
  }
  if (!zones.length) return null;
  const levelNames = Array.isArray(o.levelNames)
    ? o.levelNames
        .map((n) => String(n).trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 5)
    : undefined;
  return {
    capacity: Math.round(Math.max(20, Math.min(120000, capacity))),
    stage,
    stageKind: o.stageKind === 'field' ? 'field' : 'stage',
    zones,
    levelNames,
  };
}

/**
 * Dibuja el plano completo a partir de lo que la IA leyó del dibujo. El aforo sale exacto:
 * se busca la escala del dibujo (metros por unidad de la imagen) que hace caber las butacas y
 * luego se recortan las sobrantes, parejo entre zonas.
 */
export function generateFromPlan(brief: PlanBrief, opts: { idPrefix?: string } = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'plano';
  const total = brief.capacity;
  const used = new Set<string>();
  const seatedZones = brief.zones.filter((z) => z.seated);
  const gaZones = brief.zones.filter((z) => !z.seated);

  // Aforo de pie: el que diga el dibujo o, si no, el que quepa sin pasarse del total.
  const gaDeclared = gaZones.reduce((n, z) => n + (z.capacity ?? 0), 0);
  const seatedDeclared = seatedZones.reduce((n, z) => n + (z.capacity ?? 0), 0);
  const seatedArea = seatedZones.reduce((n, z) => n + polygonArea(z.points), 0);
  const gaArea = gaZones.reduce((n, z) => n + polygonArea(z.points), 0);
  let gaTarget = gaDeclared;
  if (!gaTarget && gaZones.length) {
    // Sin dato: la pista se lleva la parte del total que le toca por área, como mínimo 15 %.
    const share = seatedZones.length ? gaArea / (gaArea + seatedArea) : 1;
    gaTarget = Math.round(total * Math.max(0.15, Math.min(0.6, share)));
    if (seatedDeclared) gaTarget = Math.max(0, total - seatedDeclared);
  }
  gaTarget = Math.min(gaTarget, total);
  const seatedTarget = seatedZones.length ? total - gaTarget : 0;
  if (!seatedZones.length) gaTarget = total;

  const stageCenter = {
    x: brief.stage.x + brief.stage.width / 2,
    y: brief.stage.y + brief.stage.height / 2,
  };
  // Las butacas miran al frente del escenario (el borde que da a las zonas), no a su centro.
  const zonesCenter = (() => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const z of seatedZones.length ? seatedZones : gaZones)
      for (const [x, y] of z.points) {
        sx += x;
        sy += y;
        n++;
      }
    return n ? { x: sx / n, y: sy / n } : stageCenter;
  })();
  const field = brief.stageKind === 'field';
  const focusImg = field
    ? stageCenter
    : {
        x: Math.max(brief.stage.x, Math.min(brief.stage.x + brief.stage.width, zonesCenter.x)),
        y: Math.max(brief.stage.y, Math.min(brief.stage.y + brief.stage.height, zonesCenter.y)),
      };

  // Escala inicial por área y luego se ajusta hasta que caben las butacas pedidas.
  let k = seatedArea > 0 ? Math.sqrt((seatedTarget * SEAT_FOOTPRINT) / seatedArea) : M * 0.12;
  if (!seatedZones.length && gaArea > 0) {
    // Solo de pie: la escala sale de la densidad (2.2 personas por m²).
    k = Math.sqrt(gaTarget / GA_PER_M2 / gaArea) * M;
  }
  const levelCount = Math.max(1, ...brief.zones.map((z) => (z.level ?? 0) + 1));
  const toMap = (p: [number, number]): [number, number] => [
    (p[0] - focusImg.x) * k,
    (p[1] - focusImg.y) * k,
  ];

  const stageExclude = () => {
    const [x0, y0] = toMap([brief.stage.x, brief.stage.y]);
    const [x1, y1] = toMap([brief.stage.x + brief.stage.width, brief.stage.y + brief.stage.height]);
    const m = 1.5 * M;
    return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
  };

  let sections: SeatMapSection[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    used.clear();
    sections = seatedZones.map((z, i) => {
      const poly = z.points.map(toMap);
      const level = z.level ?? 0;
      const slug = slugify(z.name, used);
      const fill = {
        prefix: `${prefix}-${slug}`,
        elevation: level === 0 ? 0.15 * M : level * 3.4 * M,
        rake: level === 0 ? 0.12 * M : 0.38 * M,
        aisleEvery: 0,
        exclude: stageExclude(),
      };
      let seats = fillPolygon(poly, { x: 0, y: 0 }, fill);
      if (!seats.length) seats = fillPolygon(poly, { x: 0, y: 0 }, { ...fill, tight: true });
      return {
        id: `${prefix}-sec-${slug}`,
        name: z.name,
        slug,
        color: ZONE_TONES[((z.priceRank ?? i + 1) - 1) % ZONE_TONES.length]!,
        priceRank: z.priceRank ?? Math.min(6, level + 1),
        levelId: `nivel-${level}`,
        rake: level === 0 ? 0.12 * M : 0.38 * M,
        seatPitch: SEAT_PITCH,
        rowPitch: ROW_PITCH,
        curvature: 1,
        seats,
      };
    });
    // Una zona con aforo escrito cuenta solo hasta su aforo: el resto lo ponen las demás.
    const made = sections.reduce(
      (n, s, i) => n + Math.min(s.seats.length, seatedZones[i]!.capacity ?? Infinity),
      0
    );
    const full = sections.every(
      (s, i) => seatedZones[i]!.capacity && s.seats.length >= seatedZones[i]!.capacity!
    );
    if (!seatedTarget || made >= seatedTarget || full) break;
    k *= Math.min(1.35, Math.sqrt(seatedTarget / Math.max(1, made)) * 1.03);
  }

  // Aforo por zona si el dibujo lo trae; lo que sobre se reparte parejo entre las demás.
  const declared = new Set<SeatMapSection>();
  for (const [i, z] of seatedZones.entries()) {
    const sec = sections[i]!;
    if (!z.capacity) continue;
    declared.add(sec);
    if (sec.seats.length > z.capacity) trimTo([sec], z.capacity, { x: 0, y: 0 });
  }
  trimEvenly(sections, declared, seatedTarget, { x: 0, y: 0 });
  trimTo(sections, seatedTarget, { x: 0, y: 0 });

  // Zonas de pie con su contorno y su parte del aforo.
  const gaSections: SeatMapSection[] = gaZones.map((z, i) => {
    const slug = slugify(z.name, used);
    const area = polygonArea(z.points);
    const cap = z.capacity ?? Math.round((gaTarget * area) / Math.max(1, gaArea));
    return {
      id: `${prefix}-sec-${slug}`,
      name: z.name,
      slug,
      color: ZONE_TONES[((z.priceRank ?? i + 1) - 1) % ZONE_TONES.length]!,
      priceRank: z.priceRank ?? 2,
      levelId: `nivel-${z.level ?? 0}`,
      capacity: Math.max(1, cap),
      shape: { points: z.points.map(toMap).map(([x, y]) => [Math.round(x), Math.round(y)]) },
      seats: [],
    };
  });
  // Cuadra el total exacto si hubo redondeos en las zonas de pie.
  const seatedNow = sections.reduce((n, s) => n + s.seats.length, 0);
  const gaNow = gaSections.reduce((n, s) => n + (s.capacity ?? 0), 0);
  const gap = total - seatedNow - gaNow;
  if (gaSections.length && gap !== 0)
    gaSections[0]!.capacity = Math.max(1, gaSections[0]!.capacity! + gap);

  const all = [...sections.filter((s) => s.seats.length > 0), ...gaSections];
  const levels: SeatMapLevel[] = Array.from({ length: levelCount }, (_, i) => ({
    id: `nivel-${i}`,
    name: brief.levelNames?.[i] ?? (i === 0 ? 'Planta' : `Nivel ${i + 1}`),
    elevation: i === 0 ? 0 : i * 3.4 * M,
    zIndex: i,
  }));
  const [sx, sy] = toMap([brief.stage.x, brief.stage.y]);
  const stage = {
    x: Math.round(sx),
    y: Math.round(sy),
    width: Math.round(brief.stage.width * k),
    depth: Math.round(brief.stage.height * k),
    kind: field ? ('field' as const) : ('stage' as const),
    elevation: field ? 0 : Math.round(1.4 * M),
  };
  const xs: number[] = [stage.x, stage.x + stage.width];
  const ys: number[] = [stage.y, stage.y + stage.depth];
  for (const s of all) {
    for (const seat of s.seats) {
      xs.push(seat.x);
      ys.push(seat.y);
    }
    for (const [x, y] of s.shape?.points ?? []) {
      xs.push(x);
      ys.push(y);
    }
  }
  const pad = 2 * M;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const map: SeatMapData = {
    version: 3,
    sections: all,
    viewport: {
      minX,
      minY,
      width: Math.max(...xs) + pad - minX,
      height: Math.max(...ys) + pad - minY,
    },
    venue: { units: 'map', scale: M, levels, stage },
  };
  // Cupo legal de plazas para silla de ruedas desde el primer momento (si no, el mapa nace con un
  // error que impide guardarlo). Se marcan butacas existentes: el aforo no cambia.
  let withAccess = ensureAccessibleSpaces(map);
  const missing = auditAccessibility(withAccess);
  const short = missing.requiredWheelchairSpaces - missing.wheelchairSpaces;
  if (short > 0) {
    // El reparto proporcional redondea hacia abajo: lo que falte va a la zona sentada más grande.
    const biggest = withAccess.sections.reduce((a, b) => (b.seats.length > a.seats.length ? b : a));
    const fixed = generateAccessibleSpaces(biggest, { count: short }).section;
    withAccess = {
      ...withAccess,
      sections: withAccess.sections.map((sec) => (sec.id === fixed.id ? fixed : sec)),
    };
  }
  return withAccess;
}
