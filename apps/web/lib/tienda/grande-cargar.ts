import { api } from '@/lib/api';
import { onePerEvent } from '@/lib/event-dates';
import { cargarInicio } from '@/lib/inicio/cargar';
import { armarInicio, vigentes } from '@/lib/inicio/datos';
import type { EventoInicio, Faceta, InicioDatos } from '@/lib/inicio/tipos';
import type { ArtistaPortada, RecintoPortada, Tendencia } from './grande';

export type DatosGrande = {
  base: InicioDatos;
  /** Todas las funciones que vienen (una por fecha), ordenadas. */
  funciones: EventoInicio[];
  /** Las mismas, una por evento (una serie sale una vez). */
  unicos: EventoInicio[];
  /** `false` = la cartelera es más larga que lo que se trajo. */
  completo: boolean;
  facetas: Faceta | null;
  tendencias: Tendencia[];
  recintos: RecintoPortada[];
  artistas: ArtistaPortada[];
  ahora: Date;
};

const POR_PAGINA = 100;
const PAGINAS = 4;

async function intentar<T>(ruta: string): Promise<T | null> {
  try {
    return await api<T>(ruta);
  } catch {
    return null;
  }
}

/** La cartelera completa (hasta 400 funciones), en páginas. `eventos: null` = no respondió. */
async function cartelera(
  ciudad: string | null
): Promise<{ eventos: EventoInicio[] | null; completo: boolean }> {
  const todos: EventoInicio[] = [];
  let cursor = '';
  for (let pagina = 0; pagina < PAGINAS; pagina++) {
    const p = new URLSearchParams({ limit: String(POR_PAGINA) });
    if (ciudad) p.set('city', ciudad);
    if (cursor) p.set('cursor', cursor);
    const lote = await intentar<EventoInicio[]>(`/discovery/events?${p}`);
    if (!Array.isArray(lote)) return { eventos: pagina === 0 ? null : todos, completo: false };
    todos.push(...lote);
    if (lote.length < POR_PAGINA) return { eventos: todos, completo: true };
    cursor = lote[lote.length - 1]!.id;
  }
  return { eventos: todos, completo: false };
}

const lista = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

/**
 * Lo que necesita la portada «en grande». Todo se pide a la vez; una consulta que falla solo esconde su sección.
 * Con búsqueda (`?q=`) no hay secciones: se usa la carga de siempre.
 */
export async function cargarGrande(opciones: { q?: string; city?: string }): Promise<DatosGrande> {
  const ahora = new Date();
  if (opciones.q?.trim()) {
    const base = await cargarInicio(opciones);
    return {
      base,
      funciones: [],
      unicos: [],
      completo: false,
      facetas: null,
      tendencias: [],
      recintos: [],
      artistas: [],
      ahora,
    };
  }
  const ciudad = opciones.city?.trim() || null;
  const [{ eventos, completo }, facetas, tendencias, recintos, artistas] = await Promise.all([
    cartelera(ciudad),
    intentar<Faceta>('/discovery/facets'),
    intentar<Tendencia[]>('/search/trending?limit=20'),
    intentar<RecintoPortada[]>(
      `/discovery/venues?${new URLSearchParams({ limit: '60', ...(ciudad ? { city: ciudad } : {}) })}`
    ),
    intentar<ArtistaPortada[]>('/discovery/artists?limit=200'),
  ]);
  const faceta = facetas && Array.isArray(facetas.cities) ? facetas : null;
  const base = armarInicio({
    eventos,
    busqueda: undefined,
    facetas: faceta,
    planes: null,
    ciudad,
    consulta: null,
    ahora,
  });
  const funciones = vigentes(lista<EventoInicio>(eventos), ahora);
  return {
    base,
    funciones,
    unicos: onePerEvent(funciones),
    completo,
    facetas: faceta,
    // El ranking trae el evento entero; aquí solo hace falta cuál y cuánto.
    tendencias: lista<Tendencia>(tendencias).map((t) => ({ eventId: t.eventId, score: t.score })),
    recintos: lista<RecintoPortada>(recintos),
    // Los artistas no se filtran por ciudad en el API: con ciudad elegida no se enseñan (mezclarían todo el país).
    artistas: ciudad ? [] : lista<ArtistaPortada>(artistas),
    ahora,
  };
}
