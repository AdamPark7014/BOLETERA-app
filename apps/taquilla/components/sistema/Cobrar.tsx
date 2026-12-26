'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Glifo, Icono3D } from '@boletera/ui/src/sistema';
import { formatTicketAmount } from '@boletera/ui';
import { cartelDe, dibujoDeFuncion } from '@/lib/arte-evento';
import { AVISO_SIN_RED } from '@/lib/forma-de-cobro';
import type { PayMethod } from '@/components/v5/tipos-venta';
import { Avisos, Pasos, PildoraCaja, type Caja } from './comunes';
import { asientoDe, lineaAsiento, resumenLugares } from './lugares-texto';
import type { ModeloVenta } from './modelo';

const METODOS: { id: PayMethod; icono: string; texto: string; tecla: string }[] = [
  { id: 'CASH', icono: 'efectivo', texto: 'Efectivo', tecla: 'E' },
  { id: 'CARD', icono: 'tarjeta', texto: 'Tarjeta', tecla: 'T' },
  { id: 'MIXED', icono: 'mixto', texto: 'Mixto', tecla: 'X' },
  { id: 'COMP', icono: 'cortesia', texto: 'Cortesía', tecla: 'C' },
];

const MOTIVOS = [
  { value: 'house', label: 'Casa' },
  { value: 'press', label: 'Prensa' },
  { value: 'sponsor', label: 'Patrocinio' },
  { value: 'ops', label: 'Operación' },
];

/** Paso 3: cómo paga y cuánto. El total es el del servidor; aquí no se calcula ningún cargo. */
export function Cobrar({ m, caja }: { m: ModeloVenta; caja: Caja }) {
  const [otro, setOtro] = useState(false);
  const campoOtro = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (otro) campoOtro.current?.focus();
  }, [otro]);

  const asientos = useMemo(() => {
    const porId = new Map<string, { id: string; label?: string; row?: string }>();
    for (const sec of m.mapData?.sections ?? [])
      for (const s of sec.seats ?? []) porId.set(s.id, s);
    return m.hayPlano ? m.elegidas.map((id) => porId.get(id) ?? { id }) : [];
  }, [m.mapData, m.elegidas, m.hayPlano]);
  const zona = m.oferta?.name ?? m.oferta?.zone ?? 'General';
  const lugares = [
    zona,
    resumenLugares(asientos) || `${m.cantidad} ${m.cantidad === 1 ? 'boleto' : 'boletos'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const esEfectivo = m.metodo === 'CASH';
  const total =
    m.metodo === 'COMP'
      ? formatTicketAmount(0)
      : m.cotizando
        ? 'Calculando…'
        : formatTicketAmount(m.total);
  // Dos billetes arriba del total y «Exacto»; lo demás se escribe.
  const billetes = m.billetes.filter((b) => b > m.total + 0.009).slice(0, 2);
  const recibidoNum = Number(m.recibido);
  // Sin teclear nada, la venta toma el importe exacto (igual que hoy).
  const exacto = m.recibido === '' || Math.abs(recibidoNum - m.total) < 0.009;
  const confirmar =
    m.metodo === 'COMP'
      ? 'Confirmar cortesía'
      : m.confirmando
        ? 'Confirmando…'
        : m.cambioDeTotal
          ? `Confirmar total ${formatTicketAmount(m.cambioDeTotal.ahora)}`
          : m.porConfirmarTotal || m.tarjetaSinRed
            ? 'Confirmar total'
            : `Confirmar cobro ${m.cotizando ? '' : formatTicketAmount(m.total)}`;
  const quieta = m.cobrando || m.confirmando;
  const conTerminal = m.metodo === 'CARD' || m.metodo === 'MIXED';
  // Lo que se ve aquí es lo que se enseña con la venta ya congelada.
  useLayoutEffect(() => {
    m.terminal.vista.current = {
      lugares,
      cartel: m.evento ? cartelDe(m.evento) : undefined,
      desglose: {
        zona: asientos.length ? `${zona} · General` : zona,
        precio: m.precio,
        filas: asientos.map((a) => ({ numero: asientoDe(a).numero, texto: lineaAsiento(a) })),
        cuentas: [
          { label: 'Boletos', amount: m.subtotal },
          ...(m.extras.some((x) => x.label === 'Cargo por servicio')
            ? []
            : [{ label: 'Cargo por servicio en taquilla', amount: 0 }]),
          ...m.extras,
        ],
      },
    };
  });

  return (
    <>
      <header className="cab cob">
        <button
          type="button"
          className="circ"
          aria-label="Volver a los lugares"
          disabled={quieta}
          onClick={m.onVolverALugares}
        >
          <Glifo nombre="caret-left" peso="bold" />
        </button>
        <h1>Cobrar</h1>
        <Pasos paso={3} />
        <div className="acc">
          {m.reloj ? (
            <span className="pill warn" role="timer">
              <Glifo nombre="clock-countdown" peso="bold" tam={16} />
              Apartado {m.reloj}
            </span>
          ) : null}
          <PildoraCaja caja={caja} />
        </div>
      </header>
      <Avisos m={m.tarjetaSinRed ? { ...m, sinRed: false } : m} />
      {m.tarjetaSinRed && conTerminal ? (
        <div className="avisos-v">
          <div className="aviso mal" role="alert">
            <span>
              <b>{AVISO_SIN_RED}</b>
              <span>Tarjeta y mixto necesitan señal.</span>
            </span>
          </div>
        </div>
      ) : conTerminal && m.cambioDeTotal ? (
        <div className="avisos-v">
          <div className="aviso" role="alert">
            <span>
              <b>El total cambió: ahora son {formatTicketAmount(m.cambioDeTotal.ahora)}</b>
              <span>
                Antes decía {formatTicketAmount(m.cambioDeTotal.antes)}. No se tocó la terminal:
                revísalo con la persona antes de seguir.
              </span>
            </span>
          </div>
        </div>
      ) : conTerminal && m.noPaso ? (
        <div className="avisos-v">
          <div className="aviso" role="alert">
            <span>
              <b>No pasó: no se cobró nada</b>
              <span>Los lugares siguen apartados. Intenta otra vez o cambia la forma de pago.</span>
            </span>
          </div>
        </div>
      ) : null}
      {m.evento ? (
        <section className="card franja cb">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cartelDe(m.evento)}
            alt=""
            width={48}
            height={48}
            onError={(e) => (e.currentTarget.src = dibujoDeFuncion(m.evento!))}
          />
          <span className="tx">
            <span>
              {m.cuando(m.evento)} · {m.evento.title}
            </span>
            <b className="tt">{lugares}</b>
          </span>
          <button type="button" className="btn lin" disabled={quieta} onClick={m.onVolverALugares}>
            Cambiar
          </button>
        </section>
      ) : null}
      <div className="cobro">
        <p className="total">
          <span>Total a cobrar</span>
          <b aria-live="polite">{total}</b>
        </p>
        <section className="izq">
          <h2 className="como">¿Cómo paga?</h2>
          <div className="metodos" role="radiogroup" aria-label="Forma de pago">
            {METODOS.map((x) => {
              const pronto = x.id === 'MIXED' && m.metodo !== 'MIXED';
              const precio =
                x.id === 'CASH' || x.id === 'CARD' ? m.totalesPorMetodo?.[x.id] : undefined;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={m.metodo === x.id}
                  className={m.metodo === x.id ? 'on' : undefined}
                  disabled={pronto || quieta}
                  title={pronto ? 'Pago mixto: pronto' : `${x.texto} (${x.tecla})`}
                  onClick={() => m.onMetodo(x.id)}
                >
                  <Icono3D id={x.icono} tam={40} />
                  <span>{x.texto}</span>
                  {pronto ? <small className="pronto">Pronto</small> : null}
                  {precio ? (
                    <small className="precio">{formatTicketAmount(Number(precio))}</small>
                  ) : null}
                  {x.id === 'COMP' ? (
                    <span className="lk">
                      <Glifo nombre="lock-simple" peso="fill" tam={16} />
                      <span className="vh">, pide PIN de supervisor</span>
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {esEfectivo ? (
            <>
              <h2>¿Con cuánto paga?</h2>
              <div className="billetes">
                <button
                  type="button"
                  className={exacto && !otro ? 'on' : undefined}
                  aria-pressed={exacto && !otro}
                  disabled={m.cotizando}
                  onClick={() => {
                    setOtro(false);
                    m.onRecibido(String(m.total));
                  }}
                >
                  Exacto
                </button>
                {billetes.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={!otro && recibidoNum === b ? 'on' : undefined}
                    aria-pressed={!otro && recibidoNum === b}
                    onClick={() => {
                      setOtro(false);
                      m.onRecibido(String(b));
                    }}
                  >
                    ${b.toLocaleString('es-MX')}
                  </button>
                ))}
                <button
                  type="button"
                  className={otro ? 'on' : undefined}
                  aria-pressed={otro}
                  onClick={() => {
                    setOtro(true);
                    m.onRecibido('');
                  }}
                >
                  Otro
                </button>
              </div>
              {otro ? (
                <label className="campo otro">
                  <span>Recibido</span>
                  <input
                    ref={campoOtro}
                    inputMode="decimal"
                    value={m.recibido}
                    aria-label="Efectivo recibido"
                    onChange={(e) =>
                      m.onRecibido(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))
                    }
                  />
                </label>
              ) : null}
              <p className="recibido">
                <span>Recibido</span>
                <b>{formatTicketAmount(m.efectivo.received)}</b>
              </p>
              <div className="teclado" role="group" aria-label="Teclado del efectivo">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      if (t === '00') {
                        m.onTecla('0');
                        m.onTecla('0');
                      } else m.onTecla(t);
                    }}
                  >
                    {t}
                  </button>
                ))}
                <button type="button" aria-label="Borrar" onClick={() => m.onTecla('⌫')}>
                  <Glifo nombre="backspace" peso="bold" />
                </button>
              </div>
            </>
          ) : null}

          {conTerminal ? (
            <div className="estado-pago" role="status">
              <b className="tt">
                {m.metodo === 'MIXED' ? 'Cobro mixto con terminal' : 'Cobro con terminal bancaria'}
              </b>
              <span>
                {m.tarjetaSinRed
                  ? 'La terminal no se puede usar sin confirmar el total.'
                  : m.porConfirmarTotal
                    ? 'Primero confirma el total. Todavía no pases la tarjeta.'
                    : 'La terminal ya cobró: falta registrar la venta. No vuelvas a cobrar.'}
              </span>
            </div>
          ) : null}

          {m.metodo === 'COMP' ? (
            <div className="estado-pago">
              <b className="tt">
                {m.autorizada ? 'Cortesía autorizada' : 'Falta el PIN de gerente'}
              </b>
              <label className="campo">
                <span>Motivo</span>
                <select value={m.motivo} onChange={(e) => m.onMotivo(e.target.value)}>
                  {MOTIVOS.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              {m.autorizada ? null : (
                <button type="button" className="btn lin" onClick={() => m.onMetodo('COMP')}>
                  Escribir el PIN
                </button>
              )}
            </div>
          ) : null}
        </section>

        {esEfectivo ? (
          <p
            className={
              m.efectivo.sufficient ? 'cambio' : m.recibido ? 'cambio falta' : 'cambio vacio'
            }
            aria-live="polite"
          >
            <span>{m.efectivo.sufficient ? 'Cambio' : 'Faltan'}</span>
            <b>
              {formatTicketAmount(m.efectivo.sufficient ? m.efectivo.change : m.efectivo.missing)}
            </b>
            <em>Recibido {formatTicketAmount(m.efectivo.received)}</em>
          </p>
        ) : null}

        <section className="card desg">
          <h2>
            {m.cantidad} {m.cantidad === 1 ? 'boleto' : 'boletos'}
          </h2>
          {asientos.length ? (
            <ul>
              {asientos.map((a) => (
                <li className="bol" key={a.id}>
                  <span className="bq">{asientoDe(a).numero}</span>
                  <span className="tx">
                    <b className="tt">{lineaAsiento(a)}</b>
                    <span>{zona} · General</span>
                  </span>
                  <b>{formatTicketAmount(m.precio)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="linea-gral">
              <span>
                {m.cantidad} × {zona}
              </span>
              <b>{formatTicketAmount(m.precio)} c/u</b>
            </p>
          )}
          <dl>
            <div>
              <dt>Boletos</dt>
              <dd>
                {m.cotizando ? '…' : formatTicketAmount(m.metodo === 'COMP' ? 0 : m.subtotal)}
              </dd>
            </div>
            {m.extras.some((x) => x.label === 'Cargo por servicio') || m.cotizando ? null : (
              <div>
                <dt>Cargo por servicio en taquilla</dt>
                <dd>{formatTicketAmount(0)}</dd>
              </div>
            )}
            {m.extras.map((x) => (
              <div key={x.label}>
                <dt>{x.label}</dt>
                <dd>{formatTicketAmount(x.amount)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="pie-final">
          {m.toast ? (
            <p className="toast-f" role="status">
              {m.toast}
            </p>
          ) : m.razon && !m.puedeCobrar && !m.cotizando ? (
            <p className="imp razon">{m.razon}</p>
          ) : (
            <p className="imp">
              <Glifo nombre={caja.impresora ? 'check-circle' : 'receipt'} peso="fill" />
              <span>
                {caja.impresora
                  ? `Impresora de ${caja.terminal} lista`
                  : 'Impresión desde este equipo'}
                {` · ${m.cantidad === 1 ? 'sale 1 boleto' : `salen ${m.cantidad} boletos`}`}
              </span>
            </p>
          )}
          <button
            type="button"
            className="btn pri final"
            disabled={
              quieta ||
              m.cotizando ||
              (m.tarjetaSinRed && conTerminal) ||
              (!m.puedeCobrar && m.metodo !== 'COMP')
            }
            onClick={m.onCobrar}
          >
            {m.cobrando ? 'Cobrando…' : confirmar}
          </button>
        </div>
      </div>
    </>
  );
}
