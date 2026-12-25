'use client';

import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Field, TicketButton, useEscapeKey, useFocusTrap, useLockBodyScroll } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { formatWhen } from '../../events/_ticket/read';
import { orderStatusMeta } from '../../orders/_ui/orderModel';
import { DEVUELTA } from '../../orders/_v4/ordenes';
import { URGENT_HOURS, isOff, money, queueTime, signedMoney, type ReviewRow } from './data';
import styles from './conciliacion.module.scss';

const EYEBROW: Record<ReviewRow['kind'], string> = {
  mismatch: 'Diferencia',
  incident: 'Incidencia',
  refund: 'Reembolso por completar',
};

const DATE_LABEL: Record<ReviewRow['kind'], string> = {
  mismatch: 'Fecha de la orden',
  incident: 'Registrada',
  refund: 'Solicitado',
};

/**
 * Panel lateral de una fila: qué pasó, las cifras y el siguiente paso. Para un reembolso trae la referencia de
 * Banorte y el cierre con confirmación; para lo demás, el salto a la orden.
 */
export function DetailPanel({
  row,
  token,
  canRefund,
  onClose,
  onCompleted,
}: {
  row: ReviewRow;
  token: string;
  canRefund: boolean;
  onClose: () => void;
  onCompleted: (row: ReviewRow) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [confirming, setConfirming] = useState(false);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refund = row.refund;

  useFocusTrap(panelRef, true);
  useLockBodyScroll(true);
  useEscapeKey(() => {
    if (!busy) onClose();
  }, true);

  async function complete() {
    if (!refund || busy) return;
    setBusy(true);
    setError(null);
    const banorteReference = reference.trim();
    try {
      await adminApi(`/payments/refunds/${refund.id}/complete`, token, {
        method: 'POST',
        body: JSON.stringify(banorteReference ? { banorteReference } : {}),
      });
      onCompleted(row);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.userMessage : 'No se marcó. Revisa la conexión.');
      setBusy(false);
    }
  }

  const status = row.orderStatus
    ? row.devuelta
      ? DEVUELTA
      : orderStatusMeta(row.orderStatus)
    : null;
  const buyer = refund
    ? [refund.buyerName, refund.buyerEmail].filter(Boolean).join(' · ') || null
    : null;

  return (
    <div className={styles.overlay} onClick={busy ? undefined : onClose}>
      <div
        ref={panelRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.sheetHead}>
          <div className={styles.sheetHeadText}>
            <p className={styles.eyebrow}>
              {row.urgent ? 'Incidencia urgente' : EYEBROW[row.kind]}
            </p>
            <h2 id={titleId} className={styles.sheetFolio}>
              {row.folio}
            </h2>
            <p className={styles.sheetSub}>{row.title}</p>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar panel"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </header>

        <div className={styles.sheetBody} data-scroll-y>
          {row.detail && !refund ? <p className={styles.sheetLead}>{row.detail}</p> : null}

          <dl className={styles.pairs}>
            {refund ? (
              <>
                <Pair label="A devolver" value={money(refund.amount, row.currency)} strong />
                <Pair label="Cobrado" value={money(refund.charged, row.currency)} />
                <Pair
                  label="En cola"
                  value={queueTime(refund.hours)}
                  off={refund.hours != null && refund.hours >= URGENT_HOURS}
                />
              </>
            ) : (
              <>
                <Pair label="Esperado" value={money(row.expected, row.currency)} />
                <Pair
                  label="Liquidado"
                  value={
                    row.settled == null
                      ? row.kind === 'mismatch'
                        ? 'Sin pago'
                        : '—'
                      : money(row.settled, row.settledCurrency ?? row.currency)
                  }
                />
                <Pair
                  label="Diferencia"
                  value={signedMoney(row.difference, row.currency)}
                  off={isOff(row.difference)}
                  strong
                />
              </>
            )}
            {status ? <Pair label="Estado de la orden" value={status.label} /> : null}
            {refund?.eventTitle ? <Pair label="Evento" value={refund.eventTitle} /> : null}
            {buyer ? <Pair label="Comprador" value={buyer} /> : null}
            {refund?.requestedBy ? <Pair label="Lo pidió" value={refund.requestedBy} /> : null}
            {refund?.gatewayReference ? (
              <Pair label="Referencia del cobro" value={refund.gatewayReference} mono />
            ) : null}
            {row.incident?.origin ? <Pair label="Origen" value={row.incident.origin} /> : null}
            <Pair label={DATE_LABEL[row.kind]} value={row.date ? formatWhen(row.date) : '—'} />
          </dl>

          {refund?.notes ? (
            <div className={styles.block}>
              <p className={styles.blockLabel}>Notas</p>
              <p className={styles.sheetText}>{refund.notes}</p>
            </div>
          ) : null}

          <div className={styles.step}>
            <p className={styles.blockLabel}>Siguiente paso</p>
            <p className={styles.sheetText}>{row.nextStep}</p>
            {refund && canRefund ? (
              <Field
                label="Referencia de la devolución"
                hint="Opcional. Ayuda a conciliar."
                value={reference}
                maxLength={80}
                autoComplete="off"
                disabled={busy}
                onChange={(event) => setReference(event.target.value)}
              />
            ) : null}
            {refund && !canRefund ? (
              <p className={styles.sheetText}>Tu rol no puede marcar reembolsos como hechos.</p>
            ) : null}
          </div>
        </div>

        <footer className={styles.sheetFoot}>
          {error ? (
            <p className={styles.sheetError} role="alert">
              {error}
            </p>
          ) : null}
          {refund && canRefund && confirming ? (
            <>
              <p className={styles.confirmText} aria-live="polite">
                ¿Ya devolviste {money(refund.amount, row.currency)} (en efectivo o en el portal del
                banco)? Se marca como hecho y se avisa al comprador.
              </p>
              <div className={styles.footActions}>
                <TicketButton
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(false);
                    setError(null);
                  }}
                >
                  Volver
                </TicketButton>
                <TicketButton variant="primary" disabled={busy} onClick={() => void complete()}>
                  {busy ? 'Marcando' : 'Sí, ya lo devolví'}
                </TicketButton>
              </div>
            </>
          ) : (
            <div className={styles.footActions}>
              {refund && canRefund ? (
                <TicketButton variant="primary" onClick={() => setConfirming(true)}>
                  Marcar reembolso como hecho
                </TicketButton>
              ) : null}
              {row.orderId ? (
                <OrderLink href={`/orders/${row.orderId}`} primary={!refund}>
                  Abrir la orden
                </OrderLink>
              ) : null}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}

function Pair({
  label,
  value,
  off = false,
  strong = false,
  mono = false,
}: {
  label: string;
  value: string;
  off?: boolean;
  strong?: boolean;
  mono?: boolean;
}) {
  const classes = [styles.pairValue, off ? styles.off : '', strong ? styles.strong : '']
    .concat(mono ? [styles.monoValue] : [])
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.pair}>
      <dt className={styles.pairLabel}>{label}</dt>
      <dd className={classes}>{value}</dd>
    </div>
  );
}

function OrderLink({
  href,
  primary,
  children,
}: {
  href: string;
  primary: boolean;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={primary ? styles.ctaLink : styles.ghostCta}>
      {children}
    </Link>
  );
}
