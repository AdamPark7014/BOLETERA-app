'use client';

import Link from 'next/link';
import { eventTimeZone, zoneNote } from '@boletera/shared';
import { V4Icon } from '@boletera/ui';
import { partirNombre } from '@/lib/partir-nombre';
import { EventoArte, matizDeEvento } from '../../../_listas/EventoArte';
import { asRecord, formatWhen, readString, statusLabel } from '../../_ticket/read';
import { tonoDeEstado } from '../../_v5/util';
import own from './edit-sections.module.scss';

/**
 * Lo que va arriba de «Editar evento»: la ruta (Eventos › el evento › Editar) y una cabecera del evento con su arte,
 * su estado, cuándo y dónde es. Es la misma portada del Resumen, en pequeño: aquí se edita, no se vigila la venta.
 */
export function CabezaEdicion({
  event,
  eventId,
  puedeDuplicar,
  duplicarAbierto,
  onDuplicar,
}: {
  event: unknown;
  eventId: string;
  puedeDuplicar: boolean;
  duplicarAbierto: boolean;
  onDuplicar: () => void;
}) {
  const row = asRecord(event);
  const venue = asRecord(row.venue);
  const titulo = readString(row.title) ?? 'Evento';
  const { nombre, gira } = partirNombre(titulo);
  const zona = eventTimeZone({ timezone: readString(row.timezone), venue });
  const notaZona = zoneNote(zona);
  const cuando = `${formatWhen(row.startsAt, zona)}${notaZona ? ` · ${notaZona}` : ''}`;
  const lugar = [readString(venue.name), readString(venue.city)].filter(Boolean).join(', ');
  const estado = readString(row.status);
  const imagen = readString(row.bannerImage) ?? readString(row.image);

  return (
    <>
      <nav aria-label="Dónde estás" className={own.ruta}>
        <ol className={own.migas}>
          <li>
            <Link href="/events">Eventos</Link>
          </li>
          <li>
            <Link href={`/events/${eventId}`}>{titulo}</Link>
          </li>
          <li aria-current="page">Editar</li>
        </ol>
      </nav>

      <header
        className={own.cabeza}
        data-evento=""
        style={{ ['--v4-ev-h' as string]: matizDeEvento(row.artwork) }}
      >
        <div className={own.cabezaFondo} aria-hidden="true">
          <EventoArte
            artwork={row.artwork}
            imagen={imagen}
            variante="icon"
            sizes="320px"
            ancho={200}
          />
        </div>
        <div className={own.cabezaVelo} aria-hidden="true" />
        <div className={own.cabezaFoto} aria-hidden="true">
          <EventoArte
            artwork={row.artwork}
            imagen={imagen}
            variante="web"
            sizes="(max-width: 720px) 112px, 240px"
            ancho={240}
          />
        </div>

        <div className={own.cabezaTexto}>
          <div className={own.cabezaFila}>
            <h1 className={own.cabezaTitulo}>
              <span className={own.cabezaRotulo}>Editar evento</span>
              {nombre}
              {gira ? <span className={own.cabezaGira}>{gira}</span> : null}
            </h1>
            <span className={own.estado} data-tono={tonoDeEstado(estado)}>
              {readString(row.publishedAt) && row.status === 'SCHEDULED'
                ? 'En venta'
                : statusLabel(row.status)}
            </span>
          </div>
          <ul className={own.cabezaMeta}>
            {cuando && cuando !== '—' ? (
              <li>
                <V4Icon name="calendar-blank" size={16} />
                <span>{cuando}</span>
              </li>
            ) : null}
            {lugar ? (
              <li>
                <V4Icon name="map-pin" size={16} />
                <span>{lugar}</span>
              </li>
            ) : null}
          </ul>
        </div>

        <div className={own.cabezaAcciones}>
          <Link href={`/events/${eventId}`} className={`${own.botonCristal} ${own.volver}`}>
            <V4Icon name="arrow-left" size={16} />
            Volver<span className={own.extra}> al evento</span>
          </Link>
          {puedeDuplicar ? (
            <button
              type="button"
              className={own.botonCristal}
              aria-haspopup="dialog"
              aria-expanded={duplicarAbierto}
              onClick={onDuplicar}
            >
              Duplicar<span className={own.extra}> evento</span>
            </button>
          ) : null}
        </div>
      </header>
    </>
  );
}
