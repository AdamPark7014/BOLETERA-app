'use client';

import { Glifo } from '@boletera/ui/src/sistema';
import { libresDe } from '@/components/v5/FuncionesV5';
import { cartelDe, dibujoDeFuncion } from '@/lib/arte-evento';
import { Avisos, Pasos, PildoraCaja, type Caja } from './comunes';
import type { ModeloVenta } from './modelo';

/** Paso 1: la función que se vende. Los números 1–9 la eligen; escribir filtra (como hoy). */
export function Funciones({ m, caja, onMas }: { m: ModeloVenta; caja: Caja; onMas: () => void }) {
  return (
    <>
      <header className="cab">
        <div className="tx">
          <h1>Vender</h1>
          <p>Elige la función</p>
        </div>
        <Pasos paso={1} />
        <div className="acc">
          <PildoraCaja caja={caja} />
          <button type="button" className="circ solo-tel" aria-label="Más opciones" onClick={onMas}>
            <Glifo nombre="dots-three" />
          </button>
        </div>
      </header>
      <Avisos m={m} />
      {m.toast ? (
        <p className="toast-f" role="status">
          {m.toast}
        </p>
      ) : null}
      <label className="campo">
        <Glifo nombre="magnifying-glass" tam={20} />
        <input
          ref={m.filtroRef}
          type="search"
          value={m.filtro}
          aria-label="Buscar función"
          placeholder="Buscar función o recinto"
          onChange={(e) => m.onFiltro(e.target.value)}
        />
      </label>
      {m.cargandoEventos ? (
        <section className="card estado" aria-busy="true">
          <p>Cargando las funciones de esta caja…</p>
        </section>
      ) : m.eventos.length === 0 ? (
        <section className="card estado">
          <h2>No hay funciones en venta</h2>
          <p>
            Esta caja no tiene funciones con boletos para taquilla. Revisa la red o pide que activen
            la venta.
          </p>
        </section>
      ) : m.filtradas.length === 0 ? (
        <section className="card estado">
          <h2>Sin resultados</h2>
          <p>Ninguna función coincide con «{m.filtro}».</p>
        </section>
      ) : (
        <ul className="lista funciones">
          {m.filtradas.map((e, i) => {
            const libres = libresDe(e);
            return (
              <li key={e.id}>
                <button type="button" className="fila" onClick={() => m.onElegirEvento(e)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cartelDe(e)}
                    alt=""
                    width={48}
                    height={64}
                    onError={(ev) => (ev.currentTarget.src = dibujoDeFuncion(e))}
                  />
                  <span className="tx">
                    <b className="tt">{e.title}</b>
                    <span>{[m.cuando(e), e.venue?.name].filter(Boolean).join(' · ')}</span>
                  </span>
                  {libres == null ? null : (
                    <span
                      className={libres === 0 ? 'pill bad' : libres < 10 ? 'pill warn' : 'pill'}
                    >
                      {libres === 0 ? 'Agotada' : `${libres.toLocaleString('es-MX')} libres`}
                    </span>
                  )}
                  {!m.filtro.trim() && i < 9 ? <kbd className="tecla">{i + 1}</kbd> : null}
                  <span className="ch">
                    <Glifo nombre="caret-right" peso="bold" tam={20} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
