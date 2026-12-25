'use client';

import { PRECIOS_NUEVOS } from '../../_v5/rutas';
import Link from 'next/link';
import { eventTimeZone, zoneNote } from '@boletera/shared';
import { V4Icon } from '@boletera/ui';
import { TAQUILLA_URL, WEB_URL } from '@/lib/web-url';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { entero } from '../../_v5/numeros';
import { asRecord, formatInZone, formatWhen, readString, statusLabel } from '../_ticket/read';
import { FechasPildoras, MenuEvento } from './FechasEvento';
import { diasHasta, dinero, tonoDeEstado } from './util';
import s from './resumen.module.scss';

type Props = {
  event: unknown;
  eventId: string;
  token: string;
  vendidos: number;
  total: number;
  libres: number;
  pct: number;
  ingresos: number | null;
  ahora: number | null;
  puedeGestionar: boolean;
  puedeOrdenes: boolean;
  puedeInventario: boolean;
};

export function PortadaEvento({
  event,
  eventId,
  token,
  vendidos,
  total,
  libres,
  pct,
  ingresos,
  ahora,
  puedeGestionar,
  puedeOrdenes,
  puedeInventario,
}: Props) {
  const row = asRecord(event);
  const venue = asRecord(row.venue);
  const zona = eventTimeZone({ timezone: readString(row.timezone), venue });
  const titulo = readString(row.title) ?? 'Evento';
  const estado = readString(row.status);
  // Fuera de la zona de la plataforma la hora dice de dónde es («· hora de Cancún»).
  const notaZona = zoneNote(zona);
  const cuando = `${formatWhen(row.startsAt, zona)}${notaZona ? ` · ${notaZona}` : ''}`;
  const lugar = [readString(venue.name), readString(venue.city)].filter(Boolean).join(', ');
  const slug = readString(row.slug);
  const publicado =
    Boolean(readString(row.publishedAt)) && estado !== 'DRAFT' && estado !== 'CANCELLED';
  const tienda = publicado && slug ? `${WEB_URL}/events/${encodeURIComponent(slug)}` : null;
  const borrador = estado === 'DRAFT' || estado === 'ANNOUNCED';
  const inicio = readString(row.startsAt);
  const matiz = matizDeEvento(row.artwork);
  const seriesId = readString(row.seriesId);

  const dias = inicio && ahora != null ? diasHasta(inicio, ahora, zona) : null;
  const diaCorto = inicio ? formatInZone(new Date(inicio), zona, 'daymonth') : '';
  const faltan =
    dias == null
      ? { etiqueta: 'Fecha', valor: '—', unidad: '' }
      : dias > 1
        ? { etiqueta: `Faltan · ${diaCorto}`, valor: entero(dias), unidad: 'días' }
        : dias === 1
          ? { etiqueta: `Faltan · ${diaCorto}`, valor: '1', unidad: 'día' }
          : dias === 0
            ? { etiqueta: `Hoy · ${diaCorto}`, valor: 'Hoy', unidad: '' }
            : {
                etiqueta: `Fue el ${diaCorto}`,
                valor: entero(-dias),
                unidad: dias === -1 ? 'día atrás' : 'días atrás',
              };

  // Dentro de <dd> la lista de cifras es válida para lectores de pantalla; apagado, el orden es el de siempre.
  const ocupacion = (
    <span
      className={s.cabPista}
      role="progressbar"
      aria-label="Lugares ocupados"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <i style={{ width: `${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%` }} />
    </span>
  );

  // Maqueta «Ficha del evento» (propuesta, 24-12): cabecera clara con la foto, el estado, el título y las tres
  // acciones; debajo, cuatro cifras en su propia franja.
  return (
    <>
      <section
        className={PRECIOS_NUEVOS ? `${s.cabClara} ${s.cabNueva}` : s.cabClara}
        aria-labelledby="evento-titulo"
        data-evento=""
        style={{ ['--v4-ev-h' as string]: matiz }}
      >
        <div className={s.cabFoto} aria-hidden="true">
          <EventoArte
            artwork={row.artwork}
            imagen={readString(row.bannerImage) ?? readString(row.image)}
            variante="web"
            sizes="(max-width: 720px) 92vw, 180px"
            ancho={360}
          />
        </div>
        <div className={s.cabTexto}>
          <span className={s.estado} data-tono={tonoDeEstado(estado)}>
            {statusLabel(row.status)}
          </span>
          <h1
            id="evento-titulo"
            className={titulo.length > 40 ? `${s.cabTitulo} ${s.cabTituloLargo}` : s.cabTitulo}
          >
            {titulo}
          </h1>
          <ul className={s.cabMeta}>
            {cuando && cuando !== '—' ? (
              <li>
                <V4Icon name="calendar-blank" size={15} />
                <span>{cuando}</span>
              </li>
            ) : null}
            {lugar ? (
              <li>
                <V4Icon name="map-pin" size={15} />
                <span>{lugar}</span>
              </li>
            ) : null}
            {total > 0 ? (
              <li>
                <V4Icon name="users" size={15} />
                <span>{entero(total)} lugares</span>
              </li>
            ) : null}
          </ul>
          <FechasPildoras token={token} eventId={eventId} seriesId={seriesId} zona={zona} />
        </div>
        <div className={s.cabAcc}>
          {borrador && puedeGestionar ? (
            <Link href={`/events/${eventId}/edit?seccion=publicar`} className={s.cabBtnPrim}>
              Publicar
            </Link>
          ) : null}
          {puedeGestionar ? (
            <Link href={`/events/${eventId}/edit`} className={borrador ? s.cabBtn : s.cabBtnPrim}>
              Editar
            </Link>
          ) : null}
          {!borrador ? (
            <a
              href={`${TAQUILLA_URL}/venta?eventId=${encodeURIComponent(eventId)}`}
              target="_blank"
              rel="noreferrer"
              className={s.cabBtn}
            >
              Vender en taquilla
            </a>
          ) : null}
          {tienda ? (
            <a href={tienda} target="_blank" rel="noreferrer" className={s.cabBtn}>
              Ver en la tienda
            </a>
          ) : null}
          <MenuEvento
            eventId={eventId}
            seriesId={seriesId}
            puedeGestionar={puedeGestionar}
            puedeOrdenes={puedeOrdenes}
            puedeInventario={puedeInventario}
          />
        </div>
      </section>

      <dl
        className={PRECIOS_NUEVOS ? `${s.cabCifras} ${s.cabNueva}` : s.cabCifras}
        aria-label="Cifras del evento"
      >
        <div>
          <dt>Ocupados</dt>
          <dd>
            <b>{entero(vendidos)}</b>
            {total > 0 ? <small> de {entero(total)}</small> : null}
            {PRECIOS_NUEVOS ? ocupacion : null}
          </dd>
          {PRECIOS_NUEVOS ? null : ocupacion}
        </div>
        <div>
          <dt>Cobrado</dt>
          <dd>
            <b>{ingresos == null ? 'Sin dato' : dinero(ingresos)}</b>
          </dd>
        </div>
        <div>
          <dt>Libres</dt>
          <dd>
            <b>{entero(libres)}</b>
          </dd>
        </div>
        <div>
          <dt>{faltan.etiqueta}</dt>
          <dd>
            <b>{faltan.valor}</b>
            {faltan.unidad ? <small> {faltan.unidad}</small> : null}
          </dd>
        </div>
      </dl>
    </>
  );
}
