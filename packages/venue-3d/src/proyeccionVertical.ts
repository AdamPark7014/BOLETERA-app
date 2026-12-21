/**
 * Corrección de la convergencia vertical (la «lente de desplazamiento» de un fotógrafo de arquitectura).
 *
 * Con la cámara inclinada hacia abajo, las verticales del mundo (una pantalla, un telón, una columna) se juntan hacia abajo: la pantalla del
 * escenario sale en trapecio, más ancha arriba. En una foto de sala las verticales salen rectas porque el lente se desplaza en lugar de
 * inclinarse. Aquí se hace igual sobre la matriz de proyección: se gira la proyección `delta` hacia arriba (como si la cámara estuviera menos
 * inclinada) y se desplaza la imagen hacia arriba lo mismo, para que lo que estaba al centro del cuadro siga en el centro. Con
 * `delta` = inclinación completa, las verticales quedan paralelas; con una fracción, menos convergentes.
 *
 * Matemática pura (sin three ni React) para probarla con `node --test`. Las matrices son de 16 números en orden de columnas (como three).
 */

function multiplica(a: ArrayLike<number>, b: ArrayLike<number>, out: number[]): number[] {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = v;
    }
  }
  return out;
}

/**
 * Cuánto se corrige a cada inclinación (grados bajo el horizonte): casi toda la inclinación con la cámara de sala (hasta 28°), y se apaga
 * poco a poco hacia la vista cenital (de 28° a 52°), donde ya no hay verticales que enderezar y un lente tan desplazado estiraría la imagen.
 */
export function correccionDe(inclinacionGrados: number, k: number): number {
  if (!(inclinacionGrados > 0.5) || !Number.isFinite(inclinacionGrados)) return 0;
  const t = Math.min(1, Math.max(0, (inclinacionGrados - 28) / (52 - 28)));
  const rampa = 1 - t * t * (3 - 2 * t);
  return k * rampa;
}

/**
 * Devuelve la proyección corregida (`proy` no se toca). `inclinacion`: radianes bajo el horizonte (≥ 0); `fovV`: campo de visión vertical en
 * radianes; `fraccion`: 0 = sin corrección, 1 = verticales paralelas.
 */
export function proyeccionCorregida(
  proy: ArrayLike<number>,
  inclinacion: number,
  fovV: number,
  fraccion: number
): number[] {
  const delta = inclinacion * fraccion;
  if (!(delta > 1e-4)) return Array.from(proy);
  const c = Math.cos(-delta);
  const s = Math.sin(-delta);
  // Giro sobre el eje x de la cámara (columnas: x, y, z, w).
  const R = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  const P = multiplica(proy, R, new Array<number>(16).fill(0));
  // Se sube la imagen lo que el giro la bajó: lo del centro del cuadro vuelve al centro.
  const desplazo = Math.tan(delta) / Math.tan(fovV / 2);
  for (let col = 0; col < 4; col++) P[col * 4 + 1] = P[col * 4 + 1]! + desplazo * P[col * 4 + 3]!;
  return P;
}

/**
 * Corrección lateral (la otra mitad del lente de desplazamiento). Desde un asiento de lado la pantalla del escenario sale con sus orillas
 * inclinadas (las horizontales de la pared convergen hacia un lado). Si la cámara mirara de frente a la pared, esas líneas saldrían
 * horizontales: la proyección se gira hacia la pared (alrededor de la vertical del mundo) y la imagen se desplaza para que lo que estaba al
 * centro siga en el centro. Matemática pura (sin three ni React).
 */
function suave(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Cuánto se gira la proyección (radianes, con signo: positivo = hacia donde crece el rumbo `atan2(x, z)`) para encarar la pared.
 * `mirada`: dirección horizontal de la cámara; `haciaPared`: dirección horizontal de la normal de la pared hacia adentro; `inclinacionGrados`:
 * cuánto mira arriba o abajo la cámara. Se aplica `fraccion` del ángulo (hasta `maxGrados`) y se apaga hacia mirar a un lado (de 40° a 75° de
 * la pared) o con la cámara muy inclinada (de 18° a 32°): en el vuelo desde la vista general y al mirar alrededor no hay corrección.
 */
export function giroLateral(
  mirada: { x: number; z: number },
  haciaPared: { x: number; z: number },
  inclinacionGrados: number,
  fraccion = 0.6,
  maxGrados = 20
): number {
  if (![mirada.x, mirada.z, haciaPared.x, haciaPared.z, inclinacionGrados].every(Number.isFinite))
    return 0;
  if (Math.hypot(mirada.x, mirada.z) < 1e-6 || Math.hypot(haciaPared.x, haciaPared.z) < 1e-6)
    return 0;
  let d = Math.atan2(haciaPared.x, haciaPared.z) - Math.atan2(mirada.x, mirada.z);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  const dg = (Math.abs(d) * 180) / Math.PI;
  const peso = (1 - suave(40, 75, dg)) * (1 - suave(18, 32, Math.abs(inclinacionGrados)));
  const lim = (maxGrados * Math.PI) / 180;
  // `|| 0`: sin desvío sale 0 y no −0.
  return Math.min(lim, Math.max(-lim, d * fraccion)) * peso || 0;
}

/** Matriz 4×4 (columnas) del giro de `angulo` radianes alrededor del `eje` (unitario). */
function giroEje(eje: readonly [number, number, number], angulo: number): number[] {
  const [x, y, z] = eje;
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  const t = 1 - c;
  return [
    t * x * x + c,
    t * x * y + s * z,
    t * x * z - s * y,
    0,
    t * x * y - s * z,
    t * y * y + c,
    t * y * z + s * x,
    0,
    t * x * z + s * y,
    t * y * z - s * x,
    t * z * z + c,
    0,
    0,
    0,
    0,
    1,
  ];
}

/**
 * Proyección corregida de lado (`proy` no se toca). `eje`: la vertical del mundo vista desde la cámara (unitaria); `giro`: lo que devuelve
 * `giroLateral`. Tras girarla se desplaza la imagen para que el punto que estaba justo al frente de la cámara siga al centro del cuadro, y se abre un poco el cuadro para que la pared enderezada quepa.
 */
export function proyeccionLateral(
  proy: ArrayLike<number>,
  eje: readonly [number, number, number],
  giro: number
): number[] {
  if (!(Math.abs(giro) > 1e-4)) return Array.from(proy);
  const P = multiplica(proy, giroEje(eje, -giro), new Array<number>(16).fill(0));
  // El punto (0, 0, −1) de la cámara real: de dónde cae ahora en el cuadro.
  const clip = (f: number) => -P[2 * 4 + f]! + P[3 * 4 + f]!;
  const w = clip(3);
  if (!(Math.abs(w) > 1e-9)) return Array.from(proy);
  const dx = -clip(0) / w;
  const dy = -clip(1) / w;
  for (let col = 0; col < 4; col++) {
    P[col * 4 + 0] = P[col * 4 + 0]! + dx * P[col * 4 + 3]!;
    P[col * 4 + 1] = P[col * 4 + 1]! + dy * P[col * 4 + 3]!;
  }
  // Al enderezar la pared, su orilla cercana crece y deja de caber: se abre el cuadro lo que el giro la estiró (el centro no se mueve).
  const k = 1 / (1 + 1.1 * Math.abs(Math.sin(giro)));
  for (let col = 0; col < 4; col++) {
    P[col * 4 + 0] = P[col * 4 + 0]! * k;
    P[col * 4 + 1] = P[col * 4 + 1]! * k;
  }
  return P;
}
