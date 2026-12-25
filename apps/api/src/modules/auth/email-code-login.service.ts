import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { RedisService } from '../../common/redis.service';
import { emailEquals, isGuestHoldingEmail } from '../../common/email-match';
import { renderEmailDocument } from '../notification/email-layout';
import { loginCodeEmail } from '../notification/email-templates';
import { MailService } from '../notification/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { markEmailVerified } from './email-verification';

/** Vence en 10 minutos, 5 intentos por código. */
export const LOGIN_CODE_TTL_S = 10 * 60;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
/** Un código nuevo cada 45 s como mucho, y 5 por hora por correo. */
export const LOGIN_CODE_COOLDOWN_S = 45;
export const LOGIN_CODE_HOURLY_LIMIT = 5;

/** Misma respuesta exista o no la cuenta: no revela qué correos están registrados. */
export const LOGIN_CODE_SENT = {
  ok: true,
  message: 'Si el correo tiene cuenta, te mandamos un código de 6 dígitos.',
  expiresInSeconds: LOGIN_CODE_TTL_S,
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeLoginEmail(raw: unknown): string {
  const email = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 255) {
    throw new BadRequestException('Escribe un correo válido.');
  }
  return email;
}

export function newLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Con hash y ligado al correo: un volcado de Redis no revela el código. */
export function hashLoginCode(email: string, code: string): string {
  return createHash('sha256').update(`login:${email}:${code}`).digest('hex');
}

export function loginCodeMatches(email: string, code: string, expected: string): boolean {
  const a = Buffer.from(hashLoginCode(email, code));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

type StoredCode = { h: string; u: string };

/**
 * Entrar sin contraseña: código de 6 dígitos al correo (Adam, 20-12-2026).
 *
 * - Sin Redis no se manda ni se acepta código (503): en la memoria de una sola réplica
 *   el comprador lo teclearía y otra réplica diría que no existe.
 * - El límite por IP lo pone el controlador (`@Throttle`); aquí van el de 45 s y el de
 *   5 por hora por correo, que no dependen de la IP.
 * - Pedir un código para un correo sin cuenta responde lo mismo y no manda nada.
 */
@Injectable()
export class EmailCodeLoginService {
  private readonly logger = new Logger(EmailCodeLoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mail: MailService,
    private readonly auth: AuthService
  ) {}

  async requestCode(rawEmail: unknown) {
    const email = normalizeLoginEmail(rawEmail);
    this.requireRedis();

    // Los límites cuentan también para correos sin cuenta: si no, el tiempo de
    // respuesta y el 429 dirían cuáles existen.
    const cooldown = await this.redis.acquireLock(this.waitKey(email), '1', LOGIN_CODE_COOLDOWN_S);
    if (cooldown === 'TAKEN') return LOGIN_CODE_SENT;
    const sent = await this.redis.incrementWithTtl(this.hourKey(email), 1, 3600);
    if (sent === null) this.requireRedis(true);
    if ((sent ?? 0) > LOGIN_CODE_HOURLY_LIMIT) return LOGIN_CODE_SENT;

    // Las cuentas que apartan compras de invitado no son de nadie: no reciben códigos.
    const user = isGuestHoldingEmail(email)
      ? null
      : await this.prisma.user.findFirst({
          where: { email: emailEquals(email) },
          orderBy: { createdAt: 'asc' },
          select: { id: true, email: true, firstName: true, active: true },
        });

    const code = newLoginCode();
    // Sin cuenta se guarda un código que no abre nada (`u` vacío): si no, al verificar, «venció» contra «no coincide»
    // diría qué correos tienen cuenta.
    const stored: StoredCode = { h: hashLoginCode(email, code), u: user?.active ? user.id : '' };
    if (!(await this.redis.setJson(this.codeKey(email), stored, LOGIN_CODE_TTL_S))) {
      this.requireRedis(true);
    }
    await this.redis.del(this.triesKey(email));
    if (!user?.active) return LOGIN_CODE_SENT;

    const rendered = renderEmailDocument(
      loginCodeEmail({ firstName: user.firstName, code, minutes: LOGIN_CODE_TTL_S / 60 })
    );
    try {
      await this.mail.send({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (error) {
      await this.redis.del(this.codeKey(email));
      this.logger.error(`No salió el código de acceso: ${String(error)}`);
      throw new ServiceUnavailableException(
        'No pudimos mandar el código. Intenta de nuevo en un momento.'
      );
    }
    return LOGIN_CODE_SENT;
  }

  async verifyCode(rawEmail: unknown, rawCode: unknown) {
    const userId = await this.consumeCode(rawEmail, rawCode);
    const found = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!found?.active)
      throw new BadRequestException('El código venció o ya se usó. Pide uno nuevo.');
    // El código prueba que el correo es suyo. La primera vez se cierra lo que hubiera puesto otra persona
    // (ver `markEmailVerified`); ya verificada, entrar no cierra las otras sesiones.
    await markEmailVerified(this.prisma, userId);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date(), updatedAt: user.updatedAt },
    });
    return this.auth.issueSession(user);
  }

  /**
   * Revisa y quema el código (uso único). Devuelve el id de la cuenta a la que se mandó.
   * También lo usa «crear contraseña» en una cuenta que solo entraba con código.
   */
  async consumeCode(rawEmail: unknown, rawCode: unknown): Promise<string> {
    const email = normalizeLoginEmail(rawEmail);
    const code = String(rawCode ?? '').replace(/\D/g, '');
    if (code.length !== 6) throw new BadRequestException('Escribe los 6 dígitos del código.');
    this.requireRedis();

    const stored = await this.redis.getJson<StoredCode>(this.codeKey(email));
    if (!stored) throw new BadRequestException('El código venció o ya se usó. Pide uno nuevo.');

    // Contador atómico: intentos en paralelo no se saltan el tope.
    const attempts = await this.redis.incrementWithTtl(this.triesKey(email), 1, LOGIN_CODE_TTL_S);
    if (attempts === null) this.requireRedis(true);
    if ((attempts ?? 0) > LOGIN_CODE_MAX_ATTEMPTS) {
      await this.redis.del(this.codeKey(email));
      throw new BadRequestException('Demasiados intentos. Pide un código nuevo.');
    }
    if (!loginCodeMatches(email, code, stored.h) || !stored.u) {
      const left = LOGIN_CODE_MAX_ATTEMPTS - (attempts ?? 0);
      if (left <= 0) {
        await this.redis.del(this.codeKey(email));
        throw new BadRequestException('Demasiados intentos. Pide un código nuevo.');
      }
      throw new BadRequestException(
        `El código no coincide. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.`
      );
    }

    // Uso único.
    await this.redis.del(this.codeKey(email));
    await this.redis.del(this.triesKey(email));
    return stored.u;
  }

  private codeKey(email: string) {
    return `auth:logincode:${hashKey(email)}`;
  }

  private triesKey(email: string) {
    return `auth:logincode:tries:${hashKey(email)}`;
  }

  private waitKey(email: string) {
    return `auth:logincode:wait:${hashKey(email)}`;
  }

  private hourKey(email: string) {
    return `auth:logincode:hour:${hashKey(email)}`;
  }

  private requireRedis(failed = false) {
    if (failed || !this.redis.isReady) {
      throw new ServiceUnavailableException(
        'No podemos mandar códigos en este momento. Intenta en un minuto o entra con tu contraseña.'
      );
    }
  }
}

/** El correo no viaja en claro a las llaves de Redis. */
function hashKey(email: string) {
  return createHash('sha256').update(email).digest('hex').slice(0, 32);
}
