'use client';

/**
 * Entregar boletos con el sistema único. Solo dibuja: buscar, escanear, entregar e imprimir siguen en
 * `app/willcall/page.tsx`, que arma el modelo.
 */
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { eventWhen } from '@boletera/shared';
import { formatEventDate, formatTicketAmount } from '@boletera/ui';
import { Cabecera, Estado, Glifo } from '@boletera/ui/src/sistema';
import { EscanerCamara } from '@/components/v5/EscanerCamara';
import { CajaMarco } from './CajaMarco';
import { Partes, PildoraCaja } from './comunes';
import { boletoDe, estadoBoleto, hora, iniciales2, lugaresDe } from './boletos';
import './caja-sistema.scss';

export type CompraEntrega = {
  orderId: string;
  publicId: string;
  buyerName: string;
  buyerEmail: string;
  total: number;
  eventTitle: string;
  eventStartsAt?: string | null;
  channel?: string | null;
  pickedUpAt: string | null;
  tickets: { code: string; seatInfo: string; status: string }[];
};

export type ModeloEntrega = {
  q: string;
  buscador: RefObject<HTMLInputElement | null>;
  onQ: (q: string) => void;
  onBuscar: (e?: FormEvent) => void;
  onEscaneado: (codigo: string) => void;
  onVerPendientes: () => void;
  /** Lo de la lista es una búsqueda (si no, es lo pendiente de las próximas funciones). */
  buscado: boolean;
  /** Ya llegó lo pendiente. */
  cargado: boolean;
  cargando: boolean;
  filas: readonly CompraEntrega[];
  elegida: CompraEntrega | null;
  verificada: boolean;
  aviso: string | null;
  onElegir: (orderId: string) => void;
  onVerificar: () => void;
  onEntregar: (orderId: string) => void;
  onImprimir: (orderId: string) => void;
};

const boletos = (n: number) => `${n} ${n === 1 ? 'boleto' : 'boletos'}`;

function dia(iso?: string | null): string {
  if (!iso) return '';
  const w = eventWhen(iso, null);
  if (!w) return '';
  return w.today ? 'Hoy' : formatEventDate(iso, w.zone);
}

function canal(c?: string | null): string {
  if (c === 'WEB') return 'pagada en la web';
  if (c === 'MOBILE') return 'pagada en la app';
  if (c === 'PHONE') return 'pagada por teléfono';
  if (c === 'TAQUILLA') return 'pagada en taquilla';
  return 'pagada';
}

export function Entregar({ m }: { m: ModeloEntrega }) {
  const [porEntregar, setPorEntregar] = useState<number | null>(null);
  const escaner = useRef<HTMLDivElement>(null);
  const ficha = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!m.buscado && m.cargado) setPorEntregar(m.filas.filter((f) => !f.pickedUpAt).length);
  }, [m.buscado, m.cargado, m.filas]);

  // Foco al abrir solo con teclado y ratón: en teléfono el teclado taparía la lista.
  const buscador = m.buscador;
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) buscador.current?.focus();
  }, [buscador]);

  const eventos = new Set(m.filas.map((f) => f.eventTitle));
  const unSoloEvento = eventos.size === 1;
  const primera = m.filas[0];
  const sub = m.buscado
    ? m.cargando
      ? 'Buscando…'
      : `${m.filas.length} ${m.filas.length === 1 ? 'resultado' : 'resultados'}`
    : !m.cargado
      ? 'Cargando lo pendiente…'
      : [
          m.filas.length >= 20 ? '20 o más por entregar' : `${porEntregar ?? 0} por entregar`,
          unSoloEvento ? dia(primera?.eventStartsAt) : '',
          unSoloEvento ? primera?.eventTitle : '',
        ];

  const abrirCamara = () => escaner.current?.querySelector('button')?.click();
  const elegir = (id: string) => {
    m.onElegir(id);
    if (window.matchMedia('(max-width: 599px)').matches) {
      window.setTimeout(() => ficha.current?.scrollIntoView({ block: 'nearest' }), 0);
    }
  };

  const e = m.elegida;
  return (
    <CajaMarco activo="/willcall" clase="p-entregar">
      {(caja) => (
        <>
          <Cabecera
            titulo="Entregar"
            sub={<Partes de={sub} />}
            acciones={<PildoraCaja caja={caja} />}
          />
          <form className="busca" onSubmit={m.onBuscar} role="search">
            <label className="campo">
              <Glifo nombre="magnifying-glass" tam={20} />
              <span className="vh">Buscar compra</span>
              <input
                ref={m.buscador}
                id="willcall-q"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                placeholder="Nombre, correo o folio"
                value={m.q}
                onChange={(ev) => m.onQ(ev.target.value)}
              />
            </label>
            <div className="escaner" ref={escaner}>
              <EscanerCamara
                onCodigo={m.onEscaneado}
                onEscribir={() => m.buscador.current?.focus()}
              />
            </div>
          </form>
          {m.aviso ? (
            <p className="aviso mal" role="status">
              <span>
                <b>{m.aviso}</b>
              </span>
            </p>
          ) : null}

          {m.buscado && !m.cargando && m.filas.length === 0 ? (
            <Estado
              glifo="magnifying-glass"
              titulo={`Ninguna compra con «${m.q.trim()}»`}
              acciones={
                <>
                  <button type="button" className="btn pri" onClick={abrirCamara}>
                    <Glifo nombre="qr-code" tam={20} />
                    <span>Escanear código</span>
                  </button>
                  <button type="button" className="btn lin" onClick={m.onVerPendientes}>
                    {porEntregar ? `Ver las ${porEntregar}` : 'Ver lo pendiente'}
                  </button>
                </>
              }
            >
              Revisa el nombre o busca con el folio o el correo de la compra.
            </Estado>
          ) : !m.buscado && m.cargado && m.filas.length === 0 ? (
            <Estado
              glifo="package"
              titulo="No hay boletos por entregar"
              acciones={
                <button type="button" className="btn lin" onClick={abrirCamara}>
                  <Glifo nombre="qr-code" tam={20} />
                  <span>Escanear código</span>
                </button>
              }
            >
              Las compras de la web y la app para las próximas funciones salen aquí.
            </Estado>
          ) : m.filas.length > 0 ? (
            <div className="dos">
              <div className="col">
                <ul className="lista" aria-label="Compras">
                  {m.filas.map((f) => (
                    <li key={f.orderId} className={f.orderId === e?.orderId ? 'on' : undefined}>
                      <button
                        type="button"
                        className="fila"
                        aria-current={f.orderId === e?.orderId ? 'true' : undefined}
                        onClick={() => elegir(f.orderId)}
                      >
                        <span className="av" aria-hidden="true">
                          {iniciales2(f.buyerName)}
                        </span>
                        <span className="tx">
                          <b className="tt">{f.buyerName || 'Sin nombre'}</b>
                          <Partes
                            de={[
                              f.publicId,
                              boletos(f.tickets.length),
                              unSoloEvento ? '' : f.eventTitle,
                            ]}
                          />
                          <span>{lugaresDe(f.tickets.map((t) => t.seatInfo))}</span>
                        </span>
                        {f.pickedUpAt ? (
                          <span className="pill ok">Entregado</span>
                        ) : (
                          <span className="ch" aria-hidden="true">
                            <Glifo nombre="caret-right" tam={20} />
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              {e ? (
                <section className="card ficha" aria-label="Detalle de la compra" ref={ficha}>
                  <div className="quien">
                    <span className="av g64" aria-hidden="true">
                      {iniciales2(e.buyerName)}
                    </span>
                    <span>
                      <h2>{e.buyerName || 'Sin nombre'}</h2>
                      <Partes
                        de={[
                          e.publicId,
                          canal(e.channel),
                          e.total == null ? '' : formatTicketAmount(e.total),
                        ]}
                      />
                      {e.buyerEmail && !e.buyerEmail.endsWith('@pos.boletera.local') ? (
                        <span className="correo">{e.buyerEmail}</span>
                      ) : null}
                      {unSoloEvento && !m.buscado ? null : <span>{e.eventTitle}</span>}
                    </span>
                  </div>
                  <ul>
                    {e.tickets.map((t) => {
                      const b = boletoDe(t.seatInfo);
                      return (
                        <li className="bol" key={t.code}>
                          <span className="bq" aria-hidden="true">
                            {b.numero ?? <Glifo nombre="ticket" tam={20} />}
                          </span>
                          <span className="tx">
                            <b className="tt">{b.zona}</b>
                            <span>{b.linea}</span>
                          </span>
                          {t.status === 'SOLD' ? null : (
                            <span className="pill warn">{estadoBoleto(t.status)}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {e.pickedUpAt ? (
                    <>
                      <p className="aviso ok" role="status">
                        <Glifo nombre="check-circle" tam={20} />
                        <span>
                          <b>Entregado a las {hora(e.pickedUpAt)}</b>
                        </span>
                      </p>
                      <button
                        type="button"
                        className="btn pri bloque al-fondo"
                        onClick={() => m.onImprimir(e.orderId)}
                      >
                        <Glifo nombre="receipt" tam={20} />
                        <span>Imprimir</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <label className="check al-fondo">
                        <input type="checkbox" checked={m.verificada} onChange={m.onVerificar} />
                        Identificación revisada
                      </label>
                      <button
                        type="button"
                        id="entregar"
                        className="btn pri bloque"
                        disabled={!m.verificada}
                        aria-describedby={m.verificada ? undefined : 'falta-id'}
                        onClick={() => m.onEntregar(e.orderId)}
                      >
                        <Glifo nombre="package" tam={20} />
                        <span>Entregar {boletos(e.tickets.length)}</span>
                      </button>
                      {/* Sin la identificación, imprimir tampoco: es el paso que va antes. */}
                      <button
                        type="button"
                        className="btn lin bloque"
                        disabled={!m.verificada}
                        onClick={() => m.onImprimir(e.orderId)}
                      >
                        <Glifo nombre="receipt" tam={20} />
                        <span>Imprimir</span>
                      </button>
                      {m.verificada ? null : (
                        <p className="sub" id="falta-id">
                          Marca «Identificación revisada» para entregar.
                        </p>
                      )}
                    </>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </CajaMarco>
  );
}
