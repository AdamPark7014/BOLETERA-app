import type { ReactNode } from 'react';
import styles from './ReasonNote.module.scss';

/**
 * Una línea que dice por qué un botón principal está apagado («Elige una función»). Va pegada al botón y se enlaza con
 * `aria-describedby`. Cuando ya no hace falta se oculta pero conserva su alto, para que nada de lo que está debajo
 * brinque al escribir o al elegir (16-12: antes el botón apagado quedaba gris sin explicación).
 */
export function ReasonNote({
  id,
  show,
  reserve = true,
  children,
  className,
}: {
  id: string;
  show: boolean;
  /** `false`: al ocultarse no deja hueco (cuando el botón va anclado abajo y nada brinca). */
  reserve?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      id={id}
      className={[styles.note, show ? '' : reserve ? styles.off : styles.gone, className]
        .filter(Boolean)
        .join(' ')}
      aria-hidden={show ? undefined : true}
    >
      <span className={styles.dot} aria-hidden="true" />
      {children}
    </p>
  );
}
