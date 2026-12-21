'use client';

import { entero } from './numeros';
import { pesos } from '../_listas/dinero';
import { MapaOcupacion, rampaOcupacion } from './MapaOcupacion';
import type { EventoVivo } from './useEventoVivo';
import s from './PanelOcupacion.module.scss';

type Props = {
  vivo: EventoVivo;
  matiz: number;
  /** Cuántas zonas se muestran como tarjetas debajo del plano. */
  maxZonas?: number;
  /** Quita el encabezado (cuando la tarjeta que lo contiene ya trae su título). */
  sinEncabezado?: boolean;
  className?: string;
};

function pctTexto(p: number): string {
  return p > 0 && p < 1 ? '<1' : `${Math.round(p)}`;
}

/**
 * Ocupación de un evento: porcentaje grande, plano real por butaca (si el recinto tiene plano) o barras por zona
 * (entrada general), tarjetas de zona con lo que queda y la leyenda. Va siempre sobre fondo oscuro.
 */
export function PanelOcupacion({ vivo, matiz, maxZonas, sinEncabezado, className }: Props) {
  const cargando = vivo.estado === 'cargando';
  const conPlano = Boolean(vivo.mapa);
  const tope = maxZonas ?? (conPlano ? 4 : 6);
  const zonas = [...vivo.zonas]
    .sort((a, b) => b.vendidos - a.vendidos || b.precio - a.precio)
    .slice(0, tope);
  const resto = Math.max(0, vivo.zonas.length - zonas.length);
  // Una sola zona y sin plano: ya lo dice el porcentaje; se compacta en vez de estirar una tarjeta casi vacía.
  const soloUna = !conPlano && vivo.mapaListo && vivo.zonas.length === 1;
  const descripcion = conPlano
    ? `Plano de ocupación por butaca: ${entero(vivo.vendidos)} de ${entero(vivo.total)} vendidas, ${pctTexto(vivo.pct)} por ciento.`
    : `Ocupación por zona: ${entero(vivo.vendidos)} de ${entero(vivo.total)} vendidos, ${pctTexto(vivo.pct)} por ciento.`;

  return (
    <div
      className={`${s.panel} ${soloUna ? s.panelCompacto : ''} ${className ?? ''}`}
      data-evento=""
      style={{ ['--v4-ev-h' as string]: matiz }}
    >
      {sinEncabezado ? null : (
        <header className={s.cabeza}>
          <div className={s.titulos}>
            <h3 className={s.titulo}>{conPlano ? 'Ocupación por butaca' : 'Ocupación por zona'}</h3>
            <p className={s.sub}>
              {cargando
                ? 'Leyendo el inventario…'
                : `${entero(vivo.vendidos)} de ${entero(vivo.total)} ${conPlano ? 'asientos vendidos · cada punto es una butaca' : 'boletos vendidos'}`}
            </p>
          </div>
          {cargando ? null : (
            <p className={s.pct} aria-label={`${pctTexto(vivo.pct)} por ciento`}>
              {pctTexto(vivo.pct)}
              <small>%</small>
            </p>
          )}
        </header>
      )}

      {conPlano && vivo.mapa ? (
        <div className={s.plano}>
          <MapaOcupacion
            mapa={vivo.mapa}
            estados={vivo.estados}
            matiz={matiz}
            descripcion={descripcion}
            className={s.lienzo}
          />
          {vivo.estados ? null : <p className={s.leyendo}>Leyendo butacas…</p>}
        </div>
      ) : cargando ? (
        <div className={s.esqueleto} aria-hidden="true" />
      ) : !vivo.mapaListo ? (
        <div className={s.esqueleto} role="status" aria-label="Leyendo el plano del recinto">
          <span>Leyendo el plano…</span>
        </div>
      ) : zonas.length === 0 ? (
        <p className={s.vacio}>Este evento aún no tiene zonas a la venta.</p>
      ) : null}

      {zonas.length > 0 ? (
        <ul
          className={
            conPlano
              ? s.zonas
              : soloUna
                ? `${s.zonas} ${s.zonaUnica}`
                : `${s.zonas} ${s.zonasGrandes}`
          }
          aria-label="Zonas"
        >
          {zonas.map((z) => (
            <li key={z.id} className={s.zona}>
              <span className={s.zonaNombre}>
                <i style={{ background: rampaOcupacion(matiz, z.pct / 100) }} />
                <span title={z.nombre}>{z.nombre}</span>
              </span>
              <b className={s.zonaPct}>{pctTexto(z.pct)} %</b>
              <span className={s.zonaPista}>
                <i
                  style={{
                    width: `${Math.max(3, z.pct)}%`,
                    background: rampaOcupacion(matiz, z.pct / 100),
                  }}
                />
              </span>
              <span className={s.zonaLibres}>
                <b>{entero(z.libres)}</b> libres de {entero(z.total)}
              </span>
            </li>
          ))}
          {resto > 0 ? <li className={s.zonaMas}>+{resto} zonas más</li> : null}
        </ul>
      ) : null}

      <footer className={s.pie}>
        {soloUna ? null : (
          <span className={s.leyenda}>
            Poco
            <i
              className={s.rampa}
              style={{
                background: `linear-gradient(90deg, ${rampaOcupacion(matiz, 0)}, ${rampaOcupacion(matiz, 1)})`,
              }}
            />
            Muy vendido
          </span>
        )}
        {conPlano ? (
          <span className={s.leyenda}>
            <i className={s.hueca} />
            Libre
          </span>
        ) : null}
        {vivo.ingresos != null ? (
          <span className={s.ingresos}>
            Ingresos <b>{pesos(vivo.ingresos)}</b>
          </span>
        ) : null}
      </footer>
    </div>
  );
}
