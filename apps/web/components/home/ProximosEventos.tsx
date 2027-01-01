import type { CSSProperties } from 'react';
import { columnasCss } from '@/lib/columnas';
import { onePerEvent } from '@/lib/event-dates';
import { EventCard, type CardEvent } from './EventCard';
import styles from './home.module.scss';

/** Dos renglones de tres en tableta; en escritorio se ven cinco, los de un renglón (`.aLaVenta`). */
const MAXIMO = 6;
const ESCRITORIO = 5;

/** Debajo de una página vacía: qué sí hay a la venta. Sin eventos no pinta nada. */
export function ProximosEventos({ eventos }: { eventos: CardEvent[] }) {
  const lista = onePerEvent(eventos).slice(0, MAXIMO);
  if (!lista.length) return null;
  return (
    <section className={`${styles.section} ${styles.trasVacio}`} aria-labelledby="proximos-title">
      <h2 className={styles.h2} id="proximos-title" style={{ marginBottom: 20 }}>
        A la venta
      </h2>
      <ul
        className={`${styles.grid} ${styles.aLaVenta}`}
        data-total={lista.length}
        style={
          {
            ...columnasCss(lista.length, 3),
            '--cols-d': Math.min(lista.length, ESCRITORIO),
          } as CSSProperties
        }
      >
        {lista.map((e) => (
          <li key={e.id}>
            <EventCard event={e} />
          </li>
        ))}
      </ul>
    </section>
  );
}
