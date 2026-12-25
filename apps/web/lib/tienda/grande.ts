// La tienda «en grande»: lo que cada sección calcula antes de pintar. Todo sale de datos reales del API y, si no alcanzan,
// la sección no sale (nunca un número inventado). Funciones puras: se prueban sin red ni navegador.

import { cartelDe, disponibilidadDe, fotoDe } from '../inicio/datos.ts';
import { claveDia, diasEntre, etiquetaDia, partesFecha } from '../inicio/fechas.ts';
import { zonaDelEvento } from './zona.ts';
import type { ArteLite, Cartel, EventoInicio, Faceta, Foto } from '../inicio/tipos.ts';

export type EventoVista = Cartel & { ciudad: string; recinto: string };

export function vistaDe(ev: EventoInicio, ahora: Date): EventoVista {
  return {
    ...cartelDe(ev, ahora),
    ciudad: ev.venue?.city?.trim() ?? '',
    recinto: ev.venue?.name?.trim() ?? '',
  };
}

const plegar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

// ------------------------------------------------------------------ una foto, una sola vez

export function claveFoto(foto: Foto): string | null {
  if (foto.tipo === 'arte') return `arte:${foto.arte.id}`;
  if (foto.tipo === 'legado') return `img:${foto.src.split('?')[0]}`;
  return null;
}

export type Registro = {
  libre: (foto: Foto, de: string) => boolean;
  /**
   * La foto, si ningún OTRO evento la usa ya en la página; si no, `ninguna` (la tarjeta se pinta con su color).
   * El mismo evento puede volver a salir con la suya en otra sección.
   */
  tomar: (foto: Foto, de: string) => Foto;
};

export function crearRegistro(): Registro {
  const duenos = new Map<string, string>();
  const libre = (foto: Foto, de: string) => {
    const k = claveFoto(foto);
    return k !== null && (duenos.get(k) ?? de) === de;
  };
  return {
    libre,
    tomar(foto, de) {
      if (!libre(foto, de)) return { tipo: 'ninguna' };
      duenos.set(claveFoto(foto)!, de);
      return foto;
    },
  };
}

export function conFotoUnica<T extends { id: string; foto: Foto }>(
  lista: T[],
  registro: Registro
): T[] {
  return lista.map((x) => ({ ...x, foto: registro.tomar(x.foto, x.id) }));
}

/** Para las secciones que viven de la foto: primero los que pueden usar la suya; el resto, al final, en su orden. */
export function conFotoPrimero<T extends { id: string; foto: Foto }>(
  lista: T[],
  registro: Registro
): T[] {
  const libres: T[] = [];
  const resto: T[] = [];
  const vistas = new Set<string>();
  for (const x of lista) {
    const k = claveFoto(x.foto);
    if (k && registro.libre(x.foto, x.id) && !vistas.has(k)) {
      vistas.add(k);
      libres.push(x);
    } else resto.push(x);
  }
  return [...libres, ...resto];
}

// ------------------------------------------------------------------ portada: el evento principal

const CON_PERSONAS = new Set(['MUSIC', 'COMEDY', 'STANDUP', 'THEATER', 'FESTIVAL']);

/**
 * Qué tanto sirve un destacado como foto grande de la portada: el arte con foto de una categoría donde sale gente va
 * primero; el fondo tipográfico (sin foto) y lo que ya trae letras, al final. Empata en el orden que traía.
 */
export function ordenDePortada<T extends { category?: string | null; artwork?: ArteLite | null }>(
  lista: T[]
): T[] {
  const puntos = (e: T) => {
    const a = e.artwork;
    if (!a) return 1;
    if (a.kind === 'tipografia' || a.hasText) return 0;
    return CON_PERSONAS.has(e.category ?? '') ? 3 : 2;
  };
  return [...lista].sort((a, b) => puntos(b) - puntos(a));
}

/**
 * Candidatos a la portada: con boletos, un título una sola vez y con foto; el orden lo da `ordenDePortada`. Si nada
 * tiene foto o todo está agotado, se enseña lo que hay.
 */
export function candidatosDePortada(eventos: EventoInicio[], max = 8): EventoInicio[] {
  const libres = eventos.filter((e) => disponibilidadDe(e.offers)?.tipo !== 'agotado');
  const base = libres.length > 0 ? libres : eventos;
  const titulos = new Set<string>();
  const fotos = new Set<string>();
  const conFoto: EventoInicio[] = [];
  const sinFoto: EventoInicio[] = [];
  for (const e of base) {
    const t = plegar(e.title);
    if (titulos.has(t)) continue;
    titulos.add(t);
    const k = claveFoto(fotoDe(e));
    if (!k) sinFoto.push(e);
    else if (!fotos.has(k)) {
      fotos.add(k);
      conFoto.push(e);
    }
  }
  return [...ordenDePortada(conFoto), ...sinFoto].slice(0, max);
}

/** Un título una sola vez: la misma producción en varias ciudades no llena una sección con copias. */
function unoPorTitulo(eventos: EventoInicio[]): EventoInicio[] {
  const vistos = new Set<string>();
  return eventos.filter((e) => {
    const k = plegar(e.title);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

// ------------------------------------------------------------------ esta semana

export type SemanaCerca = {
  eventos: EventoVista[];
  dias: { clave: string; etiqueta: string }[];
  /** Solo las ciudades con 3 o más en la semana. */
  ciudades: { nombre: string; cuenta: number }[];
};

/** Las funciones de los próximos 7 días. Con menos de 3 no hay sección. */
export function semanaCerca(eventos: EventoInicio[], ahora: Date, max = 40): SemanaCerca | null {
  const hoy = claveDia(ahora);
  const lista = eventos.filter((e) => {
    const d = diasEntre(hoy, claveDia(e.startsAt, zonaDelEvento(e)));
    return d >= 0 && d <= 7;
  });
  if (lista.length < 3) return null;
  const vistas = lista.slice(0, max).map((e) => vistaDe(e, ahora));
  const dias: SemanaCerca['dias'] = [];
  for (const v of vistas) {
    if (dias.some((d) => d.clave === v.fecha.dia)) continue;
    const etiqueta = v.fecha.esHoy ? 'Hoy' : etiquetaDia(v.fecha.iso, v.fecha.zona);
    dias.push({ clave: v.fecha.dia, etiqueta });
  }
  const cuenta = new Map<string, number>();
  for (const v of vistas) if (v.ciudad) cuenta.set(v.ciudad, (cuenta.get(v.ciudad) ?? 0) + 1);
  const ciudades = [...cuenta.entries()]
    .filter(([, n]) => n >= 3)
    .map(([nombre, n]) => ({ nombre, cuenta: n }))
    .sort((a, b) => b.cuenta - a.cuenta || a.nombre.localeCompare(b.nombre, 'es'));
  return { eventos: vistas, dias, ciudades };
}

/**
 * Categorías y ciudades con sus producciones por venir. `discovery/facets` cuenta también funciones que ya pasaron, así
 * que sus números no se enseñan.
 */
export function facetasVigentes(unicos: EventoInicio[]): Faceta {
  const contar = (claves: string[]) => {
    const m = new Map<string, number>();
    for (const k of claves) if (k) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m];
  };
  return {
    categories: contar(unicos.map((e) => e.category ?? '')).map(([key, count]) => ({ key, count })),
    cities: contar(unicos.map((e) => e.venue?.city?.trim() ?? '')).map(([name, count]) => ({
      name,
      count,
    })),
  };
}

// ------------------------------------------------------------------ lo más comprado

export type Tendencia = { eventId: string; score: number };

/** El ranking de compras reales de la semana (`/search/trending`). Con menos de `minimo` eventos, no hay ranking. */
export function masComprados(
  tendencias: Tendencia[],
  eventos: EventoInicio[],
  ahora: Date,
  { minimo = 5, max = 10 } = {}
): EventoVista[] | null {
  const porId = new Map(eventos.map((e) => [e.id, e]));
  const vistos = new Set<string>();
  const out: EventoVista[] = [];
  const orden = tendencias.filter((t) => t.score > 0).sort((a, b) => b.score - a.score);
  for (const t of orden) {
    const e = porId.get(t.eventId);
    if (!e) continue;
    const k = e.series?.id ?? plegar(e.title);
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push(vistaDe(e, ahora));
    if (out.length >= max) break;
  }
  return out.length >= minimo ? out : null;
}

// ------------------------------------------------------------------ calendario

export type FilaCalendario = {
  id: string;
  href: string;
  titulo: string;
  hora: string;
  lugar: string;
  precio: number | null;
  moneda: string;
  agotado: boolean;
};

export type MesCalendario = {
  /** `AAAA-MM` */
  clave: string;
  nombre: string;
  /** Casillas vacías antes del día 1 (semana que empieza en lunes). */
  huecos: number;
  dias: number;
};

export type Calendario = {
  meses: MesCalendario[];
  porDia: Record<string, { total: number; eventos: FilaCalendario[] }>;
  /** Hoy en México, para marcarlo en la cuadrícula. */
  hoy: string;
};

function mesDe(clave: string): MesCalendario {
  const [a = 0, m = 1] = clave.split('-').map(Number);
  const primero = new Date(Date.UTC(a, m - 1, 1, 18));
  return {
    clave,
    nombre: `${partesFecha(primero).mesLargo} ${a}`,
    huecos: (primero.getUTCDay() + 6) % 7,
    dias: new Date(Date.UTC(a, m, 0)).getUTCDate(),
  };
}

/**
 * Días con eventos y cuántos. `completo` = se trajo toda la cartelera; si no, el último día puede venir a medias y se
 * deja fuera para no enseñar un conteo falso. Con poca cartelera no hay calendario.
 */
export function calendarioDe(
  eventos: EventoInicio[],
  ahora: Date,
  completo: boolean,
  { minEventos = 10, minDias = 5, maxMeses = 6, porDia = 6 } = {}
): Calendario | null {
  const dias = new Map<string, EventoInicio[]>();
  for (const e of eventos) {
    const k = claveDia(e.startsAt, zonaDelEvento(e));
    if (!k) continue;
    dias.set(k, [...(dias.get(k) ?? []), e]);
  }
  let claves = [...dias.keys()].sort();
  if (!completo) claves = claves.slice(0, -1);
  const meses = [...new Set(claves.map((k) => k.slice(0, 7)))].slice(0, maxMeses);
  claves = claves.filter((k) => meses.includes(k.slice(0, 7)));
  const total = claves.reduce((s, k) => s + dias.get(k)!.length, 0);
  if (total < minEventos || claves.length < minDias) return null;
  const salida: Calendario['porDia'] = {};
  for (const k of claves) {
    const lista = dias.get(k)!;
    salida[k] = {
      total: lista.length,
      eventos: lista.slice(0, porDia).map((e) => {
        const v = vistaDe(e, ahora);
        return {
          id: v.id,
          href: v.href,
          titulo: v.titulo,
          hora: v.fecha.hora,
          lugar: v.lugar,
          precio: v.precio,
          moneda: v.moneda,
          agotado: v.agotado,
        };
      }),
    };
  }
  return { meses: meses.map(mesDe), porDia: salida, hoy: claveDia(ahora) };
}

// ------------------------------------------------------------------ ciudades, categorías, últimos lugares

export type CiudadPortada = { nombre: string; cuenta: number; href: string };

export function ciudadesConEventos(facetas: Faceta | null): CiudadPortada[] | null {
  const lista = (facetas?.cities ?? [])
    .filter((c) => c.name && c.count >= 3)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'))
    .map((c) => ({
      nombre: c.name,
      cuenta: c.count,
      href: `/ciudades/${encodeURIComponent(c.name)}`,
    }));
  return lista.length >= 2 ? lista : null;
}

export function porCategoria(
  eventos: EventoInicio[],
  categorias: string[],
  ahora: Date,
  { minimo = 3, max = 12 } = {}
): EventoVista[] | null {
  const lista = unoPorTitulo(eventos.filter((e) => categorias.includes(e.category ?? ''))).slice(
    0,
    max
  );
  return lista.length >= minimo ? lista.map((e) => vistaDe(e, ahora)) : null;
}

export type Ultimo = EventoVista & { restante: number };

export function ultimosLugares(
  eventos: EventoInicio[],
  ahora: Date,
  { minimo = 2, max = 8 } = {}
): Ultimo[] | null {
  const out: Ultimo[] = [];
  for (const e of unoPorTitulo(eventos)) {
    const d = disponibilidadDe(e.offers);
    if (d?.tipo !== 'pocos') continue;
    out.push({ ...vistaDe(e, ahora), restante: d.restante });
    if (out.length >= max) break;
  }
  return out.length >= minimo ? out : null;
}

/** `true` si el evento cae sábado o domingo del fin de semana que viene (o de este, si hoy ya es fin). */
export function esDeEsteFin(iso: string, zona: string | null, ahora: Date): boolean {
  const hoy = claveDia(ahora);
  const [a = 0, m = 1, d = 1] = hoy.split('-').map(Number);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  const hastaSabado = semana === 0 ? -1 : 6 - semana;
  const faltan = diasEntre(hoy, claveDia(iso, zona));
  return faltan >= Math.max(0, hastaSabado) && faltan <= hastaSabado + 1;
}

// ------------------------------------------------------------------ recintos, artistas y giras

export type RecintoPortada = {
  id: string;
  slug: string;
  name: string;
  city?: string | null;
  image?: string | null;
  eventCount?: number;
};

export function recintosConEventos(
  lista: RecintoPortada[],
  { minimo = 3, max = 8 } = {}
): RecintoPortada[] | null {
  const vivos = lista
    .filter((r) => r.slug && r.name && (r.eventCount ?? 0) > 0)
    .sort(
      (a, b) => (b.eventCount ?? 0) - (a.eventCount ?? 0) || a.name.localeCompare(b.name, 'es')
    );
  return vivos.length >= minimo ? vivos.slice(0, max) : null;
}

export type ArtistaPortada = {
  name: string;
  slug: string;
  image?: string | null;
  genre?: string | null;
  artwork?: ArteLite | null;
  upcomingCount: number;
  cities?: string[];
};

export function fotoArtista(a: ArtistaPortada): Foto {
  if (a.artwork && a.artwork.kind !== 'tipografia' && a.artwork.variants) {
    return { tipo: 'arte', arte: a.artwork };
  }
  const src = a.image?.trim();
  return src ? { tipo: 'legado', src } : { tipo: 'ninguna' };
}

export function artistasEnCartelera(
  lista: ArtistaPortada[],
  { minimo = 6, max = 12 } = {}
): ArtistaPortada[] | null {
  const vivos = lista
    .filter((a) => a.slug && a.name && a.upcomingCount > 0)
    .sort((a, b) => b.upcomingCount - a.upcomingCount || a.name.localeCompare(b.name, 'es'));
  return vivos.length >= minimo ? vivos.slice(0, max) : null;
}

export type Gira = {
  clave: string;
  nombre: string;
  href: string;
  fechas: number;
  ciudades: string[];
  foto: Foto;
};

/** Artistas con dos fechas o más en cartelera. */
export function girasDeArtistas(
  lista: ArtistaPortada[],
  { minimo = 3, max = 6 } = {}
): Gira[] | null {
  const giras = lista
    .filter((a) => a.slug && a.upcomingCount >= 2)
    .sort((a, b) => b.upcomingCount - a.upcomingCount || a.name.localeCompare(b.name, 'es'))
    .slice(0, max)
    .map((a) => ({
      clave: a.slug,
      nombre: a.name,
      href: `/artistas/${a.slug}`,
      fechas: a.upcomingCount,
      ciudades: [...new Set(a.cities ?? [])],
      foto: fotoArtista(a),
    }));
  return giras.length >= minimo ? giras : null;
}

/** Sin artistas cargados, las giras salen de los eventos con varias fechas (misma serie). */
export function girasDeSeries(
  eventos: EventoInicio[],
  ahora: Date,
  { minimo = 3, max = 6 } = {}
): Gira[] | null {
  const series = new Map<string, EventoInicio[]>();
  for (const e of eventos) {
    if (!e.series?.id) continue;
    series.set(e.series.id, [...(series.get(e.series.id) ?? []), e]);
  }
  const giras = [...series.values()]
    .filter((l) => l.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, max)
    .map((l) => {
      const v = vistaDe(l[0]!, ahora);
      return {
        clave: l[0]!.series!.id,
        nombre: l[0]!.series!.name?.trim() || v.titulo,
        href: v.href,
        fechas: l.length,
        ciudades: [...new Set(l.map((e) => e.venue?.city?.trim() ?? '').filter(Boolean))],
        foto: v.foto,
      };
    });
  return giras.length >= minimo ? giras : null;
}

// ------------------------------------------------------------------ buscador de la portada

export type Cuando = '' | 'hoy' | 'manana' | 'finde' | 'proxima';

export const CUANDO: { clave: Cuando; etiqueta: string; frase: string }[] = [
  { clave: '', etiqueta: 'Cualquier fecha', frase: '' },
  { clave: 'hoy', etiqueta: 'Hoy', frase: 'hoy' },
  { clave: 'manana', etiqueta: 'Mañana', frase: 'mañana' },
  { clave: 'finde', etiqueta: 'Este fin de semana', frase: 'este fin de semana' },
  { clave: 'proxima', etiqueta: 'Próxima semana', frase: 'próxima semana' },
];

/** Las categorías que el buscador entiende escritas como palabra (ver `smart-search/query-interpreter`). */
const FRASE_CATEGORIA: Record<string, string> = {
  MUSIC: 'conciertos',
  SPORTS: 'deportes',
  THEATER: 'teatro',
  COMEDY: 'comedia',
  FESTIVAL: 'festival',
  FAMILY: 'familia',
  CINEMA: 'cine',
};

/**
 * A dónde lleva el buscador de la portada. Con texto o fecha va a `/buscar` (la frase la entiende el buscador);
 * solo categoría o solo ciudad van a su página.
 */
export function busquedaHref(b: {
  q?: string;
  ciudad?: string;
  cuando?: Cuando;
  categoria?: string;
}): string {
  const q = b.q?.trim() ?? '';
  const ciudad = b.ciudad?.trim() ?? '';
  const categoria = b.categoria?.trim() ?? '';
  const frase = CUANDO.find((c) => c.clave === (b.cuando ?? ''))?.frase ?? '';
  if (!q && !frase) {
    if (categoria && !ciudad) return `/categoria/${encodeURIComponent(categoria)}`;
    if (ciudad && !categoria) return `/ciudades/${encodeURIComponent(ciudad)}`;
    if (!categoria && !ciudad) return '/events';
  }
  const texto = [q, FRASE_CATEGORIA[categoria] ?? '', frase].filter(Boolean).join(' ');
  const p = new URLSearchParams();
  if (texto) p.set('q', texto);
  if (ciudad) p.set('city', ciudad);
  return `/buscar?${p}`;
}
