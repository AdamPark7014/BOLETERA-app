'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { V4Button, V4Card, V4Icon, V4Segmented, V4State, V4Tag } from '@boletera/ui';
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
} from '@/components/salas/api';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Cifra, Cifras, Dialogo, Esqueleto, irAlListado, panel } from '../../_listas/Panel';
import { avancePasos, hilosDe, tonoDeHilo, type VistaHilos } from './salas';
import s from './salas.module.scss';

const FECHA = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Mexico_City',
});

const A_QUIEN: Record<Share, string> = {
  EQUIPO: 'Black Ticket',
  CLIENTE: 'Equipo y cliente',
  CAMPO: 'Equipo y sucursales',
  TODOS: 'Cliente y sucursales',
};

function mensaje(causa: unknown, respaldo: string): string {
  return causa instanceof ApiError ? causa.userMessage : respaldo;
}

export function SalaPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  const { eventId } = useParams<{ eventId: string }>();
  const params = useSearchParams();
  const {
    datos: sala,
    error,
    cargando,
    reintentar,
  } = useCarga<Room>(sesion, true, (token) => salas.room(token, eventId), [eventId]);
  const [vista, setVista] = useState<VistaHilos>('abiertos');

  function verHilos(cual: VistaHilos) {
    setVista(cual);
    requestAnimationFrame(() => irAlListado('hilos-sala'));
  }

  // La sala se refresca sola cada 20 s con la pestaña a la vista.
  useEffect(() => {
    const id = window.setInterval(
      () => document.visibilityState === 'visible' && reintentar(),
      20_000
    );
    return () => window.clearInterval(id);
  }, [reintentar]);

  const externo = sala?.me.circle === 'CLIENTE' || sala?.me.circle === 'CAMPO';

  return (
    <Pantalla
      etiqueta="Sala del evento"
      titulo="Sala del evento"
      sesion={sesion}
      permiso
      error={sala ? null : error}
      cargando={cargando && !sala}
      onReintentar={reintentar}
    >
      {sala && sesion.token ? (
        <div className={panel.pila}>
          <header className={s.encabezado}>
            <Link href={externo ? '/lo-tuyo' : '/clientes'} className={s.volver}>
              <V4Icon name="caret-left" size={16} />
              {externo ? 'Lo tuyo' : 'Salas y accesos'}
            </Link>
            <h1>{sala.event.title}</h1>
            <p>
              {sala.event.startsAt
                ? FECHA.format(new Date(sala.event.startsAt)).replace(/\./g, '')
                : 'Sin fecha'}
              {sala.event.venue ? ` · ${sala.event.venue}` : ''}
            </p>
          </header>

          <Cifras columnas={4} etiqueta="Resumen de la sala">
            <Cifra
              etiqueta="Abiertos"
              valor={sala.brief.open}
              onAbrir={() => verHilos('abiertos')}
            />
            <Cifra
              etiqueta="Te toca"
              valor={sala.brief.waitingOnYou}
              aviso={sala.brief.waitingOnYou > 0}
              onAbrir={() => verHilos('abiertos')}
            />
            <Cifra
              etiqueta="Urgentes"
              valor={sala.brief.urgent}
              aviso={sala.brief.urgent > 0}
              onAbrir={() => verHilos('abiertos')}
            />
            <Cifra
              etiqueta="Resueltos"
              valor={sala.brief.resolved}
              onAbrir={() => verHilos('resueltos')}
            />
          </Cifras>

          <Hilos
            token={sesion.token}
            eventId={eventId}
            sala={sala}
            vista={vista}
            onVista={setVista}
            hiloInicial={params.get('hilo')}
            onCambio={reintentar}
          />
        </div>
      ) : null}
    </Pantalla>
  );
}

/** Los hilos de un evento sin el marco de la pantalla: para el portal del promotor, que ya dice de qué evento son. */
export function SalaHilos({ token, eventId }: { token: string; eventId: string }) {
  const [sala, setSala] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [vista, setVista] = useState<VistaHilos>('abiertos');

  const cargar = useCallback(() => {
    salas
      .room(token, eventId)
      .then((r) => {
        setSala(r);
        setError('');
      })
      .catch((causa) => setError(mensaje(causa, 'No pudimos abrir la sala.')));
  }, [token, eventId]);

  useEffect(() => {
    cargar();
    const id = window.setInterval(() => document.visibilityState === 'visible' && cargar(), 20_000);
    return () => window.clearInterval(id);
  }, [cargar]);

  if (!sala) {
    return error ? (
      <div className={panel.pila}>
        <Aviso tono="malo">{error}</Aviso>
        <V4Button variant="secondary" onClick={cargar}>
          Reintentar
        </V4Button>
      </div>
    ) : (
      <Esqueleto etiqueta="Cargando la sala" filas={4} />
    );
  }
  return (
    <Hilos
      token={token}
      eventId={eventId}
      sala={sala}
      vista={vista}
      onVista={setVista}
      onCambio={cargar}
    />
  );
}

function Hilos({
  token,
  eventId,
  sala,
  vista,
  onVista,
  hiloInicial = null,
  onCambio,
}: {
  token: string;
  eventId: string;
  sala: Room;
  vista: VistaHilos;
  onVista: (v: VistaHilos) => void;
  hiloInicial?: string | null;
  onCambio: () => void;
}) {
  const [elegido, setElegido] = useState<string | null>(hiloInicial);
  const [creando, setCreando] = useState(false);
  const hilos = useMemo(() => hilosDe(sala.threads, vista), [sala, vista]);

  return (
    <>
      <V4Card id="hilos-sala" className={s.sala2} data-hilo={elegido ? 'si' : 'no'}>
        <section className={s.lista} aria-label="Hilos">
          <div className={s.listaCabeza}>
            <V4Segmented
              label="Filtrar hilos"
              value={vista}
              options={[
                {
                  value: 'abiertos',
                  label: sala.brief.open ? `Abiertos · ${sala.brief.open}` : 'Abiertos',
                },
                { value: 'resueltos', label: 'Resueltos' },
              ]}
              onChange={(v) => onVista(v as VistaHilos)}
            />
            {sala.me.canStartThreads ? (
              <V4Button variant="secondary" onClick={() => setCreando(true)}>
                <V4Icon name="plus" size={18} />
                Nuevo hilo
              </V4Button>
            ) : null}
          </div>
          {hilos.length === 0 ? (
            <V4State
              icon="check-circle"
              title={vista === 'abiertos' ? 'Todo al día' : 'Sin hilos resueltos'}
            >
              {vista === 'abiertos'
                ? 'No hay conversaciones abiertas en esta sala.'
                : 'Los hilos que se cierren aparecen aquí.'}
            </V4State>
          ) : (
            <ul className={s.hilos}>
              {hilos.map((t) => (
                <li key={t.id}>
                  <FilaHilo hilo={t} activo={t.id === elegido} onElegir={() => setElegido(t.id)} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {elegido ? (
          <PanelHilo
            key={elegido}
            token={token}
            hiloId={elegido}
            onVolver={() => setElegido(null)}
            onCambio={onCambio}
          />
        ) : (
          <section className={s.hilo} data-vacio="si" aria-label="Hilo">
            <V4State icon="info" title="Elige un hilo">
              Aquí se lee la conversación y se responde.
            </V4State>
          </section>
        )}
      </V4Card>

      <NuevoHilo
        abierto={creando}
        token={token}
        eventId={eventId}
        opciones={sala.me.shareChoices}
        onCerrar={() => setCreando(false)}
        onCreado={(t) => {
          setCreando(false);
          onVista('abiertos');
          setElegido(t.id);
          onCambio();
        }}
      />
    </>
  );
}

function FilaHilo({
  hilo: t,
  activo,
  onElegir,
}: {
  hilo: ThreadCard;
  activo: boolean;
  onElegir: () => void;
}) {
  return (
    <button
      type="button"
      className={s.fila}
      aria-current={activo ? 'true' : undefined}
      onClick={onElegir}
    >
      <span className={s.punto} data-tono={tonoDeHilo(t)} aria-hidden="true" />
      <strong>{t.title}</strong>
      <span className={s.hace}>{ago(t.lastMessageAt)}</span>
      <span className={s.etiquetas}>
        {t.waitingOnYou ? <V4Tag tone="dark">Te toca</V4Tag> : null}
        <V4Tag tone="neutral">
          {t.mine ? 'Tú' : (t.createdBy ?? CIRCLE_LABEL[t.creatorCircle])}
        </V4Tag>
        {t.share ? <V4Tag tone="neutral">{SHARE_LABEL[t.share]}</V4Tag> : null}
        {t.private && !t.share ? <V4Tag tone="neutral">Privado</V4Tag> : null}
        {t.priority === 'URGENTE' || t.priority === 'ALTA' ? (
          <V4Tag tone={t.priority === 'URGENTE' ? 'bad' : 'warn'}>
            {PRIORITY_LABEL[t.priority]}
          </V4Tag>
        ) : null}
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ un hilo

function PanelHilo({
  token,
  hiloId,
  onVolver,
  onCambio,
}: {
  token: string;
  hiloId: string;
  onVolver: () => void;
  onCambio: () => void;
}) {
  const [hilo, setHilo] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [texto, setTexto] = useState('');
  const [interna, setInterna] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [resumiendo, setResumiendo] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const cargar = useCallback(() => {
    salas
      .thread(token, hiloId)
      .then((t) => {
        setHilo(t);
        setError('');
      })
      .catch((causa) => setError(mensaje(causa, 'No pudimos abrir el hilo.')));
  }, [token, hiloId]);

  useEffect(() => {
    cargar();
    const id = window.setInterval(() => document.visibilityState === 'visible' && cargar(), 12_000);
    return () => window.clearInterval(id);
  }, [cargar]);

  const cuantos = hilo?.messages.length ?? 0;
  useEffect(() => {
    // Solo se desplaza la conversación, nunca la página.
    const caja = fin.current?.parentElement;
    if (caja && caja.scrollHeight > caja.clientHeight) caja.scrollTop = caja.scrollHeight;
  }, [cuantos]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [texto]);

  async function hacer(accion: () => Promise<Thread>) {
    setOcupado(true);
    setError('');
    try {
      setHilo(await accion());
      onCambio();
    } catch (causa) {
      setError(mensaje(causa, 'No se guardó.'));
    } finally {
      setOcupado(false);
    }
  }

  async function enviar() {
    const cuerpo = texto.trim();
    if (!cuerpo || ocupado) return;
    await hacer(async () => {
      const t = await salas.post(token, hiloId, { body: cuerpo, internal: interna });
      setTexto('');
      setInterna(false);
      return t;
    });
  }

  async function resumir() {
    setResumiendo(true);
    try {
      await salas.summarize(token, hiloId);
      cargar();
    } catch (causa) {
      setError(mensaje(causa, 'No se pudo resumir.'));
    } finally {
      setResumiendo(false);
    }
  }

  if (!hilo) {
    return (
      <section className={s.hilo} aria-busy={!error} aria-label="Hilo">
        <div className={s.hiloCabeza}>
          <button
            type="button"
            className={s.atras}
            aria-label="Volver a los hilos"
            onClick={onVolver}
          >
            <V4Icon name="caret-left" size={18} />
          </button>
          {error ? <Aviso tono="malo">{error}</Aviso> : <span className={s.cargando} />}
        </div>
      </section>
    );
  }

  const yo = hilo.me;
  const avance = hilo.protocol ? avancePasos(hilo.protocol.steps) : null;
  return (
    <section className={s.hilo} aria-label={hilo.title}>
      <header className={s.hiloCabeza}>
        <button
          type="button"
          className={s.atras}
          aria-label="Volver a los hilos"
          onClick={onVolver}
        >
          <V4Icon name="caret-left" size={18} />
        </button>
        <div className={s.hiloTitulo}>
          <h2>{hilo.title}</h2>
          <span className={s.etiquetas}>
            <V4Tag tone={hilo.status === 'RESUELTO' ? 'neutral' : 'ok'}>
              {STATUS_LABEL[hilo.status]}
            </V4Tag>
            {hilo.priority !== 'NORMAL' ? (
              <V4Tag
                tone={
                  hilo.priority === 'URGENTE'
                    ? 'bad'
                    : hilo.priority === 'ALTA'
                      ? 'warn'
                      : 'neutral'
                }
              >
                {PRIORITY_LABEL[hilo.priority]}
              </V4Tag>
            ) : null}
            <V4Tag tone="neutral">{TOPIC_LABEL[hilo.topic]}</V4Tag>
            {hilo.share ? <V4Tag tone="neutral">{SHARE_LABEL[hilo.share]}</V4Tag> : null}
            {hilo.private && !hilo.share ? <V4Tag tone="neutral">Privado</V4Tag> : null}
            {hilo.assignee ? <V4Tag tone="gold">{hilo.assignee}</V4Tag> : null}
          </span>
        </div>
        {yo.canManage ? (
          <details className={s.gestionar}>
            <summary>Gestionar</summary>
            <div className={s.controles}>
              <label className={panel.campo}>
                <span>Estado</span>
                <select
                  value={hilo.status}
                  disabled={ocupado}
                  onChange={(e) =>
                    void hacer(() =>
                      salas.update(token, hiloId, { status: e.target.value as Status })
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
              <label className={panel.campo}>
                <span>Lo ven</span>
                <select
                  value={hilo.share ?? ''}
                  disabled={ocupado}
                  onChange={(e) =>
                    void hacer(() => salas.update(token, hiloId, { share: e.target.value }))
                  }
                >
                  {hilo.share == null ? <option value="">Privado</option> : null}
                  {(Object.keys(SHARE_LABEL) as Share[]).map((k) => (
                    <option key={k} value={k}>
                      {SHARE_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={panel.campo}>
                <span>Responsable</span>
                <select
                  value={hilo.assigneeId ?? ''}
                  disabled={ocupado}
                  onChange={(e) =>
                    void hacer(() =>
                      salas.update(token, hiloId, { assigneeId: e.target.value || null })
                    )
                  }
                >
                  <option value="">Sin responsable</option>
                  {hilo.assignable.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={panel.campo}>
                <span>Prioridad</span>
                <select
                  value={hilo.priority}
                  disabled={ocupado}
                  onChange={(e) =>
                    void hacer(() => salas.update(token, hiloId, { priority: e.target.value }))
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

      <div className={s.conversacion}>
        {hilo.aiSummary || yo.canManage ? (
          <div className={s.resumen}>
            <div className={s.resumenCabeza}>
              <span>
                <V4Icon name="sparkle" size={16} />
                Resumen
              </span>
              {yo.canManage ? (
                <button
                  type="button"
                  className={panel.accionTexto}
                  disabled={resumiendo}
                  onClick={() => void resumir()}
                >
                  {resumiendo ? 'Resumiendo' : hilo.aiSummary ? 'Actualizar' : 'Resumir'}
                </button>
              ) : null}
            </div>
            {resumiendo && !hilo.aiSummary ? (
              <span className={s.cargando} />
            ) : hilo.aiSummary ? (
              <p>{hilo.aiSummary}</p>
            ) : null}
          </div>
        ) : null}

        {hilo.protocol && avance ? (
          <div className={s.protocolo}>
            <div className={s.protocoloCabeza}>
              <strong>{hilo.protocol.title}</strong>
              <span>
                {avance.hechos}/{avance.total}
              </span>
            </div>
            <span className={s.barra} aria-hidden="true">
              <i style={{ width: `${avance.porcentaje}%` }} />
            </span>
            {hilo.protocol.steps.map((paso) => (
              <button
                key={paso.key}
                type="button"
                className={s.paso}
                aria-pressed={paso.done}
                disabled={!yo.canManage || ocupado}
                onClick={() => void hacer(() => salas.step(token, hiloId, paso.key, !paso.done))}
              >
                <span className={s.casilla} aria-hidden="true">
                  {paso.done ? <V4Icon name="check" size={14} /> : null}
                </span>
                {paso.label}
              </button>
            ))}
          </div>
        ) : null}

        {hilo.messages.map((m) =>
          m.kind === 'USER' ? (
            <div
              key={m.id}
              className={s.mensaje}
              data-mio={m.mine ? 'si' : undefined}
              data-interna={m.internal ? 'si' : undefined}
            >
              <span className={s.autor}>
                <b>{m.mine ? 'Tú' : (m.author ?? 'Alguien')}</b>
                {m.authorCircle && !m.mine ? ` · ${CIRCLE_LABEL[m.authorCircle]}` : ''}
                {m.internal ? ' · Nota interna' : ''} · {time(m.createdAt)}
              </span>
              <p>{m.body}</p>
            </div>
          ) : (
            <p key={m.id} className={s.sistema}>
              {m.kind === 'AI' ? '✦ ' : ''}
              {m.body} · {time(m.createdAt)}
            </p>
          )
        )}
        <div ref={fin} />
      </div>

      {error ? (
        <div className={s.pieAviso}>
          <Aviso tono="malo">{error}</Aviso>
        </div>
      ) : null}

      {yo.canPost ? (
        <div className={s.responder}>
          <div className={s.responderFila}>
            <textarea
              ref={area}
              rows={1}
              value={texto}
              maxLength={4000}
              data-interna={interna ? 'si' : undefined}
              aria-label={interna ? 'Nota interna' : 'Respuesta'}
              placeholder={interna ? 'Nota interna' : 'Escribe una respuesta'}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void enviar();
              }}
            />
            <V4Button
              variant="primary"
              iconOnly
              aria-label="Enviar"
              disabled={ocupado || !texto.trim()}
              onClick={() => void enviar()}
            >
              <V4Icon name="arrow-right" size={18} />
            </V4Button>
          </div>
          {yo.canPostInternal ? (
            <label className={s.casillaTexto}>
              <input
                type="checkbox"
                checked={interna}
                onChange={(e) => setInterna(e.target.checked)}
              />
              Nota interna
            </label>
          ) : null}
        </div>
      ) : (
        <p className={s.soloLectura}>Solo lectura</p>
      )}
      {yo.canSetStatus && !yo.canManage ? (
        <div className={s.responder}>
          <V4Button
            variant="secondary"
            disabled={ocupado}
            onClick={() =>
              void hacer(() =>
                salas.update(token, hiloId, {
                  status: hilo.status === 'RESUELTO' ? 'ABIERTO' : 'RESUELTO',
                })
              )
            }
          >
            {hilo.status === 'RESUELTO' ? 'Reabrir' : 'Marcar resuelto'}
          </V4Button>
        </div>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ hilo nuevo

function NuevoHilo({
  abierto,
  token,
  eventId,
  opciones,
  onCerrar,
  onCreado,
}: {
  abierto: boolean;
  token: string;
  eventId: string;
  opciones: Share[];
  onCerrar: () => void;
  onCreado: (t: Thread) => void;
}) {
  const [cuerpo, setCuerpo] = useState('');
  const [quien, setQuien] = useState<Share>('EQUIPO');
  const [responder, setResponder] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const equipo = opciones.length > 0;

  async function enviar() {
    if (cuerpo.trim().length < 2 || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const t = await salas.open(token, eventId, {
        body: cuerpo.trim(),
        ...(equipo ? { share: quien, allowReplies: responder } : {}),
      });
      setCuerpo('');
      onCreado(t);
    } catch (causa) {
      setError(mensaje(causa, 'No se abrió el hilo.'));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      ocupado={ocupado}
      titulo="Nuevo hilo"
      descripcion="Abre una conversación en la sala de este evento."
      onCerrar={onCerrar}
      pie={
        <>
          <V4Button variant="ghost" onClick={onCerrar} disabled={ocupado}>
            Cancelar
          </V4Button>
          <V4Button
            variant="primary"
            disabled={ocupado || cuerpo.trim().length < 2}
            onClick={() => void enviar()}
          >
            {ocupado ? 'Enviando' : 'Abrir hilo'}
          </V4Button>
        </>
      }
    >
      <div className={s.formulario}>
        <label className={panel.campo}>
          <span>Mensaje</span>
          <textarea
            rows={5}
            value={cuerpo}
            autoFocus
            maxLength={4000}
            placeholder="¿Qué pasa?"
            onChange={(e) => setCuerpo(e.target.value)}
          />
        </label>
        {equipo ? (
          <>
            <fieldset className={s.grupo}>
              <legend>Lo ven</legend>
              <span className={s.opciones}>
                {opciones.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={s.opcion}
                    aria-pressed={quien === c}
                    onClick={() => setQuien(c)}
                  >
                    <strong>{SHARE_LABEL[c]}</strong>
                    <span>{A_QUIEN[c]}</span>
                  </button>
                ))}
              </span>
            </fieldset>
            {quien !== 'EQUIPO' ? (
              <label className={s.casillaTexto}>
                <input
                  type="checkbox"
                  checked={responder}
                  onChange={(e) => setResponder(e.target.checked)}
                />
                Pueden responder
              </label>
            ) : null}
          </>
        ) : null}
        {error ? <Aviso tono="malo">{error}</Aviso> : null}
      </div>
    </Dialogo>
  );
}
