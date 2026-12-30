// Tipos del Inicio de la tienda. Lo que llega de la API (cartelera, `artwork`, membresías) y lo que arma
// `datos.ts` para que los componentes solo pinten. Contrato del arte: docs/ARTE-DEL-EVENTO.md.

export type NombreVariante = 'icon' | 'card' | 'poster' | 'phone' | 'tablet' | 'web' | 'banner';

/** Una imagen del arte en sus tres formatos y los anchos menores que se pueden pedir con `?w=`. */
export type ArchivosArte = {
  name: string;
  width: number;
  height: number;
  /** Dónde cayó el punto focal DENTRO de esta imagen (0 a 1). */
  focal?: { x: number; y: number };
  jpg: string;
  webp: string;
  avif: string;
  widths: number[];
};

export type VarianteArte = {
  ratio: string;
  mode: 'recorte' | 'compuesto';
  clean: ArchivosArte;
  titled?: ArchivosArte;
};

/** Forma corta de `artwork` (cartelera). La completa solo suma `source` y `analysis`. */
export type ArteLite = {
  version: 1;
  id: string;
  updatedAt?: string;
  /** Matiz del tema del evento (0 a 359); 38 = dorado de la marca si el arte no trae color. */
  eventHue: number;
  kind?: string;
  /** Texto listo para mostrar; vacío si la licencia no lo exige. */
  credit?: string;
  focal?: { x: number; y: number };
  palette?: { dominant?: string; accent?: string; dark?: string; hue?: number };
  icon?: string;
  hasText?: boolean;
  /** La foto sirve para la portada principal y los anuncios. */
  aptaPortada?: boolean;
  /** Se le reconoce la cara a alguien: nunca en la portada ni en anuncios. */
  personaReconocible?: boolean;
  variants: Partial<Record<NombreVariante, VarianteArte>>;
  urlTemplate?: string;
};

export type OfertaInicio = {
  id?: string;
  name?: string | null;
  zone?: string | null;
  allInPrice?: number | null;
  basePrice?: number | string | null;
  remainingQuantity?: number | null;
  isAvailable?: boolean | null;
};

/** Un evento como lo manda `GET /discovery/events`. */
export type EventoInicio = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  /** Zona IANA del evento (`America/Cancun`): su hora se lee ahí, no en la del navegador. */
  timezone?: string | null;
  status?: string;
  category?: string | null;
  genre?: string | null;
  currency?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  minPrice?: number | string | null;
  minPriceAllIn?: number | null;
  venue?: { name: string; city: string; slug?: string; timezone?: string | null } | null;
  offers?: OfertaInicio[];
  offerCount?: number;
  series?: { id: string; name?: string; dateCount?: number; venueCount?: number } | null;
  dateCount?: number;
  dateMark?: string | null;
  artwork?: ArteLite | null;
};

export type PlanMembresia = {
  id?: string;
  name: string;
  tier?: string | null;
  description?: string | null;
  price?: number | string | null;
  currency?: string | null;
  billingPeriod?: string | null;
  soldOut?: boolean;
  benefits?: { name: string; description?: string | null }[];
};

export type Faceta = {
  cities: { name: string; count: number }[];
  categories: { key: string; count: number }[];
};

// ------------------------------------------------------------------ lo que pintan los componentes

/** De dónde sale la foto de un evento, en orden de preferencia. */
export type Foto =
  | { tipo: 'arte'; arte: ArteLite }
  | { tipo: 'legado'; src: string }
  | { tipo: 'ninguna' };

export type Tono = { h: number; k: number };

export type EstadoVenta = { tipo: 'agotado' | 'ultimos' | 'preventa' | 'nueva'; etiqueta: string };

export type Cartel = {
  id: string;
  slug: string;
  href: string;
  titulo: string;
  /** Vacía cuando el título ya dice la categoría («Comedia» en «Comedia Abierta»): no se repite. */
  categoria: string;
  claveCategoria: string;
  fecha: {
    chip: string;
    /** Mes corto: «feb». */
    mes: string;
    hora: string;
    esHoy: boolean;
    dia: string;
    iso: string;
    /** Zona IANA en la que se leyeron el día y la hora (`America/Mexico_City` si el evento no trae otra). */
    zona: string;
  };
  lugar: string;
  precio: number | null;
  moneda: string;
  estado: EstadoVenta | null;
  agotado: boolean;
  tono: Tono;
  foto: Foto;
  fechas: number;
};

export type TituloPartido = {
  primero: string;
  grande: string;
  sub: string;
  largo: 'normal' | 'largo' | 'enorme';
};

export type Disponibilidad =
  | { tipo: 'ok'; restante: number }
  | { tipo: 'pocos'; restante: number }
  | { tipo: 'agotado' }
  | null;

export type Destacado = {
  id: string;
  slug: string;
  href: string;
  hrefRecinto: string | null;
  titulo: TituloPartido;
  tituloCompleto: string;
  /** Vacía cuando el título ya dice la categoría: no se repite en el chip. */
  categoria: string;
  fecha: {
    diaSem: string;
    dia: string;
    mes: string;
    anio: string;
    hora: string;
    largo: string;
    en: string | null;
    /** Zona IANA en la que se leyeron el día y la hora. */
    zona: string;
  };
  lugar: string;
  precio: number | null;
  moneda: string;
  disponibilidad: Disponibilidad;
  agotado: boolean;
  tono: Tono;
  foto: Foto;
  /** Punto focal de la foto del escritorio (variante `web`) y del teléfono (`phone`). */
  focoWeb: { x: number; y: number };
  focoPhone: { x: number; y: number };
  ajuste: { dx: number; dy: number; dyp: number };
  credito: string;
  alt: string;
};

export type ZonaRecinto = {
  nombre: string;
  libres: number | null;
  precio: number;
  /** Posición 0 (la más cara) a n-1: define el color de la rampa del matiz del evento. */
  rango: number;
};

export type BandaRecinto = {
  evento: Cartel;
  recinto: string;
  zonas: ZonaRecinto[];
  /** Lugares libres de todo el recinto (todas las zonas, no solo las que se muestran); null si no se sabe. */
  libres: number | null;
  hue: number;
};

export type FilaProxima = Cartel & {
  dia: string;
  mes: string;
  diaSem: string;
  hora: string;
  lugarLargo: string;
};

export type TeselaCategoria = {
  clave: string;
  etiqueta: string;
  href: string;
  cuenta: number;
  tono: Tono;
  foto: Foto;
  alt: string;
};

export type Membresia = {
  titulo: string;
  /** Nivel del plan más barato («Black»); `null` si el plan no lo trae. */
  tier: string | null;
  texto: string;
  precioDesde: { monto: number; moneda: string; periodo: string } | null;
  planes: number;
};

export type DiaSemana = { clave: string; etiqueta: string; cuenta: number };

export type InicioDatos = {
  estado: 'ok' | 'vacio' | 'error';
  ahoraIso: string;
  ciudad: string | null;
  consulta: string | null;
  ciudades: { nombre: string; cuenta: number }[];
  navCategorias: { clave: string; etiqueta: string; href: string }[];
  hayMembresias: boolean;
  destacados: Destacado[];
  semana: { modo: 'semana' | 'proximos'; eventos: Cartel[]; dias: DiaSemana[]; total: number };
  recinto: BandaRecinto | null;
  proximos: { kicker: string; nota: string; filas: FilaProxima[]; total: number } | null;
  categorias: TeselaCategoria[];
  membresia: Membresia | null;
  resultados: { titulo: string; eventos: Cartel[] } | null;
  /** Toda la cartelera vigente, un cartel por evento, en el orden de la API (la más próxima primero). */
  cartelera: Cartel[];
};
