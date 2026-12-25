'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { mensajeEnEspanol } from '@/lib/api-message';
import { authHeaders, clearSession, getStoredUser } from '@/lib/auth';
import styles from './delete-account.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Step = 'closed' | 'confirm' | 'tickets';
/** Con qué se confirma: contraseña o, si la cuenta entra con Google, Apple o código, el código que llega al correo. */
type Method = 'password' | 'code';

/** Lo que el servidor hace esperar entre un código y otro (`LOGIN_CODE_COOLDOWN_S`). */
const RESEND_AFTER_S = 45;

/**
 * Eliminar mi cuenta (lo que ya tienen Android e iOS). `DELETE /auth/me` anonimiza: las
 * órdenes y boletos se conservan sin datos personales. Si hay boletos de eventos futuros
 * el API responde 409 FUTURE_TICKETS y aquí se pide aceptar perderlos. El código sirve una sola vez, así que en ese
 * segundo paso se pide otro.
 */
export function DeleteAccountSection() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('closed');
  const [method, setMethod] = useState<Method>('password');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  /** Sin credencial el servidor no borra nada: contesta con qué se confirma esta cuenta. */
  async function open() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: '{}',
      });
      const body = (await res.json().catch(() => ({}))) as {
        code?: string;
        message?: unknown;
        methods?: string[];
      };
      if (body.code !== 'REAUTH_REQUIRED') {
        setError(mensajeEnEspanol(body.message, 'No pudimos empezar. Inténtalo de nuevo.'));
        return;
      }
      setMethod(body.methods?.includes('code') ? 'code' : 'password');
      setStep('confirm');
    } catch {
      setError('Sin conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    const email = getStoredUser()?.email;
    if (!email) {
      setError('Vuelve a entrar a tu cuenta para pedir el código.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/code/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: unknown };
        setError(
          res.status === 429
            ? 'Pediste muchos códigos. Espera un minuto.'
            : mensajeEnEspanol(body.message, 'No pudimos mandar el código. Inténtalo de nuevo.')
        );
        return;
      }
      setCode('');
      setSent(true);
      setWait(RESEND_AFTER_S);
    } catch {
      setError('Sin conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent, confirmar = false) {
    event.preventDefault();
    if (method === 'password' && !password) {
      setError('Escribe tu contraseña para confirmar.');
      return;
    }
    if (method === 'code' && code.length !== 6) {
      setError('Escribe los 6 dígitos del código.');
      return;
    }
    setBusy(true);
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/me`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ ...(method === 'code' ? { code } : { password }), confirmar }),
      });
      if (res.ok) {
        clearSession();
        router.replace('/?cuenta=eliminada');
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: unknown };
      if (body.code === 'FUTURE_TICKETS') {
        setStep('tickets');
        setCode('');
        setSent(false);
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
      setDeleting(false);
    }
  }

  if (step === 'closed') {
    return (
      <section className={styles.zone} aria-labelledby="borrar-titulo">
        <div>
          <h2 id="borrar-titulo">Eliminar mi cuenta</h2>
          <p>Borra tus datos personales. Tus compras quedan en el registro sin tu nombre.</p>
        </div>
        <button
          type="button"
          className={styles.dangerGhost}
          onClick={() => void open()}
          disabled={busy}
        >
          Eliminar mi cuenta
        </button>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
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
            : method === 'code'
              ? 'No se puede deshacer. Confirma con un código que mandamos a tu correo.'
              : 'No se puede deshacer. Confirma con tu contraseña.'}
        </p>
        {method === 'code' ? (
          <>
            {step === 'tickets' && !sent ? (
              <p>El código anterior ya se usó. Pide otro para confirmar.</p>
            ) : null}
            <button
              type="button"
              className={styles.cancel}
              disabled={busy || wait > 0}
              onClick={() => void sendCode()}
            >
              {wait > 0
                ? `Pedir otro en ${wait} s`
                : sent
                  ? 'Mandar otro código'
                  : 'Mandar código a mi correo'}
            </button>
            {sent ? (
              <label className={styles.field}>
                <span>Código de 6 dígitos</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={busy}
                />
              </label>
            ) : null}
          </>
        ) : (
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
        )}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button
            type="submit"
            className={styles.danger}
            disabled={busy || (method === 'code' && !sent)}
          >
            {deleting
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
              setCode('');
              setSent(false);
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
