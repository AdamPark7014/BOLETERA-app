/**
 * Lo que va en el piso de una arena de partido entre la cancha y las gradas: mesa de jueces y bancas en un lado, túneles de jugadores
 * en las cabeceras con su alfombra, y las butacas de cancha que dejan pasar todo eso. Todo en metros del sistema de la cancha (centro en
 * el origen, `x` a lo ancho, `z` a lo largo), sin three ni React para poder probarlo. Nada de esto son lugares vendibles.
 */
import type { HuecoCancha } from './huecoCancha';

export type Caja = { p: [number, number, number]; s: [number, number, number]; c: string };

export type PlantillaArena = {
  /** Cajas con luz del recinto (mesa, sillas, túnel, alfombra). */
  solidas: Caja[];
  /** Cajas que brillan solas (los filos dorados del túnel). */
  brillo: Caja[];
  /** Hay mesa y bancas en el lado +x: las butacas de cancha de ahí se quitan. */
  mesa: boolean;
  /** Túnel en la cabecera −z (`n`) o +z (`p`): las butacas de cancha de ahí se quitan. */
  tunel: { n: boolean; p: boolean };
  /** Medio ancho que queda libre de butacas en las cabeceras con túnel. */
  pasoTunel: number;
  /** Cuánto del lado +x queda libre de butacas (mesa y bancas), a cada lado del centro. */
  largoMesa: number;
};

/** Mitad del largo de la cancha (28 m). */
export const MITAD_LARGO = 14;
const GRIS_MESA = '#2e313c';
const GRIS_TAPA = '#555a68';
const GRIS_SILLA = '#343848';
const NEGRO = '#15161b';
const DORADO = '#e8cf98';

function silla(out: Caja[], x: number, z: number, espaldaA: 1 | -1, color: string) {
  out.push({ p: [x, 0.46, z], s: [0.46, 0.07, 0.46], c: color });
  out.push({ p: [x + espaldaA * 0.22, 0.72, z], s: [0.06, 0.42, 0.44], c: color });
  out.push({ p: [x, 0.23, z], s: [0.1, 0.46, 0.1], c: NEGRO });
}

/**
 * `ancho` es el ancho de la cancha en metros (15) y `hueco` el piso libre hasta las gradas, también en metros (sin él, se supone que sobra).
 * Cada pieza se pone solo si cabe antes de la primera grada.
 */
export function plantillaArena(ancho: number, hueco?: HuecoCancha): PlantillaArena {
  const HX = ancho / 2;
  const HZ = MITAD_LARGO;
  const xp = hueco?.xp ?? 99;
  const solidas: Caja[] = [];
  const brillo: Caja[] = [];
  const mesa = xp >= HX + 4.4;
  const largoMesa = 12.8;
  if (mesa) {
    const X = HX + 2.1;
    solidas.push({ p: [X, 0.36, 0], s: [0.86, 0.72, 5.3], c: NEGRO });
    solidas.push({ p: [X, 0.755, 0], s: [1.0, 0.07, 5.6], c: GRIS_TAPA });
    for (const z of [-2.0, -0.7, 0.7, 2.0]) {
      solidas.push({ p: [X - 0.12, 0.8, z], s: [0.32, 0.03, 0.24], c: '#1a1b22' });
      solidas.push({ p: [X + 0.04, 0.93, z], s: [0.02, 0.22, 0.3], c: '#0d0e13' });
    }
    // Reloj de posesión sobre la mesa.
    solidas.push({ p: [X + 0.3, 1.0, 0], s: [0.3, 0.4, 0.9], c: GRIS_MESA });
    for (let i = 0; i < 6; i++) silla(solidas, X + 1.05, -2.25 + i * 0.9, 1, GRIS_SILLA);
    // Bancas: una a cada lado de la mesa, con sus nueve sillas y un respaldo de tapicería en la orilla.
    for (const lado of [-1, 1]) {
      const zc = lado * 9.0;
      for (let i = 0; i < 9; i++) silla(solidas, HX + 2.4, zc + (i - 4) * 0.62, 1, GRIS_TAPA);
      solidas.push({ p: [HX + 2.86, 0.5, zc], s: [0.08, 1.0, 5.8], c: GRIS_MESA });
    }
  }
  const tunel = { n: false, p: false };
  for (const sg of [-1, 1] as const) {
    const lim = (sg < 0 ? hueco?.zn : hueco?.zp) ?? 99;
    const frente = Math.min(19.2, lim - 3.6);
    if (frente < 18.0) continue;
    if (sg < 0) tunel.n = true;
    else tunel.p = true;
    const prof = 3.0;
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
  }
  return { solidas, brillo, mesa, tunel, pasoTunel: 2.2, largoMesa };
}
