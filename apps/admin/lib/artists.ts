import { adminApi } from './api';

/** Artista de la organización, tal como lo devuelve `GET /artists`. */
export type Artist = {
  id: string;
  name: string;
  slug: string;
  bio: string | null;
  image: string | null;
  genre: string | null;
  website: string | null;
  instagram: string | null;
  spotify: string | null;
  /** En cuántos eventos aparece, de cualquier fecha. */
  eventCount: number;
  /** En cuántos eventos próximos (sin contar los cancelados). */
  upcomingCount: number;
};

export type ArtistDraft = {
  name: string;
  bio: string;
  image: string;
  genre: string;
  website: string;
  instagram: string;
  spotify: string;
};

export type ArtistDraftKey = keyof ArtistDraft;

/** Mismos topes que valida el API: si cambian allá, cambian aquí. */
export const ARTIST_LIMITS = {
  nameMin: 2,
  nameMax: 80,
  bioMax: 2000,
  genreMax: 40,
  linkMax: 300,
} as const;

export function emptyArtistDraft(): ArtistDraft {
  return { name: '', bio: '', image: '', genre: '', website: '', instagram: '', spotify: '' };
}

const INSTAGRAM_HANDLE = /^@?[A-Za-z0-9._]{1,30}$/;
const INSTAGRAM_LINK = /^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?$/i;

/** El API guarda el enlace de Instagram; en el formulario se muestra «@usuario» si se puede. */
export function instagramForForm(stored: string | null | undefined): string {
  const value = (stored ?? '').trim();
  const match = INSTAGRAM_LINK.exec(value);
  return match ? `@${match[1]}` : value;
}

export function artistToDraft(artist: Artist): ArtistDraft {
  return {
    name: artist.name,
    bio: artist.bio ?? '',
    image: artist.image ?? '',
    genre: artist.genre ?? '',
    website: artist.website ?? '',
    instagram: instagramForForm(artist.instagram),
    spotify: artist.spotify ?? '',
  };
}

/** El API acepta enlaces completos (http o https) o rutas propias que empiezan con «/». */
function isLink(value: string): boolean {
  return /^https?:\/\//i.test(value) || value.startsWith('/');
}

const LINK_ERROR = 'Pega el enlace completo, que empiece con https://';

/** Revisa el borrador antes de mandarlo. Devuelve un mensaje por campo con problema. */
export function validateArtistDraft(draft: ArtistDraft): Partial<Record<ArtistDraftKey, string>> {
  const errors: Partial<Record<ArtistDraftKey, string>> = {};
  const name = draft.name.trim();
  if (name.length < ARTIST_LIMITS.nameMin || name.length > ARTIST_LIMITS.nameMax) {
    errors.name = `El nombre va de ${ARTIST_LIMITS.nameMin} a ${ARTIST_LIMITS.nameMax} letras.`;
  }
  if (draft.bio.trim().length > ARTIST_LIMITS.bioMax) {
    errors.bio = `La biografía cabe en ${ARTIST_LIMITS.bioMax.toLocaleString('es-MX')} caracteres.`;
  }
  if (draft.genre.trim().length > ARTIST_LIMITS.genreMax) {
    errors.genre = `El género cabe en ${ARTIST_LIMITS.genreMax} caracteres.`;
  }
  for (const key of ['image', 'website', 'spotify'] as const) {
    const value = draft[key].trim();
    if (value && (value.length > ARTIST_LIMITS.linkMax || !isLink(value))) {
      errors[key] = LINK_ERROR;
    }
  }
  const instagram = draft.instagram.trim();
  if (instagram && !INSTAGRAM_HANDLE.test(instagram)) {
    if (instagram.length > ARTIST_LIMITS.linkMax || !isLink(instagram)) {
      errors.instagram = 'Escribe @usuario o pega el enlace de su perfil.';
    }
  }
  return errors;
}

/**
 * Cuerpo para el API. Al dar de alta se omiten los campos vacíos; al editar se mandan en `null`
 * para que el artista pueda quedarse sin foto, sitio, etc.
 */
export function artistPayload(
  draft: ArtistDraft,
  mode: 'create' | 'edit'
): Record<string, unknown> {
  const body: Record<string, unknown> = { name: draft.name.trim() };
  const optional: Exclude<ArtistDraftKey, 'name'>[] = [
    'bio',
    'image',
    'genre',
    'website',
    'instagram',
    'spotify',
  ];
  for (const key of optional) {
    const value = draft[key].trim();
    if (value) body[key] = value;
    else if (mode === 'edit') body[key] = null;
  }
  return body;
}

/** Campo al que se refiere un mensaje del API, para pintarlo junto a él. */
export function artistFieldForMessage(message: string): ArtistDraftKey | null {
  const text = message.toLowerCase();
  if (text.includes('nombre')) return 'name';
  if (text.includes('biograf')) return 'bio';
  if (text.includes('género') || text.includes('genero')) return 'genre';
  if (text.includes('imagen')) return 'image';
  if (text.includes('instagram')) return 'instagram';
  if (text.includes('spotify')) return 'spotify';
  if (text.includes('sitio')) return 'website';
  return null;
}

export function listArtists(token: string, query?: string): Promise<Artist[]> {
  const q = query?.trim();
  return adminApi<Artist[]>(q ? `/artists?q=${encodeURIComponent(q)}` : '/artists', token);
}

/** Primera letra de cada palabra, para el recuadro cuando no hay foto. */
export function artistInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : (parts[0] ?? '').slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** Línea de fechas del artista: «2 eventos próximos · 5 en total». */
export function artistEventsLine(artist: Pick<Artist, 'eventCount' | 'upcomingCount'>): string {
  const total = artist.eventCount;
  const upcoming = artist.upcomingCount;
  if (total === 0) return 'Sin eventos todavía';
  if (upcoming === 0) return `${total} ${total === 1 ? 'evento' : 'eventos'} · ninguno próximo`;
  const next = `${upcoming} ${upcoming === 1 ? 'evento próximo' : 'eventos próximos'}`;
  return upcoming === total ? next : `${next} · ${total} en total`;
}
