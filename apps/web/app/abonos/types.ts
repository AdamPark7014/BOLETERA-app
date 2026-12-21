/** Formas que devuelve el API de abonos del comprador (`/season/...`). */

export type PublicPassEvent = {
  slug: string;
  title: string;
  startsAt: string;
  image: string | null;
  /** Zona IANA del evento (la manda la API): su hora se lee en la del recinto. */
  timezone?: string | null;
};

export type PublicPass = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  seasonLabel: string;
  startsAt: string;
  endsAt: string;
  price: string;
  currency: string;
  benefits: unknown[];
  venue: { name: string; city: string; timezone?: string | null } | null;
  soldOut: boolean;
  eventCount: number;
  events: PublicPassEvent[];
};

export type SeasonCheckoutStatus = {
  id: string;
  publicId: string;
  status: string;
  passName: string;
  quantity: number;
  amount: string;
  currency: string;
  paymentMethod: string;
  expiresAt: string;
  completedAt?: string | null;
  payment: {
    redirectUrl?: string | null;
    reference: string | null;
    clabe: string | null;
    concept: string | null;
    demo: boolean;
  };
};

export type MyPass = {
  id: string;
  quantity: number;
  totalAmount: string;
  createdAt: string;
  pass: {
    name: string;
    seasonLabel: string;
    startsAt: string;
    endsAt: string;
    venue: { name: string; city: string; timezone?: string | null } | null;
  };
};

/** Beneficios guardados como texto o como { name }: solo se muestra lo legible. */
export function benefitLabels(benefits: unknown[]): string[] {
  return benefits
    .map((b) =>
      typeof b === 'string'
        ? b
        : b && typeof b === 'object' && typeof (b as { name?: unknown }).name === 'string'
          ? (b as { name: string }).name
          : ''
    )
    .filter((s) => s.trim().length > 0);
}
