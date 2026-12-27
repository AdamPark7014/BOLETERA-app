'use client';

import type { PosReceipt } from '@/lib/pos';
import { printBrowserReceipt, receiptWhen } from '@/lib/pos';
import { labelPaymentParts } from '@/lib/cash';
import { formatTicketAmount } from '@boletera/ui';
import { changeBreakdownLabel } from '@/lib/cash';
import { seatTextOr } from '@/lib/seat-label';
import { SendTickets } from './SendTickets';
import styles from './PrintableReceipt.module.scss';

type Props = {
  receipt: PosReceipt;
  onClose?: () => void;
  /** Lo capturado en la venta, para no volver a teclearlo al entregar por correo o WhatsApp. */
  buyer?: { email?: string; phone?: string };
  /** La pantalla de venta pone «Nueva venta» e «Imprimir» en su panel de cobro: aquí no se repiten. */
  hideActions?: boolean;
};

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  COMP: 'Cortesía',
  MIXED: 'Mixto',
};

export function paymentLabel(receipt: PosReceipt): string {
  if (receipt.paymentParts?.length) {
    return `Mixto · ${labelPaymentParts(receipt.paymentParts)}`;
  }
  return METHOD_LABEL[receipt.paymentMethod] ?? receipt.paymentMethod;
}

export function PrintableReceipt({ receipt, onClose, buyer, hideActions }: Props) {
  const change = receipt.changeGiven ?? 0;
  return (
    <>
      <div id="bt-receipt-print" className={styles.printRoot} aria-hidden="true" />
      <div className={styles.panel} role="status">
        {/* El cambio se dice una sola vez y grande. En la venta lo dice el panel de cobro (`hideActions`). */}
        {change > 0 && !hideActions ? (
          <div className={styles.changeHero}>
            <span>Cambio a entregar</span>
            <strong>{formatTicketAmount(change)}</strong>
            <small>{changeBreakdownLabel(change)}</small>
          </div>
        ) : null}
        <div className={styles.folio}>{receipt.receiptNumber}</div>
        <div className={styles.meta}>{receiptWhen(receipt)}</div>
        <div className={styles.event}>{receipt.eventName}</div>

        <div className={styles.line}>
          <span>Boletos</span>
          <span>{receipt.quantity}</span>
        </div>
        <div className={styles.line}>
          <span>Subtotal</span>
          <span>{formatTicketAmount(receipt.subtotal)}</span>
        </div>
        {receipt.fees > 0 ? (
          <div className={styles.line}>
            <span>Cargos</span>
            <span>{formatTicketAmount(receipt.fees)}</span>
          </div>
        ) : null}
        {receipt.taxes > 0 ? (
          <div className={styles.line}>
            <span>IVA</span>
            <span>{formatTicketAmount(receipt.taxes)}</span>
          </div>
        ) : null}
        <div className={styles.total}>
          <span>Total</span>
          <strong>{formatTicketAmount(receipt.total)}</strong>
        </div>

        <div className={styles.line}>
          <span>Pago</span>
          <span>{paymentLabel(receipt)}</span>
        </div>
        {receipt.cashReceived != null ? (
          <div className={styles.line}>
            <span>Recibido</span>
            <span>{formatTicketAmount(receipt.cashReceived)}</span>
          </div>
        ) : null}

        {receipt.ticketCodes?.length ? (
          <ul className={styles.tickets}>
            {receipt.ticketCodes.map((t) => (
              <li key={t.barcode}>
                {seatTextOr(t.seatInfo, 'Boleto')} ·{' '}
                <span className={styles.codigo}>{t.barcode}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {receipt.orderId ? (
          <SendTickets
            orderId={receipt.orderId}
            eventTitle={receipt.eventName}
            initialEmail={buyer?.email}
            initialPhone={buyer?.phone}
          />
        ) : null}

        {hideActions ? null : (
          <div className={styles.actions}>
            {onClose ? (
              <button type="button" className={styles.printBtn} onClick={onClose}>
                Nueva venta
              </button>
            ) : null}
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => printBrowserReceipt(receipt)}
            >
              Imprimir
            </button>
          </div>
        )}
      </div>
    </>
  );
}
