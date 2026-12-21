'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatEventDateTime } from '@boletera/ui';
import { API_BASE as API } from '@/lib/api';
import { authHeaders } from '@/lib/auth';
import styles from './cuenta.module.scss';

type Item = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  venue: string | null;
  city: string | null;
  because: string | null;
};

/**
 * «De quienes sigues»: próximas fechas de los recintos y artistas que la persona sigue. No aparece si no sigue a
 * nadie (el botón «Seguir» está en la ficha de cada recinto).
 */
export function FollowingSection() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/me/follows/events`, {
      headers: authHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: Item[] } | null) => setItems(data?.items?.slice(0, 6) ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (items.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby="following-title">
      <h2 id="following-title">De quienes sigues</h2>
      <ul className={styles.list}>
        {items.map((e) => (
          <li key={e.id}>
            <div>
              <strong>{e.title}</strong>
            </div>
            <p>
              {formatEventDateTime(new Date(e.startsAt))}
              {e.venue ? ` · ${e.venue}` : ''}
              {e.because ? ` · Porque sigues a ${e.because}` : ''}
            </p>
            <div className={styles.orderLinks}>
              <Link href={`/events/${e.slug}`}>Ver evento</Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
