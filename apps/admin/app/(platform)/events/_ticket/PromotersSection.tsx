'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '@/lib/api';
import {
  createEventPromoter,
  listEventPromoters,
  resetEventPromoterPassword,
  revokeEventPromoter,
  type EventPromoter,
} from '@/lib/promoter-api';
import styles from './frame.module.scss';
import own from './promoters.module.scss';

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso))
    : 'Nunca';

type Created = { email: string; password: string | null; newAccount: boolean };

/**
 * Regla de Adam (12-12-2026): desde el evento, el admin le crea al promotor su usuario y contraseña. El promotor
 * entra al mismo admin y solo ve este evento, sin nuestro margen.
 */
export function PromotersSection({ eventId, token }: { eventId: string; token: string }) {
  const [rows, setRows] = useState<EventPromoter[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' });
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    listEventPromoters(token, eventId)
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.userMessage : 'No se pudo leer la lista.'));
  }, [eventId, token]);

  useEffect(load, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setCreated(null);
    try {
      const r = await createEventPromoter(token, eventId, form);
      setCreated(r);
      setCopied(false);
      setForm({ firstName: '', lastName: '', email: '' });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.userMessage : 'No se pudo crear el usuario.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(p: EventPromoter) {
    if (!window.confirm(`¿Quitarle este evento a ${p.firstName} (${p.email})? Ya no podrá verlo.`))
      return;
    setError('');
    try {
      await revokeEventPromoter(token, eventId, p.id);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.userMessage : 'No se pudo quitar el acceso.');
    }
  }

  async function resetPassword(p: EventPromoter) {
    if (
      !window.confirm(`¿Darle una contraseña nueva a ${p.firstName}? La anterior deja de servir.`)
    )
      return;
    setError('');
    try {
      const r = await resetEventPromoterPassword(token, eventId, p.id);
      setCreated(r);
      setCopied(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.userMessage : 'No se pudo cambiar la contraseña.');
    }
  }

  async function copy() {
    if (!created) return;
    const url = `${window.location.origin}/login`;
    await navigator.clipboard
      .writeText(
        `Entra a ${url}\nUsuario: ${created.email}\nContraseña: ${created.password ?? '(la que ya tienes)'}`
      )
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  }

  const active = rows?.filter((r) => !r.revokedAt) ?? [];

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Promotores</h1>
        <p className={styles.quiet}>
          El promotor entra con su usuario y ve solo este evento: ventas, zonas, aforo, entradas y
          reportes. No ve el cargo por servicio ni nuestra comisión.
        </p>
      </header>

      <div className={own.grid}>
        <form className={own.card} onSubmit={submit}>
          <h2 className={own.title}>Darle acceso a un promotor</h2>
          <label className={own.field}>
            <span>Nombre</span>
            <input
              required
              autoComplete="off"
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            />
          </label>
          <label className={own.field}>
            <span>Apellido</span>
            <input
              autoComplete="off"
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            />
          </label>
          <label className={own.field}>
            <span>Correo (será su usuario)</span>
            <input
              required
              type="email"
              autoComplete="off"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <p className={styles.quiet}>
            La contraseña se genera sola y se muestra una vez. Si el correo ya es promotor de otro
            evento, solo se le suma este.
          </p>
          <button type="submit" className={own.primary} disabled={busy}>
            {busy ? 'Creando…' : 'Crear usuario'}
          </button>
          {error ? (
            <p className={styles.danger} role="alert">
              {error}
            </p>
          ) : null}
        </form>

        {created ? (
          <div className={`${own.card} ${own.created}`} role="status">
            <h2 className={own.title}>
              {created.newAccount
                ? 'Usuario creado'
                : created.password
                  ? 'Contraseña nueva'
                  : 'Evento sumado a su cuenta'}
            </h2>
            <dl className={own.creds}>
              <div>
                <dt>Usuario</dt>
                <dd>{created.email}</dd>
              </div>
              <div>
                <dt>Contraseña</dt>
                <dd className={own.mono}>{created.password ?? 'La misma que ya usa'}</dd>
              </div>
            </dl>
            <p className={styles.quiet}>
              Guárdala ahora: no se vuelve a mostrar. Mándasela por un canal privado.
            </p>
            <button type="button" className={own.secondary} onClick={copy}>
              {copied ? 'Copiado' : 'Copiar acceso'}
            </button>
          </div>
        ) : null}
      </div>

      <div className={own.card}>
        <h2 className={own.title}>Con acceso a este evento</h2>
        {rows == null ? (
          <p className={styles.quiet}>Cargando…</p>
        ) : active.length === 0 ? (
          <p className={styles.quiet}>Nadie todavía. Crea el primer usuario arriba.</p>
        ) : (
          <ul className={own.list}>
            {active.map((p) => (
              <li key={p.id}>
                <span className={own.who}>
                  <strong>
                    {p.firstName} {p.lastName}
                  </strong>
                  <span>{p.email}</span>
                </span>
                <span className={own.meta}>Última entrada: {when(p.lastLogin)}</span>
                <button type="button" className={own.secondary} onClick={() => resetPassword(p)}>
                  Nueva contraseña
                </button>
                <button type="button" className={own.secondary} onClick={() => revoke(p)}>
                  Quitar acceso
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
