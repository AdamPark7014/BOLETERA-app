// Las tarjetas, las filas, las migas y las páginas de las pantallas de lista (resultados, categoría, ciudad, artista y
// recinto).

import Link from 'next/link';
import { precioCorto } from '@/lib/tienda/precio';
import {
  fotoDeArtista,
  lugarDe,
  tarjetaDe,
  type EventoApi,
  type Tarjeta as Datos,
} from '@/lib/tienda/portada';
import { paginas } from '@/lib/tienda/busqueda';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { categoriaDe, colorDe } from './nombres';
import { Accion, Muestra, Nombre } from './comunes';

export function Migas({ partes }: { partes: { texto: string; href?: string }[] }) {
  return (
    <nav className="l-migas" aria-label="Ruta">
      <Link href="/">Inicio</Link>
      {partes.map((p) => (
        <span key={p.texto} className="l-miga">
          <i>/</i>
          {p.href ? (
            <Link href={p.href}>{p.texto}</Link>
          ) : (
            <span aria-current="page">{p.texto}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function Tarjeta({ e, ahora }: { e: EventoApi; ahora: Date }) {
  const t = tarjetaDe(e, ahora);
  const d = categoriaDe(t.clave);
  const estado = t.agotado
    ? { clase: 'etq-rojo', texto: 'Agotado' }
    : t.cerrado
      ? { clase: 'etq-amb', texto: 'Venta cerrada' }
      : t.preventa
        ? { clase: 'etq-oro', texto: 'Preventa' }
        : e.lowStock
          ? { clase: 'etq-amb', texto: 'Últimos lugares' }
          : null;
  return (
    <Link
      className={`l-card ${colorDe(t.clave)}`}
      href={t.href}
      prefetch={false}
      data-agotado={t.agotado ? '' : undefined}
    >
      <div className="l-foto">
        <Foto
          foto={t.foto}
          titulo={t.titulo}
          hue={t.hue}
          sizes="(max-width: 699px) 120vw, 860px"
          ancho={1200}
        />
        <span className="l-dia">
          <b>{t.diaNum}</b>
          <small>{t.mes}</small>
        </span>
        {estado ? <span className={`etq ${estado.clase}`}>{estado.texto}</span> : null}
      </div>
      {/* Un título largo baja de letra: a cuatro renglones empujaba la fecha y el precio. */}
      <div className="l-cuerpo" data-largo={t.titulo.length > 34 ? '' : undefined}>
        <span className="l-cat">
          <Ico id={d.icono} />
          {t.genero || d.uno}
          {t.muestra ? <em>Ejemplo</em> : null}
        </span>
        <h3>
          <Nombre titulo={t.titulo} />
        </h3>
        <p>
          {t.fechas > 1
            ? `${t.cuando} · ${t.fechas}\u00a0funciones`
            : `${t.cuando} · ${t.hora}\u00a0h`}
        </p>
        <p>{lugarDe(t)}</p>
        <div className="l-pie">
          <span className="l-precio">
            {t.agotado ? 'Agotado' : null}
            {!t.agotado && t.precio !== null ? (
              <>
                desde <b>{precioCorto(t.precio, t.moneda)}</b>
              </>
            ) : null}
          </span>
          <Accion e={t} />
        </div>
      </div>
    </Link>
  );
}

export function Rejilla({
  eventos,
  ahora,
  cuatro = false,
  suelta = false,
}: {
  eventos: EventoApi[];
  ahora: Date;
  cuatro?: boolean;
  /** Dentro de un carril: solo las tarjetas, sin la rejilla. */
  suelta?: boolean;
}) {
  const tarjetas = eventos.map((e) => <Tarjeta key={e.id} e={e} ahora={ahora} />);
  if (suelta) return <>{tarjetas}</>;
  return <div className={cuatro ? 'l-rejilla cuatro' : 'l-rejilla'}>{tarjetas}</div>;
}

/** Las filas compactas: foto chica, nombre, fecha y precio. */
export function Filas({ eventos, dos = false }: { eventos: Datos[]; dos?: boolean }) {
  return (
    <ul className={dos ? 'l-filas dos' : 'l-filas'}>
      {eventos.map((e) => (
        <li key={e.id}>
          <Link
            className={`l-fila ${colorDe(e.clave)}`}
            href={e.href}
            prefetch={false}
            data-agotado={e.agotado ? '' : undefined}
          >
            <div className="l-mini">
              <Foto foto={e.foto} titulo={e.titulo} hue={e.hue} sizes="140px" ancho={300} />
            </div>
            <div className="l-info">
              <h3>
                <Nombre titulo={e.titulo} />
              </h3>
              <p>{lugarDe(e)}</p>
              <p>
                {e.fechas > 1 ? e.cuando : `${e.cuando} · ${e.hora}\u00a0h`}{' '}
                {e.agotado ? <span className="etq etq-rojo">Agotado</span> : null}
                {!e.agotado && e.cerrado ? (
                  <span className="etq etq-amb">Venta cerrada</span>
                ) : null}
                {!e.agotado && e.preventa ? <span className="etq etq-oro">Preventa</span> : null}
                <Muestra si={e.muestra} />
              </p>
            </div>
            <div className="l-fin">
              {e.precio !== null && !e.agotado ? (
                <span className="l-precio">
                  desde <b>{precioCorto(e.precio, e.moneda)}</b>
                </span>
              ) : null}
              <Accion e={e} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export type ArtistaDeLista = {
  slug: string;
  name: string;
  genre?: string | null;
  image?: string | null;
  artwork?: Parameters<typeof fotoDeArtista>[0]['artwork'];
  upcomingCount?: number;
};

/** Ninguna tarjeta sin foto: quien no tiene imagen propia no entra. */
export const conFoto = (lista: ArtistaDeLista[]) =>
  lista.filter((a) => fotoDeArtista(a).tipo !== 'ninguna');

export function CarrilArtistas({ id, artistas }: { id: string; artistas: ArtistaDeLista[] }) {
  return (
    <div className="carril l-carril ars" id={id} data-scroll-x>
      {artistas.map((a) => (
        <Link key={a.slug} className="l-ar hov" href={`/artistas/${a.slug}`} prefetch={false}>
          <Foto foto={fotoDeArtista(a)} titulo={a.name} sizes="480px" ancho={500} />
          <div>
            <h3>{a.name}</h3>
            {a.genre ? <p>{a.genre}</p> : null}
            <p className="c">
              {`${a.upcomingCount ?? 0}\u00a0${a.upcomingCount === 1 ? 'fecha' : 'fechas'}`}
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}

export function Paginas({
  actual,
  total,
  href,
}: {
  actual: number;
  total: number;
  href: (pagina: number) => string;
}) {
  if (total < 2) return null;
  const atras = (
    <span className="l-volteo">
      <Ico id="flecha" />
    </span>
  );
  return (
    <nav className="l-pags" aria-label="Páginas">
      {actual > 1 ? (
        <Link href={href(actual - 1)} aria-label="Página anterior">
          {atras}
        </Link>
      ) : (
        <span className="apagada" aria-hidden="true">
          {atras}
        </span>
      )}
      {paginas(actual, total).map((n, i) =>
        n ? (
          <Link key={n} href={href(n)} aria-current={n === actual ? 'page' : undefined}>
            {n}
          </Link>
        ) : (
          <span key={`s${i}`}>…</span>
        )
      )}
      {actual < total ? (
        <Link href={href(actual + 1)} aria-label="Página siguiente">
          <Ico id="flecha" />
        </Link>
      ) : null}
    </nav>
  );
}
