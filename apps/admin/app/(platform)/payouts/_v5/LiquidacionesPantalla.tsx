'use client';

import Link from 'next/link';
import { Fragment, Suspense, useEffect, useState } from 'react';
import { V4Button, V4Card, V4Icon, V4State, V4Tag, type V4Tone } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { leerFaltaCuenta } from '@/lib/sistema-hoy';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { importe, pesos } from '../../_listas/dinero';
import { claveDiaMx } from '../../_listas/fechas';
import { leerVentaPorDia } from '../../_listas/serie';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Tarjeta, panel } from '../../_listas/Panel';
import {
  descontadaEn,
  estadoDe,
  esPagable,
  leerGenerada,
  leerLiquidaciones,
  mesDe,
  mesEnCurso,
  mesesCerrados,
  primeraPagable,
  rangoDe,
  resumir,
  tipoDe,
  type Generada,
  type Liquidacion,
} from './liquidaciones';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import s from './liquidaciones.module.scss';

function monto(valor: number, l: Pick<Liquidacion, 'moneda' | 'mezclada'>): string {
  if (l.mezclada || l.moneda !== 'MXN') {
    return (importe(valor) ?? 0).toLocaleString('es-MX', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return pesos(valor);
}

function fallo(causa: unknown): string {
  return causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa la conexión.';
}

export function LiquidacionesPantalla() {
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
  const permiso = hasCapability(sesion.role, 'payouts.view');
  const puedeLiquidar = sesion.role === 'ADMIN' || sesion.role === 'SUPER_ADMIN';
  const { datos, error, cargando, reintentar } = useCarga<Liquidacion[]>(
    sesion,
    permiso,
    async (token) => leerLiquidaciones(await adminApi<unknown>('/admin/payouts', token))
  );
  return (
    <Pantalla
      etiqueta="Liquidaciones"
      titulo="Liquidaciones"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <Contenido
          lista={datos}
          token={sesion.token ?? ''}
          orgId={sesion.status === 'ready' ? sesion.orgId : null}
          puedeLiquidar={puedeLiquidar}
          onCambio={reintentar}
        />
      ) : null}
    </Pantalla>
  );
}

function Contenido({
  lista,
  token,
  orgId,
  puedeLiquidar,
  onCambio,
}: {
  lista: Liquidacion[];
  token: string;
  orgId: string | null;
  puedeLiquidar: boolean;
  onCambio: () => void;
}) {
  const nuevo = usePanelNuevo();
  const meses = mesesCerrados();
  const [mes, setMes] = useState(`${meses[0]!.anio}-${meses[0]!.mes}`);
  const [abierta, setAbierta] = useState<string | null>(() => primeraPagable(lista));
  const [referencias, setReferencias] = useState<Record<string, string>>({});
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [generada, setGenerada] = useState<Generada | null>(null);
  const r = resumir(lista);
  const [faltaCuenta, setFaltaCuenta] = useState(false);
  useEffect(() => {
    if (!nuevo || !puedeLiquidar || !orgId) return;
    let vivo = true;
    adminApi<unknown>(`/organization/${orgId}`, token, { silent: true })
      .then((org) => vivo && setFaltaCuenta(leerFaltaCuenta(org)))
      // Sin saberlo no se avisa.
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [nuevo, puedeLiquidar, orgId, token]);

  // Panel nuevo: lo que va del mes, para no abrir en «$0.00» cuando ya hay dinero esperando el cierre.
  const enCurso = mesEnCurso();
  const [netoMes, setNetoMes] = useState<number | null>(null);
  const [cuentaMes, setCuentaMes] = useState<{
    cobrado: number;
    comision: number;
    reembolsos: number;
  } | null>(null);
  useEffect(() => {
    if (!nuevo || !token) return;
    let vivo = true;
    const hoy = claveDiaMx(new Date());
    if (!hoy) return;
    adminApi<unknown>(`/admin/reports/sales-daily?from=${hoy.slice(0, 8)}01&to=${hoy}`, token, {
      silent: true,
    })
      .then((raw) => {
        const venta = leerVentaPorDia(raw);
        if (!vivo || !venta) return;
        setNetoMes(importe(venta.totals.net));
        const cobrado = importe(venta.totals.amount);
        const comision = importe(venta.totals.commission);
        const reembolsos = importe(venta.totals.refunds);
        if (cobrado != null && comision != null && reembolsos != null)
          setCuentaMes({ cobrado, comision, reembolsos });
      })
      // Sin el dato, la tarjeta no sale.
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [nuevo, token]);

  // Panel nuevo: qué hay por liquidar en el mes elegido. Un mes sin ventas ni devoluciones no se genera.
  const [delMes, setDelMes] = useState<{ mes: string; ordenes: number; neto: number } | null>(null);
  useEffect(() => {
    if (!nuevo || !puedeLiquidar || !token) return;
    let vivo = true;
    const [anio, n] = mes.split('-').map(Number) as [number, number];
    const mm = String(n).padStart(2, '0');
    const fin = new Date(Date.UTC(anio, n, 0)).getUTCDate();
    adminApi<unknown>(
      `/admin/reports/sales-daily?from=${anio}-${mm}-01&to=${anio}-${mm}-${fin}`,
      token,
      { silent: true }
    )
      .then((raw) => {
        const venta = leerVentaPorDia(raw);
        const neto = venta ? importe(venta.totals.net) : null;
        if (vivo && venta && neto != null) setDelMes({ mes, ordenes: venta.totals.orders, neto });
      })
      // Sin el dato se puede generar igual: el servidor decide.
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [nuevo, puedeLiquidar, token, mes]);
  const resumenMes = delMes?.mes === mes ? delMes : null;
  const mesVacio = resumenMes != null && resumenMes.ordenes === 0 && resumenMes.neto === 0;

  async function accion(l: Liquidacion, tipo: 'process' | 'complete') {
    if (ocupada) return;
    const referencia = (referencias[l.id] ?? l.referencia ?? '').trim();
    if (tipo === 'complete' && !referencia) return;
    setOcupada(l.id);
    setErrorAccion(null);
    try {
      await adminApi(`/admin/payouts/${l.id}/${tipo}`, token, {
        method: 'POST',
        body: JSON.stringify(referencia ? { referenceId: referencia } : {}),
      });
      setAviso(
        tipo === 'complete'
          ? `Liquidación completa · ${monto(l.neto, l)} · ${referencia}`
          : 'Liquidación en proceso'
      );
      onCambio();
    } catch (causa) {
      setErrorAccion(fallo(causa));
    } finally {
      setOcupada(null);
    }
  }

  async function generar() {
    if (ocupada || !orgId) return;
    const [anio, mesNum] = mes.split('-').map(Number);
    setOcupada('generar');
    setErrorAccion(null);
    setAviso(null);
    setGenerada(null);
    try {
      const raw = await adminApi<unknown>(`/analytics/promoters/${orgId}/settlement`, token, {
        method: 'POST',
        body: JSON.stringify({ month: mesNum, year: anio }),
      });
      setGenerada(leerGenerada(raw));
      onCambio();
    } catch (causa) {
      // 400 (el mes no termina) y 409 (ya hay una liquidación de ese periodo) traen su explicación en español.
      setErrorAccion(fallo(causa));
    } finally {
      setOcupada(null);
    }
  }

  const soloMes = nuevo && lista.length === 0 && netoMes != null;

  return (
    <div className={panel.pila}>
      <ListaCabecera
        titulo="Liquidaciones"
        subtitulo="Una liquidación por mes cerrado: bruto, comisión y neto a transferir."
      >
        {/* Parecía un interruptor y no lo es: en el panel nuevo no sale. */}
        {nuevo ? null : (
          <span className={s.avisoAuto}>
            <V4Icon name="bell" size={16} />
            Aviso automático <strong>Apagado</strong>
          </span>
        )}
      </ListaCabecera>
      {r.variasMonedas ? (
        <Aviso tono="atencion">
          Hay ventas en varias monedas: los importes no se suman entre sí.
        </Aviso>
      ) : null}

      {nuevo && faltaCuenta ? (
        <Aviso tono="atencion" titulo="Falta la cuenta de depósito">
          <span>Puedes generar la liquidación, pero no hay a dónde transferirla.</span>{' '}
          <V4Button as={Link} href="/settings/payments" variant="primary" className={s.ligaAparte}>
            Agregar la cuenta
          </V4Button>
        </Aviso>
      ) : null}

      {/* Sin liquidaciones, dos ceros gigantes no dicen nada: queda lo que va del mes. */}
      {nuevo && lista.length === 0 && netoMes == null ? null : (
        <div className={`${s.kpis} ${soloMes ? s.kpisUno : netoMes == null ? '' : s.kpisTres}`}>
          {netoMes != null ? (
            <V4Card
              className={`${panel.tarjeta} ${s.kpi} ${soloMes ? s.kpiMes : ''}`}
              data-sobre-mod={soloMes ? '' : undefined}
              aria-label="Mes en curso"
            >
              <span className={s.kpiEtiqueta}>Mes en curso · {enCurso.nombre}</span>
              <Link className={s.kpiValor} href="/reports">
                {pesos(netoMes)}
              </Link>
              <span className={s.kpiNota}>
                {soloMes && cuentaMes
                  ? 'Neto a transferir hasta hoy, sin las ventas que se devolvieron completas.'
                  : 'Neto tras comisión y reembolsos.'}{' '}
                Se liquida al cerrar el mes, desde el {enCurso.desde}.
              </span>
              {soloMes && cuentaMes ? (
                <dl className={s.cuenta}>
                  <div>
                    <dt>Cobrado</dt>
                    <dd>{pesos(cuentaMes.cobrado)}</dd>
                  </div>
                  <div>
                    <dt>Comisión</dt>
                    <dd>{cuentaMes.comision > 0 ? `−${pesos(cuentaMes.comision)}` : pesos(0)}</dd>
                  </div>
                  <div>
                    <dt>Devoluciones parciales</dt>
                    <dd>
                      {cuentaMes.reembolsos > 0 ? `−${pesos(cuentaMes.reembolsos)}` : pesos(0)}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </V4Card>
          ) : null}
          {soloMes ? null : (
            <>
              <V4Card className={`${panel.tarjeta} ${s.kpi} ${s.kpiOscuro}`} aria-label="Por pagar">
                <span className={s.kpiEtiqueta}>Por pagar</span>
                <a className={s.kpiValor} href="#lista-liquidaciones">
                  {r.mismaMoneda ? pesos(r.porPagar) : '—'}
                </a>
                <span className={s.kpiNota}>
                  <V4Tag tone="gold">
                    {r.abiertas}{' '}
                    {r.abiertas === 1 ? 'liquidación abierta' : 'liquidaciones abiertas'}
                  </V4Tag>
                  {r.enContra > 0 && r.mismaMoneda ? (
                    <span>Saldo en contra por descontar {pesos(r.enContra)}</span>
                  ) : null}
                </span>
              </V4Card>
              <V4Card className={`${panel.tarjeta} ${s.kpi}`} aria-label="Pagado">
                <span className={s.kpiEtiqueta}>Pagado</span>
                <a className={s.kpiValor} href="#lista-liquidaciones">
                  {r.mismaMoneda ? pesos(r.pagado) : '—'}
                </a>
                <span className={s.kpiNota}>
                  <V4Tag tone="ok">
                    {r.completadas} {r.completadas === 1 ? 'completada' : 'completadas'}
                  </V4Tag>
                </span>
              </V4Card>
            </>
          )}
        </div>
      )}

      {puedeLiquidar ? (
        <Tarjeta titulo="Generar la liquidación de un mes cerrado" plana>
          <div className={s.generar}>
            <label className={`${panel.campo} ${s.selector}`}>
              <span>Mes</span>
              <select
                value={mes}
                onChange={(e) => {
                  setMes(e.target.value);
                  setErrorAccion(null);
                  setGenerada(null);
                }}
              >
                {meses.map((m) => (
                  <option key={`${m.anio}-${m.mes}`} value={`${m.anio}-${m.mes}`}>
                    {m.etiqueta.charAt(0).toUpperCase() + m.etiqueta.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <V4Button
              variant={nuevo && !faltaCuenta && !mesVacio ? 'primary' : 'secondary'}
              disabled={ocupada === 'generar' || mesVacio}
              onClick={() => void generar()}
            >
              <V4Icon name="receipt" size={18} />
              {ocupada === 'generar' ? 'Generando' : 'Generar liquidación'}
            </V4Button>
          </div>
          {resumenMes ? (
            <p className={s.delMes} role="status">
              {mesVacio ? (
                `Ese mes no tuvo ventas: no hay nada que liquidar. El de ${enCurso.nombre} se genera desde el ${enCurso.desde}.`
              ) : (
                <>
                  Por liquidar: <strong>{pesos(resumenMes.neto)}</strong> de{' '}
                  {resumenMes.ordenes.toLocaleString('es-MX')}{' '}
                  {resumenMes.ordenes === 1 ? 'venta' : 'ventas'}
                </>
              )}
            </p>
          ) : null}
        </Tarjeta>
      ) : null}

      {generada ? (
        <Aviso tono="ok" titulo={`Liquidación de ${generada.periodo.replace('/', ' / ')} generada`}>
          Neto del periodo {pesos(generada.netoDelPeriodo)}
          {generada.saldoArrastrado !== 0
            ? ` · saldo en contra arrastrado ${pesos(generada.saldoArrastrado)}`
            : ''}{' '}
          · {generada.neto > 0 ? 'por pagar' : 'saldo'} {pesos(generada.neto)}
          {generada.saldoArrastrado !== 0
            ? `. Se restaron ${pesos(Math.abs(generada.saldoArrastrado))} de saldos en contra de meses anteriores (devoluciones por encima de las ventas); no se pagan por separado.`
            : ''}
          {generada.neto < 0
            ? ` Queda un saldo en contra de ${pesos(Math.abs(generada.neto))}: no se paga y se resta de la siguiente liquidación.`
            : ''}
        </Aviso>
      ) : null}
      {aviso ? <Aviso tono="ok">{aviso}</Aviso> : null}
      {errorAccion ? <Aviso tono="malo">{errorAccion}</Aviso> : null}

      {/* Con el mes elegido vacío ya se dijo arriba: otra tarjeta vacía sobra. */}
      {lista.length === 0 && nuevo && puedeLiquidar && mesVacio ? null : lista.length === 0 ? (
        <Tarjeta>
          <V4State
            icon="receipt"
            title="Todavía no hay liquidaciones"
            action={
              <V4Button as={Link} href="/reports" variant="secondary">
                Ver reportes
              </V4Button>
            }
          >
            {puedeLiquidar
              ? 'Cuando termine un mes con ventas, genera aquí su liquidación.'
              : nuevo
                ? `La de ${enCurso.nombre} la genera un administrador desde el ${enCurso.desde}. Aquí verás su importe y la referencia del depósito.`
                : 'Aquí salen cuando el administrador genera la de un mes cerrado.'}
          </V4State>
        </Tarjeta>
      ) : (
        <Tarjeta id="lista-liquidaciones" etiqueta="Liquidaciones" plana>
          <table className={panel.tabla}>
            <thead>
              <tr>
                <th scope="col">Periodo</th>
                <th scope="col" className={panel.num}>
                  Bruto
                </th>
                <th scope="col" className={panel.num}>
                  Comisión
                </th>
                <th scope="col" className={panel.num}>
                  Neto
                </th>
                <th scope="col">Estado</th>
                <th scope="col">Referencia</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((l) => {
                const tipo = tipoDe(l);
                const estado = estadoDe(l);
                const pagable = puedeLiquidar && esPagable(l);
                const open = abierta === l.id && pagable;
                const referencia = referencias[l.id] ?? l.referencia ?? '';
                return (
                  <Fragment key={l.id}>
                    <tr className={s.fila} data-abierta={open}>
                      <td className={s.celdaPeriodo}>
                        <button
                          type="button"
                          className={s.celdaBoton}
                          aria-expanded={pagable ? open : undefined}
                          disabled={!pagable}
                          onClick={() => setAbierta(open ? null : l.id)}
                        >
                          <span className={s.periodo}>
                            <strong>{mesDe(l) ?? rangoDe(l)}</strong>
                            <span>{rangoDe(l)}</span>
                            {tipo === 'contra' ? (
                              <span className={s.explica}>
                                Las devoluciones superaron las ventas del periodo. No se paga: se
                                resta de la siguiente.
                              </span>
                            ) : tipo === 'aplicado' ? (
                              <span className={s.explica}>
                                Saldo en contra que ya se restó de una liquidación posterior. No es
                                un pago.
                              </span>
                            ) : tipo === 'cero' ? (
                              <span className={s.explica}>
                                Sin ventas ni devoluciones: no hay nada que pagar.
                              </span>
                            ) : null}
                            {l.mezclada ? (
                              <span>Varias monedas</span>
                            ) : l.moneda && l.moneda !== 'MXN' ? (
                              <span>{l.moneda}</span>
                            ) : null}
                          </span>
                        </button>
                      </td>
                      <td className={`${panel.num} ${s.celdaMeta}`} data-etiqueta="Bruto">
                        {monto(l.bruto, l)}
                      </td>
                      <td
                        className={`${panel.num} ${s.menos} ${s.celdaMeta}`}
                        data-etiqueta="Comisión"
                      >
                        − {monto(l.comision, l)}
                      </td>
                      <td className={`${panel.num} ${panel.fuerte} ${s.celdaNeto}`}>
                        {monto(l.neto, l)}
                      </td>
                      <td className={s.celdaMeta}>
                        <V4Tag
                          tone={(estado.tono === 'neutral' ? 'neutral' : estado.tono) as V4Tone}
                        >
                          {estado.texto}
                        </V4Tag>
                      </td>
                      <td className={s.celdaMeta}>
                        {tipo === 'aplicado' ? (
                          <span className={panel.suave}>
                            Descontado en la liquidación de{' '}
                            {mesDe(lista.find((x) => x.id === descontadaEn(l))) ?? 'después'}
                          </span>
                        ) : tipo === 'contra' ? (
                          <span className={panel.suave}>Se descuenta en la siguiente</span>
                        ) : l.referencia ? (
                          <span className={s.referencia}>{l.referencia}</span>
                        ) : pagable ? (
                          <button
                            type="button"
                            className={panel.accionTexto}
                            onClick={() => setAbierta(l.id)}
                          >
                            <V4Icon name="pencil-simple" size={16} />
                            Capturar y liquidar
                          </button>
                        ) : (
                          <span className={panel.suave}>—</span>
                        )}
                      </td>
                    </tr>
                    {open ? (
                      <tr className={s.detalleFila}>
                        <td colSpan={6}>
                          <div className={s.panelLiquidar}>
                            <div className={s.panelCabeza}>
                              <h3>Liquidar {mesDe(l)?.toLowerCase() ?? 'periodo'}</h3>
                              <p>
                                Neto a transferir <strong>{monto(l.neto, l)}</strong>
                              </p>
                            </div>
                            <label className={`${panel.campo} ${s.panelCampo}`}>
                              <span>Referencia de la transferencia *</span>
                              <input
                                value={referencia}
                                placeholder="Clave de rastreo SPEI"
                                autoComplete="off"
                                onChange={(e) => {
                                  setReferencias((previas) => ({
                                    ...previas,
                                    [l.id]: e.target.value,
                                  }));
                                  setAviso(null);
                                }}
                              />
                              <small>Obligatoria para completar.</small>
                            </label>
                            <div className={s.panelAcciones}>
                              {l.estado === 'PENDING' ? (
                                <V4Button
                                  variant="secondary"
                                  disabled={ocupada === l.id}
                                  onClick={() => void accion(l, 'process')}
                                >
                                  Pasar a proceso
                                </V4Button>
                              ) : null}
                              <V4Button
                                variant="primary"
                                disabled={ocupada === l.id || !referencia.trim()}
                                onClick={() => void accion(l, 'complete')}
                              >
                                Completar liquidación
                              </V4Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Tarjeta>
      )}
    </div>
  );
}
