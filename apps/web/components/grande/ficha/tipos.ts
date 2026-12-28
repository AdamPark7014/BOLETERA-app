import type { ReactNode } from 'react';

/** Lo que solo pinta la ficha «en grande» (con `TIENDA_GRANDE`). Sin esto, la ficha de siempre. */
export type FichaGrande = {
  /** Cuántas funciones tiene este evento (pestaña «Fechas»). */
  fechas: number;
  /** Inicio de cada función, para «12, 13 y 14 de febrero de 2027». */
  funciones: string[];
  /** Evento de muestra: se dice «Ejemplo». */
  muestra: boolean;
  /** «3 fechas en Puebla», «Fechas en 8 ciudades»: datos reales junto al estado. */
  insignias: string[];
  /** Foto del recinto, si la tiene. */
  fotoRecinto?: string | null;
  durationMinutes?: number | null;
  /** Segundos que se apartan los lugares al pagar. */
  holdSeconds?: number | null;
  /** Hay sección «Más fechas» (para su pestaña). */
  conGira: boolean;
  /** «Más fechas» del artista y «También te puede gustar». */
  despues: ReactNode;
};
