/**
 * Cuánto piso libre hay alrededor de una cancha antes de que empiecen las gradas, en cada sentido de la cancha (unidades del mundo, desde su
 * centro). Matemática pura (sin three ni React): el dibujo realista de un partido lo usa para saber hasta dónde puede poner mesas, bancas,
 * vallas y túneles sin meterlos en una grada.
 */
export type HuecoCancha = { xn: number; xp: number; zn: number; zp: number };

/**
 * `x` es el eje ancho de la cancha y `z` el largo (los de su grupo, ya girada por `rotation`). Para cada sentido se toma la butaca más
 * cercana que queda frente a la cancha (a lo largo de ella en los lados; a lo ancho en las cabeceras). `Infinity` si no hay ninguna.
 */
export function huecoDeCancha(
  seats: readonly { px: number; pz: number; decorative?: boolean }[],
  pose: { x: number; z: number; rotation?: number; width: number; depth: number }
): HuecoCancha {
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
    if (Math.abs(lz) <= hd) {
      if (lx < 0) out.xn = Math.min(out.xn, -lx);
      else out.xp = Math.min(out.xp, lx);
    }
    if (Math.abs(lx) <= hw) {
      if (lz < 0) out.zn = Math.min(out.zn, -lz);
      else out.zp = Math.min(out.zp, lz);
    }
  }
  return out;
}
