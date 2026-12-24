/**
 * Lo que va en el piso de una arena de partido entre la cancha y las gradas: mesa de jueces y bancas en un lado, túneles de jugadores en las
 * cabeceras con su alfombra, butacas de cancha en bloques con pasillos, y gradas bajas plegables en el piso que sobra. Todo en metros del
 * sistema de la cancha (centro en el origen, `x` a lo ancho, `z` a lo largo), sin three ni React para poder probarlo. Nada de esto son
 * lugares vendibles. Cada pieza se pone solo si su rectángulo está libre de butacas de verdad (`Ocupacion`) o, sin ese mapa, si cabe en el
 * `hueco` medido en cada sentido.
 */
import type { HuecoCancha, Ocupacion } from './huecoCancha';

export type Caja = { p: [number, number, number]; s: [number, number, number]; c: string };
/** Butaca de cancha decorativa (metros; `y` es la altura de su tarima y `yaw` hacia dónde mira). */
export type ButacaCancha = { x: number; z: number; y: number; yaw: number; fila: number };

export type PlantillaArena = {
  /** Cajas con luz del recinto (mesa, sillas, túnel, alfombra, gradas bajas). */
  solidas: Caja[];
  /** Cajas que brillan solas (los filos dorados del túnel). */
  brillo: Caja[];
  /** Butacas de cancha decorativas, ya en bloques con pasillos y sin pisar mesa, túneles ni butacas de verdad. */
  butacas: ButacaCancha[];
  /** Hay mesa y bancas (en uno de los lados o, si los dos tienen butacas de verdad, en una cabecera). */
  mesa: boolean;
  /** Si la mesa quedó en una cabecera: cuál (+1 o −1); 0 si está en un lado o no hay. */
  cabeceraMesa: 0 | 1 | -1;
  /** Túnel en la cabecera −z (`n`) o +z (`p`). */
  tunel: { n: boolean; p: boolean };
  /** Medio ancho de la alfombra y el hueco de la valla en las cabeceras con túnel. */
  pasoTunel: number;
  /** Cuánto del lado de la mesa queda ocupado, a cada lado del centro. */
  largoMesa: number;
  /** Cuántos bloques de gradas bajas se pusieron (informativo, para pruebas). */
  gradasBajas: number;
};

/** Mitad del largo de la cancha (28 m). */
export const MITAD_LARGO = 14;
const GRIS_MESA = '#2e313c';
const GRIS_TAPA = '#555a68';
const GRIS_SILLA = '#343848';
const NEGRO = '#15161b';
const DORADO = '#e8cf98';
const TARIMA = '#191a21';
const CONTRAHUELLA = '#1c1e26';
const TABLON = '#4b516a';
/** Paso entre butacas de cancha y cuántas van juntas antes de un pasillo. */
const PASO = 0.56;
const POR_BLOQUE = 10;
const PASILLO = 1.3;
/** Medio ancho que se deja libre de butacas frente a un túnel (la alfombra mide 2.4). */
const CARRIL_TUNEL = 2.9;

type Libre = (x0: number, z0: number, x1: number, z1: number) => boolean;

/** Sin mapa de butacas se usa el hueco medido: el rectángulo cabe si queda antes de la primera butaca de su lado o cabecera. */
function libreConHueco(hueco?: HuecoCancha): Libre {
  if (!hueco) return () => true;
  const m = 0.6;
  return (x0, z0, x1, z1) => {
    const cz = (z0 + z1) / 2;
    if (Math.abs(cz) <= MITAD_LARGO) {
      return x0 >= 0 ? x1 <= hueco.xp - m : -x0 <= hueco.xn - m;
    }
    const finZ = cz > 0 ? z1 <= hueco.zp - m : -z0 <= hueco.zn - m;
    return finZ && x1 <= hueco.xp - m && -x0 <= hueco.xn - m;
  };
}

/**
 * Mesa de jueces con su reloj, sillas y bancas, en un marco: `at(u, v)` da la posición en el mundo (metros) de un punto a `u` a lo largo
 * de la mesa y a `v` hacia afuera (hacia las gradas) desde su centro; `eje` es el eje del mundo en que corre `u`.
 */
function mesaYBancas(
  out: Caja[],
  at: (u: number, v: number) => [number, number],
  eje: 'x' | 'z',
  uMesa: number | null,
  uBancas: number[]
) {
  const caja = (
    u: number,
    v: number,
    su: number,
    alto: number,
    sv: number,
    y: number,
    c: string
  ) => {
    const [x, z] = at(u, v);
    out.push({ p: [x, y, z], s: eje === 'z' ? [sv, alto, su] : [su, alto, sv], c });
  };
  const silla = (u: number, v: number, c: string) => {
    caja(u, v, 0.46, 0.07, 0.46, 0.46, c);
    caja(u, v + 0.22, 0.44, 0.42, 0.06, 0.72, c);
    caja(u, v, 0.1, 0.46, 0.1, 0.23, NEGRO);
  };
  if (uMesa !== null) {
    caja(uMesa, 0, 5.3, 0.72, 0.86, 0.36, NEGRO);
    caja(uMesa, 0, 5.6, 0.07, 1.0, 0.755, GRIS_TAPA);
    for (const u of [-2.0, -0.7, 0.7, 2.0]) {
      caja(uMesa + u, -0.12, 0.24, 0.03, 0.32, 0.8, '#1a1b22');
      caja(uMesa + u, 0.04, 0.3, 0.22, 0.02, 0.93, '#0d0e13');
    }
    // Reloj de posesión sobre la mesa.
    caja(uMesa, 0.3, 0.9, 0.4, 0.3, 1.0, GRIS_MESA);
    for (let i = 0; i < 6; i++) silla(uMesa - 2.25 + i * 0.9, 1.05, GRIS_SILLA);
  }
  // Bancas: nueve sillas y un respaldo de tapicería en la orilla.
  for (const uB of uBancas) {
    for (let i = 0; i < 9; i++) silla(uB + (i - 4) * 0.62, 0.3, GRIS_TAPA);
    caja(uB, 0.76, 5.8, 1.0, 0.08, 0.5, GRIS_MESA);
  }
}

/** Posiciones a lo largo de una línea, en bloques de `POR_BLOQUE` butacas separados por pasillos; lo que cae en un `carril` se salta. */
function bloquesEnLinea(medio: number, carriles: [number, number][]): number[][] {
  const bloques: number[][] = [];
  let actual: number[] = [];
  let pos = -medio;
  while (pos <= medio + 1e-6) {
    const enCarril = carriles.some(([a, b]) => pos > a && pos < b);
    if (enCarril) {
      if (actual.length) bloques.push(actual);
      actual = [];
    } else {
      actual.push(pos);
      if (actual.length === POR_BLOQUE) {
        bloques.push(actual);
        actual = [];
        pos += PASILLO;
      }
    }
    pos += PASO;
  }
  if (actual.length) bloques.push(actual);
  return bloques.filter((b) => b.length >= 6);
}

/**
 * `ancho` es el ancho de la cancha en metros (15). `hueco` y/o `ocupacion` dicen qué piso hay libre (sin ninguno, se supone que sobra).
 */
export function plantillaArena(
  ancho: number,
  hueco?: HuecoCancha,
  ocupacion?: Ocupacion
): PlantillaArena {
  const HX = ancho / 2;
  const HZ = MITAD_LARGO;
  const libre: Libre = ocupacion
    ? (a, b, c, d) => ocupacion.libre(a, b, c, d)
    : libreConHueco(hueco);
  const solidas: Caja[] = [];
  const brillo: Caja[] = [];
  const butacas: ButacaCancha[] = [];

  // --- Mesa de jueces y bancas: en un lado de la cancha si tiene piso (el +x primero); si los dos lados tienen butacas de verdad, en las
  // cabeceras, a un lado y otro del túnel (la mesa y una banca en una, la otra banca en la contraria).
  const largoMesa = 12.8;
  let mesa = false;
  let ladoMesa: 1 | -1 = 1;
  let cabeceraMesa: 0 | 1 | -1 = 0;
  const carrilesCabecera: Record<'-1' | '1', [number, number][]> = { '-1': [], '1': [] };
  for (const lado of [1, -1] as const) {
    const a = HX + 1.0;
    const b = HX + 3.7;
    if (!libre(lado > 0 ? a : -b, -largoMesa, lado > 0 ? b : -a, largoMesa)) continue;
    mesa = true;
    ladoMesa = lado;
    mesaYBancas(solidas, (u, v) => [lado * (HX + 2.1 + v), u], 'z', 0, [-9, 9]);
    break;
  }
  if (!mesa) {
    const U = 6.6;
    const ZC = HZ + 2.4;
    const rect = (sg: 1 | -1, sx: 1 | -1) => {
      const z0 = HZ + 1.2;
      const z1 = ZC + 2.0;
      return libre(
        sx * 3.5 - (sx > 0 ? 0 : 6.3),
        sg > 0 ? z0 : -z1,
        sx * 3.5 + (sx > 0 ? 6.3 : 0),
        sg > 0 ? z1 : -z0
      );
    };
    for (const sg of [1, -1] as const) {
      if (!rect(sg, 1) || !rect(sg, -1)) continue;
      mesa = true;
      cabeceraMesa = sg;
      mesaYBancas(solidas, (u, v) => [u, sg * (ZC + v)], 'x', U, [-U]);
      carrilesCabecera[sg < 0 ? '-1' : '1'].push([3.4, 10.0], [-10.0, -3.4]);
      // La otra banca, en la cabecera contraria, del lado de la mesa.
      const og = -sg as 1 | -1;
      if (rect(og, 1)) {
        mesaYBancas(solidas, (u, v) => [u, og * (ZC + v)], 'x', null, [U]);
        carrilesCabecera[og < 0 ? '-1' : '1'].push([3.4, 10.0]);
      }
      break;
    }
  }

  // --- Túneles de jugadores en las cabeceras (el más lejano que quepa: frente a 19.2 m o a 18 m).
  const tunel = { n: false, p: false };
  const frenteTunel: Record<'-1' | '1', number> = { '-1': 0, '1': 0 };
  for (const sg of [-1, 1] as const) {
    const prof = 3.0;
    for (const frente of [19.2, 18.0]) {
      const z0 = sg > 0 ? HZ + 1.0 : -(frente + prof + 0.2);
      const z1 = sg > 0 ? frente + prof + 0.2 : -(HZ + 1.0);
      if (!libre(-CARRIL_TUNEL, Math.min(z0, z1), CARRIL_TUNEL, Math.max(z0, z1))) continue;
      if (sg < 0) tunel.n = true;
      else tunel.p = true;
      frenteTunel[sg < 0 ? '-1' : '1'] = frente;
      const zc = sg * (frente + prof / 2);
      // Paredes, viga y fondo negro.
      for (const x of [-2.5, 2.5])
        solidas.push({ p: [x, 1.55, zc], s: [0.4, 3.1, prof], c: '#1b1c23' });
      solidas.push({ p: [0, 3.4, zc], s: [5.4, 0.6, prof], c: '#1b1c23' });
      solidas.push({ p: [0, 1.5, sg * (frente + prof - 0.06)], s: [4.6, 3.0, 0.12], c: '#020203' });
      // Alfombra al jugador hasta la cancha, con filos dorados.
      const largo = frente - HZ - 0.2;
      const zAlf = sg * (HZ + 0.2 + largo / 2);
      solidas.push({ p: [0, 0.02, zAlf], s: [2.4, 0.02, largo], c: '#5a1f26' });
      for (const x of [-1.25, 1.25])
        brillo.push({ p: [x, 0.03, zAlf], s: [0.05, 0.02, largo], c: DORADO });
      // Filos de luz del arco.
      brillo.push({ p: [0, 3.06, sg * (frente + 0.03)], s: [4.6, 0.08, 0.06], c: DORADO });
      for (const x of [-2.27, 2.27])
        brillo.push({ p: [x, 1.5, sg * (frente + 0.03)], s: [0.06, 3.0, 0.06], c: DORADO });
      break;
    }
  }

  // --- Butacas de cancha en bloques con pasillo (dos filas sobre una tarima baja), solo donde no hay butacas de verdad ni mesa.
  const hx = HX * 1.18;
  const hz = HZ * 1.1;
  const filas = [1.0, 1.9];
  const largoTarima = 2.7;
  // Cabeceras: líneas a lo ancho, con el carril del túnel libre.
  for (const sg of [-1, 1] as const) {
    const conTunel = sg < 0 ? tunel.n : tunel.p;
    const carriles: [number, number][] = [
      ...(conTunel ? ([[-CARRIL_TUNEL, CARRIL_TUNEL]] as [number, number][]) : []),
      ...carrilesCabecera[sg < 0 ? '-1' : '1'],
    ];
    for (const xs of bloquesEnLinea(hx, carriles)) {
      const a = xs[0] - 0.35;
      const b = xs[xs.length - 1] + 0.35;
      const z0 = hz + filas[0] - 0.55;
      const z1 = z0 + largoTarima;
      if (!libre(a, sg > 0 ? z0 : -z1, b, sg > 0 ? z1 : -z0)) continue;
      solidas.push({
        p: [(a + b) / 2, 0.05, sg * (z0 + largoTarima / 2)],
        s: [b - a, 0.1, largoTarima],
        c: TARIMA,
      });
      filas.forEach((f, fila) => {
        for (const x of xs)
          butacas.push({ x, z: sg * (hz + f), y: 0.1, yaw: sg > 0 ? 0 : Math.PI, fila });
      });
    }
  }
  // Lados: líneas a lo largo (sin la mesa si la hay de ese lado).
  for (const sx of [-1, 1] as const) {
    const carriles: [number, number][] = mesa && sx === ladoMesa ? [[-largoMesa, largoMesa]] : [];
    for (const zs of bloquesEnLinea(hz, carriles)) {
      const a = zs[0] - 0.35;
      const b = zs[zs.length - 1] + 0.35;
      const x0 = hx + filas[0] - 0.55;
      const x1 = x0 + largoTarima;
      if (!libre(sx > 0 ? x0 : -x1, a, sx > 0 ? x1 : -x0, b)) continue;
      solidas.push({
        p: [sx * (x0 + largoTarima / 2), 0.05, (a + b) / 2],
        s: [largoTarima, 0.1, b - a],
        c: TARIMA,
      });
      filas.forEach((f, fila) => {
        for (const z of zs)
          butacas.push({ x: sx * (hx + f), z, y: 0.1, yaw: sx * (Math.PI / 2), fila });
      });
    }
  }

  // --- Gradas bajas plegables detrás de cada cabecera: bloques de hasta 5 escalones con pasillos entre ellos, en el piso que sobra.
  let gradasBajas = 0;
  const ANCHO_BLOQUE = 6.4;
  const PASILLO_GRADA = 1.4;
  const FONDO = 0.85;
  const ALTO = 0.42;
  for (const sg of [-1, 1] as const) {
    const conTunel = sg < 0 ? tunel.n : tunel.p;
    const z0 = conTunel ? 23.6 : 19.6;
    for (const k of [0, -1, 1, -2, 2, -3, 3]) {
      const xc = k * (ANCHO_BLOQUE + PASILLO_GRADA);
      // Un bloque central frente al túnel quedaría tapándolo.
      if (k === 0 && conTunel && frenteTunel[sg < 0 ? '-1' : '1'] + 3.4 > z0) continue;
      for (const n of [5, 4, 3, 2]) {
        const zb = z0 + n * FONDO;
        const x0 = xc - ANCHO_BLOQUE / 2;
        const x1 = xc + ANCHO_BLOQUE / 2;
        if (!libre(x0, sg > 0 ? z0 : -zb, x1, sg > 0 ? zb : -z0)) continue;
        gradasBajas++;
        for (let t = 0; t < n; t++) {
          const alto = ALTO * (t + 1);
          const zi = z0 + t * FONDO;
          // Contrahuella oscura y tablón claro: las franjas se leen desde arriba.
          solidas.push({
            p: [xc, alto / 2, sg * (zi + FONDO / 2)],
            s: [ANCHO_BLOQUE, alto, FONDO],
            c: CONTRAHUELLA,
          });
          solidas.push({
            p: [xc, alto + 0.025, sg * (zi + FONDO * 0.62)],
            s: [ANCHO_BLOQUE - 0.12, 0.05, FONDO * 0.5],
            c: TABLON,
          });
        }
        // Barandales laterales.
        for (const x of [x0 + 0.03, x1 - 0.03])
          solidas.push({
            p: [x, ALTO * n * 0.5 + 0.5, sg * (z0 + (n * FONDO) / 2)],
            s: [0.05, 1.0, n * FONDO],
            c: GRIS_TAPA,
          });
        break;
      }
    }
  }

  return {
    solidas,
    brillo,
    butacas,
    mesa,
    cabeceraMesa,
    tunel,
    pasoTunel: 2.2,
    largoMesa,
    gradasBajas,
  };
}
