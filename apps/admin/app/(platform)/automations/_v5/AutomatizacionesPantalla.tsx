'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { V4Button, V4Card, V4Icon, V4State, V4Tag } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Dialogo, Tarjeta, panel } from '../../_listas/Panel';
import {
  fetchAutomations,
  retryFailedNotifications,
  type AutomationsOverview,
  type JobView,
  type RetryResult,
} from '../api';
import {
  RUN_META,
  STATUS_META,
  automationHealth,
  checkTitle,
  clockTime,
  dayAndTime,
  failedNotices,
  formatCount,
  formatCountOrDash,
  intervalLabel,
  jobTitle,
  reconciliationCounts,
  relativeTime,
  sortJobs,
  type Tone,
} from '../format';
import s from './automatizaciones.module.scss';

/** Quién entra: el ADMIN de una organización y la plataforma. El resto ve «sin acceso». */
const ROLES = ['ADMIN', 'SUPER_ADMIN'];
/** La pantalla se refresca sola: lo que importa es verlo antes de que alguien pregunte. */
const REFRESCO_MS = 30_000;

const TONO: Record<Tone, 'ok' | 'warn' | 'bad' | 'neutral'> = {
  ok: 'ok',
  warn: 'warn',
  danger: 'bad',
  quiet: 'neutral',
};

export function AutomatizacionesPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function useAhora(cadaMs: number): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), cadaMs);
    return () => clearInterval(id);
  }, [cadaMs]);
  return ahora;
}

function Cuerpo() {
  const original = useSession();
  // La plataforma (SUPER_ADMIN) no necesita organización para ver sus procesos.
  const sesion = (
    original.status === 'no-org' && original.role === 'SUPER_ADMIN'
      ? { ...original, status: 'ready' }
      : original
  ) as typeof original;
  const permiso = sesion.role != null && ROLES.includes(sesion.role);
  const { datos, error, cargando, reintentar } = useCarga<AutomationsOverview>(
    sesion,
    permiso,
    (token) => fetchAutomations(token)
  );
  const ahora = useAhora(5_000);
  const [abierto, setAbierto] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') reintentar();
    }, REFRESCO_MS);
    return () => clearInterval(id);
  }, [reintentar]);

  const procesos = useMemo(() => (datos ? sortJobs(datos.jobs) : []), [datos]);
  const hallazgos = useMemo(() => {
    if (!datos) return {} as Record<string, { label: string; tone: Tone } | undefined>;
    const rec = reconciliationCounts(datos.reconciliation);
    const fallidos = failedNotices(datos.notifications);
    return {
      'reconciliation-checks':
        rec.errors + rec.warns > 0
          ? {
              label: `${formatCount(rec.errors + rec.warns)} por revisar`,
              tone: rec.errors > 0 ? ('danger' as const) : ('warn' as const),
            }
          : undefined,
      'drain-notification-outbox':
        fallidos > 0
          ? { label: `${formatCount(fallidos)} sin entregar`, tone: 'warn' as const }
          : undefined,
    } as Record<string, { label: string; tone: Tone } | undefined>;
  }, [datos]);

  const sinCorridas =
    datos != null && (datos.summary.total === 0 || datos.summary.never === datos.summary.total);
  const salud = datos ? automationHealth(datos) : null;
  const proceso = abierto ? (procesos.find((j) => j.name === abierto) ?? null) : null;

  return (
    <Pantalla
      etiqueta="Automatizaciones"
      titulo="Automatizaciones"
      sesion={sesion}
      permiso={permiso}
      error={datos ? null : error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos && salud ? (
        <div className={panel.pila}>
          <ListaCabecera titulo="Automatizaciones" />

          {error ? (
            <Aviso tono="atencion">
              No se pudo actualizar; esto es lo último que se recibió.{' '}
              <button type="button" className={panel.accionTexto} onClick={reintentar}>
                Reintentar
              </button>
            </Aviso>
          ) : null}

          {sinCorridas ? (
            <V4Card>
              <V4State
                icon="clock"
                title="El worker aún no ha corrido"
                action={
                  <V4Button variant="secondary" onClick={reintentar} disabled={cargando}>
                    {cargando ? 'Revisando' : 'Revisar de nuevo'}
                  </V4Button>
                }
              >
                Los procesos aparecen aquí en cuanto el worker termina su primera pasada, que es
                cada 30 segundos.
              </V4State>
            </V4Card>
          ) : (
            <>
              <Banda
                datos={datos}
                salud={salud}
                ahora={ahora}
                cargando={cargando}
                onActualizar={reintentar}
              />
              <Tarjeta
                titulo="Procesos"
                nota="Toca uno para ver sus últimas corridas."
                plana
                etiqueta="Procesos automáticos del sistema"
              >
                <TablaProcesos
                  procesos={procesos}
                  ahora={ahora}
                  detalle={datos.detailVisible}
                  hallazgos={hallazgos}
                  onAbrir={setAbierto}
                />
              </Tarjeta>
            </>
          )}

          <div className={panel.dos}>
            <Avisos
              token={sesion.token ?? ''}
              notificaciones={datos.notifications}
              onReintentado={reintentar}
            />
            {datos.reconciliation ? (
              <Conciliacion datos={datos.reconciliation} ahora={ahora} />
            ) : null}
          </div>
        </div>
      ) : null}

      <DetalleProceso
        proceso={proceso}
        ahora={ahora}
        detalle={datos?.detailVisible ?? false}
        onCerrar={() => setAbierto(null)}
      />
    </Pantalla>
  );
}

// ------------------------------------------------------------------ banda de salud

function Banda({
  datos,
  salud,
  ahora,
  cargando,
  onActualizar,
}: {
  datos: AutomationsOverview;
  salud: ReturnType<typeof automationHealth>;
  ahora: number;
  cargando: boolean;
  onActualizar: () => void;
}) {
  const rec = reconciliationCounts(datos.reconciliation);
  const hayConciliacion = rec.errors + rec.warns > 0;
  const haySinEntregar = failedNotices(datos.notifications) > 0;
  const lineas = salud.detail.split('\n').filter(Boolean);
  const puntos = lineas.filter((l) => l.startsWith('• ')).map((l) => l.slice(2));
  const notas = lineas.filter((l) => !l.startsWith('• '));
  return (
    <section className={s.banda} data-tono={salud.tone} role="status" aria-label="Estado general">
      <span className={s.icono} aria-hidden="true">
        <V4Icon name={salud.tone === 'ok' ? 'check-circle' : 'warning'} size={28} />
      </span>
      <div className={s.principal}>
        <h2>{salud.title}</h2>
        {puntos.length > 0 ? (
          <ul>
            {puntos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        {notas.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
      <div className={s.lado}>
        <span>Actualizado {relativeTime(datos.generatedAt, ahora)}</span>
        {hayConciliacion ? (
          <V4Button variant="primary" as={Link} href="/dinero/conciliacion">
            Revisar conciliación
          </V4Button>
        ) : haySinEntregar ? (
          <V4Button variant="primary" as={Link} href="#avisos">
            Ver aviso sin entregar
          </V4Button>
        ) : (
          <V4Button variant="secondary" onClick={onActualizar} disabled={cargando}>
            {cargando ? 'Actualizando' : 'Actualizar'}
          </V4Button>
        )}
        {hayConciliacion && haySinEntregar ? (
          <a className={panel.accionTexto} href="#avisos">
            Ver aviso sin entregar
          </a>
        ) : null}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ procesos

function TablaProcesos({
  procesos,
  ahora,
  detalle,
  hallazgos,
  onAbrir,
}: {
  procesos: JobView[];
  ahora: number;
  detalle: boolean;
  hallazgos: Record<string, { label: string; tone: Tone } | undefined>;
  onAbrir: (nombre: string) => void;
}) {
  return (
    <table className={panel.tabla}>
      <thead>
        <tr>
          <th scope="col">Proceso</th>
          <th scope="col">Estado</th>
          <th scope="col">Frecuencia</th>
          <th scope="col" className={panel.num} title="Cuántos elementos atendió la última corrida">
            Procesó
          </th>
          <th
            scope="col"
            className={panel.num}
            title="Corridas que fallaron en las últimas 24 horas"
          >
            Fallas 24 h
          </th>
        </tr>
      </thead>
      <tbody>
        {procesos.map((j) => {
          const hallazgo = j.status === 'ok' ? hallazgos[j.name] : undefined;
          // «Al día» en verde junto a «2 fallas» en rojo se contradecía: si falló hoy y la última corrida ya salió
          // bien, dice «Se recuperó» en ámbar.
          const meta =
            hallazgo ??
            (j.status === 'ok' && j.failures24h > 0
              ? { label: 'Se recuperó', tone: 'warn' as Tone }
              : STATUS_META[j.status]);
          return (
            <tr key={j.name} className={s.fila} onClick={() => onAbrir(j.name)}>
              <td>
                <button
                  type="button"
                  className={s.nombreProceso}
                  aria-haspopup="dialog"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAbrir(j.name);
                  }}
                >
                  <strong>{jobTitle(j.name)}</strong>
                  <span>{j.lastRunAt ? relativeTime(j.lastRunAt, ahora) : 'Sin corridas'}</span>
                </button>
              </td>
              <td>
                <div className={s.celdaEstado}>
                  <V4Tag tone={TONO[meta.tone]}>{meta.label}</V4Tag>
                  {j.failures24h > 0 ? (
                    <span className={s.fallas}>
                      {formatCount(j.failures24h)} {j.failures24h === 1 ? 'falla' : 'fallas'}
                    </span>
                  ) : null}
                </div>
              </td>
              <td className={panel.suave} data-etiqueta="Frecuencia">
                {intervalLabel(j.intervalSeconds)}
              </td>
              <td className={`${panel.num} ${panel.fuerte}`} data-etiqueta="Procesó">
                {detalle && j.lastProcessed ? (
                  formatCount(j.lastProcessed)
                ) : (
                  <span className={s.cero}>{detalle ? '0' : '—'}</span>
                )}
              </td>
              <td className={`${panel.num} ${s.celdaFallas}`} data-etiqueta="Fallas 24 h">
                {j.failures24h > 0 ? (
                  <span className={panel.negativo}>{formatCount(j.failures24h)}</span>
                ) : (
                  <span className={s.cero}>0</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DetalleProceso({
  proceso,
  ahora,
  detalle,
  onCerrar,
}: {
  proceso: JobView | null;
  ahora: number;
  detalle: boolean;
  onCerrar: () => void;
}) {
  // Se recuerda el último para que el diálogo no se vacíe mientras se cierra.
  const [ultimo, setUltimo] = useState<JobView | null>(null);
  useEffect(() => {
    if (proceso) setUltimo(proceso);
  }, [proceso]);
  const j = proceso ?? ultimo;
  const estado = j ? STATUS_META[j.status] : null;
  return (
    <Dialogo
      abierto={proceso !== null}
      titulo={j ? jobTitle(j.name) : 'Proceso'}
      descripcion={j?.description}
      onCerrar={onCerrar}
      pie={
        <V4Button variant="secondary" onClick={onCerrar}>
          Cerrar
        </V4Button>
      }
    >
      {j && estado ? (
        <div className={s.detalle}>
          <V4Tag tone={TONO[estado.tone]}>{estado.label}</V4Tag>
          <dl className={s.datos}>
            <dt>Frecuencia</dt>
            <dd>{intervalLabel(j.intervalSeconds)}</dd>
            <dt>Última corrida</dt>
            <dd>
              {j.lastRunAt
                ? `${relativeTime(j.lastRunAt, ahora)} · ${dayAndTime(j.lastRunAt)}`
                : 'Nunca'}
            </dd>
            <dt>Último resultado correcto</dt>
            <dd>{j.lastOkAt ? relativeTime(j.lastOkAt, ahora) : 'Nunca'}</dd>
            <dt>Última falla</dt>
            <dd>{j.lastErrorAt ? relativeTime(j.lastErrorAt, ahora) : 'Ninguna'}</dd>
            <dt>Corridas</dt>
            <dd>{formatCount(j.runs)}</dd>
            <dt>Fallas</dt>
            <dd>
              {formatCount(j.failures)} en total · {formatCount(j.failures24h)} en 24 h
            </dd>
          </dl>
          {detalle ? (
            <>
              {j.lastError ? (
                <>
                  <h3>Último error</h3>
                  <p className={s.error}>{j.lastError}</p>
                </>
              ) : null}
              <h3>Últimas corridas</h3>
              {j.recentRuns.length === 0 ? (
                <p className={s.nota}>
                  Sin corridas registradas. Un proceso solo deja registro cuando procesa algo o
                  falla.
                </p>
              ) : (
                <ol className={s.corridas}>
                  {j.recentRuns.map((c) => {
                    const meta = RUN_META[c.status];
                    return (
                      <li key={c.id}>
                        <span className={s.hora}>{clockTime(c.startedAt)}</span>
                        <V4Tag tone={TONO[meta.tone]}>{meta.label}</V4Tag>
                        <span className={panel.num}>{formatCount(c.processed)}</span>
                        {c.message ? <span className={s.mensaje}>{c.message}</span> : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          ) : (
            <p className={s.nota}>
              El detalle de cada corrida muestra cifras de toda la plataforma, por eso solo lo ve el
              equipo de la plataforma.
            </p>
          )}
        </div>
      ) : null}
    </Dialogo>
  );
}

// ------------------------------------------------------------------ avisos a compradores

type Fase =
  | { tipo: 'reposo' }
  | { tipo: 'confirmar' }
  | { tipo: 'ocupado' }
  | { tipo: 'listo'; tono: 'ok' | 'atencion'; mensaje: string };

function mensajeDeReintento(r: RetryResult): { tono: 'ok' | 'atencion'; mensaje: string } {
  const total = r.requeuedOutbox + r.retriedJobs;
  const partes: string[] = [];
  if (r.requeuedOutbox) {
    partes.push(
      `${formatCount(r.requeuedOutbox)} ${r.requeuedOutbox === 1 ? 'aviso del buzón' : 'avisos del buzón'}`
    );
  }
  if (r.retriedJobs) {
    partes.push(
      `${formatCount(r.retriedJobs)} ${r.retriedJobs === 1 ? 'aviso de la cola' : 'avisos de la cola'}`
    );
  }
  const cabeza = total
    ? `Se volvieron a intentar ${partes.join(' y ')}.`
    : 'No había avisos fallidos que reintentar.';
  return r.queueAvailable
    ? { tono: 'ok', mensaje: cabeza }
    : {
        tono: 'atencion',
        mensaje: `${cabeza} La cola de avisos no respondió: los de la cola se pueden reintentar más tarde.`,
      };
}

function Fila({
  titulo,
  meta,
  valor,
  tono,
}: {
  titulo: string;
  meta: ReactNode;
  valor: ReactNode;
  tono?: 'warn' | 'bad';
}) {
  return (
    <li className={s.dato}>
      <div>
        <strong>{titulo}</strong>
        <span>{meta}</span>
      </div>
      <b data-tono={tono}>{valor}</b>
    </li>
  );
}

function Avisos({
  token,
  notificaciones,
  onReintentado,
}: {
  token: string;
  notificaciones: AutomationsOverview['notifications'];
  onReintentado: () => void;
}) {
  const { queue, outbox, scope } = notificaciones;
  const [fase, setFase] = useState<Fase>({ tipo: 'reposo' });
  const fallidos = outbox.failed + (queue?.available ? queue.failed : 0);
  const ocupado = fase.tipo === 'ocupado';

  async function reintentar() {
    setFase({ tipo: 'ocupado' });
    try {
      const r = await retryFailedNotifications(token);
      setFase({ tipo: 'listo', ...mensajeDeReintento(r) });
      onReintentado();
    } catch (causa) {
      setFase({
        tipo: 'listo',
        tono: 'atencion',
        mensaje:
          causa instanceof ApiError
            ? causa.userMessage
            : 'No se pudo reintentar. Revisa la conexión.',
      });
    }
  }

  const cifra = (n: number) => formatCountOrDash(n);
  return (
    <>
      <Tarjeta
        id="avisos"
        titulo="Avisos a compradores"
        nota={
          scope === 'organization'
            ? 'Solo los avisos de tu organización.'
            : 'Confirmaciones, pagos pendientes, reembolsos y recordatorios.'
        }
        plana
      >
        <ul className={s.datosLista}>
          {queue ? (
            queue.available ? (
              <>
                <Fila
                  titulo="En cola"
                  meta="Esperando salir o programados."
                  valor={cifra(queue.waiting + queue.active + queue.delayed)}
                />
                <Fila
                  titulo="Enviados"
                  meta="Historial reciente de la cola."
                  valor={cifra(queue.completed)}
                />
                <Fila
                  titulo="Fallidos en la cola"
                  meta="Agotaron sus intentos de envío."
                  valor={cifra(queue.failed)}
                  tono={queue.failed > 0 ? 'bad' : undefined}
                />
              </>
            ) : (
              <Fila
                titulo="Cola de avisos"
                meta="Fuera de servicio por ahora. Ningún aviso se pierde: se guardan en el buzón y salen solos cuando vuelva."
                valor="—"
                tono="warn"
              />
            )
          ) : null}
          <Fila
            titulo="Esperando reenvío"
            meta="No alcanzaron a encolarse; el sistema los reintenta solo."
            valor={cifra(outbox.pending)}
            tono={outbox.pending > 0 ? 'warn' : undefined}
          />
          <Fila
            titulo="Fallidos tras reintentos"
            meta="Se rindió el reenvío automático: hay que reintentarlos a mano."
            valor={cifra(outbox.failed)}
            tono={outbox.failed > 0 ? 'bad' : undefined}
          />
          <Fila
            titulo="Reenviados en 24 h"
            meta="Salieron del buzón sin intervención."
            valor={cifra(outbox.sent24h)}
          />
        </ul>
        <div className={panel.guardaBarra}>
          <p role="status" aria-live="polite">
            {fase.tipo === 'listo' ? fase.mensaje : fallidos === 0 ? 'No hay avisos fallidos.' : ''}
          </p>
          <V4Button
            variant={fallidos > 0 ? 'primary' : 'secondary'}
            disabled={fallidos === 0 || ocupado}
            aria-busy={ocupado}
            onClick={() => setFase({ tipo: 'confirmar' })}
          >
            {ocupado
              ? 'Reintentando'
              : fallidos > 0
                ? `Reintentar ${formatCount(fallidos)} ${fallidos === 1 ? 'fallido' : 'fallidos'}`
                : 'Sin fallidos'}
          </V4Button>
        </div>
      </Tarjeta>
      <Dialogo
        abierto={fase.tipo === 'confirmar'}
        titulo="Reintentar avisos fallidos"
        descripcion={`Se volverán a intentar ${formatCount(fallidos)} ${fallidos === 1 ? 'aviso fallido' : 'avisos fallidos'}. Si alguno ya salió, no se duplica en los siguientes 15 minutos.`}
        onCerrar={() => setFase({ tipo: 'reposo' })}
        pie={
          <>
            <V4Button variant="ghost" onClick={() => setFase({ tipo: 'reposo' })}>
              Cancelar
            </V4Button>
            <V4Button variant="primary" onClick={() => void reintentar()}>
              Reintentar ahora
            </V4Button>
          </>
        }
      >
        <p className={s.nota}>Los avisos salen a los compradores por correo.</p>
      </Dialogo>
    </>
  );
}

// ------------------------------------------------------------------ conciliación

function Conciliacion({
  datos,
  ahora,
}: {
  datos: NonNullable<AutomationsOverview['reconciliation']>;
  ahora: number;
}) {
  const problemas = datos.checks.filter((c) => c.status !== 'ok');
  const total = datos.checks.length || datos.summary.ok + datos.summary.warn + datos.summary.error;
  const enOrden = Math.max(0, total - problemas.length);
  return (
    <Tarjeta
      titulo="Conciliación"
      accion={
        <Link href="/dinero/conciliacion" className={panel.accionTexto}>
          Ver en Conciliación
        </Link>
      }
      plana
    >
      <ul className={s.datosLista}>
        {problemas.length === 0 ? (
          <li className={s.dato}>
            <div>
              <strong>Todo cuadra</strong>
              <span>
                {formatCount(total)} {total === 1 ? 'chequeo en orden' : 'chequeos en orden'}.
              </span>
            </div>
            <V4Tag tone="ok">En orden</V4Tag>
          </li>
        ) : (
          problemas.map((c) => (
            <li key={c.id} className={s.dato}>
              <div>
                <strong>{checkTitle(c.id, c.label)}</strong>
                <span>
                  <V4Tag tone={c.status === 'error' ? 'bad' : 'warn'}>
                    {c.status === 'error' ? 'Error' : 'Aviso'}
                  </V4Tag>{' '}
                  · sin límite de fechas
                </span>
              </div>
              {/* Cada hallazgo lleva a donde se resuelve. */}
              <Link
                href="/dinero/conciliacion"
                className={s.cuenta}
                data-tono={c.status === 'error' ? 'bad' : 'warn'}
                aria-label={`Revisar ${formatCount(c.count)}: ${checkTitle(c.id, c.label)}`}
              >
                {formatCount(c.count)}
                <V4Icon name="caret-right" size={16} />
              </Link>
            </li>
          ))
        )}
      </ul>
      {problemas.length > 0 && enOrden > 0 ? (
        <p className={s.pie}>
          {formatCount(enOrden)} {enOrden === 1 ? 'chequeo más en orden' : 'chequeos más en orden'}.
        </p>
      ) : null}
      <p className={s.pie}>
        {datos.source === 'worker'
          ? 'Chequeo de toda la plataforma, de cualquier fecha'
          : 'Chequeo de tu organización, de cualquier fecha'}{' '}
        · {relativeTime(datos.generatedAt, ahora)}.
      </p>
    </Tarjeta>
  );
}
