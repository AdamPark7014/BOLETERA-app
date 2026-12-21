import type { Cartel } from './tipos.ts';

/** Qué imagen enseña un cartel: la de su arte, la de siempre, o nada (los sin foto no cuentan como repetidos). */
export function huellaFoto(c: Pick<Cartel, 'foto'>): string {
  return c.foto.tipo === 'arte' ? c.foto.arte.id : c.foto.tipo === 'legado' ? c.foto.src : '';
}

/**
 * Reordena una lista de carteles para que dos seguidos no enseñen la misma imagen (varios eventos comparten sala o foto de
 * respaldo y la tira se veía como una tarjeta repetida). No quita ni agrega ninguno: conserva el orden de la lista y, en cada
 * lugar, toma el primero de los que faltan cuya imagen sea distinta a la anterior. Si solo quedan repetidas, las pone tal cual.
 */
export function sinImagenesSeguidas<T extends Pick<Cartel, 'foto'>>(lista: readonly T[]): T[] {
  const faltan = [...lista];
  const salida: T[] = [];
  let anterior = '';
  while (faltan.length > 0) {
    const i = faltan.findIndex((c) => {
      const h = huellaFoto(c);
      return !h || h !== anterior;
    });
    const [elegido] = faltan.splice(i === -1 ? 0 : i, 1);
    if (!elegido) break;
    salida.push(elegido);
    anterior = huellaFoto(elegido);
  }
  return salida;
}
