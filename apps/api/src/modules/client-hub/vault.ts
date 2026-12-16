import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * Bóveda de contraseñas de cuentas de punto (docs/SALAS-Y-ACCESOS.md §5). AES-256-GCM con la llave `VAULT_KEY` del
 * entorno (nunca en la base): 32 bytes en base64 o hex. Cualquier otro texto se acepta como frase y se deriva con
 * SHA-256, para que un entorno de pruebas no tenga que fabricar bytes exactos.
 * `VAULT_KEY_VERSION` permite rotar: cada secreto guarda la versión con que se cifró.
 */

export type Sealed = { ciphertext: string; iv: string; tag: string; keyVersion: number };

export class VaultUnavailableError extends Error {
  constructor() {
    super('La bóveda no tiene llave (VAULT_KEY).');
  }
}

export function vaultKey(raw = process.env.VAULT_KEY): Buffer | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  const b64 = Buffer.from(value, 'base64');
  if (b64.length === 32 && /^[A-Za-z0-9+/]+=*$/.test(value)) return b64;
  return createHash('sha256').update(value, 'utf8').digest();
}

export function vaultKeyVersion(): number {
  const v = Number(process.env.VAULT_KEY_VERSION);
  return Number.isInteger(v) && v > 0 ? v : 1;
}

export function seal(plain: string, key = vaultKey()): Sealed {
  if (!key) throw new VaultUnavailableError();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    keyVersion: vaultKeyVersion(),
  };
}

export function open(sealed: Pick<Sealed, 'ciphertext' | 'iv' | 'tag'>, key = vaultKey()): string {
  if (!key) throw new VaultUnavailableError();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(sealed.tag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** Contraseña fuerte y dictable: 16 caracteres sin 0/O ni 1/l/I, con mayúscula, minúscula, dígito y símbolo. */
export function strongPassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '#$%*+-=?@';
  const all = upper + lower + digits + symbols;
  const pick = (set: string) => set[randomBytes(1)[0]! % set.length]!;
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  // Barajar (Fisher–Yates) con bytes aleatorios.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0]! % (i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}
