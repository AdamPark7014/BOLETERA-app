'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import {
  ago,
  CIRCLE_LABEL,
  PRIORITY_LABEL,
  salas,
  SHARE_LABEL,
  STATUS_LABEL,
  time,
  TOPIC_LABEL,
  type Priority,
  type Room,
  type Share,
  type Status,
  type Thread,
  type ThreadCard,
} from './api';
import s from './salas.module.scss';

function message(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.userMessage : fallback;
}

export function priorityClass(p: Priority) {
  return p === 'URGENTE' ? s.urgent : p === 'ALTA' ? s.high : undefined;
}

export function rowDotClass(t: Pick<ThreadCard, 'priority' | 'status'>) {
  if (t.status === 'RESUELTO') return `${s.rowDot} ${s.rowDotDone}`;
  if (t.priority === 'URGENTE') return `${s.rowDot} ${s.rowDotUrgent}`;
  if (t.priority === 'ALTA') return `${s.rowDot} ${s.rowDotHigh}`;
  return s.rowDot;
}

const SHARE_HINT: Record<Share, string> = {
  EQUIPO: 'Black Ticket',
  CLIENTE: 'Equipo y cliente',
  CAMPO: 'Equipo y sucursales',
  TODOS: 'Cliente y sucursales',
};

export function Spark() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2z"
        fill="currentColor"
      />
    </svg>
  );
}

function Sheet({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className={s.scrim}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      role="presentation"
    >
      <div
        className={wide ? `${s.sheet} ${s.sheetWide}` : s.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={s.sheetHead}>
          <h2>{title}</h2>
          <button type="button" className={s.iconBtn} aria-label="Cerrar" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export { Sheet };

/** Sala de un evento: hilos a la izquierda, el hilo abierto a la derecha (en el teléfono, uno a la vez). */
export function RoomView({
  token,
  eventId,
  initialThreadId,
  compact,
}: {
  token: string;
  eventId: string;
  initialThreadId?: string | null;
  /** Sin indicadores arriba (portal del promotor y taquilla). */
  compact?: boolean;
}) {
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'open' | 'done'>('open');
  const [selected, setSelected] = useState<string | null>(initialThreadId ?? null);
  const [composing, setComposing] = useState(false);

  const load = useCallback(() => {
    salas
      .room(token, eventId)
      .then((r) => {
        setRoom(r);
        setError('');
      })
      .catch((e) => setError(message(e, 'No pudimos abrir la sala.')));
  }, [token, eventId]);

  useEffect(() => {
    setRoom(null);
    load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && load(), 20_000);
    return () => window.clearInterval(t);
  }, [load]);

  const threads = useMemo(
    () =>
      (room?.threads ?? []).filter((t) =>
        view === 'open' ? t.status !== 'RESUELTO' : t.status === 'RESUELTO'
      ),
    [room, view]
  );

  if (error && !room) return <p className={s.alert}>{error}</p>;
  if (!room) {
    return (
      <div className={s.room} aria-busy="true" aria-label="Cargando sala">
        <div className={s.skeleton} style={{ minHeight: 420 }} />
        <div className={s.skeleton} style={{ minHeight: 420 }} />
      </div>
    );
  }

  const b = room.brief;
  return (
    <div className={s.page}>
      {!compact ? (
        <div className={s.stats}>
          <div className={s.stat}>
            <span className={s.statValue}>{b.open}</span>
            <span className={s.statLabel}>Abiertos</span>
          </div>
          <div className={b.waitingOnYou ? `${s.stat} ${s.statHot}` : s.stat}>
            <span className={s.statValue}>{b.waitingOnYou}</span>
            <span className={s.statLabel}>Te toca</span>
          </div>
          <div className={s.stat}>
            <span className={s.statValue}>{b.urgent}</span>
            <span className={s.statLabel}>Urgentes</span>
          </div>
          <div className={s.stat}>
            <span className={s.statValue}>{b.resolved}</span>
            <span className={s.statLabel}>Resueltos</span>
          </div>
        </div>
      ) : null}

      <div className={s.room}>
        <section className={s.list} data-hidden={selected ? 'true' : 'false'} aria-label="Hilos">
          <div className={s.listHead}>
            <div className={s.segmented} role="group" aria-label="Filtrar hilos">
              <button
                type="button"
                className={s.segment}
                aria-pressed={view === 'open'}
                onClick={() => setView('open')}
              >
                Abiertos {b.open ? `· ${b.open}` : ''}
              </button>
              <button
                type="button"
                className={s.segment}
                aria-pressed={view === 'done'}
                onClick={() => setView('done')}
              >
                Resueltos
              </button>
            </div>
            {room.me.canStartThreads ? (
              <button type="button" className={s.btn} onClick={() => setComposing(true)}>
                Nuevo hilo
              </button>
            ) : null}
          </div>
          {threads.length === 0 ? (
            <div className={s.empty}>
              <span className={s.glyph}>
                <Spark />
              </span>
              <strong>{view === 'open' ? 'Todo al día' : 'Sin hilos resueltos'}</strong>
            </div>
          ) : (
            <ul className={s.rows}>
              {threads.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className={s.row}
                    aria-current={t.id === selected ? 'true' : undefined}
                    onClick={() => setSelected(t.id)}
                  >
                    <span className={rowDotClass(t)} aria-hidden="true" />
                    <p className={s.rowTitle}>{t.title}</p>
                    <span className={s.rowTime}>{ago(t.lastMessageAt)}</span>
                    <span className={s.rowMeta}>
                      {t.waitingOnYou ? <span className={s.yourTurn}>Te toca</span> : null}
                      <span className={`${s.chip} ${s[`circle${t.creatorCircle}`]}`}>
                        <span className={s.dot} />
                        {t.mine ? 'Tú' : (t.createdBy ?? CIRCLE_LABEL[t.creatorCircle])}
                      </span>
                      {t.share ? <span className={s.chip}>{SHARE_LABEL[t.share]}</span> : null}
                      {t.private && !t.share ? <span className={s.chip}>Privado</span> : null}
                      {t.priority === 'URGENTE' || t.priority === 'ALTA' ? (
                        <span className={`${s.chip} ${priorityClass(t.priority)}`}>
                          {PRIORITY_LABEL[t.priority]}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selected ? (
          <ThreadPanel
            key={selected}
            token={token}
            threadId={selected}
            onBack={() => setSelected(null)}
            onChange={load}
          />
        ) : (
          <section className={s.thread} data-hidden="true" aria-label="Hilo">
            <div className={s.placeholder}>
              <span className={s.glyph}>
                <Spark />
              </span>
              Elige un hilo
            </div>
          </section>
        )}
      </div>

      {composing ? (
        <NewThreadSheet
          token={token}
          eventId={eventId}
          shareChoices={room.me.shareChoices}
          onClose={() => setComposing(false)}
          onCreated={(t) => {
            setComposing(false);
            setView('open');
            setSelected(t.id);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function NewThreadSheet({
  token,
  eventId,
  shareChoices,
  onClose,
  onCreated,
}: {
  token: string;
  eventId: string;
  shareChoices: Share[];
  onClose: () => void;
  onCreated: (t: Thread) => void;
}) {
  const [body, setBody] = useState('');
  const [share, setShare] = useState<Share>('EQUIPO');
  const [allowReplies, setAllowReplies] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const team = shareChoices.length > 0;

  async function send() {
    if (body.trim().length < 2 || busy) return;
    setBusy(true);
    setError('');
    try {
      onCreated(
        await salas.open(token, eventId, {
          body: body.trim(),
          ...(team ? { share, allowReplies } : {}),
        })
      );
    } catch (e) {
      setError(message(e, 'No se abrió el hilo.'));
      setBusy(false);
    }
  }

  return (
    <Sheet title="Nuevo hilo" onClose={onClose}>
      <label className={s.field}>
        Mensaje
        <textarea
          className={s.textarea}
          style={{ minHeight: 120 }}
          value={body}
          autoFocus
          maxLength={4000}
          onChange={(e) => setBody(e.target.value)}
          placeholder="¿Qué pasa?"
        />
      </label>
      {team ? (
        <>
          <div className={s.field}>
            Lo ven
            <div className={s.shareGrid} role="group" aria-label="Quién lo ve">
              {shareChoices.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={s.shareOption}
                  aria-pressed={share === c}
                  onClick={() => setShare(c)}
                >
                  {SHARE_LABEL[c]}
                  <span>{SHARE_HINT[c]}</span>
                </button>
              ))}
            </div>
          </div>
          {share !== 'EQUIPO' ? (
            <label className={s.toggle}>
              <input
                type="checkbox"
                checked={allowReplies}
                onChange={(e) => setAllowReplies(e.target.checked)}
              />
              Pueden responder
            </label>
          ) : null}
        </>
      ) : null}
      {error ? <p className={s.alert}>{error}</p> : null}
      <div className={s.sheetActions}>
        <button type="button" className={s.btnGhost} onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className={s.btn}
          disabled={busy || body.trim().length < 2}
          onClick={() => void send()}
        >
          {busy ? 'Enviando…' : 'Abrir hilo'}
        </button>
      </div>
    </Sheet>
  );
}

/** Un hilo: resumen, protocolo, mensajes y caja de respuesta. */
export function ThreadPanel({
  token,
  threadId,
  onBack,
  onChange,
}: {
  token: string;
  threadId: string;
  onBack?: () => void;
  onChange?: () => void;
}) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(() => {
    salas
      .thread(token, threadId)
      .then((t) => {
        setThread(t);
        setError('');
      })
      .catch((e) => setError(message(e, 'No pudimos abrir el hilo.')));
  }, [token, threadId]);

  useEffect(() => {
    load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && load(), 12_000);
    return () => window.clearInterval(t);
  }, [load]);

  const count = thread?.messages.length ?? 0;
  useEffect(() => {
    // Solo se desplaza la conversación, nunca la página.
    const box = end.current?.parentElement;
    if (box && box.scrollHeight > box.clientHeight) box.scrollTop = box.scrollHeight;
  }, [count]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  async function act(run: () => Promise<Thread>) {
    setBusy(true);
    setError('');
    try {
      setThread(await run());
      onChange?.();
    } catch (e) {
      setError(message(e, 'No se guardó.'));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    await act(async () => {
      const t = await salas.post(token, threadId, { body, internal });
      setText('');
      setInternal(false);
      return t;
    });
  }

  async function summarize() {
    setSummarizing(true);
    try {
      await salas.summarize(token, threadId);
      load();
    } catch (e) {
      setError(message(e, 'No se pudo resumir.'));
    } finally {
      setSummarizing(false);
    }
  }

  if (!thread) {
    return (
      <section className={s.thread} aria-busy={!error} aria-label="Hilo">
        <div className={s.threadHead}>
          {onBack ? (
            <button
              type="button"
              className={`${s.iconBtn} ${s.back}`}
              aria-label="Volver"
              onClick={onBack}
            >
              ‹
            </button>
          ) : null}
          {error ? <p className={s.alert}>{error}</p> : <div className={s.loadingText} />}
        </div>
      </section>
    );
  }

  const me = thread.me;
  return (
    <section className={s.thread} aria-label={thread.title}>
      <header className={s.threadHead}>
        <div className={s.threadTitleRow}>
          {onBack ? (
            <button
              type="button"
              className={`${s.iconBtn} ${s.back}`}
              aria-label="Volver a los hilos"
              onClick={onBack}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" fill="none" />
              </svg>
            </button>
          ) : null}
          <h2 className={s.threadTitle}>{thread.title}</h2>
        </div>
        <div className={s.chips}>
          <span className={`${s.chip} ${thread.status === 'RESUELTO' ? s.ok : ''}`}>
            <span className={s.dot} />
            {STATUS_LABEL[thread.status]}
          </span>
          {thread.priority !== 'NORMAL' ? (
            <span className={`${s.chip} ${priorityClass(thread.priority) ?? ''}`}>
              {PRIORITY_LABEL[thread.priority]}
            </span>
          ) : null}
          <span className={s.chip}>{TOPIC_LABEL[thread.topic]}</span>
          {thread.share ? <span className={s.chip}>{SHARE_LABEL[thread.share]}</span> : null}
          {thread.private && !thread.share ? <span className={s.chip}>Privado</span> : null}
          {thread.assignee ? (
            <span className={`${s.chip} ${s.gold}`}>{thread.assignee}</span>
          ) : null}
        </div>
        {me.canManage ? (
          <details className={s.manage}>
            <summary>Gestionar</summary>
            <div className={s.controls}>
              <label className={s.selectLabel}>
                Estado
                <select
                  className={s.select}
                  value={thread.status}
                  disabled={busy}
                  onChange={(e) =>
                    void act(() =>
                      salas.update(token, threadId, { status: e.target.value as Status })
                    )
                  }
                >
                  {(Object.keys(STATUS_LABEL) as Status[]).map((k) => (
                    <option key={k} value={k}>
                      {STATUS_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.selectLabel}>
                Lo ven
                <select
                  className={s.select}
                  value={thread.share ?? ''}
                  disabled={busy}
                  onChange={(e) =>
                    void act(() => salas.update(token, threadId, { share: e.target.value }))
                  }
                >
                  {thread.share == null ? <option value="">Privado</option> : null}
                  {(Object.keys(SHARE_LABEL) as Share[]).map((k) => (
                    <option key={k} value={k}>
                      {SHARE_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.selectLabel}>
                Responsable
                <select
                  className={s.select}
                  value={thread.assigneeId ?? ''}
                  disabled={busy}
                  onChange={(e) =>
                    void act(() =>
                      salas.update(token, threadId, { assigneeId: e.target.value || null })
                    )
                  }
                >
                  <option value="">Sin responsable</option>
                  {thread.assignable.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.selectLabel}>
                Prioridad
                <select
                  className={s.select}
                  value={thread.priority}
                  disabled={busy}
                  onChange={(e) =>
                    void act(() => salas.update(token, threadId, { priority: e.target.value }))
                  }
                >
                  {(Object.keys(PRIORITY_LABEL) as Priority[]).map((k) => (
                    <option key={k} value={k}>
                      {PRIORITY_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>
        ) : null}
      </header>

      <div className={s.scroll}>
        {thread.aiSummary || me.canManage ? (
          <div className={s.summary}>
            <div className={s.summaryHead}>
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <Spark /> Resumen
              </span>
              {me.canManage ? (
                <button
                  type="button"
                  className={s.btnQuiet}
                  disabled={summarizing}
                  onClick={() => void summarize()}
                >
                  {summarizing ? 'Resumiendo…' : thread.aiSummary ? 'Actualizar' : 'Resumir'}
                </button>
              ) : null}
            </div>
            {summarizing && !thread.aiSummary ? (
              <div className={s.loadingText} />
            ) : thread.aiSummary ? (
              <p className={s.summaryText}>{thread.aiSummary}</p>
            ) : null}
          </div>
        ) : null}

        {thread.protocol ? (
          <div className={s.protocol}>
            <div className={s.protocolHead}>
              <span>{thread.protocol.title}</span>
              <span className={s.rowTime}>
                {thread.protocol.steps.filter((x) => x.done).length}/{thread.protocol.steps.length}
              </span>
            </div>
            {thread.protocol.steps.map((step) => (
              <button
                key={step.key}
                type="button"
                className={s.step}
                aria-pressed={step.done}
                disabled={!me.canManage || busy}
                onClick={() => void act(() => salas.step(token, threadId, step.key, !step.done))}
              >
                <span className={s.check} aria-hidden="true">
                  {step.done ? '✓' : ''}
                </span>
                {step.label}
              </button>
            ))}
          </div>
        ) : null}

        {thread.messages.map((m) =>
          m.kind === 'USER' ? (
            <div
              key={m.id}
              className={[s.msg, m.mine ? s.msgMine : '', m.internal ? s.internal : '']
                .filter(Boolean)
                .join(' ')}
            >
              <span className={s.msgAuthor}>
                {m.mine ? 'Tú' : (m.author ?? 'Alguien')}
                {m.authorCircle && !m.mine ? (
                  <span className={`${s[`circle${m.authorCircle}`]}`}>
                    · {CIRCLE_LABEL[m.authorCircle]}
                  </span>
                ) : null}
                {m.internal ? <span className={s.circleCUENTA}>· Nota interna</span> : null}
                <span>· {time(m.createdAt)}</span>
              </span>
              <p className={s.bubble}>{m.body}</p>
            </div>
          ) : (
            <p key={m.id} className={s.system}>
              {m.kind === 'AI' ? '✦ ' : ''}
              {m.body} · {time(m.createdAt)}
            </p>
          )
        )}
        <div ref={end} />
      </div>

      {error ? <p className={s.alert}>{error}</p> : null}

      {me.canPost ? (
        <div className={s.composer}>
          <div className={s.composerRow}>
            <textarea
              ref={area}
              className={internal ? `${s.textarea} ${s.textareaInternal}` : s.textarea}
              rows={1}
              value={text}
              maxLength={4000}
              aria-label={internal ? 'Nota interna' : 'Respuesta'}
              placeholder={internal ? 'Nota interna' : 'Escribe una respuesta'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
              }}
            />
            <button
              type="button"
              className={s.send}
              aria-label="Enviar"
              disabled={busy || !text.trim()}
              onClick={() => void send()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M5 12h13M13 6l6 6-6 6"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  fill="none"
                />
              </svg>
            </button>
          </div>
          {me.canPostInternal ? (
            <label className={s.toggle}>
              <input
                type="checkbox"
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              Nota interna
            </label>
          ) : null}
        </div>
      ) : (
        <p className={s.readonly}>Solo lectura</p>
      )}
      {me.canSetStatus && !me.canManage ? (
        <div className={s.composer} style={{ borderTop: 0, paddingTop: 0 }}>
          <button
            type="button"
            className={s.btnQuiet}
            disabled={busy}
            onClick={() =>
              void act(() =>
                salas.update(token, threadId, {
                  status: thread.status === 'RESUELTO' ? 'ABIERTO' : 'RESUELTO',
                })
              )
            }
          >
            {thread.status === 'RESUELTO' ? 'Reabrir' : 'Marcar resuelto'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
