// Lo que sale mientras se escribe en el buscador de la tienda en grande. Solo lo que va con lo escrito ahora; primero lo
// que empieza igual y luego lo que lo contiene; ninguna ciudad que no coincida; y una respuesta vieja que llega tarde no
// pisa a la nueva. Se prueba con node --test.

import {
  fotoDeArtista,
  imagenRecinto,
  plegar,
  tarjetaDe,
  type EventoApi,
  type Tarjeta,
} from './portada.ts';

export type Nombrados = {
  artists?: { name: string; slug: string; image?: string | null; genre?: string | null }[];
  venues?: { slug: string; title: string; subtitle?: string | null }[];
};

export type Encontrados = { items: EventoApi[]; total: number };

/** Lo que contestó el API y lo que se había escrito al preguntarle. */
export type Respuesta = {
  texto: string;
  busqueda: Encontrados | null;
  nombrados: Nombrados | null;
};

export type Sugeridos = {
  texto: string;
  /** La respuesta es de lo escrito antes: se enseña lo que todavía coincide mientras llega la nueva. */
  buscando: boolean;
  total: number;
  artistas: {
    slug: string;
    nombre: string;
    linea: string;
    foto: ReturnType<typeof fotoDeArtista>;
  }[];
  eventos: Tarjeta[];
  recintos: { slug: string; nombre: string; linea: string; imagen: string | null }[];
  ciudades: { nombre: string; linea: string }[];
};

const palabras = (s: string) =>
  ` ${plegar(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')}`;

/** 0 empieza igual · 1 una palabra empieza igual · 2 lo contiene · 3 no coincide. Sin acentos ni mayúsculas. */
export function nivel(q: string, texto: string): number {
  const buscado = palabras(q);
  if (buscado.length < 2) return 3;
  const t = palabras(texto);
  if (t.startsWith(buscado)) return 0;
  if (t.includes(buscado)) return 1;
  return t.includes(buscado.slice(1)) ? 2 : 3;
}

const deCiudad = (q: string, ciudad: string) =>
  Math.min(nivel(q, ciudad), plegar(ciudad) === 'ciudad de mexico' ? nivel(q, 'CDMX') : 3);

/** Un evento cuenta primero por su título (0-2), luego por su recinto o ciudad (3-5); 6: coincide por otra cosa. */
function deEvento(q: string, e: EventoApi): number {
  const titulo = nivel(q, e.title);
  if (titulo < 3) return titulo;
  return 3 + Math.min(nivel(q, e.venue?.name ?? ''), deCiudad(q, e.venue?.city ?? ''));
}

/** Orden estable: a igual nivel se respeta el orden en que venía. */
const porNivel = <T>(lista: readonly T[], de: (x: T) => number): T[] =>
  lista
    .map((x, i) => ({ x, i, n: de(x) }))
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map(({ x }) => x);

export function armarSugerencias(q: string, respuesta: Respuesta, ahora: Date): Sugeridos {
  const texto = q.trim();
  const viejo = plegar(respuesta.texto) !== plegar(texto);
  const crudos = (respuesta.busqueda?.items ?? []).filter((e) => !viejo || deEvento(texto, e) < 6);
  const tarjetas = porNivel(crudos, (e) => deEvento(texto, e)).map((e) => tarjetaDe(e, ahora));
  // Una fila por evento: las fechas de una misma gira no se repiten.
  const unicos = tarjetas.filter((t, i) => tarjetas.findIndex((o) => o.titulo === t.titulo) === i);
  const porFecha = [...tarjetas].sort((a, b) => a.iso.localeCompare(b.iso));

  const artistas = porNivel(
    (respuesta.nombrados?.artists ?? []).filter((a) => !viejo || nivel(texto, a.name) < 3),
    (a) => nivel(texto, a.name)
  )
    .slice(0, 2)
    .map((a) => {
      const suya = porFecha.find((t) => plegar(t.titulo).includes(plegar(a.name)));
      return {
        slug: a.slug,
        nombre: a.name,
        linea: suya ? `Próxima: ${suya.cuando} · ${suya.ciudad}` : a.genre || 'Artista',
        foto: fotoDeArtista({ image: a.image }),
      };
    });

  const porNombre = (respuesta.nombrados?.venues ?? [])
    .filter((v) => !viejo || nivel(texto, v.title) < 3)
    .map((v) => ({ slug: v.slug, nombre: v.title, ciudad: v.subtitle ?? '' }));
  // De los eventos, solo el recinto que coincide por su nombre o su ciudad.
  const deEventos = crudos.flatMap((e) =>
    e.venue?.slug && Math.min(nivel(texto, e.venue.name), deCiudad(texto, e.venue.city)) < 3
      ? [{ slug: e.venue.slug, nombre: e.venue.name, ciudad: e.venue.city }]
      : []
  );
  const recintos = porNivel(
    [...porNombre, ...deEventos].filter((v, i, l) => l.findIndex((o) => o.slug === v.slug) === i),
    (v) => Math.min(nivel(texto, v.nombre), 3 + deCiudad(texto, v.ciudad))
  )
    .slice(0, 2)
    .map((v) => {
      const ahi = porFecha.find((t) => t.recinto === v.nombre);
      return {
        slug: v.slug,
        nombre: v.nombre,
        linea: ahi ? `${v.ciudad} · próxima ${ahi.cuando}` : v.ciudad,
        imagen: imagenRecinto({ slug: v.slug, name: v.nombre })?.imagen ?? null,
      };
    });

  const porCiudad = new Map<string, Tarjeta[]>();
  for (const t of porFecha) {
    if (t.ciudad && deCiudad(texto, t.ciudad) < 3) {
      porCiudad.set(t.ciudad, [...(porCiudad.get(t.ciudad) ?? []), t]);
    }
  }
  const ciudades = porNivel(
    [...porCiudad].sort((a, b) => b[1].length - a[1].length),
    ([nombre]) => deCiudad(texto, nombre)
  )
    .slice(0, 2)
    .map(([nombre, suyas]) => ({
      nombre,
      linea: `${suyas.length} ${suyas.length === 1 ? 'fecha' : 'fechas'} · próxima ${suyas[0]!.cuando}`,
    }));

  return {
    texto,
    buscando: viejo,
    total: viejo ? 0 : (respuesta.busqueda?.total ?? 0),
    artistas,
    eventos: unicos.slice(0, 3),
    recintos,
    ciudades,
  };
}

/** Cada petición corta la anterior; solo se entrega la del último texto, llegue cuando llegue. */
export function soloLaUltima<R>(
  pedir: (texto: string, senal: AbortSignal) => Promise<R>,
  entregar: (texto: string, respuesta: R) => void
): (texto: string) => Promise<void> {
  let turno = 0;
  let corte: AbortController | null = null;
  return (texto) => {
    const mio = ++turno;
    corte?.abort();
    corte = new AbortController();
    return pedir(texto, corte.signal).then(
      (respuesta) => {
        if (mio === turno) entregar(texto, respuesta);
      },
      () => {}
    );
  };
}
