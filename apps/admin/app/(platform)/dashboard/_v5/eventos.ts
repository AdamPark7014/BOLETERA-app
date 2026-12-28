// Eventos del panel ya leídos de `GET /admin/events`, con lo que el tablero necesita y nada más.
import type { EventRow } from '@/lib/platform-api';

export type EventoProximo = {
  id: string;
  title: string;
  slug: string | null;
  startsAt: string;
  status: string;
  recinto: string | null;
  categoria: string | null;
  capacidad: number;
  vendidos: number;
  imagen: string | null;
  artwork: unknown;
  publicado: boolean;
};

const NO_VIENE = new Set(['DRAFT', 'CANCELLED', 'COMPLETED', 'ARCHIVED']);
const PUBLICADOS = new Set(['SCHEDULED', 'ON_SALE', 'PUBLISHED', 'SOLD_OUT']);

function aEvento(row: EventRow): EventoProximo {
  const r = row as EventRow & {
    bannerImage?: string | null;
    artwork?: unknown;
    category?: string | null;
  };
  return {
    id: row.id,
    title: row.title,
    slug: row.slug || null,
    startsAt: row.startsAt,
    status: row.status,
    recinto: row.venue?.name ?? null,
    categoria: r.category ?? null,
    capacidad: row.totalCapacity ?? 0,
    vendidos: row.soldQuantity ?? 0,
    imagen: r.bannerImage || row.image || null,
    artwork: r.artwork ?? null,
    publicado: PUBLICADOS.has(row.status),
  };
}

/** Eventos que todavía no pasan (con 6 h de gracia, como la lista de Eventos), del más cercano al más lejano. */
export function eventosPorVenir(
  rows: readonly EventRow[] | undefined,
  ahora = Date.now()
): EventoProximo[] {
  return (rows ?? [])
    .filter(
      (e) => !NO_VIENE.has(e.status) && new Date(e.startsAt).getTime() >= ahora - 6 * 3_600_000
    )
    .map(aEvento)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}
