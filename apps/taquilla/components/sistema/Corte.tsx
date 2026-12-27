'use client';

/**
 * Corte de caja con el sistema único: contar, ver si cuadra y cerrar. Solo pinta: el conteo, el cierre, el retiro, el
 * cambio de cajero, los PIN y la impresión siguen en `app/corte/page.tsx`, los mismos con el interruptor apagado.
 */
import { useState, type ReactNode } from 'react';
import { formatDateTime, formatTicketAmount } from '@boletera/ui';
import { Cabecera, Estado, Glifo } from '@boletera/ui/src/sistema';
import { billLabel, round2, type DenominationCount } from '@/lib/cash';
import type { SessionSummary, ZReport } from '@/lib/pos';
import { hora } from './boletos';
import { CajaMarco } from './CajaMarco';
import { PildoraCaja } from './comunes';
import './caja-sistema.scss';

const BILLETES = [1000, 500, 200, 100, 50, 20] as const;
const MONEDAS = [10, 5, 2, 1, 0.5] as const;

const METODO: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  COMP: 'Cortesía',
  MIXED: 'Mixto',
};

export type ModeloCorte = {
  cargado: boolean;
  cajero: string;
  aviso: string | null;
  reporte: SessionSummary | null;
  /** Ventas sin red, cobros de terminal y, para el gerente, las ventas del turno: los bloques de la caja de hoy. */
  porRevisar: ReactNode;
  ventasDelTurno: ReactNode;
  porDenominacion: boolean;
  onPorDenominacion: (v: boolean) => void;
  cuentas: DenominationCount;
  onCuenta: (denominacion: number, piezas: number) => void;
  total: string;
  onTotal: (v: string) => void;
  hayConteo: boolean;
  /** Corte ciego: el esperado y la diferencia se dicen al cerrar. */
  ciego: boolean;
  esperado: number;
  contado: number;
  diferencia: number;
  pideGerente: boolean;
  /** Efectivo de ventas por revisar, que no entra en el esperado. */
  aparte: number;
  cobroQueFrena: { cash: number; card: number } | null;
  /** Por qué no se puede cerrar; vacío si nada lo impide. */
  bloqueo: readonly string[];
  verVentas: boolean;
  sinRed: boolean;
  cerrando: boolean;
  onRetiro: () => void;
  onCambiarCajero: () => void;
  onCerrar: () => void;
  onCerrarConGerente: () => void;
  cerrado: boolean;
  entregado: boolean;
  /** Lo que quedó dicho en el corte: devoluciones y ventas por revisar. */
  dicho: readonly string[];
  onImprimir: () => void;
  onSalir: () => void;
  onAbrirTurno: () => void;
  cortes: readonly (ZReport & { quien: string })[];
};

const pesos = (n: number) => formatTicketAmount(n);
const enteros = (n: number) => pesos(n).replace(/\.00$/, '');

function Diferencia({ v, pideGerente }: { v: number; pideGerente: boolean }) {
  const titulo = v === 0 ? 'Cuadra' : v < 0 ? `Faltan ${pesos(-v)}` : `Sobran ${pesos(v)}`;
  return (
    <p className={v === 0 ? 'aviso ok' : v < 0 ? 'aviso mal' : 'aviso'} role="status">
      <Glifo nombre={v === 0 ? 'check-circle' : 'warning'} tam={20} />
      <span>
        <b>{titulo}</b>
        {pideGerente ? <span>Para cerrar así hace falta el PIN de un gerente.</span> : null}
      </span>
    </p>
  );
}

function Denominacion({
  valor,
  piezas,
  onCuenta,
}: {
  valor: number;
  piezas: number | undefined;
  onCuenta: ModeloCorte['onCuenta'];
}) {
  const etiqueta = billLabel(valor);
  const n = Number(piezas) || 0;
  return (
    <li className="denom">
      <span>{etiqueta}</span>
      <span className="paso">
        <button
          type="button"
          className="circ"
          aria-label={`Quitar uno de ${etiqueta}`}
          disabled={n <= 0}
          onClick={() => onCuenta(valor, Math.max(0, n - 1))}
        >
          <Glifo nombre="minus" peso="bold" tam={20} />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="0"
          aria-label={`Piezas de ${etiqueta}`}
          value={piezas ?? ''}
          onChange={(e) => onCuenta(valor, Math.max(0, Number(e.target.value) || 0))}
        />
        <button
          type="button"
          className="circ"
          aria-label={`Agregar uno de ${etiqueta}`}
          onClick={() => onCuenta(valor, n + 1)}
        >
          <Glifo nombre="plus" peso="bold" tam={20} />
        </button>
      </span>
      <b>{n > 0 ? enteros(round2(valor * n)) : ''}</b>
    </li>
  );
}

function Conteo({ m }: { m: ModeloCorte }) {
  const [verMonedas, setVerMonedas] = useState(() =>
    MONEDAS.some((d) => Number(m.cuentas[String(d)]) > 0)
  );
  const monedas = round2(MONEDAS.reduce((s, d) => s + d * Number(m.cuentas[String(d)] ?? 0), 0));
  const fila = (d: number) => (
    <Denominacion key={d} valor={d} piezas={m.cuentas[String(d)]} onCuenta={m.onCuenta} />
  );
  return (
    <div className="col">
      <h2>Cuenta el efectivo</h2>
      <div className="seg modo" role="group" aria-label="Método de conteo">
        <button
          type="button"
          className={m.porDenominacion ? 'on' : undefined}
          aria-pressed={m.porDenominacion}
          onClick={() => m.onPorDenominacion(true)}
        >
          Por billete
        </button>
        <button
          type="button"
          className={m.porDenominacion ? undefined : 'on'}
          aria-pressed={!m.porDenominacion}
          onClick={() => m.onPorDenominacion(false)}
        >
          Escribir total
        </button>
      </div>
      {m.porDenominacion ? (
        <ul className="lista denoms">
          {BILLETES.map(fila)}
          <li className="denom monedas">
            <button
              type="button"
              aria-expanded={verMonedas}
              onClick={() => setVerMonedas((v) => !v)}
            >
              <span>Monedas</span>
              <Glifo nombre={verMonedas ? 'caret-down' : 'caret-right'} tam={20} />
            </button>
            <b>{monedas > 0 ? pesos(monedas) : ''}</b>
          </li>
          {verMonedas ? MONEDAS.map(fila) : null}
        </ul>
      ) : (
        <label className="campo total-escrito">
          <span className="vh">Efectivo contado (MXN)</span>
          <input
            id="manual-counted"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            placeholder="Efectivo contado"
            value={m.total}
            onChange={(e) => m.onTotal(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}

function Cierre({ m, r }: { m: ModeloCorte; r: SessionSummary }) {
  const bloqueado = m.bloqueo.length > 0;
  const impide = bloqueado || Boolean(m.cobroQueFrena);
  const razon = m.cobroQueFrena
    ? 'corte-cobro'
    : bloqueado
      ? 'corte-pendientes'
      : m.hayConteo
        ? undefined
        : 'corte-razon';
  return (
    <section className="card ficha conteo" aria-label="Esperado, contado y diferencia">
      <div className="cifras2">
        <div className="fig grande">
          <span>Debe haber</span>
          <b className={m.ciego ? 'falta' : undefined}>
            {m.ciego ? 'Al cerrar' : pesos(m.esperado)}
          </b>
        </div>
        <div className="fig grande">
          <span>Contaste</span>
          <b className={m.hayConteo ? undefined : 'falta'}>
            {m.hayConteo ? pesos(m.contado) : 'Sin contar'}
          </b>
        </div>
      </div>
      {m.hayConteo && !m.ciego ? <Diferencia v={m.diferencia} pideGerente={m.pideGerente} /> : null}
      {m.aparte > 0 ? (
        <p className="sub">
          Aparta {pesos(m.aparte)} de ventas por revisar: ese efectivo no entra en lo que debe
          haber.
        </p>
      ) : r.totalTransactions === 0 ? (
        <p className="sub">Este turno no tiene ventas. Solo cuenta el fondo inicial y cierra.</p>
      ) : null}
      {m.cobroQueFrena ? (
        <p className="aviso mal" id="corte-cobro" role="alert">
          <span>
            <b>Cobro sin cerrar</b>
            <span>
              {m.cobroQueFrena.card > 0
                ? `La terminal cobró ${pesos(m.cobroQueFrena.card)} en una venta sin cerrar. `
                : ''}
              Resuélvelo en Vender: el turno no cierra hasta entonces.
            </span>
          </span>
        </p>
      ) : null}
      {bloqueado ? (
        <div className="aviso mal pendientes" id="corte-pendientes" role="status">
          <span>
            {m.bloqueo.map((t) => (
              <span key={t}>{t}</span>
            ))}
            <span>
              {m.sinRed
                ? 'Sin red el corte no se puede registrar. Puedes salir: las ventas quedan guardadas en esta caja.'
                : m.hayConteo || m.cobroQueFrena
                  ? 'Si no se puede resolver ahora, un gerente cierra el corte con su PIN y un motivo.'
                  : 'Si no se puede resolver ahora, cuenta el efectivo y un gerente cierra el corte.'}
            </span>
          </span>
          <span className="acciones">
            {m.verVentas ? (
              <a className="btn" href="#por-revisar">
                Ver las ventas
              </a>
            ) : null}
            <button
              type="button"
              className="btn"
              disabled={m.sinRed || m.cerrando || !m.hayConteo || Boolean(m.cobroQueFrena)}
              onClick={m.onCerrarConGerente}
            >
              Cerrar con gerente
            </button>
          </span>
        </div>
      ) : null}
      <button
        type="button"
        className="btn pri bloque"
        disabled={m.cerrando || !m.hayConteo || impide}
        aria-describedby={razon}
        onClick={m.onCerrar}
      >
        <Glifo nombre="lock-simple" tam={20} />
        <span>{m.cerrando ? 'Cerrando corte' : 'Cerrar corte'}</span>
      </button>
      {razon === 'corte-razon' ? (
        <p className="sub centro" id="corte-razon">
          Cuenta el efectivo para cerrar
        </p>
      ) : null}
      <div className="cifras2">
        <button type="button" className="btn lin" onClick={m.onRetiro}>
          Retiro
        </button>
        <button
          type="button"
          className="btn lin"
          disabled={!m.hayConteo || impide}
          aria-describedby={razon}
          onClick={m.onCambiarCajero}
        >
          Cambiar cajero
        </button>
      </div>
    </section>
  );
}

function Desglose({ m, r }: { m: ModeloCorte; r: SessionSummary }) {
  const metodos = Object.entries(r.byMethod ?? {}).filter(([, a]) => Number(a) > 0);
  const filas: [string, string][] = [['Fondo inicial', pesos(r.openingCash)]];
  if (r.cashSales != null) filas.push(['Efectivo vendido', pesos(r.cashSales)]);
  if (Number(r.efectivoSinBoleto) > 0) {
    filas.push(['Efectivo cobrado sin boleto', pesos(Number(r.efectivoSinBoleto))]);
  }
  if (Number(r.devueltoEnCaja) > 0) {
    filas.push(['Devuelto del cajón', `−${pesos(Number(r.devueltoEnCaja))}`]);
  }
  const retiros = r.dropsTotal ?? 0;
  filas.push(['Retiros', `${retiros > 0 ? '−' : ''}${pesos(retiros)}`]);
  if (Number(r.devolucionesSinPin) > 0) {
    filas.push(['Devoluciones sin PIN', String(Number(r.devolucionesSinPin))]);
  }
  if (Number(r.devolucionesPorRegistrar) > 0) {
    filas.push(['Devoluciones por registrar', pesos(Number(r.devolucionesPorRegistrar))]);
  }
  return (
    <section className="card ficha desglose">
      <h2>{m.ciego ? 'Tu turno' : 'De dónde sale'}</h2>
      <dl>
        {filas.map(([t, v]) => (
          <div key={t}>
            <dt>{t}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h2>Ventas por forma de pago</h2>
      <dl>
        {metodos.length ? (
          metodos.map(([clave, a]) => (
            <div key={clave}>
              <dt>{METODO[clave] ?? clave}</dt>
              <dd>{pesos(Number(a))}</dd>
            </div>
          ))
        ) : (
          <div>
            <dt>Tarjeta</dt>
            <dd>{pesos(r.cardSales)}</dd>
          </div>
        )}
        <div>
          <dt>Boletos de cortesía</dt>
          <dd>{r.compCount ?? 0}</dd>
        </div>
      </dl>
    </section>
  );
}

function Terminado({ m }: { m: ModeloCorte }) {
  return (
    <section className="card ficha corte-fin">
      <div className="enc">
        <h2>{m.entregado ? 'Turno entregado' : 'Turno cerrado'}</h2>
        <span className="pill ok">Guardado</span>
      </div>
      <div className="cifras2">
        <div className="fig grande">
          <span>Debía haber</span>
          <b>{pesos(m.esperado)}</b>
        </div>
        <div className="fig grande">
          <span>Contaste</span>
          <b>{pesos(m.contado)}</b>
        </div>
      </div>
      <Diferencia v={m.diferencia} pideGerente={false} />
      {m.dicho.map((t) => (
        <p key={t} className="sub">
          {t}
        </p>
      ))}
      <button type="button" className="btn pri bloque" onClick={m.onImprimir}>
        <Glifo nombre="receipt" tam={20} />
        <span>Imprimir corte</span>
      </button>
      <button type="button" className="btn lin bloque" onClick={m.onSalir}>
        Salir
      </button>
    </section>
  );
}

export function Corte({ m }: { m: ModeloCorte }) {
  const r = m.reporte;
  const sub = [m.cajero, r?.startTime ? `abierta ${hora(r.startTime)}` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <CajaMarco activo="/corte" clase="p-corte">
      {(caja) => (
        <>
          <Cabecera
            titulo="Corte de caja"
            sub={sub}
            acciones={m.cerrado ? null : <PildoraCaja caja={caja} />}
          />
          {m.aviso ? (
            <p className="aviso suelto" role="status">
              <span>
                <b>{m.aviso}</b>
              </span>
            </p>
          ) : null}
          {m.porRevisar ? <div className="revisar">{m.porRevisar}</div> : null}
          {!m.cargado ? (
            <div className="card esq" role="status" aria-label="Cargando el turno">
              <span />
              <span />
              <span />
            </div>
          ) : m.cerrado ? (
            <Terminado m={m} />
          ) : !r ? (
            <Estado
              glifo="calculator"
              titulo="No hay turno abierto"
              acciones={
                <button type="button" className="btn pri" onClick={m.onAbrirTurno}>
                  Abrir turno
                </button>
              }
            >
              Abre turno con tu fondo inicial para vender.
            </Estado>
          ) : (
            <div className="dos corte">
              <Conteo m={m} />
              <div className="col">
                <Cierre m={m} r={r} />
                <Desglose m={m} r={r} />
              </div>
            </div>
          )}
          {r?.cashDrops?.length && !m.cerrado ? (
            <>
              <h2 className="sec">Retiros del turno</h2>
              <ul className="lista">
                {r.cashDrops.map((d, i) => (
                  <li key={d.at ?? i}>
                    <div className="fila">
                      <span className="tx">
                        <b className="tt">{pesos(Number(d.amount))}</b>
                        <span>{d.note || 'Sin nota'}</span>
                      </span>
                      <span className="sub">{d.at ? hora(d.at) : ''}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {m.ventasDelTurno ? <div className="revisar">{m.ventasDelTurno}</div> : null}
          {m.cargado && m.cortes.length > 0 ? (
            <>
              <h2 className="sec">Cortes anteriores</h2>
              <ul className="lista">
                {m.cortes.map((z) => {
                  const dif = z.variance;
                  return (
                    <li key={z.id}>
                      <div className="fila">
                        <span className="tx">
                          <b className="tt">
                            {z.closedAt ? formatDateTime(z.closedAt) : z.id.slice(0, 8)}
                          </b>
                          <span>{z.quien}</span>
                          {z.pendientes ? (
                            <span>
                              Con {z.pendientes.cuantas} por revisar, {pesos(z.pendientes.total)}
                            </span>
                          ) : null}
                        </span>
                        {dif == null || !Number.isFinite(dif) ? (
                          <span className="pill">Sin dato</span>
                        ) : dif === 0 ? (
                          <span className="pill ok">Cuadró</span>
                        ) : (
                          <span className={dif > 0 ? 'pill warn' : 'pill bad'}>
                            {dif > 0 ? `Sobró ${pesos(dif)}` : `Faltó ${pesos(-dif)}`}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </>
      )}
    </CajaMarco>
  );
}
