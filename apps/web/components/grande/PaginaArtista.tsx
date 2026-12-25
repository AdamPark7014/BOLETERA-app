// Página de artista o espectáculo (maqueta artista.html): próximas fechas con el recorrido en el mapa, datos y
// fotos, las funciones que ya pasaron y artistas parecidos. Lo que no tenga dato no sale.

import Link from 'next/link';
import { FollowButton } from '@/components/FollowButton';
import { partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import { intentar } from '@/lib/tienda/grande-cargar';
import {
  nombreDeGira,
  paradasDeArtista,
  parecidos,
  pasadosDe,
  type Parada,
  type PasadoApi,
} from '@/lib/tienda/paginas';
import { fotoDeArtista, type EventoApi } from '@/lib/tienda/portada';
import { PaginaGrande } from './CabezaGrande';
import { Flechas } from './Flechas';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { CarrilArtistas, conFoto, type ArtistaDeLista } from './ListaEventos';
import { MapaMexico } from './MapaMexico';
import { categoriaDe, hrefCategoria } from './nombres';
import { Bloque, Cabecera } from './PaginaListas';
import { Pasados } from './Pasados';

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
  pastEvents?: PasadoApi[];
  /** Fotos de sus funciones, sin repetir el retrato. */
  gallery?: (Parameters<typeof fotoDeArtista>[0] & { title: string })[];
  /** La lista de funciones llegó a su tope: no se cuentan fechas. */
  truncated?: boolean;
  /** Mismo género; vacío si hay menos de tres. */
  similar?: ArtistaDeLista[];
};

const fechas = (n: number) => `${n} ${n === 1 ? 'fecha' : 'fechas'}`;

function Fila({ p }: { p: Parada }) {
  const t = p.primera;
  const sinCompra = p.estado === 'agotado' || p.estado === 'cerrado';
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
          {p.funciones > 1
            ? `${p.cuando} · ${p.funciones} funciones`
            : `${p.cuando} · ${t.hora}\u00a0h`}{' '}
          {p.estado === 'agotado' ? <span className="etq etq-rojo">Agotado</span> : null}
          {p.estado === 'preventa' ? <span className="etq etq-oro">Preventa</span> : null}
        </p>
      </div>
      <div className="l-fin">
        {p.precio !== null && !sinCompra ? (
          <span className="l-precio">
            desde <b>{precioCorto(p.precio, t.moneda)}</b>
          </span>
        ) : null}
        {sinCompra ? (
          <span className="btn btn-linea btn-ch l-off">
            {p.estado === 'agotado' ? 'Agotado' : 'Venta cerrada'}
          </span>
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

const facetasDeCategoria = async (clave: string) =>
  (
    await intentar<{ facets?: { genres?: { name: string }[] } }>(
      `/discovery/search?${new URLSearchParams({ category: clave, limit: '1' })}`
    )
  )?.facets ?? null;

export async function PaginaArtista({ artista }: { artista: ArtistaApi }) {
  const ahora = new Date();
  const paradas = paradasDeArtista(artista.events, ahora);
  const primera = paradas[0]?.primera;
  const d = categoriaDe(primera?.clave ?? artista.events[0]?.category ?? 'OTHER');
  const f = primera ? partesFecha(primera.iso, primera.zona) : null;
  const larga = f
    ? `${f.diaSemLargo} ${f.dia} de ${f.mesLargo.toLocaleLowerCase('es-MX')} de ${f.anio}`
    : '';
  const ciudades = [...new Set(paradas.map((p) => p.primera.ciudad).filter(Boolean))];
  const total = paradas.reduce((n, p) => n + p.funciones, 0);
  const clave = primera?.clave ?? artista.events[0]?.category;
  const [todos, deLaCategoria] = await Promise.all([
    intentar<ArtistaDeLista[]>('/discovery/artists'),
    clave ? facetasDeCategoria(clave) : null,
  ]);
  // Primero los que el API da de su género; el carril se completa con los de la misma categoría.
  const suyos = conFoto(artista.similar ?? []);
  const similares = [
    ...suyos,
    ...parecidos(
      conFoto(todos ?? []),
      artista,
      (deLaCategoria?.genres ?? []).map((g) => g.name)
    ).filter((a) => !suyos.some((s) => s.slug === a.slug)),
  ].slice(0, 10);
  const pasados = pasadosDe(artista.pastEvents);
  const galeria = (artista.gallery ?? [])
    .map(fotoDeArtista)
    .filter((f) => f.tipo !== 'ninguna')
    .slice(0, 3);
  const retrato = fotoDeArtista(artista);
  const gira = nombreDeGira(
    artista.name,
    artista.events.map((e) => e.title)
  );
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
            {artista.events.length && artista.events.every((e) => e.isSample) ? (
              <span className="ejemplo">Ejemplo</span>
            ) : null}
          </>
        }
        titulo={artista.name}
        bajada={
          artista.truncated
            ? gira
              ? `${gira}.`
              : ''
            : total
              ? `${gira ? `${gira}\u00A0· ` : ''}${fechas(total)} en ${ciudades.length} ${ciudades.length === 1 ? 'ciudad' : 'ciudades'}.`
              : 'Por ahora no hay fechas anunciadas.'
        }
        lado={
          retrato.tipo === 'ninguna' ? null : (
            <Foto
              foto={retrato}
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
              {gira ? (
                <div>
                  <dt>Gira</dt>
                  <dd>{gira}</dd>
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
          {galeria.length ? (
            <div className="l-galeria">
              {galeria.map((foto, i) => (
                <Foto
                  key={i}
                  foto={foto}
                  titulo={artista.name}
                  alt={`${artista.name}, foto ${i + 1}`}
                  sizes="(max-width: 699px) 100vw, 33vw"
                />
              ))}
            </div>
          ) : null}
        </div>
      </Bloque>

      {pasados.length ? (
        <Bloque
          id="pasados"
          titulo="Eventos pasados"
          sub="Archivo. Estas funciones ya terminaron y no están a la venta."
        >
          <Pasados lista={pasados} />
        </Bloque>
      ) : null}

      {similares.length ? (
        <Bloque
          titulo={d.clase === 'conciertos' ? 'Artistas parecidos' : 'También te puede gustar'}
          extra={<Flechas carril="parecidos" />}
        >
          <CarrilArtistas id="parecidos" artistas={similares} />
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}
