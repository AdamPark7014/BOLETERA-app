'use client';

import frame from '../../events/_ticket/frame.module.scss';
import { bucketIsClean, isOff, money, plural, signedMoney, type Bucket } from './data';
import styles from './conciliacion.module.scss';

export type CuadreFocus = { currency: string | null; filter: 'sin_pago' | 'distinto' };

/**
 * Cuadre de una moneda: esperado, liquidado, reembolsado y diferencia, más los dos conteos que mandan a la tabla.
 * La diferencia solo se pinta en rojo cuando no es cero.
 */
export function CuadreCard({
  bucket,
  currencyFilter,
  canSeeRefunds,
  compact = false,
  onFocus,
  onRefunds,
}: {
  bucket: Bucket;
  /** Moneda que se manda al filtro; `null` si solo hay una moneda y no hace falta filtrar por ella. */
  currencyFilter: string | null;
  canSeeRefunds: boolean;
  /** Una moneda secundaria que cuadra: una sola línea en vez de la tarjeta completa. */
  compact?: boolean;
  onFocus: (focus: CuadreFocus) => void;
  onRefunds: () => void;
}) {
  const { currency } = bucket;
  const off = isOff(bucket.difference);
  const clean = bucketIsClean(bucket);
  const links = [
    bucket.ordersWithoutPayment > 0 ? (
      <button
        key="sin_pago"
        type="button"
        className={styles.linkBtn}
        onClick={() => onFocus({ currency: currencyFilter, filter: 'sin_pago' })}
      >
        {plural(bucket.ordersWithoutPayment, 'orden', 'órdenes')} sin pago
      </button>
    ) : null,
    bucket.mismatchedOrders > 0 ? (
      <button
        key="distinto"
        type="button"
        className={styles.linkBtn}
        onClick={() => onFocus({ currency: currencyFilter, filter: 'distinto' })}
      >
        {bucket.mismatchedOrders.toLocaleString('es-MX')} con monto distinto
      </button>
    ) : null,
    canSeeRefunds && bucket.pendingRefunds > 0 ? (
      <button key="reembolsos" type="button" className={styles.linkBtn} onClick={onRefunds}>
        {money(bucket.pendingRefunds, currency)} por reembolsar
      </button>
    ) : null,
  ].filter(Boolean);

  if (compact) {
    return (
      <section className={styles.cuadreCompact} aria-label={`Cuadre en ${currency}`}>
        <h2 className={styles.cuadreTitle}>
          <span className={styles.currency}>{currency}</span>
          <span className={styles.muted}>{plural(bucket.orders, 'orden', 'órdenes')}</span>
        </h2>
        <dl className={styles.compactGrid}>
          <Mini label="Esperado" value={money(bucket.expected, currency)} />
          <Mini label="Liquidado" value={money(bucket.settled, currency)} />
          <Mini label="Reembolsado" value={money(bucket.refunded, currency)} />
          <Mini label="Diferencia" value={signedMoney(bucket.difference, currency)} />
        </dl>
        <span className={frame.chipOk}>Cuadra</span>
      </section>
    );
  }

  return (
    <section className={styles.cuadre} aria-label={`Cuadre en ${currency}`}>
      <header className={styles.cuadreHead}>
        <h2 className={styles.cuadreTitle}>
          <span className={styles.currency}>{currency}</span>
          <span className={styles.muted}>
            {plural(bucket.orders, 'orden cobrada', 'órdenes cobradas')}
          </span>
        </h2>
        <span className={clean ? frame.chipOk : frame.chipDanger}>
          {clean ? 'Cuadra' : 'Hay diferencias'}
        </span>
      </header>
      <dl className={styles.cuadreGrid}>
        <Cell
          label="Esperado"
          value={money(bucket.expected, currency)}
          note="Lo cobrado, también lo ya devuelto"
        />
        <Cell
          label="Liquidado"
          value={money(bucket.settled, currency)}
          note="Lo que declaró Banorte"
        />
        <Cell
          label="Reembolsado"
          value={money(bucket.refunded, currency)}
          note="Devoluciones completas"
        />
        <Cell
          label="Diferencia"
          value={signedMoney(bucket.difference, currency)}
          note="Liquidado − esperado"
          off={off}
        />
      </dl>
      {links.length > 0 ? <div className={styles.cuadreFoot}>{links}</div> : null}
    </section>
  );
}

function Cell({
  label,
  value,
  note,
  off = false,
}: {
  label: string;
  value: string;
  note: string;
  off?: boolean;
}) {
  return (
    <div className={styles.cell}>
      <dt className={styles.cellLabel}>{label}</dt>
      <dd className={off ? `${styles.cellValue} ${styles.off}` : styles.cellValue}>{value}</dd>
      <dd className={styles.cellNote}>{note}</dd>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.mini}>
      <dt className={styles.cellLabel}>{label}</dt>
      <dd className={styles.miniValue}>{value}</dd>
    </div>
  );
}
