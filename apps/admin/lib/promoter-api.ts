import { adminApi, adminDownload } from './api';

/** Portal del promotor y alta de promotores por evento (regla de Adam, 12-12-2026). */

export type PortalEvent = {
  id: string;
  title: string;
  image: string | null;
  status: string;
  startsAt: string;
  venue: { name: string; city: string } | null;
  capacity: number;
  sold: number;
};

export type ZoneNumbers = {
  offerId: string;
  name: string;
  price: number;
  capacity: number;
  sold: number;
  held: number;
  available: number;
  revenue: number;
  soldValue: number;
};

export type EventNumbers = {
  event: {
    id: string;
    title: string;
    slug: string;
    image: string | null;
    status: string;
    startsAt: string;
    venue: { name: string; city: string } | null;
  };
  totals: {
    capacity: number;
    sold: number;
    held: number;
    available: number;
    orders: number;
    ticketRevenue: number;
    soldValue: number;
    checkedIn: number;
    checkedInLastHour: number;
  };
  zones: ZoneNumbers[];
  daily: { day: string; orders: number; tickets: number; revenue: number }[];
  /** Solo para el equipo de la boletera; el API no lo manda al promotor. */
  internal?: {
    collected: number;
    serviceFees: number;
    commission: number;
    tax: number;
    discounts: number;
    ticketRevenue: number;
    ourMargin: number;
    promoterNet: number;
  };
};

export type EventPromoter = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  lastLogin: string | null;
  grantedAt: string;
  revokedAt: string | null;
};

export function listPortalEvents(token: string) {
  return adminApi<PortalEvent[]>('/promoter/events', token);
}

export function getEventNumbers(token: string, eventId: string) {
  return adminApi<EventNumbers>(`/promoter/events/${encodeURIComponent(eventId)}/summary`, token);
}

export function downloadSalesCsv(token: string, eventId: string) {
  return adminDownload(
    `/promoter/events/${encodeURIComponent(eventId)}/sales.csv`,
    token,
    'ventas.csv'
  );
}

export function listEventPromoters(token: string, eventId: string) {
  return adminApi<EventPromoter[]>(`/events/${encodeURIComponent(eventId)}/promoters`, token);
}

export function createEventPromoter(
  token: string,
  eventId: string,
  body: { firstName: string; lastName: string; email: string; password?: string }
) {
  return adminApi<{ userId: string; email: string; password: string | null; newAccount: boolean }>(
    `/events/${encodeURIComponent(eventId)}/promoters`,
    token,
    { method: 'POST', body: JSON.stringify(body) }
  );
}

export function revokeEventPromoter(token: string, eventId: string, userId: string) {
  return adminApi<{ ok: true }>(
    `/events/${encodeURIComponent(eventId)}/promoters/${encodeURIComponent(userId)}`,
    token,
    { method: 'DELETE' }
  );
}

export function resetEventPromoterPassword(token: string, eventId: string, userId: string) {
  return adminApi<{ userId: string; email: string; password: string; newAccount: boolean }>(
    `/events/${encodeURIComponent(eventId)}/promoters/${encodeURIComponent(userId)}/password`,
    token,
    { method: 'POST' }
  );
}
