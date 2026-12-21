'use client';

import Link from 'next/link';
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
import { dinero, nombreCanal } from './util';
import s from './resumen.module.scss';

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
  return (
    <section className={s.tarjeta} aria-labelledby="canal-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="canal-titulo">Por canal</h2>
      </header>
      {canales.length === 0 ? (
        <p className={s.vacio}>Todavía no hay órdenes cobradas en ningún canal.</p>
      ) : (
        <ul className={s.canales}>
          {canales.map((c) => {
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
    </section>
  );
}

export function VentasRecientes({ eventId, zona }: { eventId: string; zona: string }) {
  const ordenes = useOrders({ eventId, limit: 6 });
  const lista = (ordenes.data ?? []).slice(0, 6);
  return (
    <section className={s.tarjeta} aria-labelledby="recientes-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="recientes-titulo">Ventas recientes</h2>
        <Link href={`/orders?evento=${encodeURIComponent(eventId)}`} className={s.enlaceFlecha}>
          Ver órdenes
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
            const nombre =
              o.buyerName &&
              o.buyerName.toLowerCase() !== nombreCanal(o.channel || '').toLowerCase()
                ? o.buyerName
                : o.publicId;
            return (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className={s.reciente}>
                  <span className={s.recienteHora}>
                    {formatInZone(new Date(o.createdAt), zona, 'time')}
                  </span>
                  <span className={s.recienteNombre}>
                    <b title={nombre}>{nombre}</b>
                    <small>{nombreCanal(o.channel || 'WEB')}</small>
                  </span>
                  <span className={s.recienteMonto}>{monto > 0 ? dinero(monto) : '—'}</span>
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
  return (
    <section className={s.tarjeta} aria-labelledby="ficha-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="ficha-titulo">Ficha del evento</h2>
      </header>
      {descripcion ? <p className={s.descripcion}>{descripcion}</p> : null}
      {cancelado ? <p className={s.cancelado}>Cancelado: {cancelado}</p> : null}
      <dl className={s.ficha}>
        {datos.map(([k, v]) => (
          <div key={k} data-param={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
