'use client';

import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { downloadStatementCsv, getStatement, type EventStatement } from '@/lib/promoter-api';
import styles from './Statement.module.scss';

const mxn = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const day = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const CHANNEL: Record<string, string> = {
  WEB: 'Web',
  MOBILE: 'App',
  TAQUILLA: 'Taquilla',
  AFFILIATE: 'Afiliados',
  PROMOTER: 'Promotor',
  CORPORATE: 'Corporativo',
};

/**
 * Estado de cuenta del evento, línea por línea: lo que se vendió, lo que se descuenta y el neto a pagar, con la
 * reserva para contracargos y su fecha de liberación.
 */
export function Statement({ token, eventId }: { token: string; eventId: string }) {
  const [data, setData] = useState<EventStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    getStatement(token, eventId)
      .then((s) => alive && setData(s))
      .catch(
        (e: unknown) =>
          alive &&
          setError(e instanceof ApiError ? e.userMessage : 'No se leyó el estado de cuenta.')
      );
    return () => {
      alive = false;
    };
  }, [token, eventId]);

  if (error) return <p className={styles.quiet}>{error}</p>;
  if (!data) return <div className={styles.skeleton} aria-busy="true" aria-label="Cargando" />;

  const rows = data.rows.filter((r) => r.key !== 'NET');
  return (
    <section className={styles.card} aria-labelledby="estado-cuenta">
      <header className={styles.head}>
        <div>
          <h2 id="estado-cuenta" className={styles.title}>
            Estado de cuenta
          </h2>
          <p className={styles.quiet}>
            {data.ticketsSold.toLocaleString('es-MX')}{' '}
            {data.ticketsSold === 1 ? 'boleto vendido' : 'boletos vendidos'}
            {rows.some((r) => r.key === 'REFUNDS' && r.amount < 0)
              ? ', contando los devueltos'
              : ''}
            {data.courtesies ? ` · ${data.courtesies.toLocaleString('es-MX')} cortesías` : ''}
          </p>
        </div>
        <div className={styles.net}>
          <span>Neto a pagar</span>
          <strong>{mxn.format(data.net)}</strong>
        </div>
      </header>

      <div className={styles.grid}>
        <table className={styles.table}>
          <caption className={styles.caption}>Movimientos</caption>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.info ? styles.info : undefined}>
                <th scope="row">
                  {r.label}
                  {r.count ? (
                    <span className={styles.count}> · {r.count.toLocaleString('es-MX')}</span>
                  ) : null}
                </th>
                <td className={r.amount < 0 && !r.info ? styles.out : undefined}>
                  {r.info && r.key === 'COURTESIES' ? '—' : mxn.format(r.amount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Neto a pagar</th>
              <td>{mxn.format(data.net)}</td>
            </tr>
          </tfoot>
        </table>

        <table className={styles.table}>
          <caption className={styles.caption}>Venta por zona y canal</caption>
          <tbody>
            {data.zones.length === 0 ? (
              <tr>
                <th scope="row">Sin ventas todavía</th>
                <td />
              </tr>
            ) : (
              data.zones.map((z) => (
                <tr key={z.zone + z.channel}>
                  <th scope="row">
                    {z.zone}
                    <span className={styles.count}>
                      {' '}
                      · {CHANNEL[z.channel] ?? z.channel} · {z.tickets.toLocaleString('es-MX')}
                    </span>
                  </th>
                  <td>{mxn.format(z.amount)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <footer className={styles.foot}>
        <p className={styles.quiet}>
          Reserva de {mxn.format(data.reserve.amount)} se libera el{' '}
          {day.format(new Date(data.reserve.releaseAt))}.
        </p>
        <button
          type="button"
          className={styles.download}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void downloadStatementCsv(token, eventId).finally(() => setBusy(false));
          }}
        >
          {busy ? 'Preparando…' : 'Descargar estado de cuenta (CSV)'}
        </button>
      </footer>
    </section>
  );
}
