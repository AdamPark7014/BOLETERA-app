// Página de artista o espectáculo (maqueta artista.html): próximas fechas con el recorrido en el mapa, datos y
// parecidos. Sin archivo de funciones pasadas: el API no lo da, y la sección no sale.

import Link from 'next/link';
import { FollowButton } from '@/components/FollowButton';
import { dinero, partesFecha } from '@/lib/inicio/fechas';
import { intentar } from '@/lib/tienda/grande-cargar';
import { paradasDeArtista, parecidos, type Parada } from '@/lib/tienda/paginas';
import { fotoDeArtista, type EventoApi } from '@/lib/tienda/portada';
import { PaginaGrande } from './CabezaGrande';
import { Flechas } from './Flechas';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { MapaMexico } from './MapaMexico';
import { categoriaDe, hrefCategoria } from './nombres';
import { Bloque, Cabecera } from './PaginaListas';

export type ArtistaApi = {
  id?: string;
  name: string;
  slug: string;
  bio?: string | null;
  image?: string | null;
  artwork?: Parameters<typeof fotoDeArtista>[0]['artwork'];
  genre?: string | null;
  website?: string | null;
  instagram?: string | null;
  spotify?: string | null;
  events: EventoApi[];
};

type DeLista = {
  slug: string;
  name: string;
  genre?: string | null;
  image?: string | null;
  artwork?: ArtistaApi['artwork'];
  upcomingCount?: number;
};

const fechas = (n: number) => `${n} ${n === 1 ? 'fecha' : 'fechas'}`;

function Fila({ p }: { p: Parada }) {
  const t = p.primera;
  return (
    <li id={t.slug}>
      <span className="l-dia">
        <b>{t.diaNum}</b>
        <small>{t.mes}</small>
      </span>
      <div>
        <h3>{t.ciudad || t.recinto}</h3>
        <p>{t.recinto}</p>
        <p>
          {p.funciones > 1 ? `${p.cuando} · ${p.funciones} funciones` : `${p.cuando} · ${t.hora} h`}{' '}
          {p.estado === 'agotado' ? <span className="etq etq-rojo">Agotado</span> : null}
          {p.estado === 'preventa' ? <span className="etq etq-oro">Preventa</span> : null}
        </p>
      </div>
      <div className="l-fin">
        {p.precio !== null && p.estado !== 'agotado' ? (
          <span className="l-precio">
            desde <b>{dinero(p.precio, t.moneda)}</b>
          </span>
        ) : null}
        {p.estado === 'agotado' ? (
          <span className="btn btn-linea btn-ch l-off">Agotado</span>
        ) : (
          <Link
            className={p.estado === 'preventa' ? 'btn btn-linea btn-ch' : 'btn btn-oro btn-ch'}
            href={t.href}
            prefetch={false}
            aria-label={`${p.estado === 'preventa' ? 'Preventa' : 'Comprar'}: ${t.ciudad}, ${p.cuando}`}
          >
            {p.estado === 'preventa' ? 'Preventa' : 'Comprar'}
          </Link>
        )}
      </div>
    </li>
  );
}

export async function PaginaArtista({ artista }: { artista: ArtistaApi }) {
  const ahora = new Date();
  const paradas = paradasDeArtista(artista.events, ahora);
  const primera = paradas[0]?.primera;
  const d = categoriaDe(primera?.clave ?? artista.events[0]?.category ?? 'OTHER');
  const f = primera ? partesFecha(primera.iso, primera.zona) : null;
  const larga = f ? `${f.diaSemLargo} ${f.dia} de ${f.mesLargo.toLocaleLowerCase('es-MX')}` : '';
  const ciudades = [...new Set(paradas.map((p) => p.primera.ciudad).filter(Boolean))];
  const total = paradas.reduce((n, p) => n + p.funciones, 0);
  const similares = parecidos((await intentar<DeLista[]>('/discovery/artists')) ?? [], artista);
  const conFoto = fotoDeArtista(artista);
  const enlaces = [
    { href: artista.website, texto: 'Sitio oficial' },
    { href: artista.instagram, texto: 'Instagram' },
    { href: artista.spotify, texto: 'Spotify' },
  ].filter((x): x is { href: string; texto: string } => Boolean(x.href));
  const parrafos = (artista.bio ?? '')
    .split(/\n{2,}/)
    .map((x) => x.trim())
    .filter(Boolean);

  return (
    <PaginaGrande ciudad={null} muestra={artista.events.some((e) => e.isSample)}>
      <Cabecera
        ruta={[
          ...(primera ? [{ texto: d.nombre, href: hrefCategoria(primera.clave) }] : []),
          { texto: artista.name },
        ]}
        kicker={
          <>
            <Ico id={d.icono} />
            {artista.genre || d.uno}
          </>
        }
        titulo={artista.name}
        bajada={
          total
            ? `${fechas(total)} en ${ciudades.length} ${ciudades.length === 1 ? 'ciudad' : 'ciudades'}.`
            : 'Por ahora no hay fechas anunciadas.'
        }
        lado={
          conFoto.tipo === 'ninguna' ? null : (
            <Foto
              foto={conFoto}
              titulo={artista.name}
              sizes="(max-width: 1099px) 100vw, 960px"
              ancho={1100}
            />
          )
        }
      >
        <div className="l-acciones">
          {total ? (
            <a className="btn btn-oro btn-gr" href="#fechas">
              Ver fechas <Ico id="flecha" />
            </a>
          ) : null}
          {artista.id ? (
            <FollowButton
              kind="ARTIST"
              targetId={artista.id}
              name={artista.name}
              clase="btn btn-linea btn-gr"
              icono={<Ico id="campana" />}
            />
          ) : null}
        </div>
      </Cabecera>

      {primera ? (
        <Bloque
          id="fechas"
          titulo="Próximas fechas"
          sub={`La siguiente: ${larga}${primera.ciudad ? `, ${primera.ciudad}` : ''}.`}
        >
          <div className="l-gira">
            <ul className="l-fechas">
              {paradas.map((p) => (
                <Fila key={p.primera.id} p={p} />
              ))}
            </ul>
            <MapaMexico
              ruta
              titulo="Mapa esquemático de la gira"
              nota="Recorrido de las fechas, numerado en orden. Mapa esquemático."
              pines={ciudades.map((c, i) => ({
                ciudad: c,
                numero: i + 1,
                href: `#${paradas.find((p) => p.primera.ciudad === c)!.primera.slug}`,
                activa: i === 0,
              }))}
            />
          </div>
        </Bloque>
      ) : null}

      <Bloque titulo={d.clase === 'conciertos' ? 'Sobre el artista' : 'Sobre el espectáculo'}>
        <div className="l-sobre">
          <div>
            {parrafos.map((x, i) => (
              <p key={i} className={i === 0 ? 'l-entrada' : undefined}>
                {x}
              </p>
            ))}
            {enlaces.map((l) => (
              <a key={l.texto} className="ver" href={l.href} target="_blank" rel="noreferrer">
                {l.texto}
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
            ))}
            <dl className="l-ficha">
              {artista.genre ? (
                <div>
                  <dt>Género</dt>
                  <dd>{artista.genre}</dd>
                </div>
              ) : null}
              <div>
                <dt>Próxima fecha</dt>
                <dd>
                  {primera
                    ? [`${primera.diaSem} ${primera.diaNum} ${primera.mes}`, primera.ciudad]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Sin anunciar'}
                </dd>
              </div>
              {ciudades.length ? (
                <div>
                  <dt>Ciudades</dt>
                  <dd>{ciudades.join(', ')}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </Bloque>

      {similares.length ? (
        <Bloque
          titulo={d.clase === 'conciertos' ? 'Artistas parecidos' : 'También te puede gustar'}
          extra={<Flechas carril="parecidos" />}
        >
          <div className="carril l-carril ars" id="parecidos">
            {similares.map((a) => (
              <Link key={a.slug} className="l-ar hov" href={`/artistas/${a.slug}`} prefetch={false}>
                <Foto foto={fotoDeArtista(a)} titulo={a.name} sizes="320px" ancho={500} />
                <h3>{a.name}</h3>
                <p>{a.genre}</p>
                <p className="c">{fechas(a.upcomingCount ?? 0)}</p>
              </Link>
            ))}
          </div>
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}
