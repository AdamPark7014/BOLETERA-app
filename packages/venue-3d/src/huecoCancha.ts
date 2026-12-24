/**
 * Cuánto piso libre hay alrededor de una cancha antes de que empiecen las gradas. Matemática pura (sin three ni React): el dibujo realista de
 * un partido lo usa para saber dónde puede poner mesas, bancas, vallas, túneles y gradas bajas sin meterlos en una grada ni encima de las
 * butacas de cancha que ya existen en los datos.
 */
export type HuecoCancha = { xn: number; xp: number; zn: number; zp: number };

/** Un rectángulo del piso (metros de la cancha, `x` a lo ancho y `z` a lo largo, centro en el origen) ¿está libre de butacas? */
export type Ocupacion = { libre: (x0: number, z0: number, x1: number, z1: number) => boolean };

type Pose = { x: number; z: number; rotation?: number; width: number; depth: number };
type Puesto = { px: number; pz: number; decorative?: boolean };

/**
 * `x` es el eje ancho de la cancha y `z` el largo (los de su grupo, ya girada por `rotation`). Para cada sentido se toma la butaca más
 * cercana que queda frente a la cancha: a los lados, las que están a lo largo de la cancha y más allá de su orilla; en las cabeceras, las que
 * están a lo ancho de la cancha y más allá de su fondo. `Infinity` si no hay ninguna.
 */
export function huecoDeCancha(seats: readonly Puesto[], pose: Pose): HuecoCancha {
  const r = pose.rotation ?? 0;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const hw = pose.width * 0.6;
  const hd = pose.depth * 0.6;
  const out: HuecoCancha = { xn: Infinity, xp: Infinity, zn: Infinity, zp: Infinity };
  for (const st of seats) {
    if (st.decorative) continue;
    if (!Number.isFinite(st.px) || !Number.isFinite(st.pz)) continue;
    const dx = st.px - pose.x;
    const dz = st.pz - pose.z;
    // Del mundo al sistema de la cancha (la inversa de girar el grupo `r` sobre la vertical).
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lz) <= hd && Math.abs(lx) >= pose.width * 0.5) {
      if (lx < 0) out.xn = Math.min(out.xn, -lx);
      else out.xp = Math.min(out.xp, lx);
    }
    if (Math.abs(lx) <= hw && Math.abs(lz) >= pose.depth * 0.5) {
      if (lz < 0) out.zn = Math.min(out.zn, -lz);
      else out.zp = Math.min(out.zp, lz);
    }
  }
  return out;
}

/**
 * Mapa de dónde hay butacas (de verdad, no decorado) alrededor de la cancha, en metros del sistema de la cancha (la cancha mide 28 m de largo:
 * de ahí sale la escala del mundo). Cada butaca marca su celda de 1 m y un margen alrededor (1.2 m por omisión): `libre` dice si un
 * rectángulo cabe sin tocar ninguna. Fuera del mapa (±48 m) no se considera libre.
 */
export function ocupacionDeCancha(
  seats: readonly Puesto[],
  pose: Pose,
  opciones: { medio?: number; margen?: number } = {}
): Ocupacion {
  const medio = opciones.medio ?? 48;
  const margen = opciones.margen ?? 1.2;
  const n = Math.ceil(medio * 2);
  const cm = pose.depth / 28;
  const g = new Uint8Array(n * n);
  if (cm > 0 && Number.isFinite(cm)) {
    const r = pose.rotation ?? 0;
    const c = Math.cos(r);
    const s = Math.sin(r);
    for (const st of seats) {
      if (st.decorative) continue;
      if (!Number.isFinite(st.px) || !Number.isFinite(st.pz)) continue;
      const dx = st.px - pose.x;
      const dz = st.pz - pose.z;
      const lx = (dx * c - dz * s) / cm;
      const lz = (dx * s + dz * c) / cm;
      const i = Math.floor(lx + medio);
      const j = Math.floor(lz + medio);
      if (i >= 0 && i < n && j >= 0 && j < n) g[j * n + i] = 1;
    }
  }
  // Se engorda el mapa con el margen (cuadrado, en celdas de 1 m).
  const k = Math.max(0, Math.ceil(margen));
  const gordo = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (!g[j * n + i]) continue;
      for (let dj = -k; dj <= k; dj++)
        for (let di = -k; di <= k; di++) {
          const a = i + di;
          const b = j + dj;
          if (a >= 0 && a < n && b >= 0 && b < n) gordo[b * n + a] = 1;
        }
    }
  return {
    libre(x0, z0, x1, z1) {
      const i0 = Math.floor(Math.min(x0, x1) + medio);
      const i1 = Math.floor(Math.max(x0, x1) + medio);
      const j0 = Math.floor(Math.min(z0, z1) + medio);
      const j1 = Math.floor(Math.max(z0, z1) + medio);
      if (![i0, i1, j0, j1].every(Number.isFinite)) return false;
      if (i0 < 0 || j0 < 0 || i1 >= n || j1 >= n) return false;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) if (gordo[j * n + i]) return false;
      return true;
    },
  };
}
