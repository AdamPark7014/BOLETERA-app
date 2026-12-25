'use client';

import Link from 'next/link';
import { useState } from 'react';
import { entero } from '../../_v5/numeros';
import type { ZonaVivo } from '../../_v5/useEventoVivo';
import { dinero, useMovil } from './util';
import type { VentaPorZona } from './useVentaPorZona';
import s from './resumen.module.scss';

const TOPE = 8;

// Nunca «100 %» con lugares libres ni «0 %» con ventas (revisor, 25-12).
const pctTxt = (p: number) =>
  p > 0 && p < 1 ? '<1' : p > 99 && p < 100 ? '>99' : String(Math.round(p));
const TOPE_MOVIL = 3;

function Chispa({ valores }: { valores: number[] }) {
  const max = Math.max(...valores, 1);
  const w = 72;
  const h = 24;
  const pts = valores
    .map(
      (v, i) =>
        `${((i / Math.max(valores.length - 1, 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 6)).toFixed(1)}`
    )
    .join(' ');
  const ult = pts.split(' ').pop()!.split(',');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className={s.chispa}>
      <polyline points={pts} fill="none" />
      <circle cx={ult[0]} cy={ult[1]} r={2.6} />
    </svg>
  );
}

export function ZonasEvento({
  zonas,
  venta,
  colores,
  eventId,
  onSenalar,
}: {
  zonas: ZonaVivo[];
  venta: VentaPorZona;
  colores: Record<string, string>;
  eventId: string;
  /** El cursor señala una zona (o ninguna): el plano la resalta. */
  onSenalar?: (id: string | null) => void;
}) {
  const [todas, setTodas] = useState(false);
  const movil = useMovil();
  const tope = movil ? TOPE_MOVIL : TOPE;
  const conVenta = venta.estado === 'listo';
  // Con pocas zonas, de la más cara a la más barata; con muchas, primero las que más venden.
  const orden = [...zonas].sort((a, b) =>
    zonas.length > tope
      ? b.vendidos - a.vendidos || b.precio - a.precio || a.nombre.localeCompare(b.nombre, 'es')
      : b.precio - a.precio || a.nombre.localeCompare(b.nombre, 'es')
  );
  // Con muchas zonas, las que ya venden van sueltas y las que no, juntas en una sola fila.
  const conVentas = orden.filter((z) => z.vendidos > 0);
  const sueltas =
    zonas.length <= tope
      ? orden
      : conVentas.length > 0
        ? conVentas.slice(0, tope)
        : orden.slice(0, Math.min(tope, 3));
  const idsSueltas = new Set(sueltas.map((z) => z.id));
  const resto = todas ? [] : orden.filter((z) => !idsSueltas.has(z.id));
  const visibles = todas ? orden : sueltas;
  const restoSinVenta = resto.length > 0 && resto.every((z) => z.vendidos === 0);
  const restoPrecios = resto.map((z) => z.precio).filter((p) => p > 0);
  const total = zonas.reduce((a, z) => a + z.total, 0);
  const vendidos = zonas.reduce((a, z) => a + z.vendidos, 0);
  const libres = zonas.reduce((a, z) => a + z.libres, 0);
  const pct = total > 0 ? (vendidos / total) * 100 : 0;

  return (
    <section className={`${s.tarjeta} ${s.zonasCard}`} aria-labelledby="zonas-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="zonas-titulo">Zonas</h2>
        <Link href={`/events/${eventId}?seccion=zonas`} className={s.enlaceOro}>
          Editar precios <span aria-hidden="true">›</span>
        </Link>
      </header>

      {zonas.length === 0 ? (
        <p className={s.vacio}>Este evento aún no tiene zonas a la venta.</p>
      ) : (
        <div
          role="table"
          aria-label="Zonas del evento"
          className={s.tabla}
          data-con-venta={conVenta ? '' : undefined}
          onMouseLeave={() => onSenalar?.(null)}
        >
          <div role="row" className={`${s.fila} ${s.filaCabeza}`}>
            <span role="columnheader">Zona</span>
            <span role="columnheader">Precio</span>
            <span role="columnheader">Ocupados</span>
            <span role="columnheader" className={s.der}>
              Libres
            </span>
            {conVenta ? (
              <span role="columnheader" className={s.colRitmo}>
                Ritmo
              </span>
            ) : null}
            {conVenta ? (
              <span role="columnheader" className={`${s.der} ${s.cabIngresos}`}>
                Ingresos<small>sin cargos</small>
              </span>
            ) : null}
          </div>
          {visibles.map((z) => {
            const v = venta.porZona[z.id];
            const agotada = z.total > 0 && z.libres === 0;
            return (
              <div key={z.id} role="row" className={s.fila} onMouseEnter={() => onSenalar?.(z.id)}>
                <span role="cell" className={s.zonaNombre}>
                  <i style={{ background: colores[z.id] ?? 'var(--v4-line-2)' }} />
                  <span title={z.nombre}>{z.nombre}</span>
                </span>
                <span role="cell" className={s.precio}>
                  {z.precio > 0 ? dinero(z.precio) : '—'}
                </span>
                <span role="cell" className={s.vendidos}>
                  <span className={s.pistaMini}>
                    <i
                      style={{
                        width: `${Math.max(z.pct > 0 ? 3 : 0, Math.min(100, z.pct))}%`,
                        background: colores[z.id] ?? 'var(--v4-tx-3)',
                      }}
                    />
                  </span>
                  <span className={s.vendidosTxt}>
                    <b>{entero(z.vendidos)}</b> de {entero(z.total)}
                    <em>{pctTxt(z.pct)} %</em>
                  </span>
                </span>
                <span role="cell" className={`${s.der} ${agotada ? s.agotada : s.libres}`}>
                  {agotada ? 'Agotada' : entero(z.libres)}
                </span>
                {conVenta ? (
                  <span role="cell" className={s.colRitmo}>
                    {v ? (
                      <>
                        <Chispa valores={v.diario} />
                        <small>+{entero(v.semana)} esta semana</small>
                      </>
                    ) : (
                      <small>Sin ventas</small>
                    )}
                  </span>
                ) : null}
                {conVenta ? (
                  <span role="cell" className={`${s.der} ${s.ingreso}`}>
                    {dinero(v?.ingresos ?? 0)}
                  </span>
                ) : null}
              </div>
            );
          })}
          {resto.length > 0 ? (
            <div role="row" className={`${s.fila} ${s.filaResumen}`}>
              <span role="cell" className={s.zonaNombre}>
                <i style={{ background: 'var(--v4-line-2)' }} />
                <span>
                  {entero(resto.length)} {resto.length === 1 ? 'zona más' : 'zonas más'}
                  {restoSinVenta ? ' sin ventas' : ''}
                </span>
              </span>
              <span role="cell" className={s.precio}>
                {restoPrecios.length ? (
                  Math.min(...restoPrecios) === Math.max(...restoPrecios) ? (
                    dinero(restoPrecios[0]!)
                  ) : (
                    <>
                      <span className={s.rangoPrecio}>{dinero(Math.min(...restoPrecios))} –</span>{' '}
                      <span className={s.rangoPrecio}>{dinero(Math.max(...restoPrecios))}</span>
                    </>
                  )
                ) : (
                  '—'
                )}
              </span>
              <span role="cell" className={s.vendidos}>
                <span className={s.vendidosTxt}>
                  <b>{entero(resto.reduce((a, z) => a + z.vendidos, 0))}</b> de{' '}
                  {entero(resto.reduce((a, z) => a + z.total, 0))}
                </span>
              </span>
              <span role="cell" className={`${s.der} ${s.libres}`}>
                {entero(resto.reduce((a, z) => a + z.libres, 0))}
              </span>
              {conVenta ? (
                <span role="cell" className={s.colRitmo}>
                  <small>{restoSinVenta ? 'Sin ventas' : ''}</small>
                </span>
              ) : null}
              {conVenta ? (
                <span role="cell" className={`${s.der} ${s.ingreso}`}>
                  {dinero(resto.reduce((a, z) => a + (venta.porZona[z.id]?.ingresos ?? 0), 0))}
                </span>
              ) : null}
            </div>
          ) : null}
          <div role="row" className={`${s.fila} ${s.filaTotal}`}>
            <span role="cell">Total</span>
            <span role="cell" />
            <span role="cell" className={s.vendidosTxt}>
              <b>{entero(vendidos)}</b> de {entero(total)}
              <em>{pctTxt(pct)} %</em>
            </span>
            <span role="cell" className={s.der}>
              {entero(libres)}
            </span>
            {conVenta ? <span role="cell" className={s.colRitmo} /> : null}
            {conVenta ? (
              <span role="cell" className={`${s.der} ${s.ingreso}`}>
                <small className={s.etqTotal}>Ingresos sin cargos </small>
                {dinero(venta.ingresos)}
              </span>
            ) : null}
          </div>
        </div>
      )}

      {orden.length > tope ? (
        <button
          type="button"
          className={s.verMas}
          onClick={() => setTodas((v) => !v)}
          aria-expanded={todas}
        >
          {todas ? 'Ver menos zonas' : `Ver las ${entero(orden.length)} zonas`}
        </button>
      ) : null}
      {conVenta ? (
        <p className={s.nota}>
          Ingresos de las órdenes cobradas, sin cargos de servicio ni cortesías.
        </p>
      ) : null}
    </section>
  );
}
