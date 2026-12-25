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

/** Se le reconoce la cara a alguien: esa foto no va en la portada ni en un anuncio. */
export const conCara = (a: Marcas | null | undefined): boolean => a?.personaReconocible === true;

/** La foto para un anuncio: con una cara que se reconoce sale el cartel con el nombre. */
export const sinCara = (f: Foto): Foto =>
  f.tipo === 'arte' && conCara(f.arte) ? { tipo: 'ninguna' } : f;

/**
 * Los que pueden ir en la foto grande; `null` mientras el API no marque las fotos (manda el orden de siempre). Uno de
 * muestra necesita la marca de apta; el de un promotor sin marca sigue entrando.
 */
export function aptosParaPortada<
  T extends { slug: string; isSample?: boolean; artwork?: Marcas | null },
>(eventos: T[]): T[] | null {
  if (eventos.every((e) => e.artwork?.aptaPortada === undefined)) return null;
  return eventos.filter(
    (e) =>
      !conCara(e.artwork) &&
      (e.artwork?.aptaPortada ?? !(e.isSample ?? e.slug.startsWith('muestra-')))
  );
}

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
