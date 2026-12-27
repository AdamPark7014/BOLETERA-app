// Lo que la portada «en grande» decide después de armarse: quién va arriba, qué artistas salen y que una misma foto no
// se repita de sección en sección.

import { claveFoto, type ArtistaPortada } from './grande.ts';
import type { Foto } from '../inicio/tipos.ts';
import type { Portada } from './portada.ts';

const nombreDe = (titulo: string) =>
  titulo
    .split(/\s[·—–|]\s/)[0]!
    .trim()
    .toLowerCase();

/**
 * Los eventos elegidos para la foto grande, en el orden pedido: cada entrada es el principio de un slug. Sale la función
 * más próxima de cada uno y un espectáculo una sola vez.
 */
export function elegidos<T extends { slug: string; title: string; startsAt: string }>(
  eventos: T[],
  preferidos: string[],
  max = 5
): T[] {
  const porFecha = [...eventos].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const vistos = new Set<string>();
  const salida: T[] = [];
  for (const inicio of preferidos) {
    if (salida.length >= max) break;
    const e = porFecha.find((x) => x.slug.startsWith(inicio) && !vistos.has(nombreDe(x.title)));
    if (!e) continue;
    vistos.add(nombreDe(e.title));
    salida.push(e);
  }
  return salida;
}

type Marcas = { aptaPortada?: boolean; personaReconocible?: boolean };

/**
 * Regla de la foto grande y los anuncios: solo `aptaPortada === false` o una cara que se reconoce sacan un arte. Sin
 * dato se queda, para que el arte de un promotor sin marcas siga saliendo.
 */
export const aptaParaAnuncio = (a: Marcas | null | undefined): boolean =>
  a?.aptaPortada !== false && a?.personaReconocible !== true;

/**
 * La foto grande cuando hay que rehacerla: primero las de `preferidos`, luego las marcadas como aptas y luego las que ya
 * venían (`actuales`). Lo que no puede ir sale; un arte sin marcas se queda.
 */
export function fotoGrandeEscogida<
  T extends { slug: string; title: string; startsAt: string; artwork?: Marcas | null },
>(eventos: T[], preferidos: string[], actuales: string[]): T[] {
  const aptos = eventos.filter((e) => aptaParaAnuncio(e.artwork));
  const marcados = aptos.filter((e) => e.artwork?.aptaPortada === true).map((e) => e.slug);
  return elegidos(aptos, [...preferidos, ...marcados, ...actuales]);
}

/** Al frente la primera que puede ir en grande; si ninguna puede, la primera va con su cartel de nombre. */
export function aptoAlFrente<T extends { foto: Foto; titulo?: string }>(
  lista: T[],
  /** Títulos que ya salen en grande más arriba: solo pasan al frente si no hay otro arte propio. */
  yaVistos: readonly string[] = []
): T[] {
  const vistos = new Set(yaVistos.map(nombreDe));
  const nuevo = lista.findIndex(
    (x) =>
      x.foto.tipo === 'arte' &&
      fotoDeAnuncio(x.foto) === x.foto &&
      !vistos.has(nombreDe(x.titulo ?? ''))
  );
  if (vistos.size && nuevo > 0)
    return [lista[nuevo]!, ...lista.slice(0, nuevo), ...lista.slice(nuevo + 1)];
  if (vistos.size && nuevo === 0) return lista;
  const i = lista.findIndex((x) => fotoDeAnuncio(x.foto) === x.foto);
  if (i === 0 || !lista.length) return lista;
  if (i < 0) return [{ ...lista[0]!, foto: fotoDeAnuncio(lista[0]!.foto) }, ...lista.slice(1)];
  return [lista[i]!, ...lista.slice(0, i), ...lista.slice(i + 1)];
}

/** La foto para un anuncio: la que no puede ir se cambia por el cartel con el nombre. */
export const fotoDeAnuncio = (f: Foto): Foto =>
  f.tipo === 'arte' && !aptaParaAnuncio(f.arte) ? { tipo: 'ninguna' } : f;

// Géneros de quien se presenta en un concierto, un festival o un show de comedia (no una obra, un circo ni un equipo).
const CATEGORIAS_DE_ARTISTA = new Set(['MUSIC', 'COMEDY', 'STANDUP', 'FESTIVAL']);
const NO_ES_ARTISTA = new Set(['arte y cultura', 'sabor y música']);

/** «Artistas en gira»: músicos y comediantes con fechas, los de más fechas primero. */
export function artistasEnGira<T extends ArtistaPortada>(
  artistas: T[],
  categorias: { clave: string; generos: string[] }[],
  max = 12
): T[] {
  const generos = new Set(
    categorias
      .filter((c) => CATEGORIAS_DE_ARTISTA.has(c.clave))
      .flatMap((c) => c.generos.map((g) => g.toLowerCase()))
      .concat('comedia')
      .filter((g) => !NO_ES_ARTISTA.has(g))
  );
  return artistas
    .filter((a) => a.upcomingCount > 0 && generos.has((a.genre ?? '').trim().toLowerCase()))
    .sort((a, b) => b.upcomingCount - a.upcomingCount || a.name.localeCompare(b.name, 'es'))
    .slice(0, max);
}

/**
 * Deja primero lo que trae una foto que aún no sale en la página y quita lo repetido; si así quedaran menos de
 * `minimo`, completa con repetidos. Lo que se muestra queda anotado en `usadas`.
 */
export function sinRepetir<T>(
  lista: T[],
  de: (x: T) => { foto: Foto; titulo: string },
  usadas: Set<string>,
  minimo: number
): T[] {
  const nuevas: T[] = [];
  const repetidas: T[] = [];
  const marcas = (x: T) => {
    const { foto, titulo } = de(x);
    const k = claveFoto(foto);
    return [`t:${nombreDe(titulo)}`, ...(k ? [k] : [])];
  };
  for (const x of lista) {
    const m = marcas(x);
    if (m.some((k) => usadas.has(k))) repetidas.push(x);
    else {
      nuevas.push(x);
      m.forEach((k) => usadas.add(k));
    }
  }
  const faltan = Math.max(0, minimo - nuevas.length);
  return [...nuevas, ...repetidas.slice(0, faltan)];
}

/**
 * Una misma foto no sale en dos secciones de la portada (salvo que una quedara casi vacía). El orden en que se reparten
 * no es el de la página: las secciones chicas y de foto grande escogen primero.
 */
export function sinFotosRepetidas(p: Portada): Portada {
  const usadas = new Set<string>();
  const tarjeta = (t: { foto: Foto; titulo: string }) => t;
  const nombrada = (a: { foto: Foto; nombre: string }) => ({ foto: a.foto, titulo: a.nombre });
  // La foto grande y el destacado de la semana no se recortan: solo anotan lo que enseñan.
  sinRepetir(p.hero, (h) => ({ foto: h.foto, titulo: h.tituloCompleto }), usadas, p.hero.length);
  sinRepetir((p.semana?.eventos ?? []).slice(0, 1), tarjeta, usadas, 1);
  const familia = sinRepetir(p.familia, tarjeta, usadas, 2);
  const teatro = sinRepetir(p.teatro, tarjeta, usadas, 3);
  const preventas = sinRepetir(p.preventas, tarjeta, usadas, 2);
  const masComprados = sinRepetir(p.masComprados, tarjeta, usadas, 3);
  const ultimos = sinRepetir(p.ultimos, tarjeta, usadas, 3);
  const artistas = sinRepetir(p.artistas, nombrada, usadas, 6);
  const giras = sinRepetir(p.giras, nombrada, usadas, 3);
  return { ...p, masComprados, preventas, artistas, giras, teatro, familia, ultimos };
}

/**
 * Una tarjeta por gira: la primera fecha de cada título, y ninguna que ya haya salido más arriba en la página
 * (`vistas` se va llenando). Con menos de `minimo` no hay sección: sus eventos ya están a la vista.
 */
export function unaPorGira<T extends { title: string }>(
  eventos: readonly T[],
  vistas: Set<string>,
  max: number,
  minimo = 1
): T[] {
  const aqui = new Set<string>();
  const lista = eventos
    .filter((e) => {
      const clave = e.title.trim().toLocaleLowerCase('es');
      if (vistas.has(clave) || aqui.has(clave)) return false;
      aqui.add(clave);
      return true;
    })
    .slice(0, max);
  if (lista.length < minimo) return [];
  for (const e of lista) vistas.add(e.title.trim().toLocaleLowerCase('es'));
  return lista;
}
