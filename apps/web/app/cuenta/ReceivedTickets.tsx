'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatEventDateTime } from '@boletera/ui';
import { fetchWallet, ticketSeatText, type WalletEvent } from '@/lib/wallet';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import styles from './cuenta-v5.module.scss';

/** Igual que «Próximos» de las compras propias: sigue visible hasta 6 h después de empezar. */
const GRACE_MS = 6 * 60 * 60 * 1000;

/**
 * «Boletos que te llegaron»: los que están a tu nombre por transferencia o por compra en reventa. No vienen de ninguna
 * orden propia (`/orders/mine`), por eso se leen de la cartera (`/orders/mine/wallet`) y se descartan los que ya salen en
 * tus órdenes (`ownCodes`) para no repetirlos. Cada uno abre su página con el QR (`/boletos/:id`).
 */
export function ReceivedTickets({
  ownCodes,
  refreshKey = 0,
  onLoaded,
}: {
  ownCodes: ReadonlySet<string>;
  /** Cambia cuando la cuenta se vuelve a leer: la cartera se pide otra vez. */
  refreshKey?: number;
  /** Cuántos boletos recibidos hay (0 si falló la lectura): la página decide si dice «aún no tienes boletos». */
  onLoaded?: (count: number) => void;
}) {
  const router = useRouter();
  const [events, setEvents] = useState<WalletEvent[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWallet(controller.signal).then((r) => {
      if (controller.signal.aborted) return;
      setEvents(r.ok ? r.events : []);
    });
    return () => controller.abort();
  }, [refreshKey]);

  const groups = useMemo(() => {
    const now = Date.now();
    return (events ?? [])
      .filter((e) => new Date(e.startsAt).getTime() >= now - GRACE_MS)
      .map((e) => ({
        ...e,
        tickets: e.tickets.filter((t) => t.status === 'SOLD' && !ownCodes.has(t.code)),
      }))
      .filter((e) => e.tickets.length > 0)
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }, [events, ownCodes]);

  const total = groups.reduce((n, g) => n + g.tickets.length, 0);
  useEffect(() => {
    if (events) onLoaded?.(total);
  }, [events, total, onLoaded]);

  if (groups.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby="received-title">
      <h2 id="received-title">Boletos que te llegaron</h2>
      <p className={styles.hint}>Te los transfirieron o los compraste en reventa.</p>
      <ul className={styles.cardList}>
        {groups.flatMap((g) =>
          g.tickets.map((t) => (
            <li key={t.id} className={styles.cardItem}>
              <div className={styles.cardHead}>
                <strong>{g.title}</strong>
              </div>
              <p className={styles.cardMeta}>
                {formatEventDateTime(new Date(g.startsAt), zonaDelEvento(g))}
                {notaDeHora(g) ? ` · ${notaDeHora(g)}` : ''}
                {g.venue ? ` · ${g.venue}` : ''}
              </p>
              <p className={styles.cardBecause}>{ticketSeatText(t)}</p>
              <div className={styles.saleActions}>
                <button
                  type="button"
                  className={styles.btnInk}
                  onClick={() => router.push(`/boletos/${t.id}`)}
                >
                  Ver boleto
                </button>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
