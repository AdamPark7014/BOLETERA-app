'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Field, TicketButton } from '@boletera/ui';
import purchase from '@/components/purchase/purchase.module.scss';
import { saveSession } from '@/lib/auth';
import own from './login.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_AFTER_S = 60;

function spanishOr(message: unknown, fallback: string): string {
  return typeof message === 'string' && /[áéíóúñ¿¡]/i.test(message) ? message : fallback;
}

/**
 * Entrar sin contraseña: código de 6 dígitos al correo (`auth/code/request` → `auth/code/verify`), el mismo flujo
 * que la app de Android. Sirve también a quien compró como invitado y ya tiene cuenta con ese correo.
 */
export function CodeLogin({
  initialEmail,
  onDone,
  onBack,
}: {
  initialEmail: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function requestCode(e?: FormEvent) {
    e?.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      setError('Escribe un correo válido.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/auth/code/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          res.status === 429
            ? 'Pediste muchos códigos. Espera un minuto.'
            : spanishOr(data.message, 'No pudimos mandar el código. Intenta de nuevo.')
        );
      }
      setStep('code');
      setWait(RESEND_AFTER_S);
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa la conexión.');
    } finally {
      setLoading(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Escribe los 6 dígitos del código.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/auth/code/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code: digits }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.accessToken) {
        throw new Error(spanishOr(data.message, 'No pudimos entrar. Pide un código nuevo.'));
      }
      saveSession(data.accessToken, data.user);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa la conexión.');
    } finally {
      setLoading(false);
    }
  }

  if (step === 'email') {
    return (
      <form onSubmit={requestCode} className={purchase.stack} noValidate>
        <p className={own.lead}>Te mandamos un código de 6 dígitos. Sin contraseña.</p>
        <Field
          id="code-email"
          label="Correo"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="nombre@dominio.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {error ? (
          <p className={purchase.error} role="alert">
            <span>{error}</span>
          </p>
        ) : null}
        <TicketButton type="submit" disabled={loading}>
          {loading ? 'Enviando' : 'Mandar código'}
        </TicketButton>
        <button type="button" className={own.textButton} onClick={onBack}>
          Entrar con contraseña
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className={purchase.stack} noValidate>
      <p className={own.lead}>
        Si <strong>{email.trim()}</strong> tiene cuenta, ya le llegó un código. Revisa también
        correo no deseado.
      </p>
      <Field
        ref={codeRef}
        id="code-digits"
        label="Código"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={6}
        placeholder="000000"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        required
      />
      {error ? (
        <p className={purchase.error} role="alert">
          <span>{error}</span>
        </p>
      ) : null}
      <TicketButton type="submit" disabled={loading || code.length !== 6}>
        {loading ? 'Entrando' : 'Entrar'}
      </TicketButton>
      <div className={own.codeLinks}>
        <button
          type="button"
          className={own.textButton}
          disabled={wait > 0 || loading}
          onClick={() => void requestCode()}
        >
          {wait > 0 ? `Pedir otro en ${wait} s` : 'Pedir otro código'}
        </button>
        <button
          type="button"
          className={own.textButton}
          onClick={() => {
            setStep('email');
            setCode('');
            setError('');
          }}
        >
          Cambiar correo
        </button>
      </div>
    </form>
  );
}
