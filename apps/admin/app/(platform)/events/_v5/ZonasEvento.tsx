'use client';

import Link from 'next/link';
import { useState } from 'react';
import { V4Icon } from '@boletera/ui';
import { entero } from '../../_v5/numeros';
import type { ZonaVivo } from '../../_v5/useEventoVivo';
import { dinero } from './util';
import type { VentaPorZona } from './useVentaPorZona';
import s from './resumen.module.scss';

const TOPE = 8;

function Chispa({ valores }: { valores: number[] }) {
  const max = Math.max(...valores, 1);
  const w = 84;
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
}: {
  zonas: ZonaVivo[];
  venta: VentaPorZona;
  colores: Record<string, string>;
  eventId: string;
}) {
  const [todas, setTodas] = useState(false);
  const conVenta = venta.estado === 'listo';
  // Con pocas zonas, de la más cara a la más barata; con muchas, primero las que más venden.
  const orden = [...zonas].sort((a, b) =>
    zonas.length > TOPE
      ? b.vendidos - a.vendidos || b.precio - a.precio || a.nombre.localeCompare(b.nombre, 'es')
      : b.precio - a.precio || a.nombre.localeCompare(b.nombre, 'es')
  );
  const visibles = todas ? orden : orden.slice(0, TOPE);
  const total = zonas.reduce((a, z) => a + z.total, 0);
  const vendidos = zonas.reduce((a, z) => a + z.vendidos, 0);
  const libres = zonas.reduce((a, z) => a + z.libres, 0);
  const pct = total > 0 ? (vendidos / total) * 100 : 0;

  return (
    <section className={`${s.tarjeta} ${s.zonasCard}`} aria-labelledby="zonas-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="zonas-titulo">Zonas</h2>
        <Link href={`/events/${eventId}?seccion=zonas`} className={s.enlaceFlecha}>
          Editar precios
          <V4Icon name="arrow-right" size={15} />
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
        >
          <div role="row" className={`${s.fila} ${s.filaCabeza}`}>
            <span role="columnheader">Zona</span>
            <span role="columnheader">Precio</span>
            <span role="columnheader">Vendidos</span>
            <span role="columnheader" className={s.der}>
              Libres
            </span>
            {conVenta ? (
              <span role="columnheader" className={s.colRitmo}>
                Ritmo
              </span>
            ) : null}
            {conVenta ? (
              <span role="columnheader" className={s.der}>
                Ingresos
              </span>
            ) : null}
          </div>
          {visibles.map((z) => {
            const v = venta.porZona[z.id];
            const agotada = z.total > 0 && z.libres === 0;
            return (
              <div key={z.id} role="row" className={s.fila}>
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
                    <em>{Math.round(z.pct)} %</em>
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
          <div role="row" className={`${s.fila} ${s.filaTotal}`}>
            <span role="cell">Total</span>
            <span role="cell" />
            <span role="cell" className={s.vendidosTxt}>
              <b>{entero(vendidos)}</b> de {entero(total)}
              <em>{Math.round(pct)} %</em>
            </span>
            <span role="cell" className={s.der}>
              {entero(libres)}
            </span>
            {conVenta ? <span role="cell" className={s.colRitmo} /> : null}
            {conVenta ? (
              <span role="cell" className={`${s.der} ${s.ingreso}`}>
                {dinero(venta.ingresos)}
              </span>
            ) : null}
          </div>
        </div>
      )}

      {orden.length > TOPE ? (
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
