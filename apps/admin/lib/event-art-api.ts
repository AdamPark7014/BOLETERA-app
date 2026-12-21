import { adminApi } from './api';

/**
 * Arte del evento (contrato: docs/ARTE-DEL-EVENTO.md). Aquí solo el cliente del panel: la API decide la imagen,
 * el punto focal y los siete recortes; el panel pide, enseña y deja corregir.
 */

export type ArtPermission = 'abierta' | 'propia' | 'promotor-confirma' | 'ninguna';

export type ArtSource = {
  kind: 'promotor' | 'commons' | 'deezer' | 'itunes' | 'recinto' | 'tipografia';
  /** «Foto de Wikimedia Commons»… */
  label: string;
  matchedName?: string;
  confidence?: 'subida' | 'exacta' | 'alta' | 'duda' | 'ninguna';
  permission?: ArtPermission;
  author?: string;
  license?: string;
  licenseUrl?: string;
  pageUrl?: string;
  attributionRequired?: boolean;
  /** «Foto: Naty Tôrres · CC BY 2.0». Vacío si no hace falta. */
  credit?: string;
  width?: number;
  height?: number;
};

export type ArtFocal = {
  x: number;
  y: number;
  gaze?: 'left' | 'right' | 'front';
  by?: 'ia' | 'atencion' | 'promotor' | 'centro';
};

export type ArtAnalysis = {
  subject?: string;
  people?: number;
  hasText?: boolean;
  freeZone?: 'top' | 'bottom' | 'left' | 'right' | 'none';
  eventKind?: string;
  by?: 'ia' | 'reglas';
};

export type ArtPalette = { accent?: string; hue?: number; dominant?: string };

export type ArtCandidate = {
  id: string;
  kind: ArtSource['kind'];
  label: string;
  matchedName: string;
  confidence: 'subida' | 'exacta' | 'alta' | 'duda' | 'ninguna';
  previewUrl: string;
  width?: number;
  height?: number;
  author?: string;
  license?: string;
  credit: string;
  ambiguous?: boolean;
  /** `abierta`: se aplica con un toque. `sin-confirmar`: el promotor confirma que tiene permiso. */
  permission: 'abierta' | 'sin-confirmar';
};

/** Lo que el panel lee de `artwork` (el resto del contrato no hace falta aquí). */
export type ArtworkPanel = {
  id: string;
  updatedAt?: string;
  source: ArtSource;
  focal: ArtFocal;
  palette?: ArtPalette;
  analysis?: ArtAnalysis;
  variants?: Record<string, unknown>;
  offered?: ArtCandidate[];
};

export function getArtwork(token: string, eventId: string) {
  return adminApi<{ artwork: ArtworkPanel | null }>(
    `/events/${encodeURIComponent(eventId)}/artwork`,
    token
  );
}

/** Opciones de foto para un evento que todavía no existe (pantalla «Crear evento»). */
export function previewArt(
  token: string,
  body: { title: string; headliner?: string; category?: string; name?: string }
) {
  return adminApi<{ candidates: ArtCandidate[]; notes: string[] }>(
    '/events/artwork/preview',
    token,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );
}

export function searchArt(token: string, eventId: string, name?: string) {
  return adminApi<{ candidates: ArtCandidate[]; notes: string[] }>(
    `/events/${encodeURIComponent(eventId)}/artwork/search`,
    token,
    { method: 'POST', body: JSON.stringify(name ? { name } : {}) }
  );
}

export function applyArt(
  token: string,
  eventId: string,
  body: {
    candidateId?: string;
    upload?: { data: string; mediaType: string };
    confirmRights?: boolean;
  }
) {
  return adminApi<{ ok: boolean; artwork: ArtworkPanel | null; notes: string[] }>(
    `/events/${encodeURIComponent(eventId)}/artwork/apply`,
    token,
    { method: 'POST', body: JSON.stringify(body) }
  );
}

export function setArtFocal(token: string, eventId: string, point: { x: number; y: number }) {
  return adminApi<{ ok: boolean; artwork: ArtworkPanel | null; notes: string[] }>(
    `/events/${encodeURIComponent(eventId)}/artwork/focal`,
    token,
    { method: 'PUT', body: JSON.stringify(point) }
  );
}

export function rebuildArt(token: string, eventId: string) {
  return adminApi<{ ok: boolean; artwork: ArtworkPanel | null; notes: string[] }>(
    `/events/${encodeURIComponent(eventId)}/artwork/rebuild`,
    token,
    { method: 'POST', body: '{}' }
  );
}

/** Los siete tamaños, en el orden en que se enseñan (de más alto a más ancho) y para qué sirve cada uno. */
export const TAMANOS_ARTE = [
  {
    clave: 'phone',
    nombre: 'Celular',
    razon: '9:19.5',
    ratio: 9 / 19.5,
    uso: 'Pantalla completa en la app',
  },
  { clave: 'poster', nombre: 'Cartel', razon: '3:4', ratio: 3 / 4, uso: 'Ficha, boleto y correo' },
  {
    clave: 'card',
    nombre: 'Tarjeta',
    razon: '4:5',
    ratio: 4 / 5,
    uso: 'Inicio, búsqueda y favoritos',
  },
  { clave: 'tablet', nombre: 'Tableta', razon: '4:3', ratio: 4 / 3, uso: 'Ficha en tableta' },
  { clave: 'web', nombre: 'Web', razon: '16:9', ratio: 16 / 9, uso: 'Portada de la ficha' },
  { clave: 'banner', nombre: 'Banner', razon: '12:5', ratio: 12 / 5, uso: 'Franja del inicio' },
  { clave: 'icon', nombre: 'Ícono', razon: '1:1', ratio: 1, uso: 'Listas, órdenes y avatares' },
] as const;

export type ClaveTamano = (typeof TAMANOS_ARTE)[number]['clave'];

/** Texto corto del permiso de una imagen, sin jerga legal. */
export function textoPermiso(permiso: ArtPermission | undefined): string {
  switch (permiso) {
    case 'abierta':
      return 'Licencia abierta';
    case 'propia':
      return 'Tuya, la subiste tú';
    case 'promotor-confirma':
      return 'Confirmaste que tienes permiso';
    default:
      return 'Sin foto de nadie';
  }
}

const API = process.env.NEXT_PUBLIC_ADMIN_API_URL || 'http://127.0.0.1:4000/api/v1';

/** La foto original (1280 px) para mover el punto focal. Una imagen no viaja con el JWT en un `<img>`: se baja como archivo. */
export async function fetchArtSource(token: string, eventId: string): Promise<Blob | null> {
  const res = await fetch(`${API}/events/${encodeURIComponent(eventId)}/artwork/source`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('No se pudo cargar la foto original.');
  return res.blob();
}
