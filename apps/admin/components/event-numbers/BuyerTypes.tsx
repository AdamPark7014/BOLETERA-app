'use client';

import { useEffect, useState } from 'react';
import { getBuyerTypes, type BuyerTypeSales } from '@/lib/promoter-api';
import styles from './EventNumbers.module.scss';

const num = new Intl.NumberFormat('es-MX');
const mxn = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});

/**
 * Boletos y venta por tipo de comprador, con el detalle por zona al abrir cada renglón. La cuenta la hace
 * la API (`promoter/events/:id/buyer-types`); aquí solo se pinta. Si el evento vende un solo tipo o aún no
 * vende, la tarjeta no aparece: no hay nada que comparar.
 */
export function BuyerTypes({ token, eventId }: { token: string; eventId: string }) {
  const [data, setData] = useState<BuyerTypeSales | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    getBuyerTypes(token, eventId)
      .then((d) => {
        if (alive) setData(d);
      })
      .catch(() => {
        if (alive) setData(null);
      });
    return () => {
      alive = false;
    };
  }, [token, eventId]);

  if (!data || data.types.length < 2 || data.totalTickets === 0) return null;

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>Vendido por tipo de comprador</h2>
      <ul className={styles.zones}>
        {data.types.map((t) => {
          const isOpen = open === t.type;
          const pct = Math.round(t.share);
          return (
            <li key={t.type}>
              <button
                type="button"
                className={styles.zoneRow}
                aria-expanded={isOpen}
                disabled={t.zones.length === 0}
                onClick={() => setOpen(isOpen ? null : t.type)}
              >
                <span className={styles.zoneName}>{t.type}</span>
                <span className={styles.zoneBar}>
                  <span
                    className={styles.meter}
                    style={{ display: 'block' }}
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    aria-label={`${t.type}: ${pct} % de los boletos`}
                  >
                    <span style={{ width: `${Math.min(100, Math.max(0, t.share))}%` }} />
                  </span>
                </span>
                <span className={styles.zoneCount}>
                  {num.format(t.tickets)} <small>· {pct} %</small>
                </span>
                <span className={styles.zoneMoney}>{mxn.format(t.revenue)}</span>
              </button>
              {isOpen ? (
                <ul className={styles.zoneSub}>
                  {t.zones.map((z) => (
                    <li key={z.zone}>
                      <span>{z.zone}</span>
                      <span />
                      <span>{num.format(z.tickets)}</span>
                      <span>{mxn.format(z.revenue)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
