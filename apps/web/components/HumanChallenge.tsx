'use client';

import { useState } from 'react';
import { API_BASE } from '@/lib/api';
import styles from './HumanChallenge.module.scss';

export type IssuedPowChallenge = {
  challengeId: string;
  salt: string;
  bits: number;
  provider?: string;
};

type Props = {
  sessionId?: string;
  challenge: IssuedPowChallenge | null;
  onSolved: (clearanceToken: string) => void;
};

/**
 * Reto antibots: botón «Soy una persona» + PoW alineada al HumanChallengeService del API.
 * Nunca bloquea sin ofrecer este reto.
 */
export function HumanChallenge({ sessionId, challenge, onSolved }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function solve() {
    if (!challenge?.challengeId || !challenge.salt || !(challenge.bits > 0)) {
      setError('Falta el reto. Intenta apartar de nuevo.');
      return;
    }
    if (challenge.provider === 'turnstile') {
      setError('Turnstile no está disponible en este cliente.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const counter = await solvePow(challenge.salt, challenge.challengeId, challenge.bits);
      const res = await fetch(`${API_BASE}/inventory/challenge/solve`, {
        method: 'POST',
        // Sin cabeceras de inquilino: el API no las permite entre orígenes (el navegador bloquea el
        // preflight y el reto nunca llegaba) y resolver el reto no depende del inquilino.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          challengeId: challenge.challengeId,
          counter,
        }),
      });
      if (!res.ok) throw new Error('No se pudo confirmar el reto.');
      const body = (await res.json()) as { clearanceToken?: string };
      if (!body.clearanceToken) throw new Error('Respuesta incompleta del reto.');
      onSolved(body.clearanceToken);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo confirmar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.box} role="alertdialog" aria-label="Confirma que eres una persona">
      <div className={styles.copy}>
        <h3>Un último paso</h3>
        <p>Hay mucha gente comprando. Confirma que eres una persona y seguimos con tus lugares.</p>
      </div>
      <button type="button" className={styles.confirm} disabled={busy} onClick={() => void solve()}>
        {busy ? 'Comprobando…' : 'Soy una persona'}
      </button>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** Misma regla que HumanChallengeService.leadingZeroBits en el API. */
export function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0;
  for (const byte of bytes) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    for (let i = 7; i >= 0; i--) {
      if ((byte >> i) & 1) return bits;
      bits++;
    }
  }
  return bits;
}

/** Contador decimal tal que SHA-256(`${salt}:${challengeId}:${counter}`) tenga ≥ bits ceros iniciales. */
export async function solvePow(salt: string, challengeId: string, bits: number): Promise<string> {
  const enc = new TextEncoder();
  for (let counter = 0; counter < 5_000_000; counter++) {
    const counterStr = String(counter);
    const digest = await crypto.subtle.digest(
      'SHA-256',
      enc.encode(`${salt}:${challengeId}:${counterStr}`)
    );
    if (leadingZeroBits(new Uint8Array(digest)) >= bits) return counterStr;
  }
  throw new Error('Prueba de trabajo no completada en tiempo razonable');
}
