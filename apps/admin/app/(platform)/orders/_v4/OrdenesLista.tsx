'use client';

import Link from 'next/link';
import { V4Button, V4Card, V4Icon, V4Skeleton, V4SrOnly, V4State, V4Status } from '@boletera/ui';
import { EventoArte } from '../../_listas/EventoArte';
import type { ArteDeEvento } from '../../_listas/useArteEventos';
import { cuenta, pesos } from '../../_listas/dinero';
import { fechaOrden } from '../../_listas/fecha-orden';
import { ListaFiltro, type OpcionFiltro } from '../../_listas/ListaFiltro';
import { channelWord } from '../_bt/read';
import { orderStatusMeta } from '../_ui/orderModel';
import { DEVUELTA, fraseDevolucion, tonoV4, type Clave, type Fila, type Sentido } from './ordenes';
import s from './ordenes.module.scss';

export type Filtros = { q: string; channel: string; status: string };

const COLUMNAS: { clave: Clave; texto: string; clase?: string; derecha?: boolean }[] = [
  { clave: 'fecha', texto: 'Folio', clase: s.colFolio },
  { clave: 'evento', texto: 'Evento', clase: s.colEvento },
  { clave: 'comprador', texto: 'Comprador' },
];

/** El correo se parte, si hace falta, justo antes de la @: nunca a la mitad de una palabra ni con «…». */
function Correo({ valor }: { valor: string }) {
  const i = valor.indexOf('@');
  if (i <= 0) return <>{valor}</>;
  return (
    <>
      {valor.slice(0, i)}
      <wbr />
      {valor.slice(i)}
    </>
  );
}

function Encabezado({
  clave,
  orden,
  onOrden,
  children,
  derecha,
  clase,
}: {
  clave: Clave;
  orden: { clave: Clave; sentido: Sentido } | null;
  onOrden: (c: Clave) => void;
  children: string;
  derecha?: boolean;
  clase?: string;
}) {
  const activa = orden?.clave === clave;
  return (
    <th
      scope="col"
      className={`${derecha ? s.derecha : ''} ${clave === 'total' ? s.colTotal : ''} ${clase ?? ''}`}
      aria-sort={activa ? (orden!.sentido === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        className={`${s.encabezado} ${activa ? s.ordenada : ''} ${activa && orden!.sentido === 'asc' ? s.asc : ''}`}
        onClick={() => onOrden(clave)}
      >
        {children}
        <V4Icon name="caret-down" size={12} />
      </button>
    </th>
  );
}

export function OrdenesLista({
  filas,
  visibles,
  total,
  hayMas,
  cargando,
  cargandoMas,
  errorMas,
  filtros,
  onFiltros,
  filtrando,
  vacioTotal,
  opcionesCanal,
  opcionesEstado,
  orden,
  onOrden,
  activoId,
  onElegir,
  arte,
  puedeBuscarFolio,
  buscandoFolio,
  mensajeFolio,
  onBuscarFolio,
  onVerMas,
  onLimpiar,
}: {
  filas: Fila[];
  visibles: number;
  total: number | null;
  hayMas: boolean;
  cargando: boolean;
  cargandoMas: boolean;
  errorMas: string | null;
  filtros: Filtros;
  onFiltros: (cambio: Partial<Filtros>) => void;
  filtrando: boolean;
  vacioTotal: boolean;
  opcionesCanal: OpcionFiltro[];
  opcionesEstado: OpcionFiltro[];
  orden: { clave: Clave; sentido: Sentido } | null;
  onOrden: (c: Clave) => void;
  activoId: string | null;
  onElegir: (id: string) => void;
  arte: Map<string, ArteDeEvento>;
  puedeBuscarFolio: boolean;
  buscandoFolio: boolean;
  mensajeFolio: string | null;
  onBuscarFolio: () => void;
  onVerMas: () => void;
  onLimpiar: () => void;
}) {
  const mostradas = filas.slice(0, visibles);
  const quedan = filas.length > visibles || hayMas;
  return (
    <V4Card className={s.tarjeta} aria-label="Órdenes">
      <div className={s.barra}>
        <label className={s.buscar}>
          <V4Icon name="magnifying-glass" size={18} />
          <input
            type="search"
            value={filtros.q}
            placeholder="Folio, correo o evento"
            aria-label="Buscar órdenes por folio, correo, comprador o evento"
            autoComplete="off"
            onChange={(e) => onFiltros({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && puedeBuscarFolio) onBuscarFolio();
            }}
          />
        </label>
        <ListaFiltro
          etiqueta="Canal"
          icono="storefront"
          valor={filtros.channel}
          opciones={opcionesCanal}
          onChange={(v) => onFiltros({ channel: v })}
        />
        <ListaFiltro
          etiqueta="Estado"
          icono="sliders-horizontal"
          valor={filtros.status}
          opciones={opcionesEstado}
          onChange={(v) => onFiltros({ status: v })}
        />
      </div>
      {filtrando ? (
        <div className={s.limpiar}>
          <span role="status">{cargando ? 'Buscando…' : 'Filtros puestos'}</span>
          <V4Button variant="ghost" size="sm" onClick={onLimpiar}>
            Limpiar filtros
          </V4Button>
        </div>
      ) : null}

      {cargando && filas.length === 0 ? (
        <div className={s.esqueleto} aria-busy="true" aria-label="Cargando órdenes">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}>
              <V4Skeleton width={34} height={42} />
              <div>
                <V4Skeleton width="55%" height={14} />
                <V4Skeleton width="35%" height={12} style={{ marginTop: 8 }} />
              </div>
              <V4Skeleton width={80} height={16} />
            </div>
          ))}
        </div>
      ) : filas.length === 0 ? (
        <div className={s.vacio}>
          {vacioTotal ? (
            <V4State icon="receipt" title="Todavía no hay órdenes">
              La primera orden cobrada aparecerá aquí.
            </V4State>
          ) : (
            <V4State
              icon="magnifying-glass"
              title="Ninguna orden con ese criterio"
              action={
                <>
                  {puedeBuscarFolio ? (
                    <V4Button variant="primary" disabled={buscandoFolio} onClick={onBuscarFolio}>
                      {buscandoFolio ? 'Buscando' : `Abrir el folio ${filtros.q.trim()}`}
                    </V4Button>
                  ) : null}
                  <V4Button variant="secondary" onClick={onLimpiar}>
                    Limpiar filtros
                  </V4Button>
                </>
              }
            >
              {puedeBuscarFolio
                ? 'Si es un folio completo, también puedes abrirlo directo.'
                : 'Prueba con el folio completo o quita algún filtro.'}
              {mensajeFolio ? (
                <>
                  <br />
                  <span role="alert" style={{ color: 'var(--v4-bad)' }}>
                    {mensajeFolio}
                  </span>
                </>
              ) : null}
            </V4State>
          )}
        </div>
      ) : (
        <table className={s.tabla}>
          <caption>
            <V4SrOnly>Órdenes, de la más reciente a la más antigua</V4SrOnly>
          </caption>
          <thead>
            <tr>
              {COLUMNAS.map((c) => (
                <Encabezado
                  key={c.clave}
                  clave={c.clave}
                  orden={orden}
                  onOrden={onOrden}
                  clase={c.clase}
                >
                  {c.texto}
                </Encabezado>
              ))}
              <th scope="col" className={s.colCanal}>
                Canal
              </th>
              <th scope="col" className={s.colEstado}>
                Estado
              </th>
              <Encabezado clave="total" orden={orden} onOrden={onOrden} derecha>
                Total
              </Encabezado>
            </tr>
          </thead>
          <tbody>
            {mostradas.map((f) => {
              const meta = f.devolucion ? DEVUELTA : orderStatusMeta(f.status);
              const pista = f.devolucion
                ? fraseDevolucion(
                    f.devolucion.moneda === 'MXN'
                      ? pesos(f.devolucion.monto)
                      : `${pesos(f.devolucion.monto)} ${f.devolucion.moneda}`,
                    fechaOrden(f.devolucion.fecha),
                    f.devolucion.por
                  )
                : meta.hint;
              const a = f.eventId ? arte.get(f.eventId) : undefined;
              const elegida = f.id === activoId;
              const cerrada = f.status === 'REFUNDED' || f.status === 'CANCELLED';
              const nombre = f.buyerName || f.buyerEmail || 'Sin nombre';
              return (
                <tr
                  key={f.id}
                  className={`${s.fila} ${elegida ? s.elegida : ''}`}
                  onClick={() => onElegir(f.id)}
                >
                  <td className={s.celdaFolio}>
                    <Link
                      href={`/orders?orden=${encodeURIComponent(f.id)}`}
                      className={s.folioEnlace}
                      aria-current={elegida ? 'true' : undefined}
                      aria-label={`Orden ${f.publicId} ${fechaOrden(f.createdAt)}, ${nombre}, ${meta.label}, ${pesos(f.total)}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onElegir(f.id);
                      }}
                    >
                      <span className={s.folioCodigo}>{f.publicId}</span>{' '}
                      <span className={s.fecha}>{fechaOrden(f.createdAt)}</span>
                    </Link>
                  </td>
                  <td className={s.celdaEvento}>
                    <div className={s.evento}>
                      <span className={s.arte}>
                        <EventoArte
                          artwork={a?.artwork}
                          imagen={a?.imagen}
                          variante="card"
                          sizes="52px"
                          ancho={52}
                        />
                      </span>
                      <span className={s.tituloEvento} title={f.eventTitle}>
                        <span className={s.fechaTel}>{fechaOrden(f.createdAt)} · </span>
                        {f.eventTitle}
                      </span>
                    </div>
                  </td>
                  <td className={s.comprador} title={f.buyerEmail ?? undefined}>
                    <b>{nombre}</b>
                    {f.buyerName && f.buyerEmail ? (
                      <span>
                        <Correo valor={f.buyerEmail} />
                      </span>
                    ) : null}
                  </td>
                  <td className={s.celdaCanal}>
                    <span className={f.channel === 'TAQUILLA' ? s.fichaTaquilla : s.ficha}>
                      {channelWord(f.channel)}
                    </span>
                  </td>
                  <td className={s.estado} title={pista}>
                    <V4Status tone={tonoV4(meta.tone)}>{meta.label}</V4Status>
                  </td>
                  <td className={`${s.total} ${cerrada ? s.tachado : ''}`}>
                    {f.currency === 'MXN' ? pesos(f.total) : `${pesos(f.total)} ${f.currency}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {errorMas ? (
        <p className={s.errorPie} role="alert">
          {errorMas}
        </p>
      ) : null}
      {filas.length > 0 ? (
        <div className={s.pie}>
          <span role="status">
            {cargando
              ? 'Buscando…'
              : `Mostrando ${cuenta(Math.min(visibles, filas.length))}${total != null ? ` de ${cuenta(total)}` : hayMas ? '+' : ''}`}
          </span>
          {quedan ? (
            <V4Button
              variant="secondary"
              className={s.verMasOrdenes}
              disabled={cargandoMas}
              onClick={onVerMas}
            >
              {cargandoMas ? 'Cargando…' : 'Ver más órdenes'}
            </V4Button>
          ) : null}
        </div>
      ) : null}
    </V4Card>
  );
}
