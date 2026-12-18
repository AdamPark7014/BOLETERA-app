import type { EventDateMark, EventSeriesKind, EventSeriesStatus } from '@/lib/scheduling-api';

export const KIND_LABELS: Record<EventSeriesKind, string> = {
  SERIES: 'Varias fechas',
  RESIDENCY: 'Residencia',
  TOUR: 'Gira',
  SEASON: 'Temporada',
  FESTIVAL: 'Festival',
};

export const STATUS_LABELS: Record<EventSeriesStatus, string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'Activa',
  COMPLETED: 'Completada',
  ARCHIVED: 'Archivada',
};

export const MARK_LABELS: Record<EventDateMark, string> = {
  NUEVA: 'Nueva fecha',
  ULTIMA: 'Última fecha',
  ESPECIAL: 'Función especial',
};
