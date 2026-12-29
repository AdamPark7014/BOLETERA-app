'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Campo, comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { saveSession } from '@/lib/auth';
import { mensajeEnEspanol } from '@/lib/api-message';
import own from './login.module.scss';
import { CodeLogin } from './CodeLogin';
import { BotonesSocial } from './BotonesSocial';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/** Por qué se pide entrar, cuando se llega aquí desde otra pantalla. */
function motivoDe(destino: string | null): string | null {
  if (!destino) return null;
  if (destino.startsWith('/cuenta')) return 'Tus boletos y su QR están en tu cuenta.';
  if (destino.startsWith('/') && !destino.startsWith('//'))
    return 'Al entrar te regresamos a donde estabas.';
  return null;
}

function nextTarget(): string {
  if (typeof window === 'undefined') return '/cuenta';
  const next = new URLSearchParams(window.location.search).get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  return '/cuenta';
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [withCode, setWithCode] = useState(false);
  const [motivo, setMotivo] = useState<string | null>(null);
  useEffect(() => {
    setMotivo(motivoDe(new URLSearchParams(window.location.search).get('next')));
  }, []);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const fieldErrors = {
    firstName: mode === 'register' && !firstName.trim() ? 'Escribe tu nombre.' : undefined,
    lastName: mode === 'register' && !lastName.trim() ? 'Escribe tu apellido.' : undefined,
    email: !email.trim()
      ? 'Escribe tu correo.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
        ? 'Ese correo no parece válido.'
        : undefined,
    password: !password
      ? 'Escribe tu contraseña.'
      : mode === 'register' && password.length < 8
        ? 'Usa al menos 8 caracteres.'
        : undefined,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    const firstInvalid = (Object.keys(fieldErrors) as (keyof typeof fieldErrors)[]).find(
      (key) => fieldErrors[key]
    );
    if (firstInvalid) {
      document.getElementById(`login-${firstInvalid}`)?.focus();
      return;
    }
    setLoading(true);
    setError('');
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      const body =
        mode === 'login' ? { email, password } : { email, password, firstName, lastName };
      const res = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // El mensaje del servidor ya viene en español («Ese correo ya tiene cuenta. Entra con tu contraseña.»);
        // solo el 401 de entrar se reemplaza por el texto de siempre.
        setError(
          res.status === 401
            ? 'Correo o contraseña incorrectos. También puedes entrar con un código al correo.'
            : res.status === 429
              ? 'Demasiados intentos. Espera un minuto e inténtalo otra vez.'
              : mensajeEnEspanol(
                  data.message,
                  'No pudimos completar la solicitud. Inténtalo de nuevo.'
                )
        );
        return;
      }
      saveSession(data.accessToken, data.user);
      router.push(nextTarget());
    } catch {
      setError('No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.');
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

  return (
    <section className={own.lgF}>
      <div className={own.lgIn}>
        <h1>{mode === 'login' ? 'Entrar' : 'Crear cuenta'}</h1>
        {motivo ? <p className={own.motivo}>{motivo}</p> : null}
        {withCode && mode === 'login' ? (
          <CodeLogin
            initialEmail={email}
            onDone={() => router.push(nextTarget())}
            onBack={() => setWithCode(false)}
          />
        ) : (
          <>
            <form onSubmit={submit} className={own.lgFm} noValidate>
              {mode === 'register' ? (
                <div className={c.fl2}>
                  <Campo
                    id="login-firstName"
                    etiqueta="Nombre"
                    value={firstName}
                    autoComplete="given-name"
                    onChange={(e) => setFirstName(e.target.value)}
                    error={showErrors ? fieldErrors.firstName : undefined}
                    required
                  />
                  <Campo
                    id="login-lastName"
                    etiqueta="Apellido"
                    value={lastName}
                    autoComplete="family-name"
                    onChange={(e) => setLastName(e.target.value)}
                    error={showErrors ? fieldErrors.lastName : undefined}
                    required
                  />
                </div>
              ) : null}
              <Campo
                id="login-email"
                etiqueta="Correo"
                type="email"
                value={email}
                autoComplete="email"
                placeholder="nombre@dominio.com"
                onChange={(e) => setEmail(e.target.value)}
                error={showErrors ? fieldErrors.email : undefined}
                required
              />
              <Campo
                id="login-password"
                etiqueta="Contraseña"
                type={showPassword ? 'text' : 'password'}
                value={password}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                onChange={(e) => setPassword(e.target.value)}
                error={showErrors ? fieldErrors.password : undefined}
                ayuda={mode === 'register' ? 'Usa al menos 8 caracteres.' : undefined}
                lado={
                  mode === 'login' ? <Link href="/login/forgot">Olvidé la contraseña</Link> : null
                }
                boton={
                  <button
                    type="button"
                    className={c.pwB}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? 'Ocultar' : 'Ver'}
                  </button>
                }
                required
                minLength={8}
              />
              {aviso}
              <button
                type="submit"
                className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
                disabled={loading}
              >
                {loading ? 'Un momento…' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
              </button>
              {mode === 'login' ? (
                <>
                  <div className={c.or}>
                    <span>o</span>
                  </div>
                  <button
                    type="button"
                    className={`${c.btn} ${c.line} ${c.lg} ${c.block}`}
                    onClick={() => {
                      setShowErrors(false);
                      setError('');
                      setWithCode(true);
                    }}
                  >
                    <Icono nombre="envelope-simple" tam={20} />
                    Entrar con un código al correo
                  </button>
                </>
              ) : null}
              <BotonesSocial
                separador={mode === 'register'}
                alEntrar={(sesion) => {
                  saveSession(sesion.accessToken, sesion.user);
                  router.push(nextTarget());
                }}
                alFallar={setError}
              />
            </form>
            <p className={own.lgP}>
              {mode === 'login' ? '¿No tienes cuenta? ' : ''}
              <button
                type="button"
                className={own.enlace}
                onClick={() => {
                  setShowErrors(false);
                  setError('');
                  setMode((current) => (current === 'login' ? 'register' : 'login'));
                }}
              >
                {mode === 'login' ? 'Créala' : 'Ya tengo cuenta'}
              </button>
            </p>
            {/* El pie no sale en el teléfono: Ayuda (con términos, privacidad y eliminar la cuenta) queda a un toque. */}
            <p className={own.lgH}>
              <Link href="/ayuda">Ayuda, términos y privacidad</Link>
            </p>
          </>
        )}
      </div>
    </section>
  );
}
