import type { SeatMapData, SeatMapLevel, SeatMapSeat, SeatMapSection } from '@boletera/shared';

/**
 * Prepara para el 3D un plano real de taquilla (butacas y zonas en su lugar, pero sin pisos ni alturas).
 *
 * El plano dice DÓNDE va cada butaca; la receta dice a qué piso pertenece cada zona y cuánto sube cada fila. No se
 * agrega, quita ni mueve una butaca respecto a las demás, y ningún identificador cambia: solo se gira el plano completo
 * para dejar el escenario arriba, se nombran bien las zonas y se levantan las filas.
 */
export type NivelReal = {
  id: string;
  nombre: string;
  /** Altura de la primera fila del piso, en metros. */
  base: number;
  /** Lo que sube cada fila, en metros (0 = piso parejo o mesas). */
  subePorFila: number;
  /**
   * Zonas del piso, de la más cercana al escenario a la más lejana. Cada grupo empieza donde terminó el anterior; las
   * zonas del mismo grupo van lado a lado. Son expresiones regulares sobre el nombre original de la zona.
   */
  grupos: string[][];
  /** Filas ya subidas al empezar una zona dentro de su grupo (zonas cuya primera fila no es la del grupo). */
  desde?: Record<string, number>;
};

export type RecetaRecinto = {
  niveles: NivelReal[];
  /** Nombre original → nombre que ve la gente. Lo que no venga se escribe con mayúscula inicial. */
  nombres?: Record<string, string>;
};

type Pt = { x: number; y: number };

const SIGLAS = /^(VIP|GA|CCU|GNP|M&G|[A-Z]?\d+[A-Z]*|[A-Z])$/;
const MENORES = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'es', 'con', 'en']);
// La taquilla escribe las zonas en mayúsculas y sin acentos.
const ACENTOS: Record<string, string> = {
  galeria: 'galería',
  porteria: 'portería',
  seccion: 'sección',
};
/** Dos filas a menos de esto del escenario (en metros) son el mismo escalón. */
const MISMO_ESCALON = 0.3;

const redondea = (n: number) => Math.round(n * 10) / 10;

/** «PALCO 1ER NIVEL DERECHA» → «Palco 1er Nivel Derecha»; respeta siglas y nombres ya bien escritos. */
export function nombreDeZona(original: string): string {
  return original
    .trim()
    .split(/\s+/)
    .map((palabra, i) => {
      if (/^\d+(ER|DO|RO|TO)$/.test(palabra)) return palabra.toLowerCase();
      if (SIGLAS.test(palabra) || palabra !== palabra.toUpperCase()) return palabra;
      const sinAcento = palabra.toLowerCase();
      const minuscula = ACENTOS[sinAcento] ?? sinAcento;
      if (i > 0 && MENORES.has(minuscula)) return minuscula;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    })
    .join(' ');
}

function centroDelEscenario(mapa: SeatMapData): Pt | null {
  const stage = mapa.venue?.stage;
  return stage ? { x: stage.x + stage.width / 2, y: stage.y + (stage.depth ?? 20) / 2 } : null;
}

function puntosDe(sec: SeatMapSection): Pt[] {
  return sec.seats.length ? sec.seats : (sec.shape?.points ?? []).map(([x, y]) => ({ x, y }));
}

/** Deja el escenario arriba girando 180° el plano completo (izquierda y derecha del público no se invierten). */
export function escenarioArriba(mapa: SeatMapData): SeatMapData {
  const stage = mapa.venue?.stage;
  const centro = centroDelEscenario(mapa);
  const pts = mapa.sections.flatMap(puntosDe);
  if (!stage || !centro || !pts.length) return mapa;
  const arriba = pts.filter((p) => p.y < centro.y).length;
  // Con público alrededor no hay un «frente» que acomodar.
  if (arriba < pts.length * 0.8) return mapa;

  const gira = (p: Pt): Pt => ({ x: redondea(-p.x), y: redondea(-p.y) });
  const giraButaca = (s: SeatMapSeat): SeatMapSeat => {
    const p = gira(s);
    return {
      ...s,
      ...p,
      ...(s.rotation === undefined ? {} : { rotation: (s.rotation + 180) % 360 }),
      ...(s.position ? { position: { x: p.x, y: s.position.y, z: p.y } } : {}),
    };
  };
  const v = mapa.viewport;
  return {
    ...mapa,
    sections: mapa.sections.map((sec) => ({
      ...sec,
      seats: sec.seats.map(giraButaca),
      ...(sec.shape
        ? {
            shape: {
              ...sec.shape,
              points: sec.shape.points.map(([x, y]): [number, number] => {
                const p = gira({ x, y });
                return [p.x, p.y];
              }),
            },
          }
        : {}),
    })),
    ...(v
      ? { viewport: { ...v, minX: -((v.minX ?? 0) + v.width), minY: -((v.minY ?? 0) + v.height) } }
      : {}),
    venue: {
      ...mapa.venue,
      stage: {
        ...stage,
        x: redondea(-(stage.x + stage.width)),
        y: redondea(-(stage.y + (stage.depth ?? 20))),
      },
    },
  };
}

/** Escalón de cada fila de la zona, contando desde la más cercana al escenario. */
function escalones(sec: SeatMapSection, centro: Pt, unidadesPorMetro: number) {
  const filas = new Map<string, { suma: number; n: number }>();
  for (const s of sec.seats) {
    const fila = filas.get(s.row ?? '') ?? { suma: 0, n: 0 };
    fila.suma += Math.hypot(s.x - centro.x, s.y - centro.y);
    fila.n += 1;
    filas.set(s.row ?? '', fila);
  }
  const orden = [...filas]
    .map(([fila, f]) => ({ fila, d: f.suma / f.n }))
    .sort((a, b) => a.d - b.d);
  const escalon = new Map<string, number>();
  let n = 0;
  orden.forEach((f, i) => {
    if (i > 0 && f.d - orden[i - 1]!.d > MISMO_ESCALON * unidadesPorMetro) n += 1;
    escalon.set(f.fila, n);
  });
  return { escalon, total: orden.length ? n + 1 : 0 };
}

export function aplicarReceta(original: SeatMapData, receta: RecetaRecinto): SeatMapData {
  const mapa = escenarioArriba(original);
  const centro = centroDelEscenario(mapa);
  if (!centro) throw new Error('El plano no trae escenario');
  const u = mapa.venue?.scale ?? 44;

  const lugar = new Map<SeatMapSection, { nivel: NivelReal; grupo: number }>();
  for (const sec of mapa.sections) {
    const nombre = sec.name.trim();
    for (const nivel of receta.niveles) {
      const grupo = nivel.grupos.findIndex((g) => g.some((r) => new RegExp(r, 'iu').test(nombre)));
      if (grupo < 0) continue;
      lugar.set(sec, { nivel, grupo });
      break;
    }
    // Una zona sin piso saldría flotando o enterrada en el 3D: mejor detenerse que adivinar.
    if (!lugar.has(sec)) throw new Error(`La zona «${nombre}» no tiene piso en la receta`);
  }

  const pasos = new Map(mapa.sections.map((sec) => [sec, escalones(sec, centro, u)]));
  const inicio = (nivel: NivelReal, grupo: number) => {
    let filas = 0;
    for (let g = 0; g < grupo; g += 1) {
      const deEste = mapa.sections.filter((sec) => {
        const l = lugar.get(sec)!;
        return l.nivel === nivel && l.grupo === g;
      });
      filas += Math.max(0, ...deEste.map((sec) => pasos.get(sec)!.total));
    }
    return filas;
  };

  const levels: SeatMapLevel[] = receta.niveles.map((n, i) => ({
    id: n.id,
    name: n.nombre,
    elevation: redondea(n.base * u),
    zIndex: i,
  }));
  return {
    ...mapa,
    sections: mapa.sections.map((sec) => {
      const { nivel, grupo } = lugar.get(sec)!;
      const salto = Object.entries(nivel.desde ?? {}).find(([r]) =>
        new RegExp(r, 'iu').test(sec.name.trim())
      );
      const antes = inicio(nivel, grupo) + (salto?.[1] ?? 0);
      const { escalon } = pasos.get(sec)!;
      return {
        ...sec,
        name: receta.nombres?.[sec.name.trim()] ?? nombreDeZona(sec.name),
        levelId: nivel.id,
        seats: sec.seats.map((s) => {
          const fila = antes + (escalon.get(s.row ?? '') ?? 0);
          const elevation = redondea((nivel.base + fila * nivel.subePorFila) * u);
          return {
            ...s,
            elevation,
            position: { x: s.x, y: elevation, z: s.y },
            levelId: nivel.id,
          };
        }),
      };
    }),
    venue: { ...mapa.venue, levels },
  };
}
