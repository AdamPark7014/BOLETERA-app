'use client';

import Link from 'next/link';
import { useState } from 'react';
import { V4Icon } from '@boletera/ui';
import type { MetricsAlert } from '@boletera/shared';
import { useMetricsAlerts } from '@/lib/queries/metrics';
import { useRecommendationBundle } from '@/lib/queries/pricing';
import { formatWhen, readOffers, readString } from '../_ticket/read';
import { dinero } from './util';
import s from './resumen.module.scss';

type ItemProps = {
  hecho: boolean;
  titulo: string;
  detalle?: string | null;
  accion?: { href: string; texto: string } | null;
  tono?: 'urgente';
};

function Item({ hecho, titulo, detalle, accion, tono }: ItemProps) {
  return (
    <li className={s.sigue} data-hecho={hecho ? '' : undefined} data-tono={tono}>
      <span className={s.sigueMarca} aria-hidden="true">
        {hecho ? <V4Icon name="check" size={14} /> : null}
      </span>
      <div className={s.sigueTexto}>
        <b>{titulo}</b>
        {detalle ? <span>{detalle}</span> : null}
        <span className={s.soloLector}>{hecho ? 'Hecho' : 'Pendiente'}</span>
      </div>
      {accion ? (
        <Link href={accion.href} className={s.sigueAccion}>
          {accion.texto}
        </Link>
      ) : null}
    </li>
  );
}

/** «Ritmo de venta bajo — Gran Gala» dentro de la página de Gran Gala: el nombre del evento sobra. */
function sinEvento(titulo: string, evento: string | null): string {
  if (!evento) return titulo;
  const t = titulo.replace(
    new RegExp(`\\s*[—–-]\\s*${evento.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`),
    ''
  );
  return t || titulo;
}

function ItemsAlertas({ eventId, evento }: { eventId: string; evento: string | null }) {
  const alertas = useMetricsAlerts({ eventId });
  const lista: MetricsAlert[] = (alertas.data?.alerts ?? [])
    .filter((a) => !a.entityId || a.entityId === eventId)
    .slice(0, 3);
  return (
    <>
      {lista.map((a) => (
        <Item
          key={a.id}
          hecho={false}
          tono={a.severity === 'critical' ? 'urgente' : undefined}
          titulo={sinEvento(a.title, evento)}
          detalle={a.suggestedAction}
        />
      ))}
    </>
  );
}

function ItemPrecio({ eventId, puedeAplicar }: { eventId: string; puedeAplicar: boolean }) {
  const paquete = useRecommendationBundle(eventId);
  const [oculto, setOculto] = useState(false);
  const top = (paquete.data?.recommendations ?? [])
    .filter((r) => r.direction !== 'hold' && r.recommendedPrice !== r.currentPrice)
    .sort((a, b) => Math.abs(b.deltaPercent) - Math.abs(a.deltaPercent))[0];
  if (oculto || !top) return null;
  const baja = top.recommendedPrice < top.currentPrice;
  return (
    <li className={s.sigue}>
      <span className={s.sigueMarca} aria-hidden="true" />
      <div className={s.sigueTexto}>
        <b>Recomendación de precio</b>
        <span>
          {top.name || top.zone}: {baja ? 'bajar' : 'subir'} de {dinero(top.currentPrice)} a{' '}
          {dinero(top.recommendedPrice)}.
        </span>
        {!puedeAplicar ? <span>Solo administración aplica precios.</span> : null}
      </div>
      <div className={s.sigueAcciones}>
        <Link href={`/pricing?evento=${encodeURIComponent(eventId)}`} className={s.sigueAccion}>
          {puedeAplicar ? 'Revisar y aplicar' : 'Revisar'}
        </Link>
        <button type="button" className={s.sigueDescartar} onClick={() => setOculto(true)}>
          Descartar
        </button>
      </div>
    </li>
  );
}

/** Lo que falta hacer según el estado real del evento: publicación, precios, recomendación y alertas. */
export function LoQueSigue({
  event,
  eventId,
  vendidos,
  puedeGestionar,
  puedeMetricas,
  puedePrecios,
  puedeAplicar,
}: {
  event: Record<string, unknown>;
  eventId: string;
  vendidos: number;
  puedeGestionar: boolean;
  puedeMetricas: boolean;
  puedePrecios: boolean;
  puedeAplicar: boolean;
}) {
  const zona = readString(event.timezone) ?? 'America/Mexico_City';
  const estado = readString(event.status);
  const publicadoEn = readString(event.publishedAt);
  const publicado = Boolean(publicadoEn) && estado !== 'DRAFT' && estado !== 'CANCELLED';
  const ofertas = readOffers(event);
  const precios = ofertas.map((o) => o.basePrice).filter((p) => p > 0);
  const minimo = precios.length ? Math.min(...precios) : 0;
  const maximo = precios.length ? Math.max(...precios) : 0;

  return (
    <section className={s.tarjeta} aria-labelledby="sigue-titulo">
      <header className={s.tarjetaCabeza}>
        <h2 id="sigue-titulo">Lo que sigue</h2>
      </header>
      <ul className={s.sigueLista}>
        {/* Lo urgente primero (revisor 25-12): las alertas van antes de la lista de pasos. */}
        {puedeMetricas ? <ItemsAlertas eventId={eventId} evento={readString(event.title)} /> : null}
        <Item
          hecho={publicado}
          titulo={publicado ? 'Publicado en la tienda' : 'Publicar en la tienda'}
          detalle={
            publicado
              ? formatWhen(publicadoEn, zona)
              : estado === 'CANCELLED'
                ? 'El evento está cancelado.'
                : 'Todavía no es visible para el público.'
          }
          accion={
            !publicado && puedeGestionar && estado !== 'CANCELLED'
              ? { href: `/events/${eventId}/edit?seccion=publicar`, texto: 'Publicar' }
              : null
          }
        />
        <Item
          hecho={ofertas.length > 0}
          titulo={
            ofertas.length > 0
              ? `Precios de ${ofertas.length} ${ofertas.length === 1 ? 'zona' : 'zonas'}`
              : 'Agregar zonas y precios'
          }
          detalle={
            ofertas.length > 0 && maximo > 0
              ? minimo === maximo
                ? dinero(minimo)
                : `De ${dinero(minimo)} a ${dinero(maximo)}`
              : 'Sin zonas no hay nada que vender.'
          }
          accion={
            ofertas.length === 0 && puedeGestionar
              ? { href: `/events/${eventId}?seccion=zonas`, texto: 'Agregar' }
              : null
          }
        />
        {publicado && vendidos === 0 ? (
          <Item
            hecho={false}
            titulo="Aún sin ventas"
            detalle="Revisa precios y canales de venta."
            accion={{ href: `/events/${eventId}?seccion=canales`, texto: 'Ver canales' }}
          />
        ) : null}
        {puedePrecios ? <ItemPrecio eventId={eventId} puedeAplicar={puedeAplicar} /> : null}
      </ul>
    </section>
  );
}
