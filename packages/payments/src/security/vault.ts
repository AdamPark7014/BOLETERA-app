/**
 * Caja fuerte de llaves de pasarela (AES-256-GCM).
 *
 * Las llaves de cada cliente se guardan cifradas en la base; la llave maestra
 * vive solo en el servidor (PAYMENT_CREDENTIALS_KEY), nunca en el repositorio.
 * Formato: v1.<iv>.<tag>.<cifrado> en base64url. `aad` ata el cifrado al
 * registro: una fila copiada a otra cuenta no abre.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'v1';

function masterKey(raw = process.env.PAYMENT_CREDENTIALS_KEY): Buffer {
  const value = (raw ?? '').trim();
  if (value.length < 32) {
    throw new Error(
      'PAYMENT_CREDENTIALS_KEY falta o es corta (mínimo 32 caracteres). Genera una con: openssl rand -hex 32'
    );
  }
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  return createHash('sha256').update(value, 'utf8').digest();
}

export function isCredentialVaultReady(): boolean {
  try {
    masterKey();
    return true;
  } catch {
    return false;
  }
}

export function sealCredentials(
  credentials: Record<string, string>,
  aad: string,
  key?: string
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(key), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()]);
  return [PREFIX, iv, cipher.getAuthTag(), body]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

export function openCredentials(sealed: string, aad: string, key?: string): Record<string, string> {
  const [prefix, iv, tag, body] = sealed.split('.');
  if (prefix !== PREFIX || !iv || !tag || !body) {
    throw new Error('Llaves de pasarela con formato desconocido');
  }
  const decipher = createDecipheriv('aes-256-gcm', masterKey(key), Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const plain = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]);
  const parsed: unknown = JSON.parse(plain.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Llaves de pasarela ilegibles');
  }
  return parsed as Record<string, string>;
}
