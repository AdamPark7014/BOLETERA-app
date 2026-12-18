/**
 * Código temporal (TOTP, RFC 6238) a partir de la semilla «API TOTP».
 *
 * Es el estándar de las apps de autenticación: semilla en base32, ventana de
 * 30 s, 6 dígitos, HMAC-SHA1. Si la documentación de CentumPay pide otros
 * valores, se cambian en `contract.ts`, no aquí.
 */
import { createHmac } from 'node:crypto';

export type TotpOptions = {
  digits?: number;
  periodSeconds?: number;
  algorithm?: 'sha1' | 'sha256' | 'sha512';
  /** Milisegundos; por defecto, ahora. */
  now?: number;
};

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const idx = BASE32.indexOf(char);
    if (idx < 0) throw new Error('La semilla TOTP no es base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

export function totpCode(seedBase32: string, options: TotpOptions = {}): string {
  const digits = options.digits ?? 6;
  const period = options.periodSeconds ?? 30;
  const counter = Math.floor((options.now ?? Date.now()) / 1000 / period);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac(options.algorithm ?? 'sha1', decodeBase32(seedBase32))
    .update(message)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, '0');
}
