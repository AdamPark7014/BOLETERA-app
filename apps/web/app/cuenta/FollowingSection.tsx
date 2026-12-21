'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatEventDateTime } from '@boletera/ui';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { API_BASE as API } from '@/lib/api';
import { authHeaders } from '@/lib/auth';
import styles from './cuenta-v5.module.scss';

type Item = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  /** Zona IANA del evento (la manda la API): su hora se lee en la del recinto. */
  timezone?: string | null;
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
      <ul className={styles.cardList}>
        {items.map((e) => (
          <li key={e.id} className={styles.cardItem}>
            <div className={styles.cardHead}>
              <strong>{e.title}</strong>
            </div>
            <p className={styles.cardMeta}>
              {formatEventDateTime(new Date(e.startsAt), zonaDelEvento(e))}
              {notaDeHora(e) ? ` · ${notaDeHora(e)}` : ''}
              {e.venue ? ` · ${e.venue}` : ''}
            </p>
            {e.because ? <p className={styles.cardBecause}>Porque sigues a {e.because}</p> : null}
            <Link href={`/events/${e.slug}`} className={styles.cardLink}>
              Ver evento
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
