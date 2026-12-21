'use client';

import { useEffect, useRef, useState } from 'react';
import { authHeaders } from '@/lib/auth';
import { orderApiUrl, saveOrderDeviceToken } from '@/lib/order-access';
import styles from './DeviceGate.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
const WAIT_S = 45;

async function readMessage(res: Response, fallback: string) {
  const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
  return Array.isArray(body.message) ? body.message.join('. ') : body.message || fallback;
}

/**
 * Confirmar este teléfono antes de enseñar el QR (Adam, 19-12-2026: «si no
 * cualquiera con ese link puede entrar»). Dos pasos: mandar el código al correo
 * del comprador y teclearlo. El pase queda en este navegador 30 días.
 */
export function DeviceGate({
  publicId,
  accessToken,
  onVerified,
}: {
  publicId: string;
  accessToken?: string | null;
  onVerified: () => void;
}) {
  const [step, setStep] = useState<'ask' | 'code'>('ask');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  useEffect(() => {
    if (step === 'code') input.current?.focus();
  }, [step]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(orderApiUrl(API, publicId, '/device-code', accessToken), {
        method: 'POST',
        headers: { ...authHeaders() },
        cache: 'no-store',
      });
      if (!res.ok) {
        setError(await readMessage(res, 'No pudimos mandar el código. Intenta de nuevo.'));
        if (res.status === 429 && step === 'ask') setStep('code');
        return;
      }
      const body = (await res.json()) as { sentTo?: string };
      setSentTo(body.sentTo ?? null);
      setCode('');
      setStep('code');
      setWait(WAIT_S);
    } catch {
      setError('Sin conexión. Revisa tu internet e intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(orderApiUrl(API, publicId, '/device-verify', accessToken), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ code: value }),
        cache: 'no-store',
      });
      if (!res.ok) {
        setError(await readMessage(res, 'El código no coincide.'));
        setCode('');
        input.current?.focus();
        return;
      }
      const body = (await res.json()) as { deviceToken?: string };
      saveOrderDeviceToken(publicId, body.deviceToken);
      onVerified();
    } catch {
      setError('Sin conexión. Revisa tu internet e intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.gate} aria-labelledby="device-gate-title">
      <span className={styles.lock} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22">
          <path
            d="M7 10V7a5 5 0 0 1 10 0v3M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <h2 id="device-gate-title" className={styles.title}>
        Confirma que eres tú
      </h2>

      {step === 'ask' ? (
        <>
          <p className={styles.text}>
            Para ver tu QR en este teléfono te mandamos un código de 6 dígitos al correo con el que
            compraste. Así nadie más entra con tu boleto aunque tenga el enlace.
          </p>
          <button type="button" className={styles.primary} onClick={send} disabled={busy}>
            {busy ? 'Mandando…' : 'Mandar código a mi correo'}
          </button>
        </>
      ) : (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p className={styles.text}>
            {sentTo ? (
              <>
                Lo mandamos a <strong>{sentTo}</strong>. Vence en 10 minutos.
              </>
            ) : (
              'Revisa tu correo. El código vence en 10 minutos.'
            )}
          </p>
          <label className={styles.label} htmlFor="device-code">
            Código de 6 dígitos
          </label>
          <input
            ref={input}
            id="device-code"
            className={styles.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="••••••"
            value={code}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(next);
              if (next.length === 6) void verify(next);
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'device-error' : undefined}
          />
          {/* El error junto al campo, no al fondo de la tarjeta. */}
          {error ? (
            <p id="device-error" className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className={styles.primary} disabled={busy || code.length !== 6}>
            {busy ? 'Revisando…' : 'Ver mis boletos'}
          </button>
          <button type="button" className={styles.link} onClick={send} disabled={busy || wait > 0}>
            {wait > 0 ? `Mandar otro código en ${wait} s` : 'Mandar otro código'}
          </button>
        </form>
      )}

      {step === 'ask' && error ? (
        <p id="device-error" className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
