import type { SeatMapData, SeatMapLevel, SeatMapSeat, SeatMapSection } from '@boletera/shared';
import { generateCurvedRow, generateStraightRow } from './geometry/generators';
import { numberRow, rowLabelAt } from './geometry/numbering';

/**
 * Recintos reales a escala.
 *
 * Las plantillas genéricas (arena, teatro…) sirven para empezar un plano; estos son recintos
 * concretos de Puebla con su aforo, sus zonas con los nombres que usa la taquilla y su
 * geometría en metros: 44 unidades del mapa = 1 m (butaca de 50 cm, fila de 86 cm). Cada
 * butaca lleva su altura real (`elevation`, `position.y`) y su nivel (`levelId`) para que la
 * vista 3D levante las gradas y la vista desde el asiento sea creíble.
 *
 * Fuentes del aforo y de las zonas (consultadas el 12-12-2026):
 * - Auditorio Metropolitano: 5,634 butacas (cifra pública más citada; hay fuentes con 5,834 y ~5,000); zonas
 *   VIP, Preferente izq./der., Lunetas, Balcón inferior, Balcón central y Balcón superior.
 * - Auditorio GNP Seguros: 7,500 en configuración de concierto y 10,500 en 360° (sitio oficial);
 *   zonas Vivir es Increíble, Ruedo VIP y Gradería de 1.º, 2.º y 3.er nivel, con «visibilidad
 *   limitada» junto al escenario.
 * La forma exacta butaca por butaca no es pública: la geometría es una reconstrucción fiel en
 * proporciones (abanico frontal en el Metropolitano, anillo de tres niveles en el GNP).
 */

/** Unidades del mapa por metro en los recintos reales. */
export const REAL_VENUE_UNITS_PER_METER = 44;
const M = REAL_VENUE_UNITS_PER_METER;
const SEAT_PITCH = 22; // 0.50 m
const ROW_PITCH = 38; // 0.86 m

export type RealVenueId =
  | 'auditorio-metropolitano'
  | 'auditorio-gnp-concierto'
  | 'auditorio-gnp-360'
  | 'arena-cdmx-concierto'
  | 'arena-monterrey-deportes'
  | 'arena-monterrey-concierto'
  | 'teatro-metropolitan'
  | 'teatro-degollado'
  | 'auditorio-citibanamex'
  | 'auditorio-citibanamex-pista';

export type RealVenueInfo = {
  id: RealVenueId;
  name: string;
  city: string;
  state: string;
  address: string;
  /** Aforo publicado por el recinto. */
  officialCapacity: number;
  configuration: string;
};

export const REAL_VENUES: RealVenueInfo[] = [
  {
    id: 'auditorio-metropolitano',
    name: 'Auditorio Metropolitano',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Calle Sirio 2926, Puebla',
    officialCapacity: 5634,
    configuration: 'Teatro con escenario frontal',
  },
  {
    id: 'auditorio-gnp-concierto',
    name: 'Auditorio GNP Seguros',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Av. Unidad Deportiva 2202, Puebla',
    officialCapacity: 7500,
    configuration: 'Concierto con escenario al fondo',
  },
  {
    id: 'auditorio-gnp-360',
    name: 'Auditorio GNP Seguros',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Av. Unidad Deportiva 2202, Puebla',
    officialCapacity: 10500,
    configuration: '360° con escenario al centro',
  },
  {
    id: 'arena-cdmx-concierto',
    name: 'Arena Ciudad de México',
    city: 'Ciudad de México',
    state: 'CDMX',
    address: 'Av. de las Granjas 800, Santa Bárbara, Azcapotzalco, CDMX',
    officialCapacity: 22300,
    configuration: 'Concierto con pista general y escenario al fondo',
  },
  {
    id: 'arena-monterrey-deportes',
    name: 'Arena Monterrey',
    city: 'Monterrey',
    state: 'Nuevo León',
    address: 'Av. Francisco I. Madero 2500 Pte., Centro, Monterrey, N. L.',
    officialCapacity: 17599,
    configuration: 'Deportes con cancha al centro',
  },
  {
    id: 'arena-monterrey-concierto',
    name: 'Arena Monterrey',
    city: 'Monterrey',
    state: 'Nuevo León',
    address: 'Av. Francisco I. Madero 2500 Pte., Centro, Monterrey, N. L.',
    officialCapacity: 17599,
    configuration: 'Concierto con cancha numerada y escenario al fondo',
  },
  {
    id: 'teatro-metropolitan',
    name: 'Teatro Metropólitan',
    city: 'Ciudad de México',
    state: 'CDMX',
    address: 'Av. Independencia 90, Centro, CDMX',
    officialCapacity: 3165,
    configuration: 'Teatro con escenario frontal',
  },
  {
    id: 'teatro-degollado',
    name: 'Teatro Degollado',
    city: 'Guadalajara',
    state: 'Jalisco',
    address: 'Belén s/n, Centro Histórico, Guadalajara, Jal.',
    officialCapacity: 1027,
    configuration: 'Teatro a la italiana: luneta en herradura y palcos',
  },
  {
    id: 'auditorio-citibanamex',
    name: 'Auditorio Citibanamex',
    city: 'Monterrey',
    state: 'Nuevo León',
    address: 'Av. Fundidora y Adolfo Prieto s/n, Parque Fundidora, Monterrey, N. L.',
    officialCapacity: 8000,
    configuration: 'Auditorio con luneta numerada y dos balcones',
  },
  {
    id: 'auditorio-citibanamex-pista',
    name: 'Auditorio Citibanamex',
    city: 'Monterrey',
    state: 'Nuevo León',
    address: 'Av. Fundidora y Adolfo Prieto s/n, Parque Fundidora, Monterrey, N. L.',
    officialCapacity: 8000,
    configuration: 'Auditorio con pista general al frente',
  },
];

type Opts = { idPrefix?: string };

type Wedge = {
  name: string;
  slug: string;
  color: string;
  priceRank: number;
  /** Ángulos de pantalla en grados: 0 = derecha, 90 = abajo. a0 < a1. */
  a0: number;
  a1: number;
  restricted?: boolean;
};

type Band = {
  levelId: string;
  radius: number;
  rows: number;
  /** Altura de la primera fila, en unidades del mapa. */
  baseElevation: number;
  /** Subida por fila, en unidades del mapa. */
  rake: number;
  wedges: Wedge[];
  /** Pasillo entre cuñas en unidades del mapa. */
  aisle?: number;
  /** Tope de butacas de la banda: la última fila se recorta al centro. */
  maxSeats?: number;
};

/** Butacas antes de ajustar al aforo publicado (para calibrar las filas). */
export const RAW_COUNT: Record<string, number> = {};

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Llena una banda de filas concéntricas alrededor de `center`. Cada cuña conserva su ángulo y
 * deja un pasillo radial con la vecina; todas las cuñas de la banda comparten filas, así el
 * borde trasero queda parejo como en un recinto de verdad.
 */
function fillBand(prefix: string, center: { x: number; y: number }, band: Band): SeatMapSection[] {
  const aisle = band.aisle ?? 1.2 * M;
  const totalArc = band.wedges.reduce((n, w) => n + rad(w.a1 - w.a0), 0);
  let budget = band.maxSeats ?? Number.POSITIVE_INFINITY;
  return band.wedges.map((w) => {
    const share = rad(w.a1 - w.a0) / totalArc;
    let wedgeBudget = Number.isFinite(budget)
      ? Math.round((band.maxSeats ?? 0) * share)
      : Number.POSITIVE_INFINITY;
    const mid = rad((w.a0 + w.a1) / 2);
    const seats: SeatMapSeat[] = [];
    for (let r = 0; r < band.rows && wedgeBudget > 0; r++) {
      const radius = band.radius + r * ROW_PITCH;
      const usable = rad(w.a1 - w.a0) * radius - aisle;
      let count = Math.max(1, Math.floor(usable / SEAT_PITCH) + 1);
      count = Math.min(count, wedgeBudget);
      wedgeBudget -= count;
      const span = count > 1 ? ((count - 1) * SEAT_PITCH) / radius : 0;
      const elevation = band.baseElevation + r * band.rake;
      const row = generateCurvedRow({
        center,
        radius,
        count,
        span,
        startAngle: mid - span / 2,
        seatPitch: SEAT_PITCH,
        elevation,
        rowLabel: rowLabelAt(r),
        idPrefix: `${prefix}-${w.slug}`,
        tier: r < 3 && w.priceRank <= 2 ? 'premium' : 'standard',
      });
      for (const seat of row) {
        seat.levelId = band.levelId;
        if (w.restricted) seat.visibility = { restrictedView: true };
        seats.push(seat);
      }
    }
    budget -= seats.length;
    return {
      id: `${prefix}-sec-${w.slug}`,
      name: w.name,
      slug: w.slug,
      color: w.color,
      priceRank: w.priceRank,
      levelId: band.levelId,
      rake: band.rake,
      seatPitch: SEAT_PITCH,
      rowPitch: ROW_PITCH,
      curvature: 1,
      seats,
    };
  });
}

/** Butacas de piso en filas rectas dentro de un círculo (ruedo), con pasillo al centro. */
function floorBlock(
  prefix: string,
  opts: {
    name: string;
    slug: string;
    color: string;
    priceRank: number;
    /** Centro del ruedo. */
    center: { x: number; y: number };
    /** Radio útil del ruedo (ya con el margen del barandal). */
    radius: number;
    yStart: number;
    rows: number;
    centerAisle: number;
    /** Ancho máximo de cada medio bloque. */
    maxHalfWidth?: number;
  }
): SeatMapSection {
  const seats: SeatMapSeat[] = [];
  for (let r = 0; r < opts.rows; r++) {
    const y = opts.yStart + r * ROW_PITCH;
    const dy = y - opts.center.y;
    if (Math.abs(dy) >= opts.radius) break;
    const half = Math.min(
      Math.sqrt(opts.radius * opts.radius - dy * dy),
      opts.maxHalfWidth ?? Number.POSITIVE_INFINITY
    );
    const perSide = Math.floor((half - opts.centerAisle / 2) / SEAT_PITCH);
    if (perSide < 2) continue;
    const label = rowLabelAt(r);
    const width = (perSide - 1) * SEAT_PITCH;
    const left = generateStraightRow({
      origin: { x: opts.center.x - opts.centerAisle / 2 - width / 2, y },
      count: perSide,
      seatPitch: SEAT_PITCH,
      rowLabel: label,
      idPrefix: `${prefix}-${opts.slug}`,
      tier: opts.priceRank <= 1 ? 'premium' : 'standard',
    });
    const right = generateStraightRow({
      origin: { x: opts.center.x + opts.centerAisle / 2 + width / 2, y },
      count: perSide,
      seatPitch: SEAT_PITCH,
      rowLabel: label,
      idPrefix: `${prefix}-${opts.slug}`,
      startNumber: perSide + 1,
      tier: opts.priceRank <= 1 ? 'premium' : 'standard',
    });
    for (const seat of [...left, ...right]) {
      seat.levelId = 'ruedo';
      seat.elevation = 0;
      seat.position = { x: seat.x, y: 0, z: seat.y };
      seats.push(seat);
    }
  }
  return {
    id: `${prefix}-sec-${opts.slug}`,
    name: opts.name,
    slug: opts.slug,
    color: opts.color,
    priceRank: opts.priceRank,
    levelId: 'ruedo',
    rake: 0,
    seatPitch: SEAT_PITCH,
    rowPitch: ROW_PITCH,
    seats,
  };
}

function bounds(sections: SeatMapSection[], extra: { x: number; y: number }[] = [], pad = 2 * M) {
  const pts = [...sections.flatMap((s) => s.seats), ...extra];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  return {
    minX,
    minY,
    width: Math.max(...xs) + pad - minX,
    height: Math.max(...ys) + pad - minY,
  };
}

// Colores por escalón de precio (mismo escalón, mismo color), sobrios sobre negro.
const TONE = {
  platinum: '#D8C08A',
  gold: '#C6A56D',
  bronze: '#B07A4F',
  rose: '#C9847A',
  steel: '#8EAFD0',
  sage: '#8EAE96',
  plum: '#9C86B8',
  stone: '#A39E94',
};

/**
 * Auditorio Metropolitano (Puebla), 5,634 butacas.
 * Escenario arriba; planta baja en abanico (VIP y Preferentes al frente, Lunetas atrás) y dos
 * balcones escalonados detrás.
 */
export function generateAuditorioMetropolitano(opts: Opts = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'metro';
  const center = { x: 0, y: 0 }; // centro del proscenio
  const side = (a0: number, a1: number) => ({ a0, a1 });
  const band1: Band = {
    levelId: 'planta-baja',
    radius: 7 * M,
    rows: 15,
    baseElevation: 0.3 * M,
    rake: 0.14 * M,
    wedges: [
      {
        name: 'Preferente Derecho',
        slug: 'preferente-der',
        color: TONE.gold,
        priceRank: 2,
        ...side(20, 58),
      },
      { name: 'VIP', slug: 'vip', color: TONE.platinum, priceRank: 1, ...side(58, 122) },
      {
        name: 'Preferente Izquierdo',
        slug: 'preferente-izq',
        color: TONE.gold,
        priceRank: 2,
        ...side(122, 160),
      },
    ],
  };
  const band2: Band = {
    levelId: 'planta-baja',
    radius: band1.radius + band1.rows * ROW_PITCH + 1.8 * M,
    rows: 14,
    baseElevation: band1.baseElevation + band1.rows * band1.rake + 0.4 * M,
    rake: 0.2 * M,
    wedges: [
      {
        name: 'Luneta Derecha',
        slug: 'luneta-der',
        color: TONE.bronze,
        priceRank: 3,
        ...side(22, 60),
      },
      {
        name: 'Luneta Central',
        slug: 'luneta-central',
        color: TONE.rose,
        priceRank: 3,
        ...side(60, 120),
      },
      {
        name: 'Luneta Izquierda',
        slug: 'luneta-izq',
        color: TONE.bronze,
        priceRank: 3,
        ...side(120, 158),
      },
    ],
  };
  const band3: Band = {
    levelId: 'balcon-inferior',
    radius: band2.radius + band2.rows * ROW_PITCH + 2.6 * M,
    rows: 9,
    baseElevation: 5.6 * M,
    rake: 0.38 * M,
    wedges: [
      {
        name: 'Balcón Inferior Derecho',
        slug: 'balcon-inf-der',
        color: TONE.steel,
        priceRank: 4,
        ...side(28, 62),
      },
      {
        name: 'Balcón Central',
        slug: 'balcon-central',
        color: TONE.sage,
        priceRank: 4,
        ...side(62, 118),
      },
      {
        name: 'Balcón Inferior Izquierdo',
        slug: 'balcon-inf-izq',
        color: TONE.steel,
        priceRank: 4,
        ...side(118, 152),
      },
    ],
  };
  const band4: Band = {
    levelId: 'balcon-superior',
    radius: band3.radius + band3.rows * ROW_PITCH + 2.2 * M,
    rows: 9,
    baseElevation: 10.4 * M,
    rake: 0.42 * M,
    wedges: [
      {
        name: 'Balcón Superior Derecho',
        slug: 'balcon-sup-der',
        color: TONE.plum,
        priceRank: 5,
        ...side(32, 64),
      },
      {
        name: 'Balcón Superior Central',
        slug: 'balcon-sup-central',
        color: TONE.plum,
        priceRank: 5,
        ...side(64, 116),
      },
      {
        name: 'Balcón Superior Izquierdo',
        slug: 'balcon-sup-izq',
        color: TONE.plum,
        priceRank: 5,
        ...side(116, 148),
      },
    ],
  };
  const sections = [band1, band2, band3, band4].flatMap((b) => fillBand(prefix, center, b));
  RAW_COUNT.metro = sections.reduce((n, s) => n + s.seats.length, 0);
  trimToCapacity(sections, 5634);

  const stageWidth = 20 * M;
  const stageDepth = 12 * M;
  const stage = {
    x: center.x - stageWidth / 2,
    y: center.y - stageDepth,
    width: stageWidth,
    depth: stageDepth,
  };
  const levels: SeatMapLevel[] = [
    { id: 'planta-baja', name: 'Planta baja', elevation: 0, zIndex: 0 },
    { id: 'balcon-inferior', name: 'Balcón inferior', elevation: band3.baseElevation, zIndex: 1 },
    { id: 'balcon-superior', name: 'Balcón superior', elevation: band4.baseElevation, zIndex: 2 },
  ];
  return finish(sections, stage, 'stage', levels, 1.2 * M);
}

/**
 * Auditorio GNP Seguros (Puebla). Ruedo circular con butacas de piso y tres niveles de gradería
 * alrededor. En concierto (7,500) el escenario va al fondo del ruedo y la gradería de detrás
 * del escenario no se vende; en 360° (10,500) el escenario va al centro.
 */
export function generateAuditorioGnp(
  opts: Opts & { config?: 'concierto' | '360' } = {}
): SeatMapData {
  const config = opts.config ?? 'concierto';
  const prefix = opts.idPrefix ?? (config === '360' ? 'gnp360' : 'gnp');
  const center = { x: 0, y: 0 };
  const ruedo = 25 * M; // radio del ruedo
  const sections: SeatMapSection[] = [];
  let stage: { x: number; y: number; width: number; depth: number };

  if (config === 'concierto') {
    const stageWidth = 20 * M;
    const stageDepth = 11 * M;
    stage = { x: -stageWidth / 2, y: -ruedo + 2 * M, width: stageWidth, depth: stageDepth };
    const front = stage.y + stageDepth + 3 * M; // valla y foso de seguridad
    const vie = floorBlock(prefix, {
      name: 'Vivir es Increíble',
      slug: 'vivir-es-increible',
      color: TONE.platinum,
      priceRank: 1,
      center,
      radius: ruedo - 1.5 * M,
      yStart: front,
      rows: 12,
      centerAisle: 2 * M,
      maxHalfWidth: 13 * M,
    });
    const lastVie = Math.max(...vie.seats.map((s) => s.y));
    const ruedoVip = floorBlock(prefix, {
      name: 'Ruedo VIP',
      slug: 'ruedo-vip',
      color: TONE.gold,
      priceRank: 2,
      center,
      radius: ruedo - 1.5 * M,
      yStart: lastVie + ROW_PITCH + 2 * M,
      rows: 60,
      centerAisle: 2 * M,
      maxHalfWidth: 20 * M,
    });
    sections.push(vie, ruedoVip);
  } else {
    const size = 14 * M;
    stage = { x: -size / 2, y: -size / 2, width: size, depth: size };
    // Cuatro bloques de piso alrededor del escenario central, en anillo.
    sections.push(
      ...fillBand(prefix, center, {
        levelId: 'ruedo',
        radius: 11 * M,
        rows: 16,
        baseElevation: 0,
        rake: 0,
        aisle: 3 * M,
        wedges: [
          {
            name: 'Ruedo VIP · A',
            slug: 'ruedo-vip-a',
            color: TONE.platinum,
            priceRank: 1,
            a0: -45,
            a1: 45,
          },
          {
            name: 'Ruedo VIP · B',
            slug: 'ruedo-vip-b',
            color: TONE.platinum,
            priceRank: 1,
            a0: 45,
            a1: 135,
          },
          {
            name: 'Ruedo VIP · C',
            slug: 'ruedo-vip-c',
            color: TONE.platinum,
            priceRank: 1,
            a0: 135,
            a1: 225,
          },
          {
            name: 'Ruedo VIP · D',
            slug: 'ruedo-vip-d',
            color: TONE.platinum,
            priceRank: 1,
            a0: 225,
            a1: 315,
          },
        ],
      })
    );
  }

  // Gradería: 3 niveles. En concierto se omite el arco detrás del escenario (arriba, 270°).
  const gap = config === 'concierto' ? 42 : 0; // medio arco sin butacas detrás del escenario
  const limited = config === 'concierto' ? 30 : 0; // grados de visibilidad limitada junto al escenario
  const g1 = { radius: ruedo + 1.5 * M, rows: 7 };
  const g2 = { radius: g1.radius + g1.rows * ROW_PITCH + 3 * M, rows: 6 };
  const g3 = { radius: g2.radius + g2.rows * ROW_PITCH + 3 * M, rows: 5 };
  const levels = [
    {
      n: 1,
      id: 'grada-1',
      label: '1er nivel',
      ...g1,
      base: 1.2 * M,
      rake: 0.4 * M,
      color: TONE.rose,
      rank: 3,
      cut: 12,
    },
    {
      n: 2,
      id: 'grada-2',
      label: '2do nivel',
      ...g2,
      base: 1.2 * M + g1.rows * 0.4 * M + 3.6 * M,
      rake: 0.45 * M,
      color: TONE.steel,
      rank: 4,
      cut: 12,
    },
    {
      n: 3,
      id: 'grada-3',
      label: '3er nivel',
      ...g3,
      base: 1.2 * M + g1.rows * 0.4 * M + 7.2 * M + g2.rows * 0.45 * M,
      rake: 0.5 * M,
      color: TONE.sage,
      rank: 5,
      cut: 14,
    },
  ];
  for (const lv of levels) {
    const start = 270 + gap;
    const end = 270 + 360 - gap;
    const total = end - start;
    const wedges: Wedge[] = [];
    for (let i = 0; i < lv.cut; i++) {
      const a0 = start + (total * i) / lv.cut;
      const a1 = start + (total * (i + 1)) / lv.cut;
      // Numeración de arena: 101, 102… en el primer nivel, 201… en el segundo.
      const code = String(lv.n * 100 + i + 1);
      const nearStage = limited > 0 && (a0 < start + limited || a1 > end - limited);
      wedges.push({
        name: nearStage ? `${lv.label} V. Limitada · ${code}` : `Gradería ${lv.label} · ${code}`,
        slug: `${nearStage ? 'vl-' : ''}grada-${code}`,
        color: nearStage ? TONE.stone : lv.color,
        priceRank: nearStage ? lv.rank + 1 : lv.rank,
        a0,
        a1,
        restricted: nearStage,
      });
    }
    sections.push(
      ...fillBand(prefix, center, {
        levelId: lv.id,
        radius: lv.radius,
        rows: lv.rows,
        baseElevation: lv.base,
        rake: lv.rake,
        wedges,
      })
    );
  }

  RAW_COUNT[config] = sections.reduce((n, s) => n + s.seats.length, 0);
  trimToCapacity(sections, config === '360' ? 10500 : 7500);
  const levelList: SeatMapLevel[] = [
    { id: 'ruedo', name: 'Ruedo', elevation: 0, zIndex: 0 },
    ...levels.map((lv, i) => ({
      id: lv.id,
      name: `Gradería ${lv.label}`,
      elevation: lv.base,
      zIndex: i + 1,
    })),
  ];
  return finish(
    sections.filter((s) => s.seats.length > 0),
    stage,
    'stage',
    levelList,
    1.6 * M
  );
}

/**
 * Deja el plano en el aforo publicado: quita butacas de las últimas filas de las zonas más
 * baratas (las del fondo), nunca de las del frente.
 */
function trimToCapacity(sections: SeatMapSection[], capacity: number) {
  const all = sections.flatMap((sec) => sec.seats);
  const excess = all.length - capacity;
  if (excess <= 0) return;
  // Se quitan las butacas más lejanas al centro del recinto (las orillas de las últimas filas
  // de arriba), repartidas entre todas las zonas: ninguna zona desaparece.
  const far = [...all].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y)).slice(0, excess);
  const drop = new Set(far);
  for (const sec of sections) sec.seats = sec.seats.filter((s) => !drop.has(s));
}

function finish(
  sections: SeatMapSection[],
  stage: { x: number; y: number; width: number; depth: number },
  kind: 'stage' | 'field',
  levels: SeatMapLevel[],
  stageElevation: number
): SeatMapData {
  const corners = [
    { x: stage.x, y: stage.y },
    { x: stage.x + stage.width, y: stage.y + stage.depth },
  ];
  return {
    version: 3,
    sections,
    viewport: bounds(sections, corners),
    venue: {
      units: 'map',
      scale: M,
      levels,
      stage: {
        x: Math.round(stage.x),
        y: Math.round(stage.y),
        width: Math.round(stage.width),
        depth: Math.round(stage.depth),
        kind,
        elevation: Math.round(stageElevation),
      },
    },
  };
}

/** Genera el plano de un recinto real por su id. */
export function generateRealVenue(id: RealVenueId, opts: Opts = {}): SeatMapData {
  switch (id) {
    case 'auditorio-metropolitano':
      return generateAuditorioMetropolitano(opts);
    case 'auditorio-gnp-360':
      return generateAuditorioGnp({ ...opts, config: '360' });
    case 'arena-cdmx-concierto':
      return generateArenaCdmx(opts);
    case 'arena-monterrey-deportes':
      return generateArenaMonterrey({ ...opts, config: 'deportes' });
    case 'arena-monterrey-concierto':
      return generateArenaMonterrey({ ...opts, config: 'concierto' });
    case 'teatro-metropolitan':
      return generateTeatroMetropolitan(opts);
    case 'teatro-degollado':
      return generateTeatroDegollado(opts);
    case 'auditorio-citibanamex':
      return generateAuditorioCitibanamex({ ...opts, pista: false });
    case 'auditorio-citibanamex-pista':
      return generateAuditorioCitibanamex({ ...opts, pista: true });
    case 'auditorio-gnp-concierto':
    default:
      return generateAuditorioGnp({ ...opts, config: 'concierto' });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Arenas, teatros y auditorios de CDMX, Monterrey y Guadalajara                              */
/* ------------------------------------------------------------------------------------------ */
/*
 * Fuentes (consultadas el 12-12-2026; la forma butaca por butaca no es pública, la geometría
 * es una reconstrucción en proporciones):
 * - Arena Ciudad de México: 22,300 personas (Time Out México, Wikipedia; Milenio cita ~22,000 en
 *   concierto). Aquí: pista general de pie y gradas numeradas de nivel 100 y 300.
 * - Arena Monterrey: 17,599 (Wikipedia, Indiehoy); zonas Cancha, Platino, Oro, General y Cielo.
 * - Teatro Metropólitan: 3,165 butacas (sitio de turismo de la CDMX); reparto Preferente A 869,
 *   Preferente B 925, Balcón C 348, D 530 y E 493 (ficha de renta de The Vendry, no oficial).
 * - Teatro Degollado: ~1,027 en la sala principal (guía de viaje, sin cifra oficial); luneta y
 *   palcos primeros, segundos y terceros (reglamento del Gobierno de Jalisco) y galería.
 * - Auditorio Citibanamex (Monterrey): ~8,000 sentados (Fever, Trek; Wikipedia da 8,200), operado
 *   por OCESA; el aforo cambia con el montaje.
 */

type RingSpec = {
  levelId: string;
  /** Medias medidas del contorno interior (rectángulo redondeado), en unidades del mapa. */
  halfW: number;
  halfH: number;
  corner: number;
  /** Distancia del contorno interior a la primera fila. */
  offset: number;
  rows: number;
  baseElevation: number;
  rake: number;
  /** Cuñas por ángulo de pantalla (0 = derecha, 90 = abajo; se permite pasar de 360). */
  wedges: Wedge[];
  aisle?: number;
  /** Filas de la cuña que cuentan como «frente» (tier premium). */
  premiumRows?: number;
  /** Agrupa butacas en palcos de n con un hueco entre palcos. */
  boxEvery?: number;
  boxGap?: number;
  rowName?: (r: number) => string;
};

/** Punto y normal hacia afuera del rectángulo redondeado, recorrido por longitud de arco. */
function roundedRectPath(A: number, B: number, R0: number) {
  const R = Math.max(0.01, Math.min(R0, A, B));
  const ex = A - R;
  const ey = B - R;
  const segs: { len: number; at: (u: number) => [number, number, number, number] }[] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    segs.push({ len, at: (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, nx, ny] });
  };
  const arc = (cx: number, cy: number, a0: number) => {
    segs.push({
      len: (Math.PI / 2) * R,
      at: (u) => {
        const a = a0 + u * (Math.PI / 2);
        return [cx + Math.cos(a) * R, cy + Math.sin(a) * R, Math.cos(a), Math.sin(a)];
      },
    });
  };
  edge(A, 0, A, ey, 1, 0);
  arc(ex, ey, 0);
  edge(ex, B, -ex, B, 0, 1);
  arc(-ex, ey, Math.PI / 2);
  edge(-A, ey, -A, -ey, -1, 0);
  arc(-ex, -ey, Math.PI);
  edge(-ex, -B, ex, -B, 0, -1);
  arc(ex, -ey, (3 * Math.PI) / 2);
  edge(A, -ey, A, 0, 1, 0);
  const total = segs.reduce((n, sg) => n + sg.len, 0);
  const at = (s: number) => {
    let rest = ((s % total) + total) % total;
    for (const sg of segs) {
      if (rest <= sg.len || sg === segs[segs.length - 1]) return sg.at(sg.len ? rest / sg.len : 0);
      rest -= sg.len;
    }
    return segs[0]!.at(0);
  };
  // Tabla ángulo polar → longitud de arco (el contorno es convexo y centrado: es monótona).
  const N = 720;
  const table: { s: number; deg: number }[] = [];
  let prev = 0;
  let turns = 0;
  for (let i = 0; i <= N; i++) {
    const s = (total * i) / N;
    const [x, y] = at(s);
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    if (i > 0 && deg + turns * 360 < prev - 180) turns++;
    const unwrapped = deg + turns * 360;
    table.push({ s, deg: unwrapped });
    prev = unwrapped;
  }
  const sAt = (deg: number) => {
    const turnsIn = Math.floor(deg / 360);
    const d = deg - turnsIn * 360;
    let lo = 0;
    let hi = table.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid]!.deg < d) lo = mid;
      else hi = mid;
    }
    const a = table[lo]!;
    const b = table[hi]!;
    const t = b.deg === a.deg ? 0 : (d - a.deg) / (b.deg - a.deg);
    return a.s + (b.s - a.s) * t + turnsIn * total;
  };
  return { total, at, sAt };
}

/** Gradas que siguen el contorno de una arena (rectángulo redondeado) en vez de un círculo. */
function fillRing(prefix: string, ring: RingSpec): SeatMapSection[] {
  const aisle = ring.aisle ?? 1.2 * M;
  return ring.wedges.map((w) => {
    const seats: SeatMapSeat[] = [];
    for (let r = 0; r < ring.rows; r++) {
      const d = ring.offset + r * ROW_PITCH;
      const path = roundedRectPath(ring.halfW + d, ring.halfH + d, ring.corner + d);
      const s0 = path.sAt(w.a0);
      const s1 = path.sAt(w.a1);
      const usable = s1 - s0 - aisle;
      if (usable <= SEAT_PITCH) continue;
      const every = ring.boxEvery ?? 0;
      const gap = ring.boxGap ?? 0;
      // Butacas que caben contando los huecos entre palcos.
      let count = Math.floor(usable / SEAT_PITCH) + 1;
      if (every > 0) {
        while (
          count > 1 &&
          (count - 1) * SEAT_PITCH + Math.floor((count - 1) / every) * gap > usable
        )
          count--;
      }
      const span =
        (count - 1) * SEAT_PITCH + (every > 0 ? Math.floor((count - 1) / every) * gap : 0);
      const start = (s0 + s1) / 2 - span / 2;
      const label = ring.rowName ? ring.rowName(r) : rowLabelAt(r);
      const numbers = numberRow(count, label);
      const elevation = ring.baseElevation + r * ring.rake;
      for (let i = 0; i < count; i++) {
        const s = start + i * SEAT_PITCH + (every > 0 ? Math.floor(i / every) * gap : 0);
        const [x, y, nx, ny] = path.at(s);
        const yaw = (Math.atan2(ny, nx) * 180) / Math.PI + 90;
        const n = numbers[i]!.number;
        const seat: SeatMapSeat = {
          id: `${prefix}-${w.slug}-${label}-${n}`,
          label: numbers[i]!.label,
          row: label,
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          rotation: yaw,
          tier: r < (ring.premiumRows ?? 3) && w.priceRank <= 2 ? 'premium' : 'standard',
          elevation,
          position: { x, y: elevation, z: y },
          rotation3d: { x: 0, y: yaw, z: 0 },
          coord3d: { x, y: elevation, z: y },
          levelId: ring.levelId,
        };
        if (w.restricted) seat.visibility = { restrictedView: true };
        if (every > 0) seat.metadata = { box: Math.floor(i / every) + 1 };
        seats.push(seat);
      }
    }
    return {
      id: `${prefix}-sec-${w.slug}`,
      name: w.name,
      slug: w.slug,
      color: w.color,
      priceRank: w.priceRank,
      levelId: ring.levelId,
      rake: ring.rake,
      seatPitch: SEAT_PITCH,
      rowPitch: ROW_PITCH,
      seats,
    };
  });
}

/**
 * Deja el plano en el aforo quitando primero de las zonas más baratas, de la fila más alta hacia
 * abajo y de las orillas hacia el centro: el frente y las zonas caras nunca pierden butacas.
 */
function trimCheapest(sections: SeatMapSection[], capacity: number) {
  const all = sections.flatMap((sec) => sec.seats.map((seat) => ({ sec, seat })));
  const excess = all.length - capacity;
  if (excess <= 0) return;
  const mid = new Map<SeatMapSection, number>();
  for (const sec of sections) {
    const xs = sec.seats.map((s) => s.x);
    mid.set(sec, xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0);
  }
  const ranked = [...all].sort(
    (a, b) =>
      (b.sec.priceRank ?? 9) - (a.sec.priceRank ?? 9) ||
      (b.seat.elevation ?? 0) - (a.seat.elevation ?? 0) ||
      Math.abs(b.seat.x - mid.get(b.sec)!) - Math.abs(a.seat.x - mid.get(a.sec)!)
  );
  const drop = new Set(ranked.slice(0, excess).map((r) => r.seat));
  for (const sec of sections) sec.seats = sec.seats.filter((s) => !drop.has(s));
}

/** Reparte un arco en `n` cuñas numeradas (101, 102…) con nombre y tono del nivel. */
function numberedWedges(opts: {
  from: number;
  to: number;
  n: number;
  first: number;
  name: (code: string) => string;
  slug: (code: string) => string;
  color: string;
  priceRank: number;
  /** Cuñas en las orillas (junto al escenario) con visibilidad limitada. */
  limitedEdge?: number;
}): Wedge[] {
  const out: Wedge[] = [];
  const step = (opts.to - opts.from) / opts.n;
  for (let i = 0; i < opts.n; i++) {
    const code = String(opts.first + i);
    const limited =
      (opts.limitedEdge ?? 0) > 0 && (i < opts.limitedEdge! || i >= opts.n - opts.limitedEdge!);
    out.push({
      name: limited ? `${opts.name(code)} · Visibilidad limitada` : opts.name(code),
      slug: `${limited ? 'vl-' : ''}${opts.slug(code)}`,
      color: limited ? TONE.stone : opts.color,
      priceRank: limited ? opts.priceRank + 1 : opts.priceRank,
      a0: opts.from + step * i,
      a1: opts.from + step * (i + 1),
      restricted: limited,
    });
  }
  return out;
}

/** Zona de admisión general (de pie): sin butacas, con contorno y aforo. */
function gaZone(
  prefix: string,
  opts: {
    name: string;
    slug: string;
    color: string;
    priceRank: number;
    levelId: string;
    capacity: number;
    points: [number, number][];
  }
): SeatMapSection {
  return {
    id: `${prefix}-sec-${opts.slug}`,
    name: opts.name,
    slug: opts.slug,
    color: opts.color,
    priceRank: opts.priceRank,
    levelId: opts.levelId,
    capacity: opts.capacity,
    shape: { points: opts.points.map(([x, y]) => [Math.round(x), Math.round(y)]) },
    seats: [],
  };
}

function rectPoints(x0: number, y0: number, x1: number, y1: number, r = 0): [number, number][] {
  if (r <= 0)
    return [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
  const pts: [number, number][] = [];
  const corners: [number, number, number][] = [
    [x1 - r, y0 + r, -90],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, 90],
    [x0 + r, y0 + r, 180],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= 4; k++) {
      const a = rad(a0 + (90 * k) / 4);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  return pts;
}

/**
 * Arena Ciudad de México (Azcapotzalco), 22,300 personas: escenario al fondo de la pista, pista
 * general de pie y dos anillos de gradas numeradas (nivel 100 y nivel 300) que siguen el contorno
 * rectangular de la arena. Detrás del escenario no se vende.
 */
export function generateArenaCdmx(opts: Opts = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'acdmx';
  const halfW = 22 * M;
  const halfH = 32 * M;
  const corner = 11 * M;
  const back = 44; // medio arco sin venta detrás del escenario (alrededor de 270°)
  const from = 270 + back;
  const to = 270 + 360 - back;
  const lower: RingSpec = {
    levelId: 'nivel-100',
    halfW,
    halfH,
    corner,
    offset: 2 * M,
    rows: 18,
    baseElevation: 1.4 * M,
    rake: 0.42 * M,
    wedges: [
      ...numberedWedges({
        from,
        to,
        n: 20,
        first: 101,
        name: (c) => `Platea ${c}`,
        slug: (c) => `platea-${c}`,
        color: TONE.gold,
        priceRank: 2,
        limitedEdge: 2,
      }),
    ],
  };
  // Frente del nivel 100 al centro: más caro.
  for (const w of lower.wedges) {
    const mid = (w.a0 + w.a1) / 2;
    if (!w.restricted && Math.abs(mid - 450) < 40) {
      w.color = TONE.platinum;
      w.priceRank = 1;
      w.name = w.name.replace('Platea', 'Platea Preferente');
    }
  }
  const lowerTop = 2 * M + lower.rows * ROW_PITCH;
  const upper: RingSpec = {
    levelId: 'nivel-300',
    halfW,
    halfH,
    corner,
    offset: lowerTop + 6.5 * M,
    rows: 20,
    baseElevation: 1.4 * M + lower.rows * lower.rake + 6 * M,
    rake: 0.5 * M,
    wedges: numberedWedges({
      from,
      to,
      n: 24,
      first: 301,
      name: (c) => `Nivel 300 · ${c}`,
      slug: (c) => `n300-${c}`,
      color: TONE.steel,
      priceRank: 4,
      limitedEdge: 2,
    }),
  };
  for (const w of upper.wedges) {
    const mid = (w.a0 + w.a1) / 2;
    if (!w.restricted && Math.abs(mid - 450) < 35) {
      w.color = TONE.rose;
      w.priceRank = 3;
    }
  }
  const sections = [...fillRing(prefix, lower), ...fillRing(prefix, upper)];
  const ga = 6000;
  trimCheapest(sections, 22300 - ga);

  const stageWidth = 22 * M;
  const stageDepth = 13 * M;
  const stage = { x: -stageWidth / 2, y: -halfH + 1 * M, width: stageWidth, depth: stageDepth };
  const pistaTop = stage.y + stageDepth + 3 * M;
  const pista = gaZone(prefix, {
    name: 'Pista General',
    slug: 'pista-general',
    color: TONE.bronze,
    priceRank: 2,
    levelId: 'pista',
    capacity: ga,
    points: rectPoints(-halfW + 1.5 * M, pistaTop, halfW - 1.5 * M, halfH - 1.5 * M, 8 * M),
  });
  const levels: SeatMapLevel[] = [
    { id: 'pista', name: 'Pista', elevation: 0, zIndex: 0 },
    { id: 'nivel-100', name: 'Nivel 100', elevation: lower.baseElevation, zIndex: 1 },
    { id: 'nivel-300', name: 'Nivel 300', elevation: upper.baseElevation, zIndex: 2 },
  ];
  return finish(
    [pista, ...sections.filter((s) => s.seats.length > 0)],
    stage,
    'stage',
    levels,
    1.8 * M
  );
}

/**
 * Arena Monterrey, 17,599. En deportes la cancha va al centro y las gradas la rodean completas;
 * en concierto el escenario va a un extremo, la cancha lleva sillas numeradas y detrás del
 * escenario no se vende. Zonas con los nombres de la taquilla: Cancha, Platino, Oro, General, Cielo.
 */
export function generateArenaMonterrey(
  opts: Opts & { config?: 'deportes' | 'concierto' } = {}
): SeatMapData {
  const config = opts.config ?? 'deportes';
  const prefix = opts.idPrefix ?? (config === 'deportes' ? 'amty' : 'amtyc');
  const halfW = 19 * M;
  const halfH = 29 * M;
  const corner = 9 * M;
  const back = config === 'concierto' ? 40 : 0;
  const from = 270 + back;
  const to = 270 + 360 - back;
  const limited = config === 'concierto' ? 2 : 0;
  const platino: RingSpec = {
    levelId: 'nivel-1',
    halfW,
    halfH,
    corner,
    offset: 1.5 * M,
    rows: 9,
    baseElevation: 1.2 * M,
    rake: 0.4 * M,
    wedges: numberedWedges({
      from,
      to,
      n: 16,
      first: 101,
      name: (c) => `Platino ${c}`,
      slug: (c) => `platino-${c}`,
      color: TONE.platinum,
      priceRank: config === 'deportes' ? 1 : 2,
      limitedEdge: limited,
    }),
  };
  const oro: RingSpec = {
    ...platino,
    offset: platino.offset + platino.rows * ROW_PITCH + 1.2 * M,
    rows: 10,
    baseElevation: platino.baseElevation + platino.rows * platino.rake + 0.6 * M,
    rake: 0.42 * M,
    wedges: numberedWedges({
      from,
      to,
      n: 16,
      first: 121,
      name: (c) => `Oro ${c}`,
      slug: (c) => `oro-${c}`,
      color: TONE.gold,
      priceRank: config === 'deportes' ? 2 : 3,
      limitedEdge: limited,
    }),
  };
  const upperOffset = oro.offset + oro.rows * ROW_PITCH + 6 * M;
  const upperBase = oro.baseElevation + oro.rows * oro.rake + 5.5 * M;
  const general: RingSpec = {
    levelId: 'nivel-2',
    halfW,
    halfH,
    corner,
    offset: upperOffset,
    rows: 8,
    baseElevation: upperBase,
    rake: 0.5 * M,
    wedges: numberedWedges({
      from,
      to,
      n: 20,
      first: 201,
      name: (c) => `General ${c}`,
      slug: (c) => `general-${c}`,
      color: TONE.steel,
      priceRank: config === 'deportes' ? 3 : 4,
      limitedEdge: limited,
    }),
  };
  const cielo: RingSpec = {
    ...general,
    offset: upperOffset + general.rows * ROW_PITCH + 1 * M,
    rows: 9,
    baseElevation: upperBase + general.rows * general.rake + 0.6 * M,
    rake: 0.52 * M,
    wedges: numberedWedges({
      from,
      to,
      n: 20,
      first: 301,
      name: (c) => `Cielo ${c}`,
      slug: (c) => `cielo-${c}`,
      color: TONE.sage,
      priceRank: config === 'deportes' ? 4 : 5,
      limitedEdge: limited,
    }),
  };
  const sections = [platino, oro, general, cielo].flatMap((ring) => fillRing(prefix, ring));
  let stage: { x: number; y: number; width: number; depth: number };
  let kind: 'stage' | 'field' = 'stage';
  const levels: SeatMapLevel[] = [];
  if (config === 'deportes') {
    // Cancha de básquetbol (28 × 15 m) con mesa de anotación; se ve desde todo el anillo.
    kind = 'field';
    stage = { x: -7.5 * M, y: -14 * M, width: 15 * M, depth: 28 * M };
    trimCheapest(sections, 17599);
    // Sillas de cancha (courtside) a los costados largos, la primera fila.
    for (const side of [-1, 1] as const) {
      const seats: SeatMapSeat[] = [];
      for (let r = 0; r < 2; r++) {
        const row = generateStraightRow({
          origin: { x: side * (8.6 * M + r * ROW_PITCH), y: 0 },
          count: 36,
          seatPitch: SEAT_PITCH,
          yaw: side === -1 ? 90 : -90,
          rowLabel: rowLabelAt(r),
          idPrefix: `${prefix}-courtside-${side === -1 ? 'oeste' : 'este'}`,
          tier: 'premium',
        });
        for (const seat of row) {
          seat.levelId = 'cancha';
          seat.elevation = 0;
          seat.position = { x: seat.x, y: 0, z: seat.y };
          seats.push(seat);
        }
      }
      sections.unshift({
        id: `${prefix}-sec-courtside-${side === -1 ? 'oeste' : 'este'}`,
        name: `Courtside ${side === -1 ? 'Oeste' : 'Este'}`,
        slug: `courtside-${side === -1 ? 'oeste' : 'este'}`,
        color: TONE.platinum,
        priceRank: 1,
        levelId: 'cancha',
        rake: 0,
        seatPitch: SEAT_PITCH,
        rowPitch: ROW_PITCH,
        seats,
      });
    }
    trimCheapest(sections, 17599);
    levels.push({ id: 'cancha', name: 'Cancha', elevation: 0, zIndex: 0 });
  } else {
    const stageWidth = 18 * M;
    const stageDepth = 11 * M;
    stage = { x: -stageWidth / 2, y: -halfH + 1 * M, width: stageWidth, depth: stageDepth };
    const cancha = floorBlock(prefix, {
      name: 'Cancha',
      slug: 'cancha',
      color: TONE.rose,
      priceRank: 1,
      center: { x: 0, y: 0 },
      radius: 60 * M,
      yStart: stage.y + stageDepth + 3 * M,
      rows: 60,
      centerAisle: 2.2 * M,
      maxHalfWidth: halfW - 2 * M,
    });
    cancha.seats = cancha.seats.filter((s) => s.y < halfH - 2 * M);
    for (const s of cancha.seats) s.levelId = 'cancha';
    cancha.levelId = 'cancha';
    sections.unshift(cancha);
    trimCheapest(sections, 17599);
    levels.push({ id: 'cancha', name: 'Cancha', elevation: 0, zIndex: 0 });
  }
  levels.push(
    { id: 'nivel-1', name: 'Platino y Oro', elevation: platino.baseElevation, zIndex: 1 },
    { id: 'nivel-2', name: 'General y Cielo', elevation: general.baseElevation, zIndex: 2 }
  );
  return finish(
    sections.filter((s) => s.seats.length > 0),
    stage,
    kind,
    levels,
    kind === 'field' ? 0 : 1.6 * M
  );
}

/**
 * Teatro Metropólitan (Centro, CDMX), 3,165 butacas: planta en abanico con Preferente A al frente
 * y Preferente B detrás; balcón con zonas C (centro), D y E (costados) según el reparto publicado.
 */
export function generateTeatroMetropolitan(opts: Opts = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'tmetro';
  const center = { x: 0, y: 0 };
  const band1: Band = {
    levelId: 'planta',
    radius: 5.5 * M,
    rows: 19,
    baseElevation: 0.3 * M,
    rake: 0.12 * M,
    maxSeats: 869,
    wedges: [
      {
        name: 'Preferente A Derecha',
        slug: 'pref-a-der',
        color: TONE.gold,
        priceRank: 2,
        a0: 28,
        a1: 62,
      },
      {
        name: 'Preferente A Centro',
        slug: 'pref-a-centro',
        color: TONE.platinum,
        priceRank: 1,
        a0: 62,
        a1: 118,
      },
      {
        name: 'Preferente A Izquierda',
        slug: 'pref-a-izq',
        color: TONE.gold,
        priceRank: 2,
        a0: 118,
        a1: 152,
      },
    ],
  };
  const band2: Band = {
    levelId: 'planta',
    radius: band1.radius + band1.rows * ROW_PITCH + 1.6 * M,
    rows: 16,
    baseElevation: band1.baseElevation + band1.rows * band1.rake + 0.4 * M,
    rake: 0.18 * M,
    maxSeats: 925,
    wedges: [
      {
        name: 'Preferente B Derecha',
        slug: 'pref-b-der',
        color: TONE.bronze,
        priceRank: 3,
        a0: 30,
        a1: 64,
      },
      {
        name: 'Preferente B Centro',
        slug: 'pref-b-centro',
        color: TONE.rose,
        priceRank: 3,
        a0: 64,
        a1: 116,
      },
      {
        name: 'Preferente B Izquierda',
        slug: 'pref-b-izq',
        color: TONE.bronze,
        priceRank: 3,
        a0: 116,
        a1: 150,
      },
    ],
  };
  const balconyR = band2.radius + band2.rows * ROW_PITCH + 1.5 * M;
  const balconyBase = 6.2 * M;
  const bandC: Band = {
    levelId: 'balcon',
    radius: balconyR,
    rows: 14,
    baseElevation: balconyBase,
    rake: 0.4 * M,
    maxSeats: 348,
    wedges: [
      { name: 'Balcón C', slug: 'balcon-c', color: TONE.steel, priceRank: 4, a0: 72, a1: 108 },
    ],
  };
  const bandD: Band = {
    ...bandC,
    maxSeats: 530,
    wedges: [
      { name: 'Balcón D', slug: 'balcon-d', color: TONE.sage, priceRank: 5, a0: 36, a1: 72 },
    ],
  };
  const bandE: Band = {
    ...bandC,
    maxSeats: 494,
    wedges: [
      { name: 'Balcón E', slug: 'balcon-e', color: TONE.sage, priceRank: 5, a0: 108, a1: 144 },
    ],
  };
  const sections = [band1, band2, bandC, bandD, bandE].flatMap((b) => fillBand(prefix, center, b));
  const stage = { x: -9 * M, y: -10 * M, width: 18 * M, depth: 10 * M };
  const levels: SeatMapLevel[] = [
    { id: 'planta', name: 'Planta (Preferentes)', elevation: 0, zIndex: 0 },
    { id: 'balcon', name: 'Balcón', elevation: balconyBase, zIndex: 1 },
  ];
  return finish(
    sections.filter((s) => s.seats.length > 0),
    stage,
    'stage',
    levels,
    1.1 * M
  );
}

/**
 * Teatro Degollado (Guadalajara), ~1,027 lugares: teatro a la italiana con luneta en abanico y
 * herradura de palcos en tres pisos (primeros, segundos, terceros) rematada por la galería.
 * Los palcos se agrupan de 4 butacas con su mampara.
 */
export function generateTeatroDegollado(opts: Opts = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'tdeg';
  const center = { x: 0, y: 0 };
  const luneta: Band = {
    levelId: 'luneta',
    radius: 3.5 * M,
    rows: 17,
    baseElevation: 0.2 * M,
    rake: 0.09 * M,
    aisle: 1.1 * M,
    wedges: [
      {
        name: 'Luneta Derecha',
        slug: 'luneta-der',
        color: TONE.gold,
        priceRank: 2,
        a0: 45,
        a1: 72,
      },
      {
        name: 'Luneta Central',
        slug: 'luneta-central',
        color: TONE.platinum,
        priceRank: 1,
        a0: 72,
        a1: 108,
      },
      {
        name: 'Luneta Izquierda',
        slug: 'luneta-izq',
        color: TONE.gold,
        priceRank: 2,
        a0: 108,
        a1: 135,
      },
    ],
  };
  // Herradura: contorno con el arco del fondo (abajo) y los costados rectos hacia el escenario.
  const shoe = { halfW: 12.8 * M, halfH: 12 * M, corner: 10 * M };
  // Cada piso se recorre un poco hacia afuera (como en la sala): en el plano no se enciman.
  const tiers = [
    { id: 'palcos-1', name: 'Palcos primeros', base: 1.6 * M, off: 0, color: TONE.bronze, rank: 2 },
    {
      id: 'palcos-2',
      name: 'Palcos segundos',
      base: 4.6 * M,
      off: 1.4 * M,
      color: TONE.rose,
      rank: 3,
    },
    {
      id: 'palcos-3',
      name: 'Palcos terceros',
      base: 7.6 * M,
      off: 2.8 * M,
      color: TONE.steel,
      rank: 4,
    },
  ];
  const sections: SeatMapSection[] = [...fillBand(prefix, center, luneta)];
  for (const t of tiers) {
    sections.push(
      ...fillRing(prefix, {
        levelId: t.id,
        ...shoe,
        offset: t.off,
        rows: 1,
        baseElevation: t.base,
        rake: 0.35 * M,
        boxEvery: 3,
        boxGap: 0.9 * M,
        aisle: 0.8 * M,
        premiumRows: 1,
        rowName: (r) => (r === 0 ? 'A' : 'B'),
        wedges: [
          {
            name: `${t.name} · Derecha`,
            slug: `${t.id}-der`,
            color: t.color,
            priceRank: t.rank,
            a0: 305,
            a1: 405,
          },
          {
            name: `${t.name} · Centro`,
            slug: `${t.id}-centro`,
            color: t.color,
            priceRank: t.rank,
            a0: 405,
            a1: 495,
          },
          {
            name: `${t.name} · Izquierda`,
            slug: `${t.id}-izq`,
            color: t.color,
            priceRank: t.rank,
            a0: 495,
            a1: 595,
          },
        ],
      })
    );
  }
  sections.push(
    ...fillRing(prefix, {
      levelId: 'galeria',
      ...shoe,
      offset: 4.2 * M,
      rows: 4,
      baseElevation: 10.8 * M,
      rake: 0.45 * M,
      aisle: 1 * M,
      wedges: [
        {
          name: 'Galería Derecha',
          slug: 'galeria-der',
          color: TONE.sage,
          priceRank: 5,
          a0: 315,
          a1: 410,
        },
        {
          name: 'Galería Central',
          slug: 'galeria-central',
          color: TONE.sage,
          priceRank: 5,
          a0: 410,
          a1: 490,
        },
        {
          name: 'Galería Izquierda',
          slug: 'galeria-izq',
          color: TONE.sage,
          priceRank: 5,
          a0: 490,
          a1: 585,
        },
      ],
    })
  );
  // La herradura se centra a media luneta: abraza las filas y sus brazos llegan al proscenio.
  const shift = 6.8 * M;
  for (const sec of sections) {
    if (sec.levelId === 'luneta') continue;
    for (const s of sec.seats) {
      s.y = Math.round((s.y + shift) * 100) / 100;
      if (s.position) s.position.z = s.y;
      if (s.coord3d) s.coord3d.z = s.y;
    }
  }
  trimCheapest(sections, 1027);
  const stage = { x: -7 * M, y: -9 * M, width: 14 * M, depth: 9 * M };
  const levels: SeatMapLevel[] = [
    { id: 'luneta', name: 'Luneta', elevation: 0, zIndex: 0 },
    ...tiers.map((t, i) => ({ id: t.id, name: t.name, elevation: t.base, zIndex: i + 1 })),
    { id: 'galeria', name: 'Galería', elevation: 10.8 * M, zIndex: 4 },
  ];
  return finish(
    sections.filter((s) => s.seats.length > 0),
    stage,
    'stage',
    levels,
    1.1 * M
  );
}

/**
 * Auditorio Citibanamex (Parque Fundidora, Monterrey), ~8,000 sentados: luneta en abanico frente a
 * un escenario ancho y dos balcones. Con `pista` el frente de la luneta se vuelve pista general de
 * pie (festivales y conciertos de pie).
 */
export function generateAuditorioCitibanamex(opts: Opts & { pista?: boolean } = {}): SeatMapData {
  const pista = opts.pista ?? false;
  const prefix = opts.idPrefix ?? (pista ? 'cbmxp' : 'cbmx');
  const center = { x: 0, y: 0 };
  const front: Band = {
    levelId: 'luneta',
    radius: 8 * M,
    rows: 16,
    baseElevation: 0.3 * M,
    rake: 0.12 * M,
    wedges: [
      {
        name: 'Luneta VIP Derecha',
        slug: 'luneta-vip-der',
        color: TONE.gold,
        priceRank: 2,
        a0: 22,
        a1: 60,
      },
      {
        name: 'Luneta VIP',
        slug: 'luneta-vip',
        color: TONE.platinum,
        priceRank: 1,
        a0: 60,
        a1: 120,
      },
      {
        name: 'Luneta VIP Izquierda',
        slug: 'luneta-vip-izq',
        color: TONE.gold,
        priceRank: 2,
        a0: 120,
        a1: 158,
      },
    ],
  };
  const backBand: Band = {
    levelId: 'luneta',
    radius: front.radius + front.rows * ROW_PITCH + 1.8 * M,
    rows: 18,
    baseElevation: front.baseElevation + front.rows * front.rake + 0.4 * M,
    rake: 0.22 * M,
    wedges: [
      {
        name: 'Luneta Derecha',
        slug: 'luneta-der',
        color: TONE.bronze,
        priceRank: 3,
        a0: 22,
        a1: 60,
      },
      {
        name: 'Luneta Central',
        slug: 'luneta-central',
        color: TONE.rose,
        priceRank: 3,
        a0: 60,
        a1: 120,
      },
      {
        name: 'Luneta Izquierda',
        slug: 'luneta-izq',
        color: TONE.bronze,
        priceRank: 3,
        a0: 120,
        a1: 158,
      },
    ],
  };
  const b1: Band = {
    levelId: 'balcon-1',
    radius: backBand.radius + backBand.rows * ROW_PITCH + 2 * M,
    rows: 12,
    baseElevation: 6 * M,
    rake: 0.4 * M,
    wedges: [
      {
        name: 'Balcón 1 Derecho',
        slug: 'balcon-1-der',
        color: TONE.steel,
        priceRank: 4,
        a0: 26,
        a1: 64,
      },
      {
        name: 'Balcón 1 Central',
        slug: 'balcon-1-central',
        color: TONE.steel,
        priceRank: 4,
        a0: 64,
        a1: 116,
      },
      {
        name: 'Balcón 1 Izquierdo',
        slug: 'balcon-1-izq',
        color: TONE.steel,
        priceRank: 4,
        a0: 116,
        a1: 154,
      },
    ],
  };
  const b2: Band = {
    levelId: 'balcon-2',
    radius: b1.radius + b1.rows * ROW_PITCH + 2 * M,
    rows: 11,
    baseElevation: 11.5 * M,
    rake: 0.45 * M,
    wedges: [
      {
        name: 'Balcón 2 Derecho',
        slug: 'balcon-2-der',
        color: TONE.sage,
        priceRank: 5,
        a0: 30,
        a1: 66,
      },
      {
        name: 'Balcón 2 Central',
        slug: 'balcon-2-central',
        color: TONE.plum,
        priceRank: 5,
        a0: 66,
        a1: 114,
      },
      {
        name: 'Balcón 2 Izquierdo',
        slug: 'balcon-2-izq',
        color: TONE.sage,
        priceRank: 5,
        a0: 114,
        a1: 150,
      },
    ],
  };
  const bands = pista ? [backBand, b1, b2] : [front, backBand, b1, b2];
  const sections = bands.flatMap((b) => fillBand(prefix, center, b));
  const stage = { x: -12 * M, y: -11 * M, width: 24 * M, depth: 11 * M };
  const levels: SeatMapLevel[] = [
    { id: 'luneta', name: 'Luneta', elevation: 0, zIndex: 0 },
    { id: 'balcon-1', name: 'Balcón 1', elevation: b1.baseElevation, zIndex: 1 },
    { id: 'balcon-2', name: 'Balcón 2', elevation: b2.baseElevation, zIndex: 2 },
  ];
  if (pista) {
    const gaCap = 2200;
    trimCheapest(sections, 8000 - gaCap);
    // Abanico de pista entre el escenario y la luneta.
    const pts: [number, number][] = [];
    const r0 = 2 * M;
    const r1 = backBand.radius - 1.2 * M;
    for (let a = 25; a <= 155; a += 10) pts.push([Math.cos(rad(a)) * r1, Math.sin(rad(a)) * r1]);
    for (let a = 155; a >= 25; a -= 26)
      pts.push([Math.cos(rad(a)) * r0 * 6, Math.sin(rad(a)) * r0]);
    sections.unshift(
      gaZone(prefix, {
        name: 'Pista General',
        slug: 'pista-general',
        color: TONE.platinum,
        priceRank: 1,
        levelId: 'luneta',
        capacity: gaCap,
        points: pts,
      })
    );
  } else {
    trimCheapest(sections, 8000);
  }
  return finish(
    sections.filter((s) => s.seats.length > 0 || (s.capacity ?? 0) > 0),
    stage,
    'stage',
    levels,
    1.4 * M
  );
}
