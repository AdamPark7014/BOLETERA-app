'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { V4Button, V4Card, V4Icon, V4Link, V4Skeleton, V4SrOnly, V4Status } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { fechaOrden } from '../../_listas/fecha-orden';
import { horaSegMx } from '../../_listas/fechas';
import { useHoja } from '../../_listas/useHoja';
import { pesos } from '../../_listas/dinero';
import { REFUND_REASON_OPTIONS, channelWord } from '../_bt/read';
import { buildOrderTimeline, orderStatusMeta, type TimelineStep } from '../_ui/orderModel';
import {
  DEVUELTA,
  ESTADOS_REEMBOLSABLES,
  fraseDevolucion,
  boletosEmitidos,
  cobrado,
  devuelto,
  etiquetaBoleto,
  leerDetalle,
  lineasDinero,
  montoDeReembolso,
  problemaReembolso,
  reembolsosAbiertos,
  restanteReembolsable,
  tonoV4,
  type Detalle,
} from './ordenes';
import s from './ordenes.module.scss';

const MAX_LUGARES = 12;

function dinero(n: number, moneda: string): string {
  return moneda === 'MXN' ? pesos(n) : `${pesos(n)} ${moneda}`;
}

function mensajeDe(causa: unknown, respaldo: string): string {
  if (causa instanceof ApiError) return causa.userMessage;
  if (causa instanceof Error && causa.message) return causa.message;
  return respaldo;
}

function Paso({ paso }: { paso: TimelineStep }) {
  const clase =
    paso.state === 'done'
      ? s.puntoOk
      : paso.state === 'failed'
        ? s.puntoMal
        : paso.state === 'current'
          ? s.puntoActual
          : '';
  const palabra = { done: 'Listo', current: 'En curso', pending: 'Pendiente', failed: 'Falló' }[
    paso.state
  ];
  return (
    <li>
      <span className={`${s.punto} ${clase}`}>
        {paso.state === 'done' ? <V4Icon name="check" size={16} /> : null}
        {paso.state === 'failed' ? <V4Icon name="x" size={14} /> : null}
        {paso.state === 'current' ? <V4Icon name="clock" size={15} /> : null}
      </span>
      <div className={`${s.paso} ${paso.state === 'pending' ? s.pasoPendiente : ''}`}>
        <b>
          {paso.label}
          {/* El estado también se dice con palabras, no solo con el color del punto. */}
          <V4SrOnly>{`, ${palabra}`}</V4SrOnly>
        </b>
        {paso.detail ? <span>{paso.detail}</span> : null}
      </div>
      <span className={s.hora}>{paso.at ? horaSegMx(paso.at) : ''}</span>
    </li>
  );
}

/**
 * Detalle de una orden en el panel lateral (escritorio) o en una hoja (tablet y teléfono): estado, acciones reales,
 * línea de tiempo, boletos y dinero. El detalle completo (reembolso en dos pasos, pago, CLABE) sigue en `/orders/:id`.
 */
export function OrdenDetalle({
  token,
  id,
  puedeReembolsar,
  soloLectura = false,
  hoja,
  onCerrar,
  onCambio,
}: {
  token: string;
  id: string;
  puedeReembolsar: boolean;
  /** Ver sin actuar: sin reenviar, reembolsar ni cancelar. */
  soloLectura?: boolean;
  hoja: boolean;
  onCerrar: () => void;
  /** Una acción cambió la orden: la lista y los contadores se vuelven a pedir. */
  onCambio: () => void;
}) {
  const [orden, setOrden] = useState<Detalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [recarga, setRecarga] = useState(0);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; mal: boolean } | null>(null);
  const [siguientePaso, setSiguientePaso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<'reembolso' | 'cancelar' | null>(null);
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState('CUSTOMER_REQUEST');
  const [notas, setNotas] = useState('');
  const raiz = useRef<HTMLDivElement>(null);
  const alCerrar = useRef(onCerrar);
  alCerrar.current = onCerrar;
  useHoja(hoja, () => alCerrar.current(), raiz);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    adminApi<unknown>(`/admin/orders/${encodeURIComponent(id)}`, token)
      .then((p) => {
        if (!vivo) return;
        const d = leerDetalle(p);
        if (!d) setError(new Error('La respuesta de la orden no se pudo leer.'));
        setOrden(d);
      })
      .catch((e: unknown) => {
        if (vivo) setError(e);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, id, recarga]);

  // Otra orden: se limpia lo que se estaba haciendo con la anterior.
  useEffect(() => {
    setConfirmando(null);
    setAviso(null);
    setSiguientePaso(null);
    setMonto('');
    setNotas('');
    setMotivo('CUSTOMER_REQUEST');
  }, [id]);

  const meta = orden ? (orden.devolucion ? DEVUELTA : orderStatusMeta(orden.status)) : null;
  const moneda = orden?.currency ?? 'MXN';
  const restante = orden ? restanteReembolsable(orden) : 0;
  const puedeDevolver = !!orden && puedeReembolsar && ESTADOS_REEMBOLSABLES.has(orden.status);

  const pasos = useMemo(() => {
    if (!orden) return [];
    return buildOrderTimeline({
      status: orden.status,
      createdAt: orden.createdAt ?? '',
      completedAt: orden.completedAt,
      refundedAt: orden.refundedAt,
      payment: orden.pago
        ? {
            gateway: orden.pago.gateway,
            status: orden.pago.status,
            amount: orden.pago.amount,
            currency: orden.pago.currency,
            createdAt: orden.pago.createdAt,
            processedAt: orden.pago.processedAt,
          }
        : null,
      refunds: orden.reembolsos,
      ticketCount: orden.boletos.length,
      issuedTicketCount: boletosEmitidos(orden),
    });
  }, [orden]);

  // Boletos agrupados por zona: «Platea baja · Fila F · asiento 11».
  const zonas = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const b of orden?.boletos ?? []) {
      const e = etiquetaBoleto(b);
      const lugares = mapa.get(e.seccion) ?? [];
      lugares.push(e.lugar);
      mapa.set(e.seccion, lugares);
    }
    return [...mapa.entries()];
  }, [orden]);

  const empezar = (clave: string) => {
    setOcupado(clave);
    setAviso(null);
  };

  const reenviar = useCallback(async () => {
    if (!orden) return;
    empezar('reenviar');
    try {
      await adminApi(`/admin/orders/${orden.id}/resend-email`, token, {
        method: 'POST',
        body: '{}',
      });
      setAviso({ texto: `Correo reenviado a ${orden.buyerEmail ?? 'el comprador'}.`, mal: false });
    } catch (e) {
      setAviso({ texto: mensajeDe(e, 'No se pudo reenviar el correo.'), mal: true });
    } finally {
      setOcupado(null);
    }
  }, [orden, token]);

  const reembolsar = async () => {
    if (!orden) return;
    const problema = problemaReembolso(monto, restante, (n) => dinero(n, moneda));
    if (problema) {
      setAviso({ texto: problema, mal: true });
      return;
    }
    empezar('reembolso');
    try {
      const r = await adminApi<{
        refund?: { status?: string };
        nextStep?: string | null;
      }>(`/admin/orders/${orden.id}/refund`, token, {
        method: 'POST',
        body: JSON.stringify({
          reason: motivo,
          amount: montoDeReembolso(monto),
          notes: notas.trim() || undefined,
        }),
      });
      if (r.refund?.status === 'COMPLETED') {
        setAviso({ texto: 'Reembolso completado por la pasarela.', mal: false });
      } else {
        // Camino normal en producción: Banorte no reembolsa por API.
        setSiguientePaso(r.nextStep ?? 'Devuelve el dinero y márcalo como completado en la orden.');
        setAviso({
          texto: 'Reembolso registrado. Falta devolver el dinero y marcarlo como hecho.',
          mal: false,
        });
      }
      setConfirmando(null);
      setMonto('');
      setNotas('');
      setRecarga((n) => n + 1);
      onCambio();
    } catch (e) {
      setAviso({ texto: mensajeDe(e, 'No se pudo registrar el reembolso.'), mal: true });
    } finally {
      setOcupado(null);
    }
  };

  const cancelar = async () => {
    if (!orden) return;
    empezar('cancelar');
    try {
      await adminApi(`/admin/orders/${orden.id}/cancel`, token, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelada desde el panel de administración' }),
      });
      setAviso({ texto: 'Orden cancelada. Se liberó el inventario apartado.', mal: false });
      setConfirmando(null);
      setRecarga((n) => n + 1);
      onCambio();
    } catch (e) {
      setAviso({ texto: mensajeDe(e, 'No se pudo cancelar la orden.'), mal: true });
    } finally {
      setOcupado(null);
    }
  };

  const botonCerrar = (
    <V4Button
      variant="ghost"
      iconOnly
      size="sm"
      className={s.cerrar}
      aria-label="Cerrar el detalle de la orden"
      onClick={onCerrar}
    >
      <V4Icon name="x" size={20} />
    </V4Button>
  );

  const contenido = (() => {
    if (cargando && !orden) {
      return (
        <div aria-busy="true" aria-label="Cargando la orden">
          <V4Skeleton width="40%" height={14} />
          <V4Skeleton width="70%" height={28} style={{ marginTop: 10 }} />
          <V4Skeleton width="55%" height={16} style={{ marginTop: 10 }} />
          <V4Skeleton height={64} style={{ marginTop: 18 }} />
          <V4Skeleton height={160} style={{ marginTop: 18 }} />
        </div>
      );
    }
    if (error || !orden || !meta) {
      const noExiste = error instanceof ApiError && error.isNotFound;
      return (
        <div role="alert">
          <p className={s.panelQuien}>
            {noExiste
              ? 'Esta orden ya no existe o es de otra organización.'
              : mensajeDe(error, 'No se pudo abrir la orden.')}
          </p>
          <div className={s.acciones}>
            {noExiste ? null : (
              <V4Button variant="secondary" onClick={() => setRecarga((n) => n + 1)}>
                Reintentar
              </V4Button>
            )}
            <V4Button variant="ghost" onClick={onCerrar}>
              Cerrar
            </V4Button>
          </div>
        </div>
      );
    }
    const tono = tonoV4(meta.tone);
    const abiertos = reembolsosAbiertos(orden);
    const lineas = lineasDinero(orden);
    const yaDevuelto = devuelto(orden);
    const liquidado = cobrado(orden);
    const resto = MAX_LUGARES;
    let mostrados = 0;
    return (
      <>
        <div className={s.panelCabeza}>
          <small>Orden</small>
          <span className={s.panelEstado}>
            <V4Status tone={tono}>{meta.label}</V4Status>
            {botonCerrar}
          </span>
        </div>
        <h2 className={s.panelFolio}>{orden.publicId}</h2>
        <p className={s.panelQuien}>
          {orden.buyerName || orden.buyerEmail || 'Sin nombre'} · {channelWord(orden.channel)}
          <br />
          {orden.buyerEmail && orden.buyerName ? `${orden.buyerEmail} · ` : ''}
          {fechaOrden(orden.createdAt)}
          {' · '}
          {orden.eventTitle}
        </p>

        <p
          className={`${s.dicho} ${tono === 'ok' ? s.dichoOk : tono === 'warn' ? s.dichoWarn : tono === 'bad' ? s.dichoBad : ''}`}
        >
          {orden.devolucion
            ? fraseDevolucion(
                dinero(orden.devolucion.monto, orden.devolucion.moneda),
                fechaOrden(orden.devolucion.fecha),
                orden.devolucion.por
              )
            : meta.hint}
        </p>
        {abiertos.length > 0 ? (
          <p className={`${s.dicho} ${s.dichoWarn}`}>
            {abiertos.length === 1
              ? '1 reembolso por cerrar'
              : `${abiertos.length} reembolsos por cerrar`}
            {soloLectura ? null : (
              <>
                : devolver el dinero y marcarlo.{' '}
                <Link href={`/orders/${orden.id}`}>Cerrarlo en la orden completa</Link>
              </>
            )}
          </p>
        ) : null}

        {soloLectura ? null : (
          <div className={s.acciones}>
            <V4Button
              variant="secondary"
              size="sm"
              className={s.accion}
              disabled={ocupado !== null || !orden.buyerEmail}
              onClick={() => void reenviar()}
            >
              <V4Icon name="export" size={18} />
              {ocupado === 'reenviar' ? 'Reenviando' : 'Reenviar correo'}
            </V4Button>
            {puedeDevolver ? (
              <V4Button
                variant="secondary"
                size="sm"
                className={s.accion}
                disabled={ocupado !== null || restante <= 0.009}
                aria-expanded={confirmando === 'reembolso'}
                onClick={() => {
                  setAviso(null);
                  setConfirmando((c) => (c === 'reembolso' ? null : 'reembolso'));
                }}
              >
                <V4Icon name="arrow-u-up-left" size={18} />
                Reembolsar
              </V4Button>
            ) : null}
            {orden.status === 'PENDING' ? (
              <V4Button
                variant="danger"
                size="sm"
                className={s.accion}
                disabled={ocupado !== null}
                onClick={() => setConfirmando((c) => (c === 'cancelar' ? null : 'cancelar'))}
              >
                Cancelar orden
              </V4Button>
            ) : null}
          </div>
        )}

        {confirmando === 'cancelar' ? (
          <div className={s.formulario}>
            <p>
              Se cancela la orden {orden.publicId} y se libera el inventario apartado. No se cobra
              nada.
            </p>
            <V4Button variant="danger" disabled={ocupado !== null} onClick={() => void cancelar()}>
              {ocupado === 'cancelar'
                ? 'Cancelando'
                : `Cancelar ${orden.publicId} y liberar inventario`}
            </V4Button>
            <V4Button
              variant="ghost"
              disabled={ocupado !== null}
              onClick={() => setConfirmando(null)}
            >
              No cancelar
            </V4Button>
          </div>
        ) : null}

        {confirmando === 'reembolso' ? (
          <div className={s.formulario}>
            <label>
              Monto a devolver
              <input
                inputMode="decimal"
                value={monto}
                placeholder={`Todo lo que queda: ${dinero(restante, moneda)}`}
                onChange={(e) => setMonto(e.target.value)}
              />
            </label>
            <label>
              Motivo
              <select value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                {REFUND_REASON_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Notas (opcional)
              <textarea value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} />
            </label>
            <p>
              Se devuelven <b>{dinero(montoDeReembolso(monto) ?? restante, moneda)}</b> a{' '}
              {orden.buyerName || 'quien compró'}. El segundo paso es devolver el dinero (en
              efectivo o en el portal del banco) y marcarlo como hecho.
            </p>
            <V4Button
              variant="danger"
              disabled={ocupado !== null}
              onClick={() => void reembolsar()}
            >
              {ocupado === 'reembolso'
                ? 'Registrando'
                : `Confirmar reembolso de ${dinero(montoDeReembolso(monto) ?? restante, moneda)}`}
            </V4Button>
            <V4Button
              variant="ghost"
              disabled={ocupado !== null}
              onClick={() => setConfirmando(null)}
            >
              No reembolsar
            </V4Button>
          </div>
        ) : null}

        <div aria-live="polite">
          {aviso ? (
            <p
              className={`${s.mensaje} ${aviso.mal ? s.mensajeMal : ''}`}
              role={aviso.mal ? 'alert' : 'status'}
            >
              {aviso.texto}
            </p>
          ) : null}
          {siguientePaso ? <p className={s.mensaje}>{siguientePaso}</p> : null}
        </div>

        <section className={s.seccion} aria-label="Línea de tiempo">
          <h3>Línea de tiempo</h3>
          <ol className={s.linea}>
            {pasos.map((p) => (
              <Paso key={p.key} paso={p} />
            ))}
          </ol>
        </section>

        <section className={s.seccion} aria-label="Boletos">
          <h3>Boletos · {orden.boletos.length}</h3>
          {orden.boletos.length === 0 ? (
            <p className={s.panelQuien}>Esta orden no tiene boletos asociados.</p>
          ) : (
            <div className={s.boletos}>
              {zonas.map(([zona, lugares]) => {
                const visibles = lugares.slice(0, Math.max(resto - mostrados, 0));
                mostrados += visibles.length;
                const sinLugar = lugares.filter((l) => !l).length;
                return (
                  <div key={zona} className={s.zona}>
                    <b>{zona}</b>
                    {sinLugar === lugares.length ? (
                      <span className={s.lugar}>
                        {lugares.length} {lugares.length === 1 ? 'entrada' : 'entradas'}
                      </span>
                    ) : (
                      visibles.map((l, i) => (
                        <span key={`${l}-${i}`} className={s.lugar}>
                          {l || 'Sin lugar'}
                        </span>
                      ))
                    )}
                    {sinLugar !== lugares.length && visibles.length < lugares.length ? (
                      <span className={s.lugar}>+{lugares.length - visibles.length} más</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className={s.seccion} aria-label="Dinero">
          <h3>Dinero · {moneda}</h3>
          <dl className={s.dinero}>
            {lineas.map((l) => (
              <div key={l.etiqueta}>
                <dt>{l.etiqueta}</dt>
                <dd>{dinero(l.monto, moneda)}</dd>
              </div>
            ))}
            <div className={s.dineroTotal}>
              <dt>Total</dt>
              <dd>{dinero(orden.total, moneda)}</dd>
            </div>
            <div>
              <dt>Cobrado</dt>
              <dd>{liquidado == null ? 'Sin pago registrado' : dinero(liquidado, moneda)}</dd>
            </div>
            {yaDevuelto > 0 ? (
              <div>
                <dt>Devuelto</dt>
                <dd>{dinero(yaDevuelto, moneda)}</dd>
              </div>
            ) : null}
            {puedeDevolver ? (
              <div>
                <dt>Aún se puede devolver</dt>
                <dd>{dinero(restante, moneda)}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <V4Link as={Link} href={`/orders/${orden.id}`} arrow className={s.completa}>
          Abrir orden completa
        </V4Link>
      </>
    );
  })();

  return hoja ? (
    <>
      <div className={s.velo} aria-hidden="true" onClick={onCerrar} />
      <div
        ref={raiz}
        className={s.hoja}
        role="dialog"
        aria-modal="true"
        aria-label="Detalle de la orden"
        tabIndex={-1}
      >
        <span className={s.agarre} aria-hidden="true" />
        <div className={s.panel}>{contenido}</div>
      </div>
    </>
  ) : (
    <V4Card className={s.panel} aria-label="Detalle de la orden">
      {contenido}
    </V4Card>
  );
}
