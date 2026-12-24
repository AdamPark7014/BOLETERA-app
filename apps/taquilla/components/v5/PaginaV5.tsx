import type { ReactNode } from 'react';
import s from './PaginaV5.module.scss';

/** Clase del botón principal de la caja (como «Cobrar»), para el `TicketButton` de entregar, buscar y corte. */
export const botonOro = s.oro;

/** Columna con título para las pantallas de la caja que viven dentro del marco v5 (`PosShell variant="v5"`). */
export function PaginaV5({
  titulo,
  aparte,
  ancha = false,
  children,
}: {
  titulo: string;
  /** Lo que va a la derecha del título (un buscador, un filtro). */
  aparte?: ReactNode;
  ancha?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={s.pagina}>
      <div className={ancha ? s.columnaAncha : s.columna}>
        <div className={s.cabeza}>
          <h1 className={s.titulo}>{titulo}</h1>
          {aparte ? <div className={s.aparte}>{aparte}</div> : null}
        </div>
        {children}
      </div>
    </div>
  );
}
