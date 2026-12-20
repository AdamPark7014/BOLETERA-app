'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { TicketState } from '@boletera/ui';
import { CATEGORY_LABEL, availability } from '@/lib/event-display';
import { onePerEvent } from '@/lib/event-dates';
import { EventCard, type CardEvent } from './EventCard';
import styles from './home.module.scss';

/** Un acceso lleva a muchos eventos: en plural, como el menú («Conciertos»). */
const PLURAL: Record<string, string> = { MUSIC: 'Conciertos', FESTIVAL: 'Festivales' };

/** Ícono de línea por categoría para las teselas de «Explorar» (revisor r6: «teselas solo de texto»). */
const CAT_ICON: Record<string, string> = {
  MUSIC: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  SPORTS: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18M3.5 9h17M3.5 15h17',
  THEATER: 'M4 4h16v6a8 8 0 0 1-16 0V4Zm4 5h.01M16 9h.01M9 14c1.5 1 4.5 1 6 0',
  COMEDY: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 14c2 2.5 6 2.5 8 0M9 9h.01M15 9h.01',
  FESTIVAL: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z',
  CONFERENCE: 'M12 3v10m-4-4a4 4 0 0 0 8 0M12 17v4m-4 0h8',
  WORKSHOP: 'M14 6l4 4-9 9H5v-4l9-9Zm2-2 4 4',
  FAMILY:
    'M8 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm8 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5 21v-8a3 3 0 0 1 6 0v8m2 0v-8a3 3 0 0 1 6 0v8',
  STANDUP: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm0 11v7',
  CINEMA: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4',
  OTHER: 'M4 7h16v10H4zM9 7v10',
};

function withinWeek(events: CardEvent[], now: Date): CardEvent[] {
  const end = now.getTime() + 7 * 86_400_000;
  return events.filter((e) => {
    const t = new Date(e.startsAt).getTime();
    return t >= now.getTime() - 3_600_000 && t <= end;
  });
}

function scarceEvents(events: CardEvent[]): CardEvent[] {
  return events
    .map((e) => ({ e, stock: availability(e.offers) }))
    .filter(({ stock }) => !stock.soldOut && stock.remaining != null && stock.remaining <= 100)
    .sort((a, b) => (a.stock.remaining ?? 999) - (b.stock.remaining ?? 999))
    .slice(0, 12)
    .map(({ e }) => e);
}

function nearYou(events: CardEvent[]): { city: string; list: CardEvent[] } | null {
  const counts = new Map<string, CardEvent[]>();
  for (const e of events) {
    const city = e.venue?.city?.trim();
    if (!city) continue;
    const list = counts.get(city) ?? [];
    list.push(e);
    counts.set(city, list);
  }
  let best: { city: string; list: CardEvent[] } | null = null;
  for (const [city, list] of counts) {
    if (!best || list.length > best.list.length) best = { city, list: list.slice(0, 12) };
  }
  return best;
}

function Rail({ id, title, events }: { id: string; title: string; events: CardEvent[] }) {
  if (events.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby={`${id}-title`}>
      <div className={styles.sectionHead}>
        <h2 className={styles.h2} id={`${id}-title`}>
          {title}
        </h2>
        <Link href="/events" className={styles.railMore}>
          Ver todos
        </Link>
      </div>
      <ul className={styles.rail} data-scroll-x aria-label={title}>
        {events.map((event, i) => (
          <li key={event.id} className={styles.railItem}>
            {/* Las primeras de la fila cargan de una vez: la que asoma a medias no se queda en negro. */}
            <EventCard event={event} eager={i < 6} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Carruseles del inicio: esta semana, últimos boletos, cerca de ti y categorías. */
export function HomeRails({
  events,
  failed = false,
  featuredId,
}: {
  events: CardEvent[];
  failed?: boolean;
  /** El evento del héroe no se repite como primera tarjeta de «Esta semana» (revisor r5). */
  featuredId?: string;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
  }, []);

  const week = useMemo(
    () =>
      onePerEvent(now ? withinWeek(events, now) : events)
        .filter((e) => e.id !== featuredId)
        .slice(0, 12),
    [events, now, featuredId]
  );
  const last = useMemo(() => onePerEvent(scarceEvents(events)), [events]);
  const near = useMemo(() => nearYou(onePerEvent(events)), [events]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of onePerEvent(events)) {
      const key = e.category || 'OTHER';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Object.entries(CATEGORY_LABEL)
      .map(([key, label]) => ({ key, label: PLURAL[key] ?? label, count: counts.get(key) ?? 0 }))
      .filter((c) => c.count > 0);
  }, [events]);

  if (failed) {
    return (
      <TicketState
        kind="error"
        title="No pudimos cargar la cartelera"
        body="Intenta de nuevo en un momento."
        minHeight={280}
      />
    );
  }

  if (events.length === 0) {
    return (
      <TicketState
        title="Pronto habrá funciones"
        body="Mientras tanto revisa membresías o vuelve más tarde."
        minHeight={280}
        action={
          <Link href="/membresias" className="bt-action">
            Ver membresías
          </Link>
        }
      />
    );
  }

  return (
    <>
      <Rail id="semana" title="Esta semana" events={week} />
      <Rail id="ultimos" title="Últimos boletos" events={last} />
      {near ? <Rail id="cerca" title={`Cerca de ti · ${near.city}`} events={near.list} /> : null}

      {categories.length > 0 ? (
        <section className={`${styles.section} ${styles.cats}`} aria-labelledby="cats-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.h2} id="cats-title">
              Explorar
            </h2>
          </div>
          <ul className={styles.catGrid}>
            {categories.map((cat) => (
              <li key={cat.key}>
                <Link href={`/categoria/${cat.key}`} className={styles.catCard} data-cat={cat.key}>
                  <svg className={styles.catIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d={CAT_ICON[cat.key] ?? CAT_ICON.OTHER} />
                  </svg>
                  <span className={styles.catName}>{cat.label}</span>
                  <span className={styles.catCount}>
                    {cat.count} {cat.count === 1 ? 'evento' : 'eventos'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
