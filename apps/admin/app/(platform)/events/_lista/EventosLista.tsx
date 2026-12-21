'use client';

import Link from 'next/link';
import { V4Icon, V4Meter, V4SrOnly, V4Status } from '@boletera/ui';
import { EventoArte } from '../../_listas/EventoArte';
import { cuenta } from '../../_listas/dinero';
import { categoryLabel } from '../_ticket/read';
import { MenuFila, type AccionMenu } from './MenuFila';
import {
  diaDelEvento,
  horaDelEvento,
  ocupacion,
  palabraDeDia,
  pctTexto,
  type Evento,
  type EstadoVisible,
} from './eventos';
import s from './eventos.module.scss';

const COLOR_BARRA = { tinta: undefined, ambar: 'var(--v4-warn)', verde: 'var(--v4-ok)' } as const;

export function EncabezadoColumnas() {
  return (
    <div className={s.columnas} aria-hidden="true">
      <span />
      <span>Evento</span>
      <span>Fecha</span>
      <span>Ocupación</span>
      <span>Estado</span>
      <span />
    </div>
  );
}

export function FilaEvento({
  evento: e,
  estado,
  hoy,
  acciones,
}: {
  evento: Evento;
  estado: EstadoVisible;
  hoy: string;
  acciones: readonly AccionMenu[];
}) {
  const oc = ocupacion(e);
  const palabra = palabraDeDia(e.empieza, e.zona, hoy);
  // Género si el evento lo trae; si no, su categoría (también dato real).
  const sublinea = e.genero ?? (e.categoria ? categoryLabel(e.categoria) : null);
  const lugar = [e.recinto ?? 'Sin recinto', e.ciudad].filter(Boolean).join(' · ');
  return (
    <li className={s.fila}>
      <span className={s.arte}>
        <EventoArte
          artwork={e.artwork}
          imagen={e.imagen}
          variante="card"
          sizes="(max-width: 720px) 84px, 156px"
          ancho={156}
        />
      </span>
      <div className={s.nombre}>
        <Link href={`/events/${e.id}`} className={s.titulo}>
          {e.titulo}
          {e.soloSuites ? <span className={s.suites}>Solo suites</span> : null}
        </Link>
        {sublinea ? <span className={s.genero}>{sublinea}</span> : null}
        <span className={s.lugar}>{lugar}</span>
      </div>
      <div className={s.fecha}>
        <V4SrOnly>Fecha: </V4SrOnly>
        <b className={palabra === 'Hoy' ? s.fechaHoy : undefined}>
          {palabra ?? diaDelEvento(e.empieza, e.zona)}
        </b>
        <span>
          {palabra ? (
            <>
              <span className={s.junto}>{diaDelEvento(e.empieza, e.zona)}</span>
              {' · '}
            </>
          ) : null}
          <span className={s.junto}>{horaDelEvento(e.empieza, e.zona)}</span>
        </span>
      </div>
      <div className={s.ocup}>
        {e.estado === 'DRAFT' ? (
          // Un borrador no vende: «0 de 250 vendidos» no decía nada.
          <span className={s.ocupVacia}>Sin ventas todavía</span>
        ) : oc.cupo > 0 ? (
          <>
            <div className={s.ocupTop}>
              <span>
                <b>{cuenta(oc.vendidas)}</b> de {cuenta(oc.cupo)}
                <V4SrOnly> vendidos</V4SrOnly>
              </span>
              <span className={s.pct}>{pctTexto(oc.pct, oc.vendidas)}</span>
            </div>
            <V4Meter
              value={oc.pct ?? 0}
              color={COLOR_BARRA[estado.barra]}
              label={`${cuenta(oc.vendidas)} boletos de ${cuenta(oc.cupo)}`}
            />
          </>
        ) : e.cupoAbierto ? (
          <div className={s.ocupTop}>
            <span>
              <b>{cuenta(oc.vendidas)}</b> vendidos
            </span>
          </div>
        ) : (
          <span className={s.ocupVacia}>Sin cupo definido</span>
        )}
      </div>
      <V4Status tone={estado.tono} className={s.estado}>
        {estado.palabra}
      </V4Status>
      <MenuFila titulo={e.titulo} acciones={acciones} />
    </li>
  );
}

/** Números de página, «Anterior» y «Siguiente»: enlaces reales, la página va en la dirección. */
export function Paginas({
  actual,
  total,
  href,
  numeros,
}: {
  actual: number;
  total: number;
  href: (pagina: number) => string;
  numeros: (number | '…')[];
}) {
  if (total <= 1) return null;
  return (
    <nav className={s.paginas} aria-label="Páginas de eventos">
      {actual > 1 ? (
        <Link href={href(actual - 1)} scroll={false} className={s.sig} aria-label="Página anterior">
          <V4Icon name="caret-left" size={16} />
        </Link>
      ) : null}
      {numeros.map((n, i) =>
        n === '…' ? (
          <span key={`p-${i}`} className={s.puntos} aria-hidden="true">
            …
          </span>
        ) : (
          <Link
            key={n}
            href={href(n)}
            scroll={false}
            className={s.numero}
            aria-current={n === actual ? 'page' : undefined}
            aria-label={`Página ${n}`}
          >
            {n}
          </Link>
        )
      )}
      {actual < total ? (
        <Link
          href={href(actual + 1)}
          scroll={false}
          className={s.sig}
          aria-label="Página siguiente"
        >
          Siguiente
          <V4Icon name="caret-right" size={16} />
        </Link>
      ) : null}
    </nav>
  );
}
