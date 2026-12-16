'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { AnonymousView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { salas, type Client } from '@/components/salas/api';
import { Spark } from '@/components/salas/RoomView';
import s from '@/components/salas/salas.module.scss';

const TYPE: Record<string, string> = {
  PROMOTER: 'Promotor',
  VENUE: 'Recinto',
  BOLETERA: 'Black Ticket',
  ARTIST: 'Artista',
};

/** Clientes: cada uno con sus salas y sus accesos. */
export default function ClientesPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Body />
      </AdminFrame>
    </Suspense>
  );
}

function Body() {
  const session = useSession();
  const [clients, setClients] = useState<Client[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!session.token) return;
    salas
      .clients(session.token)
      .then(setClients)
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar los clientes.')
      );
  }, [session.token]);

  if (session.status === 'anonymous') return <AnonymousView />;
  const q = query.trim().toLowerCase();
  const list = (clients ?? []).filter((c) => !q || c.name.toLowerCase().includes(q));

  return (
    <section className={s.page}>
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>Clientes</p>
          <h1 className={s.title}>Salas y accesos</h1>
        </div>
        {clients && clients.length > 6 ? (
          <input
            className={s.search}
            type="search"
            placeholder="Buscar cliente"
            aria-label="Buscar cliente"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : null}
      </header>
      {error ? <p className={s.alert}>{error}</p> : null}
      {clients == null ? (
        <div className={s.cards} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className={s.skeleton} style={{ height: 150 }} />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className={`${s.empty} ${s.stat}`}>
          <span className={s.glyph}>
            <Spark />
          </span>
          <strong>Sin clientes</strong>
        </div>
      ) : (
        <div className={s.cards}>
          {list.map((c) => (
            <Link key={c.id} href={`/clientes/${c.id}`} className={s.card}>
              <div>
                <h3>{c.name}</h3>
                <p className={s.sub}>
                  {TYPE[c.type] ?? c.type}
                  {c.city ? ` · ${c.city}` : ''}
                </p>
              </div>
              <div className={s.cardNumbers}>
                <span>
                  <strong>{c.events}</strong>Eventos
                </span>
                <span>
                  <strong style={c.openThreads ? { color: 'var(--gold-soft)' } : undefined}>
                    {c.openThreads}
                  </strong>
                  Hilos abiertos
                </span>
                <span>
                  <strong>{c.accounts}</strong>Accesos
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
