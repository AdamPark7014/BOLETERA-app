/**
 * Gradería continua para CUALQUIER plano: de las butacas ya colocadas (px, py, pz, rotY) arma escalones corridos por fila
 * (huella + contrahuella siguiendo la curva), pasillos con nariz iluminada, muros traseros y laterales, losa en voladizo
 * para los pisos altos, parapetos de vidrio al frente de cada bloque y vomitorios donde un pasillo llega al muro.
 *
 * Puro (sin three ni React): devuelve arreglos tipados y se prueba con `node --test`.
 * Las alturas y distancias salen del propio plano (paso entre butacas, separación y desnivel entre filas): nada está escrito
 * para una arena en particular. `m` = unidades del mundo por metro (el paso de una butaca real es ≈ 0.5 m).
 */

export interface GradaButaca {
  id: string;
  px: number;
  py: number;
  pz: number;
  rotY: number;
  section?: string;
  row?: string;
  levelId?: string;
  decorative?: boolean;
  color?: string;
}

export interface GradasOpciones {
  /** Unidades del mundo por metro. */
  m: number;
  /** Paso entre butacas vecinas, en unidades del mundo. */
  seatSize: number;
  /** Color (#rrggbb) por sección para el filo de color de las contrahuellas. Opcional. */
  tonoDe?: (seccion: string) => string | undefined;
  /** Une en un solo escalón corrido los tramos parejos de cada fila (por omisión sí): mismos escalones, ~4 veces menos triángulos. */
  aligerar?: boolean;
}

export interface Malla {
  pos: number[];
  nor: number[];
  col: number[];
  idx: number[];
}

export interface Gradas {
  /** Concreto: huellas, contrahuellas, muros y losas (color por vértice con la oclusión ya horneada). */
  concreto: Malla;
  /** Pasillos: huellas y contrahuellas más claras. */
  pasillo: Malla;
  /** Líneas luminosas: nariz de los escalones de pasillo y filo de los vomitorios (emisivo). */
  luz: Malla;
  /** Parapetos de vidrio al frente de cada bloque. */
  vidrio: Malla;
  /** Pasamanos y montantes de los parapetos (metal oscuro). */
  metal: Malla;
  /** Bocas oscuras de los vomitorios. */
  boca: Malla;
  estadisticas: { filas: number; bloques: number; pasillos: number; triangulos: number };
}

const nuevaMalla = (): Malla => ({ pos: [], nor: [], col: [], idx: [] });

function v(
  m: Malla,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  r: number,
  g: number,
  b: number
): number {
  const i = m.pos.length / 3;
  m.pos.push(x, y, z);
  m.nor.push(nx, ny, nz);
  m.col.push(r, g, b);
  return i;
}

/** Dos triángulos; se voltea solos si el giro (CCW) no coincide con la normal que se les dio: así no hay caras al revés. */
function cuad(m: Malla, a: number, b: number, c: number, d: number): void {
  const P = m.pos;
  const ux = P[b * 3]! - P[a * 3]!;
  const uy = P[b * 3 + 1]! - P[a * 3 + 1]!;
  const uz = P[b * 3 + 2]! - P[a * 3 + 2]!;
  const wx = P[c * 3]! - P[a * 3]!;
  const wy = P[c * 3 + 1]! - P[a * 3 + 1]!;
  const wz = P[c * 3 + 2]! - P[a * 3 + 2]!;
  const nx = uy * wz - uz * wy;
  const ny = uz * wx - ux * wz;
  const nz = ux * wy - uy * wx;
  const dot = nx * m.nor[a * 3]! + ny * m.nor[a * 3 + 1]! + nz * m.nor[a * 3 + 2]!;
  if (dot >= 0) m.idx.push(a, b, c, a, c, d);
  else m.idx.push(a, c, b, a, d, c);
}

const sRGBaLineal = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** `#rrggbb` → [r, g, b] lineales. */
export function hexALineal(
  hex: string | undefined,
  porOmision: [number, number, number]
): [number, number, number] {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return porOmision;
  return [
    sRGBaLineal(parseInt(hex.slice(1, 3), 16) / 255),
    sRGBaLineal(parseInt(hex.slice(3, 5), 16) / 255),
    sRGBaLineal(parseInt(hex.slice(5, 7), 16) / 255),
  ];
}

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

const mediana = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

interface Nodo {
  /** Punto sobre la línea central de la fila. */
  x: number;
  z: number;
  y: number;
  /** Tangente de la fila (unitaria) y frente (hacia el escenario, unitario). */
  tx: number;
  tz: number;
  fx: number;
  fz: number;
}

interface Grupo {
  clave: string;
  seccion: string;
  nivel: string;
  idx: number[];
  d: number;
  subida: number | null;
  tieneFrente: boolean;
  tieneAtras: boolean;
  alturaBase: number;
}

/** Concreto en lineal: gris cálido, oscuro (se ve bajo luz de sala). */
const CONCRETO: [number, number, number] = [0.085, 0.083, 0.08];

export function construirGradas(butacas: readonly GradaButaca[], op: GradasOpciones): Gradas {
  const out: Gradas = {
    concreto: nuevaMalla(),
    pasillo: nuevaMalla(),
    luz: nuevaMalla(),
    vidrio: nuevaMalla(),
    metal: nuevaMalla(),
    boca: nuevaMalla(),
    estadisticas: { filas: 0, bloques: 0, pasillos: 0, triangulos: 0 },
  };
  const S = Math.max(1e-4, op.seatSize);
  const M = Math.max(1e-4, op.m);
  const reales = butacas.filter((b) => !b.decorative);
  if (reales.length < 2) return out;

  // ── Filas ──
  const grupos = new Map<string, Grupo>();
  reales.forEach((b, i) => {
    const sec = b.section ?? '';
    const nivel = b.levelId ?? '';
    const clave = `${nivel}|${sec}|${b.row ?? ''}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave,
        seccion: sec,
        nivel,
        idx: [],
        d: 1.75 * S,
        subida: null,
        tieneFrente: false,
        tieneAtras: false,
        alturaBase: 0,
      };
      grupos.set(clave, g);
    }
    g.idx.push(i);
  });

  // Rejilla para buscar la fila de al lado.
  const celda = S * 2.5;
  const rejilla = new Map<number, number[]>();
  const llave = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  reales.forEach((b, i) => {
    const k = llave(Math.floor(b.px / celda), Math.floor(b.pz / celda));
    const l = rejilla.get(k);
    if (l) l.push(i);
    else rejilla.set(k, [i]);
  });
  const radio = Math.ceil((5 * S) / celda);

  // Orden de la cadena y partes de cada fila.
  const cadenas = new Map<string, number[]>();
  for (const g of grupos.values()) {
    let cadena = g.idx;
    if (cadena.length > 6) {
      let saltos = 0;
      for (let i = 1; i < cadena.length; i++) {
        const a = reales[cadena[i - 1]!]!;
        const b = reales[cadena[i]!]!;
        if (Math.hypot(a.px - b.px, a.pz - b.pz) > 6 * S) saltos += 1;
      }
      if (saltos > 2) cadena = ordenarPorVecino(reales, cadena);
    }
    cadenas.set(g.clave, cadena);
  }

  // Frente de cada fila (a partir de las butacas) y de sus vecinas.
  const frenteDe = (i: number): [number, number] => {
    const b = reales[i]!;
    return [-Math.sin(b.rotY), -Math.cos(b.rotY)];
  };
  for (const g of grupos.values()) {
    const cadena = cadenas.get(g.clave)!;
    const paso = Math.max(1, Math.floor(cadena.length / 9));
    const frentes: number[] = [];
    const atras: number[] = [];
    const subidasFrente: number[] = [];
    const subidasAtras: number[] = [];
    for (let k = 0; k < cadena.length; k += paso) {
      const i = cadena[k]!;
      const b = reales[i]!;
      const [fx, fz] = frenteDe(i);
      let mejorF = Infinity;
      let mejorA = Infinity;
      let yF = 0;
      let yA = 0;
      const cx = Math.floor(b.px / celda);
      const cz = Math.floor(b.pz / celda);
      for (let dx = -radio; dx <= radio; dx++)
        for (let dz = -radio; dz <= radio; dz++) {
          const l = rejilla.get(llave(cx + dx, cz + dz));
          if (!l) continue;
          for (const j of l) {
            const o = reales[j]!;
            if ((o.section ?? '') !== g.seccion || (o.levelId ?? '') !== g.nivel) continue;
            if ((o.row ?? '') === (b.row ?? '')) continue;
            const vx = o.px - b.px;
            const vz = o.pz - b.pz;
            const dist = Math.hypot(vx, vz);
            if (dist < 1e-6 || dist > 5 * S) continue;
            const along = vx * fx + vz * fz;
            // Solo filas de verdad vecinas: casi en línea con el frente.
            if (Math.abs(along) < 0.6 * dist) continue;
            if (along > 0 && dist < mejorF) {
              mejorF = dist;
              yF = o.py;
            } else if (along < 0 && dist < mejorA) {
              mejorA = dist;
              yA = o.py;
            }
          }
        }
      if (mejorF < Infinity) {
        frentes.push(mejorF);
        subidasFrente.push(b.py - yF);
      }
      if (mejorA < Infinity) {
        atras.push(mejorA);
        subidasAtras.push(yA - b.py);
      }
    }
    const dF = mediana(frentes);
    const dA = mediana(atras);
    g.tieneFrente = dF != null && dF < 3.2 * S;
    g.tieneAtras = dA != null && dA < 3.2 * S;
    g.d = g.tieneFrente ? dF! : g.tieneAtras ? dA! : 1.75 * S;
    const sF = mediana(subidasFrente);
    const sA = mediana(subidasAtras);
    g.subida = g.tieneFrente ? Math.max(0, sF ?? 0) : g.tieneAtras ? Math.max(0, sA ?? 0) : null;
  }

  // Altura de la base de cada bloque (sección + nivel): al piso si es una grada baja, losa en voladizo si es un piso alto.
  const BAJO = 5.5 * M;
  const LOSA = 1.6 * M;
  const bloques = new Map<string, { minY: number }>();
  for (const g of grupos.values()) {
    const k = `${g.nivel}|${g.seccion}`;
    const b = bloques.get(k) ?? { minY: Infinity };
    for (const i of g.idx) b.minY = Math.min(b.minY, reales[i]!.py);
    bloques.set(k, b);
  }
  out.estadisticas.bloques = bloques.size;

  // ── Geometría por fila ──
  for (const g of grupos.values()) {
    const cadena = cadenas.get(g.clave)!;
    if (cadena.length < 1) continue;
    const bloque = bloques.get(`${g.nivel}|${g.seccion}`)!;
    // Una fila a ras de piso (el ruedo): no lleva grada.
    let pyMax = 0;
    for (const i of cadena) pyMax = Math.max(pyMax, reales[i]!.py);
    if (pyMax < 0.35 * M) continue;
    const alto = bloque.minY <= BAJO;
    const tono = hexALineal(op.tonoDe?.(g.seccion) ?? reales[cadena[0]!]!.color, [0.5, 0.42, 0.28]);
    const variacion = 0.94 + hash01(g.clave) * 0.1;
    construirFila(out, reales, cadena, g, {
      S,
      M,
      alto: !alto,
      losa: LOSA,
      tono,
      variacion,
      aligerar: op.aligerar !== false,
    });
    out.estadisticas.filas += 1;
  }
  out.estadisticas.triangulos =
    (out.concreto.idx.length +
      out.pasillo.idx.length +
      out.luz.idx.length +
      out.vidrio.idx.length +
      out.metal.idx.length +
      out.boca.idx.length) /
    3;
  return out;
}

function ordenarPorVecino(b: readonly GradaButaca[], idx: number[]): number[] {
  let cx = 0;
  let cz = 0;
  for (const i of idx) {
    cx += b[i]!.px;
    cz += b[i]!.pz;
  }
  cx /= idx.length;
  cz /= idx.length;
  let ini = idx[0]!;
  let lejos = -1;
  for (const i of idx) {
    const d = Math.hypot(b[i]!.px - cx, b[i]!.pz - cz);
    if (d > lejos) {
      lejos = d;
      ini = i;
    }
  }
  const resto = new Set(idx);
  resto.delete(ini);
  const sal = [ini];
  let actual = ini;
  while (resto.size) {
    let mejor = -1;
    let md = Infinity;
    for (const j of resto) {
      const d = Math.hypot(b[j]!.px - b[actual]!.px, b[j]!.pz - b[actual]!.pz);
      if (d < md) {
        md = d;
        mejor = j;
      }
    }
    sal.push(mejor);
    resto.delete(mejor);
    actual = mejor;
  }
  return sal;
}

interface Ctx {
  S: number;
  M: number;
  alto: boolean;
  losa: number;
  tono: [number, number, number];
  variacion: number;
  aligerar: boolean;
}

function construirFila(
  out: Gradas,
  b: readonly GradaButaca[],
  cadena: number[],
  g: Grupo,
  c: Ctx
): void {
  const { S, M } = c;
  const n = cadena.length;
  // Tangente y frente por butaca.
  const tx: number[] = new Array(n);
  const tz: number[] = new Array(n);
  const fx: number[] = new Array(n);
  const fz: number[] = new Array(n);
  let medX = 0;
  let medZ = 0;
  for (let k = 0; k < n; k++) {
    const s = b[cadena[k]!]!;
    medX += -Math.sin(s.rotY);
    medZ += -Math.cos(s.rotY);
  }
  for (let k = 0; k < n; k++) {
    const a = b[cadena[Math.max(0, k - 1)]!]!;
    const z = b[cadena[Math.min(n - 1, k + 1)]!]!;
    let ax = z.px - a.px;
    let az = z.pz - a.pz;
    const l = Math.hypot(ax, az);
    if (l < 1e-9) {
      const s = b[cadena[k]!]!;
      ax = Math.cos(s.rotY);
      az = -Math.sin(s.rotY);
    } else {
      ax /= l;
      az /= l;
    }
    tx[k] = ax;
    tz[k] = az;
    // Frente = perpendicular a la tangente del lado del escenario (el promedio de lo que miran las butacas).
    let px = -az;
    let pz = ax;
    const s = b[cadena[k]!]!;
    const sx = -Math.sin(s.rotY) + medX / n;
    const sz = -Math.cos(s.rotY) + medZ / n;
    if (px * sx + pz * sz < 0) {
      px = -px;
      pz = -pz;
    }
    fx[k] = px;
    fz[k] = pz;
  }

  // Nodos de la cinta: media separación al inicio y al final, una frontera entre vecinas y, si hay un pasillo, sus dos orillas.
  type N = Nodo & { pasilloDespues?: boolean; fijo?: boolean };
  const nodos: N[] = [];
  const nodoEn = (k: number, desde: number): N => ({
    x: b[cadena[k]!]!.px + tx[k]! * desde,
    z: b[cadena[k]!]!.pz + tz[k]! * desde,
    y: b[cadena[k]!]!.py,
    tx: tx[k]!,
    tz: tz[k]!,
    fx: fx[k]!,
    fz: fz[k]!,
  });
  const cortes: number[] = [];
  nodos.push({ ...nodoEn(0, -S / 2), fijo: true });
  for (let k = 0; k < n - 1; k++) {
    const a = b[cadena[k]!]!;
    const z = b[cadena[k + 1]!]!;
    const dist = Math.hypot(z.px - a.px, z.pz - a.pz);
    if (dist > 4.6 * S) {
      // Corte: la fila termina aquí y empieza otro tramo (lo cierra un muro lateral).
      nodos.push({ ...nodoEn(k, S / 2), fijo: true });
      cortes.push(nodos.length - 1);
      nodos.push({ ...nodoEn(k + 1, -S / 2), fijo: true });
    } else if (dist > 1.5 * S) {
      nodos.push({ ...nodoEn(k, S / 2), fijo: true });
      nodos[nodos.length - 1]!.pasilloDespues = true;
      nodos.push({ ...nodoEn(k + 1, -S / 2), fijo: true });
    } else {
      const p = nodoEn(k, 0);
      const q = nodoEn(k + 1, 0);
      nodos.push({
        x: (p.x + q.x) / 2,
        z: (p.z + q.z) / 2,
        y: (p.y + q.y) / 2,
        tx: p.tx + q.tx,
        tz: p.tz + q.tz,
        fx: p.fx + q.fx,
        fz: p.fz + q.fz,
      });
      const u = nodos[nodos.length - 1]!;
      const lt = Math.hypot(u.tx, u.tz) || 1;
      const lf = Math.hypot(u.fx, u.fz) || 1;
      u.tx /= lt;
      u.tz /= lt;
      u.fx /= lf;
      u.fz /= lf;
    }
  }
  nodos.push({ ...nodoEn(n - 1, S / 2), fijo: true });

  // Aligerar: en un tramo parejo (casi recto, a la misma altura) los nodos de en medio sobran; un escalón corrido cubre varias butacas.
  // Se conservan los extremos, los cortes y pasillos, y todo nodo donde la fila dobla más de ~3.5° o cambia de altura.
  if (c.aligerar) {
    const MAX_TRAMO = 7 * S;
    const COS = Math.cos((3.5 * Math.PI) / 180);
    const dentro: N[] = [];
    const nuevoIdx = new Map<number, number>();
    let ult: N | null = null;
    for (let i = 0; i < nodos.length; i++) {
      const q = nodos[i]!;
      let queda = q.fijo === true || ult == null;
      if (!queda && ult) {
        const cosT = q.tx * ult.tx + q.tz * ult.tz;
        const largo = Math.hypot(q.x - ult.x, q.z - ult.z);
        const sigue = nodos[i + 1];
        // El siguiente aún no se sabe si doblará: se mira también para no dejar una arista muy larga hacia un nodo que sí se queda.
        const cosS = sigue ? sigue.tx * ult.tx + sigue.tz * ult.tz : 1;
        queda =
          cosT < COS ||
          cosS < COS ||
          largo + S >= MAX_TRAMO ||
          Math.abs(q.y - ult.y) > 0.02 * M ||
          (sigue != null && Math.abs(sigue.y - ult.y) > 0.02 * M);
      }
      if (queda) {
        nuevoIdx.set(i, dentro.length);
        dentro.push(q);
        ult = q;
      }
    }
    for (let k = 0; k < cortes.length; k++) cortes[k] = nuevoIdx.get(cortes[k]!)!;
    nodos.length = 0;
    nodos.push(...dentro);
  }

  const d = g.d;
  const rise = g.subida;
  const firstRow = !g.tieneFrente;
  const lastRow = !g.tieneAtras;
  const pyMed = nodos.reduce((s, q) => s + q.y, 0) / nodos.length;
  // Base de la losa de esta fila: al piso o en voladizo (grosor fijo).
  const baseFila = (y: number) => (c.alto ? Math.max(0, y - c.losa) : 0);
  const subida = rise != null && rise > 1e-5 ? rise : firstRow ? pyMed - baseFila(pyMed) : 0.4 * M;

  const [tr, tg, tb] = c.tono;
  // Concreto con apenas el tono de la zona (de lejos se leen las zonas; de cerca es grada).
  const cr = (CONCRETO[0] * 0.9 + tr * 0.1) * c.variacion;
  const cg = (CONCRETO[1] * 0.9 + tg * 0.1) * c.variacion;
  const cb = (CONCRETO[2] * 0.9 + tb * 0.1) * c.variacion;
  // Filo de color: una banda angosta arriba de cada contrahuella (el tono de su zona, medido).
  const fr = CONCRETO[0] * 0.35 + tr * 0.6;
  const fg = CONCRETO[1] * 0.35 + tg * 0.6;
  const fb = CONCRETO[2] * 0.35 + tb * 0.6;

  for (let i = 0; i < nodos.length - 1; i++) {
    const p = nodos[i]!;
    const q = nodos[i + 1]!;
    if (cortes.includes(i)) continue;
    const pasillo = (p as N).pasilloDespues === true;
    const malla = pasillo ? out.pasillo : out.concreto;
    const ar = pasillo ? 0.045 : cr;
    const ag = pasillo ? 0.043 : cg;
    const ab = pasillo ? 0.04 : cb;
    if (pasillo) out.estadisticas.pasillos += 1;

    // Huella: cuatro franjas a lo hondo con la oclusión horneada (clara al frente, oscura contra la contrahuella de atrás).
    const cortesAO = [
      { u: 0.5, ao: 0.95 },
      { u: 0.18, ao: 0.9 },
      { u: -0.25, ao: 0.74 },
      { u: -0.5, ao: 0.34 },
    ];
    const ip: number[] = [];
    const iq: number[] = [];
    for (const s of cortesAO) {
      ip.push(
        v(
          malla,
          p.x + p.fx * d * s.u,
          p.y,
          p.z + p.fz * d * s.u,
          0,
          1,
          0,
          ar * s.ao,
          ag * s.ao,
          ab * s.ao
        )
      );
      iq.push(
        v(
          malla,
          q.x + q.fx * d * s.u,
          q.y,
          q.z + q.fz * d * s.u,
          0,
          1,
          0,
          ar * s.ao,
          ag * s.ao,
          ab * s.ao
        )
      );
    }
    for (let s = 0; s < 3; s++) cuad(malla, ip[s]!, iq[s]!, iq[s + 1]!, ip[s + 1]!);

    // Contrahuella en el borde del frente: de la huella hacia abajo (`subida`), con filo de color arriba.
    const h = Math.min(subida, p.y);
    const hq = Math.min(subida, q.y);
    const bandaP = Math.min(0.1 * M, h * 0.3);
    const bandaQ = Math.min(0.1 * M, hq * 0.3);
    const rx = (o: Nodo) => o.x + o.fx * d * 0.5;
    const rz = (o: Nodo) => o.z + o.fz * d * 0.5;
    const a0 = v(
      malla,
      rx(p),
      p.y,
      rz(p),
      p.fx,
      0,
      p.fz,
      pasillo ? 0.1 : fr * 0.9,
      pasillo ? 0.095 : fg * 0.9,
      pasillo ? 0.09 : fb * 0.9
    );
    const b0 = v(
      malla,
      rx(q),
      q.y,
      rz(q),
      q.fx,
      0,
      q.fz,
      pasillo ? 0.1 : fr * 0.9,
      pasillo ? 0.095 : fg * 0.9,
      pasillo ? 0.09 : fb * 0.9
    );
    const a1 = v(
      malla,
      rx(p),
      p.y - bandaP,
      rz(p),
      p.fx,
      0,
      p.fz,
      pasillo ? 0.1 : fr * 0.9,
      pasillo ? 0.095 : fg * 0.9,
      pasillo ? 0.09 : fb * 0.9
    );
    const b1 = v(
      malla,
      rx(q),
      q.y - bandaQ,
      rz(q),
      q.fx,
      0,
      q.fz,
      pasillo ? 0.1 : fr * 0.9,
      pasillo ? 0.095 : fg * 0.9,
      pasillo ? 0.09 : fb * 0.9
    );
    const a2 = v(malla, rx(p), p.y - bandaP, rz(p), p.fx, 0, p.fz, ar * 0.8, ag * 0.8, ab * 0.8);
    const b2 = v(malla, rx(q), q.y - bandaQ, rz(q), q.fx, 0, q.fz, ar * 0.8, ag * 0.8, ab * 0.8);
    const a3 = v(malla, rx(p), p.y - h, rz(p), p.fx, 0, p.fz, ar * 0.32, ag * 0.32, ab * 0.32);
    const b3 = v(malla, rx(q), q.y - hq, rz(q), q.fx, 0, q.fz, ar * 0.32, ag * 0.32, ab * 0.32);
    cuad(malla, a0, a1, b1, b0);
    cuad(malla, a2, a3, b3, b2);

    if (pasillo) {
      // Nariz iluminada: una línea cálida al borde del escalón.
      const y = 0.004 * M;
      const w = 0.045 * M;
      const l0 = v(out.luz, rx(p), p.y + y, rz(p), 0, 1, 0, 0.5, 0.38, 0.22);
      const l1 = v(out.luz, rx(q), q.y + y, rz(q), 0, 1, 0, 0.5, 0.38, 0.22);
      const l2 = v(out.luz, rx(q) - q.fx * w, q.y + y, rz(q) - q.fz * w, 0, 1, 0, 0.5, 0.38, 0.22);
      const l3 = v(out.luz, rx(p) - p.fx * w, p.y + y, rz(p) - p.fz * w, 0, 1, 0, 0.5, 0.38, 0.22);
      cuad(out.luz, l0, l1, l2, l3);
    }

    // Losa en voladizo: cara de abajo de los pisos altos.
    if (c.alto) {
      const bp = Math.max(0, p.y - c.losa);
      const bq = Math.max(0, q.y - c.losa);
      const u0 = v(
        out.concreto,
        p.x + p.fx * d * 0.5,
        bp,
        p.z + p.fz * d * 0.5,
        0,
        -1,
        0,
        0.06,
        0.06,
        0.065
      );
      const u1 = v(
        out.concreto,
        q.x + q.fx * d * 0.5,
        bq,
        q.z + q.fz * d * 0.5,
        0,
        -1,
        0,
        0.06,
        0.06,
        0.065
      );
      const u2 = v(
        out.concreto,
        q.x - q.fx * d * 0.5,
        bq,
        q.z - q.fz * d * 0.5,
        0,
        -1,
        0,
        0.05,
        0.05,
        0.055
      );
      const u3 = v(
        out.concreto,
        p.x - p.fx * d * 0.5,
        bp,
        p.z - p.fz * d * 0.5,
        0,
        -1,
        0,
        0.05,
        0.05,
        0.055
      );
      cuad(out.concreto, u0, u3, u2, u1);
    }

    // Muro trasero de la última fila (y vomitorio donde hay pasillo).
    if (lastRow) {
      const bx = (o: Nodo) => o.x - o.fx * d * 0.5;
      const bz = (o: Nodo) => o.z - o.fz * d * 0.5;
      // El muro de atrás baja hasta el piso (la estructura que sostiene el piso de arriba), no solo hasta la losa.
      const base = (_y: number) => 0;
      // Sin «bocas» negras en el muro de atrás: eran rayas negras bajo cada balcón. El vomitorio queda como el resto del muro y
      // solo conserva su línea de luz cálida.
      const m2 = out.concreto;
      const col = cr * 0.55;
      const colb = cr * 0.2;
      const w0 = v(m2, bx(p), p.y, bz(p), -p.fx, 0, -p.fz, col, cg * 0.55, cb * 0.55);
      const w1 = v(m2, bx(q), q.y, bz(q), -q.fx, 0, -q.fz, col, cg * 0.55, cb * 0.55);
      const w2 = v(m2, bx(q), base(q.y), bz(q), -q.fx, 0, -q.fz, colb, cg * 0.2, cb * 0.2);
      const w3 = v(m2, bx(p), base(p.y), bz(p), -p.fx, 0, -p.fz, colb, cg * 0.2, cb * 0.2);
      cuad(m2, w0, w3, w2, w1);
      if (pasillo) {
        const y = Math.min(p.y, q.y) - 0.02 * M;
        const l0 = v(out.luz, bx(p), p.y - 0.15 * M, bz(p), -p.fx, 0, -p.fz, 1, 0.8, 0.5);
        const l1 = v(out.luz, bx(q), q.y - 0.15 * M, bz(q), -q.fx, 0, -q.fz, 1, 0.8, 0.5);
        const l2 = v(out.luz, bx(q), q.y - 0.19 * M, bz(q), -q.fx, 0, -q.fz, 1, 0.8, 0.5);
        const l3 = v(out.luz, bx(p), p.y - 0.19 * M, bz(p), -p.fx, 0, -p.fz, 1, 0.8, 0.5);
        cuad(out.luz, l0, l3, l2, l1);
        void y;
      }
    }

    // Parapeto de vidrio al frente del bloque (en el pasillo queda abierto: el parapeto cruzado de lado a lado se leía como una franja negra
    // que cortaba el pasillo).
    if (firstRow && p.y > 0.9 * M && !pasillo) {
      const hv = 1.0 * M;
      const rp0 = v(out.vidrio, rx(p), p.y, rz(p), p.fx, 0, p.fz, 0.7, 0.8, 0.85);
      const rq0 = v(out.vidrio, rx(q), q.y, rz(q), q.fx, 0, q.fz, 0.7, 0.8, 0.85);
      const rq1 = v(out.vidrio, rx(q), q.y + hv, rz(q), q.fx, 0, q.fz, 0.7, 0.8, 0.85);
      const rp1 = v(out.vidrio, rx(p), p.y + hv, rz(p), p.fx, 0, p.fz, 0.7, 0.8, 0.85);
      cuad(out.vidrio, rp0, rq0, rq1, rp1);
      // Doble cara: se ve igual desde el escenario y desde la grada.
      const sp0 = v(out.vidrio, rx(p), p.y, rz(p), -p.fx, 0, -p.fz, 0.7, 0.8, 0.85);
      const sq0 = v(out.vidrio, rx(q), q.y, rz(q), -q.fx, 0, -q.fz, 0.7, 0.8, 0.85);
      const sq1 = v(out.vidrio, rx(q), q.y + hv, rz(q), -q.fx, 0, -q.fz, 0.7, 0.8, 0.85);
      const sp1 = v(out.vidrio, rx(p), p.y + hv, rz(p), -p.fx, 0, -p.fz, 0.7, 0.8, 0.85);
      cuad(out.vidrio, sp0, sp1, sq1, sq0);
      // Pasamanos: una cinta delgada arriba.
      const t = 0.022 * M;
      const m0 = v(out.metal, rx(p), p.y + hv, rz(p), 0, 1, 0, 0.42, 0.43, 0.46);
      const m1 = v(out.metal, rx(q), q.y + hv, rz(q), 0, 1, 0, 0.42, 0.43, 0.46);
      const m2v = v(
        out.metal,
        rx(q) - q.fx * t,
        q.y + hv,
        rz(q) - q.fz * t,
        0,
        1,
        0,
        0.42,
        0.43,
        0.46
      );
      const m3 = v(
        out.metal,
        rx(p) - p.fx * t,
        p.y + hv,
        rz(p) - p.fz * t,
        0,
        1,
        0,
        0.42,
        0.43,
        0.46
      );
      cuad(out.metal, m0, m1, m2v, m3);
    }
  }

  // Muros laterales en los cortes y en los extremos de la fila: un escalón de lado a lado.
  const extremos = [
    { i: 0, signo: -1 },
    { i: nodos.length - 1, signo: 1 },
  ];
  for (const c2 of cortes) {
    extremos.push({ i: c2, signo: 1 });
    extremos.push({ i: c2 + 1, signo: -1 });
  }
  for (const e of extremos) {
    const p = nodos[e.i]!;
    const base = c.alto ? Math.max(0, p.y - c.losa) : 0;
    const nx = p.tx * e.signo;
    const nz = p.tz * e.signo;
    const f0x = p.x + p.fx * d * 0.5;
    const f0z = p.z + p.fz * d * 0.5;
    const b0x = p.x - p.fx * d * 0.5;
    const b0z = p.z - p.fz * d * 0.5;
    const m1 = out.concreto;
    const w0 = v(m1, f0x, p.y, f0z, nx, 0, nz, cr * 0.7, cg * 0.7, cb * 0.7);
    const w1 = v(m1, b0x, p.y, b0z, nx, 0, nz, cr * 0.7, cg * 0.7, cb * 0.7);
    const w2 = v(m1, b0x, base, b0z, nx, 0, nz, cr * 0.2, cg * 0.2, cb * 0.2);
    const w3 = v(m1, f0x, base, f0z, nx, 0, nz, cr * 0.2, cg * 0.2, cb * 0.2);
    // Orientación según el lado, para que mire hacia afuera de la fila.
    if (e.signo > 0) cuad(m1, w0, w1, w2, w3);
    else cuad(m1, w0, w3, w2, w1);
  }
}
