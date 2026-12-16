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
  /** Puerta por día (hora de México): lecturas válidas de entrada y de salida. */
  door?: { day: string; entries: number; exits: number }[];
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

/** Ventas por tipo de comprador (general, estudiante, socio…). Sin cargo ni comisión, sin cortesías. */
export type BuyerTypeSales = {
  eventId: string;
  totalTickets: number;
  totalRevenue: number;
  types: Array<{
    type: string;
    tickets: number;
    revenue: number;
    /** Porcentaje de los boletos vendidos. */
    share: number;
    zones: Array<{ zone: string; tickets: number; revenue: number }>;
  }>;
};

export function getBuyerTypes(token: string, eventId: string) {
  return adminApi<BuyerTypeSales>(
    `/promoter/events/${encodeURIComponent(eventId)}/buyer-types`,
    token
  );
}

/** Ventas cruzadas: una celda por zona × día × canal × tipo de comprador. Sin cargo ni comisión, sin cortesías. */
export type SalesMatrix = {
  eventId: string;
  zones: Array<{ offerId: string; name: string; price: number; capacity: number }>;
  cells: Array<{
    offerId: string;
    day: string;
    channel: string;
    buyerType: string;
    tickets: number;
    revenue: number;
    orders: number;
  }>;
};

export function getSalesMatrix(token: string, eventId: string) {
  return adminApi<SalesMatrix>(
    `/promoter/events/${encodeURIComponent(eventId)}/sales-matrix`,
    token
  );
}

export function downloadSalesCsv(token: string, eventId: string) {
  return adminDownload(
    `/promoter/events/${encodeURIComponent(eventId)}/sales.csv`,
    token,
    'ventas.csv'
  );
}

export type StatementRow = {
  key: string;
  label: string;
  amount: number;
  vat?: number;
  count?: number;
  info?: boolean;
  detail?: string;
};

export type EventStatement = {
  eventId: string;
  eventTitle: string;
  currency: string;
  zones: { zone: string; channel: string; tickets: number; amount: number }[];
  rows: StatementRow[];
  courtesies: number;
  ticketsSold: number;
  gross: number;
  net: number;
  reserve: { amount: number; releaseAt: string };
};

export function getStatement(token: string, eventId: string) {
  return adminApi<EventStatement>(
    `/promoter/events/${encodeURIComponent(eventId)}/statement`,
    token
  );
}

export function downloadStatementCsv(token: string, eventId: string) {
  return adminDownload(
    `/promoter/events/${encodeURIComponent(eventId)}/statement.csv`,
    token,
    'estado-de-cuenta.csv'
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
