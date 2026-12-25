import { formatPrice, formatTicketAmount } from '@boletera/ui';
import { authHeaders } from '@/lib/auth';
import { peekGuestSessionId } from '@/lib/guest-session';

export { methodPrice } from '@/lib/tienda/forma-de-pago';

/**
 * Precio total al comprador, desde la primera pantalla.
 *
 * En México el precio que se anuncia tiene que ser el que se cobra: mostrar
 * «$800» en el carrito y $1,044 en el último paso es publicidad engañosa, no
 * una sorpresa de UX. `POST /pricing/calculate-cart` es público y devuelve el
 * desglose completo (subtotal, cargo por servicio, IVA, descuento, total), así
 * que no hay excusa para enseñar solo el subtotal.
 *
 * El mismo total se arrastra hasta el cobro y se vuelve a pedir justo antes de
 * crear la orden: si cambió (precio dinámico, promoción caducada), se avisa
 * antes de cobrar en vez de cobrar otra cosa.
 */

/** La forma de pago que el cobro trae marcada al entrar: con ella se cotiza el resumen de elegir lugar. */
export const FORMA_DE_PAGO_POR_OMISION = 'CARD';

/** Partida de una zona por tipo de comprador (`buyerTypeId` null = general). */
export type CartPricingSlot = {
  buyerTypeId: string | null;
  buyerTypeName: string | null;
  discountPercent: number;
  quantity: number;
  unitTotal: number;
  total: number;
};

export type CartPricing = {
  subtotal: string;
  fees: string;
  taxes: string;
  total: string;
  discount: string;
  /** Total con cada forma de pago (CARD, SPEI, OXXO). Solo viene si el evento cobra distinto según cómo se paga. */
  methodTotals?: Record<string, string>;
  /** Lo que se ahorra con cada forma contra la tarjeta de contado. Solo vienen las que cuestan menos. */
  methodSavings?: Record<string, string>;
  lines?: {
    offerId: string;
    quantity: number;
    total?: string | number;
    slots?: CartPricingSlot[];
  }[];
};

/** Cuántos boletos de una zona van con un tipo de comprador (Niño, INAPAM…). */
export type BuyerTypeLine = { buyerTypeId: string; offerId: string; quantity: number };

export type CartPricingRequest = {
  eventId: string;
  /** `holdIds`: los apartados de esa zona. La API no cotiza más que el precio con que se apartaron. */
  items: { offerId: string; quantity: number; holdIds?: string[] }[];
  promotionCode?: string;
  buyerTypes?: BuyerTypeLine[];
  /**
   * Forma de pago con la que se va a cobrar. La API (`pricing.controller.ts` → `quoteScope`) la lee y la pasa a las
   * reglas de cobro: una regla «cargo por forma de pago» puede cambiar el total.
   */
  paymentMethod?: string;
  /**
   * Meses sin intereses. Hoy la API de cotización NO lo lee (solo `paymentMethod`); se manda para que el total siga
   * al plan en cuanto lo lea. Una regla con `minInstallments` sí cambia el total en la orden.
   */
  installments?: number;
};

/**
 * Como `fetchCartPricing`, pero devuelve el mensaje del servidor cuando rechaza la combinación
 * (p. ej. «Niño necesita al menos un boleto general en la misma compra»): es el mismo 400 que
 * daría al pagar, así que se enseña antes.
 */
export async function fetchCartPricingResult(
  apiBase: string,
  body: CartPricingRequest,
  signal?: AbortSignal
): Promise<{ pricing: CartPricing | null; error: string | null }> {
  if (!body.eventId || !body.items.length) return { pricing: null, error: null };
  try {
    const res = await fetch(`${apiBase}/pricing/calculate-cart`, {
      method: 'POST',
      headers: quoteHeaders(body),
      body: JSON.stringify(body),
      signal,
      cache: 'no-store',
    });
    if (res.status === 400) {
      const data = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
      const message = Array.isArray(data?.message) ? data?.message[0] : data?.message;
      return { pricing: null, error: message || 'Revisa los tipos de boleto elegidos.' };
    }
    if (!res.ok) return { pricing: null, error: null };
    return { pricing: (await res.json()) as CartPricing, error: null };
  } catch {
    return { pricing: null, error: null };
  }
}

export function formatMoney(value: number | string, currency = 'MXN'): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '—';
  // Formato único de @boletera/ui; el código de moneda solo si no es MXN.
  return currency === 'MXN' ? formatTicketAmount(n) : `${formatTicketAmount(n)} ${currency}`;
}

/** Sin decimales, para titulares tipo «desde $450». */
export function formatMoneyShort(value: number | string, currency = 'MXN'): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '—';
  return currency === 'MXN' ? formatPrice(n) : `${formatPrice(n)} ${currency}`;
}

export function pricingTotal(pricing: CartPricing | null | undefined): number {
  const n = Number(pricing?.total);
  return Number.isFinite(n) ? n : 0;
}

/** Cargos visibles = cargo por servicio + IVA. Es lo que sube sobre el precio. */
export function pricingExtras(pricing: CartPricing | null | undefined): number {
  return (Number(pricing?.fees) || 0) + (Number(pricing?.taxes) || 0);
}

/**
 * Con `holdIds` va la prueba de que son de quien pregunta: la sesión de invitado y, con cuenta, su token. Sin ella el
 * servidor no los reconoce y cotiza el precio de hoy.
 */
function quoteHeaders(body: CartPricingRequest): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!body.items.some((item) => item.holdIds?.length)) return headers;
  const session = peekGuestSessionId();
  if (session) headers['x-session-id'] = session;
  return { ...headers, ...(authHeaders() as Record<string, string>) };
}

/** Dos totales son «el mismo» si difieren menos de un centavo. */
export function sameTotal(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.01;
}

export async function fetchCartPricing(
  apiBase: string,
  body: CartPricingRequest,
  signal?: AbortSignal
): Promise<CartPricing | null> {
  if (!body.eventId || !body.items.length) return null;
  try {
    const res = await fetch(`${apiBase}/pricing/calculate-cart`, {
      method: 'POST',
      headers: quoteHeaders(body),
      body: JSON.stringify(body),
      signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as CartPricing;
  } catch {
    return null;
  }
}
