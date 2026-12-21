'use client';

import { changeBreakdownLabel, mixedCashState, splitMixedPayment } from '@/lib/cash';
import { formatTicketAmount } from '@boletera/ui';
import styles from '../app/venta/venta.module.scss';

/** True cuando ambas partes suman el total y el efectivo recibido cubre la parte en efectivo. */
export function canChargeMixed(due: number, cashPart: string, cashReceived: string): boolean {
  const split = splitMixedPayment(due, cashPart);
  if (!split.valid || split.cashPart <= 0 || split.cardPart <= 0) return false;
  return mixedCashState(split.cashPart, cashReceived).sufficient;
}

type Props = {
  due: number;
  cashPart: string;
  onCashPartChange: (v: string) => void;
  cashReceived: string;
  onCashReceivedChange: (v: string) => void;
};

export function MixedTenderPanel({
  due,
  cashPart,
  onCashPartChange,
  cashReceived,
  onCashReceivedChange,
}: Props) {
  const split = splitMixedPayment(due, cashPart);
  const cash = mixedCashState(split.cashPart, cashReceived);

  return (
    <>
      <div className={styles.rc}>
        <label>
          <small>En efectivo</small>
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder="$0"
            aria-label="Parte pagada en efectivo"
            value={cashPart}
            onChange={(e) => onCashPartChange(e.target.value.replace(/[^\d.]/g, ''))}
          />
        </label>
        <div>
          <small>Con tarjeta</small>
          <b>{formatTicketAmount(split.valid ? split.cardPart : 0)}</b>
        </div>
      </div>

      {!split.valid && split.error ? (
        <div className={`${styles.estado} ${styles.estadoMal}`} role="alert">
          <strong>{split.error}</strong>
        </div>
      ) : null}

      {split.valid && split.cashPart > 0 ? (
        <div className={styles.rc}>
          <label>
            <small>Recibido</small>
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="$0"
              aria-label="Efectivo recibido"
              value={cashReceived}
              onChange={(e) => onCashReceivedChange(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </label>
          <div
            className={cash.sufficient ? styles.chg : styles.falta}
            title={
              cash.sufficient && cash.change > 0 ? changeBreakdownLabel(cash.change) : undefined
            }
          >
            <small>{cash.sufficient ? 'Cambio' : 'Faltan'}</small>
            <b>{formatTicketAmount(cash.sufficient ? cash.change : cash.missing)}</b>
          </div>
        </div>
      ) : null}

      {split.valid && split.cashPart > 0 && split.cardPart > 0 ? (
        <div className={styles.estado} role="status">
          <strong>Pago mixto</strong>
          <span>
            Efectivo {formatTicketAmount(split.cashPart)} · Tarjeta{' '}
            {formatTicketAmount(split.cardPart)}. Pasa la tarjeta por la parte con terminal.
          </span>
        </div>
      ) : null}
    </>
  );
}
