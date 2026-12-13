import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  SocialTokenVerifier,
  type SocialClaims,
  type SocialProvider,
  type VerifyOptions,
} from './social-token.verifier';

/** Lo que acepta `verify`: lo mismo que el verificador, pero el nonce llega sin validar. */
export type ProofOptions = Omit<VerifyOptions, 'nonce'> & { nonce?: unknown };

/** Vida de un nonce emitido por el servidor. */
export const NONCE_TTL_SECONDS = 600;

/** Margen extra para guardar un token usado más allá de su `exp` (reloj del proveedor). */
const USED_TOKEN_GRACE_SECONDS = 120;

/** Cada cuánto, como mucho, se barren las pruebas caducadas (por proceso). */
const PURGE_EVERY_MS = 60_000;

const KIND_NONCE = 'nonce';
const KIND_TOKEN = 'token';

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** `SOCIAL_NONCE_REQUIRED` (por omisión true): solo `false`, `0`, `no` y `off` lo apagan. */
export function socialNonceRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.SOCIAL_NONCE_REQUIRED ?? '')
    .trim()
    .toLowerCase();
  return !['false', '0', 'no', 'off'].includes(raw);
}

/** El nonce que llega de la app: texto corto o nada. */
export function cleanNonce(value: unknown): string | undefined {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 256) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'INVALID_NONCE',
      message: 'El nonce no es válido.',
    });
  }
  return value;
}

/**
 * Verificación del ID token de Google/Apple + las pruebas de un solo uso.
 *
 * Además de la firma, la caducidad y el destinatario (que hace `SocialTokenVerifier`):
 *   - NONCE del servidor: la app lo pide con `POST /auth/social/nonce`, se lo pasa al
 *     proveedor y lo reenvía aquí; existe, no se había usado y se consume (una vez).
 *     Es lo que impide que un ID token robado se use en otra sesión de la app.
 *   - TOKEN de un solo uso: se guarda su `jti` (o su huella SHA-256) hasta su `exp`; el
 *     mismo token no se acepta dos veces aunque no lleve nonce.
 *
 * Todo vive en la tabla `SocialAuthProof`, así que vale entre réplicas del API y sobrevive
 * a un reinicio. No se guarda ningún nonce ni token en claro: solo su SHA-256.
 */
@Injectable()
export class SocialProofService {
  private readonly logger = new Logger(SocialProofService.name);
  private lastPurgeAt = 0;

  constructor(
    private prisma: PrismaService,
    private verifier: SocialTokenVerifier
  ) {}

  nonceRequired(): boolean {
    return socialNonceRequired();
  }

  /** Emite un nonce nuevo (32 bytes aleatorios) válido por 10 minutos y de un solo uso. */
  async issueNonce(now: Date = new Date()): Promise<{ nonce: string; expiresInSeconds: number }> {
    const nonce = randomBytes(32).toString('base64url');
    await this.prisma.socialAuthProof.create({
      data: {
        kind: KIND_NONCE,
        key: sha256(nonce),
        expiresAt: new Date(now.getTime() + NONCE_TTL_SECONDS * 1000),
      },
    });
    void this.purgeExpired(now);
    return { nonce, expiresInSeconds: NONCE_TTL_SECONDS };
  }

  /**
   * Verifica el ID token y consume sus pruebas de un solo uso.
   *
   * Errores: los del verificador (401/503) más `NONCE_REQUIRED` (400), `NONCE_INVALID`
   * (401: no existe, ya se usó o caducó) e `ID_TOKEN_REUSED` (401).
   */
  async verify(
    provider: SocialProvider,
    idToken: unknown,
    options: ProofOptions = {},
    now: Date = new Date()
  ): Promise<SocialClaims> {
    const nonce = cleanNonce(options.nonce);
    const claims = await this.verifier.verify(provider, idToken, { ...options, nonce });

    if (!nonce && this.nonceRequired()) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'NONCE_REQUIRED',
        message:
          'Falta el código de seguridad. Pídelo con POST /auth/social/nonce e inténtalo de nuevo.',
      });
    }
    if (nonce) await this.consumeNonce(nonce, now);
    await this.markTokenUsed(claims, now);
    return claims;
  }

  /** Borra el nonce si existe y no ha caducado. Solo una petición puede ganarlo. */
  private async consumeNonce(nonce: string, now: Date) {
    const { count } = await this.prisma.socialAuthProof.deleteMany({
      where: { kind: KIND_NONCE, key: sha256(nonce), expiresAt: { gt: now } },
    });
    if (count !== 1) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'NONCE_INVALID',
        message: 'El código de seguridad ya se usó o caducó. Inténtalo de nuevo.',
      });
    }
  }

  /** Registra el token como usado hasta su `exp`; si ya estaba registrado, es un reuso. */
  private async markTokenUsed(claims: SocialClaims, now: Date) {
    const identifier = claims.tokenId
      ? sha256(`${claims.provider}:${claims.tokenId}`)
      : claims.tokenHash;
    const expiresAt = new Date(
      Math.max(claims.expiresAt, Math.floor(now.getTime() / 1000)) * 1000 +
        USED_TOKEN_GRACE_SECONDS * 1000
    );
    try {
      await this.prisma.socialAuthProof.create({
        data: { kind: KIND_TOKEN, key: identifier, expiresAt },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new UnauthorizedException({
          statusCode: 401,
          code: 'ID_TOKEN_REUSED',
          message: 'Esa sesión de inicio ya se usó. Inténtalo de nuevo.',
        });
      }
      throw err;
    }
    void this.purgeExpired(now);
  }

  /** Limpieza oportunista de lo caducado (barata: índice por `expiresAt`). */
  private async purgeExpired(now: Date) {
    const t = now.getTime();
    if (t - this.lastPurgeAt < PURGE_EVERY_MS) return;
    this.lastPurgeAt = t;
    try {
      await this.prisma.socialAuthProof.deleteMany({ where: { expiresAt: { lt: now } } });
    } catch (err) {
      this.logger.warn(`No se pudo limpiar SocialAuthProof: ${(err as Error).message}`);
    }
  }
}
