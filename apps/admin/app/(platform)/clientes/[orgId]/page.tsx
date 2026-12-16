'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { AnonymousView, useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { ago, salas, type ClientDetail } from '@/components/salas/api';
import { AccessView } from '@/components/salas/AccessView';
import { Spark } from '@/components/salas/RoomView';
import s from '@/components/salas/salas.module.scss';

const DATE = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Mexico_City',
});

/** Un cliente: pestañas Salas (una por evento) y Accesos (bóveda y alta masiva). */
export default function ClientePage() {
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
  const router = useRouter();
  const params = useSearchParams();
  const { orgId } = useParams<{ orgId: string }>();
  const tab = params.get('t') === 'accesos' ? 'accesos' : 'salas';
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session.token) return;
    salas
      .client(session.token, orgId)
      .then(setClient)
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos abrir el cliente.')
      );
  }, [session.token, orgId]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (error) return <p className={s.alert}>{error}</p>;
  if (!client || !session.token) {
    return <div className={s.skeleton} style={{ height: 320 }} aria-busy="true" />;
  }

  return (
    <section className={s.page}>
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>
            <Link href="/clientes" style={{ color: 'inherit' }}>
              Clientes
            </Link>
          </p>
          <h1 className={s.title}>{client.name}</h1>
        </div>
      </header>
      <div className={s.tabs} role="tablist" aria-label="Secciones del cliente">
        {(['salas', 'accesos'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            className={s.tab}
            aria-selected={tab === t}
            onClick={() => router.replace(`/clientes/${orgId}?t=${t}`)}
          >
            {t === 'salas' ? 'Salas' : 'Accesos'}
          </button>
        ))}
      </div>
      {tab === 'salas' ? (
        client.events.length === 0 ? (
          <div className={`${s.empty} ${s.stat}`}>
            <span className={s.glyph}>
              <Spark />
            </span>
            <strong>Sin eventos</strong>
          </div>
        ) : (
          <div className={s.cards}>
            {client.events.map((e) => (
              <Link key={e.id} href={`/salas/${e.id}`} className={s.card}>
                <div>
                  <h3>{e.title}</h3>
                  <p className={s.sub}>
                    {e.startsAt ? DATE.format(new Date(e.startsAt)) : 'Sin fecha'}
                    {e.venue ? ` · ${e.venue}` : ''}
                  </p>
                </div>
                <div className={s.cardNumbers}>
                  <span>
                    <strong style={e.openThreads ? { color: 'var(--gold-soft)' } : undefined}>
                      {e.openThreads}
                    </strong>
                    Hilos abiertos
                  </span>
                  <span>
                    <strong>{e.lastActivityAt ? ago(e.lastActivityAt) : '—'}</strong>
                    Último movimiento
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )
      ) : (
        <AccessView token={session.token} mode={{ kind: 'client', client }} />
      )}
    </section>
  );
}
