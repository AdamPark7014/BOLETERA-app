import { PaymentGateway, PaymentStatus } from '@prisma/client';

/**
 * Retomar una orden sin abrir un hueco (21-12-2026).
 *
 * Un reintento con la misma llave de idempotencia, o una compra nueva sobre lugares que ya están en una orden PENDING,
 * debe poder seguir con ESA orden. El `accessToken` solo existe en claro en la respuesta de creación, así que retomar
 * obliga a emitir uno nuevo (rotación: el anterior sigue valiendo 24 h). Eso solo se entrega a quien demuestra ser el
 * mismo comprador; adivinar la llave NO basta.
 *
 * Condición mínima (todas):
 *  1. la orden sigue PENDING (o ya se pagó) y es la de estos mismos lugares (mismo conjunto de holds);
 *  2. quien pide es el dueño: su cuenta (la de la orden o la del mismo correo), o la sesión de invitado FIRMADA que
 *     apartó esos lugares MÁS el mismo correo del comprador.
 */

export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? '')
    .trim()
    .toLowerCase();
}

/** Mismo conjunto de ids, sin importar orden ni repetidos. */
export function sameHoldSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

/** Todos los holds que pide la compra, en cualquiera de sus dos formas (`items` o `holdIds`). */
export function requestedHoldIds(dto: {
  holdIds?: string[];
  items?: { holdIds: string[] }[];
}): string[] {
  const ids = dto.items?.length ? dto.items.flatMap((i) => i.holdIds ?? []) : (dto.holdIds ?? []);
  return [...new Set(ids)];
}

/** Holds de una orden: los guarda el intent que la creó (un intent de reintento no los repite). */
export function holdIdsOfIntents(intents: Array<{ metadata: unknown }>): string[] {
  for (const intent of intents) {
    const meta = intent.metadata as { holdIds?: unknown } | null;
    if (Array.isArray(meta?.holdIds) && meta.holdIds.length) {
      return meta.holdIds.filter((id): id is string => typeof id === 'string');
    }
  }
  return [];
}

/** Claves del metadata del intent que son del sistema; el resto es de la pasarela y lo ve el cliente. */
const INTERNAL_INTENT_KEYS = new Set([
  'publicId',
  'holdIds',
  'items',
  'intentId',
  'gatewayAccountId',
  'installments',
  'msiNote',
  'retryOf',
  'attempt',
]);

/** Lo que el cliente necesita para seguir pagando, con la misma forma que la respuesta de creación. */
export function paymentActionFromIntent(intent: {
  provider: PaymentGateway;
  status: PaymentStatus;
  metadata: unknown;
}) {
  if (intent.status !== PaymentStatus.PENDING) return undefined;
  if (intent.provider !== PaymentGateway.CENTUMPAY && intent.provider !== PaymentGateway.BANORTE) {
    return undefined;
  }
  const meta = (intent.metadata as Record<string, unknown> | null) ?? {};
  const redirectUrl = typeof meta.redirectUrl === 'string' ? meta.redirectUrl : undefined;
  const reference = typeof meta.reference === 'string' ? meta.reference : undefined;
  // Mientras la pasarela aún no entrega ni enlace ni referencia (la primera petición sigue en la red) no hay con qué
  // continuar: un `paymentAction` vacío dejaría al cliente esperando algo que no existe.
  if (!redirectUrl && !reference) return undefined;
  return {
    gateway: intent.provider,
    intentId: typeof meta.intentId === 'string' ? meta.intentId : undefined,
    redirectUrl,
    reference,
    metadata: Object.fromEntries(
      Object.entries(meta).filter(([k]) => !INTERNAL_INTENT_KEYS.has(k))
    ),
    status: 'PENDING_PAYMENT' as const,
  };
}
