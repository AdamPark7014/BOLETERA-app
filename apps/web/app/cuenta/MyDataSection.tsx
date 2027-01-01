'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Field, TicketButton } from '@boletera/ui';
import { mensajeEnEspanol } from '@/lib/api-message';
import { authHeaders, getToken, saveSession, type AuthUser } from '@/lib/auth';
import styles from './cuenta.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Notice = { kind: 'ok' | 'err'; text: string } | null;

/** «+525512345678» → «5512345678». */
function nationalPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Mis datos: nombre, celular y contraseña. Antes la pestaña «Datos» no traía ningún dato de la cuenta (solo
 * herramientas de transferir y facturar) y no había dónde corregir un nombre mal escrito ni cambiar la contraseña,
 * aunque el API ya los tenía (`PATCH /auth/me`, `POST /auth/me/password`) y la app de Android también.
 */
export function MyDataSection({
  user,
  onUserChange,
}: {
  user: AuthUser | null;
  onUserChange: (next: AuthUser) => void;
}) {
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [showErrors, setShowErrors] = useState(false);

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [passBusy, setPassBusy] = useState(false);
  const [passNotice, setPassNotice] = useState<Notice>(null);

  // El celular no se guarda en el navegador: se lee de la cuenta. Al abrir la pestaña la página pide varias cosas a la
  // vez y el API limita las ráfagas (429): se reintenta una vez en vez de dejar el campo vacío sin avisar.
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(`${API}/auth/me`, {
          headers: authHeaders(),
          signal: controller.signal,
          cache: 'no-store',
        });
        if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        if (!res.ok) return;
        const me = (await res.json()) as { phone?: string | null };
        if (me.phone) setPhone(nationalPhone(me.phone));
        return;
      }
    }
    load().catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (user) {
      setFirstName((v) => v || user.firstName || '');
      setLastName((v) => v || user.lastName || '');
    }
  }, [user]);

  const phoneDigits = phone.replace(/\D/g, '');
  const errors = {
    firstName: firstName.trim() ? undefined : 'Escribe tu nombre.',
    phone:
      phoneDigits.length === 0 || phoneDigits.length === 10
        ? undefined
        : 'El celular lleva 10 dígitos.',
  };

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    setNotice(null);
    if (errors.firstName || errors.phone) return;
    setBusy(true);
    try {
      const res = await fetch(`${API}/auth/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phoneDigits || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AuthUser> & {
        message?: unknown;
      };
      if (!res.ok) {
        setNotice({
          kind: 'err',
          text: mensajeEnEspanol(data.message, 'No pudimos guardar tus datos. Inténtalo de nuevo.'),
        });
        return;
      }
      const updated: AuthUser = {
        id: data.id ?? user?.id ?? '',
        email: data.email ?? user?.email ?? '',
        firstName: data.firstName ?? firstName.trim(),
        lastName: data.lastName ?? lastName.trim(),
        role: data.role ?? user?.role ?? 'CUSTOMER',
      };
      const token = getToken();
      if (token) saveSession(token, updated);
      onUserChange(updated);
      setNotice({ kind: 'ok', text: 'Datos guardados.' });
    } catch {
      setNotice({
        kind: 'err',
        text: 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPassNotice(null);
    if (!current) {
      setPassNotice({ kind: 'err', text: 'Escribe tu contraseña actual.' });
      return;
    }
    if (next.length < 8) {
      setPassNotice({ kind: 'err', text: 'La contraseña nueva necesita 8 caracteres o más.' });
      return;
    }
    setPassBusy(true);
    try {
      const res = await fetch(`${API}/auth/me/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        accessToken?: string;
        user?: AuthUser;
        message?: unknown;
      };
      if (!res.ok) {
        setPassNotice({
          kind: 'err',
          text: mensajeEnEspanol(
            data.message,
            'No pudimos cambiar la contraseña. Inténtalo de nuevo.'
          ),
        });
        return;
      }
      // El API cierra las demás sesiones y manda una nueva para este navegador.
      if (data.accessToken && data.user) {
        saveSession(data.accessToken, data.user);
        onUserChange(data.user);
      }
      setCurrent('');
      setNext('');
      setPassNotice({
        kind: 'ok',
        text: 'Contraseña cambiada. Cerramos tu sesión en los demás aparatos.',
      });
    } catch {
      setPassNotice({
        kind: 'err',
        text: 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.',
      });
    } finally {
      setPassBusy(false);
    }
  }

  return (
    <section className={`${styles.section} ${styles.datos}`} aria-labelledby="mis-datos-title">
      <div>
        <h2 id="mis-datos-title">Mis datos</h2>
        <form onSubmit={saveProfile} className={styles.formStack} noValidate>
          <Field
            id="datos-firstName"
            label="Nombre"
            value={firstName}
            autoComplete="given-name"
            onChange={(e) => setFirstName(e.target.value)}
            error={showErrors ? errors.firstName : undefined}
            required
          />
          <Field
            id="datos-lastName"
            label="Apellido"
            value={lastName}
            autoComplete="family-name"
            onChange={(e) => setLastName(e.target.value)}
          />
          <Field
            id="datos-email"
            label="Correo"
            type="email"
            value={user?.email ?? ''}
            readOnly
            hint="Con este correo entras y te llegan tus boletos."
          />
          <Field
            id="datos-phone"
            label="Celular (opcional)"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="10 dígitos"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 14))}
            error={showErrors ? errors.phone : undefined}
          />
          {notice ? (
            <p
              className={notice.kind === 'ok' ? styles.hint : styles.toastErr}
              role={notice.kind === 'ok' ? 'status' : 'alert'}
            >
              {notice.text}
            </p>
          ) : null}
          <TicketButton type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar datos'}
          </TicketButton>
        </form>
      </div>
      <div>
        <h3 className={styles.subTitle}>Cambiar contraseña</h3>
        <form onSubmit={changePassword} className={styles.formStack} noValidate>
          <Field
            id="datos-current"
            label="Contraseña actual"
            type={showPass ? 'text' : 'password'}
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <Field
            id="datos-next"
            label="Contraseña nueva"
            type={showPass ? 'text' : 'password'}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            hint="Mínimo 8 caracteres."
          />
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={showPass}
              onChange={(e) => setShowPass(e.target.checked)}
            />
            <span>Mostrar contraseñas</span>
          </label>
          {passNotice ? (
            <p
              className={passNotice.kind === 'ok' ? styles.hint : styles.toastErr}
              role={passNotice.kind === 'ok' ? 'status' : 'alert'}
            >
              {passNotice.text}
            </p>
          ) : null}
          <TicketButton type="submit" variant="secondary" disabled={passBusy}>
            {passBusy ? 'Cambiando…' : 'Cambiar contraseña'}
          </TicketButton>
        </form>
      </div>
    </section>
  );
}
