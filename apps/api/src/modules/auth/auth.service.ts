import {
  ConflictException,
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { modulosDe } from '@boletera/shared';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { InvitationsService } from './invitations.service';
import { invalidateUserAuthCache } from './jwt.strategy';
import { PermissionsService } from './permissions.service';
import { claimHeldPurchases, markEmailVerified } from './email-verification';
import { emailEquals, isGuestHoldingEmail } from '../../common/email-match';
import { isExemptFromCode } from '../../common/review-accounts';
import { emailNotVerifiedBody } from '../../common/ticket-holder';
import { isDevRuntime } from '../../common/runtime';

/**
 * Alias multi-tenant de Azure AD: aceptan CUALQUIER tenant del mundo (o
 * cuentas personales). Con ellos, "iniciar sesión con Microsoft" deja de
 * identificar a la empresa del promotor. Se rechazan explícitamente.
 */
const MICROSOFT_MULTI_TENANT_ALIASES = ['common', 'organizations', 'consumers'];

/**
 * Valida y normaliza el alta de un comprador. La app exige cuenta para comprar
 * (como Ticketmaster: correo y celular), así que aquí se cierra lo que antes
 * pasaba sin revisar: contraseña de un carácter, nombre vacío, correo sin @.
 */
export function validateRegistration(data: {
  email?: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  acceptTerms?: boolean;
}) {
  // Auditoría 19-12-2026: el correo se guardaba con sus mayúsculas y el índice único
  // distingue mayúsculas; «Victima@x.com» abría una cuenta nueva que heredaba boletos,
  // transferencias y reventas de «victima@x.com» (todo lo demás compara en minúsculas).
  const email = String(data.email ?? '')
    .trim()
    .toLowerCase();
  const firstName = String(data.firstName ?? '').trim();
  const lastName = String(data.lastName ?? '').trim();
  const password = String(data.password ?? '');
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
    email.length > 255 ||
    isGuestHoldingEmail(email)
  ) {
    throw new BadRequestException('Escribe un correo válido.');
  }
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80) {
    throw new BadRequestException('Escribe tu nombre y apellido.');
  }
  if (password.length < 8 || password.length > 128) {
    throw new BadRequestException('La contraseña necesita 8 caracteres o más.');
  }
  if (data.acceptTerms === false) {
    throw new BadRequestException(
      'Para crear tu cuenta acepta los términos y el aviso de privacidad.'
    );
  }
  let phone: string | null = null;
  if (data.phone != null && String(data.phone).trim() !== '') {
    const digits = String(data.phone).replace(/\D/g, '');
    const national = digits.length === 12 && digits.startsWith('52') ? digits.slice(2) : digits;
    if (national.length !== 10) {
      throw new BadRequestException('El celular lleva 10 dígitos.');
    }
    phone = `+52${national}`;
  }
  return { email, firstName, lastName, password, phone };
}

/**
 * Alta sin contraseña (Adam, 20-12-2026): nombre completo y correo; el celular es
 * opcional hasta el primer pago. La cuenta se abre con el código que llega al correo.
 */
export function validatePasswordlessRegistration(data: {
  email?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  acceptTerms?: boolean;
}) {
  const email = String(data.email ?? '')
    .trim()
    .toLowerCase();
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
    email.length > 255 ||
    isGuestHoldingEmail(email)
  ) {
    throw new BadRequestException('Escribe un correo válido.');
  }
  const full = String(data.fullName ?? [data.firstName, data.lastName].filter(Boolean).join(' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!full || full.length > 160) throw new BadRequestException('Escribe tu nombre completo.');
  const [firstName, ...rest] = full.split(' ');
  const lastName = rest.join(' ');
  if (firstName.length > 80 || lastName.length > 80) {
    throw new BadRequestException('Escribe tu nombre completo.');
  }
  if (data.acceptTerms === false) {
    throw new BadRequestException(
      'Para crear tu cuenta acepta los términos y el aviso de privacidad.'
    );
  }
  let phone: string | null = null;
  if (data.phone != null && String(data.phone).trim() !== '') {
    const digits = String(data.phone).replace(/\D/g, '');
    const national = digits.length === 12 && digits.startsWith('52') ? digits.slice(2) : digits;
    if (national.length !== 10) throw new BadRequestException('El celular lleva 10 dígitos.');
    phone = `+52${national}`;
  }
  return { email, firstName, lastName, phone };
}

export const REFRESH_TOKEN_PURPOSE = 'refresh';

/** Vida del token de renovación: 30 días por omisión (`JWT_REFRESH_EXPIRATION`). */
export function refreshTokenTtl(): JwtSignOptions['expiresIn'] {
  return (process.env.JWT_REFRESH_EXPIRATION || '30d') as JwtSignOptions['expiresIn'];
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private notifications: NotificationService,
    private invitations: InvitationsService,
    private permissions: PermissionsService
  ) {}

  /** Sella el último acceso sin mover `updatedAt`, y sin regresarlo si la cuenta cambió mientras se entraba. */
  private async stampLogin(user: { id: string; updatedAt: Date }) {
    try {
      await this.prisma.user.update({
        where: { id: user.id, updatedAt: user.updatedAt },
        data: { lastLogin: new Date(), updatedAt: user.updatedAt },
      });
    } catch (error) {
      // P2025: la cuenta cambió entretanto; no se sella.
      if ((error as { code?: string })?.code !== 'P2025') throw error;
    }
  }

  async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findFirst({
      where: { email: emailEquals(email) },
      orderBy: { createdAt: 'asc' },
    });
    if (!user?.password || !user.active) throw new UnauthorizedException('Invalid credentials');
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) throw new UnauthorizedException('Invalid credentials');
    return user;
  }

  async login(email: string, password: string) {
    // La sesión queda fechada desde que se leyó la cuenta: si el correo se verifica mientras se compara la
    // contraseña, esa sesión ya no vale (`predatesVerification`).
    const issuedAt = Date.now();
    const user = await this.validateUser(email, password);
    // JwtStrategy invalida los tokens emitidos antes del último `updatedAt` de
    // User (F2-07: cambio de rol, baja, reset). Sellar `lastLogin` NO es un
    // cambio de cuenta: se conserva `updatedAt` explícitamente (Prisma respeta
    // un valor dado en @updatedAt). Sin esto, entrar en otro dispositivo o
    // pestaña revocaba todas las demás sesiones del mismo usuario.
    // El sello sigue antes de firmar por si algún día deja de preservarse.
    await this.stampLogin(user);
    return this.issueSession(user, { issuedAt });
  }

  /**
   * Sesión de la app o del panel: el token de acceso y el usuario, con la forma
   * exacta que devuelve `login`. Lo comparten el inicio de sesión normal y los de
   * Google y Apple (`SocialAuthService`) para que las apps lean una sola respuesta.
   */
  async issueSession(
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      role: UserRole;
      organizationId: string | null;
      emailVerified?: boolean;
    },
    options: { issuedAt?: number } = {}
  ) {
    const org = user.organizationId
      ? await this.prisma.organization.findUnique({
          where: { id: user.organizationId },
          select: { name: true },
        })
      : null;
    // `iatms`: emisión con milisegundos, para cerrar las sesiones anteriores a que la dueña del correo lo probara.
    const iatms = options.issuedAt ?? Date.now();
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      iatms,
    };
    const accessToken = this.jwt.sign(payload);
    // Renovar sin volver a entrar (Adam, 20-12-2026: un turno largo caía en «entra de
    // nuevo» a las 2 h). Token aparte, de propósito único: JwtStrategy lo rechaza como
    // acceso y `auth/refresh` lo cambia una sola vez por un par nuevo.
    const refreshToken = this.jwt.sign(
      { sub: user.id, purpose: REFRESH_TOKEN_PURPOSE, jti: randomBytes(16).toString('hex'), iatms },
      { expiresIn: refreshTokenTtl() }
    );
    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        organizationId: user.organizationId,
        organizationName: org?.name ?? null,
        emailVerified: !!user.emailVerified,
      },
    };
  }

  async register(data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    /** Celular; en México 10 dígitos (se guarda como +52XXXXXXXXXX). */
    phone?: string;
    /** La app manda `true`; `false` explícito se rechaza. La web vieja no lo manda. */
    acceptTerms?: boolean;
  }) {
    const input = validateRegistration(data);
    const exists = await this.prisma.user.findFirst({
      where: { email: emailEquals(input.email) },
      select: { id: true },
    });
    if (exists) throw new ConflictException('Ese correo ya tiene cuenta. Entra con tu contraseña.');
    const hash = await bcrypt.hash(input.password, 10);
    await this.prisma.user.create({
      data: {
        email: input.email,
        password: hash,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        role: UserRole.CUSTOMER,
        provider: 'email',
        active: true,
      },
    });
    return this.login(input.email, input.password);
  }

  /**
   * Alta sin contraseña: crea la cuenta si no existe. No inicia sesión: la sesión
   * sale de `auth/code/verify` con el código que llega al correo. Si el correo ya
   * tiene cuenta no se toca nada y la respuesta es la misma (no revela cuentas).
   */
  async registerPasswordless(data: Parameters<typeof validatePasswordlessRegistration>[0]) {
    const input = validatePasswordlessRegistration(data);
    const exists = await this.prisma.user.findFirst({
      where: { email: emailEquals(input.email) },
      select: { id: true },
    });
    if (!exists) {
      try {
        await this.prisma.user.create({
          data: {
            email: input.email,
            password: null,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            role: UserRole.CUSTOMER,
            provider: 'email',
            active: true,
          },
        });
      } catch (error) {
        // Dos altas a la vez con el mismo correo: la segunda ya encuentra la cuenta.
        if ((error as { code?: string })?.code !== 'P2002') throw error;
      }
    }
    return { email: input.email };
  }

  /**
   * Cierra la sesión en todos los dispositivos. Los tokens se validan contra
   * `updatedAt` (jwt.strategy): tocarlo deja sin valor todo token emitido antes.
   */
  async revokeAllSessions(userId: string): Promise<{ ok: true }> {
    await this.prisma.user.update({ where: { id: userId }, data: { updatedAt: new Date() } });
    invalidateUserAuthCache(userId);
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        organizationId: true,
        phone: true,
        emailVerified: true,
        profileImage: true,
        createdAt: true,
        organization: { select: { name: true } },
      },
    });
    if (!user) return null;

    const permissionKeys = await this.permissions.effectivePermissions(user.id, user.role);
    const { organization, ...rest } = user;
    return {
      ...rest,
      // La tienda avisa «confirma tu correo»; el personal y las cuentas de revisión no lo necesitan.
      emailVerificationRequired: !rest.emailVerified && !isExemptFromCode(rest),
      organizationName: organization?.name ?? null,
      permissions: Array.from(permissionKeys).sort(),
      // Qué módulos enseñan la web y las apps a esta cuenta (una sola lista para todas).
      modules: modulosDe(user.role),
    };
  }

  /** OAuth providers — configure GOOGLE_* / MICROSOFT_* env vars. */
  getOauthStartUrl(provider: 'google' | 'microsoft', redirectUri: string) {
    if (provider === 'google') {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) throw new UnauthorizedException('GOOGLE_CLIENT_ID not configured');
      const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      u.searchParams.set('client_id', clientId);
      u.searchParams.set('redirect_uri', redirectUri);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('scope', 'openid email profile');
      u.searchParams.set('access_type', 'online');
      u.searchParams.set('prompt', 'select_account');
      return u.toString();
    }

    const clientId = process.env.MICROSOFT_CLIENT_ID;
    if (!clientId) throw new UnauthorizedException('MICROSOFT_CLIENT_ID not configured');
    const tenant = this.requireMicrosoftTenant();
    const u = new URL(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`);
    u.searchParams.set('client_id', clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'openid email profile User.Read');
    u.searchParams.set('response_mode', 'query');
    return u.toString();
  }

  /**
   * F2-02 — `MICROSOFT_TENANT_ID` es obligatorio y debe apuntar a un tenant
   * concreto. Antes caía por defecto en 'common', lo que dejaba entrar a
   * cualquier cuenta de Azure del planeta.
   */
  private requireMicrosoftTenant(): string {
    const tenant = process.env.MICROSOFT_TENANT_ID?.trim();
    if (!tenant) {
      throw new UnauthorizedException('MICROSOFT_TENANT_ID not configured');
    }
    if (MICROSOFT_MULTI_TENANT_ALIASES.includes(tenant.toLowerCase())) {
      throw new UnauthorizedException(
        'MICROSOFT_TENANT_ID must be a specific tenant id, not a multi-tenant alias'
      );
    }
    return tenant;
  }

  /**
   * El SSO AUTENTICA, NO AUTORIZA.
   *
   * F2-02: antes, cualquier cuenta de Google nueva nacía PROMOTER y cualquier
   * CUSTOMER existente era promovido a PROMOTER al entrar por SSO — registro
   * abierto a un rol con acceso a reembolsos, eventos, campañas y reportes.
   * Ahora toda cuenta nueva nace CUSTOMER sin organización, y la única vía de
   * elevación es una `OrgInvitation` viva para ese correo.
   */
  async loginWithOauth(provider: 'google' | 'microsoft', code: string, redirectUri: string) {
    const profile =
      provider === 'google'
        ? await this.exchangeGoogle(code, redirectUri)
        : await this.exchangeMicrosoft(code, redirectUri);

    // Google solo cuenta como prueba del correo si él mismo lo afirma.
    if (provider === 'google' && !profile.emailVerified) {
      throw new ForbiddenException(
        emailNotVerifiedBody('Google no confirma ese correo. Entra con un código al correo.')
      );
    }

    let user = await this.prisma.user.findFirst({
      where: { email: emailEquals(profile.email) },
      orderBy: { createdAt: 'asc' },
    });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email: profile.email,
          firstName: profile.firstName,
          lastName: profile.lastName,
          // Sin privilegios y sin tenant: el panel de administración tiene puerta.
          role: UserRole.CUSTOMER,
          organizationId: null,
          provider,
          providerId: profile.sub,
          // Microsoft no prueba el correo: el atributo `mail` lo escribe quien administra el directorio.
          emailVerified: profile.emailVerified,
          emailVerifiedAt: profile.emailVerified ? new Date() : null,
          active: true,
        },
      });
      if (profile.emailVerified) await claimHeldPurchases(this.prisma, user.id, user.email);
    } else {
      // Una cuenta dada de baja no vuelve por la puerta del SSO.
      if (!user.active) throw new UnauthorizedException('Account is no longer active');
      if (profile.emailVerified) {
        await markEmailVerified(this.prisma, user.id);
        user = await this.prisma.user.findUnique({ where: { id: user.id } });
      } else if (
        // Microsoft escribe el correo en su directorio: a una compradora solo la abre si ya estaba ligada a ese
        // mismo usuario de Microsoft. El personal es del directorio de la organización.
        user.role === UserRole.CUSTOMER &&
        !(user.provider === provider && user.providerId === profile.sub)
      ) {
        throw new ForbiddenException(
          emailNotVerifiedBody('Para proteger tus compras, entra con un código al correo.')
        );
      }
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          provider,
          providerId: profile.sub,
          lastLogin: new Date(),
          // Vincular el proveedor y sellar el acceso no revoca las otras
          // sesiones (ver `login`); una elevación por invitación sí lo hace.
          updatedAt: user.updatedAt,
        },
      });
    }

    // Única elevación de rol admitida. Sin invitación viva, el usuario se queda
    // exactamente con el rol que ya tuviera en la base.
    user = await this.invitations.applyPendingInvitation(user, {
      emailProven: provider === 'microsoft' && user.email.toLowerCase() === profile.email,
    });

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      iatms: Date.now(),
    };
    return {
      accessToken: this.jwt.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        organizationId: user.organizationId,
      },
    };
  }

  private async exchangeGoogle(code: string, redirectUri: string) {
    const clientId = process.env.GOOGLE_CLIENT_ID!;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) throw new UnauthorizedException('Google token exchange failed');
    const tokens = (await tokenRes.json()) as { access_token: string };
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!profileRes.ok) throw new UnauthorizedException('Google profile failed');
    const p = (await profileRes.json()) as {
      sub: string;
      email: string;
      email_verified?: boolean | string;
      given_name?: string;
      family_name?: string;
    };
    return {
      sub: p.sub,
      email: p.email.toLowerCase(),
      emailVerified: p.email_verified === true || p.email_verified === 'true',
      firstName: p.given_name ?? 'Google',
      lastName: p.family_name ?? 'User',
    };
  }

  private async exchangeMicrosoft(code: string, redirectUri: string) {
    const clientId = process.env.MICROSOFT_CLIENT_ID!;
    const clientSecret = process.env.MICROSOFT_CLIENT_SECRET!;
    // También aquí: el intercambio de código no puede caer en 'common' aunque
    // alguien llame al callback sin haber pasado por getOauthStartUrl().
    const tenant = this.requireMicrosoftTenant();
    const tokenRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) throw new UnauthorizedException('Microsoft token exchange failed');
    const tokens = (await tokenRes.json()) as { access_token: string };
    const profileRes = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!profileRes.ok) throw new UnauthorizedException('Microsoft profile failed');
    const p = (await profileRes.json()) as {
      id: string;
      mail?: string;
      userPrincipalName?: string;
      givenName?: string;
      surname?: string;
    };
    const email = (p.mail || p.userPrincipalName || '').toLowerCase();
    if (!email) throw new UnauthorizedException('Microsoft account has no email');
    return {
      sub: p.id,
      email,
      emailVerified: false,
      firstName: p.givenName ?? 'Microsoft',
      lastName: p.surname ?? 'User',
    };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findFirst({
      where: { email: emailEquals(email) },
      orderBy: { createdAt: 'asc' },
    });
    // Always return ok to avoid email enumeration. Un comprador sin contraseña también recibe el enlace: es como la
    // recupera quien la perdió al confirmar su correo, y el enlace prueba lo mismo que el código.
    if (
      !user ||
      user.active === false ||
      isGuestHoldingEmail(user.email) ||
      (!user.password && user.role !== UserRole.CUSTOMER)
    ) {
      return { ok: true, message: 'Si el correo existe, enviamos instrucciones.' };
    }

    const raw = randomBytes(32).toString('hex');
    const hash = createHash('sha256').update(raw).digest('hex');
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: hash,
        passwordResetAt: new Date(Date.now() + 60 * 60 * 1000),
        // Pedir el enlace no es cambiar la cuenta: sin esto, cualquiera que sepa un correo le cerraba la sesión.
        updatedAt: user.updatedAt,
      },
    });

    const webUrl = process.env.WEB_URL || 'http://localhost:3000';
    const resetUrl = `${webUrl}/login/reset?token=${raw}&email=${encodeURIComponent(user.email)}`;

    await this.notifications.enqueueEmail({
      to: user.email,
      subject: 'Restablecer contraseña — Boletera',
      template: 'password-reset',
      data: { resetUrl, firstName: user.firstName },
    });

    return {
      ok: true,
      message: 'Si el correo existe, enviamos instrucciones.',
      // Solo en la laptop. El servidor corre con NODE_ENV=staging y con `!== 'production'`
      // cualquiera pedía el enlace de otro correo y le cambiaba la contraseña (auditoría 19-12-2026).
      ...(isDevRuntime() ? { devResetUrl: resetUrl } : {}),
    };
  }

  async resetPassword(token: string, email: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }
    const hash = createHash('sha256').update(token).digest('hex');
    const user = await this.prisma.user.findFirst({
      where: {
        email: emailEquals(email),
        passwordResetToken: hash,
        passwordResetAt: { gt: new Date() },
      },
    });
    if (!user) throw new BadRequestException('Invalid or expired reset token');

    const password = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password,
        passwordResetToken: null,
        passwordResetAt: null,
      },
    });
    // El enlace llegó a ese correo: queda probado, con la contraseña que acaba de poner.
    await markEmailVerified(this.prisma, user.id, { keepPassword: true });

    return { ok: true, message: 'Contraseña actualizada. Ya puedes iniciar sesión.' };
  }
}
