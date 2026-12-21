/**
 * Arma un juego de arte completo y lo guarda en disco: la imagen original, los siete formatos limpios y los
 * cuatro con título. Es independiente de la base de datos y de internet (recibe la imagen ya descargada y la
 * interpretación ya hecha), para que se pueda probar y para poder rehacerlo sin volver a buscar.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderVariant } from './art-compose';
import type { PosterInfo } from './art-copy';
import { VARIANTS, type VariantSpec } from './art-crops';
import { ART_URL_PREFIX, artDir, artUrl, newSetId, pruneSets } from './art-store';
import {
  ART_WIDTHS,
  type ArtAnalysis,
  type ArtFocal,
  type ArtImageFiles,
  type ArtPalette,
  type ArtSourceInfo,
  type ArtVariant,
  type ArtVariantName,
  type Artwork,
} from './art-types';
import { computePalette, type SourceImage } from './image-io';

export type BuildSetInput = {
  ownerId: string;
  source: SourceImage;
  sourceInfo: ArtSourceInfo;
  analysis: ArtAnalysis;
  focal: ArtFocal;
  /** Con datos del evento salen también los formatos con título; sin ellos (artistas) solo los limpios. */
  info?: PosterInfo | null;
  /** Rehacer con otra paleta ya calculada (al mover el punto focal no cambia). */
  palette?: ArtPalette;
  offered?: Artwork['offered'];
  inputKey?: string;
  dir?: string;
  now?: number;
};

function files(
  setId: string,
  spec: VariantSpec,
  kind: 'clean' | 'titled',
  width: number,
  height: number
): ArtImageFiles {
  const name = `${spec.name}-${kind}`;
  const widths = [
    ...new Set(
      spec.widths.filter((w) => w < width && (ART_WIDTHS as readonly number[]).includes(w))
    ),
  ];
  return {
    name,
    width,
    height,
    jpg: artUrl(setId, name, 'jpg'),
    webp: artUrl(setId, name, 'webp'),
    avif: artUrl(setId, name, 'avif'),
    widths,
  };
}

export async function buildArtSet(input: BuildSetInput): Promise<Artwork> {
  const dir = input.dir ?? artDir();
  const now = input.now ?? Date.now();
  const setId = newSetId(input.ownerId, now);
  const out = join(dir, setId);
  await mkdir(out, { recursive: true });
  const palette = input.palette ?? (await computePalette(input.source.buffer));
  const ctx = {
    src: input.source,
    focal: input.focal,
    palette,
    analysis: input.analysis,
  };

  // Un cartel que ya trae fecha y lugar impresos no se vuelve a escribir encima: se usa tal cual.
  const printedPoster = input.sourceInfo.kind === 'promotor' && input.analysis.hasText;
  const variants = {} as Record<ArtVariantName, ArtVariant>;
  try {
    for (const spec of VARIANTS) {
      const clean = await renderVariant(ctx, spec, 'clean', input.info ?? undefined);
      await writeFile(join(out, `${spec.name}-clean.jpg`), clean.jpeg);
      const entry: ArtVariant = {
        ratio: spec.ratioLabel,
        mode: clean.mode,
        clean: files(setId, spec, 'clean', clean.width, clean.height),
      };
      if (spec.titled && input.info && !printedPoster) {
        const titled = await renderVariant(ctx, spec, 'titled', input.info);
        await writeFile(join(out, `${spec.name}-titled.jpg`), titled.jpeg);
        entry.titled = files(setId, spec, 'titled', titled.width, titled.height);
      }
      variants[spec.name] = entry;
    }
    await writeFile(join(out, 'source.jpg'), input.source.buffer);
  } catch (error) {
    // Un juego a medias no sirve: se borra y el error sube para que el llamador conserve el arte anterior.
    const { rm } = await import('node:fs/promises');
    await rm(out, { recursive: true, force: true });
    throw error;
  }

  const artwork: Artwork = {
    version: 1,
    id: setId,
    updatedAt: new Date(now).toISOString(),
    source: input.sourceInfo,
    focal: input.focal,
    palette,
    analysis: input.analysis,
    variants,
    ...(input.inputKey ? { inputKey: input.inputKey } : {}),
    urlTemplate: `${ART_URL_PREFIX}/{id}/{name}.{ext}?w={w}`,
    ...(input.offered?.length ? { offered: input.offered } : {}),
  };
  await pruneSets(input.ownerId, 2, dir).catch(() => 0);
  return artwork;
}

/** Imagen y portada que siguen yendo en los campos de siempre (`image` 3:4 con título, `bannerImage` 12:5 limpia). */
export function legacyImages(artwork: Artwork): { image: string; bannerImage: string } {
  const poster = artwork.variants.poster;
  const banner = artwork.variants.banner;
  return {
    image: (poster.titled ?? poster.clean).jpg,
    bannerImage: banner.clean.jpg,
  };
}

/** Versión corta para listas: lo necesario para pintar tarjetas sin cargar todo el contrato. */
export function liteArtwork(artwork: Artwork | null | undefined) {
  if (!artwork) return null;
  const pick = (name: ArtVariantName) => {
    const v = artwork.variants[name];
    return v
      ? { ratio: v.ratio, mode: v.mode, clean: v.clean, ...(v.titled ? { titled: v.titled } : {}) }
      : undefined;
  };
  return {
    version: artwork.version,
    id: artwork.id,
    updatedAt: artwork.updatedAt,
    focal: { x: artwork.focal.x, y: artwork.focal.y },
    palette: {
      dominant: artwork.palette.dominant,
      accent: artwork.palette.accent,
      dark: artwork.palette.dark,
    },
    analysis: {
      icon: artwork.analysis.icon,
      subject: artwork.analysis.subject,
      hasText: artwork.analysis.hasText,
    },
    credit: artwork.source.attributionRequired ? artwork.source.credit : '',
    urlTemplate: artwork.urlTemplate,
    variants: {
      icon: pick('icon'),
      card: pick('card'),
      poster: pick('poster'),
      banner: pick('banner'),
    },
  };
}
