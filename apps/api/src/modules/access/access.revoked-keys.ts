import { deriveTicketKeyHex, QR_ROTATION_SECONDS } from '@boletera/crypto';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Claves de boleto que ya no abren (25-12-2026). Al regalar o vender sube `Ticket.keyEpoch`: la clave anterior la
 * sigue teniendo en el teléfono quien lo dio. La puerta sin internet la necesita para reconocerla y decir que no,
 * también la que no baja claves vigentes (escáner web, día distinto). No sirven para entrar: solo para rechazar.
 */

/** Tope de seguridad: viajan todas las versiones anteriores, pasar el boleto muchas veces no revive la primera. */
const REVOKED_KEYS_MAX = 200;
/** Ventanas de 15 s que se miran alrededor del escaneo: una hora hacia atrás (capturas) y dos minutos adelante. */
export const REVOKED_WINDOWS_BACK = 240;
export const REVOKED_WINDOWS_AHEAD = 8;

export function revokedKeysFor(
  ticketId: string,
  eventId: string,
  secret: string,
  keyEpoch: number | null | undefined
): string[] {
  const current = keyEpoch ?? 0;
  const keys: string[] = [];
  for (let epoch = current - 1; epoch >= 0 && keys.length < REVOKED_KEYS_MAX; epoch -= 1) {
    keys.push(deriveTicketKeyHex(ticketId, eventId, secret, epoch));
  }
  return keys;
}

/** ¿La firma del QR (`v2.<hex>`) se hizo con una de esas claves cerca de esa hora? */
export function signedWithRevokedKey(
  ticketId: string,
  eventId: string,
  signature: string,
  keys: string[],
  at: Date
): boolean {
  const given = Buffer.from(signature.startsWith('v2.') ? signature.slice(3) : signature, 'utf8');
  if (given.length !== 32 || keys.length === 0) return false;
  const center = Math.floor(at.getTime() / (QR_ROTATION_SECONDS * 1000));
  let matched = false;
  for (const hex of keys) {
    const key = Buffer.from(hex, 'hex');
    for (let w = center - REVOKED_WINDOWS_BACK; w <= center + REVOKED_WINDOWS_AHEAD; w += 1) {
      const expected = createHmac('sha256', key)
        .update(`v2:${ticketId}:${eventId}:${w}`)
        .digest('hex')
        .slice(0, 32);
      matched = timingSafeEqual(given, Buffer.from(expected, 'utf8')) || matched;
    }
  }
  return matched;
}
