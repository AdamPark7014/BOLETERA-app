import styles from './inicio.module.scss';

/** Cinta con las ciudades que tienen eventos (de las facetas de la API). Decorativa: el selector de ciudad ya existe. */
export function Marquesina({ ciudades }: { ciudades: string[] }) {
  if (ciudades.length === 0) return null;
  let base = ciudades;
  while (base.length < 6) base = [...base, ...ciudades];
  const items = [...base, ...base];
  return (
    <div className={styles.marq} aria-hidden="true">
      <div className={styles.marqT}>
        {items.map((c, i) => (
          <span key={`${c}-${i}`}>{c}</span>
        ))}
      </div>
    </div>
  );
}
