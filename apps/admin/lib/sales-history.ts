import { adminApi } from './api';

/** Comprador del sistema anterior, como lo devuelve `GET /sales-history/buyers`. */
export type PastBuyer = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  postalCode: string | null;
  registeredAt: string | null;
  lastAccessAt: string | null;
  acceptsOffers: boolean | null;
};

export type PastBuyersPage = { total: number; page: number; pages: number; rows: PastBuyer[] };
export type MailingSummary = { active: number; optedOut: number };

export type PastPromoter = {
  id: string;
  name: string;
  events: { id: string; title: string; startsAt: string }[];
  venues: { id: string; name: string; _count: { events: number } }[];
};

export const listPastBuyers = (token: string, q: string, page: number) =>
  adminApi<PastBuyersPage>(
    `/sales-history/buyers?${new URLSearchParams({ q, page: String(page) })}`,
    token
  );

export const mailingSummary = (token: string) =>
  adminApi<MailingSummary>('/sales-history/mailing', token);

export const listPastPromoters = (token: string) =>
  adminApi<PastPromoter[]>('/sales-history/promoters', token);

export const renamePastPromoter = (token: string, id: string, name: string) =>
  adminApi<{ id: string; name: string }>(`/sales-history/promoters/${id}`, token, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
