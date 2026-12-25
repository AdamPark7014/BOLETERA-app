/**
 * Boleto regalado o vendido: la lista de puerta trae en `rk` sus claves que ya no abren. Sin red, de ese boleto no pasa
 * un QR sin firma ni uno firmado con una de ellas (mismo cálculo que el servidor, `access.revoked-keys.ts`: ventanas de
 * 15 s, un día hacia atrás por las capturas y dos minutos adelante). Las claves no sirven para entrar, solo para rechazar.
 */
const ROTATION_SECONDS = 15;
const WINDOWS_BACK = 5760;
const WINDOWS_AHEAD = 8;
const SIGNATURE_HEX_LENGTH = 32;
const BATCH = 128;
/** La forma de la firma que pone la app del comprador. */
const FIRMA_V2 = /^v2\.[0-9a-f]{32}$/;

export async function qrDeDuenoAnterior(
  ticketId: string,
  eventId: string,
  signature: string | undefined,
  keys: string[] | undefined,
  atMs: number
): Promise<boolean> {
  if (!keys?.length) return false;
  if (!signature || !FIRMA_V2.test(signature)) return true;
  const given = signature.slice(3);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;

  const center = Math.floor(atMs / (ROTATION_SECONDS * 1000));
  const encoder = new TextEncoder();
  for (const hex of keys) {
    const bytes = new Uint8Array((hex.match(/[0-9a-f]{2}/gi) ?? []).map((b) => parseInt(b, 16)));
    if (!bytes.length) continue;
    const key = await subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ]);
    // De la más nueva hacia atrás (las capturas suelen ser recientes), por tandas: firmando de una en una, un boleto
    // regalado tardaba casi un segundo por cada clave anterior.
    for (let top = center + WINDOWS_AHEAD; top >= center - WINDOWS_BACK; top -= BATCH) {
      const windows: number[] = [];
      for (let w = top; w > top - BATCH && w >= center - WINDOWS_BACK; w -= 1) windows.push(w);
      const macs = await Promise.all(
        windows.map((w) =>
          subtle.sign('HMAC', key, encoder.encode(`v2:${ticketId}:${eventId}:${w}`))
        )
      );
      const found = macs.some(
        (mac) =>
          Array.from(new Uint8Array(mac, 0, SIGNATURE_HEX_LENGTH / 2), (b) =>
            b.toString(16).padStart(2, '0')
          ).join('') === given
      );
      if (found) return true;
    }
  }
  return false;
}
