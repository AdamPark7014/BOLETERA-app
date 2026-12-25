'use client';

import Link from 'next/link';
import type { CSSProperties, Ref } from 'react';
import { salePaymentLabel, stockImageForCategory } from '@boletera/shared';
import { V4Icon, formatTicketAmount } from '@boletera/ui';
import { sellableOffersSorted, type OrderableOffer } from '@/lib/offer-order';
import { IconoV5 } from './IconoV5';
import { ICONO_ENTREGAR } from './iconos';
import { useShift } from './shift-context';
import { haceCuanto, matizDelEvento } from './venta-helpers';
import s from '../../app/venta/venta.module.scss';

/** Lo que la columna necesita de cada función (el catálogo real de `/taquilla/events`). */
export type FuncionV5 = {
  id: string;
  title: string;
  startsAt: string;
  category?: string | null;
  /** Zona de la función (`timezone` de `/taquilla/events`): la hora se dice en la del recinto. */
  timezone?: string | null;
  venue?: { name: string; timezone?: string | null };
  offers?: OrderableOffer[];
  /** Contrato `artwork` v1 (docs/ARTE-DEL-EVENTO.md). La taquilla local aún no lo trae: entonces hay respaldo. */
  artwork?: {
    eventHue?: number | null;
    variants?: { card?: { clean?: { jpg?: string; widths?: number[] } } };
  } | null;
  image?: string | null;
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/** Cartel de la función: el recorte `card` del arte si llegó, la imagen del evento, o la del género. */
export function cartelDe(e: FuncionV5): string {
  const jpg = e.artwork?.variants?.card?.clean?.jpg;
  if (jpg) return `${API_BASE}${jpg}${jpg.includes('?') ? '' : '?w=320'}`;
  // `/media/...` lo sirve el API (la tienda lo reenvía); en la caja se pide a su origen, no al de la taquilla.
  if (e.image?.startsWith('/media/')) return `${API_BASE.replace(/\/api\/v1\/?$/, '')}${e.image}`;
  // Otra ruta relativa (p. ej. `/demo/portadas/...`) vive en el `public/` de la tienda: la caja no la tiene.
  if (e.image && !e.image.startsWith('/')) return e.image;
  return stockImageForCategory(e.category, e.title);
}

/** Lugares libres de la función (suma de sus secciones vendibles); null si algún cupo no se informa. */
export function libresDe(e: FuncionV5): number | null {
  const list = sellableOffersSorted(e.offers);
  if (!list.length || list.some((o) => o.remainingQuantity == null)) return null;
  return list.reduce((acc, o) => acc + (o.remainingQuantity ?? 0), 0);
}

const MXN0 = new Intl.NumberFormat('es-MX');

function Tarjeta({
  e,
  on,
  numero,
  whenLabel,
  total,
  onSelect,
}: {
  e: FuncionV5;
  on: boolean;
  numero?: number;
  whenLabel: (e: FuncionV5) => string;
  total: number | null;
  onSelect: () => void;
}) {
  const libres = libresDe(e);
  return (
    <button
      type="button"
      className={on ? `${s.fn} ${s.fnOn}` : s.fn}
      style={{ '--h': matizDelEvento(e) } as CSSProperties}
      aria-pressed={on}
      onClick={onSelect}
    >
      <span className={s.fnImg} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- cartel del catálogo, sin optimizador en la caja */}
        <img
          src={cartelDe(e)}
          alt=""
          loading="lazy"
          decoding="async"
          // Sin cartel (ruta de la tienda o sin red): queda el degradado del tono del evento, no un ícono roto.
          onError={(ev) => {
            ev.currentTarget.dataset.fallo = '';
          }}
        />
      </span>
      <span className={s.fnTxt}>
        <b>{e.title}</b>
        <span>
          {whenLabel(e)}
          {e.venue?.name ? ` · ${e.venue.name}` : ''}
        </span>
        {libres != null ? (
          <span className={s.fnQ}>
            {on ? <i /> : null}
            {MXN0.format(libres)} {libres === 1 ? 'libre' : 'libres'}
            {on && total ? ` de ${MXN0.format(total)}` : ''}
          </span>
        ) : null}
      </span>
      {numero != null ? <kbd className={s.fnNum}>{numero}</kbd> : null}
    </button>
  );
}

/**
 * Columna izquierda de la venta: la función (o la lista con buscador cuando se está eligiendo), las últimas ventas del
 * turno, «Entregar boletos» y «Tu turno». Los números salen del resumen real del turno (`/taquilla/session/summary`).
 */
export function FuncionesV5({
  events,
  loading,
  eligiendo,
  filtradas,
  filter,
  onFilter,
  filterRef,
  selectedId,
  onSelect,
  onCambiar,
  whenLabel,
  totalButacas,
}: {
  events: FuncionV5[];
  loading: boolean;
  /** Etapa «elegir función»: se muestra la lista y el buscador; si no, solo la función elegida. */
  eligiendo: boolean;
  filtradas: FuncionV5[];
  filter: string;
  onFilter: (v: string) => void;
  filterRef: Ref<HTMLInputElement>;
  selectedId: string;
  onSelect: (e: FuncionV5) => void;
  onCambiar: () => void;
  whenLabel: (e: FuncionV5) => string;
  /** Butacas del plano de la función elegida (para «N libres de M»). */
  totalButacas: number | null;
}) {
  const { summary, openedLabel, abierto } = useShift();
  const elegida = events.find((e) => e.id === selectedId) ?? null;
  const ventas = summary?.recentSales?.slice(0, 2) ?? [];
  const otras = Math.max(0, events.length - (elegida ? 1 : 0));

  return (
    <aside className={s.izq} aria-label="Función y turno">
      <div className={s.lab}>
        <span>Función</span>
      </div>

      {eligiendo ? (
        <>
          <label className={s.filtro}>
            <V4Icon name="magnifying-glass" size={18} />
            <input
              ref={filterRef}
              type="search"
              inputMode="search"
              autoComplete="off"
              placeholder="Nombre o recinto"
              aria-label="Buscar función"
              value={filter}
              onChange={(ev) => onFilter(ev.target.value)}
            />
            <kbd>/</kbd>
          </label>
          {loading ? (
            <>
              {/* Seis lugares del alto de una tarjeta: lo que va debajo ya queda fuera de la vista y no brinca. */}
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div key={n} className={s.fnEsq} aria-hidden="true" />
              ))}
              <span role="status" className={s.srOnly}>
                Cargando funciones…
              </span>
            </>
          ) : filtradas.length === 0 ? (
            <p className={s.fnVacio} role="status">
              {filter.trim()
                ? 'Ninguna función coincide con tu búsqueda.'
                : 'No hay funciones con boletos para taquilla.'}
            </p>
          ) : (
            filtradas.map((e, i) => (
              <Tarjeta
                key={e.id}
                e={e}
                on={e.id === selectedId}
                numero={filter.trim() ? undefined : i + 1}
                whenLabel={whenLabel}
                total={e.id === selectedId ? totalButacas : null}
                onSelect={() => onSelect(e)}
              />
            ))
          )}
        </>
      ) : elegida ? (
        <>
          <Tarjeta e={elegida} on whenLabel={whenLabel} total={totalButacas} onSelect={onCambiar} />
          {otras > 0 ? (
            <button type="button" className={s.fnMas} onClick={onCambiar}>
              Cambiar función · {otras} más
            </button>
          ) : null}
        </>
      ) : null}

      <div className={`${s.lab} ${s.labU}`}>
        <span>Últimas ventas</span>
      </div>
      {ventas.length ? (
        <div className={s.vts}>
          {ventas.map((v) => {
            // La venta mixta dice cuánto fue en efectivo y cuánto con tarjeta («Mixto · $50 efectivo + $450 tarjeta»);
            // el texto largo va en su propio renglón para no cortarse junto al folio.
            const pago = salePaymentLabel(v, { CARD: 'Terminal' });
            const mixta = pago.startsWith('Mixto ·');
            return (
              <div key={v.orderId} className={s.vt}>
                <b>
                  {v.quantity} × {v.eventTitle}
                </b>
                <span className={s.m}>{formatTicketAmount(v.total)}</span>
                <small>
                  <i>{v.publicId}</i>
                  {mixta ? '' : ` · ${pago}`}
                </small>
                <small className={s.r}>{haceCuanto(v.createdAt)}</small>
                {mixta ? (
                  <small title={pago} style={{ gridColumn: '1 / -1' }}>
                    {pago}
                  </small>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className={s.vts}>
          <p className={s.tnSin}>Aún no hay ventas en este turno.</p>
        </div>
      )}

      <Link href="/willcall" className={s.wc}>
        <IconoV5 id={ICONO_ENTREGAR} size={40} />
        <div>
          <b>Entregar boletos</b>
          <small>Nombre, correo o folio</small>
        </div>
        <kbd>F4</kbd>
      </Link>

      <div className={s.tn}>
        <div className={s.t}>
          <span>Tu turno{openedLabel ? ` · desde ${openedLabel}` : ''}</span>
        </div>
        {summary ? (
          <>
            {/* Corte ciego: sin sumas de dinero hasta cerrar el corte. */}
            <div className={s.big}>
              {summary.totalRevenue == null
                ? MXN0.format(summary.totalTransactions)
                : formatTicketAmount(summary.totalRevenue)}
            </div>
            <div className={s.tsub}>
              {summary.totalRevenue == null
                ? `${summary.totalTransactions === 1 ? 'venta' : 'ventas'} · corte ciego`
                : 'vendido en este turno'}
            </div>
            <div className={s.two}>
              <div>
                <b>
                  {summary.expectedCash == null
                    ? 'Al cerrar'
                    : formatTicketAmount(summary.expectedCash)}
                </b>
                <span>efectivo en caja</span>
              </div>
              <div>
                <b>{MXN0.format(summary.totalTransactions)}</b>
                <span>{summary.totalTransactions === 1 ? 'venta' : 'ventas'}</span>
              </div>
            </div>
            <Link href="/corte">Corte de caja</Link>
          </>
        ) : (
          // Con turno abierto y sin resumen (cargando, sesión vencida, sin red) no se contradice a la barra.
          <p className={s.tnSin}>
            {abierto
              ? 'No se pudo leer lo vendido de este turno. Se vuelve a intentar sola.'
              : 'Sin turno abierto: abre uno para ver lo vendido.'}
          </p>
        )}
      </div>
    </aside>
  );
}
