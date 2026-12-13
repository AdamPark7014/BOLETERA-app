import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';
import type { SocialProvider } from './social-token.verifier';

/**
 * Ayudas SOLO para las pruebas de Google y Apple: generan un par de llaves RSA en la
 * propia prueba, publican la llave pública como un JWKS local y firman ID tokens con la
 * privada. Así se prueba la verificación real de la firma sin tocar la red ni usar
 * llaves de nadie.
 */

export const TEST_GOOGLE_AUDIENCE = 'test-web.apps.googleusercontent.test';
export const TEST_GOOGLE_ANDROID_AUDIENCE = 'test-android.apps.googleusercontent.test';
export const TEST_APPLE_AUDIENCE = 'mx.test.blackticket';

export interface TestIssuer {
  keySet: JWTVerifyGetKey;
  sign(
    provider: SocialProvider,
    claims?: Record<string, unknown>,
    options?: {
      subject?: string;
      audience?: string;
      issuer?: string;
      /** Segundos desde ahora; negativo = ya caducado. */
      expiresInSeconds?: number;
      /** Segundos atrás en que se emitió. */
      issuedAgoSeconds?: number;
      /** Firma con una llave distinta a la publicada. */
      withOtherKey?: boolean;
    }
  ): Promise<string>;
}

export async function createTestIssuer(): Promise<TestIssuer> {
  const pair = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const keySet = createLocalJWKSet({ keys: [jwk] });

  return {
    keySet,
    async sign(provider, claims = {}, options = {}) {
      const now = Math.floor(Date.now() / 1000);
      const issuedAt = now - (options.issuedAgoSeconds ?? 0);
      const issuer =
        options.issuer ??
        (provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com');
      const audience =
        options.audience ?? (provider === 'google' ? TEST_GOOGLE_AUDIENCE : TEST_APPLE_AUDIENCE);
      return new SignJWT({ ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(options.subject ?? 'sub-123')
        .setIssuedAt(issuedAt)
        .setExpirationTime(now + (options.expiresInSeconds ?? 600))
        .sign(options.withOtherKey ? other.privateKey : pair.privateKey);
    },
  };
}

/**
 * Tabla `SocialAuthProof` en memoria con la regla que importa: único por (kind, key), y
 * `deleteMany` que respeta `key`, `kind` y `expiresAt`. Se usa como `prisma.socialAuthProof`.
 */
export function createProofStore() {
  const rows: { kind: string; key: string; expiresAt: Date }[] = [];
  const store = {
    create: async ({ data }: { data: { kind: string; key: string; expiresAt: Date } }) => {
      if (rows.some((r) => r.kind === data.kind && r.key === data.key)) {
        const { Prisma } = await import('@prisma/client');
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      rows.push({ ...data });
      return data;
    },
    deleteMany: async ({
      where,
    }: {
      where: { kind?: string; key?: string; expiresAt?: { gt?: Date; lt?: Date } };
    }) => {
      let count = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        const r = rows[i];
        const match =
          (where.kind === undefined || r.kind === where.kind) &&
          (where.key === undefined || r.key === where.key) &&
          (!where.expiresAt?.gt || r.expiresAt > where.expiresAt.gt) &&
          (!where.expiresAt?.lt || r.expiresAt < where.expiresAt.lt);
        if (match) {
          rows.splice(i, 1);
          count += 1;
        }
      }
      return { count };
    },
  };
  return { rows, store };
}
