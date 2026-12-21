'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatEventDateTime } from '@boletera/ui';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { API_BASE as API } from '@/lib/api';
import { authHeaders } from '@/lib/auth';
import { formatShortDate } from '@/lib/refund-policy';
import styles from './cuenta-v5.module.scss';

type Alert = {
  eventId: string;
  createdAt: string;
  notifiedAt: string | null;
  saleOpen: boolean;
  event: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    /** Zona IANA del evento (la manda la API): su hora se lee en la del recinto. */
    timezone?: string | null;
    salesStartAt: string | null;
  };
};

/**
 * «Avisos de venta»: los eventos donde la persona pidió «Avísame cuando abra la venta» (`/me/sale-alerts`).
 * No aparece si no hay ninguno. «Quitar» borra el aviso al momento y lo dice en una línea.
 */
export function SaleAlertsSection() {
  const [items, setItems] = useState<Alert[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/me/sale-alerts`, {
      headers: authHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: Alert[] } | null) => setItems(data?.items ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function remove(alert: Alert) {
    setBusyId(alert.eventId);
    setNotice(null);
    try {
      const res = await fetch(`${API}/me/sale-alerts/${encodeURIComponent(alert.eventId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        setNotice({ kind: 'err', text: 'No pudimos quitar el aviso. Inténtalo de nuevo.' });
        return;
      }
      setItems((rows) => rows.filter((r) => r.eventId !== alert.eventId));
      setNotice({ kind: 'ok', text: `Quitamos el aviso de «${alert.event.title}».` });
    } catch {
      setNotice({
        kind: 'err',
        text: 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.',
      });
    } finally {
      setBusyId(null);
    }
  }

  if (items.length === 0 && !notice) return null;

  return (
    <section className={styles.section} aria-labelledby="sale-alerts-title">
      <h2 id="sale-alerts-title">Avisos de venta</h2>
      {notice ? (
        <p
          className={notice.kind === 'ok' ? styles.toastOk : styles.toastErr}
          role={notice.kind === 'ok' ? 'status' : 'alert'}
        >
          {notice.text}
        </p>
      ) : null}
      <ul className={styles.cardList}>
        {items.map((a) => (
          <li key={a.eventId} className={styles.cardItem}>
            <div className={styles.cardHead}>
              <strong>{a.event.title}</strong>
              <span className={styles.saleStatus} data-status={a.saleOpen ? 'ACTIVE' : undefined}>
                {a.saleOpen ? 'Ya hay boletos' : 'Esperando la venta'}
              </span>
            </div>
            <p className={styles.cardMeta}>
              {formatEventDateTime(new Date(a.event.startsAt), zonaDelEvento(a.event))}
              {notaDeHora(a.event) ? ` · ${notaDeHora(a.event)}` : ''}
            </p>
            <p className={styles.cardBecause}>
              {a.saleOpen
                ? a.notifiedAt
                  ? `Te avisamos el ${formatShortDate(a.notifiedAt)}.`
                  : 'La venta ya abrió.'
                : a.event.salesStartAt
                  ? `La venta abre el ${formatShortDate(a.event.salesStartAt)}.`
                  : 'Te avisamos en cuanto abra la venta.'}
            </p>
            <div className={styles.saleActions}>
              <Link href={`/events/${a.event.slug}`} className={styles.cardLink}>
                Ver evento
              </Link>
              <button
                type="button"
                className={styles.cardLink}
                onClick={() => void remove(a)}
                disabled={busyId === a.eventId}
                aria-label={`Quitar el aviso de ${a.event.title}`}
              >
                {busyId === a.eventId ? 'Quitando…' : 'Quitar'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
