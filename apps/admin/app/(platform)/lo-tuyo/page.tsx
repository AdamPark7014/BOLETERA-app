'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { AnonymousView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import {
  ago,
  CIRCLE_LABEL,
  PRIORITY_LABEL,
  REASON_LABEL,
  salas,
  type InboxItem,
} from '@/components/salas/api';
import { priorityClass, rowDotClass, Spark } from '@/components/salas/RoomView';
import s from '@/components/salas/salas.module.scss';

/** «Lo tuyo»: una sola lista de lo que te toca en todas tus salas. */
export default function LoTuyoPage() {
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
  const token = session.token;
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    const load = () =>
      salas
        .inbox(token)
        .then((r) => {
          setItems(r.items);
          setError('');
        })
        .catch((e) =>
          setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar lo tuyo.')
        );
    load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && load(), 20_000);
    return () => window.clearInterval(t);
  }, [token]);

  if (session.status === 'anonymous') return <AnonymousView />;
  const waiting = items?.filter((i) => i.waitingOnYou).length ?? 0;

  return (
    <section className={s.page}>
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>Salas</p>
          <h1 className={s.title}>Mis pendientes</h1>
          {items ? (
            <p className={s.sub}>
              {items.length === 0
                ? 'Nada pendiente'
                : `${items.length} ${items.length === 1 ? 'conversación' : 'conversaciones'} · ${waiting === 1 ? '1 te espera' : `${waiting} te esperan`}`}
            </p>
          ) : null}
        </div>
      </header>
      {error ? <p className={s.alert}>{error}</p> : null}
      {items == null ? (
        <div className={s.inbox} aria-busy="true" aria-label="Cargando">
          {[0, 1, 2].map((i) => (
            <div key={i} className={s.skeleton} style={{ height: 92 }} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className={`${s.empty} ${s.stat}`}>
          <span className={s.glyph}>
            <Spark />
          </span>
          <strong>Todo al día</strong>
        </div>
      ) : (
        <ul className={s.inbox}>
          {items.map((i) => (
            <li key={i.id}>
              <Link className={s.inboxItem} href={`/salas/${i.eventId}?hilo=${i.id}`}>
                <span className={rowDotClass(i)} aria-hidden="true" />
                <p className={s.rowTitle}>{i.title}</p>
                <span className={s.rowTime}>{ago(i.lastMessageAt)}</span>
                <span className={s.inboxEvent}>{i.eventTitle}</span>
                <span className={s.rowMeta}>
                  <span className={`${s.chip} ${i.waitingOnYou ? s.gold : ''}`}>
                    {REASON_LABEL[i.reason] ?? i.reason}
                  </span>
                  <span className={`${s.chip} ${s[`circle${i.creatorCircle}`]}`}>
                    <span className={s.dot} />
                    {i.createdBy ?? CIRCLE_LABEL[i.creatorCircle]}
                  </span>
                  {i.priority === 'URGENTE' || i.priority === 'ALTA' ? (
                    <span className={`${s.chip} ${priorityClass(i.priority)}`}>
                      {PRIORITY_LABEL[i.priority]}
                    </span>
                  ) : null}
                </span>
                {i.aiSummary ? <p className={s.inboxSummary}>{i.aiSummary}</p> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
