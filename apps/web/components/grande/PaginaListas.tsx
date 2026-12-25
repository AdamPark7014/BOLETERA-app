// Página de categoría y página de ciudad (maqueta categoria.html y ciudad.html). La lista principal es imprescindible
// (si el API no contesta, sube a la pantalla de error); las secciones de más, si fallan, no salen.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { claveDia, numero } from '@/lib/inicio/fechas';
import { renderRecinto } from '@/components/tienda/recintos';
import { consulta, hrefCon, type RespuestaBusqueda } from '@/lib/tienda/busqueda';
import { intentar, leer } from '@/lib/tienda/grande-cargar';
import { ciudadPropia } from '@/lib/tienda/portada-armar';
import {
  hrefCiudad,
  imagenRecinto,
  ordenarCategorias,
  plegar,
  type EventoApi,
} from '@/lib/tienda/portada';
import { PaginaGrande } from './CabezaGrande';
import { Flechas } from './Flechas';
import { Fija } from './Foto';
import { claveCiudad, FOTO_CATEGORIA, FOTO_CIUDAD, type FotoFija } from './fotos';
import { Ico } from './iconos';
import { Migas, Rejilla } from './ListaEventos';
import { categoriaDe } from './nombres';

const buscar = (f: Parameters<typeof consulta>[0], limite: number) =>
  `/discovery/search?${consulta(f, { limit: String(limite) })}`;

const cuantos = (n: number) => `${numero(n)} ${n === 1 ? 'evento' : 'eventos'}`;

function Cabecera({
  ruta,
  kicker,
  titulo,
  bajada,
  foto,
  children,
}: {
  ruta: string;
  kicker: ReactNode;
  titulo: string;
  bajada: string;
  foto: FotoFija | undefined;
  children: ReactNode;
}) {
  return (
    <section className="l-hero">
      <div className="l-hero-in w">
        <div className="l-hero-txt">
          <Migas partes={[{ texto: ruta }]} />
          <span className="kicker">{kicker}</span>
          <h1>{titulo}</h1>
          <p className="l-bajada">{bajada}</p>
          {children}
        </div>
        {foto ? (
          <div className="l-hero-foto">
            <Fija foto={foto} sizes="(max-width: 1099px) 100vw, 960px" />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Bloque({
  titulo,
  sub,
  extra,
  children,
}: {
  titulo: string;
  sub?: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sec w">
      <div className="sec-hd">
        <div>
          <h2>{titulo}</h2>
          {sub ? <p>{sub}</p> : null}
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

function Carril({ id, eventos, ahora }: { id: string; eventos: EventoApi[]; ahora: Date }) {
  return (
    <div className="carril l-carril" id={id}>
      <Rejilla eventos={eventos} ahora={ahora} suelta />
    </div>
  );
}

const Ver = ({ href, texto }: { href: string; texto: string }) => (
  <Link className="ver" href={href} prefetch={false}>
    {texto} <Ico id="flecha" />
  </Link>
);

export async function PaginaCategoria({ clave }: { clave: string }) {
  const d = categoriaDe(clave);
  const [todo, facetas] = await Promise.all([
    leer<RespuestaBusqueda>(buscar({ category: clave }, 8)),
    intentar<{ cities?: { name: string; count: number }[] }>('/discovery/facets'),
  ]);
  const ahora = new Date();
  const generos = (todo.facets?.genres ?? []).filter((g) => g.count > 0);
  const ciudades = (todo.facets?.cities ?? []).filter((c) => c.count > 0);
  const ciudad = ciudadPropia(
    null,
    (facetas?.cities ?? []).map((c) => c.name)
  );
  const enCiudad = ciudad && ciudades.some((c) => c.name === ciudad);
  const [local, ...porGenero] = await Promise.all([
    enCiudad ? intentar<RespuestaBusqueda>(buscar({ category: clave, city: ciudad }, 8)) : null,
    ...generos
      .filter((g) => g.count >= 3)
      .slice(0, 3)
      .map((g) =>
        intentar<RespuestaBusqueda>(buscar({ category: clave, genre: g.name }, 10)).then((r) => ({
          genero: g,
          r,
        }))
      ),
  ]);
  const hrefTodo = hrefCon({ category: clave }, {});

  return (
    <PaginaGrande ciudad={ciudad} muestra={todo.items.some((e) => e.isSample)}>
      <Cabecera
        ruta={d.nombre}
        kicker={
          <>
            <Ico id={d.icono} />
            Categoría
          </>
        }
        titulo={d.nombre}
        bajada={`${cuantos(todo.total)}${ciudades.length > 1 ? ` en ${ciudades.length} ciudades` : ''}.`}
        foto={FOTO_CATEGORIA[clave]}
      >
        {generos.length ? (
          <div className="l-chips">
            {generos.slice(0, 10).map((g) => (
              <Link
                key={g.name}
                className="l-chip"
                href={hrefCon({ category: clave }, { genre: g.name })}
                prefetch={false}
              >
                {g.name}
                <small>{g.count}</small>
              </Link>
            ))}
          </div>
        ) : null}
        {todo.total ? (
          <div className="l-acciones">
            <Link className="btn btn-oro btn-gr" href={hrefTodo}>
              Ver los {numero(todo.total)} eventos <Ico id="flecha" />
            </Link>
          </div>
        ) : null}
      </Cabecera>
      {todo.items.length ? (
        <Bloque
          titulo="Lo que viene"
          sub="Por fecha."
          extra={<Ver href={hrefTodo} texto="Ver todos" />}
        >
          <Rejilla eventos={todo.items} ahora={ahora} cuatro />
        </Bloque>
      ) : (
        <Bloque titulo="Pronto habrá eventos">
          <p>Todavía no hay funciones de esta categoría.</p>
        </Bloque>
      )}
      {local?.items.length && ciudad ? (
        <Bloque
          titulo={`En ${ciudad}`}
          sub="Tu ciudad, por fecha."
          extra={
            <Ver
              href={hrefCon({ category: clave }, { city: ciudad })}
              texto={`Ver todo en ${ciudad}`}
            />
          }
        >
          <Rejilla eventos={local.items} ahora={ahora} cuatro />
        </Bloque>
      ) : null}
      {porGenero.map(({ genero, r }, i) =>
        r?.items.length ? (
          <Bloque
            key={genero.name}
            titulo={genero.name}
            sub={`${cuantos(genero.count)}.`}
            extra={<Flechas carril={`genero-${i}`} />}
          >
            <Carril id={`genero-${i}`} eventos={r.items} ahora={ahora} />
          </Bloque>
        ) : null
      )}
    </PaginaGrande>
  );
}

type RecintoApi = {
  slug: string;
  name: string;
  city?: string | null;
  image?: string | null;
  totalCapacity?: number | null;
  eventCount?: number;
};

export async function PaginaCiudad({ ciudad: pedida }: { ciudad: string }) {
  const facetas = await leer<{ cities?: { name: string; count: number }[] }>('/discovery/facets');
  const ciudades = (facetas.cities ?? []).filter((c) => c.count > 0);
  const esta = ciudades.find((c) => plegar(c.name) === plegar(pedida));
  if (!esta) notFound();
  const ciudad = esta.name;
  const ahora = new Date();
  const hoy = claveDia(ahora);
  const enSiete = claveDia(new Date(ahora.getTime() + 6 * 86_400_000));
  const despues = claveDia(new Date(ahora.getTime() + 7 * 86_400_000));
  const [todo, semana, adelante, recintos] = await Promise.all([
    leer<RespuestaBusqueda>(buscar({ city: ciudad }, 8)),
    intentar<RespuestaBusqueda>(buscar({ city: ciudad, from: hoy, to: enSiete }, 8)),
    intentar<RespuestaBusqueda>(buscar({ city: ciudad, from: despues }, 8)),
    intentar<RecintoApi[]>(`/discovery/venues?city=${encodeURIComponent(ciudad)}`),
  ]);
  const categorias = ordenarCategorias(
    (todo.facets?.categories ?? []).map((c) => ({
      clave: c.key,
      etiqueta: c.key,
      cuenta: c.count,
      generos: [],
    }))
  );
  const porCategoria = await Promise.all(
    [...categorias]
      .filter((c) => c.cuenta >= 3)
      .sort((a, b) => b.cuenta - a.cuenta)
      .slice(0, 3)
      .map((c) =>
        intentar<RespuestaBusqueda>(buscar({ city: ciudad, category: c.clave }, 10)).then((r) => ({
          c,
          r,
        }))
      )
  );
  const conImagen = (recintos ?? []).flatMap((r) => {
    const img = imagenRecinto({ ...r, render: renderRecinto(r.name, '')?.ancha ?? null });
    return img ? [{ ...r, ...img }] : [];
  });
  const otras = ciudades.filter((c) => c.name !== ciudad);
  const hrefTodo = hrefCon({ city: ciudad }, {});

  return (
    <PaginaGrande ciudad={ciudad} muestra={todo.items.some((e) => e.isSample)}>
      <Cabecera
        ruta={ciudad}
        kicker={
          <>
            <Ico id="pin" />
            Ciudad
          </>
        }
        titulo={ciudad}
        bajada={`${cuantos(todo.total)}${recintos?.length ? ` en ${recintos.length} ${recintos.length === 1 ? 'recinto' : 'recintos'}` : ''}.`}
        foto={FOTO_CIUDAD[claveCiudad(ciudad)]}
      >
        <div className="l-chips">
          {categorias.map((c) => (
            <Link
              key={c.clave}
              className="l-chip"
              href={hrefCon({ city: ciudad }, { category: c.clave })}
            >
              {categoriaDe(c.clave).nombre}
              <small>{c.cuenta}</small>
            </Link>
          ))}
        </div>
        <div className="l-acciones">
          <Link className="btn btn-oro btn-gr" href={hrefTodo}>
            Ver los {numero(todo.total)} eventos <Ico id="flecha" />
          </Link>
        </div>
      </Cabecera>
      {semana?.items.length ? (
        <Bloque
          titulo="Esta semana"
          sub={`Funciones en ${ciudad} en los próximos siete días.`}
          extra={
            <Ver href={hrefCon({ city: ciudad }, { from: hoy, to: enSiete })} texto="Ver todos" />
          }
        >
          <Rejilla eventos={semana.items} ahora={ahora} cuatro />
        </Bloque>
      ) : null}
      {/* Con «Esta semana» arriba, lo de abajo empieza después: no se repite la misma lista. */}
      {semana?.items.length ? (
        adelante?.items.length ? (
          <Bloque
            titulo="Más adelante"
            sub="Después de esta semana, por fecha."
            extra={<Ver href={hrefCon({ city: ciudad }, { from: despues })} texto="Ver todos" />}
          >
            <Rejilla eventos={adelante.items} ahora={ahora} cuatro />
          </Bloque>
        ) : null
      ) : (
        <Bloque
          titulo="Lo que viene"
          sub="Por fecha."
          extra={<Ver href={hrefTodo} texto="Ver todos" />}
        >
          <Rejilla eventos={todo.items} ahora={ahora} cuatro />
        </Bloque>
      )}
      {porCategoria.map(({ c, r }) =>
        r?.items.length ? (
          <Bloque
            key={c.clave}
            titulo={`${categoriaDe(c.clave).nombre} en ${ciudad}`}
            sub={`${cuantos(c.cuenta)}.`}
            extra={<Flechas carril={`cat-${c.clave}`} />}
          >
            <Carril id={`cat-${c.clave}`} eventos={r.items} ahora={ahora} />
          </Bloque>
        ) : null
      )}
      {conImagen.length ? (
        <Bloque titulo="Recintos de la ciudad" sub="Mira el lugar antes de elegir.">
          <div className="rec">
            {conImagen.map((r) => (
              <Link key={r.slug} className="rc" href={`/venues/${r.slug}`} prefetch={false}>
                <div className="plano">
                  {/* eslint-disable-next-line @next/next/no-img-element -- render propio en webp */}
                  <img src={r.imagen} alt="" loading="lazy" decoding="async" />
                </div>
                <div className="cuerpo">
                  <div>
                    <h3>{r.name}</h3>
                    {r.totalCapacity ? <p>{numero(r.totalCapacity)} lugares</p> : null}
                    {r.eventCount ? <p>{cuantos(r.eventCount)}</p> : null}
                  </div>
                  {r.tresD ? (
                    <span className="ver3d">
                      <Ico id="cubo" />
                      3D
                    </span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </Bloque>
      ) : null}
      {otras.length ? (
        <Bloque titulo="Otras ciudades">
          <div className="l-ciudades cuatro">
            {otras.map((c) => {
              const foto = FOTO_CIUDAD[claveCiudad(c.name)];
              return (
                <Link key={c.name} className="l-cd" href={hrefCiudad(c.name)} prefetch={false}>
                  {foto ? <Fija foto={foto} sizes="(max-width: 699px) 50vw, 320px" /> : null}
                  <span>
                    <b>{c.name}</b>
                    <small>{cuantos(c.count)}</small>
                  </span>
                </Link>
              );
            })}
          </div>
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}
