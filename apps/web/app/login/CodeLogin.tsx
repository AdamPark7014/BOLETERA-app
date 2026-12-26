'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Campo, comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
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
  confirming = false,
  backLabel = 'Entrar con contraseña',
}: {
  initialEmail: string;
  onDone: () => void;
  onBack: () => void;
  /** Ya con sesión, confirmando su correo: manda el código sin preguntar y sin ayuda ni cambio de correo. */
  confirming?: boolean;
  backLabel?: string;
}) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(0);

  // Una sola vez: cada petición manda un correo.
  const sent = useRef(false);
  useEffect(() => {
    if (!confirming || sent.current) return;
    sent.current = true;
    void requestCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirming]);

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
      setTimeout(() => document.getElementById('code-digits')?.focus(), 50);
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
        throw new Error(
          res.status === 429
            ? 'Demasiados intentos. Espera un minuto y vuelve a escribir el código.'
            : spanishOr(data.message, 'No pudimos entrar. Pide un código nuevo.')
        );
      }
      saveSession(data.accessToken, data.user);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa la conexión.');
    } finally {
      setLoading(false);
    }
  }

  const aviso = error ? (
    <p className={own.lgEr} role="alert">
      <Icono nombre="warning-circle-fill" tam={20} className={own.ic} />
      <span>{error}</span>
    </p>
  ) : null;

  const pie = (
    <>
      <p className={own.lgP}>
        <button type="button" className={own.enlace} onClick={onBack}>
          {backLabel}
        </button>
      </p>
      {confirming ? null : (
        <p className={own.lgH}>
          <Link href="/ayuda">Ayuda, términos y privacidad</Link>
        </p>
      )}
    </>
  );

  if (step === 'email') {
    return (
      <>
        <form onSubmit={requestCode} className={own.lgFm} noValidate>
          <p className={own.lgL}>Te mandamos un código de 6 dígitos. Sin contraseña.</p>
          <Campo
            id="code-email"
            etiqueta="Correo"
            type="email"
            autoComplete="email"
            placeholder="nombre@dominio.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {aviso}
          <button
            type="submit"
            className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
            disabled={loading}
          >
            {loading ? 'Mandando…' : 'Mandar código'}
          </button>
        </form>
        {pie}
      </>
    );
  }

  return (
    <>
      <form onSubmit={verify} className={own.lgFm} noValidate>
        <p className={own.lgL}>
          {confirming ? (
            <>
              Te mandamos un código para confirmar tu correo y ver tus compras y boletos recibidos.
              Llega a <b>{email.trim()}</b>; revisa también correo no deseado.
            </>
          ) : (
            // Sin decir si el correo tiene cuenta o compras.
            <>
              Si <b>{email.trim()}</b> tiene cuenta, le mandamos un código para confirmar su correo
              y ver sus compras y boletos recibidos. Revisa también correo no deseado.
            </>
          )}
        </p>
        <Campo
          id="code-digits"
          etiqueta="Código"
          className={c.cod}
          inputMode="numeric"
          maxLength={7}
          placeholder="000000"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
        />
        {aviso}
        <button
          type="submit"
          className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
          disabled={loading || code.replace(/\D/g, '').length !== 6}
        >
          {loading ? 'Un momento…' : confirming ? 'Confirmar' : 'Entrar'}
        </button>
        <div className={own.lg2}>
          <button
            type="button"
            className={c.tl}
            disabled={wait > 0 || loading}
            onClick={() => void requestCode()}
          >
            {wait > 0 ? `Pedir otro en ${wait} s` : 'Pedir otro código'}
          </button>
          {confirming ? (
            <button type="button" className={c.tl} onClick={onBack}>
              {backLabel}
            </button>
          ) : (
            <button
              type="button"
              className={c.tl}
              onClick={() => {
                setStep('email');
                setCode('');
                setError('');
              }}
            >
              Cambiar correo
            </button>
          )}
        </div>
      </form>
      {confirming ? null : pie}
    </>
  );
}
