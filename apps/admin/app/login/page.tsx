'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { V4Button } from '@boletera/ui';
import { ApiError, login, storeSession } from '@/lib/api';
import { CampoTexto } from '../(platform)/_v5/campos';
import { AuthShell, StatusBanner } from './_components/AuthShell';
import { oauthStartUrl, type OauthProvider } from './_lib/oauth';
import styles from './login.module.scss';

type DemoAccount = { label: string; email: string; password: string };

/**
 * Cuentas de demostración solo para desarrollo local. Los valores NO viven en el repo: salen de
 * `NEXT_PUBLIC_DEMO_ACCOUNTS` (JSON) en `apps/admin/.env.local`, ignorado por Git; la fuente está en
 * `C:\dev\secrets\seeders\black-ticket\admin-demo-accounts.json`. Sin esa variable no sale el bloque y, en
 * producción, la condición es constante: el compilador quita la lectura y las cuentas no llegan al paquete.
 */
function leerCuentasDemo(): DemoAccount[] {
  if (process.env.NODE_ENV === 'production') return [];
  const crudo = process.env.NEXT_PUBLIC_DEMO_ACCOUNTS;
  if (!crudo) return [];
  try {
    const lista: unknown = JSON.parse(crudo);
    if (!Array.isArray(lista)) return [];
    return lista.filter(
      (c): c is DemoAccount =>
        !!c &&
        typeof c.label === 'string' &&
        typeof c.email === 'string' &&
        typeof c.password === 'string'
    );
  } catch {
    return [];
  }
}

const DEMO_ACCOUNTS = leerCuentasDemo();

function startSso(provider: OauthProvider) {
  window.location.href = oauthStartUrl(provider, window.location.origin);
}

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const fieldErrors = {
    email: !email.trim()
      ? 'Escribe tu correo.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
        ? 'Ese correo no parece válido.'
        : undefined,
    password: !password ? 'Escribe tu contraseña.' : undefined,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    const firstInvalid = (Object.keys(fieldErrors) as (keyof typeof fieldErrors)[]).find(
      (key) => fieldErrors[key]
    );
    if (firstInvalid) {
      document.getElementById(`admin-${firstInvalid}`)?.focus();
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { accessToken, user } = await login(email, password);
      storeSession(accessToken, user);
      // Navegación completa, no `router.push`: los dos proveedores de sesión
      // (`lib/use-session` y `components/Session`) leen el token solo al montar
      // y envuelven también /login. Con navegación de cliente seguían en
      // "sin sesión" y el shell devolvía al usuario al login sin mensaje.
      window.location.assign(user.role === 'PROMOTER' ? '/promotor' : '/dashboard');
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'Credenciales inválidas. Verifica tu correo y contraseña.'
          : err instanceof ApiError
            ? err.userMessage
            : 'No se pudo conectar con el servidor. Revisa tu conexión.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell title="Entrar al panel">
      <form onSubmit={(e) => void submit(e)} className={styles.form} noValidate>
        <CampoTexto
          id="admin-email"
          etiqueta="Correo"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={showErrors ? fieldErrors.email : undefined}
        />
        <CampoTexto
          id="admin-password"
          etiqueta="Contraseña"
          type={showPass ? 'text' : 'password'}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={showErrors ? fieldErrors.password : undefined}
          final={
            <button
              type="button"
              className={styles.reveal}
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              {showPass ? 'Ocultar' : 'Mostrar'}
            </button>
          }
        />
        <p className={styles.linkRow}>
          <Link className={styles.inlineLink} href="/login/forgot">
            ¿Olvidaste tu contraseña?
          </Link>
        </p>

        {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

        <V4Button rect type="submit" variant="primary" className={styles.boton} disabled={loading}>
          {loading ? 'Verificando' : 'Entrar'}
        </V4Button>
      </form>

      <p className={styles.divisor}>o continúa con</p>
      <div className={styles.pair}>
        <V4Button rect type="button" variant="secondary" onClick={() => startSso('google')}>
          Google Workspace
        </V4Button>
        <V4Button rect type="button" variant="secondary" onClick={() => startSso('microsoft')}>
          Microsoft 365
        </V4Button>
      </div>

      {process.env.NODE_ENV !== 'production' && DEMO_ACCOUNTS.length > 0 ? (
        <div className={styles.demo}>
          <p className={styles.quiet}>Acceso de demostración</p>
          <div className={styles.pair}>
            {DEMO_ACCOUNTS.map((account) => (
              <V4Button
                rect
                key={account.email}
                type="button"
                variant="soft"
                onClick={() => {
                  setEmail(account.email);
                  setPassword(account.password);
                  setError('');
                  setShowErrors(false);
                }}
              >
                {account.label}
              </V4Button>
            ))}
          </div>
        </div>
      ) : null}

      <p className={styles.foot}>
        ¿Sin acceso?{' '}
        <a
          className={styles.inlineLink}
          href="mailto:soporte@boletera.com?subject=Acceso%20al%20panel"
        >
          Escríbenos
        </a>
      </p>
    </AuthShell>
  );
}
