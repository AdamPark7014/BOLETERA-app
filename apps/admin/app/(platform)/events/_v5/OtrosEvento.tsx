'use client';

import Link from 'next/link';
import { useState } from 'react';
import { V4Skeleton } from '@boletera/ui';
import type { EventHub } from '@/lib/platform-api';
import { useOrders } from '@/lib/queries/orders';
import { entero } from '../../_v5/numeros';
import {
  categoryLabel,
  formatCount,
  formatInZone,
  formatWhen,
  readNumber,
  readString,
  yesNo,
} from '../_ticket/read';
import { dinero, nombreCanal, useMovil } from './util';
import s from './resumen.module.scss';
import { DEVUELTA } from '../../orders/_v4/ordenes';

export function PorCanal({ hub }: { hub: EventHub }) {
  const canales = (hub.channels ?? [])
    .map((c) => ({
      clave: c.channel,
      etiqueta: nombreCanal(c.channel),
      ordenes: c._count,
      monto: Number(c._sum.totalAmount ?? 0) || 0,
    }))
    .sort((a, b) => b.monto - a.monto);
  const bruto = canales.reduce((a, c) => a + c.monto, 0);
  const movil = useMovil();
  const [todos, setTodos] = useState(false);
  const tope = movil && !todos ? 3 : canales.length;
  return (
    <section className={s.tarjeta} aria-labelledby="canal-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="canal-titulo">Por canal</h2>
      </header>
      {canales.length === 0 ? (
        <p className={s.vacio}>Todavía no hay órdenes cobradas en ningún canal.</p>
      ) : (
        <ul className={s.canales}>
          {canales.slice(0, tope).map((c) => {
            const parte = bruto > 0 ? (c.monto / bruto) * 100 : 0;
            return (
              <li key={c.clave}>
                <div className={s.canalFila}>
                  <span>{c.etiqueta}</span>
                  <b>
                    {dinero(c.monto)} · {Math.round(parte)} %
                  </b>
                </div>
                <span className={s.pistaMini}>
                  <i style={{ width: `${Math.max(parte > 0 ? 3 : 0, parte)}%` }} />
                </span>
                <small>
                  {entero(c.ordenes)} {c.ordenes === 1 ? 'orden' : 'órdenes'}
                </small>
              </li>
            );
          })}
        </ul>
      )}
      {movil && canales.length > 3 ? (
        <button
          type="button"
          className={s.verMas}
          onClick={() => setTodos((v) => !v)}
          aria-expanded={todos}
        >
          {todos ? 'Ver menos canales' : `Ver los ${entero(canales.length)} canales`}
        </button>
      ) : null}
    </section>
  );
}

const ESTADO_ORDEN: Record<string, [string, 'ok' | 'warn' | 'bad' | 'neutral']> = {
  PAID: ['Completada', 'ok'],
  COMPLETED: ['Completada', 'ok'],
  CONFIRMED: ['Completada', 'ok'],
  PENDING: ['Pendiente', 'warn'],
  FAILED: ['Pago fallido', 'bad'],
  CANCELLED: ['Cancelada', 'neutral'],
  EXPIRED: ['Vencida', 'neutral'],
  REFUNDED: ['Reembolsada', 'neutral'],
  PARTIALLY_REFUNDED: ['Reembolso parcial', 'warn'],
};

/** Últimas órdenes (maqueta 24-12): quién o por dónde, cuándo, cuánto y en qué quedó; cinco renglones. */
export function VentasRecientes({ eventId, zona }: { eventId: string; zona: string }) {
  const ordenes = useOrders({ eventId, limit: 5 });
  const lista = (ordenes.data ?? []).slice(0, 5);
  return (
    <section className={s.tarjeta} aria-labelledby="recientes-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="recientes-titulo">Últimas órdenes</h2>
        <Link href={`/orders?evento=${encodeURIComponent(eventId)}`} className={s.enlaceOro}>
          Ver todas <span aria-hidden="true">›</span>
        </Link>
      </header>
      {ordenes.isPending ? (
        <V4Skeleton height={180} radius={14} />
      ) : lista.length === 0 ? (
        <p className={s.vacio}>Todavía no hay órdenes de este evento.</p>
      ) : (
        <ul className={s.recientes}>
          {lista.map((o) => {
            const monto = Number(o.totalAmount ?? o.chargedAmount ?? o.expectedAmount ?? 0);
            const canal = nombreCanal(o.channel || 'WEB');
            const persona =
              o.buyerName && o.buyerName.toLowerCase() !== canal.toLowerCase() ? o.buyerName : null;
            const titulo = persona ?? canal;
            const [estado, tono] = (o as { devolucion?: unknown }).devolucion
              ? [DEVUELTA.label, 'neutral' as const]
              : (ESTADO_ORDEN[o.status] ?? [o.status, 'neutral']);
            return (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className={s.ultima}>
                  <span className={s.recienteNombre}>
                    <b title={titulo}>
                      {titulo}
                      {o.ticketCount
                        ? ` · ${o.ticketCount} ${o.ticketCount === 1 ? 'boleto' : 'boletos'}`
                        : ''}{' '}
                      · {monto > 0 ? dinero(monto) : '—'}
                    </b>
                    {/* Maqueta: zona y lugares primero, luego cuándo; el folio queda en el detalle. */}
                    <small title={o.publicId}>
                      {o.seatSummary || persona ? (
                        <span className={s.lugarOrden}>{o.seatSummary ?? canal}</span>
                      ) : null}
                      <span className={s.cuandoOrden}>
                        {formatInZone(new Date(o.createdAt), zona, 'daymonth')},{' '}
                        {formatInZone(new Date(o.createdAt), zona, 'time')}
                      </span>
                    </small>
                  </span>
                  <span className={s.estadoOrden} data-tono={tono}>
                    {estado}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function FichaEvento({ row, zona }: { row: Record<string, unknown>; zona: string }) {
  const apartable = readNumber(row.holdableCapacity);
  const moneda = readString(row.currency) ?? 'MXN';
  const datos: [string, string][] = [
    ['Categoría', categoryLabel(row.category)],
    ['Termina', formatWhen(row.endsAt, zona)],
    ['Publicado', formatWhen(row.publishedAt, zona)],
    ['Dirección web', readString(row.slug) ? `/${readString(row.slug)}` : '—'],
    ['Moneda', moneda === 'MXN' ? 'Pesos mexicanos' : moneda],
    ['Reembolsos', yesNo(row.refundable)],
    ['Reventa', yesNo(row.allowResale)],
    ['Transferencia', yesNo(row.transferAllowed)],
    ['Cupo para apartar', apartable == null ? 'Sin tope' : formatCount(apartable)],
  ];
  const cancelado = readString(row.cancellationReason);
  const descripcion = readString(row.description);
  const movil = useMovil();
  const [abierta, setAbierta] = useState(false);
  const plegada = movil && !abierta;
  return (
    <section className={s.tarjeta} aria-labelledby="ficha-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="ficha-titulo">Ficha del evento</h2>
      </header>
      {descripcion ? <p className={s.descripcion}>{descripcion}</p> : null}
      {cancelado ? <p className={s.cancelado}>Cancelado: {cancelado}</p> : null}
      {plegada ? null : (
        <dl className={s.ficha}>
          {datos.map(([k, v]) => (
            <div key={k} data-param={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {movil ? (
        <button
          type="button"
          className={s.verMas}
          onClick={() => setAbierta((v) => !v)}
          aria-expanded={abierta}
        >
          {abierta ? 'Ver menos' : 'Ver todos los datos'}
        </button>
      ) : null}
    </section>
  );
}
