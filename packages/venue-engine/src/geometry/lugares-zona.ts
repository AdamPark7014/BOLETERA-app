/**
 * Un lugar por persona en las zonas sin butaca numerada (gradas y pistas de pie). El plano trae el contorno y el cupo; aquí se acomodan en
 * filas tantos lugares como dice el cupo, para dibujarlos en 2D y 3D. Son dibujo: no tienen número, id ni se venden uno por uno.
 */
export type ZonaConCupo = {
  id: string;
  points: [number, number][];
  capacity: number;
  levelId?: string;
};

export type FocoDeLugares = {
  x: number;
  y: number;
  width: number;
  depth?: number;
  rotation?: number;
};

export type LugarDeZona = {
  x: number;
  y: number;
  /** Hacia dónde mira (vector unitario del plano). */ fx: number;
  fy: number;
};

export type FilaDeLugares = {
  /** Alto del piso de la fila, en unidades del plano (0 en una pista de pie). */
  alto: number;
  /** Lugares de cada tramo, de pasillo a pasillo. */
  tramos: { lugares: LugarDeZona[] }[];
  /** Piso de la fila de punta a punta, y los pasillos que la cruzan. */
  piso: FranjaDeFila[];
  pasillos: FranjaDeFila[];
};

/** Borde de adelante y borde de atrás, con el mismo número de puntos. */
export type FranjaDeFila = { frente: [number, number][]; atras: [number, number][] };

export type ZonaColocada = {
  id: string;
  /** `true` = gradería con escalones; `false` = piso parejo. */
  grada: boolean;
  /** `true` = la zona rodea al escenario y sus filas son arcos. */
  anillo: boolean;
  /** Paso entre lugares de una fila y entre filas. */
  paso: number;
  fondo: number;
  filas: FilaDeLugares[];
  total: number;
};

type Tramo = [number, number];

/** Alto de un escalón de gradería, en metros. */
const ESCALON = 0.42;
const FONDO_POR_PASO = 1.5;
/** Lugares seguidos entre dos pasillos de una grada recta. */
const ENTRE_PASILLOS = 26;
const TAU = Math.PI * 2;

function areaDe(p: [number, number][]) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    a += p[j]![0] * p[i]![1] - p[i]![0] * p[j]![1];
  return Math.abs(a / 2);
}

function dentro(x: number, y: number, p: [number, number][]) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]!;
    const [xj, yj] = p[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Cortes de una recta `d = k` con el contorno, en la coordenada `s`. */
function cortes(p: [number, number][], k: number): Tramo[] {
  const xs: number[] = [];
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [si, di] = p[i]!;
    const [sj, dj] = p[j]!;
    if (di > k !== dj > k) xs.push(si + ((sj - si) * (k - di)) / (dj - di));
  }
  xs.sort((a, b) => a - b);
  const out: Tramo[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i]!, xs[i + 1]!]);
  return out;
}

function cruce(a: Tramo[], b: Tramo[]): Tramo[] {
  const out: Tramo[] = [];
  for (const [a0, a1] of a)
    for (const [b0, b1] of b) {
      const i = Math.max(a0, b0);
      const f = Math.min(a1, b1);
      if (f > i) out.push([i, f]);
    }
  return out;
}

/** Coordenadas de fila de una zona: `s` a lo ancho (o ángulo) y `d` alejándose del escenario (o radio). */
type Marco = {
  anillo: boolean;
  d0: number;
  d1: number;
  s0: number;
  s1: number;
  /** Tramos de contorno que ocupa la fila que va de `a` a `b`. */
  tramos: (a: number, b: number) => Tramo[];
  /** Del marco al plano. */
  punto: (s: number, d: number) => [number, number];
  frente: (s: number) => [number, number];
};

function marcoDe(z: ZonaConCupo, foco: FocoDeLugares): Marco {
  const rot = ((foco.rotation ?? 0) * Math.PI) / 180;
  const cx = foco.x + foco.width / 2;
  const cy = foco.y + (foco.depth ?? 0) / 2;
  const radios = z.points.map(([x, y]) => Math.hypot(x - cx, y - cy));
  // La zona rodea al escenario si por los cuatro lados hay contorno y el centro queda fuera de ella.
  const cuadrantes = new Set(z.points.map(([x, y]) => (x >= cx ? 1 : 0) + (y >= cy ? 2 : 0)));
  const curvo = z.points.length >= 24 && cuadrantes.size === 4;
  if (curvo && !dentro(cx, cy, z.points)) {
    const d0 = Math.min(...radios);
    const d1 = Math.max(...radios);
    const punto = (a: number, r: number): [number, number] => [
      cx + Math.cos(a) * r,
      cy + Math.sin(a) * r,
    ];
    const N = 720;
    const rm = (d0 + d1) / 2;
    const lleno = Array.from({ length: N }, (_, i) => {
      const [x, y] = punto((i / N) * TAU, rm);
      return dentro(x, y, z.points);
    });
    const inicio = lleno.findIndex((v, i) => v && !lleno[(i + N - 1) % N]);
    const arcos: Tramo[] = [];
    if (inicio < 0) arcos.push([0, TAU]);
    else {
      let desde = -1;
      for (let k = 0; k <= N; k++) {
        const v = k < N && lleno[(inicio + k) % N]!;
        if (v && desde < 0) desde = k;
        if (!v && desde >= 0) {
          arcos.push([((inicio + desde) / N) * TAU, ((inicio + k - 1) / N) * TAU]);
          desde = -1;
        }
      }
    }
    return {
      anillo: true,
      d0,
      d1,
      s0: 0,
      s1: TAU,
      tramos: () => arcos,
      punto,
      frente: (a) => [-Math.cos(a), -Math.sin(a)],
    };
  }
  // Filas rectas, paralelas al lado del escenario que le queda a la zona.
  const ux = Math.cos(rot);
  const uy = Math.sin(rot);
  const local = z.points.map(([x, y]): [number, number] => [
    (x - cx) * ux + (y - cy) * uy,
    -(x - cx) * uy + (y - cy) * ux,
  ]);
  const mx = (Math.min(...local.map((p) => p[0])) + Math.max(...local.map((p) => p[0]))) / 2;
  const my = (Math.min(...local.map((p) => p[1])) + Math.max(...local.map((p) => p[1]))) / 2;
  const fueraX = Math.max(0, Math.abs(mx) - foco.width / 2);
  const fueraY = Math.max(0, Math.abs(my) - (foco.depth ?? 0) / 2);
  const aLosLados = fueraX > fueraY;
  const sentido = aLosLados ? (mx < 0 ? -1 : 1) : my < 0 ? -1 : 1;
  const enMarco = local.map(([a, b]): [number, number] =>
    aLosLados ? [b, a * sentido] : [a, b * sentido]
  );
  const ds = enMarco.map((p) => p[1]);
  const ss = enMarco.map((p) => p[0]);
  const alPlano = (a: number, b: number): [number, number] => [a * ux - b * uy, a * uy + b * ux];
  return {
    anillo: false,
    d0: Math.min(...ds),
    d1: Math.max(...ds),
    s0: Math.min(...ss),
    s1: Math.max(...ss),
    tramos: (a, b) => {
      const e = (b - a) * 0.02;
      return cruce(cortes(enMarco, a + e), cortes(enMarco, b - e));
    },
    punto: (s, d) => {
      const [px, py] = aLosLados ? alPlano(d * sentido, s) : alPlano(s, d * sentido);
      return [cx + px, cy + py];
    },
    frente: () => (aLosLados ? alPlano(-sentido, 0) : alPlano(0, -sentido)),
  };
}

type FilaMarco = {
  a: number;
  b: number;
  tramos: { s: Tramo; n: number }[];
  piso: Tramo[];
  pasillos: Tramo[];
};

/** Las filas que caben con ese paso. En las gradas deja pasillos: alineados hacia el escenario, como en un recinto. */
function filasCon(m: Marco, paso: number, grada: boolean): FilaMarco[] {
  const hondo = m.d1 - m.d0;
  const n = Math.max(1, Math.floor(hondo / (paso * FONDO_POR_PASO)));
  const fondo = hondo / n;
  const pasillo = grada ? paso * 2.2 : m.anillo ? paso * 2 : 0;
  const ancho = m.anillo ? TAU * m.d1 : m.s1 - m.s0;
  // Los pasillos salen del ancho total: así caen en el mismo sitio en todas las filas (y en todos los anillos).
  const gajos = m.anillo
    ? grada
      ? 16
      : 4
    : grada
      ? Math.max(1, Math.round(ancho / (paso * ENTRE_PASILLOS)))
      : 1;
  const out: FilaMarco[] = [];
  for (let i = 0; i < n; i++) {
    const a = m.d0 + i * fondo;
    const b = a + fondo;
    const medio = (a + b) / 2;
    const escala = m.anillo ? medio : 1;
    const tramos: FilaMarco['tramos'] = [];
    const piso = m.tramos(a, b);
    const pasillos: Tramo[] = [];
    for (const [t0, t1] of piso)
      for (let g = 0; g < gajos + (m.anillo ? 1 : 0); g++) {
        const w = (m.s1 - m.s0) / gajos;
        const base = m.anillo ? Math.floor(t0 / w) * w : m.s0;
        const media = pasillo / 2 / escala;
        const s0 = Math.max(t0, base + g * w + (g > 0 || m.anillo ? media : 0));
        const s1 = Math.min(t1, base + (g + 1) * w - (g < gajos - 1 || m.anillo ? media : 0));
        const corte = base + g * w;
        if (pasillo > 0 && (g > 0 || m.anillo) && corte > t0 && corte < t1)
          pasillos.push([Math.max(t0, corte - media), Math.min(t1, corte + media)]);
        const caben = Math.floor(((s1 - s0) * escala) / paso + 1e-6);
        if (caben > 0) tramos.push({ s: [s0, s1], n: caben });
      }
    out.push({ a, b, tramos, piso, pasillos });
  }
  return out;
}

const cuenta = (f: FilaMarco[]) => f.reduce((n, x) => n + x.tramos.reduce((k, t) => k + t.n, 0), 0);

/** El paso más amplio con el que cabe el cupo completo. */
function pasoPara(m: Marco, cupo: number, area: number, grada: boolean): number {
  let bajo = Math.sqrt(area / cupo) * 0.2;
  let alto = Math.sqrt(area / cupo) * 1.2;
  for (let i = 0; i < 26; i++) {
    const medio = (bajo + alto) / 2;
    if (cuenta(filasCon(m, medio, grada)) >= cupo) bajo = medio;
    else alto = medio;
  }
  return bajo;
}

/** Metros por unidad del plano, según lo que ocupa una persona en él (un croquis sin escala encoge a la gente). */
function metroDe(zonas: ZonaConCupo[]): number {
  let area = 0;
  let gente = 0;
  for (const z of zonas) {
    area += areaDe(z.points);
    gente += z.capacity;
  }
  return Math.min(22, Math.sqrt(area / Math.max(1, gente)) * 0.85) * 2;
}

/**
 * Acomoda los lugares de todas las zonas. Una zona es grada cuando su nivel está sobre el piso (`alturas[levelId] > 0`); las de atrás
 * arrancan arriba de las de adelante, para que nadie quede tapado.
 */
export function lugaresDeZonas(
  zonas: readonly ZonaConCupo[],
  foco: FocoDeLugares,
  alturas: Readonly<Record<string, number>> = {}
): ZonaColocada[] {
  const validas = zonas.filter(
    (z) =>
      z.capacity > 0 &&
      z.points.length >= 3 &&
      z.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) &&
      areaDe(z.points) > 0
  );
  const escalon = metroDe(validas) * ESCALON;
  const armadas = validas
    .map((z, orden) => ({ z, orden, m: marcoDe(z, foco), alto: alturas[z.levelId ?? ''] ?? 0 }))
    .sort((a, b) => a.m.d0 - b.m.d0);
  const cimas: { m: Marco; frente: [number, number]; tope: number }[] = [];
  const out: { orden: number; zona: ZonaColocada }[] = [];
  for (const { z, orden, m, alto } of armadas) {
    const grada = alto > 0;
    const cupo = Math.round(z.capacity);
    const paso = pasoPara(m, cupo, areaDe(z.points), grada);
    const filas = filasCon(m, paso, grada);
    // Lo que sobra se quita de las orillas, parejo, para no dejar una fila a medias.
    let sobra = cuenta(filas) - cupo;
    for (let vuelta = 0; sobra > 0 && vuelta < 400; vuelta++)
      for (let i = filas.length - 1; i >= 0 && sobra > 0; i--) {
        const t = filas[i]!.tramos[vuelta % Math.max(1, filas[i]!.tramos.length)];
        if (t && t.n > 1) {
          t.n--;
          sobra--;
        }
      }
    let base = alto;
    const frente = m.frente(0);
    if (grada)
      for (const c of cimas) {
        const mismoLado =
          c.m.anillo === m.anillo &&
          (m.anillo || c.frente[0] * frente[0] + c.frente[1] * frente[1] > 0.9);
        const detras = c.m.d1 <= m.d0 + paso;
        const enLinea = m.anillo || Math.min(c.m.s1, m.s1) - Math.max(c.m.s0, m.s0) > paso;
        if (mismoLado && detras && enLinea) base = Math.max(base, c.tope + escalon);
      }
    const colocadas = filas.map((f, i): FilaDeLugares => {
      const medio = (f.a + f.b) / 2;
      const escala = m.anillo ? medio : 1;
      const franja = ([s0, s1]: Tramo): FranjaDeFila => {
        const n = m.anillo ? Math.max(1, Math.ceil((s1 - s0) / 0.065)) : 1;
        const linea = (d: number) =>
          Array.from({ length: n + 1 }, (_, k) => m.punto(s0 + ((s1 - s0) * k) / n, d));
        return { frente: linea(f.a), atras: linea(f.b) };
      };
      return {
        alto: grada ? base + i * escalon : 0,
        piso: f.piso.map(franja),
        pasillos: f.pasillos.map(franja),
        tramos: f.tramos.map((t) => {
          const centro = (t.s[0] + t.s[1]) / 2;
          return {
            lugares: Array.from({ length: t.n }, (_, k) => {
              const s = centro + ((k - (t.n - 1) / 2) * paso) / escala;
              const [x, y] = m.punto(s, medio);
              const [fx, fy] = m.frente(s);
              return { x, y, fx, fy };
            }),
          };
        }),
      };
    });
    if (grada) cimas.push({ m, frente, tope: base + (filas.length - 1) * escalon });
    out.push({
      orden,
      zona: {
        id: z.id,
        grada,
        anillo: m.anillo,
        paso,
        fondo: (m.d1 - m.d0) / filas.length,
        filas: colocadas,
        total: cuenta(filas),
      },
    });
  }
  return out.sort((a, b) => a.orden - b.orden).map((o) => o.zona);
}

/** `levels` del plano → altura de cada nivel. */
export function alturasDeNiveles(
  niveles: readonly { id: string; elevation?: number }[] | undefined
): Record<string, number> {
  return Object.fromEntries((niveles ?? []).map((n) => [n.id, Number(n.elevation) || 0]));
}
