/**
 * Lo que las páginas de artista y de recinto agregan a sus fechas: archivo, galería, parecidos y servicios. Sin relleno:
 * lo que no tiene dato sale vacío y la tienda esconde la sección.
 */
import { Prisma } from '@prisma/client';
import { eventTimeZone } from '@boletera/shared';
import { isSample } from '../../common/sample-event';
import { liteArtworkOf, type LiteArtwork } from '../event-art/public-artwork';
import { fold } from './catalog';

/** Funciones pasadas que se enseñan. */
export const PAST_SHOWN = 12;
export const GALLERY_MAX = 12;
/** Producciones que se revisan para armar la galería. */
export const GALLERY_SCANNED = 100;
/** Con menos parecidos que estos, la sección no sale. */
export const SIMILAR_MIN = 3;
export const SIMILAR_MAX = 12;
const SERVICES_MAX = 8;

/** Una función pasada no se vende: ni precios ni zonas. */
export const PAST_EVENT_SELECT = {
  id: true,
  slug: true,
  title: true,
  startsAt: true,
  timezone: true,
  category: true,
  genre: true,
  image: true,
  artwork: true,
  esMuestra: true,
  venue: { select: { name: true, slug: true, city: true } },
} satisfies Prisma.EventSelect;

type PastRow = Prisma.EventGetPayload<{ select: typeof PAST_EVENT_SELECT }>;

export function pastEventCard({ artwork, esMuestra, timezone, ...event }: PastRow) {
  return {
    ...event,
    /** Zona de la hora de la función (IANA). */
    timezone: eventTimeZone({ timezone }),
    artwork: liteArtworkOf(artwork),
    isSample: isSample({ esMuestra }),
  };
}

export const GALLERY_SELECT = {
  slug: true,
  title: true,
  image: true,
  artwork: true,
} satisfies Prisma.EventSelect;

type Pictured = { image: string | null; artwork: unknown };

/** Con qué se reconoce una foto: su dirección y la página de donde salió (cada evento genera su propio juego). */
function photoKeys({ image, artwork }: Pictured): string[] {
  const source = (artwork as { source?: { pageUrl?: string } } | null)?.source?.pageUrl;
  return [image?.split('?')[0], source].filter((key): key is string => !!key);
}

/**
 * Imágenes del arte de sus producciones, sin repetir y sin el retrato que ya sale arriba. El fondo tipográfico de la
 * marca (sin foto) no cuenta.
 */
export function galleryOf(
  events: (Pictured & { slug: string; title: string })[],
  portrait: Pictured
) {
  const seen = new Set(photoKeys(portrait));
  const gallery: {
    image: string | null;
    artwork: LiteArtwork | null;
    title: string;
    eventSlug: string;
  }[] = [];
  for (const event of events) {
    const lite = liteArtworkOf(event.artwork);
    const artwork = lite?.kind === 'tipografia' ? null : lite;
    if (!event.image && !artwork) continue;
    const keys = photoKeys(event);
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    gallery.push({ image: event.image, artwork, title: event.title, eventSlug: event.slug });
    if (gallery.length >= GALLERY_MAX) break;
  }
  return gallery;
}

/** Artistas del mismo género con fechas próximas; primero los de más fechas y más cercanas. */
export function similarArtists<
  T extends {
    slug: string;
    genre: string | null;
    upcomingCount: number;
    nextDate: Date | string | null;
  },
>(all: T[], artist: { slug: string; genre: string | null }): T[] {
  const genre = fold(artist.genre);
  if (!genre) return [];
  const next = (a: T) => (a.nextDate ? new Date(a.nextDate).getTime() : Infinity);
  const same = all
    .filter((a) => a.slug !== artist.slug && fold(a.genre) === genre)
    .sort((a, b) => b.upcomingCount - a.upcomingCount || next(a) - next(b));
  return same.length >= SIMILAR_MIN ? same.slice(0, SIMILAR_MAX) : [];
}

export type VenueService = { kind: string; title: string; text: string };

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

/**
 * Estacionamiento, transporte y demás, tal como los capture el organizador: `settings.venueServices[venueId]` de su
 * organización (el recinto no tiene campo propio). Solo salen estas tres llaves.
 */
export function venueServices(settings: unknown, venueId: string): VenueService[] {
  const byVenue = (settings as { venueServices?: Record<string, unknown> } | null)?.venueServices;
  const list = byVenue?.[venueId];
  if (!Array.isArray(list)) return [];
  return list
    .map((raw: Record<string, unknown> | null) => ({
      kind: text(raw?.kind, 30) || 'otro',
      title: text(raw?.title, 60),
      text: text(raw?.text, 300),
    }))
    .filter((service) => service.title && service.text)
    .slice(0, SERVICES_MAX);
}
