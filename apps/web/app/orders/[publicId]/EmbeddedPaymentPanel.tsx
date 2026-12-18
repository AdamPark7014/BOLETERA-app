'use client';

import { useEffect, useRef, useState } from 'react';
import { formatTicketAmount } from '@boletera/ui';
import styles from './order.module.scss';

/** Apagado por omisión: sin esta variable la compra abre la página de CentumPay. */
const EMBED_ENABLED = process.env.NEXT_PUBLIC_PAGO_INCRUSTADO === '1';

/** Solo se incrusta la ventana de CentumPay: cualquier otra dirección se ignora. */
export function embeddablePaymentUrl(raw: unknown): string | null {
  if (!EMBED_ENABLED || typeof raw !== 'string' || !raw) return null;
  try {
    const url = new URL(raw);
    const trusted = url.hostname === 'centum.mx' || url.hostname.endsWith('.centum.mx');
    return url.protocol === 'https:' && trusted ? url.toString() : null;
  } catch {
    return null;
  }
}

type Props = {
  url: string;
  eventTitle?: string | null;
  amount?: string | number | null;
  /** Pregunta al servidor si el pago ya entró. */
  onCheck: () => void | Promise<void>;
};

/**
 * Cobro con tarjeta sin salir de Black Ticket. La tarjeta se escribe dentro del
 * marco de CentumPay: nuestro código no la ve ni la toca.
 */
export function EmbeddedPaymentPanel({ url, eventTitle, amount, onCheck }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const check = useRef(onCheck);
  useEffect(() => {
    check.current = onCheck;
  }, [onCheck]);

  useEffect(() => {
    const timer = setInterval(() => void check.current(), 4000);
    return () => clearInterval(timer);
  }, []);

  const total = amount == null ? null : Number(amount);
  return (
    <section className={styles.embed} aria-label="Pago con tarjeta">
      <header className={styles.embedHead}>
        <div>
          <h1>Paga con tu tarjeta</h1>
          {eventTitle ? <p className={styles.sub}>{eventTitle}</p> : null}
        </div>
        {total != null && Number.isFinite(total) ? (
          <p className={styles.embedTotal}>{formatTicketAmount(total)}</p>
        ) : null}
      </header>
      <div className={styles.embedFrame} aria-busy={!loaded}>
        {!loaded ? (
          <p className={styles.embedWait} role="status">
            Abriendo el pago seguro…
          </p>
        ) : null}
        <iframe
          key={attempt}
          src={url}
          title="Pago seguro con CentumPay"
          allow="payment"
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setLoaded(true)}
        />
      </div>
      <div className={styles.embedHelp}>
        <p className={styles.sub}>
          Escribe el correo de tu compra y tu tarjeta. Al aprobarse el pago te llevamos a tus
          boletos.
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.ghost}
            onClick={() => {
              setLoaded(false);
              setAttempt((n) => n + 1);
            }}
          >
            Volver a cargar
          </button>
          <a href={url} target="_blank" rel="noopener noreferrer" className={styles.ghost}>
            Abrir en otra pestaña
          </a>
        </div>
      </div>
    </section>
  );
}
