'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatTime } from '@boletera/ui';
import { apiJson, getTaquillaToken } from '@/lib/auth';
import { PosShell } from '@/components/PosShell';
import type { EventPickerRow } from '@/components/EventPicker';
import styles from './soporte.module.scss';

/** Soporte de taquilla: los hilos del cajero en la sala del evento (docs/SALAS-Y-ACCESOS.md). */

type Status = 'ABIERTO' | 'EN_ATENCION' | 'RESUELTO';
type Priority = 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';

type ThreadCard = {
  id: string;
  title: string;
  status: Status;
  priority: Priority;
  lastMessageAt: string;
  waitingOnYou: boolean;
  aiSummary: string | null;
};

type Room = { threads: ThreadCard[]; me: { canStartThreads: boolean } };

type Message = {
  id: string;
  kind: 'USER' | 'SYSTEM' | 'AI';
  body: string;
  author: string | null;
  mine: boolean;
  createdAt: string;
};

type Thread = ThreadCard & {
  messages: Message[];
  protocol: { title: string; steps: { key: string; label: string; done: boolean }[] } | null;
  me: { canPost: boolean };
};

const STATUS: Record<Status, string> = {
  ABIERTO: 'Abierto',
  EN_ATENCION: 'En atención',
  RESUELTO: 'Resuelto',
};

function hour(iso: string) {
  // Hora de México, no la del aparato.
  return formatTime(iso);
}

export default function SoportePage() {
  const router = useRouter();
  const [events, setEvents] = useState<EventPickerRow[]>([]);
  const [eventId, setEventId] = useState('');
  const [room, setRoom] = useState<Room | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!getTaquillaToken()) {
      router.replace('/login');
      return;
    }
    void apiJson<EventPickerRow[]>('/taquilla/events')
      .then((rows) => {
        setEvents(rows);
        if (rows[0]) setEventId(rows[0].id);
      })
      .catch((e: Error) => setError(e.message));
  }, [router]);

  const loadRoom = useCallback(async () => {
    if (!eventId) return;
    try {
      setRoom(await apiJson<Room>(`/client-hub/events/${eventId}/room`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [eventId]);

  const loadThread = useCallback(async (id: string) => {
    try {
      setThread(await apiJson<Thread>(`/client-hub/threads/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setThread(null);
    void loadRoom();
    const t = setInterval(() => void loadRoom(), 20000);
    return () => clearInterval(t);
  }, [loadRoom]);

  useEffect(() => {
    if (!thread) return;
    const t = setInterval(() => void loadThread(thread.id), 12000);
    return () => clearInterval(t);
  }, [thread, loadThread]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread?.messages.length]);

  async function send() {
    if (busy || draft.trim().length < 2) return;
    setBusy(true);
    setError('');
    try {
      const created = await apiJson<Thread>(`/client-hub/events/${eventId}/room/threads`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim() }),
      });
      setDraft('');
      setThread(created);
      void loadRoom();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function answer() {
    if (!thread || busy || reply.trim().length < 1) return;
    setBusy(true);
    setError('');
    try {
      setThread(
        await apiJson<Thread>(`/client-hub/threads/${thread.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body: reply.trim() }),
        })
      );
      setReply('');
      void loadRoom();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const threads = useMemo(() => room?.threads ?? [], [room]);

  return (
    <PosShell title="Soporte" backHref="/" size="md">
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {events.length > 1 && (
        <div className={styles.events} role="tablist" aria-label="Evento">
          {events.map((e) => (
            <button
              key={e.id}
              type="button"
              role="tab"
              aria-selected={e.id === eventId}
              className={e.id === eventId ? styles.eventOn : styles.event}
              onClick={() => setEventId(e.id)}
            >
              {e.title}
            </button>
          ))}
        </div>
      )}

      {thread ? (
        <section className={styles.thread}>
          <header className={styles.threadHead}>
            <button type="button" className={styles.back} onClick={() => setThread(null)}>
              Volver
            </button>
            <div className={styles.threadTitle}>
              <h2>{thread.title}</h2>
              <span className={styles[`st_${thread.status}`]}>{STATUS[thread.status]}</span>
            </div>
          </header>

          {thread.protocol && (
            <ol className={styles.steps} aria-label={thread.protocol.title}>
              {thread.protocol.steps.map((s) => (
                <li key={s.key} className={s.done ? styles.stepDone : styles.step}>
                  {s.label}
                </li>
              ))}
            </ol>
          )}

          <div className={styles.messages}>
            {thread.messages
              .filter((m) => m.kind !== 'AI')
              .map((m) =>
                m.kind === 'SYSTEM' ? (
                  <p key={m.id} className={styles.system}>
                    {m.body}
                  </p>
                ) : (
                  <div key={m.id} className={m.mine ? styles.mine : styles.theirs}>
                    {!m.mine && <span className={styles.author}>{m.author ?? 'Black Ticket'}</span>}
                    <p>{m.body}</p>
                    <time>{hour(m.createdAt)}</time>
                  </div>
                )
              )}
            <div ref={endRef} />
          </div>

          {thread.me.canPost && (
            <form
              className={styles.composer}
              onSubmit={(e) => {
                e.preventDefault();
                void answer();
              }}
            >
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Responder"
                rows={2}
                aria-label="Responder"
              />
              <button type="submit" className={styles.send} disabled={busy || !reply.trim()}>
                Enviar
              </button>
            </form>
          )}
        </section>
      ) : (
        <>
          {room?.me.canStartThreads !== false && (
            <form
              className={styles.composer}
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="¿Qué pasa? Ej.: la terminal no cobra con tarjeta"
                rows={3}
                aria-label="Nuevo reporte"
              />
              <button
                type="submit"
                className={styles.send}
                disabled={busy || draft.trim().length < 2 || !eventId}
              >
                {busy ? 'Enviando…' : 'Avisar a soporte'}
              </button>
            </form>
          )}

          <ul className={styles.list}>
            {threads.map((t) => (
              <li key={t.id}>
                <button type="button" className={styles.row} onClick={() => void loadThread(t.id)}>
                  <span
                    className={
                      t.priority === 'URGENTE' ? styles.dotUrgent : styles[`dot_${t.status}`]
                    }
                    aria-hidden
                  />
                  <span className={styles.rowMain}>
                    <strong>{t.title}</strong>
                    <small>
                      {STATUS[t.status]} · {hour(t.lastMessageAt)}
                    </small>
                  </span>
                  {t.waitingOnYou && <span className={styles.badge}>Te respondieron</span>}
                </button>
              </li>
            ))}
            {room && threads.length === 0 && <li className={styles.empty}>Sin reportes</li>}
          </ul>
        </>
      )}
    </PosShell>
  );
}
