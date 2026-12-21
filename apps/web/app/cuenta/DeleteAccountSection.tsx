'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { mensajeEnEspanol } from '@/lib/api-message';
import { authHeaders, clearSession } from '@/lib/auth';
import styles from './delete-account.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Step = 'closed' | 'confirm' | 'tickets';

/**
 * Eliminar mi cuenta (lo que ya tienen Android e iOS). `DELETE /auth/me` anonimiza: las
 * órdenes y boletos se conservan sin datos personales. Si hay boletos de eventos futuros
 * el API responde 409 FUTURE_TICKETS y aquí se pide aceptar perderlos.
 */
export function DeleteAccountSection() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('closed');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent, confirmar = false) {
    event.preventDefault();
    if (!password) {
      setError('Escribe tu contraseña para confirmar.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ password, confirmar }),
      });
      if (res.ok) {
        clearSession();
        router.replace('/?cuenta=eliminada');
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: unknown };
      if (body.code === 'FUTURE_TICKETS') {
        setStep('tickets');
        return;
      }
      if (body.code === 'NO_REAUTH_METHOD') {
        setError(
          'Tu cuenta entra con Google o Apple. Elimínala desde la app de Black Ticket, que confirma con tu proveedor.'
        );
        return;
      }
      // Un fallo del servidor (500) llegaba en inglés («Internal server error»): se traduce y se dice qué hacer.
      setError(
        res.status >= 500
          ? 'No pudimos eliminar tu cuenta por un problema de nuestro lado. Tus datos siguen intactos; inténtalo en unos minutos o escríbenos desde Ayuda.'
          : mensajeEnEspanol(body.message, 'No pudimos eliminar tu cuenta. Inténtalo de nuevo.')
      );
    } catch {
      setError('Sin conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'closed') {
    return (
      <section className={styles.zone} aria-labelledby="borrar-titulo">
        <div>
          <h2 id="borrar-titulo">Eliminar mi cuenta</h2>
          <p>Borra tus datos personales. Tus compras quedan en el registro sin tu nombre.</p>
        </div>
        <button type="button" className={styles.dangerGhost} onClick={() => setStep('confirm')}>
          Eliminar mi cuenta
        </button>
      </section>
    );
  }

  return (
    <section className={styles.zone} aria-labelledby="borrar-titulo">
      <form className={styles.form} onSubmit={(e) => void submit(e, step === 'tickets')} noValidate>
        <h2 id="borrar-titulo">
          {step === 'tickets' ? 'Tienes boletos de eventos que no pasan' : '¿Eliminar tu cuenta?'}
        </h2>
        <p>
          {step === 'tickets'
            ? 'Si sigues, esos boletos dejan de servir y no se reembolsan. Si quieres conservarlos, transfiérelos antes.'
            : 'No se puede deshacer. Confirma con tu contraseña.'}
        </p>
        <label className={styles.field}>
          <span>Contraseña</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
        </label>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button type="submit" className={styles.danger} disabled={busy}>
            {busy
              ? 'Eliminando…'
              : step === 'tickets'
                ? 'Perder mis boletos y eliminar'
                : 'Eliminar para siempre'}
          </button>
          <button
            type="button"
            className={styles.cancel}
            disabled={busy}
            onClick={() => {
              setStep('closed');
              setPassword('');
              setError(null);
            }}
          >
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}
