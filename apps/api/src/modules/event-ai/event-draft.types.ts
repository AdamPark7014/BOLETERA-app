/**
 * Borrador de evento que arma la IA (o el intérprete por reglas) a partir del
 * cartel o de un texto libre. Nada de esto se guarda hasta que el promotor lo
 * revisa y pulsa «Crear borrador».
 *
 * Fechas locales de México sin zona (YYYY-MM-DDTHH:mm), igual que los
 * `datetime-local` del admin; el servicio las convierte con la zona del evento.
 */
export const EVENT_AI_CATEGORIES = [
  'MUSIC',
  'SPORTS',
  'THEATER',
  'COMEDY',
  'CONFERENCE',
  'WORKSHOP',
  'FESTIVAL',
  'FAMILY',
  'STANDUP',
  'CINEMA',
  'OTHER',
] as const;
export type EventAiCategory = (typeof EVENT_AI_CATEGORIES)[number];

export type EventDraftZone = {
  name: string;
  /** Precio en pesos MXN; 0 = no se leyó. */
  price: number;
  /** Cupo de la zona; null = no venía en el cartel. */
  capacity: number | null;
  /** Slug de la sección del plano a la que se le puso el precio; las apps lo mandan al crear. */
  zone?: string;
};

/** Otra función del mismo evento (gira o doble función): se crea como evento hermano. */
export type EventDraftDate = {
  startDate: string;
  doorsAt: string;
  venueText: string;
  city: string;
  /** Recinto de la organización que coincide; vacío si ninguno. */
  venueId: string;
};

export const EVENT_AI_PHASE_KINDS = ['PRESALE', 'MEMBERS', 'PUBLIC'] as const;
export type EventAiPhaseKind = (typeof EVENT_AI_PHASE_KINDS)[number];

/** Fase de venta leída del cartel («Preventa Banamex 10 y 11 de febrero»). */
export type EventDraftPhase = {
  name: string;
  kind: EventAiPhaseKind;
  startsAt: string;
  endsAt: string;
  note: string;
};

/** De dónde salió cada dato, para que el promotor sepa qué revisar. */
export type EventDraftOrigin = 'cartel' | 'texto' | 'deducido' | 'falta';
export type EventDraftEvidence = { from: EventDraftOrigin; quote: string };
export const EVENT_AI_EVIDENCE_KEYS = [
  'title',
  'date',
  'doors',
  'venue',
  'zones',
  'artists',
  'minAge',
] as const;
export type EventAiEvidenceKey = (typeof EVENT_AI_EVIDENCE_KEYS)[number];

export type EventDraft = {
  title: string;
  /** Descripción para la página del evento (2 a 4 párrafos cortos). */
  description: string;
  /** Una línea para tarjetas y redes (máx. 140). */
  summary: string;
  /** Meta descripción para Google (máx. 160). */
  metaDescription: string;
  category: EventAiCategory;
  genre: string;
  tags: string[];
  artists: string[];
  startDate: string;
  endDate: string;
  doorsAt: string;
  salesStartAt: string;
  /** Nombre del recinto tal como venía. */
  venueText: string;
  city: string;
  /** Recinto de la organización que coincide; vacío si ninguno. */
  venueId: string;
  zones: EventDraftZone[];
  minAge: number | null;
  durationMinutes: number | null;
  /** Color dominante del cartel (#RRGGBB) para la página del evento. */
  color: string;
  /** Otras funciones (gira, doble función). La primera fecha es `startDate`. */
  extraDates: EventDraftDate[];
  /** Preventa y venta general, si el cartel las trae. */
  salesPhases: EventDraftPhase[];
  /** Nota de precios tal como venía («Precios más cargos por servicio»). */
  priceNote: string;
  /** Cita del cartel o del texto que respalda cada dato. */
  evidence: Partial<Record<EventAiEvidenceKey, EventDraftEvidence>>;
  /** Avisos para revisar: dato dudoso, faltante o inventado. */
  warnings: string[];
  /** De dónde salió el borrador. */
  source: 'ia' | 'reglas';
};

export type EventDraftRequest = {
  text?: string;
  image?: { data: string; mediaType: string };
};

export type VenueOption = { id: string; name: string; city: string };
