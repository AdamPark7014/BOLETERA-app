// Resultados de búsqueda (maqueta resultados.html): los filtros son los de `GET discovery/search` y viven en la
// dirección. Si el API no contesta, sube a la pantalla de error, que reintenta.

import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  artistasHallados,
  CLAVES,
  consulta,
  hrefCon,
  soloTexto,
  VENTA,
  type Filtros,
  type RespuestaBusqueda,
} from '@/lib/tienda/busqueda';
import { claveDia, partesFecha } from '@/lib/inicio/fechas';
import { intentar, leer } from '@/lib/tienda/grande-cargar';
import type { Nombrados } from '@/lib/tienda/sugerencias';
import { fotoDeArtista, hrefCiudad, tarjetaDe } from '@/lib/tienda/portada';
import { PaginaGrande } from './CabezaGrande';
import { opcionesContadas, type OpcionCuando } from '@/lib/tienda/cuando';
import { opcionesDeFecha } from './fechas-opciones';
import { Ico } from './iconos';
import { Foto } from './Foto';
import { Filas, Migas, Paginas, Rejilla, type ArtistaDeLista } from './ListaEventos';
import { MapaMexico } from './MapaMexico';
import { categoriaDe, enOrdenDeMenu } from './nombres';
import { Orden } from './Orden';
import { PanelFiltros } from './PanelFiltros';

const POR_PAGINA = '24';

function titulo(f: Filtros): string {
  if (f.q) return `Resultados para «${f.q}»`;
  const cat = f.category ? categoriaDe(f.category).nombre : '';
  if (cat && f.city) return `${cat} en ${f.city}`;
  if (cat) return cat;
  if (f.city) return `Eventos en ${f.city}`;
  if (f.sale === 'presale') return 'Preventas';
  if (f.sale === 'lowstock') return 'Últimos lugares';
  return 'Todos los eventos';
}

function Opcion({
  href,
  activa,
  texto,
  cuantos,
}: {
  href: string;
  activa: boolean;
  texto: string;
  cuantos?: number;
}) {
  return (
    <Link className="l-op" href={href} aria-current={activa ? 'true' : undefined} scroll={false}>
      <span>{texto}</span>
      {cuantos === undefined ? null : <small>{cuantos}</small>}
    </Link>
  );
}

function Grupo({
  titulo: t,
  abierto = false,
  children,
}: {
  titulo: string;
  abierto?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="l-grupo" open={abierto}>
      <summary>
        <h2>{t}</h2>
        <Ico id="abajo" />
      </summary>
      <div className="l-ops">{children}</div>
    </details>
  );
}

function ListaFiltros({ f, r, ahora }: { f: Filtros; r: RespuestaBusqueda; ahora: Date }) {
  const facetas = r.facets ?? {};
  const categorias = enOrdenDeMenu(
    (facetas.categories ?? []).map((c) => ({ clave: c.key, cuenta: c.count }))
  );
  const suma = (l: { count: number }[] = []) => l.reduce((n, x) => n + x.count, 0) || undefined;
  const hoy = claveDia(ahora);
  // Con conteos del API, los periodos que sí tienen funciones; sin ellos, las opciones de siempre.
  const fechas: OpcionCuando[] = facetas.when
    ? opcionesContadas(facetas.when)
    : [{ valor: 'hoy', texto: 'Hoy', desde: hoy, hasta: hoy }, ...opcionesDeFecha(ahora)];
  return (
    <>
      <Grupo titulo="Categoría" abierto>
        <Opcion
          href={hrefCon(f, { category: '', genre: '' })}
          activa={!f.category}
          texto="Todas"
          cuantos={suma(facetas.categories)}
        />
        {categorias.map((c) => (
          <Opcion
            key={c.clave}
            href={hrefCon(f, { category: c.clave, genre: '' })}
            activa={f.category === c.clave}
            texto={categoriaDe(c.clave).nombre}
            cuantos={c.cuenta}
          />
        ))}
        {f.category && facetas.genres?.length ? (
          <div className="l-subs">
            {facetas.genres.slice(0, 12).map((g) => (
              <Opcion
                key={g.name}
                href={hrefCon(f, { genre: f.genre === g.name ? '' : g.name })}
                activa={f.genre === g.name}
                texto={g.name}
                cuantos={g.count}
              />
            ))}
          </div>
        ) : null}
      </Grupo>
      <Grupo titulo="Ciudad" abierto>
        <Opcion
          href={hrefCon(f, { city: '' })}
          activa={!f.city}
          texto="Todo México"
          cuantos={suma(facetas.cities)}
        />
        {(facetas.cities ?? []).map((c) => (
          <Opcion
            key={c.name}
            href={hrefCon(f, { city: c.name })}
            activa={f.city === c.name}
            texto={c.name}
            cuantos={c.count}
          />
        ))}
      </Grupo>
      <Grupo titulo="Cuándo" abierto>
        <Opcion
          href={hrefCon(f, { from: '', to: '' })}
          activa={!f.from && !f.to}
          texto="Cualquier fecha"
        />
        {fechas.map((o) => (
          <Opcion
            key={o.valor}
            href={hrefCon(f, { from: o.desde, to: o.hasta })}
            activa={f.from === o.desde && f.to === o.hasta}
            texto={o.texto}
            cuantos={o.cuantos}
          />
        ))}
        <form className="l-rango" action="/buscar">
          {CLAVES.filter((k) => !['from', 'to', 'page'].includes(k) && f[k]).map((k) => (
            <input key={k} type="hidden" name={k} value={f[k]} />
          ))}
          <label>
            Desde
            <input type="date" name="from" min={hoy} defaultValue={f.from} />
          </label>
          <label>
            Hasta
            <input type="date" name="to" min={hoy} defaultValue={f.to} />
          </label>
          <button type="submit" className="btn btn-linea btn-ch">
            Ver esas fechas
          </button>
        </form>
      </Grupo>
      {facetas.priceMax?.length ? (
        <Grupo titulo="Precio desde">
          <Opcion
            href={hrefCon(f, { priceMax: '' })}
            activa={!f.priceMax}
            texto="Cualquier precio"
          />
          {facetas.priceMax.map((p) => (
            <Opcion
              key={p.value}
              href={hrefCon(f, { priceMax: String(p.value) })}
              activa={f.priceMax === String(p.value)}
              texto={`Hasta $${p.value.toLocaleString('es-MX')}`}
              cuantos={p.count}
            />
          ))}
        </Grupo>
      ) : null}
      {facetas.sale?.length ? (
        <Grupo titulo="Disponibilidad">
          <Opcion href={hrefCon(f, { sale: '' })} activa={!f.sale} texto="Todo" />
          {facetas.sale
            .filter((s) => VENTA[s.key])
            .map((s) => (
              <Opcion
                key={s.key}
                href={hrefCon(f, { sale: s.key })}
                activa={f.sale === s.key}
                texto={VENTA[s.key]!}
                cuantos={s.count}
              />
            ))}
        </Grupo>
      ) : null}
      {facetas.venues?.length ? (
        <Grupo titulo="Recinto">
          <Opcion href={hrefCon(f, { venueSlug: '' })} activa={!f.venueSlug} texto="Todos" />
          {facetas.venues.slice(0, 20).map((v) => (
            <Opcion
              key={v.slug}
              href={hrefCon(f, { venueSlug: v.slug })}
              activa={f.venueSlug === v.slug}
              texto={v.name}
              cuantos={v.count}
            />
          ))}
        </Grupo>
      ) : null}
    </>
  );
}

/** Los filtros puestos, cada uno con su forma de quitarse. */
function activos(f: Filtros, r: RespuestaBusqueda): { texto: string; href: string }[] {
  const l: { texto: string; href: string }[] = [];
  const quitar = (texto: string, cambio: Filtros) => l.push({ texto, href: hrefCon(f, cambio) });
  if (f.q) quitar(`«${f.q}»`, { q: '' });
  if (f.category) quitar(categoriaDe(f.category).nombre, { category: '', genre: '' });
  if (f.genre) quitar(f.genre, { genre: '' });
  if (f.city) quitar(f.city, { city: '' });
  if (f.venueSlug) {
    const v = r.facets?.venues?.find((x) => x.slug === f.venueSlug);
    quitar(v?.name ?? 'Recinto', { venueSlug: '' });
  }
  if (f.artistSlug) quitar('Artista', { artistSlug: '' });
  if (f.from || f.to) {
    // La fecha sin hora se lee en UTC: en México saldría el día anterior.
    const dia = (x?: string) => {
      if (!x) return '';
      const p = partesFecha(x, 'UTC');
      return `${p.dia} ${p.mes}`;
    };
    const desde = dia(f.from);
    const hasta = dia(f.to);
    quitar(
      desde && hasta && desde !== hasta ? `Del ${desde} al ${hasta}` : desde || `Hasta ${hasta}`,
      { from: '', to: '' }
    );
  }
  if (f.priceMax) quitar(`Hasta $${Number(f.priceMax).toLocaleString('es-MX')}`, { priceMax: '' });
  if (f.sale) quitar(VENTA[f.sale]!, { sale: '' });
  return l;
}

const FORMAS = [
  { valor: 'rejilla', texto: 'Cuadrícula', icono: 'cuadros' },
  { valor: 'lista', texto: 'Lista', icono: 'menu' },
  { valor: 'mapa', texto: 'Mapa', icono: 'pin' },
] as const;

function Vistas({ f, puesta }: { f: Filtros; puesta: string }) {
  return (
    <div className="l-vistas" role="group" aria-label="Forma de ver">
      {FORMAS.map((v) => (
        <Link
          key={v.valor}
          className={`v-${v.valor}`}
          href={hrefCon(f, { vista: v.valor })}
          aria-current={puesta === v.valor ? 'true' : undefined}
          aria-label={`Ver en ${v.texto.toLocaleLowerCase('es-MX')}`}
          scroll={false}
          replace
        >
          <Ico id={v.icono} />
          <span>{v.texto}</span>
        </Link>
      ))}
    </div>
  );
}

/** El mapa con cuántos eventos hay por ciudad; tocar una filtra. */
function Mapa({ f, r }: { f: Filtros; r: RespuestaBusqueda }) {
  const ciudades = (r.facets?.cities ?? []).filter((c) => c.count > 0);
  if (!ciudades.length) return null;
  return (
    <div className="l-mapa-res">
      <MapaMexico
        titulo="Mapa esquemático de México con eventos por ciudad"
        nota="Toca una ciudad para ver sus eventos. Mapa esquemático."
        pines={ciudades.map((c) => ({
          ciudad: c.name,
          numero: c.count,
          href: hrefCon(f, { city: c.name }),
          activa: f.city === c.name,
        }))}
      />
    </div>
  );
}

/** Lo que se buscó es un artista o un recinto: su página, con todas sus fechas, queda a un toque. */
async function Directos({ q }: { q: string }) {
  const [s, catalogo] = await Promise.all([
    intentar<Nombrados & { cities?: { title: string }[] }>(
      `/smart-search/suggest?${new URLSearchParams({ q, limit: '6' })}`
    ),
    intentar<ArtistaDeLista[]>('/discovery/artists?limit=200'),
  ]);
  const artistas = artistasHallados(s?.artists, catalogo);
  const ciudades = (s?.cities ?? []).slice(0, Math.min(1, 3 - artistas.length));
  const recintos = (s?.venues ?? []).slice(0, 3 - artistas.length - ciudades.length);
  if (!artistas.length && !ciudades.length && !recintos.length) return null;
  return (
    <nav
      className="l-directos"
      aria-label="Artistas, ciudades y recintos que coinciden"
      data-scroll-x
    >
      {artistas.map((a) => (
        <Link key={a.slug} href={`/artistas/${a.slug}`} prefetch={false}>
          {fotoDeArtista(a).tipo === 'ninguna' ? (
            <span className="l-pin">
              <Ico id="nota" />
            </span>
          ) : (
            <Foto foto={fotoDeArtista(a)} titulo={a.name} sizes="64px" ancho={160} />
          )}
          <span>
            <b>{a.name}</b>
            <small>
              {a.upcomingCount === 1 ? 'Ver su fecha' : `Ver sus ${a.upcomingCount} fechas`}
            </small>
          </span>
          <Ico id="flecha" />
        </Link>
      ))}
      {ciudades.map((c) => (
        <Link key={c.title} href={hrefCiudad(c.title)} prefetch={false}>
          <span className="l-pin">
            <Ico id="pin" />
          </span>
          <span>
            <b>Todo en {c.title}</b>
            <small>Cartelera de la ciudad</small>
          </span>
          <Ico id="flecha" />
        </Link>
      ))}
      {recintos.map((v) => (
        <Link key={v.slug} href={`/venues/${v.slug}`} prefetch={false}>
          <span className="l-pin">
            <Ico id="pin" />
          </span>
          <span>
            <b>{v.title}</b>
            <small>{v.subtitle ? `Recinto · ${v.subtitle}` : 'Recinto'}</small>
          </span>
          <Ico id="flecha" />
        </Link>
      ))}
    </nav>
  );
}

export async function Resultados({ filtros: f }: { filtros: Filtros }) {
  const r = await leer<RespuestaBusqueda>(
    `/discovery/search?${consulta({ ...f, vista: undefined }, { limit: POR_PAGINA })}`
  );
  // Una dirección vieja o escrita a mano puede pedir una página que ya no existe: se va a la última.
  if (r.pages && Number(f.page) > r.pages) redirect(hrefCon(f, { page: String(r.pages) }));
  const ahora = new Date();
  const puestos = activos(f, r);
  // Sin elegir: filas en el teléfono y cuadrícula en lo demás, como la maqueta.
  const movil = /Mobi/.test((await headers()).get('user-agent') ?? '');
  const vista = f.vista ?? (movil ? 'lista' : 'rejilla');
  return (
    <PaginaGrande ciudad={f.city ?? null} muestra={r.items.some((e) => e.isSample)}>
      <section className="l-busq w" data-buscar="">
        <Migas partes={[{ texto: 'Resultados' }]} />
        <h1>{titulo(f)}</h1>
        <form
          id="buscador"
          className="l-campo"
          role="search"
          aria-label="Buscar en los resultados"
          action="/buscar"
        >
          <Ico id="lupa" />
          {CLAVES.filter((k) => !['q', 'page'].includes(k) && f[k]).map((k) => (
            <input key={k} type="hidden" name={k} value={f[k]} />
          ))}
          <input
            key={f.q ?? ''}
            type="search"
            name="q"
            defaultValue={f.q}
            placeholder="Artista, evento o recinto"
            aria-label="Buscar artista, evento o recinto"
            autoComplete="off"
          />
          <button className="btn btn-oro btn-ch" type="submit">
            Buscar
          </button>
        </form>
        {soloTexto(f) ? <Directos q={f.q!} /> : null}
      </section>
      <PanelFiltros
        filtros={<ListaFiltros f={f} r={r} ahora={ahora} />}
        activos={puestos.length}
        total={r.total}
        orden={
          <>
            <p className="l-cuenta" role="status">
              <b>
                {r.total.toLocaleString('es-MX')} {r.total === 1 ? 'evento' : 'eventos'}
              </b>
              {r.pages > 1 ? ` · página ${r.page} de ${r.pages}` : ''}
              {r.total ? ' · precios con cargos incluidos' : ''}
            </p>
            {r.items.length ? <Orden filtros={f} actual={r.sort} opciones={r.sortOptions} /> : null}
            <Vistas f={f} puesta={vista} />
          </>
        }
      >
        <div className="l-activos">
          {puestos.map((p) => (
            <Link key={p.texto} className="l-activo" href={p.href} scroll={false}>
              <span className="sr">Quitar filtro </span>
              {p.texto}
              <Ico id="x" />
            </Link>
          ))}
          {puestos.length > 1 ? (
            <Link className="l-activo todo" href="/buscar">
              Quitar todo
            </Link>
          ) : null}
        </div>
        {f.vista === 'mapa' ? <Mapa f={f} r={r} /> : null}
        {r.items.length ? <h2 className="sr-only">Eventos encontrados</h2> : null}
        {r.items.length ? (
          vista === 'rejilla' ? (
            <Rejilla eventos={r.items} ahora={ahora} />
          ) : (
            <Filas eventos={r.items.map((e) => tarjetaDe(e, ahora))} />
          )
        ) : (
          <div className="l-vacio">
            <Ico id="lupa" />
            <h2>Sin coincidencias</h2>
            <p>Ningún evento cumple estos filtros.</p>
            <Link className="btn btn-oro" href="/buscar">
              Quitar filtros
            </Link>
          </div>
        )}
        <Paginas actual={r.page} total={r.pages} href={(n) => hrefCon(f, { page: String(n) })} />
      </PanelFiltros>
    </PaginaGrande>
  );
}
