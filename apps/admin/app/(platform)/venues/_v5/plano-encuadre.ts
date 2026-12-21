// Dónde abre y cómo se encuadra el plano: un recinto de varios niveles abre en su nivel principal, con butacas
// que se puedan leer, y cada pestaña de nivel encuadra su propio nivel. Sin React ni alias: se prueba con `node --test`.

type Punto = [number, number];
type SeccionMin = {
  levelId?: string;
  seats: readonly { x: number; y: number }[];
  shape?: { points?: readonly Punto[] } | null;
};
type NivelMin = { id: string };

export type Limites = { minX: number; minY: number; width: number; height: number };

/** Con más butacas que esto, verlas todas a la vez deja cada una en un punto: se abre en un nivel. */
export const BUTACAS_PARA_ABRIR_EN_NIVEL = 600;

export function butacasPorNivel(secciones: readonly SeccionMin[]): Map<string, number> {
  const cuentas = new Map<string, number>();
  for (const seccion of secciones) {
    const clave = seccion.levelId ?? '';
    cuentas.set(clave, (cuentas.get(clave) ?? 0) + seccion.seats.length);
  }
  return cuentas;
}

/**
 * Nivel en el que abre el plano, o 'ALL' para verlo entero. Solo se abre en un nivel si el recinto tiene al menos
 * dos con butacas y son demasiadas para leerlas juntas; entonces es el nivel con más butacas (el primero si hay empate).
 */
export function nivelInicial(
  niveles: readonly NivelMin[],
  secciones: readonly SeccionMin[]
): string {
  const cuentas = butacasPorNivel(secciones);
  const conButacas = niveles.filter((n) => (cuentas.get(n.id) ?? 0) > 0);
  if (conButacas.length < 2) return 'ALL';
  const total = conButacas.reduce((suma, n) => suma + (cuentas.get(n.id) ?? 0), 0);
  if (total <= BUTACAS_PARA_ABRIR_EN_NIVEL) return 'ALL';
  let mejor = conButacas[0]!;
  for (const nivel of conButacas) {
    if ((cuentas.get(nivel.id) ?? 0) > (cuentas.get(mejor.id) ?? 0)) mejor = nivel;
  }
  return mejor.id;
}

/**
 * Límites de las secciones de un nivel (butacas y contorno de las zonas), con margen. `extras` suma puntos que
 * deben quedar a la vista (el escenario, en el nivel de la platea). Null si el nivel no tiene nada que encuadrar.
 */
export function limitesDeNivel(
  secciones: readonly SeccionMin[],
  nivelId: string,
  margen = 80,
  extras: readonly Punto[] = []
): Limites | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const sumar = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const seccion of secciones) {
    if ((seccion.levelId ?? '') !== nivelId) continue;
    for (const butaca of seccion.seats) sumar(butaca.x, butaca.y);
    for (const [x, y] of seccion.shape?.points ?? []) sumar(x, y);
  }
  if (!Number.isFinite(minX)) return null;
  for (const [x, y] of extras) sumar(x, y);
  return {
    minX: minX - margen,
    minY: minY - margen,
    width: maxX - minX + margen * 2,
    height: maxY - minY + margen * 2,
  };
}
