import type { Cartel } from './tipos.ts';

/** Qué imagen enseña un cartel: la de su arte, la de siempre, o nada (los sin foto no cuentan como repetidos). */
export function huellaFoto(c: Pick<Cartel, 'foto'>): string {
  return c.foto.tipo === 'arte' ? c.foto.arte.id : c.foto.tipo === 'legado' ? c.foto.src : '';
}

/**
 * Reordena una lista de carteles para que no se repita la misma imagen cerca (varios eventos comparten sala o foto de
 * respaldo y la tira se veía como una tarjeta repetida). No quita ni agrega ninguno: conserva el orden de la lista y, en cada
 * lugar, toma el primero de los que faltan cuya imagen no esté entre las últimas `separacion` ya puestas (1 = distinta a la
 * anterior; 3 = que no se repita dentro de una fila de cuatro tarjetas). Si todas repiten alguna reciente, toma la que se
 * puso hace más tiempo; con una sola imagen disponible las deja tal cual.
 */
export function sinImagenesSeguidas<T extends Pick<Cartel, 'foto'>>(
  lista: readonly T[],
  separacion = 1
): T[] {
  const faltan = [...lista];
  const salida: T[] = [];
  while (faltan.length > 0) {
    const recientes = salida.slice(-separacion).map(huellaFoto);
    let i = faltan.findIndex((c) => {
      const h = huellaFoto(c);
      return !h || !recientes.includes(h);
    });
    if (i === -1) {
      // Todas repiten alguna reciente: gana la que se vio hace más (la primera de la lista si empatan).
      let mejor = -1;
      i = 0;
      faltan.forEach((c, k) => {
        const lejania = recientes.length - recientes.lastIndexOf(huellaFoto(c));
        if (lejania > mejor) {
          mejor = lejania;
          i = k;
        }
      });
    }
    const [elegido] = faltan.splice(i, 1);
    if (!elegido) break;
    salida.push(elegido);
  }
  return salida;
}
