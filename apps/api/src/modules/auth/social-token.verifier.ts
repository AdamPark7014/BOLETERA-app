import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Verificación de los ID token de Google y Apple que mandan las apps.
 *
 * El teléfono ya hizo el inicio de sesión con el SDK del proveedor y nos entrega el
 * ID token. Aquí NO se confía en nada que no venga firmado: se comprueba la firma
 * contra las llaves públicas oficiales del proveedor (JWKS), el emisor, el
 * destinatario (`aud` = nuestros client IDs / bundle ID), la caducidad, que el
 * correo esté verificado y, si el teléfono mandó uno, el nonce.
 *
 * La configuración (qué audiencias valen) vive en variables de entorno:
 *   GOOGLE_CLIENT_IDS  lista separada por comas (web, Android, iOS)
 *   APPLE_AUDIENCES    lista separada por comas (bundle ID de la app y Service ID)
 * Sin ellas el proveedor responde 503: no se inventa ningún ID.
 */

export type SocialProvider = 'google' | 'apple';

export interface SocialClaims {
  provider: SocialProvider;
  /** `sub` firmado por el proveedor: la identidad estable. */
  subject: string;
  /** En minúsculas; null si el token no trae correo (Apple, a veces). */
  email: string | null;
  emailVerified: boolean;
  givenName: string | null;
  familyName: string | null;
  /** Emisión del token, en segundos epoch. */
  issuedAt: number | null;
  /** Caducidad del token (`exp`), en segundos epoch. */
  expiresAt: number;
  /** `jti` del token si el proveedor lo trae (Google y Apple casi nunca lo mandan). */
  tokenId: string | null;
  /** SHA-256 hexadecimal del token completo: sirve de identificador de uso único. */
  tokenHash: string;
}

export interface VerifyOptions {
  /** Nonce en claro que generó la app. Si viene, el token debe llevarlo. */
  nonce?: string;
  /**
   * Antigüedad máxima del token en segundos. Se usa en las acciones delicadas
   * (eliminar la cuenta) para exigir un inicio de sesión reciente.
   */
  maxAgeSeconds?: number;
}

interface ProviderConfig {
  label: string;
  jwksUrl: string;
  issuers: string[];
  /** Nombre de la variable con la lista de audiencias permitidas. */
  audienceEnv: string;
}

const PROVIDERS: Record<SocialProvider, ProviderConfig> = {
  google: {
    label: 'Google',
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    // Google firma con cualquiera de los dos formatos de emisor.
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    audienceEnv: 'GOOGLE_CLIENT_IDS',
  },
  apple: {
    label: 'Apple',
    jwksUrl: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    audienceEnv: 'APPLE_AUDIENCES',
  },
};

/** Tolerancia de reloj entre el servidor y el proveedor, en segundos. */
const CLOCK_TOLERANCE_SECONDS = 30;

/** Lista separada por comas → valores limpios y sin repetir. */
export function parseAudienceList(raw: string | undefined): string[] {
  return [
    ...new Set(
      String(raw ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];
}

/**
 * ¿Este proveedor tiene al menos una audiencia configurada en el entorno? Es lo que decide si «Entrar con Google/Apple»
 * puede funcionar de verdad. `GET /app/config` lo publica como booleano para que las apps escondan el botón que el
 * servidor no puede atender (nunca se publican las audiencias). Lee el entorno en cada llamada, no al arrancar.
 */
export function isSocialProviderConfigured(
  provider: SocialProvider,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return parseAudienceList(env[PROVIDERS[provider].audienceEnv]).length > 0;
}

/** Google manda booleano; Apple a veces manda la cadena "true". */
function truthyClaim(value: unknown): boolean {
  return value === true || value === 'true';
}

function textClaim(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Comparación en tiempo constante entre dos cadenas. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * El nonce del token es el que fijó la app. Google lo copia tal cual; en iOS la
 * app manda a Apple el SHA-256 en hexadecimal del nonce en claro. Se acepta
 * cualquiera de las dos formas.
 */
function nonceMatches(claim: unknown, rawNonce: string): boolean {
  if (typeof claim !== 'string' || !claim) return false;
  const hashed = createHash('sha256').update(rawNonce).digest('hex');
  return safeEqual(claim, rawNonce) || safeEqual(claim.toLowerCase(), hashed);
}

@Injectable()
export class SocialTokenVerifier {
  private keySets: Partial<Record<SocialProvider, JWTVerifyGetKey>> = {};

  /** Solo para pruebas: cambia el conjunto de llaves públicas de un proveedor. */
  useKeySet(provider: SocialProvider, keys: JWTVerifyGetKey): void {
    this.keySets[provider] = keys;
  }

  /** Audiencias permitidas leídas del entorno en cada llamada (no al arrancar). */
  audiences(provider: SocialProvider): string[] {
    return parseAudienceList(process.env[PROVIDERS[provider].audienceEnv]);
  }

  isConfigured(provider: SocialProvider): boolean {
    return isSocialProviderConfigured(provider);
  }

  async verify(
    provider: SocialProvider,
    idToken: unknown,
    options: VerifyOptions = {}
  ): Promise<SocialClaims> {
    const config = PROVIDERS[provider];
    const audiences = this.audiences(provider);
    if (audiences.length === 0) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'SOCIAL_LOGIN_NOT_CONFIGURED',
        message: `Entrar con ${config.label} todavía no está disponible. Usa tu correo y contraseña.`,
      });
    }

    if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) {
      throw this.invalid(provider, 'INVALID_ID_TOKEN');
    }

    let payload;
    try {
      const result = await jwtVerify(idToken, this.keySetFor(provider), {
        issuer: config.issuers,
        audience: audiences,
        // Los dos proveedores firman con RS256. Fijarlo evita que un token con
        // `alg` cambiado (none, HS256 con la llave pública) pase por válido.
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat', 'sub'],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        ...(options.maxAgeSeconds ? { maxTokenAge: options.maxAgeSeconds } : {}),
      });
      payload = result.payload;
    } catch (err) {
      if (err instanceof joseErrors.JWTExpired) {
        throw this.invalid(
          provider,
          'ID_TOKEN_EXPIRED',
          'Tu sesión con {P} caducó. Inténtalo de nuevo.'
        );
      }
      if (err instanceof joseErrors.JWTClaimValidationFailed && err.claim === 'iat') {
        throw this.invalid(
          provider,
          'ID_TOKEN_EXPIRED',
          'Tu sesión con {P} caducó. Inténtalo de nuevo.'
        );
      }
      // Firma mala, emisor o audiencia equivocados, token mal formado, llaves no
      // disponibles… todo se responde igual: no se le explica nada a un atacante.
      throw this.invalid(provider, 'INVALID_ID_TOKEN');
    }

    const subject = textClaim(payload.sub);
    if (!subject) throw this.invalid(provider, 'INVALID_ID_TOKEN');

    if (options.nonce) {
      if (!nonceMatches(payload.nonce, options.nonce)) {
        throw this.invalid(provider, 'NONCE_MISMATCH');
      }
    }

    const email = textClaim(payload.email)?.toLowerCase() ?? null;
    const emailVerified = truthyClaim(payload.email_verified);
    // Un correo sin verificar no demuestra nada: ni se liga a una cuenta ni crea una.
    if (email && !emailVerified) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'EMAIL_NOT_VERIFIED',
        message: `Tu correo de ${config.label} no está verificado. Verifícalo con ${config.label} e inténtalo de nuevo.`,
      });
    }

    return {
      provider,
      subject,
      email,
      emailVerified,
      givenName: textClaim(payload.given_name),
      familyName: textClaim(payload.family_name),
      issuedAt: typeof payload.iat === 'number' ? payload.iat : null,
      expiresAt: typeof payload.exp === 'number' ? payload.exp : 0,
      tokenId: textClaim(payload.jti),
      tokenHash: createHash('sha256').update(idToken).digest('hex'),
    };
  }

  private keySetFor(provider: SocialProvider): JWTVerifyGetKey {
    let keys = this.keySets[provider];
    if (!keys) {
      // `createRemoteJWKSet` guarda las llaves en memoria y las vuelve a pedir
      // solo si llega un `kid` desconocido (con enfriamiento), así que no hay una
      // petición a Google/Apple por cada inicio de sesión.
      keys = createRemoteJWKSet(new URL(PROVIDERS[provider].jwksUrl), {
        timeoutDuration: 5_000,
      });
      this.keySets[provider] = keys;
    }
    return keys;
  }

  private invalid(provider: SocialProvider, code: string, message?: string) {
    const label = PROVIDERS[provider].label;
    return new UnauthorizedException({
      statusCode: 401,
      code,
      message: (message ?? 'No pudimos verificar tu cuenta de {P}. Inténtalo de nuevo.').replace(
        '{P}',
        label
      ),
    });
  }
}
