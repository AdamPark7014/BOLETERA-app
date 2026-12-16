'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { AnonymousView, useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { salas } from '@/components/salas/api';
import { RoomView } from '@/components/salas/RoomView';
import s from '@/components/salas/salas.module.scss';

/** Sala del evento: hilos con visibilidad por círculo. */
export default function SalaPage() {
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
  const { eventId } = useParams<{ eventId: string }>();
  const params = useSearchParams();
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (!session.token) return;
    salas
      .room(session.token, eventId)
      .then((r) => setTitle(r.event.title))
      .catch(() => setTitle(''));
  }, [session.token, eventId]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (!session.token) return null;
  return (
    <section className={s.page}>
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>
            <Link href="/lo-tuyo" style={{ color: 'inherit' }}>
              Sala
            </Link>
          </p>
          <h1 className={s.title}>{title || 'Sala del evento'}</h1>
        </div>
      </header>
      <RoomView token={session.token} eventId={eventId} initialThreadId={params.get('hilo')} />
    </section>
  );
}
