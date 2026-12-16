'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError } from '@/lib/api';
import {
  ago,
  salas,
  TYPE_LABEL,
  type Account,
  type AccountType,
  type ClientDetail,
  type PlannedAccount,
} from './api';
import { Sheet, Spark } from './RoomView';
import s from './salas.module.scss';

function message(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.userMessage : fallback;
}

type Mode = { kind: 'client'; client: ClientDetail } | { kind: 'mine' };

/** Accesos de un cliente: cuentas por sucursal, bóveda, habilitar y alta masiva con IA. */
export function AccessView({ token, mode }: { token: string; mode: Mode }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Account | null>(null);
  const [bulk, setBulk] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    const req =
      mode.kind === 'client' ? salas.accounts(token, mode.client.id) : salas.myAccounts(token);
    req
      .then((a) => {
        setAccounts(a);
        setError('');
      })
      .catch((e) => setError(message(e, 'No pudimos cargar los accesos.')));
  }, [token, mode]);

  useEffect(() => load(), [load]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (accounts ?? []).filter(
      (a) =>
        !q ||
        a.label.toLowerCase().includes(q) ||
        a.username.includes(q) ||
        (a.branch ?? '').toLowerCase().includes(q)
    );
    const map = new Map<string, Account[]>();
    for (const a of list) {
      const key = a.branch ?? 'Sin sucursal';
      map.set(key, [...(map.get(key) ?? []), a]);
    }
    return [...map.entries()];
  }, [accounts, query]);

  async function toggle(a: Account) {
    setBusy(a.id);
    try {
      await salas.setActive(token, a.id, !a.active);
      setNotice(`${a.label} · ${a.active ? 'deshabilitada' : 'habilitada'}`);
      load();
    } catch (e) {
      setError(message(e, 'No se guardó.'));
    } finally {
      setBusy(null);
    }
  }

  async function reset(a: Account) {
    setBusy(a.id);
    try {
      const r = await salas.resetPassword(token, a.id);
      setNotice(
        r.sent
          ? `Enviamos el enlace a ${a.email ?? 'su correo'}`
          : `${a.label} · contraseña nueva en la bóveda`
      );
      load();
    } catch (e) {
      setError(message(e, 'No se cambió.'));
    } finally {
      setBusy(null);
    }
  }

  const total = accounts?.length ?? 0;
  const off = accounts?.filter((a) => !a.active).length ?? 0;

  return (
    <div className={s.page}>
      <div className={s.stats}>
        <div className={s.stat}>
          <span className={s.statValue}>{total}</span>
          <span className={s.statLabel}>Cuentas</span>
        </div>
        <div className={s.stat}>
          <span className={s.statValue}>{accounts?.filter((a) => a.inVault).length ?? 0}</span>
          <span className={s.statLabel}>En bóveda</span>
        </div>
        <div className={s.stat}>
          <span className={s.statValue}>{off}</span>
          <span className={s.statLabel}>Deshabilitadas</span>
        </div>
      </div>

      <div className={s.toolbar}>
        <input
          className={s.search}
          type="search"
          placeholder="Buscar sucursal o usuario"
          aria-label="Buscar"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {mode.kind === 'client' ? (
          <button type="button" className={s.btn} onClick={() => setBulk(true)}>
            <Spark /> Alta con IA
          </button>
        ) : null}
      </div>

      {notice ? (
        <p className={s.notice} role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className={s.alert} role="alert">
          {error}
        </p>
      ) : null}

      {accounts == null ? (
        <div className={s.skeleton} style={{ minHeight: 280 }} aria-busy="true" />
      ) : accounts.length === 0 ? (
        <div className={`${s.empty} ${s.stat}`}>
          <span className={s.glyph}>
            <Spark />
          </span>
          <strong>Sin accesos todavía</strong>
          {mode.kind === 'client' ? (
            <button type="button" className={s.btnGhost} onClick={() => setBulk(true)}>
              Crear sucursales y accesos
            </button>
          ) : null}
        </div>
      ) : (
        <ul className={s.accounts}>
          {groups.map(([branch, rows]) => (
            <li key={branch}>
              <div className={s.branch}>{branch}</div>
              {rows.map((a) => (
                <div key={a.id} className={a.active ? s.account : `${s.account} ${s.off}`}>
                  <div className={s.accountName}>
                    <strong>{a.label}</strong>
                    <span>{a.email}</span>
                    <div className={s.chips} style={{ marginTop: 6 }}>
                      <span className={s.chip}>{TYPE_LABEL[a.type]}</span>
                      <span className={s.chip}>{a.kind === 'PUNTO' ? 'Punto' : 'Persona'}</span>
                      <span className={`${s.chip} ${a.active ? s.ok : s.urgent}`}>
                        <span className={s.dot} />
                        {a.active ? 'Activa' : 'Deshabilitada'}
                      </span>
                      {a.lastLogin ? (
                        <span className={s.chip}>Entró {ago(a.lastLogin)}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className={s.accountActions}>
                    {a.inVault ? (
                      <button type="button" className={s.btnGhost} onClick={() => setReveal(a)}>
                        Ver contraseña
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={s.btnQuiet}
                      disabled={busy === a.id}
                      onClick={() => void reset(a)}
                    >
                      {a.kind === 'PUNTO' ? 'Nueva contraseña' : 'Enviar enlace'}
                    </button>
                    <button
                      type="button"
                      className={`${s.btnQuiet} ${a.active ? s.danger : ''}`}
                      disabled={busy === a.id}
                      onClick={() => void toggle(a)}
                    >
                      {a.active ? 'Deshabilitar' : 'Habilitar'}
                    </button>
                  </div>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}

      {reveal ? (
        <RevealSheet token={token} account={reveal} onClose={() => setReveal(null)} />
      ) : null}
      {bulk && mode.kind === 'client' ? (
        <BulkSheet
          token={token}
          client={mode.client}
          onClose={() => setBulk(false)}
          onDone={() => load()}
        />
      ) : null}
    </div>
  );
}

function RevealSheet({
  token,
  account,
  onClose,
}: {
  token: string;
  account: Account;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState<{ value: string; seconds: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!secret) return;
    const t = window.setTimeout(() => setSecret(null), secret.seconds * 1000);
    return () => window.clearTimeout(t);
  }, [secret]);

  async function open() {
    setBusy(true);
    setError('');
    try {
      const r = await salas.reveal(token, account.id, password);
      setSecret({ value: r.password, seconds: r.visibleSeconds });
      setPassword('');
    } catch (e) {
      setError(message(e, 'No se pudo abrir.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={account.label} onClose={onClose}>
      {secret ? (
        <>
          <div className={s.secret}>
            <code>{secret.value}</code>
            <button
              type="button"
              className={s.btnGhost}
              onClick={() => {
                void navigator.clipboard?.writeText(secret.value);
                setCopied(true);
              }}
            >
              {copied ? 'Copiada' : 'Copiar'}
            </button>
          </div>
          <div
            className={s.countdown}
            style={{ animationDuration: `${secret.seconds}s` }}
            aria-hidden="true"
          />
          <p className={s.sub}>
            Usuario <code>{account.email}</code>
          </p>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
          className={s.page}
          style={{ gap: 16 }}
        >
          <label className={s.field}>
            Tu contraseña
            <input
              className={s.input}
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error ? <p className={s.alert}>{error}</p> : null}
          <div className={s.sheetActions}>
            <button type="button" className={s.btnGhost} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={s.btn} disabled={busy || !password}>
              {busy ? 'Abriendo…' : 'Ver contraseña'}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

const TYPES = Object.keys(TYPE_LABEL) as AccountType[];

function BulkSheet({
  token,
  client,
  onClose,
  onDone,
}: {
  token: string;
  client: ClientDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<PlannedAccount[] | null>(null);
  const [source, setSource] = useState<'ia' | 'reglas' | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [promoter, setPromoter] = useState('');
  const [created, setCreated] = useState<
    { id: string; label: string; email: string; password: string | null }[] | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const upcoming = client.events.slice(0, 12);

  async function preview() {
    setBusy(true);
    setError('');
    try {
      const r = await salas.preview(token, client.id, text);
      setPlan(r.accounts);
      setSource(r.source);
    } catch (e) {
      setError(message(e, 'No se pudo preparar.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!plan?.length) return;
    setBusy(true);
    setError('');
    try {
      const r = await salas.confirm(token, client.id, {
        accounts: plan,
        eventIds: events,
        ...(promoter ? { clientUserId: promoter } : {}),
      });
      setCreated(r.created);
      onDone();
    } catch (e) {
      setError(message(e, 'No se crearon.'));
    } finally {
      setBusy(false);
    }
  }

  function edit(i: number, patch: Partial<PlannedAccount>) {
    setPlan((p) => p && p.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  }

  const copyAll = () =>
    void navigator.clipboard?.writeText(
      (created ?? [])
        .map((c) => `${c.label}\t${c.email}\t${c.password ?? '(correo enviado)'}`)
        .join('\n')
    );

  return (
    <Sheet
      title={created ? 'Accesos creados' : 'Alta de sucursales y accesos'}
      onClose={onClose}
      wide={Boolean(plan || created)}
    >
      {created ? (
        <>
          <ul className={s.created}>
            {created.map((c) => (
              <li key={c.id}>
                <strong>{c.label}</strong>
                <code>{c.password ?? 'Correo enviado'}</code>
                <span>{c.email}</span>
              </li>
            ))}
          </ul>
          <div className={s.sheetActions}>
            <button type="button" className={s.btnGhost} onClick={copyAll}>
              Copiar todo
            </button>
            <button type="button" className={s.btn} onClick={onClose}>
              Listo
            </button>
          </div>
        </>
      ) : plan ? (
        <>
          <div className={s.toolbar}>
            <span className={`${s.chip} ${s.gold}`}>
              <Spark /> {plan.length} cuentas {source === 'ia' ? '· IA' : ''}
            </span>
            <button type="button" className={s.btnQuiet} onClick={() => setPlan(null)}>
              Volver al texto
            </button>
          </div>
          <ul className={s.plan}>
            {plan.map((a, i) => (
              <li key={i} className={s.planRow}>
                <input
                  className={s.input}
                  value={a.label}
                  aria-label="Nombre"
                  onChange={(e) => edit(i, { label: e.target.value })}
                />
                <select
                  className={s.select}
                  value={a.type}
                  aria-label="Tipo"
                  onChange={(e) => edit(i, { type: e.target.value as AccountType })}
                >
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={s.iconBtn}
                  style={{ width: 36, height: 36, flexBasis: 36 }}
                  aria-label={`Quitar ${a.label}`}
                  onClick={() => setPlan((p) => p && p.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {upcoming.length ? (
            <div className={s.field}>
              Sumar a la sala de
              <div className={s.chips}>
                {upcoming.map((ev) => {
                  const on = events.includes(ev.id);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      className={s.shareOption}
                      style={{ minHeight: 40, padding: '6px 12px' }}
                      aria-pressed={on}
                      onClick={() =>
                        setEvents((x) => (on ? x.filter((y) => y !== ev.id) : [...x, ev.id]))
                      }
                    >
                      {ev.title}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          {client.promoters.length ? (
            <label className={s.field}>
              Promotor
              <select
                className={s.select}
                value={promoter}
                onChange={(e) => setPromoter(e.target.value)}
              >
                <option value="">Ninguno</option>
                {client.promoters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {error ? <p className={s.alert}>{error}</p> : null}
          <div className={s.sheetActions}>
            <button type="button" className={s.btnGhost} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className={s.btn}
              disabled={busy || !plan.length}
              onClick={() => void confirm()}
            >
              {busy ? 'Creando…' : `Crear ${plan.length} cuentas`}
            </button>
          </div>
        </>
      ) : (
        <>
          <label className={s.field}>
            Describe o pega la lista
            <textarea
              className={s.textarea}
              style={{ minHeight: 160 }}
              autoFocus
              value={text}
              maxLength={6000}
              placeholder="12 sucursales en Puebla, cada una con taquilla y dos de puerta"
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {error ? <p className={s.alert}>{error}</p> : null}
          <div className={s.sheetActions}>
            <button type="button" className={s.btnGhost} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className={s.btn}
              disabled={busy || text.trim().length < 3}
              onClick={() => void preview()}
            >
              <Spark /> {busy ? 'Preparando…' : 'Preparar'}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
