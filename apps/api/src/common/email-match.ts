/**
 * Comparar correos sin comodines (25-12-2026).
 *
 * Prisma traduce `equals` + `mode: 'insensitive'` a ILIKE **sin escapar**: `%` y `_` valen como comodines. Una cuenta
 * `%@dominio` recibía las claves de boletos ajenos y, al eliminarse, anonimizaba órdenes de otros; sin mala fe,
 * `ana_lopez@` caía en la cuenta de `ana.lopez@`.
 */

/** Dominio reservado (RFC 2606) de las cuentas que apartan compras de invitado; nadie lo puede registrar. */
export const GUEST_HOLDING_DOMAIN = '@guest.invalid';

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Filtro de Prisma «este correo, sin distinguir mayúsculas»: exacto, nunca un patrón. */
export function emailEquals(email: string | null | undefined) {
  return { equals: escapeLike(String(email ?? '').trim()), mode: 'insensitive' as const };
}

export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? '')
    .trim()
    .toLowerCase();
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeEmail(a);
  return !!left && left === normalizeEmail(b);
}

export function isGuestHoldingEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email).endsWith(GUEST_HOLDING_DOMAIN);
}
