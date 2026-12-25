'use client';

import { FormEvent, useState } from 'react';
import { Field, TicketButton } from '@boletera/ui';
import styles from './WaitlistSignup.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export function WaitlistSignup({
  eventId,
  eventTitle,
  offerId,
}: {
  eventId: string;
  eventTitle: string;
  offerId?: string;
}) {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<null | 'joined' | 'already'>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/waitlist/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, email, offerId, quantity: 1 }),
      });
      // 409 = ese correo ya estaba en la lista: para quien lo escribe es lo mismo que haberse unido.
      if (res.status === 409) {
        setDone('already');
        return;
      }
      if (!res.ok) throw new Error(await res.text());
      setDone('joined');
    } catch {
      setError('No pudimos registrarte. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }

  // La lista de espera avisa por correo: con el correo apagado no se ofrece (la misma llave que «Avísame» de preventa).
  if (process.env.NEXT_PUBLIC_AVISOS_DE_VENTA !== 'true') return null;

  if (done) {
    return (
      <div className={styles.done} role="status">
        <strong>{done === 'already' ? 'Ya estabas en la lista' : 'Estás en la lista'}</strong>
        <p>
          Si se libera un lugar, te escribimos a <span className={styles.mail}>{email.trim()}</span>
          .
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className={styles.form}>
      <Field
        label="Correo"
        type="email"
        name="email"
        autoComplete="email"
        required
        placeholder="nombre@dominio.com"
        value={email}
        error={error || undefined}
        onChange={(e) => setEmail(e.target.value)}
      />
      <TicketButton type="submit" fullWidth disabled={loading || !email.trim()}>
        {loading ? 'Uniendo…' : 'Avísame si se libera un lugar'}
      </TicketButton>
      <p className={styles.lead}>Solo usamos tu correo para este aviso de {eventTitle}.</p>
    </form>
  );
}
