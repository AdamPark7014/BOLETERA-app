'use client';

import { useState, type ReactNode } from 'react';
import { TicketButton } from '@boletera/ui';
import { fetchOrderResource } from '@/lib/order-access';
import styles from './order.module.scss';

/**
 * «Reenviar boleto»: vuelve a mandar la confirmación y el PDF al correo de la
 * compra. Misma credencial que la lectura de la orden (token del enlace o
 * sesión). El API limita a 1 por minuto y 3 por hora por orden; su mensaje
 * (429) se pinta tal cual, no se traduce ni se esconde.
 */
export function ResendTicketButton({
  apiBase,
  publicId,
  accessToken,
  render,
  msgClassName,
}: {
  apiBase: string;
  publicId: string;
  accessToken?: string | null;
  /** Presentación propia (la fila de «Acciones»); por omisión, el botón de siempre. */
  render?: (p: { label: string; onClick: () => void; busy: boolean }) => ReactNode;
  msgClassName?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function resend() {
    setBusy(true);
    setError('');
    setSentTo(null);
    const result = await fetchOrderResource<{ ok: boolean; sentTo?: string | null }>(
      apiBase,
      publicId,
      '/resend',
      accessToken,
      { method: 'POST' }
    );
    setBusy(false);
    if (result.ok) {
      setSentTo(result.data.sentTo ?? 'el correo de la compra');
      return;
    }
    setError(
      result.status === 429 || result.status === 409 || result.status === 0
        ? result.message
        : result.forbidden
          ? 'Abre la orden desde el enlace del correo o inicia sesión para reenviar el boleto.'
          : result.message || 'No pudimos reenviar el boleto. Inténtalo de nuevo.'
    );
  }

  const label = busy ? 'Reenviando…' : 'Reenviar boleto';
  return (
    <span className={render ? msgClassName : styles.resend}>
      {render ? (
        render({ label, onClick: () => void resend(), busy })
      ) : (
        <TicketButton
          variant="secondary"
          type="button"
          onClick={() => void resend()}
          disabled={busy}
          aria-busy={busy}
        >
          {label}
        </TicketButton>
      )}
      {sentTo && (
        <span className={render ? undefined : styles.copyHint} role="status" aria-live="polite">
          Lo reenviamos a {sentTo}. Puede tardar unos minutos; revisa también spam.
        </span>
      )}
      {error && (
        <span className={render ? undefined : styles.resendError} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
