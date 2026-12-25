// De lo que contesta el API a la portada «en grande»: con `discovery/home` (cada sección ya viene con su umbral) o, si el
// API aún no lo tiene, calculada de la cartelera. Puras: la red va en `grande-cargar.ts`.

import { claveDia } from '../inicio/fechas.ts';
import { renderRecinto } from '../../components/tienda/recintos.ts';
import {
  candidatosDePortada,
  facetasVigentes,
  girasDeArtistas,
  masComprados,
  porCategoria,
  semanaCerca,
  type ArtistaPortada,
  type RecintoPortada,
  type Tendencia,
} from './grande.ts';
import {
  calendarioDeCartelera,
  destacadaDe,
  diasDeSemana,
  etiquetaDe,
  fechasPorSerie,
  fotoDeArtista,
  hrefCiudad,
  imagenRecinto,
  turnosDeRecintos,
  mesesEntre,
  ordenarCategorias,
  plegar,
  preventaDe,
  tarjetaDe,
  ultimoDe,
  unoPorCategoria,
  type EventoApi,
  type Gira,
  type Portada,
  type Recinto,
} from './portada.ts';

/** Contrato de `discovery/home` (apps/api/src/modules/discovery/home.ts). */
export type RespuestaHome = {
  hero: EventoApi[];
  categories: { key: string; count: number; genres: { name: string; count: number }[] }[];
  thisWeek: { city: string; requestedCity: string | null; items: EventoApi[] } | null;
  topSelling: EventoApi[];
  presales: EventoApi[];
  calendar: { from: string; to: string; total: number } | null;
  cities: { name: string; count: number }[];
  venues3d: {
    slug: string;
    name: string;
    city: string;
    image: string | null;
    totalCapacity: number | null;
    eventCount: number;
  }[];
  artists: ArtistaPortada[];
  tours: {
    type: 'series' | 'artist';
    name: string;
    slug: string | null;
    dates: number;
    cities: string[];
    item: EventoApi;
  }[];
  theater: EventoApi[];
  family: EventoApi[];
  lowStock: EventoApi[];
};

const CIUDAD_DE_CASA = 'Puebla';

/** La que eligió la persona; si no, la de casa cuando tiene eventos. */
export function ciudadPropia(pedida: string | null, ciudades: string[]): string | null {
  const busca = plegar(pedida ?? CIUDAD_DE_CASA);
  return ciudades.find((c) => plegar(c) === busca) ?? (pedida ? pedida : null);
}

export const artistaTarjeta = (a: ArtistaPortada) => ({
  slug: a.slug,
  nombre: a.name,
  detalle: [
    a.genre?.trim() || null,
    `${a.upcomingCount} ${a.upcomingCount === 1 ? 'fecha' : 'fechas'}`,
  ]
    .filter(Boolean)
    .join(' · '),
  foto: fotoDeArtista(a),
});

type RecintoCrudo = {
  slug: string;
  name: string;
  city?: string | null;
  image?: string | null;
  totalCapacity?: number | null;
  eventCount?: number;
};

function recintoDe(r: RecintoCrudo, turno = 0): Recinto | null {
  const img = imagenRecinto({ ...r, render: renderRecinto(r.name, '')?.ancha ?? null }, turno);
  if (!img) return null;
  return {
    slug: r.slug,
    nombre: r.name,
    ciudad: r.city?.trim() ?? '',
    cupo: r.totalCapacity && r.totalCapacity > 0 ? r.totalCapacity : null,
    eventos: r.eventCount ?? 0,
    imagen: img.imagen,
    tresD: img.tresD,
  };
}

/** Una tarjeta por espectáculo en teatro y familia, como en la maqueta: sus demás sedes salen en giras y resultados. */
function porEspectaculo<T extends { titulo: string }>(lista: T[]): T[] {
  const vistos = new Set<string>();
  return lista.filter((t) => {
    const clave = plegar(t.titulo);
    return !vistos.has(clave) && Boolean(vistos.add(clave));
  });
}

/** Una fila de 3 a 8 recintos con imagen; los de vista 3D primero. */
export function recintosDe(lista: RecintoCrudo[]): Recinto[] {
  const tresD = (r: RecintoCrudo) => Number(Boolean(recintoDe(r)?.tresD));
  const orden = [...lista].sort(
    (a, b) => tresD(b) - tresD(a) || (b.eventCount ?? 0) - (a.eventCount ?? 0)
  );
  // En la portada ninguna imagen se repite: primero un recinto de cada plano y después su segunda imagen.
  const turnos = turnosDeRecintos(orden);
  const usadas = new Set<string>();
  const listos = orden
    .map((r, i) => ({ r, turno: turnos[i]! }))
    .sort((a, b) => a.turno - b.turno)
    .flatMap(({ r, turno }) => {
      const rec = recintoDe(r, turno);
      if (!rec?.imagen || usadas.has(rec.imagen)) return [];
      usadas.add(rec.imagen);
      return [rec];
    });
  return listos.length >= 3 ? listos.slice(0, 8) : [];
}

export function portadaDeHome(
  home: RespuestaHome,
  { ahora, ciudad }: { ahora: Date; ciudad: string | null }
): Portada {
  const tarjetas = (l: EventoApi[]) => l.map((e) => tarjetaDe(e, ahora));
  const semana = home.thisWeek?.items.length ? home.thisWeek : null;
  const semanaTarjetas = semana ? tarjetas(semana.items) : [];
  const ciudades = home.cities.map((c) => ({
    nombre: c.name,
    cuenta: c.count,
    href: hrefCiudad(c.name),
  }));
  const giras: Gira[] = home.tours.map((t) => ({
    clave: t.slug ?? t.item.series?.id ?? t.item.id,
    nombre: t.name,
    artista: t.type === 'artist' ? t.slug : null,
    evento: t.item.slug,
    href: t.type === 'artist' && t.slug ? `/artistas/${t.slug}` : `/events/${t.item.slug}`,
    fechas: t.dates,
    ciudades: t.cities,
    foto: tarjetaDe(t.item, ahora).foto,
  }));
  return {
    hero: home.hero.map((e) => destacadaDe(e, ahora)),
    categorias: ordenarCategorias(
      home.categories.map((c) => ({
        clave: c.key,
        etiqueta: etiquetaDe(c.key),
        cuenta: c.count,
        generos: c.genres.map((g) => g.name),
      }))
    ),
    semana: semana
      ? {
          ciudad: semana.city,
          ciudades: chipsDeCiudad(semana.city, ciudades),
          dias: diasDeSemana(semanaTarjetas, ahora),
          eventos: semanaTarjetas,
        }
      : null,
    masComprados: tarjetas(home.topSelling),
    preventas: home.presales.flatMap((e) => preventaDe(e, ahora) ?? []),
    calendario: home.calendar
      ? {
          meses: mesesEntre(home.calendar.from, home.calendar.to),
          porDia: {},
          hoy: claveDia(ahora),
          remoto: true,
        }
      : null,
    ciudades,
    recintos: recintosDe(home.venues3d),
    // Ninguna tarjeta sin foto: el artista sin imagen propia no entra al carril.
    artistas: home.artists.map(artistaTarjeta).filter((a) => a.foto.tipo !== 'ninguna'),
    destacada: null,
    giras,
    teatro: porEspectaculo(tarjetas(home.theater)),
    familia: porEspectaculo(tarjetas(home.family)),
    ultimos: home.lowStock.flatMap((e) => ultimoDe(e, ahora) ?? []),
    ciudadPropia: ciudadPropia(
      ciudad,
      ciudades.map((c) => c.nombre)
    ),
    muestrario: unoPorCategoria(
      tarjetas([
        ...home.hero,
        ...(semana?.items ?? []),
        ...home.theater,
        ...home.family,
        ...home.presales,
        ...home.tours.map((t) => t.item),
      ])
    ),
  };
}

function chipsDeCiudad(actual: string, ciudades: { nombre: string }[]): string[] {
  const otras = ciudades.map((c) => c.nombre).filter((n) => plegar(n) !== plegar(actual));
  return [actual, ...otras].slice(0, 4);
}

export type DatosCartelera = {
  /** Todas las funciones que vienen, ordenadas. */
  funciones: EventoApi[];
  /** Una por evento. */
  unicos: EventoApi[];
  completo: boolean;
  tendencias: Tendencia[];
  recintos: (RecintoPortada & { totalCapacity?: number | null })[];
  artistas: ArtistaPortada[];
};

export function portadaDeCartelera(
  d: DatosCartelera,
  { ahora, ciudad }: { ahora: Date; ciudad: string | null }
): Portada {
  const series = fechasPorSerie(d.funciones);
  const tarjetas = (l: EventoApi[]) => l.map((e) => tarjetaDe(e, ahora, series));
  const porId = new Map(d.unicos.map((e) => [e.id, e]));
  const facetas = facetasVigentes(d.unicos);
  const generos = new Map<string, Map<string, number>>();
  for (const e of d.unicos) {
    if (!e.category || !e.genre) continue;
    const m = generos.get(e.category) ?? new Map<string, number>();
    m.set(e.genre, (m.get(e.genre) ?? 0) + 1);
    generos.set(e.category, m);
  }
  const ciudades = [...facetas.cities]
    .filter((c) => c.count >= 3)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'))
    .map((c) => ({ nombre: c.name, cuenta: c.count, href: hrefCiudad(c.name) }));
  const propia = ciudadPropia(
    ciudad,
    ciudades.map((c) => c.nombre)
  );

  // Esta semana: la ciudad propia si junta 3; si no, la que más tenga.
  const semanal = semanaCerca(d.funciones, ahora, 200);
  const ciudadSemana =
    semanal?.ciudades.find((c) => plegar(c.nombre) === plegar(propia ?? ''))?.nombre ??
    semanal?.ciudades[0]?.nombre;
  const idsSemana = new Set(semanal?.eventos.map((e) => e.id));
  const semanaEventos = ciudadSemana
    ? tarjetas(
        d.funciones.filter(
          (e) => idsSemana.has(e.id) && plegar(e.venue?.city ?? '') === plegar(ciudadSemana)
        )
      ).slice(0, 30)
    : [];

  const categoria = (claves: string[], minimo: number) =>
    (porCategoria(d.unicos, claves, ahora, { minimo, max: 12 }) ?? []).flatMap((v) => {
      const e = porId.get(v.id);
      return e ? [tarjetaDe(e, ahora, series)] : [];
    });
  const comprados = (masComprados(d.tendencias, d.funciones, ahora) ?? []).flatMap((v) => {
    const e = d.funciones.find((x) => x.id === v.id);
    return e ? [tarjetaDe(e, ahora, series)] : [];
  });
  const enCartelera = d.artistas
    .filter((a) => a.slug && a.name && a.upcomingCount >= 2)
    .sort((a, b) => b.upcomingCount - a.upcomingCount || a.name.localeCompare(b.name, 'es'));
  const giras: Gira[] = (girasDeArtistas(d.artistas, { max: 12 }) ?? []).map((g) => ({
    clave: g.clave,
    nombre: g.nombre,
    artista: g.clave,
    evento: '',
    href: g.href,
    fechas: g.fechas,
    ciudades: g.ciudades,
    foto: fotoDeArtista(d.artistas.find((a) => a.slug === g.clave) ?? {}),
  }));

  return {
    hero: candidatosDePortada(d.unicos, 5).map((e) => destacadaDe(e as EventoApi, ahora, series)),
    categorias:
      facetas.categories.length >= 2
        ? ordenarCategorias(
            facetas.categories.map((c) => ({
              clave: c.key,
              etiqueta: etiquetaDe(c.key),
              cuenta: c.count,
              generos: [...(generos.get(c.key) ?? [])].sort((a, b) => b[1] - a[1]).map(([g]) => g),
            }))
          )
        : [],
    semana:
      semanaEventos.length >= 3 && ciudadSemana
        ? {
            ciudad: ciudadSemana,
            ciudades: chipsDeCiudad(ciudadSemana, ciudades),
            dias: diasDeSemana(semanaEventos, ahora),
            eventos: semanaEventos,
          }
        : null,
    masComprados: comprados,
    preventas: d.unicos.flatMap((e) => preventaDe(e, ahora, series) ?? []).slice(0, 4),
    calendario: calendarioDeCartelera(d.funciones, ahora, d.completo),
    ciudades: ciudades.length >= 2 ? ciudades : [],
    recintos: recintosDe(d.recintos),
    artistas: enCartelera.length >= 6 ? enCartelera.slice(0, 12).map(artistaTarjeta) : [],
    destacada: null,
    giras,
    teatro: porEspectaculo(categoria(['THEATER'], 4)),
    familia: porEspectaculo(categoria(['FAMILY'], 3)),
    ultimos: [],
    ciudadPropia: propia,
    muestrario: unoPorCategoria(tarjetas(d.unicos)),
  };
}
