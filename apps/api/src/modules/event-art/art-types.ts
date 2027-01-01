/**
 * Arte de un evento o de un artista: de dónde salió la imagen, dónde está lo importante (punto focal), sus
 * colores y el juego de recortes para cada pantalla. Es el contrato que leen la tienda, el panel y las apps
 * (`docs/ARTE-DEL-EVENTO.md`). Se guarda en `Event.artwork` y `Artist.artwork` (JSON aditivo).
 */

/** Cuadro normalizado: todo va de 0 a 1 sobre la imagen original, sin importar su tamaño. */
export type Box = { x: number; y: number; w: number; h: number };

export type ArtSourceKind =
  /** Cartel o foto que subió el promotor: manda sobre todo lo demás. */
  | 'promotor'
  /** Foto con licencia abierta de Wikimedia Commons. */
  | 'commons'
  /** Foto de perfil oficial en un servicio de música. */
  | 'deezer'
  /** Portada de disco en Apple Music. */
  | 'itunes'
  /** Render 3D del recinto (sin foto de nadie). */
  | 'recinto'
  /** Nada que mostrar: fondo de la marca con la tipografía del evento. */
  | 'tipografia';

/**
 * Con qué permiso se usa la imagen:
 *  - abierta: licencia abierta verificada (Commons); se muestra el crédito que pida la licencia.
 *  - propia: la subió el promotor (él responde por los derechos).
 *  - promotor-confirma: viene de una fuente sin licencia abierta (Deezer, Apple Music) y el promotor confirmó
 *    que tiene permiso al elegirla.
 *  - ninguna: no hay foto de nadie (fondo de la marca con la tipografía).
 */
export type ArtPermission = 'abierta' | 'propia' | 'promotor-confirma' | 'ninguna';

export type ArtConfidence = 'subida' | 'exacta' | 'alta' | 'duda' | 'ninguna';

export type ArtSourceInfo = {
  kind: ArtSourceKind;
  /** «Foto de Wikimedia Commons», «Perfil oficial en Deezer»… */
  label: string;
  /** Nombre con el que coincidió la búsqueda («Daniel Boaventura»). */
  matchedName?: string;
  confidence: ArtConfidence;
  /** Ausente en los juegos hechos antes de esta regla: se deduce del origen (`permissionOf`). */
  permission?: ArtPermission;
  author?: string;
  license?: string;
  licenseUrl?: string;
  /** Página donde está la imagen (para verificarla). */
  pageUrl?: string;
  /** CC BY y parecidas: el crédito se muestra donde se usa. */
  attributionRequired: boolean;
  /** Texto listo para mostrar: «Foto: Naty Tôrres · CC BY 2.0». Vacío si no hace falta. */
  credit: string;
  /** Tamaño de la imagen que se descargó (no el de los recortes). */
  width: number;
  height: number;
  at: string;
  /** Solo si se eligió entre varias con permiso: cómo midió cada criterio (panel; no se publica). */
  quality?: { score: number; minSide: number; sharpness: number; noise: number; light: number };
};

/** Permiso de un juego de arte, también para los guardados antes de que existiera el campo. */
export function permissionOf(info: Pick<ArtSourceInfo, 'kind' | 'permission'>): ArtPermission {
  if (info.permission) return info.permission;
  switch (info.kind) {
    case 'commons':
      return 'abierta';
    case 'promotor':
      return 'propia';
    case 'deezer':
    case 'itunes':
      return 'promotor-confirma';
    default:
      return 'ninguna';
  }
}

export type ArtFocal = {
  /** Punto que nunca se debe cortar: la cara, o el centro del sujeto. 0 a 1. */
  x: number;
  y: number;
  face: Box | null;
  /** Cabeza de cada persona visible (solo cuando hay 2 o más): para no tapar ni cortar a nadie del grupo. */
  faces?: Box[];
  /** Hacia dónde mira el protagonista (desde quien ve la foto): se le deja aire hacia ese lado. */
  gaze?: 'left' | 'right' | 'front';
  subject: Box | null;
  /** Quién lo decidió: la IA, el algoritmo de atención o el promotor arrastrando el punto. */
  by: 'ia' | 'atencion' | 'promotor' | 'centro';
};

export type ArtPalette = {
  dominant: string;
  /** Color vivo del arte, o el dorado champaña si el arte no tiene uno que se lea. */
  accent: string;
  /** Matiz del tema del evento (0 a 359): el del color vivo del arte, o 38 (dorado de la marca) si no hay uno. */
  hue: number;
  dark: string;
  light: string;
  /** Color de texto que contrasta con `dark`. */
  text: string;
  colors: string[];
};

export const ART_ICONS = [
  'mic',
  'music',
  'guitar',
  'theater',
  'laugh',
  'ball',
  'trophy',
  'star',
  'family',
  'talk',
  'ticket',
] as const;
export type ArtIcon = (typeof ART_ICONS)[number];

export const ART_SUBJECTS = [
  'persona',
  'grupo',
  'equipo',
  'obra',
  'logo',
  'escena',
  'objeto',
  'otro',
] as const;
export type ArtSubject = (typeof ART_SUBJECTS)[number];

export type ArtAnalysis = {
  subject: ArtSubject;
  people: number;
  /** La imagen ya trae letras (portada de disco, cartel): no se le pone el título encima. */
  hasText: boolean;
  /** Caja que abarca las letras que ya trae la imagen (para no cortarlas al recortar); null si no hay. */
  textBox: Box | null;
  /** Dónde cabe texto sin tapar al sujeto. */
  freeZone: 'top' | 'bottom' | 'left' | 'right' | 'none';
  icon: ArtIcon;
  eventKind: string;
  /** false = no sirve como foto principal (captura de pantalla, logo ilegible…). */
  usable: boolean;
  by: 'ia' | 'reglas';
};

export const ART_VARIANT_NAMES = [
  'icon',
  'card',
  'poster',
  'phone',
  'tablet',
  'web',
  'banner',
] as const;
export type ArtVariantName = (typeof ART_VARIANT_NAMES)[number];

export type ArtImageFiles = {
  /** Nombre base de archivo: `poster-clean` o `poster-titled`. */
  name: string;
  /** Tamaño del archivo grande; los demás tamaños se piden con `?w=`. */
  width: number;
  height: number;
  /** Dónde cayó el punto focal dentro de ESTA imagen (0 a 1). Úsalo como `object-position` si el hueco no tiene su proporción. */
  focal: { x: number; y: number };
  /** URLs listas, a ancho completo. */
  jpg: string;
  webp: string;
  avif: string;
  /** Anchos que se pueden pedir (1x, 2x, 3x…), ya sin pasar del tamaño real de la imagen. */
  widths: number[];
};

export type ArtVariant = {
  ratio: string;
  /** recorte = la foto llena el cuadro; compuesto = foto nítida sobre su propio fondo (la foto era chica). */
  mode: 'recorte' | 'compuesto';
  clean: ArtImageFiles;
  /** Con el título, la fecha y el recinto encima. Solo en cartel, tarjeta, pantalla y web. */
  titled?: ArtImageFiles;
};

export type ArtCandidateView = {
  id: string;
  kind: ArtSourceKind;
  label: string;
  matchedName: string;
  confidence: ArtConfidence;
  previewUrl: string;
  width?: number;
  height?: number;
  author?: string;
  license?: string;
  credit: string;
  ambiguous?: boolean;
  /** `abierta`: se aplica con un toque. `sin-confirmar`: el promotor debe confirmar que tiene permiso. */
  permission: 'abierta' | 'sin-confirmar';
};

export type Artwork = {
  version: 1;
  /** Carpeta de este juego: cambia cada vez que se rehace, así la caché eterna no sirve imágenes viejas. */
  id: string;
  updatedAt: string;
  source: ArtSourceInfo;
  focal: ArtFocal;
  palette: ArtPalette;
  analysis: ArtAnalysis;
  variants: Record<ArtVariantName, ArtVariant>;
  /** La foto sirve para la portada principal de la tienda y sus anuncios. Sin dato = sin marcar. */
  aptaPortada?: boolean;
  /** Se le reconoce la cara a alguien: la tienda no la pone en portada ni en anuncios. Sin dato = sin marcar. */
  personaReconocible?: boolean;
  /** Si el rostro estaba muy oscuro y se subió la exposición (máx. ×1.2): mediana de luminosidad del rostro antes y después, y el factor. Solo del panel. */
  enhance?: { before: number; after: number; gain: number };
  /** Resumen de lo que se buscó (artista, título, categoría): si no cambia, no se vuelve a buscar ni a interpretar. */
  inputKey?: string;
  /** Plantilla de URL para cualquier ancho: `{id}/{name}.{ext}?w={w}`. */
  urlTemplate: string;
  /** Otras imágenes que se encontraron y no se aplicaron solas (nombre dudoso). */
  offered?: ArtCandidateView[];
};

/** Anchos que el servidor acepta en `?w=` (lista cerrada: nadie puede pedir 7000 variantes). */
export const ART_WIDTHS = [
  128, 192, 256, 320, 360, 384, 390, 480, 512, 640, 720, 768, 780, 960, 1024, 1080, 1170, 1200,
  1280, 1600, 1920, 2400, 2560, 3200,
] as const;
