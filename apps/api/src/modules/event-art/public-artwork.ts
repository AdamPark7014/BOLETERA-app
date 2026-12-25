/**
 * Lo que sale a la tienda, al panel público y a las apps: el contrato `artwork` (docs/ARTE-DEL-EVENTO.md).
 *
 * `Event.artwork` y `Artist.artwork` guardan más de lo que se publica (la clave de búsqueda, las
 * imágenes que se ofrecieron y no se eligieron, la caja de texto…). Toda respuesta pública pasa por aquí:
 * nunca se devuelve el JSON guardado tal cual.
 */
import {
  ART_VARIANT_NAMES,
  permissionOf,
  type ArtPermission,
  type ArtVariantName,
  type Artwork,
} from './art-types';
import { BRAND_HUE, hueOfHex } from './image-io';

export type PublicArtworkSource = {
  kind: Artwork['source']['kind'];
  label: string;
  /** Con qué permiso se usa la imagen (abierta, propia, promotor-confirma o ninguna). */
  permission: ArtPermission;
  author?: string;
  license?: string;
  licenseUrl?: string;
  pageUrl?: string;
  attributionRequired: boolean;
  /** Texto listo para mostrar donde se usa la imagen; vacío si no hace falta. */
  credit: string;
};

/** Marcas de la tienda sobre la foto. Sin dato no van: la web distingue «sin marcar» de `false`. */
export type ArtMarks = Pick<Artwork, 'aptaPortada' | 'personaReconocible'>;

export type PublicArtwork = ArtMarks & {
  version: 1;
  id: string;
  updatedAt: string;
  /** Matiz (0 a 359) del tema del evento: el del arte, o 38 (dorado) si el arte no trae color. */
  eventHue: number;
  source: PublicArtworkSource;
  focal: Artwork['focal'];
  palette: Omit<Artwork['palette'], 'colors'> & { colors: string[] };
  analysis: Pick<
    Artwork['analysis'],
    'subject' | 'people' | 'hasText' | 'freeZone' | 'icon' | 'eventKind'
  >;
  variants: Record<ArtVariantName, Artwork['variants'][ArtVariantName]>;
  urlTemplate: string;
};

export type LiteArtwork = ArtMarks & {
  version: 1;
  id: string;
  updatedAt: string;
  eventHue: number;
  /** `tipografia` = no había foto: es el fondo de la marca con el título (no un recorte de foto). */
  kind: Artwork['source']['kind'];
  credit: string;
  focal: { x: number; y: number };
  palette: { dominant: string; accent: string; dark: string; hue: number };
  icon: Artwork['analysis']['icon'];
  hasText: boolean;
  variants: Record<ArtVariantName, Artwork['variants'][ArtVariantName]>;
  urlTemplate: string;
};

function isArtwork(value: unknown): value is Artwork {
  if (!value || typeof value !== 'object') return false;
  const a = value as Partial<Artwork>;
  return (
    a.version === 1 &&
    typeof a.id === 'string' &&
    !!a.variants &&
    !!a.source &&
    !!a.focal &&
    !!a.palette &&
    ART_VARIANT_NAMES.every((n) => !!a.variants?.[n])
  );
}

export function eventHueOf(artwork: Artwork): number {
  const stored = artwork.palette.hue;
  if (Number.isFinite(stored)) return Math.round(stored) % 360;
  // Arte generado antes de que existiera el campo: se deduce del color vivo.
  return artwork.palette.accent && artwork.palette.accent !== '#A68A6B'
    ? hueOfHex(artwork.palette.accent)
    : BRAND_HUE;
}

/** Solo los booleanos guardados: nada se deduce del análisis ni de la fuente. */
function marksOf(a: Artwork): ArtMarks {
  const marks: ArtMarks = {};
  if (typeof a.aptaPortada === 'boolean') marks.aptaPortada = a.aptaPortada;
  if (typeof a.personaReconocible === 'boolean') marks.personaReconocible = a.personaReconocible;
  return marks;
}

/** Contrato completo para el detalle del evento, la orden y el boleto. `null` si no hay arte (usar el respaldo). */
export function publicArtwork(raw: unknown): PublicArtwork | null {
  if (!isArtwork(raw)) return null;
  const a = raw;
  return {
    version: 1,
    id: a.id,
    updatedAt: a.updatedAt,
    eventHue: eventHueOf(a),
    source: {
      kind: a.source.kind,
      label: a.source.label,
      permission: permissionOf(a.source),
      author: a.source.author,
      license: a.source.license,
      licenseUrl: a.source.licenseUrl,
      pageUrl: a.source.pageUrl,
      attributionRequired: a.source.attributionRequired,
      credit: a.source.attributionRequired ? a.source.credit : '',
    },
    focal: {
      x: a.focal.x,
      y: a.focal.y,
      face: a.focal.face,
      subject: a.focal.subject,
      by: a.focal.by,
    },
    palette: { ...a.palette, hue: eventHueOf(a) },
    analysis: {
      subject: a.analysis.subject,
      people: a.analysis.people,
      hasText: a.analysis.hasText,
      freeZone: a.analysis.freeZone,
      icon: a.analysis.icon,
      eventKind: a.analysis.eventKind,
    },
    variants: a.variants,
    urlTemplate: a.urlTemplate,
    ...marksOf(a),
  };
}

/** Contrato corto para listas (cartelera, búsqueda, «Mis boletos»): mismos siete tamaños, sin los datos de edición. */
export function liteArtworkOf(raw: unknown): LiteArtwork | null {
  if (!isArtwork(raw)) return null;
  const a = raw;
  return {
    version: 1,
    id: a.id,
    updatedAt: a.updatedAt,
    eventHue: eventHueOf(a),
    kind: a.source.kind,
    credit: a.source.attributionRequired ? a.source.credit : '',
    focal: { x: a.focal.x, y: a.focal.y },
    palette: {
      dominant: a.palette.dominant,
      accent: a.palette.accent,
      dark: a.palette.dark,
      hue: eventHueOf(a),
    },
    icon: a.analysis.icon,
    hasText: a.analysis.hasText,
    variants: a.variants,
    urlTemplate: a.urlTemplate,
    ...marksOf(a),
  };
}
