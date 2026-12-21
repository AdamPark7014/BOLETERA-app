import styles from './logo.module.scss';

/** Logo de texto: «Black» en caligráfica y «★ TICKET ★» en mono. Hereda el color de su contexto. */
export function Logo({
  tam = 34,
  variante,
  className = '',
}: {
  tam?: number;
  variante?: 'grande' | 'tinta';
  className?: string;
}) {
  return (
    <span
      className={`${styles.logo} ${variante ? styles[variante] : ''} ${className}`}
      style={{ ['--ls' as string]: `${tam}px` }}
      role="img"
      aria-label="Black Ticket"
    >
      <span className={styles.sc} aria-hidden="true">
        Black
      </span>
      <span className={styles.wd} aria-hidden="true">
        <i>★</i> TICKET <i>★</i>
      </span>
    </span>
  );
}
