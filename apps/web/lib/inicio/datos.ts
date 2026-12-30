// Del JSON de la API a lo que pinta el Inicio. Todo es función pura de (eventos, facetas, planes, ahora): se prueba sin
// red ni navegador. Lo que la API no da se omite; nada se inventa.

import { onePerEvent } from '../event-dates.ts';
import { zonaDelEvento } from '../tienda/zona.ts';
import { totalesRecinto } from '../tienda/ficha.ts';
import { zoneFamily } from '../zone-family.ts';
import { ajusteHeroe, archivosDe, focoDe, tonoDe } from './arte.ts';
import { claveDia, cuandoEs, diasEntre, etiquetaDia, partesFecha } from './fechas.ts';
import {
  ETIQUETA_CATEGORIA,
  ETIQUETA_CATEGORIA_UNA,
  ORDEN_CATEGORIAS,
  textos,
  type Textos,
} from './textos.ts';
import type {
  ArteLite,
  BandaRecinto,
  Cartel,
  Destacado,
  Disponibilidad,
  DiaSemana,
  EstadoVenta,
  EventoInicio,
  Faceta,
  FilaProxima,
  Foto,
  InicioDatos,
  Membresia,
  OfertaInicio,
  PlanMembresia,
  TeselaCategoria,
  TituloPartido,
  ZonaRecinto,
} from './tipos.ts';

const HORA = 3_600_000;
export const MAX_DESTACADOS = 5;
export const MAX_SEMANA = 8;
export const MAX_PROXIMOS = 6;
export const MAX_CATEGORIAS = 6;

const plegar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// ------------------------------------------------------------------ piezas sueltas

const SEPARADORES = [' · ', ' — ', ' – ', ' | ', ': ', ' - '];

/**
 * «Daniel Boaventura · En Casa Tour» → nombre pequeño «Daniel», apellido gigante «Boaventura» y subtítulo
 * «En Casa Tour». Los títulos que no son un nombre (muchas palabras, o que terminan en año) van enteros en grande,
 * en una escala que baja con el largo para que nunca se corte.
 */
export function partirTitulo(titulo: string): TituloPartido {
  const limpio = titulo.replace(/\s+/g, ' ').trim();
  let principal = limpio;
  let sub = '';
  for (const s of SEPARADORES) {
    const i = limpio.indexOf(s);
    if (i >= 3) {
      principal = limpio.slice(0, i).trim();
      sub = limpio.slice(i + s.length).trim();
      break;
    }
  }
  const palabras = principal.split(' ').filter(Boolean);
  let primero = '';
  let grande = principal;
  if (palabras.length >= 2 && palabras.length <= 4) {
    const ultima = palabras[palabras.length - 1]!;
    const numerica = /^[\d.,°º]+$/.test(ultima);
    if (!numerica && ultima.length >= 3 && ultima.length <= 14) {
      primero = palabras.slice(0, -1).join(' ');
      grande = ultima;
    } else {
      const dos = palabras.slice(-2).join(' ');
      if (dos.length <= 16) {
        primero = palabras.slice(0, -2).join(' ');
        grande = dos;
      }
    }
  }
  const n = grande.length;
  const largo = n <= 12 ? 'normal' : n <= 24 ? 'largo' : 'enorme';
  return { primero, grande, sub, largo };
}

export function etiquetaCategoria(ev: Pick<EventoInicio, 'category' | 'genre'>): string {
  const base = ETIQUETA_CATEGORIA_UNA[ev.category ?? ''] ?? ETIQUETA_CATEGORIA_UNA.OTHER!;
  const genero = ev.genre?.trim();
  return genero ? `${base} · ${genero}` : base;
}

/** La etiqueta de categoría para mostrar; vacía cuando el título ya la dice, para no repetirla. */
function categoriaVisible(ev: Pick<EventoInicio, 'category' | 'genre' | 'title'>): string {
  const etiqueta = etiquetaCategoria(ev);
  return categoriaEnTitulo(etiqueta, ev.title) ? '' : etiqueta;
}

/**
 * `true` si la categoría ya se lee en el título («Comedia» en «Comedia Abierta», «Festival» en «Festival de Verano»):
 * entonces no se repite en un chip ni en la línea de arriba. Solo cuenta la categoría, no el género que va después del « · ».
 */
export function categoriaEnTitulo(categoria: string, titulo: string): boolean {
  const palabras = (s: string) =>
    plegar(s)
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const enTitulo = palabras(titulo);
  const principal = categoria.split(' · ')[0] ?? categoria;
  return palabras(principal).some(
    (c) =>
      c.length >= 4 && enTitulo.some((w) => w.startsWith(c) || (w.length >= 5 && c.startsWith(w)))
  );
}

/** Suma de lugares de las ofertas vigentes; `null` en `restante` si la API no los cuenta todos. */
export function disponibilidadDe(offers?: OfertaInicio[] | null): Disponibilidad {
  if (!offers || offers.length === 0) return null;
  const vivas = offers.filter((o) => o.isAvailable !== false);
  const conocido = vivas.every((o) => typeof o.remainingQuantity === 'number');
  const restante = conocido ? vivas.reduce((s, o) => s + (o.remainingQuantity ?? 0), 0) : null;
  if (vivas.length === 0 || restante === 0) return { tipo: 'agotado' };
  if (restante === null) return null;
  return restante <= 100 ? { tipo: 'pocos', restante } : { tipo: 'ok', restante };
}

export function precioDe(ev: Pick<EventoInicio, 'minPriceAllIn' | 'minPrice'>): number | null {
  const v = Number(ev.minPriceAllIn ?? ev.minPrice);
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function tieneArte(arte: ArteLite | null | undefined): arte is ArteLite {
  return Boolean(arte && arte.variants && Object.keys(arte.variants).length > 0);
}

export function fotoDe(ev: Pick<EventoInicio, 'artwork' | 'image' | 'bannerImage'>): Foto {
  if (tieneArte(ev.artwork)) return { tipo: 'arte', arte: ev.artwork };
  const legado = ev.bannerImage?.trim() || ev.image?.trim();
  return legado ? { tipo: 'legado', src: legado } : { tipo: 'ninguna' };
}

function lugarDe(ev: EventoInicio, sep = ' · '): string {
  const nombre = ev.venue?.name?.trim() ?? '';
  const ciudad = ev.venue?.city?.trim() ?? '';
  const repetida = nombre && ciudad && plegar(nombre).includes(plegar(ciudad));
  return [nombre, repetida ? '' : ciudad].filter(Boolean).join(sep);
}

function estadoDe(ev: EventoInicio, disp: Disponibilidad, t: Textos): EstadoVenta | null {
  if (disp?.tipo === 'agotado') return { tipo: 'agotado', etiqueta: t.agotado };
  if (disp?.tipo === 'pocos') {
    return {
      tipo: 'ultimos',
      etiqueta: disp.restante <= 20 ? t.ultimos : `${t.ultimosPrefijo} ${disp.restante}`,
    };
  }
  const marca = ev.dateMark?.trim();
  return marca ? { tipo: 'nueva', etiqueta: marca } : null;
}

// ------------------------------------------------------------------ vistas de un evento

export function cartelDe(ev: EventoInicio, ahora: Date, t: Textos = textos()): Cartel {
  const zona = zonaDelEvento(ev);
  const p = partesFecha(ev.startsAt, zona);
  const esHoy = p.clave === claveDia(ahora);
  const disp = disponibilidadDe(ev.offers);
  return {
    id: ev.id,
    slug: ev.slug,
    href: `/events/${ev.slug}`,
    titulo: ev.title,
    categoria: categoriaVisible(ev),
    claveCategoria: ev.category ?? 'OTHER',
    fecha: {
      chip: esHoy ? t.hoy : `${p.diaSem} ${p.dia}`,
      mes: p.mes,
      hora: p.hora,
      esHoy,
      dia: p.clave,
      iso: ev.startsAt,
      zona,
    },
    lugar: lugarDe(ev),
    precio: disp?.tipo === 'agotado' ? null : precioDe(ev),
    moneda: ev.currency || 'MXN',
    estado: estadoDe(ev, disp, t),
    agotado: disp?.tipo === 'agotado',
    tono: tonoDe(ev.artwork),
    foto: fotoDe(ev),
    fechas: ev.dateCount && ev.dateCount > 1 ? ev.dateCount : 0,
  };
}

export function destacadoDe(ev: EventoInicio, ahora: Date, t: Textos = textos()): Destacado {
  const zona = zonaDelEvento(ev);
  const p = partesFecha(ev.startsAt, zona);
  const disp = disponibilidadDe(ev.offers);
  const arte = tieneArte(ev.artwork) ? ev.artwork : null;
  const web = archivosDe(arte, 'web');
  const phone = archivosDe(arte, 'phone');
  const focoWeb = focoDe(web, arte);
  const focoPhone = focoDe(phone, arte);
  const en = cuandoEs(
    ev.startsAt,
    ahora,
    {
      hoy: t.hoy,
      enDias: t.enDias,
      enSemanas: t.enSemanas,
    },
    zona
  );
  const agotado = disp?.tipo === 'agotado';
  return {
    id: ev.id,
    slug: ev.slug,
    href: agotado ? `/events/${ev.slug}` : `/events/${ev.slug}?comprar=1`,
    hrefRecinto: ev.venue?.name && !agotado ? `/events/${ev.slug}#zonas-title` : null,
    titulo: partirTitulo(ev.title),
    tituloCompleto: ev.title,
    categoria: categoriaVisible(ev),
    fecha: {
      diaSem: p.diaSem,
      dia: p.dia,
      mes: p.mes,
      anio: p.anio,
      hora: p.hora,
      largo: `${p.diaSem} ${p.dia} ${p.mes} · ${p.hora}\u00A0h`,
      en,
      zona,
    },
    lugar: lugarDe(ev),
    precio: agotado ? null : precioDe(ev),
    moneda: ev.currency || 'MXN',
    disponibilidad: disp,
    agotado,
    tono: tonoDe(ev.artwork),
    foto: fotoDe(ev),
    focoWeb,
    focoPhone,
    ajuste: ajusteHeroe(focoWeb, focoPhone),
    credito: arte?.credit?.trim() ?? '',
    alt: '',
  };
}

// ------------------------------------------------------------------ selección

export function vigentes(eventos: EventoInicio[], ahora: Date): EventoInicio[] {
  const desde = ahora.getTime() - 3 * HORA;
  return eventos
    .filter((e) => {
      const t = new Date(e.startsAt).getTime();
      return Number.isFinite(t) && t >= desde && e.status !== 'CANCELLED';
    })
    .sort(
      (a, b) =>
        new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() ||
        // A la misma hora, primero el que trae más zonas a la venta (el más completo).
        (b.offers?.length ?? 0) - (a.offers?.length ?? 0)
    );
}

const estaAgotado = (e: EventoInicio) => disponibilidadDe(e.offers)?.tipo === 'agotado';

/**
 * Hasta 5 destacados: los próximos con boletos; primero los que traen arte (el héroe es una foto grande), luego los
 * que solo traen la imagen de siempre. Un mismo título no se repite. Si todo está agotado, se enseña lo agotado.
 */
export function elegirDestacados(eventos: EventoInicio[], max = MAX_DESTACADOS): EventoInicio[] {
  const libres = eventos.filter((e) => !estaAgotado(e));
  const base = libres.length > 0 ? libres : eventos;
  const vistos = new Set<string>();
  const unicos = base.filter((e) => {
    const k = plegar(e.title);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
  const conArte = unicos.filter((e) => tieneArte(e.artwork));
  const conFoto = unicos.filter((e) => !tieneArte(e.artwork) && (e.bannerImage || e.image));
  const resto = unicos.filter((e) => !tieneArte(e.artwork) && !e.bannerImage && !e.image);
  const orden = [...conArte.slice(0, max)];
  for (const e of [...conFoto, ...resto]) {
    if (orden.length >= Math.max(3, Math.min(max, conArte.length))) break;
    orden.push(e);
  }
  return orden.slice(0, max);
}

/** Zonas (familias de secciones) de un evento con su precio final más bajo y sus lugares libres. */
export function zonasDe(ev: EventoInicio): ZonaRecinto[] {
  const familias = new Map<string, { precio: number; libres: number; conocido: boolean }>();
  for (const o of ev.offers ?? []) {
    if (o.isAvailable === false) continue;
    const nombre = (o.name || o.zone || '').trim();
    const precio = Number(o.allInPrice ?? o.basePrice);
    if (!nombre || !Number.isFinite(precio) || precio <= 0) continue;
    const { family } = zoneFamily(nombre);
    const f = familias.get(family) ?? { precio: Infinity, libres: 0, conocido: true };
    f.precio = Math.min(f.precio, precio);
    if (typeof o.remainingQuantity === 'number') f.libres += o.remainingQuantity;
    else f.conocido = false;
    familias.set(family, f);
  }
  const lista = [...familias.entries()]
    .map(([nombre, f]) => ({ nombre, precio: f.precio, libres: f.conocido ? f.libres : null }))
    .sort((a, b) => b.precio - a.precio);
  let elegidas = lista;
  if (lista.length > 4) {
    const n = lista.length;
    const idx = [...new Set([0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1])];
    elegidas = idx.map((i) => lista[i]!);
  }
  return elegidas.map((z, rango) => ({ ...z, rango }));
}

function bandaRecinto(candidatos: EventoInicio[], ahora: Date, t: Textos): BandaRecinto | null {
  for (const ev of candidatos) {
    if (estaAgotado(ev) || !ev.venue?.name) continue;
    const zonas = zonasDe(ev);
    if (zonas.length < 2) continue;
    const cartel = cartelDe(ev, ahora, t);
    // Los libres son los de TODO el recinto, con la misma cuenta que la ficha; las zonas de la banda son solo cuatro.
    const libres = totalesRecinto(ev.offers ?? [])?.libres ?? null;
    return { evento: cartel, recinto: ev.venue.name, zonas, libres, hue: cartel.tono.h };
  }
  return null;
}

function semanaDe(lista: EventoInicio[], ahora: Date, t: Textos) {
  const hoy = claveDia(ahora);
  const enSemana = lista.filter((e) => {
    const d = diasEntre(hoy, claveDia(e.startsAt, zonaDelEvento(e)));
    return d >= 0 && d <= 7;
  });
  const modo = enSemana.length > 0 ? 'semana' : 'proximos';
  const total = modo === 'semana' ? enSemana.length : lista.length;
  const elegidos = (modo === 'semana' ? enSemana : lista).slice(0, MAX_SEMANA);
  const eventos = elegidos.map((e) => cartelDe(e, ahora, t));
  const porDia = new Map<string, DiaSemana>();
  for (const c of eventos) {
    const d = porDia.get(c.fecha.dia) ?? {
      clave: c.fecha.dia,
      etiqueta: c.fecha.esHoy ? t.hoy : etiquetaDia(c.fecha.iso, c.fecha.zona),
      cuenta: 0,
    };
    d.cuenta += 1;
    porDia.set(c.fecha.dia, d);
  }
  const dias = [...porDia.values()];
  const maxDias = modo === 'semana' ? 7 : 5;
  return {
    modo: modo as 'semana' | 'proximos',
    eventos,
    dias: dias.length >= 2 && dias.length <= maxDias ? dias : [],
    total,
  };
}

function listaDeCiudades(ciudades: string[]): string {
  const unicas = [...new Set(ciudades.filter(Boolean))].slice(0, 3);
  if (unicas.length <= 1) return unicas[0] ?? '';
  return `${unicas.slice(0, -1).join(', ')} y ${unicas[unicas.length - 1]}`;
}

function proximosDe(resto: EventoInicio[], ahora: Date, t: Textos): InicioDatos['proximos'] {
  if (resto.length === 0) return null;
  const mostrados = resto.slice(0, MAX_PROXIMOS);
  const filas: FilaProxima[] = mostrados.map((e) => {
    const p = partesFecha(e.startsAt, zonaDelEvento(e));
    const c = cartelDe(e, ahora, t);
    return {
      ...c,
      dia: p.dia.padStart(2, '0'),
      mes: p.mes.toLocaleUpperCase('es-MX'),
      diaSem: p.diaSem,
      hora: p.hora,
      lugarLargo: c.lugar,
    };
  });
  const meses = new Set(mostrados.map((e) => partesFecha(e.startsAt, zonaDelEvento(e)).mesLargo));
  const kicker = meses.size === 1 ? [...meses][0]! : t.proximosMeses;
  const nota = t.paraApartar(
    filas.length,
    listaDeCiudades(mostrados.map((e) => e.venue?.city?.trim() ?? ''))
  );
  return { kicker, nota, filas, total: resto.length };
}

function ordenCategorias(claves: string[], cuenta: (k: string) => number): string[] {
  const conocidas = ORDEN_CATEGORIAS.filter((k) => claves.includes(k));
  const otras = claves
    .filter((k) => !ORDEN_CATEGORIAS.includes(k))
    .sort((a, b) => cuenta(b) - cuenta(a) || a.localeCompare(b));
  return [...conocidas, ...otras];
}

function categoriasDe(lista: EventoInicio[], ahora: Date, t: Textos): TeselaCategoria[] {
  const grupos = new Map<string, EventoInicio[]>();
  for (const e of lista) {
    const k = e.category || 'OTHER';
    grupos.set(k, [...(grupos.get(k) ?? []), e]);
  }
  const claves = ordenCategorias([...grupos.keys()], (k) => grupos.get(k)?.length ?? 0).slice(
    0,
    MAX_CATEGORIAS
  );
  return claves.map((clave) => {
    const evs = grupos.get(clave)!;
    const rep =
      evs.find((e) => tieneArte(e.artwork)) ?? evs.find((e) => e.bannerImage || e.image) ?? evs[0]!;
    const c = cartelDe(rep, ahora, t);
    return {
      clave,
      etiqueta: ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER!,
      href: `/categoria/${encodeURIComponent(clave)}`,
      cuenta: evs.length,
      tono: c.tono,
      foto: c.foto,
      alt: '',
    };
  });
}

function periodoDe(p?: string | null, t?: Textos): string {
  const x = (p ?? '').toUpperCase();
  if (x === 'MONTHLY') return t?.alMes ?? '';
  if (x === 'YEARLY' || x === 'ANNUAL') return t?.alAnio ?? '';
  return '';
}

export function membresiaDe(
  planes: PlanMembresia[] | null,
  t: Textos = textos()
): Membresia | null {
  const lista = (planes ?? []).filter((p) => p && p.name);
  if (lista.length === 0) return null;
  const conPrecio = lista
    .map((p) => ({ p, precio: Number(p.price) }))
    .filter((x) => Number.isFinite(x.precio) && x.precio > 0)
    .sort((a, b) => a.precio - b.precio);
  const base = conPrecio[0]?.p ?? lista[0]!;
  const tier = base.tier?.trim();
  const titulo = tier ? t.membresiaTitulo(tier) : base.name;
  const beneficios = (base.benefits ?? [])
    .map((b) => b.name?.trim())
    .filter((x): x is string => Boolean(x))
    .slice(0, 3);
  const texto =
    base.description?.trim() || (beneficios.length > 0 ? `${beneficios.join(' · ')}.` : '');
  const mejor = conPrecio[0];
  return {
    titulo,
    tier: tier || null,
    texto,
    precioDesde: mejor
      ? {
          monto: mejor.precio,
          moneda: mejor.p.currency || 'MXN',
          periodo: periodoDe(mejor.p.billingPeriod, t),
        }
      : null,
    planes: lista.length,
  };
}

// ------------------------------------------------------------------ todo junto

export type EntradaInicio = {
  /** `null` si la cartelera no respondió. */
  eventos: EventoInicio[] | null;
  /** Resultados de `?q=`; `null` si no se buscó o falló. */
  busqueda?: EventoInicio[] | null;
  facetas: Faceta | null;
  /** `null` si la consulta falló; `[]` si no hay planes. */
  planes: PlanMembresia[] | null;
  ciudad: string | null;
  consulta: string | null;
  ahora: Date;
};

/** Lo que necesitan el encabezado y el pie en las pantallas que no son el Inicio: ciudades, menú y si hay membresías. */
export type MarcoDatos = {
  ciudades: { nombre: string; cuenta: number }[];
  navCategorias: { clave: string; etiqueta: string; href: string }[];
  hayMembresias: boolean;
};

/** El mismo menú del Inicio, sacado solo de las facetas de la API (sin traer la cartelera). */
export function armarMarco(entrada: {
  facetas: Faceta | null;
  planes: PlanMembresia[] | null;
}): MarcoDatos {
  const ciudades = (entrada.facetas?.cities ?? [])
    .filter((c) => c.name)
    .map((c) => ({ nombre: c.name, cuenta: c.count }));
  const claves = (entrada.facetas?.categories ?? []).filter((c) => c.count > 0).map((c) => c.key);
  const cuentaDe = (k: string) => entrada.facetas?.categories.find((c) => c.key === k)?.count ?? 0;
  const navCategorias = ordenCategorias(claves, cuentaDe)
    .slice(0, 7)
    .map((clave) => ({
      clave,
      etiqueta: ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER!,
      href: `/categoria/${encodeURIComponent(clave)}`,
    }));
  return {
    ciudades,
    navCategorias,
    hayMembresias: Boolean(entrada.planes && entrada.planes.length > 0),
  };
}

export function armarInicio(entrada: EntradaInicio): InicioDatos {
  const t = textos();
  const { ahora, ciudad, consulta } = entrada;
  const base = {
    ahoraIso: ahora.toISOString(),
    ciudad,
    consulta,
    hayMembresias: false,
  };
  const vacio: Omit<InicioDatos, 'estado'> = {
    ...base,
    ciudades: [],
    navCategorias: [],
    destacados: [],
    semana: { modo: 'proximos', eventos: [], dias: [], total: 0 },
    recinto: null,
    proximos: null,
    categorias: [],
    membresia: null,
    resultados: null,
    cartelera: [],
  };

  const ciudades = (entrada.facetas?.cities ?? [])
    .filter((c) => c.name)
    .map((c) => ({ nombre: c.name, cuenta: c.count }));
  const membresia =
    entrada.planes && entrada.planes.length > 0 ? membresiaDe(entrada.planes, t) : null;

  if (entrada.eventos === null) {
    return { ...vacio, estado: 'error', ciudades, hayMembresias: membresia !== null };
  }

  const lista = onePerEvent(vigentes(entrada.eventos, ahora));

  // Menú: categorías con eventos en toda la cartelera (facetas); si faltan, las de esta lista.
  const clavesFaceta = (entrada.facetas?.categories ?? [])
    .filter((c) => c.count > 0)
    .map((c) => c.key);
  const claves =
    clavesFaceta.length > 0 ? clavesFaceta : [...new Set(lista.map((e) => e.category || 'OTHER'))];
  const cuentaDe = (k: string) =>
    entrada.facetas?.categories.find((c) => c.key === k)?.count ??
    lista.filter((e) => e.category === k).length;
  const navCategorias = ordenCategorias(claves, cuentaDe)
    .slice(0, 7)
    .map((clave) => ({
      clave,
      etiqueta: ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER!,
      href: `/categoria/${encodeURIComponent(clave)}`,
    }));

  if (consulta) {
    const encontrados = onePerEvent(vigentes(entrada.busqueda ?? [], ahora));
    return {
      ...vacio,
      estado: entrada.busqueda === null ? 'error' : encontrados.length > 0 ? 'ok' : 'vacio',
      ciudades,
      navCategorias,
      hayMembresias: membresia !== null,
      membresia,
      resultados: {
        titulo: t.resultadosPara(consulta, ciudad),
        eventos: encontrados.map((e) => cartelDe(e, ahora, t)),
      },
    };
  }

  if (lista.length === 0) {
    return {
      ...vacio,
      estado: 'vacio',
      ciudades,
      navCategorias,
      hayMembresias: membresia !== null,
      membresia,
    };
  }

  const destacadosEv = elegirDestacados(lista);
  const semana = semanaDe(lista, ahora, t);
  const idsSemana = new Set(semana.eventos.map((c) => c.id));
  const resto = lista.filter((e) => !idsSemana.has(e.id));
  const candidatosRecinto = [...destacadosEv, ...lista];
  const categorias = categoriasDe(lista, ahora, t);

  return {
    ...base,
    estado: 'ok',
    ciudades,
    navCategorias,
    hayMembresias: membresia !== null,
    destacados: destacadosEv.map((e) => destacadoDe(e, ahora, t)),
    semana,
    recinto: bandaRecinto(candidatosRecinto, ahora, t),
    proximos: proximosDe(resto, ahora, t),
    // Un mosaico de una sola categoría no explora nada: se omite.
    categorias: categorias.length >= 2 ? categorias : [],
    membresia,
    resultados: null,
    cartelera: lista.map((e) => cartelDe(e, ahora, t)),
  };
}
