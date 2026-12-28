// Los listados completos de la tienda en grande: artistas, recintos y ciudades. La lista principal es imprescindible (si
// el API no contesta, sube a la pantalla de error, que reintenta).

import Link from 'next/link';
import type { ReactNode } from 'react';
import { numero, partesFecha } from '@/lib/inicio/fechas';
import { recintosContados, type Facetas } from '@/lib/tienda/conteos';
import { facetasDeBusqueda, leer } from '@/lib/tienda/grande-cargar';
import { fotoDeArtista, hrefCiudad, plegar } from '@/lib/tienda/portada';
import { unirConPunto } from '@/lib/tienda/separadores';
import { PaginaGrande } from './CabezaGrande';
import { Fija, Foto } from './Foto';
import { claveCiudad, FOTO_CIUDAD } from './fotos';
import { Ico } from './iconos';
import { Migas, type ArtistaDeLista } from './ListaEventos';
import { MapaMexico } from './MapaMexico';
import { ciudadCorta } from './nombres';
import { Bloque, conImagenDeRecinto, TarjetasRecinto, type RecintoApi } from './PaginaListas';

const cuantos = (n: number, uno: string, varios: string) =>
  `${numero(n)} ${n === 1 ? uno : varios}`;
const fechas = (n: number) => cuantos(n, 'fecha', 'fechas').replace(' ', '\u00a0');
const diaCorto = (iso: string, zona?: string | null) => {
  const p = partesFecha(iso, zona);
  return `${p.diaSem} ${p.dia} ${p.mes}`;
};
const eventos = (n: number) => cuantos(n, 'evento', 'eventos');

function Cabeza({
  titulo,
  bajada,
  children,
}: {
  titulo: string;
  bajada: string;
  children?: ReactNode;
}) {
  return (
    <section className="l-busq l-indice w">
      <Migas partes={[{ texto: titulo }]} />
      <h1>{titulo}</h1>
      <p className="l-bajada">{bajada}</p>
      {children}
    </section>
  );
}

function Vacio({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="w">
      <div className="l-vacio">
        <Ico id="lupa" />
        <h2>{titulo}</h2>
        <p>{texto}</p>
        <Link className="btn btn-oro" href="/buscar">
          Ver todos los eventos
        </Link>
      </div>
    </div>
  );
}

type ArtistaDeIndice = ArtistaDeLista & {
  nextDate?: string | null;
  nextDateTimezone?: string | null;
  cities?: string[];
  cityCount?: number;
};

export async function IndiceArtistas({ genero, q }: { genero?: string; q?: string }) {
  const todos = await leer<ArtistaDeIndice[]>('/discovery/artists?limit=200');
  const cuenta = new Map<string, number>();
  for (const a of todos) if (a.genre) cuenta.set(a.genre, (cuenta.get(a.genre) ?? 0) + 1);
  const generos = [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  const puesto = generos.find(([g]) => genero && plegar(g) === plegar(genero))?.[0];
  // Un género con un solo artista no filtra nada: para eso está el buscador.
  const chips = generos.filter(([g, n]) => n > 1 || g === puesto);
  const texto = (q ?? '').trim().slice(0, 60);
  const buscado = plegar(texto);
  const lista = todos.filter(
    (a) => (!puesto || a.genre === puesto) && (!buscado || plegar(a.name).includes(buscado))
  );
  return (
    <PaginaGrande>
      <Cabeza
        titulo="Artistas"
        bajada={
          puesto || texto
            ? `${cuantos(lista.length, 'artista', 'artistas')}${puesto ? ` de ${puesto}` : ''}${texto ? ` con «${texto}»` : ''}.`
            : 'Encuentra a quien quieres ver y elige su fecha.'
        }
      >
        <form action="/artistas" method="get" role="search" className="l-busca-ar">
          {puesto ? <input type="hidden" name="genero" value={puesto} /> : null}
          <div className="l-campo">
            <Ico id="lupa" />
            <input
              key={texto}
              type="search"
              name="q"
              defaultValue={texto}
              maxLength={60}
              placeholder="Busca a tu artista"
              aria-label="Busca a tu artista"
              autoComplete="off"
              enterKeyHint="search"
            />
            <button className="btn btn-oro" type="submit">
              Buscar
            </button>
          </div>
        </form>
        {chips.length > 1 && !texto ? (
          <nav className="l-chips" aria-label="Género" data-scroll-x>
            <Link
              className="l-chip"
              href="/artistas"
              aria-current={puesto ? undefined : 'page'}
              scroll={false}
            >
              Todos
              <small>{todos.length}</small>
            </Link>
            {chips.map(([g, n]) => (
              <Link
                key={g}
                className="l-chip"
                href={`/artistas?${new URLSearchParams({ genero: g })}`}
                aria-current={g === puesto ? 'page' : undefined}
                prefetch={false}
                scroll={false}
              >
                {g}
                <small>{n}</small>
              </Link>
            ))}
          </nav>
        ) : null}
      </Cabeza>
      {lista.length ? (
        <ul className="l-todos w">
          {lista.map((a) => {
            const ciudades = a.cities ?? [];
            // La lista trae 4 de muestra: el total viene aparte. Sin él (API anterior) no se inventa.
            const cuantas = a.cityCount ?? (ciudades.length < 4 ? ciudades.length : 0);
            return (
              <li key={a.slug}>
                <Link className="l-ar" href={`/artistas/${a.slug}`} prefetch={false}>
                  <Foto
                    foto={fotoDeArtista(a)}
                    titulo={a.name}
                    sizes="(max-width: 699px) 90vw, 480px"
                    ancho={500}
                  />
                  <div>
                    <h2>{a.name}</h2>
                    <p>
                      {unirConPunto([
                        a.genre ?? '',
                        cuantas > 2 || ciudades.length > 2
                          ? cuantas
                            ? `${cuantas}\u00a0ciudades`
                            : 'varias ciudades'
                          : ciudades.map(ciudadCorta).join(' y '),
                      ])}
                    </p>
                    <p className="c">
                      {a.nextDate ? (
                        <>
                          {diaCorto(a.nextDate, a.nextDateTimezone)}
                          <br />
                          {fechas(a.upcomingCount ?? 1)}
                        </>
                      ) : (
                        'Sin fechas por ahora'
                      )}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Vacio
          titulo={texto ? `No encontramos «${texto}»` : 'Aún no hay artistas con fechas'}
          texto={
            texto
              ? 'Revisa cómo está escrito, o mira todos los eventos.'
              : 'Cuando un evento anuncie a sus artistas, aparecerán aquí.'
          }
        />
      )}
    </PaginaGrande>
  );
}

export async function IndiceRecintos({ ciudad }: { ciudad?: string } = {}) {
  const [lista, facetas] = await Promise.all([
    leer<RecintoApi[]>('/discovery/venues?limit=100'),
    facetasDeBusqueda(),
  ]);
  const completos = recintosContados(lista, facetas).sort(
    (a, b) => (b.eventCount ?? 0) - (a.eventCount ?? 0) || a.name.localeCompare(b.name, 'es')
  );
  const cuenta = new Map<string, number>();
  for (const r of completos)
    if (r.city) {
      const c = ciudadCorta(r.city);
      cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
    }
  const ciudades = [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  const puesta = ciudades.find(([c]) => ciudad && plegar(c) === plegar(ciudad))?.[0];
  const todos = puesta
    ? completos.filter((r) => r.city && ciudadCorta(r.city) === puesta)
    : completos;
  const conImagen = conImagenDeRecinto(todos);
  const vistos = new Set(conImagen.map((r) => r.slug));
  const otros = todos.filter((r) => !vistos.has(r.slug));
  return (
    <PaginaGrande>
      <Cabeza
        titulo="Recintos"
        bajada={
          puesta
            ? `${cuantos(todos.length, 'recinto', 'recintos')} en ${puesta}.`
            : 'Mira el lugar por dentro antes de elegir tus boletos.'
        }
      >
        {ciudades.length > 1 ? (
          <nav className="l-chips" aria-label="Ciudad" data-scroll-x>
            <Link
              className="l-chip"
              href="/venues"
              aria-current={puesta ? undefined : 'page'}
              scroll={false}
            >
              Todos
              <small>{completos.length}</small>
            </Link>
            {ciudades.map(([c, n]) => (
              <Link
                key={c}
                className="l-chip"
                href={`/venues?${new URLSearchParams({ ciudad: c })}`}
                aria-current={c === puesta ? 'page' : undefined}
                prefetch={false}
                scroll={false}
              >
                {c}
                <small>{n}</small>
              </Link>
            ))}
          </nav>
        ) : null}
      </Cabeza>
      {conImagen.length ? (
        <div className="l-indice-rec w">
          <TarjetasRecinto lista={conImagen} nivel="h2" />
        </div>
      ) : null}
      {otros.length ? (
        <Bloque titulo={conImagen.length ? 'Más recintos' : 'Todos los recintos'}>
          <ul className="l-otros">
            {otros.map((r) => (
              <li key={r.slug}>
                <Link href={`/venues/${r.slug}`} prefetch={false}>
                  <span>
                    <b>{r.name}</b>
                    <small>
                      {unirConPunto([
                        r.city ? ciudadCorta(r.city) : '',
                        r.eventCount ? eventos(r.eventCount) : '',
                      ])}
                    </small>
                  </span>
                  <Ico id="flecha" />
                </Link>
              </li>
            ))}
          </ul>
        </Bloque>
      ) : null}
      {todos.length ? null : (
        <Vacio
          titulo="Aún no hay recintos publicados"
          texto="Cuando se publiquen eventos, su recinto aparecerá aquí."
        />
      )}
    </PaginaGrande>
  );
}

export async function IndiceCiudades() {
  const { facets } = await leer<{ facets?: Facetas }>('/discovery/search?limit=1');
  const ciudades = (facets?.cities ?? [])
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
  return (
    <PaginaGrande>
      <Cabeza titulo="Ciudades" bajada="Elige la tuya y mira qué viene." />
      {ciudades.length ? (
        <div className="l-mapa-par l-indice-cd w">
          <MapaMexico
            titulo="Mapa esquemático de México con eventos por ciudad"
            nota="Toca una ciudad. Mapa esquemático."
            pines={ciudades.map((c) => ({
              ciudad: c.name,
              numero: c.count,
              href: hrefCiudad(c.name),
            }))}
          />
          <div className="l-ciudades">
            {ciudades.map((c) => {
              const foto = FOTO_CIUDAD[claveCiudad(c.name)];
              return (
                <Link key={c.name} className="l-cd" href={hrefCiudad(c.name)} prefetch={false}>
                  {foto ? (
                    <Fija foto={foto} sizes="(max-width: 699px) 50vw, 320px" />
                  ) : (
                    <Foto foto={{ tipo: 'ninguna' }} titulo={ciudadCorta(c.name)} sizes="320px" />
                  )}
                  <span>
                    <b>{c.name}</b>
                    <small>{eventos(c.count)}</small>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        <Vacio
          titulo="Aún no hay ciudades con cartelera"
          texto="En cuanto se publiquen eventos verás aquí sus ciudades."
        />
      )}
    </PaginaGrande>
  );
}
