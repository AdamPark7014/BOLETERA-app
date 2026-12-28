// Cómo se llama cada categoría en la tienda en grande (la maqueta aprobada dice «Conciertos», no «Música»).

import type { NombreIcono } from './iconos';

export type DeCategoria = {
  /** Sufijo de las clases de la maqueta (`cat-*`, `d-*`). */
  clase: string;
  nombre: string;
  uno: string;
  icono: NombreIcono;
};

const CATEGORIAS: Record<string, DeCategoria> = {
  MUSIC: { clase: 'conciertos', nombre: 'Conciertos', uno: 'Concierto', icono: 'nota' },
  THEATER: { clase: 'teatro', nombre: 'Teatro', uno: 'Teatro', icono: 'mascara' },
  SPORTS: { clase: 'deportes', nombre: 'Deportes', uno: 'Deportes', icono: 'balon' },
  COMEDY: { clase: 'comedia', nombre: 'Comedia', uno: 'Comedia', icono: 'micro' },
  STANDUP: { clase: 'comedia', nombre: 'Stand-up', uno: 'Stand-up', icono: 'micro' },
  CINEMA: { clase: 'otras', nombre: 'Cine', uno: 'Cine', icono: 'estrella' },
  FAMILY: { clase: 'familiar', nombre: 'Familiar', uno: 'Familiar', icono: 'globo' },
  FESTIVAL: { clase: 'festivales', nombre: 'Festivales', uno: 'Festival', icono: 'sol' },
  CONFERENCE: { clase: 'otras', nombre: 'Conferencias', uno: 'Conferencia', icono: 'persona' },
  WORKSHOP: { clase: 'otras', nombre: 'Talleres', uno: 'Taller', icono: 'persona' },
};

const OTRA: DeCategoria = { clase: 'otras', nombre: 'Más eventos', uno: 'Evento', icono: 'boleto' };

export const categoriaDe = (clave: string): DeCategoria => CATEGORIAS[clave] ?? OTRA;

/** La clase que pinta una pieza con el color de su categoría (`color.css`). */
export const colorDe = (clave: string) => `k-${categoriaDe(clave).clase}`;

/** El orden de la maqueta en el menú y en el pie (la tienda de hoy conserva el suyo). */
const ORDEN_MENU = ['MUSIC', 'THEATER', 'SPORTS', 'COMEDY', 'FAMILY', 'FESTIVAL'];
const puesto = (clave: string) => {
  const i = ORDEN_MENU.indexOf(clave);
  return i < 0 ? ORDEN_MENU.length : i;
};
export const enOrdenDeMenu = <T extends { clave: string }>(lista: T[]): T[] =>
  [...lista].sort((a, b) => puesto(a.clave) - puesto(b.clave));

/** «CDMX» donde no cabe el nombre entero, como en la maqueta. */
export const ciudadCorta = (c: string) => (c === 'Ciudad de México' ? 'CDMX' : c);

/** ¿La dirección ya dice la ciudad? «…Azcapotzalco, CDMX, Ciudad de México» la repetía. */
export const yaDiceCiudad = (direccion?: string | null, ciudad?: string | null) =>
  !!direccion &&
  !!ciudad &&
  (direccion.includes(ciudad) || direccion.endsWith(ciudadCorta(ciudad)));

export const hrefCategoria = (clave: string) => `/categoria/${encodeURIComponent(clave)}`;

export const hrefBuscar = (filtros: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(filtros).filter((x): x is [string, string] => Boolean(x[1]))
  ).toString();
  return q ? `/buscar?${q}` : '/buscar';
};
