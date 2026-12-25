/**
 * Boleto regalado o vendido: la lista de puerta trae en `rk` sus claves que ya no abren. Sin red, con ellas se reconoce
 * el QR de quien lo dio. Mismo cálculo que el servidor (`access.revoked-keys.ts`): ventanas de 15 s, una hora hacia
 * atrás (capturas) y dos minutos adelante. Las claves no sirven para entrar, solo para rechazar.
 */
const ROTATION_SECONDS = 15;
const WINDOWS_BACK = 240;
const WINDOWS_AHEAD = 8;
const SIGNATURE_HEX_LENGTH = 32;

export async function firmadoConClaveRevocada(
  ticketId: string,
  eventId: string,
  signature: string | undefined,
  keys: string[] | undefined,
  atMs: number
): Promise<boolean> {
  const given = signature?.startsWith('v2.') ? signature.slice(3) : signature;
  const subtle = globalThis.crypto?.subtle;
  if (!given || given.length !== SIGNATURE_HEX_LENGTH || !keys?.length || !subtle) return false;

  const center = Math.floor(atMs / (ROTATION_SECONDS * 1000));
  const encoder = new TextEncoder();
  for (const hex of keys) {
    const bytes = new Uint8Array((hex.match(/[0-9a-f]{2}/gi) ?? []).map((b) => parseInt(b, 16)));
    if (!bytes.length) continue;
    const key = await subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ]);
    for (let w = center - WINDOWS_BACK; w <= center + WINDOWS_AHEAD; w += 1) {
      const mac = await subtle.sign('HMAC', key, encoder.encode(`v2:${ticketId}:${eventId}:${w}`));
      const expected = Array.from(new Uint8Array(mac, 0, SIGNATURE_HEX_LENGTH / 2), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('');
      if (expected === given) return true;
    }
  }
  return false;
}
