'use client';

import { FormEvent, Suspense, useState } from 'react';
import Link from 'next/link';
import { Campo, comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { useSearchParams } from 'next/navigation';
import { mensajeEnEspanol } from '@/lib/api-message';
import styles from '../login.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

function ResetForm() {
  const params = useSearchParams();
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const email = params.get('email') || '';
  const token = params.get('token') || '';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setFailed(true);
      setMsg('Usa al menos 8 caracteres.');
      document.getElementById('reset-password')?.focus();
      return;
    }
    setLoading(true);
    setMsg(null);
    setFailed(false);
    try {
      const res = await fetch(`${API}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFailed(true);
        // El API todavía responde «Invalid or expired reset token»: se traduce, no se enseña en inglés.
        setMsg(
          mensajeEnEspanol(
            data.message,
            'El enlace ya no es válido. Pide uno nuevo desde «Recuperar contraseña».'
          )
        );
        return;
      }
      // Éxito: el formulario ya no sirve (el enlace es de un solo uso); se muestra el siguiente paso.
      setDone(true);
    } catch {
      setFailed(true);
      setMsg('No pudimos guardar la contraseña. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className={styles.lgIn}>
        <h1>Contraseña actualizada</h1>
        <p className={styles.lgOk} role="status">
          <Icono nombre="check-circle-fill" tam={20} className={styles.ic} />
          <span>Ya puedes entrar con tu contraseña nueva.</span>
        </p>
        <p className={styles.lgP}>
          <Link href="/login" className={styles.enlace}>
            Entrar
          </Link>
        </p>
      </div>
    );
  }

  if (!token || !email) {
    return (
      <div className={styles.lgIn}>
        <h1>Este enlace ya no es válido</h1>
        <p className={styles.lgL}>
          Los enlaces para crear una contraseña duran poco y se usan una sola vez.
        </p>
        <p className={styles.lgP}>
          <Link href="/login/forgot" className={styles.enlace}>
            Pedir otro enlace
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={styles.lgIn}>
      <h1>Crear contraseña nueva</h1>
      <form className={styles.lgFm} onSubmit={onSubmit} noValidate>
        <Campo
          id="reset-email"
          name="email"
          etiqueta="Correo"
          type="email"
          value={email}
          readOnly
        />
        <Campo
          id="reset-password"
          name="password"
          etiqueta="Contraseña nueva"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          ayuda="Mínimo 8 caracteres."
          required
        />
        <button
          type="submit"
          className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
          disabled={loading}
        >
          {loading ? 'Guardando…' : 'Guardar contraseña'}
        </button>
        {msg ? (
          <p className={failed ? styles.lgEr : styles.lgOk} role={failed ? 'alert' : 'status'}>
            <Icono
              nombre={failed ? 'warning-circle-fill' : 'check-circle-fill'}
              tam={20}
              className={styles.ic}
            />
            <span>{msg}</span>
          </p>
        ) : null}
      </form>
      <p className={styles.lgH}>
        <Link href="/login">Volver a iniciar sesión</Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <section className={styles.lgF}>
      <Suspense
        fallback={
          <p className={styles.lgL} role="status">
            Cargando…
          </p>
        }
      >
        <ResetForm />
      </Suspense>
    </section>
  );
}
