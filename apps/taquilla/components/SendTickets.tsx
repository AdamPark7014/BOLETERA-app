'use client';

import { useState } from 'react';
import { friendlyError } from '@/lib/errors';
import { emailOrderTickets, mintOrderLink, setOrderBuyer, whatsappUrl } from '@/lib/share';
import styles from './SendTickets.module.scss';

type Mode = null | 'email' | 'whatsapp';

type Props = {
  orderId: string;
  eventTitle: string;
  /** Lo que ya se capturó en la venta (puede venir vacío). */
  initialEmail?: string;
  initialPhone?: string;
  /** Texto del título del bloque. */
  heading?: string;
};

/**
 * «Entregar sin papel»: correo, WhatsApp y copiar enlace. Tres toques como máximo desde el recibo:
 * Correo → (correo ya capturado) Enviar; WhatsApp → Abrir; Copiar enlace → listo.
 */
export function SendTickets({
  orderId,
  eventTitle,
  initialEmail = '',
  initialPhone = '',
  heading = 'Entregar al comprador',
}: Props) {
  const [mode, setMode] = useState<Mode>(null);
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(initialPhone);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [fallbackLink, setFallbackLink] = useState('');

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneOk = phoneDigits.length === 0 || phoneDigits.length >= 10;

  async function sendEmail() {
    if (busy || !emailOk) return;
    setBusy(true);
    setNote(null);
    try {
      await setOrderBuyer(orderId, {
        email: email.trim(),
        ...(phoneDigits ? { phone: phoneDigits } : {}),
      });
      const masked = await emailOrderTickets(orderId);
      setNote({ tone: 'ok', text: masked ? `Boletos enviados a ${masked}.` : 'Boletos enviados.' });
    } catch (err) {
      setNote({ tone: 'error', text: friendlyError(err, 'No se pudo enviar el correo.') });
    } finally {
      setBusy(false);
    }
  }

  async function openWhatsapp() {
    if (busy || !phoneOk) return;
    setBusy(true);
    setNote(null);
    try {
      const link = await mintOrderLink(orderId);
      window.open(whatsappUrl(link.shareUrl, eventTitle, phone), '_blank', 'noopener,noreferrer');
      setNote({ tone: 'ok', text: 'WhatsApp abierto con el enlace listo para enviar.' });
    } catch (err) {
      setNote({ tone: 'error', text: friendlyError(err, 'No se pudo preparar el enlace.') });
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    setFallbackLink('');
    try {
      const link = await mintOrderLink(orderId);
      try {
        await navigator.clipboard.writeText(link.shareUrl);
        setNote({ tone: 'ok', text: 'Enlace copiado. Pégalo en el chat del comprador.' });
      } catch {
        // Sin permiso del portapapeles (HTTP, iframe): se deja el enlace a la vista para copiarlo a mano.
        setFallbackLink(link.shareUrl);
        setNote({ tone: 'ok', text: 'Copia el enlace de abajo.' });
      }
    } catch (err) {
      setNote({ tone: 'error', text: friendlyError(err, 'No se pudo preparar el enlace.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.box} aria-label={heading}>
      <h3 className={styles.heading}>{heading}</h3>
      <div className={styles.row} role="group" aria-label="Cómo entregarlo">
        <button
          type="button"
          className={mode === 'email' ? styles.optOn : styles.opt}
          aria-pressed={mode === 'email'}
          onClick={() => setMode(mode === 'email' ? null : 'email')}
        >
          Correo
        </button>
        <button
          type="button"
          className={mode === 'whatsapp' ? styles.optOn : styles.opt}
          aria-pressed={mode === 'whatsapp'}
          onClick={() => setMode(mode === 'whatsapp' ? null : 'whatsapp')}
        >
          WhatsApp
        </button>
        <button
          type="button"
          className={styles.opt}
          disabled={busy}
          onClick={() => void copyLink()}
        >
          Copiar enlace
        </button>
      </div>

      {mode === 'email' ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void sendEmail();
          }}
        >
          <label className={styles.field}>
            <span>Correo del comprador</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              autoFocus
              placeholder="nombre@correo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button type="submit" className={styles.go} disabled={busy || !emailOk}>
            {busy ? 'Enviando…' : 'Enviar boletos'}
          </button>
        </form>
      ) : null}

      {mode === 'whatsapp' ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void openWhatsapp();
          }}
        >
          <label className={styles.field}>
            <span>Celular del comprador (opcional)</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              autoFocus
              placeholder="10 dígitos"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d\s+()-]/g, ''))}
            />
          </label>
          <button type="submit" className={styles.go} disabled={busy || !phoneOk}>
            {busy ? 'Preparando…' : 'Abrir WhatsApp'}
          </button>
        </form>
      ) : null}

      {note ? (
        <p className={note.tone === 'ok' ? styles.noteOk : styles.noteError} role="status">
          {note.text}
        </p>
      ) : null}
      {fallbackLink ? (
        <input
          className={styles.link}
          readOnly
          value={fallbackLink}
          aria-label="Enlace de la orden"
          onFocus={(e) => e.currentTarget.select()}
        />
      ) : null}
    </section>
  );
}
