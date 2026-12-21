import type { ReactNode } from 'react';
import styles from './ListaCabecera.module.scss';

/**
 * Título de página (Archivo ancho), subtítulo y acciones.
 * `accion` es la acción principal de la pantalla: en el teléfono se queda a la derecha del título. `children` son
 * los controles de la pantalla (periodo, filtros): en el teléfono bajan a su propio renglón, a todo el ancho.
 */
export function ListaCabecera({
  titulo,
  subtitulo,
  accion,
  children,
}: {
  titulo: string;
  subtitulo?: ReactNode;
  accion?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.cabecera}>
      <div className={styles.titulos}>
        <h1 className={styles.titulo}>{titulo}</h1>
        {subtitulo ? <p className={styles.subtitulo}>{subtitulo}</p> : null}
      </div>
      {children ? <div className={styles.controles}>{children}</div> : null}
      {accion ? <div className={styles.accion}>{accion}</div> : null}
    </header>
  );
}
