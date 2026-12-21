'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { Field, TicketButton, TicketState, formatDayMonth } from '@boletera/ui';
import { hasCapability } from '@/lib/permissions';
import { listPastPromoters, renamePastPromoter, type PastPromoter } from '@/lib/sales-history';
import { actionMessage } from '@/lib/user-message';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { NoAccess } from '../events/_ticket/NoAccess';
import styles from '../events/_ticket/frame.module.scss';
import own from './promotores.module.scss';

export default function PromotoresPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Promoters />
      </AdminFrame>
    </Suspense>
  );
}

const shortDate = (iso: string) => `${formatDayMonth(iso)} ${iso.slice(0, 4)}`;

const events = (n: number) => `${n} ${n === 1 ? 'evento' : 'eventos'}`;

/** Sus eventos si se conocen; si no, el recinto que tenía asignado. */
const summary = (row: PastPromoter) =>
  row.events.length
    ? events(row.events.length)
    : row.venues.length === 1
      ? row.venues[0].name
      : `${row.venues.length} recintos`;

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function Promoters() {
  const session = useSession();
  const { token } = session;
  const canSee = hasCapability(session.role, 'org.manage');
  const [rows, setRows] = useState<PastPromoter[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();

  useEffect(() => {
    if (!token || !canSee) return;
    let alive = true;
    listPastPromoters(token)
      .then((next) => {
        if (!alive) return;
        setRows(next);
        setError(null);
      })
      .catch((cause: unknown) => alive && setError(cause));
    return () => {
      alive = false;
    };
  }, [token, canSee, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status !== 'loading' && !canSee) {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Promotores</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir los promotores"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }

  async function save() {
    if (!token || !editing || saving) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      const saved = await renamePastPromoter(token, editing.id, editing.name);
      setRows((current) =>
        (current ?? []).map((row) => (row.id === saved.id ? { ...row, name: saved.name } : row))
      );
      setEditing(null);
    } catch (cause) {
      setSaveError(actionMessage(cause, 'No se guardó el nombre.'));
    } finally {
      setSaving(false);
    }
  }

  const needle = plain(query.trim());
  const shown = (rows ?? []).filter((row) =>
    plain(
      [row.name, ...row.events.map((e) => e.title), ...row.venues.map((v) => v.name)].join(' ')
    ).includes(needle)
  );

  return (
    <section className={styles.page}>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Promotores</h1>
      </header>

      {!rows ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando promotores">
          <div className={styles.skeleton} style={{ height: 320 }} />
        </div>
      ) : rows.length === 0 ? (
        <TicketState
          kind="empty"
          title="Todavía no hay promotores del historial"
          body="Aquí se juntan los promotores de ventas pasadas. Para que un promotor nuevo entre a su portal, invítalo desde Equipo con el rol Promotor."
          action={
            <Link href="/staff" className={styles.goldLink}>
              Ir a Equipo
            </Link>
          }
        />
      ) : (
        <>
          <div className={own.search}>
            <Field
              id="buscar-promotor"
              label="Buscar"
              placeholder="Promotor, evento o recinto"
              type="search"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {shown.length === 0 ? (
            <TicketState kind="empty" title="Nada coincide con esa búsqueda" />
          ) : null}
          <ul className={own.list}>
            {shown.map((row) => (
              <li key={row.id} className={own.item}>
                {editing?.id === row.id ? (
                  <form
                    className={own.form}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save();
                    }}
                  >
                    <Field
                      id="nombre-promotor"
                      label="Nombre del promotor"
                      autoFocus
                      autoComplete="off"
                      maxLength={120}
                      value={editing.name}
                      error={saveError}
                      onChange={(event) => setEditing({ id: row.id, name: event.target.value })}
                    />
                    <div className={own.actions}>
                      <TicketButton type="submit" disabled={saving || !editing.name.trim()}>
                        {saving ? 'Guardando…' : 'Guardar'}
                      </TicketButton>
                      <TicketButton
                        variant="ghost"
                        disabled={saving}
                        onClick={() => setEditing(null)}
                      >
                        Cancelar
                      </TicketButton>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className={own.head}
                    aria-expanded={open === row.id}
                    onClick={() => setOpen(open === row.id ? null : row.id)}
                  >
                    <span className={own.name}>{row.name}</span>
                    <span className={own.meta}>{summary(row)}</span>
                    <span className={own.chevron} aria-hidden="true" />
                  </button>
                )}
                {open === row.id && editing?.id !== row.id ? (
                  <div className={own.detail}>
                    {row.events.map((event) => (
                      <Link key={event.id} href={`/events/${event.id}`} className={own.link}>
                        <span>{event.title}</span>
                        <span className={own.meta}>{shortDate(event.startsAt)}</span>
                      </Link>
                    ))}
                    {row.venues.map((venue) => (
                      <Link key={venue.id} href={`/venues/${venue.id}/map`} className={own.link}>
                        <span>{venue.name}</span>
                        <span className={own.meta}>
                          {events(venue._count.events)} en el recinto
                        </span>
                      </Link>
                    ))}
                    <TicketButton
                      variant="secondary"
                      onClick={() => {
                        setSaveError(undefined);
                        setEditing({ id: row.id, name: row.name });
                      }}
                    >
                      Cambiar nombre
                    </TicketButton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
