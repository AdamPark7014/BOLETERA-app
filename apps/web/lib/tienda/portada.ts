// La portada «en grande» en una sola forma, venga de `discovery/home` (cada sección ya con su umbral) o se calcule de la
// cartelera cuando el API todavía no tiene esa ruta. Funciones puras: se prueban sin red y el calendario las usa en el
// navegador.

import { cartelDe, destacadoDe, disponibilidadDe, precioDe, tieneArte } from '../inicio/datos.ts';
import { puntoPegado } from './separadores.ts';
import { claveDia, diasEntre, etiquetaDia, partesFecha } from '../inicio/fechas.ts';
import { ETIQUETA_CATEGORIA, ETIQUETA_CATEGORIA_UNA, ORDEN_CATEGORIAS } from '../inicio/textos.ts';
import { zonaDelEvento } from './zona.ts';
import type { ArteLite, Destacado, EventoInicio, Foto } from '../inicio/tipos.ts';

export type VentaEstado = 'onsale' | 'presale' | 'soldout' | 'closed';

/** Un evento de lista como lo manda el API. Los campos de venta solo llegan con las rutas nuevas. */
export type EventoApi = EventoInicio & {
  saleState?: VentaEstado;
  salesStartAt?: string | null;
  presale?: { startsAt: string; endsAt: string } | null;
  lowStock?: { zonas: number; disponibles: number } | null;
  isSample?: boolean;
};

export type Tarjeta = {
  id: string;
  slug: string;
  href: string;
  titulo: string;
  clave: string;
  genero: string;
  dia: string;
  iso: string;
  zona: string;
  diaSem: string;
  diaNum: string;
  mes: string;
  hora: string;
  /** «vie 12 feb» o «12 – 14 feb». */
  cuando: string;
  ciudad: string;
  recinto: string;
  /** En cuántos recintos se presenta: con más de uno, la tarjeta no puede nombrar solo el de la primera fecha. */
  recintos: number;
  precio: number | null;
  moneda: string;
  agotado: boolean;
  /** Venta cerrada (terminó o la cerró el organizador): sin precio ni «Comprar». */
  cerrado?: boolean;
  preventa: boolean;
  muestra: boolean;
  fechas: number;
  hue: number;
  foto: Foto;
};

export type Destacada = Destacado & {
  clave: string;
  genero: string;
  cuando: string;
  fechas: number;
  /** Cuándo empieza, para ordenar. */
  iso: string;
  muestra: boolean;
  preventa: boolean;
  cerrado?: boolean;
};

export type Categoria = { clave: string; etiqueta: string; cuenta: number; generos: string[] };

export type Preventa = Tarjeta & {
  /** A qué momento cuenta el reloj y qué pasa entonces. */
  hasta: string;
  abre: boolean;
};

/** `quedan`: boletos libres de la función, contados por el API. */
export type Ultimo = Tarjeta & { zonas: string[]; quedan: number };

export type FilaCalendario = {
  id: string;
  href: string;
  titulo: string;
  hora: string;
  lugar: string;
  clave: string;
  precio: number | null;
  moneda: string;
  foto: Foto;
};

export type DiaCalendario = { total: number; categorias: string[]; eventos: FilaCalendario[] };

export type MesCalendario = {
  /** `AAAA-MM` */
  clave: string;
  nombre: string;
  /** Casillas vacías antes del día 1 (la semana empieza en lunes). */
  huecos: number;
  dias: number;
};

export type DatosCalendario = {
  meses: MesCalendario[];
  porDia: Record<string, DiaCalendario>;
  hoy: string;
  /** `true`: los meses que no vienen se piden al API (`discovery/calendar`). */
  remoto: boolean;
};

export type Recinto = {
  slug: string;
  nombre: string;
  ciudad: string;
  cupo: number | null;
  eventos: number;
  imagen: string | null;
  /** La imagen es una vista del visor 3D (no una foto). */
  tresD: boolean;
};

export type Artista = { slug: string; nombre: string; detalle: string; foto: Foto };

export type FechaGira = {
  id: string;
  href: string;
  diaNum: string;
  mes: string;
  ciudad: string;
  recinto: string;
  noches: number;
  estado: 'comprar' | 'preventa' | 'agotado' | 'ultimos' | 'cerrado';
  /** Desde cuánto, con cargos; `null` si no se sabe o ya no se puede comprar. */
  precio: number | null;
  moneda: string;
};

export type Gira = {
  clave: string;
  nombre: string;
  /** Slug del artista si la gira es de uno (para pedir sus fechas); `null` si es una serie. */
  artista: string | null;
  /** Evento de la primera fecha (para pedir las de una serie). */
  evento: string;
  href: string;
  fechas: number;
  ciudades: string[];
  foto: Foto;
};

export type Portada = {
  hero: Destacada[];
  categorias: Categoria[];
  semana: {
    ciudad: string;
    ciudades: string[];
    dias: { clave: string; etiqueta: string }[];
    eventos: Tarjeta[];
  } | null;
  masComprados: Tarjeta[];
  preventas: Preventa[];
  calendario: DatosCalendario | null;
  ciudades: { nombre: string; cuenta: number; href: string }[];
  recintos: Recinto[];
  artistas: Artista[];
  /** La gira grande, con sus fechas; `null` si no hay ninguna con dos fechas o más. */
  destacada: (Gira & { lista: FechaGira[] }) | null;
  /** Las demás giras. */
  giras: Gira[];
  teatro: Tarjeta[];
  familia: Tarjeta[];
  ultimos: Ultimo[];
  /** La ciudad que se marca como «tu ciudad». */
  ciudadPropia: string | null;
  /** Un evento de cada categoría para el menú de arriba. */
  muestrario: Tarjeta[];
};

export const plegar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const etiquetaDe = (clave: string) => ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER!;

export const etiquetaUna = (clave: string) =>
  ETIQUETA_CATEGORIA_UNA[clave] ?? ETIQUETA_CATEGORIA_UNA.OTHER!;

export const esMuestra = (e: EventoApi) => e.isSample ?? e.slug.startsWith('muestra-');

export function hrefCiudad(nombre: string): string {
  return `/ciudades/${encodeURIComponent(nombre)}`;
}

// ------------------------------------------------------------------ fechas

/** «12 – 14 feb» o «30 ene – 2 feb»; con un solo día, «vie 12 feb». */
export function rango(isos: string[], zona: string): string {
  const orden = [...isos].sort((a, b) => Date.parse(a) - Date.parse(b));
  const a = partesFecha(orden[0]!, zona);
  const b = partesFecha(orden[orden.length - 1]!, zona);
  if (a.clave === b.clave) return `${a.diaSem} ${a.dia} ${a.mes}`;
  const inicio = a.mes === b.mes && a.anio === b.anio ? a.dia : `${a.dia} ${a.mes}`;
  return `${inicio} – ${b.dia} ${b.mes}`;
}

/** «Arena Ciudad de México, Ciudad de México» se leía dos veces. */
const ciudadCorta = (c?: string | null) => (c === 'Ciudad de México' ? 'CDMX' : c);

/** Las fechas de cada serie, sacadas de la cartelera completa. */
export function fechasPorSerie(funciones: EventoInicio[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const e of funciones) {
    if (e.series?.id) m.set(e.series.id, [...(m.get(e.series.id) ?? []), e.startsAt]);
  }
  return m;
}

function cuandoDe(e: EventoApi, series?: Map<string, string[]>): { texto: string; fechas: number } {
  const zona = zonaDelEvento(e);
  const lista = e.series?.id ? series?.get(e.series.id) : undefined;
  const fechas = lista?.length ?? e.series?.dateCount ?? e.dateCount ?? 1;
  if (lista && lista.length > 1) return { texto: rango(lista, zona), fechas };
  const uno = rango([e.startsAt], zona);
  // Sin la lista de fechas no se sabe la última: se dice desde cuándo (quien lo muestra añade cuántas son).
  return {
    texto: fechas > 1 ? `Desde ${uno.charAt(0).toLocaleLowerCase('es-MX')}${uno.slice(1)}` : uno,
    fechas,
  };
}

// ------------------------------------------------------------------ tarjetas

/** El renglón del lugar: «Auditorio GNP, Puebla», o «2 recintos» cuando la gira pasa por varios. */
export function lugarDe(t: { recinto: string; recintos: number; ciudad: string }): string {
  if (t.recintos > 1) return `${t.recintos}\u00a0recintos`;
  return [t.recinto, ciudadCorta(t.ciudad)].filter(Boolean).join(', ');
}

export function tarjetaDe(e: EventoApi, ahora: Date, series?: Map<string, string[]>): Tarjeta {
  const c = cartelDe(e, ahora);
  const p = partesFecha(e.startsAt, c.fecha.zona);
  const cuando = cuandoDe(e, series);
  return {
    id: e.id,
    slug: e.slug,
    href: c.href,
    titulo: puntoPegado(e.title),
    clave: e.category ?? 'OTHER',
    genero: e.genre?.trim() ?? '',
    dia: c.fecha.dia,
    iso: e.startsAt,
    zona: c.fecha.zona,
    diaSem: p.diaSem,
    diaNum: p.dia,
    mes: p.mes,
    hora: c.fecha.hora,
    cuando: cuando.texto,
    ciudad: e.venue?.city?.trim() ?? '',
    recinto: e.venue?.name?.trim() ?? '',
    recintos: cuando.fechas > 1 ? (e.series?.venueCount ?? 1) : 1,
    precio: e.saleState === 'closed' ? null : c.precio,
    moneda: c.moneda,
    agotado: c.agotado || e.saleState === 'soldout',
    cerrado: e.saleState === 'closed',
    preventa: e.saleState === 'presale',
    muestra: esMuestra(e),
    fechas: cuando.fechas,
    hue: c.tono.h,
    foto: c.foto,
  };
}

export function destacadaDe(e: EventoApi, ahora: Date, series?: Map<string, string[]>): Destacada {
  const cuando = cuandoDe(e, series);
  const d = destacadoDe(e, ahora);
  return {
    ...d,
    iso: new Date(e.startsAt).toISOString(),
    tituloCompleto: puntoPegado(d.tituloCompleto),
    clave: e.category ?? 'OTHER',
    genero: e.genre?.trim() ?? '',
    cuando: cuando.fechas > 1 ? `${cuando.texto} · ${cuando.fechas} fechas` : cuando.texto,
    fechas: cuando.fechas,
    muestra: esMuestra(e),
    preventa: e.saleState === 'presale',
    ...(cuando.fechas > 1 && (e.series?.venueCount ?? 1) > 1
      ? { lugar: `${e.series!.venueCount}\u00a0recintos` }
      : {}),
    ...(e.saleState === 'closed' ? { precio: null, cerrado: true } : {}),
  };
}

/** Un evento por categoría (de preferencia con foto), para el menú de arriba. */
export function unoPorCategoria(lista: Tarjeta[]): Tarjeta[] {
  const orden = [...lista].sort(
    (a, b) => Number(b.foto.tipo !== 'ninguna') - Number(a.foto.tipo !== 'ninguna')
  );
  const vistas = new Map<string, Tarjeta>();
  for (const t of orden) if (!vistas.has(t.clave)) vistas.set(t.clave, t);
  return [...vistas.values()];
}

export function ordenarCategorias(lista: Categoria[]): Categoria[] {
  const orden = (c: string) => {
    const i = ORDEN_CATEGORIAS.indexOf(c);
    return i < 0 ? ORDEN_CATEGORIAS.length : i;
  };
  return [...lista].sort((a, b) => orden(a.clave) - orden(b.clave) || b.cuenta - a.cuenta);
}

/** Días de «Esta semana»: hoy, mañana y los demás con funciones, más el fin de semana. */
export function diasDeSemana(lista: Tarjeta[], ahora: Date): { clave: string; etiqueta: string }[] {
  const hoy = claveDia(ahora);
  const unicos = new Map<string, Tarjeta>();
  for (const t of lista) if (!unicos.has(t.dia)) unicos.set(t.dia, t);
  const dias = [...unicos.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([clave, t]) => {
      const d = diasEntre(hoy, clave);
      return {
        clave,
        etiqueta: d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : etiquetaDia(t.iso, t.zona),
      };
    });
  const finde = lista.some((t) => enFinDeSemana(t.dia, ahora));
  return finde ? [...dias, { clave: 'finde', etiqueta: 'Fin de semana' }] : dias;
}

/** Sábado o domingo del fin de semana que viene (o de este, si hoy ya es fin). */
export function enFinDeSemana(dia: string, ahora: Date): boolean {
  const hoy = claveDia(ahora);
  const [a = 0, m = 1, d = 1] = hoy.split('-').map(Number);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  const hastaSabado = semana === 0 ? -1 : 6 - semana;
  const faltan = diasEntre(hoy, dia);
  return faltan >= Math.max(0, hastaSabado) && faltan <= hastaSabado + 1;
}

// ------------------------------------------------------------------ preventas y últimos lugares

export function preventaDe(
  e: EventoApi,
  ahora: Date,
  series?: Map<string, string[]>
): Preventa | null {
  const t = ahora.getTime();
  // El reloj es de esta función, no de la gira: «Desde sáb 13 mar» contradecía a la tarjeta, que empieza en enero.
  const base = () => {
    const x = tarjetaDe(e, ahora, series);
    if (x.fechas < 2) return x;
    const dia = rango([e.startsAt], x.zona);
    return {
      ...x,
      cuando: `Función del ${dia.charAt(0).toLocaleLowerCase('es-MX')}${dia.slice(1)}`,
    };
  };
  const abreVenta = e.salesStartAt ? Date.parse(e.salesStartAt) : NaN;
  if (abreVenta > t) return { ...base(), hasta: e.salesStartAt!, abre: true };
  const fase = e.presale;
  if (!fase) return null;
  if (Date.parse(fase.startsAt) > t) return { ...base(), hasta: fase.startsAt, abre: true };
  if (Date.parse(fase.endsAt) > t) return { ...base(), hasta: fase.endsAt, abre: false };
  return null;
}

export function ultimoDe(e: EventoApi, ahora: Date, series?: Map<string, string[]>): Ultimo | null {
  if (!e.lowStock) return null;
  const zonas = (e.offers ?? [])
    .filter((o) => o.isAvailable !== false && (o.remainingQuantity ?? 1) > 0)
    .map((o) => (o.name || o.zone || '').trim())
    .filter(Boolean);
  return {
    ...tarjetaDe(e, ahora, series),
    zonas: [...new Set(zonas)].slice(0, Math.min(2, e.lowStock.zonas)),
    quedan: e.lowStock.disponibles,
  };
}

/** `true` si con las ofertas de la lista ya no hay lugares. */
export const estaAgotada = (e: EventoInicio) => disponibilidadDe(e.offers)?.tipo === 'agotado';

// ------------------------------------------------------------------ calendario

export function mesDe(clave: string): MesCalendario {
  const [a = 0, m = 1] = clave.split('-').map(Number);
  const primero = new Date(Date.UTC(a, m - 1, 1, 18));
  return {
    clave,
    nombre: `${partesFecha(primero).mesLargo} ${a}`,
    huecos: (primero.getUTCDay() + 6) % 7,
    dias: new Date(Date.UTC(a, m, 0)).getUTCDate(),
  };
}

/** Los meses de `desde` a `hasta` (`AAAA-MM-DD`), ambos incluidos. */
export function mesesEntre(desde: string, hasta: string): MesCalendario[] {
  const out: MesCalendario[] = [];
  let [a = 0, m = 1] = desde.split('-').map(Number);
  const fin = hasta.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const clave = `${a}-${String(m).padStart(2, '0')}`;
    if (clave > fin) break;
    out.push(mesDe(clave));
    m += 1;
    if (m > 12) {
      m = 1;
      a += 1;
    }
  }
  return out;
}

export type DiaApi = {
  date: string;
  total: number;
  porCategoria?: Record<string, number>;
  events: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    timezone?: string | null;
    category?: string | null;
    image?: string | null;
    venue?: { name: string; city: string; timezone?: string | null } | null;
    minPriceAllIn?: number | null;
    currency?: string | null;
  }[];
};

/** Lo que manda `discovery/calendar`, por día. */
export function diasDeApi(dias: DiaApi[]): Record<string, DiaCalendario> {
  const out: Record<string, DiaCalendario> = {};
  for (const d of dias) {
    out[d.date] = {
      total: d.total,
      categorias: Object.keys(d.porCategoria ?? {}),
      eventos: d.events.map((e) => {
        const zona = zonaDelEvento(e);
        const precio = Number(e.minPriceAllIn);
        return {
          id: e.id,
          href: `/events/${e.slug}`,
          titulo: e.title,
          hora: partesFecha(e.startsAt, zona).hora,
          lugar: [e.venue?.name, ciudadCorta(e.venue?.city)].filter(Boolean).join(', '),
          clave: e.category ?? 'OTHER',
          precio: Number.isFinite(precio) && precio > 0 ? precio : null,
          moneda: e.currency || 'MXN',
          foto: e.image ? { tipo: 'legado', src: e.image } : { tipo: 'ninguna' },
        };
      }),
    };
  }
  return out;
}

/** Sin `discovery/calendar`: el calendario sale de la cartelera completa. Con pocas funciones no hay calendario. */
export function calendarioDeCartelera(
  funciones: EventoApi[],
  ahora: Date,
  completo: boolean,
  { minimo = 10, maxMeses = 4, porDia = 12 } = {}
): DatosCalendario | null {
  const dias = new Map<string, EventoApi[]>();
  for (const e of funciones) {
    const k = claveDia(e.startsAt, zonaDelEvento(e));
    if (k) dias.set(k, [...(dias.get(k) ?? []), e]);
  }
  let claves = [...dias.keys()].sort();
  // Si la cartelera vino cortada, el último día puede estar a medias: se deja fuera.
  if (!completo) claves = claves.slice(0, -1);
  const meses = [...new Set(claves.map((k) => k.slice(0, 7)))].slice(0, maxMeses);
  claves = claves.filter((k) => meses.includes(k.slice(0, 7)));
  if (claves.reduce((s, k) => s + dias.get(k)!.length, 0) < minimo) return null;
  const salida: Record<string, DiaCalendario> = {};
  for (const k of claves) {
    const lista = dias.get(k)!;
    salida[k] = {
      total: lista.length,
      categorias: [...new Set(lista.map((e) => e.category ?? 'OTHER'))],
      eventos: lista.slice(0, porDia).map((e) => {
        const t = tarjetaDe(e, ahora);
        return {
          id: t.id,
          href: t.href,
          titulo: t.titulo,
          hora: t.hora,
          lugar: [t.recinto, ciudadCorta(t.ciudad)].filter(Boolean).join(', '),
          clave: t.clave,
          precio: t.precio,
          moneda: t.moneda,
          foto: t.foto,
        };
      }),
    };
  }
  const primero = claves[0]!.slice(0, 7);
  const ultimo = claves[claves.length - 1]!.slice(0, 7);
  return {
    meses: mesesEntre(`${primero}-01`, `${ultimo}-01`),
    porDia: salida,
    hoy: claveDia(ahora),
    remoto: false,
  };
}

// ------------------------------------------------------------------ giras

/** Una función de la gira: del artista (con ofertas) o de las fechas de una serie (con `soldOut`). */
export type FuncionDeGira = EventoApi & { artistRole?: string; soldOut?: boolean };

function estadoDeFuncion(e: FuncionDeGira): FechaGira['estado'] {
  if (e.saleState === 'closed') return 'cerrado';
  if (e.soldOut || e.saleState === 'soldout' || estaAgotada(e)) return 'agotado';
  if (e.saleState === 'presale') return 'preventa';
  return e.lowStock ? 'ultimos' : 'comprar';
}

const sinCompra = (estado: FechaGira['estado']) => estado === 'agotado' || estado === 'cerrado';

/** Las fechas de una gira: una fila por recinto (las noches seguidas en el mismo recinto se juntan). */
export function fechasDeGira(funciones: FuncionDeGira[], ahora: Date, max = 7): FechaGira[] {
  const orden = [...funciones]
    .filter((e) => Date.parse(e.startsAt) >= ahora.getTime() && e.status !== 'CANCELLED')
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const filas: (FechaGira & { llave: string })[] = [];
  for (const e of orden) {
    const llave = `${e.venue?.name ?? ''}|${e.venue?.city ?? ''}`;
    const antes = filas.find((f) => f.llave === llave);
    const estado = estadoDeFuncion(e);
    const costo = {
      precio: sinCompra(estado) ? null : precioDe(e),
      moneda: e.currency?.trim() || 'MXN',
    };
    if (antes) {
      antes.noches += 1;
      // La fila lleva a la primera noche que todavía se puede comprar, no a una agotada o cerrada.
      if (sinCompra(antes.estado) && !sinCompra(estado)) {
        Object.assign(antes, { id: e.id, href: `/events/${e.slug}`, estado, ...costo });
      }
      continue;
    }
    const p = partesFecha(e.startsAt, zonaDelEvento(e));
    filas.push({
      llave,
      id: e.id,
      href: `/events/${e.slug}`,
      diaNum: p.dia,
      mes: p.mes,
      ciudad: e.venue?.city?.trim() ?? '',
      recinto: e.venue?.name?.trim() ?? '',
      noches: 1,
      estado,
      ...costo,
    });
  }
  return filas.slice(0, max).map(({ llave: _, ...f }) => f);
}

// ------------------------------------------------------------------ recintos

/**
 * Capturas del visor 3D de la tienda, por recinto (el API todavía no da una miniatura de cada recinto). Solo recintos
 * con plano activo; cada una es la de SU plano.
 */
const CAPTURAS_3D = new Set([
  'arena-cdmx',
  'auditorio-metropolitano-puebla',
  'arena-monterrey',
  'auditorio-gnp-seguros-puebla',
  'teatro-degollado',
]);

/** Recintos de muestra: cada uno tiene la captura 3D de su plano y su dibujo en 2D. */
const CAPTURAS_DE_MUESTRA = new Set(
  (
    'volcanes cantera talavera fuertes obsidiana cumbre jacaranda lumbre agave aurora explanada ' +
    'cordillera cerro norte acueducto arcos ceiba henequen bajio estadiobajio frontera pacifico marea ' +
    'coral copal verde carpa'
  )
    .split(' ')
    .map((r) => `muestra-${r}`)
);

/** Las imágenes del plano de un recinto: la primera es la vista 3D; los de muestra traen además su plano. */
function capturasDe(slug: string): string[] {
  if (CAPTURAS_3D.has(slug)) return [slug];
  return CAPTURAS_DE_MUESTRA.has(slug) ? [slug, `${slug}-plano`] : [];
}

/** Dentro de una misma lista no se repite imagen: cada plano lleva su propio turno (maqueta). */
export function turnosDeRecintos(lista: { slug: string }[]): number[] {
  const van = new Map<string, number>();
  return lista.map(({ slug }) => {
    const clave = capturasDe(slug)[0] ?? slug;
    const turno = van.get(clave) ?? 0;
    van.set(clave, turno + 1);
    return turno;
  });
}

/**
 * La imagen de un recinto: su render, la captura de su visor 3D o su foto. `null` = no hay nada que enseñar (no se
 * pinta una tarjeta vacía ni el render de otro recinto).
 */
export function imagenRecinto(
  r: { slug: string; name: string; image?: string | null; render?: string | null },
  turno = 0
): { imagen: string; tresD: boolean } | null {
  if (r.render) return { imagen: r.render, tresD: true };
  const capturas = capturasDe(r.slug);
  if (capturas.length) {
    return { imagen: `/tienda/grande/3d/${capturas[turno % capturas.length]}.webp`, tresD: true };
  }
  return r.image?.trim() ? { imagen: r.image.trim(), tresD: false } : null;
}

/**
 * La descripción sin la frase o el renglón que empieza con «Foto:». La tienda «en grande» enseña la captura del plano y
 * no esa foto, y su crédito completo está en /creditos. Solo se filtra al pintar: los datos no se tocan.
 */
export function sinCreditoDeFoto(texto: string | null | undefined): string {
  return (texto ?? '')
    .split(/\r?\n/)
    .map((renglon) =>
      renglon
        .replace(/^\s*foto:.*$/i, '')
        .replace(/([.!?]\s+)Foto:.*$/, '$1')
        .trim()
    )
    .filter(Boolean)
    .join('\n');
}

export function fotoDeArtista(a: { image?: string | null; artwork?: ArteLite | null }): Foto {
  if (tieneArte(a.artwork) && a.artwork.kind !== 'tipografia') {
    return { tipo: 'arte', arte: a.artwork };
  }
  const src = a.image?.trim();
  return src ? { tipo: 'legado', src } : { tipo: 'ninguna' };
}
