'use client';

/**
 * `Idempotency-Key` estable por intento de compra.
 *
 * El API responde a una clave repetida devolviendo la orden ya creada en vez de
 * volver a cobrar. Eso solo sirve si el cliente MANTIENE la clave: generar un
 * `crypto.randomUUID()` dentro del `onClick` —como se hacía— convertía cada
 * reintento tras un timeout en un cobro nuevo, que es exactamente el caso que
 * la cabecera existe para evitar.
 *
 * Las claves viven en `sessionStorage` (dura lo que la pestaña, no el navegador),
 * UNA POR HUELLA del intento. Si cambia lo que se cobra —otras butacas, otro
 * método, otro cupón, otros meses— la huella cambia y nace una clave nueva:
 * reutilizarla devolvería la orden anterior y el comprador pagaría algo
 * distinto de lo que ve.
 *
 * Se guardan TODAS las huellas del pago abierto, no solo la última (hallazgo del
 * iPhone, 21-12): con una sola, tarjeta → SPEI → tarjeta le daba una llave nueva
 * al primer cobro, que quizá sí había llegado al servidor aunque se perdió la
 * respuesta, y salía otra orden sobre los mismos asientos. Una llave solo se suelta
 * cuando ya no puede servir: la orden que el banco dio por fallida
 * (`soltarIntentoDeOrden`) o los lugares ya no existen (`clearCheckoutAttempt`).
 */

const STORAGE_KEY = 'boletera_checkout_attempts';
/** Formato anterior: una sola llave. Se borra al escribir el nuevo. */
const LEGACY_KEY = 'boletera_checkout_attempt';
/** Un pago abierto no pasa de un puñado de combinaciones (método × meses × cupón). */
const MAX_INTENTOS = 12;
/** Higiene: los lugares apartados caducan en minutos, una huella más vieja ya no puede repetirse. */
const VIGENCIA_MS = 6 * 60 * 60 * 1000;

type StoredAttempt = {
  fingerprint: string;
  key: string;
  /** Orden que creó este intento, cuando la respuesta llegó. */
  publicId?: string;
  at: number;
};

function leer(): StoredAttempt[] {
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  const limite = Date.now() - VIGENCIA_MS;
  return parsed.filter(
    (x): x is StoredAttempt =>
      typeof x === 'object' &&
      x !== null &&
      typeof (x as StoredAttempt).fingerprint === 'string' &&
      typeof (x as StoredAttempt).key === 'string' &&
      typeof (x as StoredAttempt).at === 'number' &&
      (x as StoredAttempt).at >= limite
  );
}

function escribir(intentos: StoredAttempt[]): void {
  window.sessionStorage.removeItem(LEGACY_KEY);
  if (!intentos.length) {
    window.sessionStorage.removeItem(STORAGE_KEY);
    return;
  }
  // Si se pasa del tope se van las más viejas, nunca la que se acaba de crear.
  const recientes = [...intentos].sort((a, b) => a.at - b.at).slice(-MAX_INTENTOS);
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(recientes));
}

function randomKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

/**
 * Huella del intento: todo lo que, si cambia, tiene que producir otra orden.
 * Los holds se ordenan para que reordenar la selección no invente un intento
 * nuevo.
 */
export function checkoutFingerprint(input: {
  eventId: string;
  holdIds: string[];
  paymentMethod: string;
  promotionCode?: string;
  /** Tipos de comprador: si cambian, es otra compra (otro total) y otra llave. */
  buyerTypes?: { buyerTypeId: string; offerId: string; quantity: number }[];
  /** Meses sin intereses (solo tarjeta, más de 1): otro plan es otro cobro y otra llave. */
  installments?: number;
}): string {
  const types = (input.buyerTypes ?? [])
    .filter((t) => t.quantity > 0)
    .map((t) => `${t.offerId}:${t.buyerTypeId}:${t.quantity}`)
    .sort()
    .join(',');
  return [
    input.eventId,
    [...input.holdIds].sort().join(','),
    input.paymentMethod,
    input.promotionCode?.trim().toUpperCase() ?? '',
    ...(types ? [types] : []),
    ...(input.installments && input.installments > 1 ? [`msi${input.installments}`] : []),
  ].join('|');
}

/** Clave para esta huella: la misma mientras el pago siga abierto, aunque en medio se pruebe otro método. */
export function getCheckoutIdempotencyKey(fingerprint: string): string {
  if (typeof window === 'undefined') return randomKey();
  try {
    const intentos = leer();
    const guardado = intentos.find((i) => i.fingerprint === fingerprint);
    if (guardado) return guardado.key;
    const nuevo: StoredAttempt = { fingerprint, key: randomKey(), at: Date.now() };
    escribir([...intentos, nuevo]);
    return nuevo.key;
  } catch {
    return randomKey();
  }
}

/**
 * La orden ya existe: se anota de quién es la llave, para soltarla solo si esa orden muere. La llave NO se borra:
 * si el comprador regresa y vuelve a tocar «Pagar» con lo mismo, el API devuelve esta orden y no abre otra.
 */
export function registrarOrdenDeIntento(fingerprint: string, publicId: string): void {
  if (typeof window === 'undefined' || !publicId) return;
  try {
    const intentos = leer();
    const i = intentos.find((x) => x.fingerprint === fingerprint);
    if (!i || i.publicId === publicId) return;
    i.publicId = publicId;
    escribir(intentos);
  } catch {
    /* nada que hacer */
  }
}

/** Estados de una orden que ya no cobra ni se puede retomar: el banco la dio por fallida o se canceló. */
export function ordenMuerta(status: string | null | undefined): boolean {
  return status === 'FAILED' || status === 'CANCELLED';
}

/**
 * Suelta la llave de una orden muerta: repetir esa llave devolvería una orden que ya no sirve, y el comprador
 * tiene que poder intentarlo de nuevo con una orden nueva. Las llaves de las demás huellas se quedan.
 */
export function soltarIntentoDeOrden(publicId: string): void {
  if (typeof window === 'undefined' || !publicId) return;
  try {
    const intentos = leer();
    const quedan = intentos.filter((i) => i.publicId !== publicId);
    if (quedan.length !== intentos.length) escribir(quedan);
  } catch {
    /* nada que hacer */
  }
}

/** Los lugares ya no existen (vencieron o se soltaron): ninguna huella de este pago puede volver a servir. */
export function clearCheckoutAttempt(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(LEGACY_KEY);
  } catch {
    /* nada que hacer */
  }
}
