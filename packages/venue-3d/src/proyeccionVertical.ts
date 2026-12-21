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
