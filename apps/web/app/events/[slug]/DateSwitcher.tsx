import Link from 'next/link';
import { formatTime } from '@boletera/ui';
import { dateBlock } from '@/lib/event-display';
import type { EventDateOption } from '@/lib/event-dates';
import styles from './dates.module.scss';

/** Las fechas del mismo evento: cada una abre su propia ficha, con su recinto y sus precios. */
export function DateSwitcher({
  dates,
  currentId,
}: {
  dates: EventDateOption[];
  currentId: string;
}) {
  if (!dates.length) return null;
  return (
    <section className={styles.dates} aria-labelledby="fechas-title">
      <h2 id="fechas-title" className={styles.title}>
        Elige tu fecha
      </h2>
      <ul className={styles.list} data-scroll-x>
        {dates.map((date) => {
          const when = dateBlock(date.startsAt);
          const note = date.soldOut ? 'Agotado' : date.mark;
          return (
            <li key={date.id}>
              <Link
                href={`/events/${date.slug}`}
                className={styles.date}
                aria-current={date.id === currentId ? 'page' : undefined}
                data-out={date.soldOut || undefined}
              >
                <span className={styles.block}>
                  <span className={styles.day}>{when.day}</span>
                  <span className={styles.month}>{when.month}</span>
                </span>
                <span className={styles.copy}>
                  <span className={styles.time}>{formatTime(date.startsAt)}</span>
                  <span className={styles.place}>
                    {date.venue.name}, {date.venue.city}
                  </span>
                  {note ? <span className={styles.note}>{note}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
