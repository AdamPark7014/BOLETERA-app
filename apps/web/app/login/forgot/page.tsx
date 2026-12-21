'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { Campo, comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import styles from '../login.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [devUrl, setDevUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const emailError = !email.trim()
    ? 'Escribe tu correo.'
    : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
      ? 'Ese correo no parece válido.'
      : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (emailError) {
      document.getElementById('forgot-email')?.focus();
      return;
    }
    setLoading(true);
    setMsg(null);
    setDevUrl(null);
    try {
      const res = await fetch(`${API}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        setMsg('Demasiados intentos. Espera un minuto e inténtalo otra vez.');
        return;
      }
      const data = await res.json().catch(() => ({}));
      setMsg(
        typeof data.message === 'string' && /[áéíóúñ¿¡]/i.test(data.message)
          ? data.message
          : 'Si ese correo está registrado, te enviamos un enlace para crear una contraseña nueva. Revisa también la carpeta de spam.'
      );
      if (data.devResetUrl) setDevUrl(data.devResetUrl);
    } catch {
      setMsg('No pudimos enviar la solicitud. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.lgF}>
      <div className={styles.lgIn}>
        <h1>Recuperar contraseña</h1>
        <form className={styles.lgFm} onSubmit={onSubmit} noValidate>
          <Campo
            id="forgot-email"
            name="email"
            etiqueta="Correo"
            type="email"
            autoComplete="email"
            placeholder="nombre@dominio.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={showErrors ? emailError : undefined}
            required
          />
          <button
            type="submit"
            className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
            disabled={loading}
          >
            {loading ? 'Enviando…' : 'Enviar enlace'}
          </button>
          {msg ? (
            <p className={styles.lgOk} role="status">
              <Icono nombre="check-circle-fill" tam={20} className={styles.ic} />
              <span>{msg}</span>
            </p>
          ) : null}
          {devUrl ? (
            <p className={styles.lgL}>
              Enlace de desarrollo:{' '}
              <Link href={devUrl.replace(/^https?:\/\/[^/]+/, '')}>{devUrl}</Link>
            </p>
          ) : null}
        </form>
        <p className={styles.lgH}>
          <Link href="/login">Volver a iniciar sesión</Link>
        </p>
      </div>
    </section>
  );
}
