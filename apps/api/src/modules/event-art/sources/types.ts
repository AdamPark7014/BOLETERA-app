import type { NameVerdict } from '../name-match';

/** Qué se busca: el tipo decide a quién se le pregunta (Deezer y Apple Music solo saben de música). */
export type ArtSubjectKind = 'musica' | 'comedia' | 'deporte' | 'teatro' | 'otro';

export type ArtQuery = {
  name: string;
  kind: ArtSubjectKind;
  /** Lado menor mínimo de una imagen que vale la pena usar. */
  minSide: number;
};

export type ArtCandidate = {
  /** Id estable en la caché de candidatos (`aplicar` la recibe de vuelta). */
  id: string;
  source: 'commons' | 'deezer' | 'itunes';
  sourceLabel: string;
  matchedName: string;
  verdict: Exclude<NameVerdict, 'no'>;
  /** Hay otro con el mismo nombre y no hay forma de saber cuál es: no se aplica sola. */
  ambiguous: boolean;
  imageUrl: string;
  /** Tamaño declarado por la fuente (la imagen real se mide al descargarla). */
  width?: number;
  height?: number;
  imageKind: 'foto' | 'perfil' | 'disco' | 'logo';
  author?: string;
  license?: string;
  licenseUrl?: string;
  pageUrl?: string;
  attributionRequired: boolean;
  credit: string;
};

/**
 * ¿Esta imagen se puede usar sin preguntar? Solo con licencia abierta verificada (Wikimedia Commons).
 * Un perfil de Deezer o una portada de Apple Music se ven oficiales pero no traen permiso de reutilización:
 * nunca se eligen solas, solo se ofrecen, y el promotor tiene que confirmar que puede usarlas.
 */
export function hasOpenLicense(c: Pick<ArtCandidate, 'source' | 'license'>): boolean {
  return c.source === 'commons' && Boolean(c.license);
}

/** Lo único que una fuente necesita del mundo: pedir un JSON. Se cambia por uno falso en las pruebas. */
export type ArtIO = {
  json<T>(url: string): Promise<T>;
};

export interface ArtSource {
  readonly id: ArtCandidate['source'];
  /** Si esta fuente sabe del tipo de cosa que se busca. */
  supports(kind: ArtSubjectKind): boolean;
  search(query: ArtQuery, io: ArtIO): Promise<ArtCandidate[]>;
}

export function candidateId(source: string, imageUrl: string): string {
  let h = 5381;
  const text = `${source}|${imageUrl}`;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `${source}-${h.toString(36)}`;
}
