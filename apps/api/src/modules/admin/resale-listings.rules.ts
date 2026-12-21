import { BadRequestException } from '@nestjs/common';

/** A partir de este sobreprecio (sobre el precio original) un anuncio activo pide revisión. */
export const MARKUP_ALERT_PERCENT = 20;

export const RESALE_LISTING_STATUSES = [
  'ACTIVE',
  'SOLD',
  'CANCELLED',
  'EXPIRED',
  'DELISTED',
] as const;
export type ResaleListingStatus = (typeof RESALE_LISTING_STATUSES)[number];

/** `ALL` o uno de los estados; cualquier otra cosa es error de quien llama, no un filtro vacío en silencio. */
export function parseStatusFilter(raw: string | undefined): ResaleListingStatus | 'ALL' {
  const value = (raw ?? '').trim().toUpperCase();
  if (!value || value === 'ALL') return 'ALL';
  if ((RESALE_LISTING_STATUSES as readonly string[]).includes(value)) {
    return value as ResaleListingStatus;
  }
  throw new BadRequestException('Estado de reventa no válido');
}

/** Cuántos renglones se devuelven: 50 por omisión, entre 1 y 100. */
export function clampListLimit(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(100, Math.floor(n));
}

/** Sobreprecio en porcentaje con un decimal (14.3 = 14.3 % más caro). `null` si no hay precio original. */
export function markupPercent(asking: number, original: number): number | null {
  if (!Number.isFinite(asking) || !Number.isFinite(original) || original <= 0) return null;
  return Math.round(((asking - original) / original) * 1000) / 10;
}

export type ListingFact = {
  status: ResaleListingStatus;
  asking: number;
  original: number;
  offers: number;
};

export type ListingTotals = {
  listed: number;
  byStatus: Record<ResaleListingStatus, number>;
  /** Anuncios activos que piden más de `MARKUP_ALERT_PERCENT` % sobre el original. */
  highMarkup: number;
  /** Ofertas de compra recibidas en todos los anuncios. */
  offersReceived: number;
};

export function totalsOf(listings: readonly ListingFact[]): ListingTotals {
  const byStatus = { ACTIVE: 0, SOLD: 0, CANCELLED: 0, EXPIRED: 0, DELISTED: 0 } as Record<
    ResaleListingStatus,
    number
  >;
  let highMarkup = 0;
  let offersReceived = 0;
  for (const l of listings) {
    byStatus[l.status] += 1;
    offersReceived += l.offers;
    if (l.status === 'ACTIVE') {
      const m = markupPercent(l.asking, l.original);
      if (m !== null && m > MARKUP_ALERT_PERCENT) highMarkup += 1;
    }
  }
  return { listed: listings.length, byStatus, highMarkup, offersReceived };
}

/** Primero el que más sobreprecio pide (sin precio original, al final); a igual sobreprecio, el más reciente. */
export function compareByMarkup(
  a: { markup: number | null; listedAt: Date },
  b: { markup: number | null; listedAt: Date }
): number {
  const x = a.markup ?? Number.NEGATIVE_INFINITY;
  const y = b.markup ?? Number.NEGATIVE_INFINITY;
  if (x !== y) return y - x;
  return b.listedAt.getTime() - a.listedAt.getTime();
}
