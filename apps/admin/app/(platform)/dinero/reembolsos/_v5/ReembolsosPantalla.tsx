'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { V4Button, V4Icon, V4SrOnly, V4State, V4Tag, type V4Tone } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { partirNombre } from '@/lib/partir-nombre';
import { hasCapability } from '@/lib/permissions';
import { useSession } from '../../../events/_shared/api-state';
import { AdminFrame } from '../../../events/_ticket/AdminFrame';
import { pesos } from '../../../_listas/dinero';
import { fechaHoraMx } from '../../../_listas/fechas';
import { ListaCabecera } from '../../../_listas/ListaCabecera';
import { usePanelNuevo } from '../../../../sistema/_panel/contexto';
import { Pantalla, useCarga } from '../../../_listas/Pantalla';
import { MenuFila, type AccionMenu } from '../../../_listas/MenuFila';
import { Aviso, Tarjeta, panel } from '../../../_listas/Panel';
import {
  actorLabel,
  businessDaysLabel,
  calendarDaysLabel,
  readRefundPolicy,
  readRefunds,
  readTransfers,
  reasonLabel,
  refundStatusLabel,
  transferStatusLabel,
  type RefundPolicy,
  type RefundRow,
  type TransferRow,
} from '../../_ticket/refunds';
import {
  accionDe,
  acotarPlazo,
  cambiosDe,
  cuandoCorto,
  enlaceOrden,
  hayCambios,
  pendientesPrimero,
  plazoDe,
  resumirDevoluciones,
  tonoDevolucion,
  tonoTransferencia,
} from './reembolsos';
import s from './reembolsos.module.scss';

type Datos = {
  politica: RefundPolicy;
  devoluciones: RefundRow[];
  hayMas: boolean;
  transferencias: TransferRow[];
  avisoTransferencias: string | null;
};

function fallo(causa: unknown, base: string): string {
  return causa instanceof ApiError ? causa.userMessage : base;
}

export function ReembolsosPantalla() {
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
  // Finanzas completa reembolsos, así que también ve la lista y los plazos (la API se lo abre).
  const permiso =
    sesion.role === 'ADMIN' ||
    sesion.role === 'SUPER_ADMIN' ||
    sesion.role === 'PROMOTER' ||
    sesion.role === 'FINANCE';
  const puedeReembolsar = hasCapability(sesion.role, 'orders.refund');
  // Los plazos solo los cambia la administración (la API rechaza a los demás): el resto los ve sin botones.
  const puedeEditarPlazos = sesion.role === 'ADMIN' || sesion.role === 'SUPER_ADMIN';

  const { datos, setDatos, error, cargando, reintentar } = useCarga<Datos>(
    sesion,
    permiso,
    async (token) => {
      const [rawPolitica, rawDevoluciones, rawTransferencias] = await Promise.all([
        adminApi<unknown>('/payments/refund-policy', token),
        adminApi<unknown>('/payments/refunds?limit=100&sort=newest', token),
        adminApi<unknown>('/tickets/transfer/queue', token, { silent: true }).catch(() => null),
      ]);
      const politica = readRefundPolicy(rawPolitica);
      const devoluciones = readRefunds(rawDevoluciones);
      if (!politica) throw new Error('No se leyeron los plazos de reembolso.');
      if (!devoluciones) throw new Error('No se leyeron los reembolsos.');
      const transferencias = rawTransferencias ? readTransfers(rawTransferencias) : null;
      return {
        politica,
        devoluciones: devoluciones.rows,
        hayMas: devoluciones.hasMore,
        transferencias: transferencias ?? [],
        avisoTransferencias: transferencias
          ? null
          : 'No se leyeron las transferencias. Los reembolsos sí están.',
      };
    }
  );

  return (
    <Pantalla
      etiqueta="Reembolsos"
      titulo="Reembolsos"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <Contenido
          datos={datos}
          token={sesion.token ?? ''}
          puedeReembolsar={puedeReembolsar}
          puedeEditarPlazos={puedeEditarPlazos}
          onRecargar={reintentar}
          onPolitica={(politica) => setDatos({ ...datos, politica })}
        />
      ) : null}
    </Pantalla>
  );
}

function Contenido({
  datos,
  token,
  puedeReembolsar,
  puedeEditarPlazos,
  onRecargar,
  onPolitica,
}: {
  datos: Datos;
  token: string;
  puedeReembolsar: boolean;
  puedeEditarPlazos: boolean;
  onRecargar: () => void;
  onPolitica: (p: RefundPolicy) => void;
}) {
  const nuevo = usePanelNuevo();
  const resumen = resumirDevoluciones(datos.devoluciones);
  const vencidas = nuevo
    ? datos.devoluciones.filter((d) => plazoDe(d, datos.politica.settlementBusinessDays)?.vencida)
        .length
    : 0;
  return (
    <div className={panel.pila}>
      <ListaCabecera
        titulo="Reembolsos"
        subtitulo="Devoluciones por cerrar, transferencias de boletos y plazos."
      >
        <span className={s.resumen}>
          <V4Tag tone={vencidas > 0 ? 'bad' : resumen.pendientes > 0 ? 'warn' : 'ok'}>
            {resumen.pendientes === 0
              ? 'Sin pendientes'
              : vencidas > 0
                ? `${vencidas} ${vencidas === 1 ? 'vencida' : 'vencidas'}${resumen.pendientes > vencidas ? ` de ${resumen.pendientes}` : ''}`
                : `${resumen.pendientes} ${resumen.pendientes === 1 ? 'pendiente' : 'pendientes'}`}
          </V4Tag>
          {resumen.pendientes > 0 ? (
            <>
              por devolver <strong>{pesos(resumen.porDevolver)}</strong>
            </>
          ) : null}
        </span>
      </ListaCabecera>

      <Tarjeta
        titulo="Devoluciones"
        nota={datos.hayMas ? 'Se muestran las más recientes.' : undefined}
        plana
      >
        {datos.devoluciones.length === 0 ? (
          <V4State icon="receipt" title="No hay devoluciones registradas">
            Cuando alguien pida que le regresen su dinero, la devolución aparecerá aquí.
          </V4State>
        ) : (
          <table className={`${panel.tabla} ${s.tablaDevoluciones}`}>
            <thead>
              <tr>
                <th scope="col">Orden</th>
                <th scope="col">Motivo</th>
                <th scope="col">Pedido</th>
                <th scope="col">Estado</th>
                <th scope="col" className={panel.num}>
                  Monto
                </th>
                <th scope="col">
                  <V4SrOnly>Acción</V4SrOnly>
                </th>
              </tr>
            </thead>
            <tbody>
              {(nuevo ? pendientesPrimero(datos.devoluciones) : datos.devoluciones).map((d) => (
                <Devolucion
                  plazo={nuevo ? plazoDe(d, datos.politica.settlementBusinessDays) : null}
                  key={d.id}
                  d={d}
                  token={token}
                  puedeReembolsar={puedeReembolsar}
                  onCompleta={onRecargar}
                />
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>

      <div className={s.abajo}>
        {datos.transferencias.length > 0 || !datos.avisoTransferencias ? (
          <Tarjeta titulo="Transferencias de boletos" plana>
            {datos.transferencias.length === 0 ? (
              <V4State icon="swap" title="No hay transferencias">
                Cuando un comprador pase un boleto a otra persona, lo verás aquí.
              </V4State>
            ) : (
              <table className={panel.tabla}>
                <thead>
                  <tr>
                    <th scope="col">Boleto</th>
                    <th scope="col">Estado</th>
                    <th scope="col" className={panel.num}>
                      QR anterior anulado
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {datos.transferencias.map((t) => (
                    <tr key={t.id} className={s.fila}>
                      <td>
                        <div className={s.celdaOrden}>
                          <span className={s.folio}>{t.folio}</span>
                          {t.eventTitle ? (
                            <span className={s.comprador}>{t.eventTitle}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className={s.transEstado} data-etiqueta="Estado">
                        <V4Tag tone={tonoTransferencia(t.status) as V4Tone}>
                          {transferStatusLabel(t.status)}
                        </V4Tag>
                      </td>
                      <td
                        className={`${panel.num} ${s.transQr}`}
                        data-etiqueta="QR anterior anulado"
                      >
                        {t.keyEpoch > 0 ? 'Sí' : 'No'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Tarjeta>
        ) : puedeEditarPlazos ? (
          <Tarjeta titulo="Transferencias de boletos" plana>
            <Aviso tono="atencion">{datos.avisoTransferencias}</Aviso>
          </Tarjeta>
        ) : null}
        <Plazos
          politica={datos.politica}
          token={token}
          puedeEditar={puedeEditarPlazos}
          onGuardado={onPolitica}
        />
      </div>
    </div>
  );
}

function Devolucion({
  d,
  plazo,
  token,
  puedeReembolsar,
  onCompleta,
}: {
  d: RefundRow;
  plazo: { vencida: boolean; texto: string } | null;
  token: string;
  puedeReembolsar: boolean;
  onCompleta: () => void;
}) {
  const nuevo = usePanelNuevo();
  const [confirmando, setConfirmando] = useState(false);
  const [detalleAbierto, setDetalleAbierto] = useState(false);
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accion = accionDe(d.status, puedeReembolsar);
  const cerradaPor = actorLabel(d.processedBy);
  const pidio = actorLabel(d.requestedBy);
  const tieneDetalle = Boolean(d.processedAt || d.notes);
  // En el teléfono el evento va dentro del detalle: siempre hay algo que ver.
  const accionesMenu: AccionMenu[] = [
    {
      texto: detalleAbierto ? 'Ocultar detalle' : 'Ver detalle',
      onClick: () => setDetalleAbierto((v) => !v),
    },
    ...(accion === 'completar' && !nuevo
      ? [{ texto: 'Completar', onClick: () => setConfirmando(true) }]
      : []),
    { texto: 'Ver orden', href: enlaceOrden(d.publicId) },
  ];

  async function completar() {
    if (ocupada || accion !== 'completar') return;
    setOcupada(true);
    setError(null);
    try {
      await adminApi(`/payments/refunds/${d.id}/complete`, token, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onCompleta();
    } catch (causa) {
      setError(fallo(causa, 'No se marcó. Revisa la conexión.'));
      setOcupada(false);
    }
  }

  return (
    <tr className={s.fila}>
      <td className={s.colOrden}>
        <div className={s.celdaOrden}>
          <span className={s.folio}>{d.publicId}</span>
          {d.eventTitle ? (
            <span className={s.evento} title={d.eventTitle}>
              {nuevo ? partirNombre(d.eventTitle).nombre : d.eventTitle}
            </span>
          ) : null}
          {d.buyerName ? <span className={s.comprador}>{d.buyerName}</span> : null}
        </div>
      </td>
      <td className={`${s.celdaMeta} ${s.celdaMotivo}`} data-etiqueta="Motivo">
        <div className={s.motivo}>
          <span className={s.motivoTexto}>
            {reasonLabel(d.reason)}
            <span className={s.cuandoTel}> · {cuandoCorto(d.requestedAt)}</span>
            {plazo ? <span className={s.plazoTel}> · {plazo.texto.toLowerCase()}</span> : null}
          </span>
          {tieneDetalle ? (
            <details className={`${panel.mas} ${panel.soloEscritorio}`}>
              <summary>Ver detalle</summary>
              {pidio ? <p className={s.detalle}>Lo pidió {pidio}</p> : null}
              {d.processedAt ? (
                <p className={s.detalle}>
                  Cerrado {fechaHoraMx(d.processedAt)}
                  {cerradaPor ? ` por ${cerradaPor}` : ''}
                </p>
              ) : null}
              {d.notes ? <p className={s.detalle}>Nota: {d.notes}</p> : null}
            </details>
          ) : null}
        </div>
      </td>
      <td className={`${s.celdaMeta} ${s.celdaPedido}`} data-etiqueta="Pedido">
        <div className={s.pedido}>
          <span>{cuandoCorto(d.requestedAt)}</span>
          {pidio ? (
            <span title={pidio}>
              {/* En la columna angosta basta la persona; el correo completo va en «Ver detalle». */}
              por {pidio.split('@')[0]}
            </span>
          ) : null}
        </div>
      </td>
      <td className={`${s.celdaMeta} ${s.celdaEstado}`} data-etiqueta="Estado">
        <V4Tag tone={plazo?.vencida ? 'bad' : (tonoDevolucion(d.status) as V4Tone)}>
          {plazo?.vencida ? 'Vencida' : refundStatusLabel(d.status)}
        </V4Tag>
        {plazo ? <span className={s.quedan}>{plazo.texto}</span> : null}
      </td>
      <td className={`${panel.num} ${panel.fuerte} ${s.celdaMonto}`}>−{pesos(d.amount)}</td>
      <td className={s.accion}>
        <div className={panel.soloEscritorio}>
          {accion === 'completar' ? (
            confirmando ? (
              <V4Button variant="danger" disabled={ocupada} onClick={() => void completar()}>
                {ocupada ? 'Marcando' : `Confirmar ${pesos(d.amount)}`}
              </V4Button>
            ) : (
              <V4Button variant="secondary" onClick={() => setConfirmando(true)}>
                {nuevo ? 'Marcar devuelta' : 'Completar'}
              </V4Button>
            )
          ) : accion === 'orden' ? (
            <Link className={panel.accionTexto} href={enlaceOrden(d.publicId)}>
              Ver orden
            </Link>
          ) : null}
        </div>
        <div className={`${panel.soloTel} ${s.menuTel}`}>
          <MenuFila etiqueta={`Acciones de ${d.publicId}`} acciones={accionesMenu} />
        </div>
        {detalleAbierto ? (
          <div className={`${panel.soloTel} ${s.detalleTel}`}>
            {d.eventTitle ? <p className={s.detalle}>Evento: {d.eventTitle}</p> : null}
            {pidio ? <p className={s.detalle}>Lo pidió {pidio}</p> : null}
            {d.processedAt ? (
              <p className={s.detalle}>
                Cerrado {fechaHoraMx(d.processedAt)}
                {cerradaPor ? ` por ${cerradaPor}` : ''}
              </p>
            ) : null}
            {d.notes ? <p className={s.detalle}>Nota: {d.notes}</p> : null}
          </div>
        ) : null}
        {nuevo && !confirmando && accion === 'completar' ? (
          <div className={`${panel.soloTel} ${s.confirmaTel}`}>
            <V4Button variant="secondary" onClick={() => setConfirmando(true)}>
              Marcar devuelta
            </V4Button>
          </div>
        ) : null}
        {confirmando && accion === 'completar' ? (
          <div className={`${panel.soloTel} ${s.confirmaTel}`}>
            <V4Button variant="danger" disabled={ocupada} onClick={() => void completar()}>
              {ocupada ? 'Marcando' : `Confirmar ${pesos(d.amount)}`}
            </V4Button>
            <V4Button variant="ghost" disabled={ocupada} onClick={() => setConfirmando(false)}>
              Cancelar
            </V4Button>
          </div>
        ) : null}
        {error ? (
          <p className={s.errorFila} role="alert">
            {error}{' '}
            <button type="button" className={panel.accionTexto} onClick={() => void completar()}>
              Reintentar
            </button>
          </p>
        ) : null}
      </td>
    </tr>
  );
}

function Paso({
  etiqueta,
  valor,
  texto,
  onCambio,
}: {
  etiqueta: string;
  valor: number;
  /** Panel nuevo: el plazo con su unidad va dentro del control, una sola vez. */
  texto?: string;
  onCambio: (n: number) => void;
}) {
  return (
    <div className={s.paso} role="group" aria-label={etiqueta}>
      <button
        type="button"
        aria-label={`Bajar ${etiqueta}`}
        disabled={valor <= 1}
        onClick={() => onCambio(acotarPlazo(valor - 1))}
      >
        <V4Icon name="minus" size={16} />
      </button>
      <output aria-live="polite">{texto ?? valor}</output>
      <button
        type="button"
        aria-label={`Subir ${etiqueta}`}
        disabled={valor >= 90}
        onClick={() => onCambio(acotarPlazo(valor + 1))}
      >
        <V4Icon name="plus" size={16} />
      </button>
    </div>
  );
}

function Plazos({
  politica,
  token,
  puedeEditar,
  onGuardado,
}: {
  politica: RefundPolicy;
  token: string;
  puedeEditar: boolean;
  onGuardado: (p: RefundPolicy) => void;
}) {
  const nuevo = usePanelNuevo();
  const original = {
    settlement: politica.settlementBusinessDays,
    bank: politica.bankBusinessDays,
    transfer: politica.transferDeadlineDays,
  };
  const [cierre, setCierre] = useState(original.settlement);
  const [banco, setBanco] = useState(original.bank);
  const [transferencia, setTransferencia] = useState(original.transfer);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Panel nuevo: primero se leen. Con los «+» y «−» siempre a la vista, un toque al pasar cambiaba un plazo.
  const [abierto, setAbierto] = useState(false);
  const edita = puedeEditar && (!nuevo || abierto);

  useEffect(() => {
    setCierre(politica.settlementBusinessDays);
    setBanco(politica.bankBusinessDays);
    setTransferencia(politica.transferDeadlineDays);
  }, [politica]);

  const cambios = cambiosDe(original, { settlement: cierre, bank: banco, transfer: transferencia });
  const sucio = hayCambios(cambios);

  async function guardar() {
    if (!sucio || guardando || !puedeEditar) return;
    setGuardando(true);
    setError(null);
    try {
      const raw = await adminApi<unknown>('/payments/refund-policy', token, {
        method: 'PATCH',
        body: JSON.stringify(cambios),
      });
      const nueva = readRefundPolicy(raw);
      if (!nueva) throw new Error('No se leyeron los plazos guardados.');
      const lineas = [
        cambios.settlementBusinessDays != null
          ? `Días para cerrar: ${businessDaysLabel(original.settlement)} → ${businessDaysLabel(cierre)}`
          : null,
        cambios.bankBusinessDays != null
          ? `Días del banco: ${businessDaysLabel(original.bank)} → ${businessDaysLabel(banco)}`
          : null,
        cambios.transferDeadlineDays != null
          ? `Plazo de transferencia: ${calendarDaysLabel(original.transfer)} → ${calendarDaysLabel(transferencia)}`
          : null,
      ].filter((x): x is string => x != null);
      setAviso(lineas.join(' · '));
      setAbierto(false);
      onGuardado(nueva);
    } catch (causa) {
      setError(fallo(causa, 'No se guardó. Revisa la conexión.'));
    } finally {
      setGuardando(false);
    }
  }

  function tocar(poner: () => void) {
    poner();
    setAviso(null);
  }

  return (
    <Tarjeta
      titulo="Plazos de devolución"
      accion={
        nuevo && puedeEditar ? (
          <V4Button
            size="sm"
            variant="secondary"
            disabled={guardando}
            onClick={() => {
              if (abierto) {
                setCierre(original.settlement);
                setBanco(original.bank);
                setTransferencia(original.transfer);
                setError(null);
              }
              setAviso(null);
              setAbierto(!abierto);
            }}
          >
            {abierto ? 'Cancelar' : 'Cambiar'}
          </V4Button>
        ) : undefined
      }
    >
      <div className={s.plazo}>
        <h3>Días para cerrar</h3>
        {nuevo && edita ? null : <span className={s.plazoValor}>{businessDaysLabel(cierre)}</span>}
        <p>
          {cierre !== original.settlement || politica.settlementSaved
            ? 'Plazo para enviar la devolución. El correo y la web leen este número.'
            : nuevo
              ? 'Para enviarle el dinero al comprador.'
              : 'Es el plazo de siempre. Cámbialo si cierras las devoluciones antes o después.'}
        </p>
        {edita ? (
          <Paso
            etiqueta="días para cerrar"
            valor={cierre}
            texto={nuevo ? businessDaysLabel(cierre) : undefined}
            onCambio={(n) => tocar(() => setCierre(n))}
          />
        ) : null}
      </div>
      <div className={s.plazo}>
        <h3>Días del banco</h3>
        {nuevo && edita ? null : <span className={s.plazoValor}>{businessDaysLabel(banco)}</span>}
        <p>
          {banco !== original.bank || politica.bankSaved
            ? 'Techo del banco emisor, en días hábiles. No se descuentan los festivos.'
            : nuevo
              ? 'Lo que tarda el banco en reflejarlo; los festivos no se descuentan.'
              : 'Es el plazo de siempre. Cámbialo si tu banco tarda más. No se descuentan los festivos.'}
        </p>
        {edita ? (
          <Paso
            etiqueta="días del banco"
            valor={banco}
            texto={nuevo ? businessDaysLabel(banco) : undefined}
            onCambio={(n) => tocar(() => setBanco(n))}
          />
        ) : null}
      </div>
      <div className={s.plazo}>
        <h3>Plazo de transferencia</h3>
        {nuevo && edita ? null : (
          <span className={s.plazoValor}>{calendarDaysLabel(transferencia)}</span>
        )}
        <p>
          {transferencia !== original.transfer || politica.transferSaved
            ? 'La oferta nueva caduca en este plazo, en días corridos. Las que ya salieron conservan su fecha.'
            : nuevo
              ? 'Para aceptar un boleto que te pasaron, en días corridos.'
              : 'Es el plazo de siempre, en días corridos. Cámbialo si quieres dar más o menos tiempo.'}
        </p>
        {edita ? (
          <Paso
            etiqueta="plazo de transferencia"
            valor={transferencia}
            texto={nuevo ? calendarDaysLabel(transferencia) : undefined}
            onCambio={(n) => tocar(() => setTransferencia(n))}
          />
        ) : null}
      </div>
      {error ? (
        <div className={s.avisoPlazos}>
          <Aviso tono="malo">{error}</Aviso>
        </div>
      ) : null}
      {puedeEditar ? (
        <div className={s.guardar}>
          <p aria-live="polite">{sucio ? 'Sin guardar' : (aviso ?? '')}</p>
          <V4Button variant="primary" disabled={!sucio || guardando} onClick={() => void guardar()}>
            {guardando ? 'Guardando' : 'Guardar cambios'}
          </V4Button>
        </div>
      ) : null}
    </Tarjeta>
  );
}
