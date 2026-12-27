'use client';

/**
 * Buscar una venta con el sistema único. Solo dibuja: buscar, reimprimir, anular, cambiar y sus atajos siguen en
 * `app/buscar/page.tsx`, que arma el modelo.
 */
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { salePaymentLabel } from '@boletera/shared';
import { formatTicketAmount } from '@boletera/ui';
import { Cabecera, Glifo } from '@boletera/ui/src/sistema';
import { SendTickets } from '@/components/SendTickets';
import { EscanerCamara } from '@/components/v5/EscanerCamara';
import { fetchSessionSummary, getSessionId, type SessionSummary } from '@/lib/pos';
import { boletoDe, hora } from './boletos';
import { CajaMarco } from './CajaMarco';
import { PildoraCaja } from './comunes';
import './caja-sistema.scss';

export type OrdenBuscada = {
  status: string;
  eventTitle?: string;
  seatInfo?: string;
  orderId?: string;
  publicId?: string;
  paymentMethod?: string;
  paymentParts?: { method: string; amount: number }[];
  total?: number;
  tickets?: { code: string; status: string; seatInfo: string }[];
};

export type ModeloBuscar = {
  q: string;
  buscador: RefObject<HTMLInputElement | null>;
  onQ: (q: string) => void;
  onBuscar: (e: FormEvent) => void;
  onEscaneado: (codigo: string) => void;
  cargando: boolean;
  error: string;
  aviso: string | null;
  resultado: OrdenBuscada | null;
  /** «Dinero devuelto · …» cuando la orden ya se reembolsó. */
  devuelta: { titulo: string; texto: string } | null;
  recientes: SessionSummary['recentSales'];
  puedeOperar: boolean;
  anulada: boolean;
  estadoDe: (status: string) => string;
  formaDe: (metodo: string, partes?: OrdenBuscada['paymentParts']) => string;
  onReciente: (folio: string) => void;
  onImprimir: () => void;
  onAnular: () => void;
  onCambiar: () => void;
};

type Reciente = SessionSummary['recentSales'][number] & {
  buyerEmail?: string | null;
};

export function Buscar({ m }: { m: ModeloBuscar }) {
  const [turno, setTurno] = useState<{ ventas: number; cortesias: number } | null>(null);
  const ficha = useRef<HTMLElement>(null);

  // Cuántas ventas lleva el turno (sin dinero: el corte es a ciegas).
  const recientes = m.recientes;
  useEffect(() => {
    const id = getSessionId();
    if (!id || !navigator.onLine) return;
    let vivo = true;
    fetchSessionSummary(id)
      .then((d) => {
        if (vivo) setTurno({ ventas: d.totalTransactions, cortesias: d.compCount ?? 0 });
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [recientes]);

  const buscador = m.buscador;
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) buscador.current?.focus();
  }, [buscador]);

  const r = m.resultado;
  const folio = r?.publicId;
  useEffect(() => {
    if (folio && window.matchMedia('(max-width: 599px)').matches) {
      ficha.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [folio]);

  const reciente = recientes.find((s) => s.publicId === folio);
  const varios = new Set(recientes.map((s) => s.eventTitle)).size > 1;
  const n = r?.tickets?.length ?? 0;
  // Por folio, el API contesta con `ORDER` en vez de un lugar: ahí nadie escaneó un boleto.
  const escaneado = r?.seatInfo && r.seatInfo !== 'ORDER' ? boletoDe(r.seatInfo) : null;

  return (
    <CajaMarco activo="/buscar" clase="p-buscar">
      {(caja) => (
        <>
          <Cabecera
            titulo="Buscar"
            sub="Cualquier venta: folio o código del boleto"
            acciones={<PildoraCaja caja={caja} />}
          />
          <form className="busca" onSubmit={m.onBuscar} role="search">
            <label className="campo">
              <Glifo nombre="magnifying-glass" tam={20} />
              <span className="vh">Folio o código</span>
              <input
                ref={m.buscador}
                id="lookup-input"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                placeholder="Folio o código"
                value={m.q}
                onChange={(e) => m.onQ(e.target.value)}
              />
            </label>
            <div className="escaner">
              <EscanerCamara
                onCodigo={m.onEscaneado}
                onEscribir={() => m.buscador.current?.focus()}
              />
            </div>
            <button type="submit" className="vh" disabled={m.cargando}>
              Buscar
            </button>
          </form>

          {m.aviso ? (
            <p className="aviso" role="status">
              <span>
                <b>{m.aviso}</b>
              </span>
            </p>
          ) : null}
          {m.cargando ? (
            <p className="sub" role="status">
              Buscando…
            </p>
          ) : null}
          {m.error ? (
            <p className="aviso mal" role="alert">
              <span>
                <b>{m.error}</b>
              </span>
            </p>
          ) : null}

          {turno ? (
            <section className="card turno-figs">
              <div className="fig">
                <span>Ventas</span>
                <b>{turno.ventas}</b>
              </div>
              <div className="fig">
                <span>Cortesías</span>
                <b>{turno.cortesias}</b>
              </div>
            </section>
          ) : null}

          <div className="dos">
            <div className="col">
              <h2>Ventas de este turno</h2>
              {recientes.length === 0 ? (
                <p className="sub">
                  Aún no hay ventas en este turno. Las que hagas salen aquí para reimprimir, anular
                  o cambiar con un toque.
                </p>
              ) : (
                <ul className="lista">
                  {(recientes as Reciente[]).map((s) => (
                    <li key={s.orderId} className={s.publicId === folio ? 'on' : undefined}>
                      <button
                        type="button"
                        className="fila"
                        aria-current={s.publicId === folio ? 'true' : undefined}
                        onClick={() => m.onReciente(s.publicId)}
                      >
                        <span className="tx">
                          {/* Sin la llave (perfil que no ve compradores) no se dice que fue de mostrador. */}
                          <b className="tt">
                            {s.buyerEmail === undefined
                              ? s.eventTitle
                              : s.buyerEmail || 'Público de mostrador'}
                          </b>
                          <span>
                            {s.publicId} · {hora(s.createdAt)} · {salePaymentLabel(s)}
                          </span>
                          {varios ? <span>{s.eventTitle}</span> : null}
                        </span>
                        <span className="q">
                          {/* Con el corte a ciegas, lo vendido en efectivo llega sin monto. */}
                          <b>{s.total == null ? '—' : formatTicketAmount(s.total)}</b>
                          <span className={s.isComp ? 'pill info' : 'pill ok'}>
                            {s.isComp ? 'Cortesía' : 'Cobrada'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {r ? (
              <section className="card ficha" aria-label="Detalle de la venta" ref={ficha}>
                <div className="enc">
                  <h2>{r.publicId ?? 'Orden'}</h2>
                  {m.devuelta ? (
                    <span className="pill bad">Reembolsada</span>
                  ) : (
                    <span
                      className={
                        r.status === 'COMPLETED' ? 'pill ok' : m.anulada ? 'pill bad' : 'pill warn'
                      }
                    >
                      {m.estadoDe(r.status)}
                    </span>
                  )}
                </div>
                <p className="sub">
                  {[
                    reciente ? hora(reciente.createdAt) : '',
                    r.eventTitle,
                    r.paymentMethod ? m.formaDe(r.paymentMethod, r.paymentParts) : '',
                    r.total != null ? formatTicketAmount(r.total) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {m.devuelta ? (
                  <p className="aviso mal" role="status">
                    <span>
                      <b>{m.devuelta.titulo}</b>
                      <span>{m.devuelta.texto}</span>
                    </span>
                  </p>
                ) : null}
                {escaneado ? (
                  <p className="aviso" role="status">
                    <Glifo nombre="qr-code" tam={20} />
                    <span>
                      <b>Boleto escaneado</b>
                      <span>
                        {escaneado.zona} · {escaneado.linea}
                      </span>
                    </span>
                  </p>
                ) : null}
                {n > 0 ? (
                  <ul>
                    {r.tickets!.map((t) => {
                      const b = boletoDe(t.seatInfo);
                      return (
                        <li className="bol" key={t.code}>
                          <span className="bq" aria-hidden="true">
                            {b.numero ?? <Glifo nombre="ticket" tam={20} />}
                          </span>
                          <span className="tx">
                            <b className="tt">{b.zona}</b>
                            <span>{b.linea}</span>
                            <code>{t.code}</code>
                          </span>
                          {t.status === 'SOLD' ? null : (
                            <span className="pill warn">{m.estadoDe(t.status)}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}

                {m.puedeOperar && r.orderId ? (
                  <div className="envio">
                    <SendTickets
                      orderId={r.orderId}
                      eventTitle={r.eventTitle ?? 'tu evento'}
                      heading="Entregar al comprador"
                    />
                  </div>
                ) : null}
                {!m.puedeOperar && m.anulada ? (
                  <p className="sub">Esta orden ya está anulada: sus boletos no valen.</p>
                ) : null}

                {r.orderId && !m.anulada ? (
                  <button type="button" className="btn pri bloque al-fondo" onClick={m.onImprimir}>
                    <Glifo nombre="ticket" tam={20} />
                    <span>
                      {n > 0 ? `Reimprimir ${n} ${n === 1 ? 'boleto' : 'boletos'}` : 'Reimprimir'}
                    </span>
                  </button>
                ) : null}
                {m.puedeOperar ? (
                  <>
                    <button type="button" className="btn lin bloque" onClick={m.onCambiar}>
                      <Glifo nombre="arrow-clockwise" tam={20} />
                      <span>Cambiar boletos (pide PIN)</span>
                    </button>
                    <button type="button" className="btn lin bloque" onClick={m.onAnular}>
                      <Glifo nombre="lock-simple" tam={20} />
                      <span>Anular (pide PIN de gerente)</span>
                    </button>
                  </>
                ) : null}
              </section>
            ) : null}
          </div>
        </>
      )}
    </CajaMarco>
  );
}
