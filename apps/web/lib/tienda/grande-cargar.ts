// Solo servidor: lo que pide la portada «en grande». Con `discovery/home` son una o dos peticiones; si el API aún no la
// tiene (404), se calcula de la cartelera. Una sección secundaria que falla se esconde y queda en el registro del
// servidor; si falla lo principal, sube a la pantalla de error (que reintenta), nunca a una portada vacía.

import { api, getTenantHostHeaders } from '@/lib/api';
import { onePerEvent } from '@/lib/event-dates';
import { vigentes } from '@/lib/inicio/datos';
import { conCache } from './cache-corta';
import { conConteos, recintosContados, type Facetas } from './conteos';
import { esNoEncontrado } from './errores-api';
import type { ArtistaPortada, RecintoPortada, Tendencia } from './grande';
import {
  destacadaDe,
  diasDeApi,
  fechasDeGira,
  type DiaApi,
  type EventoApi,
  type FuncionDeGira,
  type Portada,
} from './portada';
import {
  artistaTarjeta,
  portadaDeCartelera,
  portadaDeHome,
  recintosDe,
  type RespuestaHome,
} from './portada-armar';
import {
  aptosParaPortada,
  artistasEnGira,
  elegidos,
  sinCara,
  sinFotosRepetidas,
} from './portada-curar';

export type DatosGrande = {
  portada: Portada;
  /** La ciudad que pidió la persona (`?city=`); `null` = todo México. */
  ciudad: string | null;
  ahora: Date;
  /** Columna «Recintos» del pie, la misma en todas las pantallas. */
  recintosPie: { slug: string; nombre: string }[];
};

const DURA_MS = 30_000;
// Qué eventos van en la foto grande, por principio de slug y en orden («muestra-valentina-,muestra-cuarzo-»). Sin esta
// variable manda lo que ordene el API.
const PORTADA_ELEGIDA = (process.env.TIENDA_PORTADA ?? '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const POR_PAGINA = 100;
const PAGINAS = 4;

/** Lectura pública con unos segundos de caché por tienda. */
export async function leer<T>(ruta: string): Promise<T> {
  const tienda = (await getTenantHostHeaders())['x-tenant-host'] ?? '';
  return conCache(`${tienda}|${ruta}`, DURA_MS, () => api<T>(ruta));
}

/** Una sección secundaria: si falla, no sale. */
export async function intentar<T>(ruta: string): Promise<T | null> {
  try {
    return await leer<T>(ruta);
  } catch (e) {
    console.error(`[portada] ${ruta}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

const lista = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

/** La cartelera completa (hasta 400 funciones), en páginas. La primera es imprescindible. */
async function cartelera(
  ciudad: string | null
): Promise<{ eventos: EventoApi[]; completo: boolean }> {
  const todos: EventoApi[] = [];
  let cursor = '';
  for (let pagina = 0; pagina < PAGINAS; pagina++) {
    const p = new URLSearchParams({ limit: String(POR_PAGINA) });
    if (ciudad) p.set('city', ciudad);
    if (cursor) p.set('cursor', cursor);
    const ruta = `/discovery/events?${p}`;
    const lote = pagina === 0 ? await leer<EventoApi[]>(ruta) : await intentar<EventoApi[]>(ruta);
    if (!Array.isArray(lote)) return { eventos: todos, completo: false };
    todos.push(...lote);
    if (lote.length < POR_PAGINA) return { eventos: todos, completo: true };
    cursor = lote[lote.length - 1]!.id;
  }
  return { eventos: todos, completo: false };
}

async function deCartelera(ciudad: string | null, ahora: Date): Promise<Portada> {
  const [{ eventos, completo }, tendencias, recintos, artistas] = await Promise.all([
    cartelera(ciudad),
    intentar<Tendencia[]>('/search/trending?limit=20'),
    intentar<RecintoPortada[]>(
      `/discovery/venues?${new URLSearchParams({ limit: '60', ...(ciudad ? { city: ciudad } : {}) })}`
    ),
    intentar<ArtistaPortada[]>('/discovery/artists?limit=200'),
  ]);
  const funciones = vigentes(eventos, ahora) as EventoApi[];
  return portadaDeCartelera(
    {
      funciones,
      unicos: onePerEvent(funciones),
      completo,
      tendencias: lista<Tendencia>(tendencias),
      recintos: lista<RecintoPortada>(recintos),
      // Los artistas no se filtran por ciudad en el API: con ciudad elegida no se enseñan (mezclarían todo el país).
      artistas: ciudad ? [] : lista<ArtistaPortada>(artistas),
    },
    { ahora, ciudad }
  );
}

/**
 * La foto grande: con las fotos marcadas por el API, solo las aptas para portada (primero las de `TIENDA_PORTADA`); sin
 * marcas, las de `TIENDA_PORTADA` o lo que ordene el API. Nunca una cara que se reconozca.
 */
async function fotoGrande(
  p: Portada,
  ciudad: string | null,
  ahora: Date
): Promise<Portada['hero']> {
  const funciones = async (c: string | null) =>
    vigentes((await cartelera(c)).eventos, ahora) as EventoApi[];
  const aqui = await funciones(ciudad);
  let aptos = aptosParaPortada(aqui);
  if (aptos === null) {
    const escogidos = elegidos(aqui, PORTADA_ELEGIDA);
    return escogidos.length >= 2 ? escogidos.map((e) => destacadaDe(e, ahora)) : p.hero;
  }
  // En una ciudad sin foto apta van las aptas de todo el país.
  if (!aptos.length && ciudad) aptos = aptosParaPortada(await funciones(null)) ?? [];
  const escogidos = elegidos(aptos, [...PORTADA_ELEGIDA, ...aptos.map((e) => e.slug)]);
  return escogidos.length
    ? escogidos.map((e) => destacadaDe(e, ahora))
    : p.hero.map((h) => ({ ...h, foto: sinCara(h.foto) }));
}

/** La foto grande elegida y los artistas de verdad (no compañías, circo ni equipos). */
async function curar(
  p: Portada,
  ciudad: string | null,
  ahora: Date,
  facetas: Facetas | null
): Promise<Portada> {
  const marcadas = p.hero.some(
    (h) => h.foto.tipo === 'arte' && h.foto.arte.aptaPortada !== undefined
  );
  const hero = PORTADA_ELEGIDA.length || marcadas ? await fotoGrande(p, ciudad, ahora) : p.hero;
  // Los artistas no se filtran por ciudad en el API: con ciudad elegida no se enseñan.
  const artistas = ciudad ? null : await intentar<ArtistaPortada[]>('/discovery/artists?limit=200');
  // La portada del API trae solo los 12 recintos con más eventos; con todos hay un plano distinto por tarjeta.
  const todos = await intentar<RecintoPortada[]>(
    `/discovery/venues?${new URLSearchParams({ limit: '100', ...(ciudad ? { city: ciudad } : {}) })}`
  );
  const recintos = Array.isArray(todos) ? recintosDe(recintosContados(todos, facetas)) : [];
  return {
    ...p,
    hero,
    recintos: recintos.length ? recintos : p.recintos,
    artistas: Array.isArray(artistas)
      ? artistasEnGira(artistas, p.categorias)
          .map(artistaTarjeta)
          .filter((a) => a.foto.tipo !== 'ninguna')
      : p.artistas,
  };
}

/** Las fechas de la gira grande: la primera gira que tenga dos o más, preferentemente de un artista. */
async function conGiraGrande(p: Portada, ahora: Date): Promise<Portada> {
  // La gira grande es un anuncio: sin caras que se reconozcan.
  const sirven = p.giras.filter((g) => sinCara(g.foto) === g.foto);
  const candidata = sirven.find((g) => g.artista) ?? sirven[0];
  if (!candidata) return p;
  let funciones: FuncionDeGira[] = [];
  if (candidata.artista) {
    const a = await intentar<{ events?: FuncionDeGira[] }>(
      `/discovery/artists/${encodeURIComponent(candidata.artista)}`
    );
    funciones = a?.events ?? [];
  } else {
    const e = await intentar<{ title: string; dates?: FuncionDeGira[] }>(
      `/discovery/events/${encodeURIComponent(candidata.evento)}`
    );
    funciones = (e?.dates ?? []).map((d) => ({ ...d, title: e!.title }));
  }
  const fechas = fechasDeGira(funciones, ahora);
  if (fechas.length === 0 || fechas.reduce((s, f) => s + f.noches, 0) < 2) return p;
  return {
    ...p,
    destacada: { ...candidata, lista: fechas },
    giras: p.giras.filter((g) => g !== candidata),
  };
}

/** El primer mes del calendario llega pintado desde el servidor; los demás los pide el navegador. */
async function conPrimerMes(p: Portada, ciudad: string | null): Promise<Portada> {
  const cal = p.calendario;
  if (!cal?.remoto || !cal.meses[0]) return p;
  const q = new URLSearchParams({ month: cal.meses[0].clave, ...(ciudad ? { city: ciudad } : {}) });
  const dias = await intentar<DiaApi[]>(`/discovery/calendar?${q}`);
  if (!Array.isArray(dias)) return { ...p, calendario: null };
  return { ...p, calendario: { ...cal, porDia: diasDeApi(dias) } };
}

/** Las cuentas de la búsqueda (espectáculos), con la ciudad elegida si la hay. */
export async function facetasDeBusqueda(ciudad: string | null = null): Promise<Facetas | null> {
  const q = new URLSearchParams({ limit: '1', ...(ciudad ? { city: ciudad } : {}) });
  return (await intentar<{ facets?: Facetas }>(`/discovery/search?${q}`))?.facets ?? null;
}

/** Los recintos con más eventos, para el pie. */
export async function recintosDelPie(): Promise<{ slug: string; nombre: string }[]> {
  const [lista, facetas] = await Promise.all([
    intentar<{ slug: string; name: string; eventCount?: number }[]>('/discovery/venues'),
    facetasDeBusqueda(),
  ]);
  return recintosContados(Array.isArray(lista) ? lista : [], facetas)
    .filter((r) => (r.eventCount ?? 0) > 0)
    .sort((a, b) => (b.eventCount ?? 0) - (a.eventCount ?? 0) || a.name.localeCompare(b.name))
    .map((r) => ({ slug: r.slug, nombre: r.name }));
}

export async function cargarGrande(opciones: { city?: string }): Promise<DatosGrande> {
  const ahora = new Date();
  const ciudad = opciones.city?.trim() || null;
  const q = ciudad ? `?${new URLSearchParams({ city: ciudad })}` : '';
  let portada: Portada;
  try {
    const home = await leer<RespuestaHome>(`/discovery/home${q}`);
    portada = await conPrimerMes(portadaDeHome(home, { ahora, ciudad }), ciudad);
  } catch (e) {
    if (!esNoEncontrado(e)) throw e;
    portada = await deCartelera(ciudad, ahora);
  }
  const facetas = (await facetasDeBusqueda(ciudad)) ?? null;
  portada = conConteos(portada, facetas, Boolean(ciudad));
  portada = await curar(portada, ciudad, ahora, facetas);
  return {
    portada: sinFotosRepetidas(await conGiraGrande(portada, ahora)),
    ciudad,
    ahora,
    recintosPie: await recintosDelPie(),
  };
}
