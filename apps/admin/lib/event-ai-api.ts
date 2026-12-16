import { adminApi } from './api';

/** Lo que devuelve `POST /events/ai/draft`: el evento completo, sin guardar. */
export type EventDraftZone = { name: string; price: number; capacity: number | null };

export type EventDraftDate = {
  startDate: string;
  doorsAt: string;
  venueText: string;
  city: string;
  venueId: string;
};

export type EventDraftPhase = {
  name: string;
  kind: 'PRESALE' | 'MEMBERS' | 'PUBLIC';
  startsAt: string;
  endsAt: string;
  note: string;
};

export type EventDraftEvidence = { from: 'cartel' | 'texto' | 'deducido' | 'falta'; quote: string };
export type EvidenceKey = 'title' | 'date' | 'doors' | 'venue' | 'zones' | 'artists' | 'minAge';

export type EventDraft = {
  title: string;
  description: string;
  summary: string;
  metaDescription: string;
  category: string;
  genre: string;
  tags: string[];
  artists: string[];
  /** Fechas en hora local del recinto: `YYYY-MM-DDTHH:mm`. */
  startDate: string;
  endDate: string;
  doorsAt: string;
  salesStartAt: string;
  venueText: string;
  city: string;
  venueId: string;
  zones: EventDraftZone[];
  minAge: number | null;
  durationMinutes: number | null;
  color: string;
  /** Otras funciones (gira o doble función); se crean como eventos hermanos. */
  extraDates: EventDraftDate[];
  /** Preventa y venta general leídas del cartel. */
  salesPhases: EventDraftPhase[];
  priceNote: string;
  /** Cita del cartel o del texto que respalda cada dato. */
  evidence: Partial<Record<EvidenceKey, EventDraftEvidence>>;
  warnings: string[];
  source: 'ia' | 'reglas';
};

export function draftEventWithAi(
  token: string,
  body: { text?: string; image?: { data: string; mediaType: string } }
) {
  return adminApi<EventDraft>('/events/ai/draft', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createEventFromDraft(
  token: string,
  body: Omit<EventDraft, 'warnings' | 'venueText' | 'city'> & {
    zones: { name: string; price: number; capacity: number }[];
  }
) {
  return adminApi<{
    id: string;
    ids: string[];
    zones: number;
    capacity: number;
    notes: string[];
  }>('/events/ai/create', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * Reduce el cartel en el navegador antes de mandarlo: lado mayor 1280 px, JPEG 0.82.
 * Así el cuerpo cabe en el límite de 1 MB del API y la IA lo lee igual de bien.
 */
export async function posterToBase64(file: File): Promise<{ data: string; mediaType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      el.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('El navegador no pudo preparar la imagen.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.82;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 900_000 && quality > 0.4) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    return { data: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
