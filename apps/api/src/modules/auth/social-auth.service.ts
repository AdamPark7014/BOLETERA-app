import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, UserRole, type User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuditService } from '../../common/audit.service';
import { emailEquals } from '../../common/email-match';
import { isReviewAccount } from '../../common/review-accounts';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { claimHeldPurchases } from './email-verification';
import { InvitationsService } from './invitations.service';
import { invalidateUserAuthCache } from './jwt.strategy';
import { SocialProofService } from './social-proof.service';
import { type SocialClaims, type SocialProvider } from './social-token.verifier';

/** Cuerpo de `POST /auth/google` y `POST /auth/apple`. */
export interface SocialLoginInput {
  /** ID token que entregó el SDK de Google o de Apple en el teléfono. */
  idToken?: unknown;
  /** Nonce en claro que la app mandó al proveedor (opcional). */
  nonce?: unknown;
  /**
   * Apple entrega el nombre solo la PRIMERA vez que el usuario autoriza la app y
   * no viene dentro del token: la app lo reenvía aquí. Google sí lo trae en el
   * token; estos campos solo se usan si el token no lo trae.
   */
  firstName?: unknown;
  lastName?: unknown;
}

/** Nombre de respaldo cuando ni el token ni la app traen uno (Apple sin nombre). */
const DEFAULT_FIRST_NAME = 'Cliente';
const MAX_NAME_LENGTH = 80;

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Sin caracteres de control ni espacios repetidos; acotado como el registro normal.
  const text = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return text || null;
}

type Resolved = {
  user: User;
  created: boolean;
  linked: boolean;
  /** Se ligó a una cuenta con correo SIN verificar: se le quitó la contraseña y las sesiones. */
  reset: boolean;
};

/** Cuerpo de `POST /auth/identities` (ligar Google/Apple desde el perfil). */
export interface LinkIdentityInput {
  provider?: unknown;
  idToken?: unknown;
  nonce?: unknown;
  /** Contraseña actual: sin ella un token de sesión robado podría ligar otra cuenta. */
  password?: unknown;
}

/**
 * Entrar con Google o con Apple desde las apps.
 *
 * Autentica, no autoriza (misma regla que el SSO del panel, F2-02): una cuenta
 * nueva nace CUSTOMER sin organización —igual que el registro normal— y el único
 * ascenso posible es una invitación viva para ese correo.
 *
 * Orden de búsqueda:
 *   1. proveedor + `sub` (la identidad estable, tabla `UserIdentity`);
 *   2. correo VERIFICADO por el proveedor → se liga la identidad a esa cuenta, con tres
 *      salvaguardas:
 *        a. solo cuentas CUSTOMER: una cuenta de personal (ADMIN, SUPER_ADMIN, SCANNER,
 *           TAQUILLA…) nunca se liga sola por correo → 409 `LINK_REQUIRES_PASSWORD`; se
 *           liga con `POST /auth/identities` entrando con su contraseña;
 *        b. si el correo de esa cuenta NO estaba verificado, pudo registrarlo otra
 *           persona antes (toma de cuenta preparada): se le quita la contraseña, se
 *           revocan sus sesiones y se marca verificada (`auth.social.link_reset`);
 *        c. si hay más de una cuenta con ese correo (mayúsculas distintas) → 409, no se liga;
 *   3. si no hay ninguna, se crea la cuenta de comprador.
 */
@Injectable()
export class SocialAuthService {
  private readonly logger = new Logger(SocialAuthService.name);

  constructor(
    private prisma: PrismaService,
    private auth: AuthService,
    private invitations: InvitationsService,
    private proof: SocialProofService,
    private audit: AuditService
  ) {}

  async login(provider: SocialProvider, input: SocialLoginInput) {
    const claims = await this.proof.verify(provider, input?.idToken, { nonce: input?.nonce });

    let resolved: Resolved;
    try {
      resolved = await this.resolveUser(claims, input);
    } catch (err) {
      // Dos peticiones a la vez con la misma identidad nueva: la segunda choca con
      // el índice único. Se repite una vez y ya encuentra a la ganadora.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        resolved = await this.resolveUser(claims, input);
      } else {
        throw err;
      }
    }

    if (resolved.reset) {
      // Tira la caché del JWT: los tokens de antes del ligado dejan de servir ya.
      invalidateUserAuthCache(resolved.user.id);
      await this.record('auth.social.link_reset', resolved.user, provider, {
        reason: 'unverified_email',
      });
    } else if (resolved.created || resolved.linked) {
      await this.record(
        resolved.created ? 'auth.social.signup' : 'auth.social.link',
        resolved.user,
        provider
      );
    }

    // Misma regla que el SSO del panel: lo único que eleva un rol es una invitación viva.
    const user = await this.invitations.applyPendingInvitation(resolved.user);
    const session = await this.auth.issueSession(user);
    return { ...session, isNewAccount: resolved.created, passwordRemoved: resolved.reset };
  }

  /**
   * Liga un Google/Apple a la cuenta con sesión abierta (`POST /auth/identities`).
   *
   * Es el único camino para que una cuenta de personal use Google/Apple: exige la
   * contraseña actual, así que un token de sesión robado no basta. El correo de la
   * identidad puede ser distinto al de la cuenta (la persona ya se autenticó con su
   * contraseña); lo que no puede ser es una identidad que ya pertenece a otra cuenta.
   */
  async linkIdentity(userId: string, input: LinkIdentityInput) {
    const provider = input?.provider;
    if (provider !== 'google' && provider !== 'apple') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_PROVIDER',
        message: 'El proveedor debe ser google o apple.',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        active: true,
        password: true,
        identities: { select: { provider: true, subject: true } },
      },
    });
    if (!user || !user.active) throw new NotFoundException('Cuenta no encontrada');

    // 1. La persona demuestra que es la dueña de la cuenta (antes de gastar el token).
    if (!user.password) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'NO_REAUTH_METHOD',
        message:
          'Tu cuenta no tiene contraseña. Escribe a soporte para ligar otra cuenta de inicio de sesión.',
      });
    }
    if (typeof input.password !== 'string' || input.password.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'REAUTH_REQUIRED',
        message: 'Escribe tu contraseña para ligar la cuenta.',
        methods: ['password'],
      });
    }
    // 403 y no 401: las apps leen 401 como «sesión vencida» y cerrarían la sesión.
    if (!(await bcrypt.compare(input.password, user.password))) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'REAUTH_FAILED',
        message: 'La contraseña no es correcta.',
      });
    }

    // 2. El token del proveedor: firma, destinatario, nonce y uso único.
    let claims: SocialClaims;
    try {
      claims = await this.proof.verify(provider, input.idToken, { nonce: input.nonce });
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        const body = err.getResponse() as { code?: string; message?: string };
        throw new ForbiddenException({
          statusCode: 403,
          code: body.code ?? 'INVALID_ID_TOKEN',
          message: body.message ?? 'No pudimos verificar tu cuenta.',
        });
      }
      throw err;
    }

    // 3. Reglas de unicidad.
    const taken = await this.prisma.userIdentity.findUnique({
      where: { provider_subject: { provider, subject: claims.subject } },
      select: { userId: true },
    });
    if (taken) {
      if (taken.userId === user.id) return { ok: true, provider, linked: false };
      throw this.identityTaken(provider);
    }
    if (user.identities.some((i) => i.provider === provider)) {
      throw new ConflictException({
        statusCode: 409,
        code: 'IDENTITY_CONFLICT',
        message: `Tu cuenta ya tiene otra cuenta de ${this.label(provider)} ligada.`,
      });
    }

    try {
      await this.prisma.userIdentity.create({
        data: { userId: user.id, provider, subject: claims.subject, email: claims.email },
      });
    } catch (err) {
      // Otra petición la ligó en medio: los índices únicos son la última palabra.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw this.identityTaken(provider);
      }
      throw err;
    }

    await this.record('auth.social.link', { id: user.id }, provider, { via: 'profile' });
    return { ok: true, provider, linked: true };
  }

  private async resolveUser(claims: SocialClaims, input: SocialLoginInput): Promise<Resolved> {
    const { provider, subject } = claims;

    // 1. La identidad ya estaba ligada.
    const identity = await this.prisma.userIdentity.findUnique({
      where: { provider_subject: { provider, subject } },
      include: { user: true },
    });
    if (identity) {
      this.assertActive(identity.user);
      await this.stampLogin(identity.user);
      return { user: identity.user, created: false, linked: false, reset: false };
    }

    // Sin identidad conocida hace falta un correo verificado para saber quién es.
    if (!claims.email || !claims.emailVerified) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'EMAIL_REQUIRED',
        message:
          provider === 'apple'
            ? 'Apple no nos compartió un correo. En Ajustes > tu nombre > Contraseña y seguridad > Apps que usan Apple ID, quita Black Ticket e inténtalo de nuevo.'
            : 'Google no nos compartió un correo verificado.',
      });
    }

    // 2. Una cuenta con ese correo. `User.email` es único solo con esas mayúsculas: se
    // piden dos para detectar duplicados que solo difieren en mayúsculas y no ligar a ciegas.
    const matches = await this.prisma.user.findMany({
      where: { email: emailEquals(claims.email) },
      include: { identities: { where: { provider }, select: { id: true } } },
      take: 2,
    });
    if (matches.length > 1) {
      throw new ConflictException({
        statusCode: 409,
        code: 'AMBIGUOUS_EMAIL',
        message:
          'Hay más de una cuenta con ese correo. Entra con tu contraseña o escribe a soporte.',
      });
    }
    const existing = matches[0];
    if (existing) return this.linkExisting(existing, claims);

    // 3. Cuenta nueva de comprador (igual que el registro normal: sin organización).
    const created = await this.prisma.user.create({
      data: {
        email: claims.email,
        firstName: claims.givenName ?? cleanName(input?.firstName) ?? DEFAULT_FIRST_NAME,
        lastName: claims.familyName ?? cleanName(input?.lastName) ?? '',
        role: UserRole.CUSTOMER,
        organizationId: null,
        password: null,
        provider,
        providerId: subject,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        lastLogin: new Date(),
        active: true,
        identities: { create: { provider, subject, email: claims.email } },
      },
    });
    // Lo que compró como invitada o le vendieron en caja antes de tener cuenta.
    await claimHeldPurchases(this.prisma, created.id, created.email);
    return { user: created, created: true, linked: false, reset: false };
  }

  /** Liga la identidad a la cuenta que ya tiene ese correo (reglas a, b y c de arriba). */
  private async linkExisting(
    existing: User & { identities: { id: string }[] },
    claims: SocialClaims
  ): Promise<Resolved> {
    const { provider, subject } = claims;
    this.assertActive(existing);

    // a. Las cuentas de personal no se ligan solas por correo: ADMIN, SUPER_ADMIN y los roles de
    // puerta o de finanzas dan poder; el correo verificado por Google/Apple no es contraseña.
    if (existing.role !== UserRole.CUSTOMER) {
      await this.record('auth.social.link_blocked', existing, provider, { role: existing.role });
      throw new ConflictException({
        statusCode: 409,
        code: 'LINK_REQUIRES_PASSWORD',
        message:
          'Esta cuenta tiene permisos de la organización. Entra con tu contraseña y liga tu cuenta desde tu perfil.',
      });
    }

    // Sin el correo verificado, lo que haya ligado la cuenta no prueba nada (ver b).
    const unproven = !existing.emailVerified && !isReviewAccount(existing.email);

    // Si esa cuenta ya tiene OTRO Google/Apple ligado, un `sub` distinto con el mismo
    // correo puede ser una cuenta reasignada: no se liga a ciegas.
    if (!unproven && existing.identities.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'IDENTITY_CONFLICT',
        message: `Este correo ya está ligado a otra cuenta de ${this.label(provider)}.`,
      });
    }

    const now = new Date();
    const { identities: _ignored, ...base } = existing;
    const identity = { create: { provider, subject, email: claims.email } };

    // b. Correo sin verificar = alguien pudo registrarlo con su propia contraseña antes que
    // la dueña real. Esa persona NO conserva ningún acceso: sin contraseña, sin 2FA ni CLABE
    // que ella haya puesto, sin sesiones; `updatedAt` se mueve y con eso caducan sus tokens.
    if (unproven) {
      const [, , , linked] = await this.prisma.$transaction([
        this.prisma.session.deleteMany({ where: { userId: existing.id } }),
        this.prisma.pushDevice.deleteMany({ where: { userId: existing.id } }),
        this.prisma.userIdentity.deleteMany({ where: { userId: existing.id } }),
        this.prisma.user.update({
          where: { id: existing.id },
          data: {
            password: null,
            passwordResetToken: null,
            passwordResetAt: null,
            twoFactorEnabled: false,
            twoFactorSecret: null,
            resalePayoutClabe: null,
            resalePayoutClabeAt: null,
            emailVerified: true,
            emailVerifiedAt: now,
            lastLogin: now,
            identities: identity,
          },
        }),
      ]);
      await claimHeldPurchases(this.prisma, existing.id, existing.email);
      return { user: { ...base, ...linked }, created: false, linked: true, reset: true };
    }

    const linked = await this.prisma.user.update({
      where: { id: existing.id },
      data: {
        emailVerified: true,
        emailVerifiedAt: existing.emailVerifiedAt ?? now,
        lastLogin: now,
        // Ligar una identidad no revoca las demás sesiones (ver AuthService.login).
        updatedAt: existing.updatedAt,
        identities: identity,
      },
    });
    return { user: { ...base, ...linked }, created: false, linked: true, reset: false };
  }

  private label(provider: SocialProvider) {
    return provider === 'apple' ? 'Apple' : 'Google';
  }

  private identityTaken(provider: SocialProvider) {
    return new ConflictException({
      statusCode: 409,
      code: 'IDENTITY_TAKEN',
      message: `Esa cuenta de ${this.label(provider)} ya está ligada a otro usuario.`,
    });
  }

  private assertActive(user: Pick<User, 'active'>) {
    if (!user.active) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'ACCOUNT_INACTIVE',
        message: 'Esta cuenta ya no está activa.',
      });
    }
  }

  /** Sella `lastLogin` sin mover `updatedAt` (entrar no revoca las otras sesiones). */
  private async stampLogin(user: User) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date(), updatedAt: user.updatedAt },
    });
  }

  /** Bitácora sin datos personales: solo quién (id), qué y con qué proveedor. */
  private async record(
    action: string,
    user: Pick<User, 'id'>,
    provider: SocialProvider,
    extra: Record<string, unknown> = {}
  ) {
    try {
      await this.audit.log({
        action,
        entityType: 'User',
        entityId: user.id,
        userId: user.id,
        metadata: { provider, ...extra },
      });
    } catch (err) {
      // La bitácora nunca debe impedir que alguien entre.
      this.logger.warn(`No se pudo registrar ${action}: ${(err as Error).message}`);
    }
  }
}
