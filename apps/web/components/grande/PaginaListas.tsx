// Página de categoría y página de ciudad (maqueta categoria.html y ciudad.html). La lista principal es imprescindible
// (si el API no contesta, sube a la pantalla de error); las secciones de más, si fallan, no salen.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { type CSSProperties, type ReactNode } from 'react';
import { claveDia, numero, partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import { renderRecinto } from '@/components/tienda/recintos';
import { consulta, hrefCon, type RespuestaBusqueda } from '@/lib/tienda/busqueda';
import { recintosContados, type Facetas } from '@/lib/tienda/conteos';
import { facetasDeBusqueda, intentar, leer } from '@/lib/tienda/grande-cargar';
import { ciudadPropia } from '@/lib/tienda/portada-armar';
import { aptaParaAnuncio, unaPorGira } from '@/lib/tienda/portada-curar';
import {
  hrefCiudad,
  imagenRecinto,
  lugarDe,
  turnosDeRecintos,
  ordenarCategorias,
  plegar,
  tarjetaDe,
  type EventoApi,
} from '@/lib/tienda/portada';
import { unirConPunto } from '@/lib/tienda/separadores';
import { PaginaGrande } from './CabezaGrande';
import { Flechas } from './Flechas';
import { opcionesDeFecha } from './fechas-opciones';
import { Foto, Fija } from './Foto';
import { claveCiudad, FOTO_CATEGORIA, FOTO_CIUDAD, type FotoFija } from './fotos';
import { Ico } from './iconos';
import { distanciaEntre, MapaMexico } from './MapaMexico';
import {
  CarrilArtistas,
  conFoto,
  Filas,
  Migas,
  Rejilla,
  type ArtistaDeLista,
} from './ListaEventos';
import { categoriaDe, ciudadCorta, colorDe } from './nombres';
import { Pestanas } from './Pestanas';
import { Nombre } from './comunes';

const buscar = (f: Parameters<typeof consulta>[0], limite: number) =>
  `/discovery/search?${consulta(f, { limit: String(limite) })}`;

const cuantos = (n: number) => `${numero(n)} ${n === 1 ? 'evento' : 'eventos'}`;

export function Cabecera({
  ruta,
  kicker,
  titulo,
  bajada,
  lado,
  claseLado = 'l-hero-foto',
  baja = false,
  color = '',
  children,
}: {
  ruta: { texto: string; href?: string }[];
  kicker: ReactNode;
  titulo: string;
  bajada: string;
  /** La foto o el plano de la derecha; sin imagen propia, la cabecera va sola. */
  lado: ReactNode;
  claseLado?: string;
  /** Categoría y ciudad: foto baja, para que los eventos se vean desde la primera pantalla. */
  baja?: boolean;
  /** Clase del color de la categoría. */
  color?: string;
  children: ReactNode;
}) {
  return (
    <section className={`l-hero${baja ? ' l-baja' : ''}${color ? ` ${color}` : ''}`}>
      <div className="l-hero-in w">
        <div className="l-hero-txt">
          <Migas partes={ruta} />
          <span className="kicker">{kicker}</span>
          <h1 className={titulo.split(/\s+/).some((p) => p.length > 10) ? 'largo' : undefined}>
            {titulo}
          </h1>
          <p className="l-bajada">{bajada}</p>
          {children}
        </div>
        {lado ? <div className={claseLado}>{lado}</div> : null}
      </div>
    </section>
  );
}

const fija = (foto: FotoFija | undefined) =>
  foto ? <Fija foto={foto} sizes="(max-width: 1099px) 100vw, 960px" /> : null;

export function Bloque({
  id,
  titulo,
  sub,
  extra,
  children,
}: {
  id?: string;
  titulo: string;
  sub?: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sec w" id={id}>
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
    <div className="carril l-carril" id={id} data-scroll-x>
      <Rejilla eventos={eventos} ahora={ahora} suelta />
    </div>
  );
}

export const Ver = ({
  href,
  texto,
  flecha = true,
}: {
  href: string;
  texto: string;
  flecha?: boolean;
}) => (
  <Link className="ver" href={href} prefetch={false}>
    {texto} {flecha ? <Ico id="flecha" /> : null}
  </Link>
);

/** Tres destacados de la categoría: los que el API puso en la portada. Con menos de tres no hay mosaico. */
function Destacados({ eventos, ahora }: { eventos: EventoApi[]; ahora: Date }) {
  return (
    <div className="l-dest">
      {eventos.map((e) => {
        const t = tarjetaDe(e, ahora);
        return (
          <Link key={e.id} className="l-grande hov" href={t.href} prefetch={false}>
            <Foto
              foto={t.foto}
              titulo={t.titulo}
              hue={t.hue}
              sizes="(max-width: 899px) 100vw, 50vw"
              ancho={1100}
            />
            <div>
              {t.muestra ? <span className="ejemplo">Ejemplo</span> : null}
              <h3>
                <Nombre titulo={t.titulo} />
              </h3>
              <p>{[t.cuando, lugarDe(t)].filter(Boolean).join(' · ')}</p>
              {!t.agotado && t.precio !== null ? (
                <span className="btn btn-oro btn-ch">Desde {precioCorto(t.precio, t.moneda)}</span>
              ) : null}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/** Los seis meses que siguen, contando este: clave, nombre y sus días. */
function seisMeses(ahora: Date) {
  const hoy = claveDia(ahora);
  const [a = 0, m = 1] = hoy.split('-').map(Number);
  return [0, 1, 2, 3, 4, 5].map((k) => {
    const primero = new Date(Date.UTC(a, m - 1 + k, 1, 18));
    const clave = primero.toISOString().slice(0, 7);
    const p = partesFecha(primero);
    return {
      clave,
      texto: `${p.mesLargo} ${p.anio}`,
      desde: k === 0 ? hoy : `${clave}-01`,
      hasta: new Date(Date.UTC(a, m + k, 0)).toISOString().slice(0, 10),
    };
  });
}

export async function PaginaCategoria({ clave }: { clave: string }) {
  const d = categoriaDe(clave);
  const [todo, facetas] = await Promise.all([
    leer<RespuestaBusqueda>(buscar({ category: clave }, 40)),
    facetasDeBusqueda(),
  ]);
  const ahora = new Date();
  const generos = (todo.facets?.genres ?? []).filter((g) => g.count > 0);
  const ciudades = (todo.facets?.cities ?? []).filter((c) => c.count > 0);
  const ciudad = ciudadPropia(
    null,
    (facetas?.cities ?? []).map((c) => c.name)
  );
  const enCiudad = ciudad && ciudades.some((c) => c.name === ciudad);
  const [portada, meses, artistas, recintos] = await Promise.all([
    intentar<{ hero?: EventoApi[] }>('/discovery/home'),
    Promise.all(
      seisMeses(ahora).map(async (mes) => ({
        ...mes,
        r: await intentar<RespuestaBusqueda>(
          buscar({ category: clave, from: mes.desde, to: mes.hasta }, 8)
        ),
      }))
    ),
    intentar<ArtistaDeLista[]>('/discovery/artists'),
    intentar<RecintoApi[]>('/discovery/venues'),
  ]);
  // «Lo destacado» es un anuncio: sin caras que se reconozcan.
  const destacados = (portada?.hero ?? [])
    .filter((e) => e.category === clave && aptaParaAnuncio(e.artwork))
    .slice(0, 3);
  const conFechas = meses.filter((m) => m.r?.items.length);
  const deAqui = new Set(generos.map((g) => plegar(g.name)));
  const delGenero = conFoto(Array.isArray(artistas) ? artistas : [])
    .filter((a) => (a.upcomingCount ?? 0) > 0 && deAqui.has(plegar(a.genre ?? '')))
    .sort((a, b) => (b.upcomingCount ?? 0) - (a.upcomingCount ?? 0))
    .slice(0, 12);
  // Los recintos con más eventos de la categoría que tienen imagen propia.
  const orden = [...(todo.facets?.venues ?? [])].sort((a, b) => b.count - a.count);
  const sedes = conImagenDeRecinto(
    recintosContados(
      orden.flatMap((v) =>
        (Array.isArray(recintos) ? recintos : []).filter((r) => r.slug === v.slug)
      ),
      facetas
    )
  ).slice(0, 4);
  const [local, ...porGenero] = await Promise.all([
    enCiudad ? intentar<RespuestaBusqueda>(buscar({ category: clave, city: ciudad }, 40)) : null,
    ...generos
      .filter((g) => g.count >= 3)
      .slice(0, 3)
      .map((g) =>
        intentar<RespuestaBusqueda>(buscar({ category: clave, genre: g.name }, 40)).then((r) => ({
          genero: g,
          r,
        }))
      ),
  ]);
  const hrefTodo = hrefCon({ category: clave }, {});
  // De arriba abajo: cada gira sale una vez en la página, en la primera sección donde cabe.
  const vistas = new Set<string>();
  const alFrente =
    destacados.length === 3 ? unaPorGira(destacados, vistas, 3) : unaPorGira(todo.items, vistas, 8);
  const locales = unaPorGira(local?.items ?? [], vistas, 8, 4);
  const generosVivos = porGenero.map(({ genero, r }) => ({
    genero,
    items: unaPorGira(r?.items ?? [], vistas, 10, 3),
  }));

  return (
    <PaginaGrande ciudad={ciudad} muestra={todo.items.some((e) => e.isSample)}>
      <Cabecera
        ruta={[{ texto: d.nombre }]}
        kicker={
          <>
            <Ico id={d.icono} />
            Categoría
          </>
        }
        titulo={d.nombre}
        bajada={`${cuantos(todo.total)}${ciudades.length > 1 ? ` en ${ciudades.length} ciudades` : ''}.`}
        lado={fija(FOTO_CATEGORIA[clave])}
        baja
        color={colorDe(clave)}
      >
        {generos.length ? (
          <div className="l-chips" data-scroll-x>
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
        {/* Sin destacados, «Lo que viene» ya trae su «Ver todos». */}
        {todo.total && destacados.length === 3 ? (
          <div className="l-acciones">
            <Link className="btn btn-oro btn-gr" href={hrefTodo}>
              Ver los {numero(todo.total)} eventos <Ico id="flecha" />
            </Link>
          </div>
        ) : null}
      </Cabecera>
      {destacados.length === 3 ? (
        <Bloque titulo="Lo destacado">
          <Destacados eventos={alFrente} ahora={ahora} />
        </Bloque>
      ) : null}
      {/* Sin destacados, la página abre con las primeras fechas. */}
      {!todo.items.length ? (
        <Bloque titulo="Pronto habrá eventos">
          <p>Todavía no hay funciones de esta categoría.</p>
        </Bloque>
      ) : destacados.length < 3 ? (
        <Bloque titulo="Lo que viene" extra={<Ver href={hrefTodo} texto="Ver todos" />}>
          <Rejilla eventos={alFrente} ahora={ahora} cuatro />
        </Bloque>
      ) : null}
      {locales.length && ciudad ? (
        <Bloque
          titulo={`En ${ciudad}`}
          extra={
            <Ver
              href={hrefCon({ category: clave }, { city: ciudad })}
              texto={`Ver todo en ${ciudad}`}
            />
          }
        >
          <Rejilla eventos={locales} ahora={ahora} cuatro />
        </Bloque>
      ) : null}
      {generosVivos.map(({ genero, items }, i) =>
        items.length ? (
          <Bloque
            key={genero.name}
            titulo={genero.name}
            sub={`${cuantos(genero.count)}.`}
            extra={
              <div className="l-hd-der">
                <Ver
                  href={hrefCon({ category: clave }, { genre: genero.name })}
                  texto="Ver todos"
                  flecha={false}
                />
                <Flechas carril={`genero-${i}`} />
              </div>
            }
          >
            <Carril id={`genero-${i}`} eventos={items} ahora={ahora} />
          </Bloque>
        ) : null
      )}
      {conFechas.length ? (
        <Bloque titulo="Por mes" sub="Elige un mes para ver sus primeras fechas.">
          <Pestanas
            etiqueta="Mes"
            pestanas={conFechas.map((m) => ({
              clave: m.clave,
              texto: m.texto,
              contenido: (
                <>
                  <Filas eventos={m.r!.items.map((e) => tarjetaDe(e, ahora))} dos />
                  {m.r!.total > m.r!.items.length ? (
                    <p className="l-mas">
                      <Ver
                        href={hrefCon({ category: clave }, { from: m.desde, to: m.hasta })}
                        texto={`Ver los ${numero(m.r!.total)} de ese mes`}
                      />
                    </p>
                  ) : null}
                </>
              ),
            }))}
          />
        </Bloque>
      ) : null}
      {delGenero.length ? (
        <Bloque titulo="Artistas y espectáculos" extra={<Flechas carril="artistas-cat" />}>
          <CarrilArtistas id="artistas-cat" artistas={delGenero} />
        </Bloque>
      ) : null}
      {sedes.length ? (
        <Bloque titulo="Recintos" sub="Mira el lugar antes de elegir.">
          <TarjetasRecinto lista={sedes} />
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}

export type RecintoApi = {
  slug: string;
  name: string;
  city?: string | null;
  image?: string | null;
  totalCapacity?: number | null;
  eventCount?: number;
};

/** Los recintos con imagen propia (render, captura de su visor 3D o foto); los demás no llevan tarjeta. */
export const conImagenDeRecinto = (lista: RecintoApi[]) => {
  const turnos = turnosDeRecintos(lista);
  return lista.flatMap((r, i) => {
    const img = imagenRecinto(
      { ...r, render: renderRecinto(r.name, '')?.ancha ?? null },
      turnos[i]
    );
    return img ? [{ ...r, ...img }] : [];
  });
};

export function TarjetasRecinto({
  lista,
  nivel: Titulo = 'h3',
}: {
  lista: ReturnType<typeof conImagenDeRecinto>;
  /** `h2` cuando las tarjetas cuelgan directo del título de la página. */
  nivel?: 'h2' | 'h3';
}) {
  const columnas = lista.length === 5 ? 5 : lista.length === 3 || lista.length === 6 ? 3 : 4;
  return (
    <div className="l-recintos" style={{ '--col': columnas } as CSSProperties}>
      {lista.map((r) => (
        <Link key={r.slug} className="l-rc hov" href={`/venues/${r.slug}`} prefetch={false}>
          <div className="l-plano">
            {/* eslint-disable-next-line @next/next/no-img-element -- render propio en webp */}
            <img src={r.imagen} alt="" width={960} height={600} loading="lazy" decoding="async" />
          </div>
          <div className="l-cuerpo">
            <Titulo>{r.name}</Titulo>
            <p>
              {unirConPunto([
                r.city ? ciudadCorta(r.city) : '',
                r.totalCapacity ? `${numero(r.totalCapacity)} lugares` : '',
              ])}
            </p>
            <div className="l-pie">
              <span>{r.eventCount ? cuantos(r.eventCount) : ''}</span>
              <Ico id="flecha" />
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

/** La ciudad existe (tiene recintos) pero hoy no tiene funciones: se dice; una inventada sigue siendo 404. */
async function CiudadSinFunciones({ pedida }: { pedida: string }) {
  const sedes = await leer<RecintoApi[]>(`/discovery/venues?city=${encodeURIComponent(pedida)}`);
  const lista = conImagenDeRecinto(sedes.map((r) => ({ ...r, eventCount: 0 })));
  const ciudad = sedes[0]?.city?.trim();
  if (!ciudad) notFound();
  return (
    <PaginaGrande ciudad={null}>
      <Bloque titulo={ciudad} sub="Por ahora no hay funciones anunciadas aquí.">
        <Link className="btn btn-oro" href="/ciudades">
          Ver otras ciudades
        </Link>
      </Bloque>
      {lista.length ? (
        <Bloque titulo="Recintos">
          <TarjetasRecinto lista={lista} />
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}

export async function PaginaCiudad({ ciudad: pedida }: { ciudad: string }) {
  const facetas = (await leer<{ facets?: Facetas }>(buscar({}, 1))).facets ?? {};
  const ciudades = (facetas.cities ?? []).filter((c) => c.count > 0);
  const esta = ciudades.find((c) => plegar(c.name) === plegar(pedida));
  if (!esta) return <CiudadSinFunciones pedida={pedida} />;
  const ciudad = esta.name;
  const ahora = new Date();
  // «¿Cuándo vas?»: esta semana, el fin de semana y los dos meses que siguen, con las fechas del buscador.
  const [finde, semana, mes1, mes2] = opcionesDeFecha(ahora);
  const periodos = [
    { ...semana!, texto: 'Esta semana' },
    finde!,
    { ...mes1!, texto: mes1!.texto.split(' ')[0]! },
    { ...mes2!, texto: mes2!.texto.split(' ')[0]! },
  ];
  const [todo, recintos, ...porPeriodo] = await Promise.all([
    leer<RespuestaBusqueda>(buscar({ city: ciudad }, 24)),
    intentar<RecintoApi[]>(`/discovery/venues?city=${encodeURIComponent(ciudad)}`),
    ...periodos.map((p) =>
      intentar<RespuestaBusqueda>(buscar({ city: ciudad, from: p.desde, to: p.hasta }, 24))
    ),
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
        intentar<RespuestaBusqueda>(buscar({ city: ciudad, category: c.clave }, 40)).then((r) => ({
          c,
          r,
        }))
      )
  );
  const conImagen = conImagenDeRecinto(recintosContados(recintos ?? [], facetas));
  // Primero las que quedan cerca: «si la fecha no te acomoda aquí, quizá sí cerca».
  const otras = ciudades
    .filter((c) => c.name !== ciudad)
    .sort((a, b) => distanciaEntre(ciudad, a.name) - distanciaEntre(ciudad, b.name));
  const hrefTodo = hrefCon({ city: ciudad }, {});
  const tramos = [
    ...periodos.map((p, i) => ({
      clave: p.valor,
      texto: p.texto,
      r: porPeriodo[i],
      href: hrefCon({ city: ciudad }, { from: p.desde, to: p.hasta }),
    })),
    { clave: 'todo', texto: 'Todo', r: todo, href: hrefTodo },
  ]
    .filter((t) => t.r?.items.length)
    .map((t) => ({ ...t, items: unaPorGira(t.r!.items, new Set(), 8) }));
  // Lo que ya se ve en la primera pestaña no se repite en las tiras de abajo.
  const vistas = new Set<string>();
  unaPorGira(tramos[0]?.items ?? [], vistas, 8);
  const tiras = porCategoria.map(({ c, r }) => ({
    c,
    items: unaPorGira(r?.items ?? [], vistas, 10, 3),
  }));

  return (
    <PaginaGrande ciudad={ciudad} muestra={todo.items.some((e) => e.isSample)}>
      <Cabecera
        ruta={[{ texto: 'Ciudades', href: '/ciudades' }, { texto: ciudad }]}
        kicker={
          <>
            <Ico id="pin" />
            Ciudad
          </>
        }
        titulo={ciudad}
        bajada={`${cuantos(todo.total)}${recintos?.length && recintos.length < 24 ? ` en ${recintos.length} ${recintos.length === 1 ? 'recinto' : 'recintos'}` : ''}.`}
        baja
        lado={fija(FOTO_CIUDAD[claveCiudad(ciudad)])}
      >
        <div className="l-chips" data-scroll-x>
          {ciudades.map((c) => (
            <Link
              key={c.name}
              className="l-chip"
              href={hrefCiudad(c.name)}
              aria-current={c.name === ciudad ? 'page' : undefined}
              prefetch={false}
            >
              {ciudadCorta(c.name)}
            </Link>
          ))}
        </div>
      </Cabecera>
      {tramos.length ? (
        <Bloque titulo="¿Cuándo vas?" sub={`Funciones en ${ciudad}.`}>
          <Pestanas
            etiqueta="Periodo"
            pestanas={tramos.map((t) => ({
              clave: t.clave,
              texto: t.texto,
              contenido: (
                <>
                  <Rejilla eventos={t.items} ahora={ahora} cuatro />
                  {/* En teléfono la rejilla enseña cuatro: el enlace sale también con cinco a ocho. */}
                  {t.r!.total > Math.min(4, t.items.length) ? (
                    <p className={t.r!.total > t.items.length ? 'l-mas' : 'l-mas solo-tel'}>
                      <Ver href={t.href} texto={`Ver los ${numero(t.r!.total)}`} />
                    </p>
                  ) : null}
                </>
              ),
            }))}
          />
        </Bloque>
      ) : null}
      {tiras.map(({ c, items }) =>
        items.length ? (
          <Bloque
            key={c.clave}
            titulo={`${categoriaDe(c.clave).nombre} en ${ciudad}`}
            sub={`${cuantos(c.cuenta)}.`}
            extra={
              <div className="l-hd-der">
                <Ver
                  href={hrefCon({ city: ciudad }, { category: c.clave })}
                  texto="Ver todos"
                  flecha={false}
                />
                <Flechas carril={`cat-${c.clave}`} />
              </div>
            }
          >
            <Carril id={`cat-${c.clave}`} eventos={items} ahora={ahora} />
          </Bloque>
        ) : null
      )}
      {conImagen.length ? (
        <Bloque titulo="Recintos de la ciudad" sub="Mira el lugar antes de elegir.">
          <TarjetasRecinto lista={conImagen} />
        </Bloque>
      ) : null}
      {otras.length ? (
        <Bloque titulo="Otras ciudades" sub="Si la fecha no te acomoda aquí, quizá sí cerca.">
          <div className="l-mapa-par">
            <MapaMexico
              titulo="Mapa esquemático de México con eventos por ciudad"
              nota="Toca una ciudad. Mapa esquemático."
              pines={ciudades.map((c) => ({
                ciudad: c.name,
                numero: c.count,
                href: hrefCiudad(c.name),
                activa: c.name === ciudad,
              }))}
            />
            <div className="l-ciudades">
              {otras.slice(0, 6).map((c) => {
                const foto = FOTO_CIUDAD[claveCiudad(c.name)];
                return (
                  <Link key={c.name} className="l-cd" href={hrefCiudad(c.name)} prefetch={false}>
                    {foto ? (
                      <Fija foto={foto} sizes="(max-width: 699px) 50vw, 320px" />
                    ) : (
                      <Foto foto={{ tipo: 'ninguna' }} titulo={ciudadCorta(c.name)} sizes="320px" />
                    )}
                    <span>
                      <b>{ciudadCorta(c.name)}</b>
                      <small>{cuantos(c.count)}</small>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}
