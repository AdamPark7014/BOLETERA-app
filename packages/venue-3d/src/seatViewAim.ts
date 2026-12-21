/**
 * Hacia dónde apunta la «vista desde tu asiento».
 *
 * Antes la cámara miraba al centro del escenario. Desde un nivel alto (300) el escenario queda 15–40° más abajo que el
 * ojo y, con el cuadro vertical del teléfono (el campo de visión sube hasta 78°), el tercio de arriba del cuadro eran
 * vigas, lámparas y muro casi negro: la vista parecía «mirar al techo». Aquí se baja la mirada lo justo para que el
 * horizonte quede cerca del borde de arriba del cuadro: el techo sale, el escenario sube hacia el tercio superior y
 * debajo se ve la grada que hay entre el comprador y el escenario.
 *
 * Es matemática pura (sin three ni React) para probarla con `node --test`.
 */

export type Point3 = { x: number; y: number; z: number };

const DEG = Math.PI / 180;

/** Cuántos grados sobre el horizonte se deja al borde de arriba del cuadro (lo justo para no cortar el techo de golpe). */
export const SEAT_AIM_HORIZON_MARGIN_DEG = 10;
/** Tope de la bajada: nunca más de esta fracción del campo de visión vertical, para que el escenario siga bien a la vista. */
export const SEAT_AIM_MAX_BIAS_FRACTION = 0.2;
/** Con el escenario a menos de esta bajada (grados) no se corrige nada: es un asiento de piso, de frente al escenario. */
const RAMP_FROM_DEG = 4;
/** Con el escenario a esta bajada (grados) o más, la corrección va completa. */
const RAMP_TO_DEG = 12;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Grados que hay que bajar la mirada respecto de la línea al escenario (≥ 0).
 * `stagePitchDeg`: inclinación del ojo al escenario (negativa = el escenario está más abajo que el ojo).
 * `vfovDeg`: campo de visión vertical con el que se dibuja el cuadro.
 */
export function seatViewPitchBias(stagePitchDeg: number, vfovDeg: number): number {
  if (!Number.isFinite(stagePitchDeg) || !Number.isFinite(vfovDeg) || vfovDeg <= 0) return 0;
  const depression = -stagePitchDeg;
  if (depression <= RAMP_FROM_DEG) return 0;
  const ramp = clamp((depression - RAMP_FROM_DEG) / (RAMP_TO_DEG - RAMP_FROM_DEG), 0, 1);
  // Inclinación a la que el borde de arriba del cuadro queda a `margen` grados sobre el horizonte.
  const wanted = -vfovDeg / 2 + SEAT_AIM_HORIZON_MARGIN_DEG;
  const need = stagePitchDeg - wanted;
  if (need <= 0) return 0;
  return Math.min(need, SEAT_AIM_MAX_BIAS_FRACTION * vfovDeg) * ramp;
}

/**
 * El punto al que mira el ojo desde `eye` cuando el escenario está en `lookAt`: la misma dirección horizontal, pero con la
 * mirada bajada `seatViewPitchBias` grados. Si no hace falta bajarla, devuelve `lookAt` tal cual.
 */
export function aimSeatView(eye: Point3, lookAt: Point3, vfovDeg: number): Point3 {
  const dx = lookAt.x - eye.x;
  const dy = lookAt.y - eye.y;
  const dz = lookAt.z - eye.z;
  const horizontal = Math.hypot(dx, dz);
  if (!(horizontal > 1e-6)) return lookAt;
  const pitch = Math.atan2(dy, horizontal) / DEG;
  const bias = seatViewPitchBias(pitch, vfovDeg);
  if (!(bias > 0)) return lookAt;
  const lowered = (pitch - bias) * DEG;
  const dist = Math.hypot(horizontal, dy);
  const flat = Math.cos(lowered) * dist;
  return {
    x: eye.x + (dx / horizontal) * flat,
    y: eye.y + Math.sin(lowered) * dist,
    z: eye.z + (dz / horizontal) * flat,
  };
}

/** Lo más que puede bajar la mirada del dibujo realista sentado, en grados bajo el horizonte. */
export const CABECEO_MIN = -5;

/** Cuánto del alto del cuadro (desde abajo) puede ocupar el respaldo de la fila de enfrente: la vista que vende el boleto es el escenario. */
export const RESPALDO_FRACCION = 0.28;

/**
 * Mirada del dibujo realista sentado: se sube la mirada hacia el escenario justo lo necesario para que el borde de arriba del
 * respaldo de enfrente quede al `RESPALDO_FRACCION` del cuadro (`respaldoGrados` = cuánto baja, desde el ojo, ese borde; `vfovDeg` =
 * campo de visión vertical con el que se dibuja). Sin respaldo adelante, 3° sobre el horizonte. El cabeceo queda entre −5° y 18° (hasta 5° de mirada hacia abajo: en los pisos altos el escenario queda más abajo que el ojo y así no sobra techo).
 */
export function aimSeatViewRealista(
  eye: Point3,
  lookAt: Point3,
  vfovDeg: number,
  respaldoGrados?: number
): Point3 {
  const dx = lookAt.x - eye.x;
  const dz = lookAt.z - eye.z;
  const horizontal = Math.hypot(dx, dz);
  if (!(horizontal > 1e-6)) return lookAt;
  const dist = Math.max(horizontal, 1);
  let cabeceo = 3;
  if (
    respaldoGrados !== undefined &&
    Number.isFinite(respaldoGrados) &&
    Number.isFinite(vfovDeg) &&
    vfovDeg > 0
  ) {
    const alfa = Math.atan((1 - 2 * RESPALDO_FRACCION) * Math.tan((vfovDeg * DEG) / 2)) / DEG;
    cabeceo = clamp(alfa - respaldoGrados, CABECEO_MIN, 18);
  }
  return {
    x: eye.x + (dx / horizontal) * dist,
    y: eye.y + Math.tan(cabeceo * DEG) * dist,
    z: eye.z + (dz / horizontal) * dist,
  };
}

/**
 * Tope de mirar hacia abajo (ángulo polar de OrbitControls, desde la vertical) para esa mirada inicial: el de siempre
 * (0.7π, 36° bajo el horizonte) o, si el comprador arranca mirando más abajo, un poco más allá de donde arranca, para
 * que el primer arrastre no le dé un tirón de regreso.
 */
export function seatViewMaxPolar(pitchDeg: number): number {
  const base = Math.PI * 0.7;
  if (!Number.isFinite(pitchDeg)) return base;
  const needed = Math.PI / 2 - pitchDeg * DEG + 8 * DEG;
  return clamp(Math.max(base, needed), base, Math.PI * 0.8);
}
