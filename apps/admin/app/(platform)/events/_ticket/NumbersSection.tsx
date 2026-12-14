'use client';

import { useCallback, useEffect, useState } from 'react';
import { SalesMatrix } from '@/components/event-numbers/SalesMatrix';
import { EventNumbers } from '@/components/event-numbers/EventNumbers';
import { getEventNumbers, type EventNumbers as Numbers } from '@/lib/promoter-api';
import { ApiErrorView } from '../_shared/api-state';
import styles from './frame.module.scss';

/** Ventas, zonas, aforo y nuestro margen del evento (solo equipo interno). Se refresca cada minuto. */
export function NumbersSection({ eventId, token }: { eventId: string; token: string }) {
  const [data, setData] = useState<Numbers | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    getEventNumbers(token, eventId)
      .then((n) => {
        setData(n);
        setError(null);
      })
      .catch(setError);
  }, [eventId, token]);

  useEffect(() => {
    load();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Ventas y margen</h1>
        <p className={styles.quiet}>
          Lo vendido, por zona y por día, y cuánto nos queda. Se actualiza solo cada minuto.
        </p>
      </header>
      {error && !data ? (
        <ApiErrorView error={error} context="leer las ventas del evento" onRetry={load} />
      ) : data ? (
        <div className={styles.stack}>
          <EventNumbers numbers={data} />
          <SalesMatrix token={token} eventId={eventId} numbers={data} />
        </div>
      ) : (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando ventas">
          <div className={styles.skeleton} style={{ height: 120 }} />
          <div className={styles.skeleton} style={{ height: 320 }} />
        </div>
      )}
    </section>
  );
}
