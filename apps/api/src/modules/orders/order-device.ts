import { createHash, createHmac, randomInt, timingSafeEqual } from 'crypto';
import { requireJwtSecret } from '../auth/jwt-secret';

/**
 * Teléfono confirmado para ver los boletos de una orden de invitado.
 *
 * Adam, 19-12-2026: «si no cualquiera con ese link puede entrar». El enlace del
 * correo (`accessToken`) sigue abriendo la compra, pero el QR, la cartera y el
 * PDF piden además este pase: se gana con un código de 6 dígitos que llega al
 * correo del comprador en el momento, o se entrega al crear la orden al mismo
 * navegador que compró. Quien solo tiene el enlace (reenviado, en una captura,
 * en el historial de otro) no ve el QR.
 *
 * Formato: `v1.<orderId>.<venceEnSegundos>.<firma>`; firma HMAC-SHA256 con una
 * clave derivada de `JWT_SECRET` (no se reutiliza la clave tal cual).
 */
export const DEVICE_TOKEN_TTL_S = 30 * 24 * 60 * 60;
export const DEVICE_CODE_TTL_S = 10 * 60;
export const DEVICE_CODE_MAX_ATTEMPTS = 5;
/** Encabezado con el que el navegador presenta el pase. */
export const DEVICE_HEADER = 'x-bt-device';
/** Código del 403 para que la tienda muestre «te mandamos un código». */
export const DEVICE_REQUIRED_CODE = 'DEVICE_VERIFICATION_REQUIRED';

function deviceKey(): Buffer {
  return createHmac('sha256', requireJwtSecret()).update('bt-order-device-v1').digest();
}

function sign(orderId: string, exp: number): string {
  return createHmac('sha256', deviceKey()).update(`${orderId}.${exp}`).digest('base64url');
}

export function issueDeviceToken(orderId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + DEVICE_TOKEN_TTL_S;
  return { deviceToken: `v1.${orderId}.${exp}.${sign(orderId, exp)}`, expiresAt: exp * 1000 };
}

export function verifyDeviceToken(
  token: string | null | undefined,
  orderId: string,
  now = Date.now()
): boolean {
  if (!token || token.length > 300) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || parts[1] !== orderId) return false;
  const exp = Number(parts[2]);
  if (!Number.isFinite(exp) || exp * 1000 <= now) return false;
  const given = Buffer.from(parts[3]);
  const expected = Buffer.from(sign(orderId, exp));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function newDeviceCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** El código se guarda con hash y ligado a la orden: un volcado de Redis no lo revela. */
export function hashDeviceCode(orderId: string, code: string): string {
  return createHash('sha256').update(`${orderId}:${code}`).digest('hex');
}

export function deviceCodeMatches(orderId: string, code: string, expectedHash: string): boolean {
  const a = Buffer.from(hashDeviceCode(orderId, code));
  const b = Buffer.from(expectedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}
