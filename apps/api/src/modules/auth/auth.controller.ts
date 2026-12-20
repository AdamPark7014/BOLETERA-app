import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
  Request,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { UserRole } from '@prisma/client';
import type { Response } from 'express';
import { AccountDeletionService, type DeleteAccountInput } from './account-deletion.service';
import { AuthService } from './auth.service';
import { EmailCodeLoginService } from './email-code-login.service';
import { SessionRefreshService } from './session-refresh.service';
import { AccountProfileService } from './account-profile.service';
import { InvitationsService } from './invitations.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OrgAccessGuard } from './org-access.guard';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import {
  SocialAuthService,
  type LinkIdentityInput,
  type SocialLoginInput,
} from './social-auth.service';
import { SocialProofService } from './social-proof.service';

/** `true`, `"true"` y `"1"` (lo que manda un query string) cuentan como sí. */
function isTrue(value: unknown): boolean {
  return value === true || value === 'true' || value === '1';
}

/** Petición autenticada con el tenant ya resuelto por OrgAccessGuard. */
type ScopedRequest = {
  user: { sub: string; email: string; role: string; organizationId?: string | null };
  scopedOrganizationId?: string | null;
};

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private auth: AuthService,
    private invitations: InvitationsService,
    private social: SocialAuthService,
    private socialProof: SocialProofService,
    private accountDeletion: AccountDeletionService,
    private codeLogin: EmailCodeLoginService,
    private sessionRefresh: SessionRefreshService,
    private profile: AccountProfileService
  ) {}

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  login(@Body() body: { email: string; password: string }) {
    return this.auth.login(body.email, body.password);
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(
    @Body()
    body: {
      email: string;
      /** Opcional desde el 20-12-2026: sin contraseña la cuenta se abre con un código. */
      password?: string;
      /** Nombre completo en un solo campo (alta sin contraseña). */
      fullName?: string;
      firstName?: string;
      lastName?: string;
      phone?: string;
      acceptTerms?: boolean;
    }
  ) {
    if (body?.password == null || body.password === '') {
      // Alta sin contraseña: crea la cuenta (si falta) y manda el código. La sesión
      // sale de `auth/code/verify`. Misma respuesta exista o no el correo.
      const { email } = await this.auth.registerPasswordless(body ?? {});
      const sent = await this.codeLogin.requestCode(email);
      return { ...sent, next: 'verify-code' as const };
    }
    return this.auth.register(body as never);
  }

  /** Cambia el token de renovación (uso único) por una sesión nueva, sin volver a entrar. */
  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  refresh(@Body() body: { refreshToken?: string }) {
    return this.sessionRefresh.refresh(body?.refreshToken);
  }

  /** Manda un código de 6 dígitos al correo para entrar sin contraseña. */
  @Post('code/request')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestLoginCode(@Body() body: { email?: string }) {
    return this.codeLogin.requestCode(body?.email);
  }

  /** Cambia el código por la misma sesión que devuelve `auth/login`. */
  @Post('code/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyLoginCode(@Body() body: { email?: string; code?: string }) {
    return this.codeLogin.verifyCode(body?.email, body?.code);
  }

  /**
   * Salir de este dispositivo. El token es Bearer sin estado: el cliente lo borra
   * y vence solo. Para invalidarlo ya, usar `sessions/revoke-all`.
   */
  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  logout() {
    return { ok: true };
  }

  /** Cierra la sesión en todos los dispositivos (invalida todos los tokens emitidos). */
  @Post('sessions/revoke-all')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiBearerAuth()
  revokeAll(@Request() req: { user: { sub: string } }) {
    return this.auth.revokeAllSessions(req.user.sub);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  me(@Request() req: { user: { sub: string } }) {
    return this.auth.me(req.user.sub);
  }

  /** Editar nombre y celular: `{ fullName? | firstName?, lastName?, phone? }`. */
  @Patch('me')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiBearerAuth()
  updateMe(
    @Request() req: { user: { sub: string } },
    @Body()
    body: { fullName?: string; firstName?: string; lastName?: string; phone?: string | null }
  ) {
    return this.profile.update(req.user.sub, body ?? {});
  }

  /**
   * Cambiar contraseña: `{ currentPassword, newPassword }`. Sin contraseña previa,
   * `{ code, newPassword }` con el código de `auth/code/request`. Devuelve sesión nueva.
   */
  @Post('me/password')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiBearerAuth()
  changePassword(
    @Request() req: { user: { sub: string } },
    @Body() body: { currentPassword?: string; newPassword?: string; code?: string }
  ) {
    return this.profile.changePassword(req.user.sub, body ?? {});
  }

  /**
   * Eliminar mi cuenta (App Store y Google Play lo exigen). Anonimiza, no borra la
   * fila: las órdenes y los boletos se conservan sin datos personales.
   *
   * Cuerpo: `{ password }` o, si la cuenta solo entra con Google/Apple,
   * `{ provider, idToken, nonce? }` con un ID token de menos de 5 minutos.
   * `confirmar=true` (query o cuerpo) acepta perder los boletos de eventos futuros.
   */
  @Delete('me')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete (anonymize) my own account' })
  deleteMe(
    @Request() req: { user: { sub: string } },
    @Body() body: DeleteAccountInput | undefined,
    @Query('confirmar') confirmarQuery?: string
  ) {
    const input = body ?? {};
    const confirmar =
      isTrue(confirmarQuery) || isTrue((input as { confirmar?: unknown }).confirmar);
    return this.accountDeletion.deleteAccount(req.user.sub, { ...input, confirmar });
  }

  /**
   * Lo mismo que `DELETE auth/me`, por POST: algunos clientes no mandan cuerpo en un DELETE.
   * Cuerpo `{ code }` (cuenta sin contraseña, código de `auth/code/request`), `{ password }` o
   * `{ provider, idToken }`, más `confirmar`.
   */
  @Post('me/delete')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete (anonymize) my own account (POST alias)' })
  deleteMePost(
    @Request() req: { user: { sub: string } },
    @Body() body: DeleteAccountInput | undefined
  ) {
    const input = body ?? {};
    const confirmar = isTrue((input as { confirmar?: unknown }).confirmar);
    return this.accountDeletion.deleteAccount(req.user.sub, { ...input, confirmar });
  }

  /**
   * Nonce de un solo uso (10 min) para Entrar con Google/Apple. La app lo pide ANTES de
   * abrir el SDK del proveedor, se lo pasa como `nonce` (en iOS con Apple, su SHA-256 en
   * hexadecimal) y lo reenvía en claro al servidor junto con el ID token.
   */
  @Post('social/nonce')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Issue a single-use nonce for Google/Apple sign-in' })
  socialNonce() {
    return this.socialProof.issueNonce();
  }

  /**
   * Ligar Google/Apple a mi cuenta desde el perfil. Pide la contraseña actual: es el único
   * camino para que una cuenta de personal (ADMIN, SCANNER, TAQUILLA…) use Google/Apple.
   */
  @Post('identities')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Link a Google/Apple identity to my account (password required)' })
  linkIdentity(@Request() req: { user: { sub: string } }, @Body() body: LinkIdentityInput) {
    return this.social.linkIdentity(req.user.sub, body ?? {});
  }

  /** Entrar con Google desde las apps: recibe el ID token que entregó el SDK de Google. */
  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Sign in with a Google ID token (mobile apps)' })
  google(@Body() body: SocialLoginInput) {
    return this.social.login('google', body ?? {});
  }

  /** Entrar con Apple desde las apps: ID token (identityToken) y, la primera vez, el nombre. */
  @Post('apple')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Sign in with an Apple identity token (mobile apps)' })
  apple(@Body() body: SocialLoginInput) {
    return this.social.login('apple', body ?? {});
  }

  @Get('oauth/google/start')
  googleStart(@Query('redirect_uri') redirectUri: string, @Res() res: Response) {
    const uri =
      redirectUri ||
      process.env.OAUTH_ADMIN_REDIRECT_URI ||
      'http://localhost:3001/login/oauth/callback';
    return res.redirect(this.auth.getOauthStartUrl('google', uri));
  }

  @Get('oauth/microsoft/start')
  microsoftStart(@Query('redirect_uri') redirectUri: string, @Res() res: Response) {
    const uri =
      redirectUri ||
      process.env.OAUTH_ADMIN_REDIRECT_URI ||
      'http://localhost:3001/login/oauth/callback';
    return res.redirect(this.auth.getOauthStartUrl('microsoft', uri));
  }

  @Post('forgot-password')
  forgotPassword(@Body() body: { email: string }) {
    return this.auth.forgotPassword(body.email);
  }

  @Post('reset-password')
  resetPassword(@Body() body: { email: string; token: string; password: string }) {
    return this.auth.resetPassword(body.token, body.email, body.password);
  }

  @Post('oauth/google/callback')
  googleCallback(@Body() body: { code: string; redirect_uri?: string }) {
    const uri =
      body.redirect_uri ||
      process.env.OAUTH_ADMIN_REDIRECT_URI ||
      'http://localhost:3001/login/oauth/callback';
    return this.auth.loginWithOauth('google', body.code, uri);
  }

  @Post('oauth/microsoft/callback')
  microsoftCallback(@Body() body: { code: string; redirect_uri?: string }) {
    const uri =
      body.redirect_uri ||
      process.env.OAUTH_ADMIN_REDIRECT_URI ||
      'http://localhost:3001/login/oauth/callback';
    return this.auth.loginWithOauth('microsoft', body.code, uri);
  }

  // ==================== INVITACIONES DE ORGANIZACIÓN (F2-02) ====================
  // Única puerta de elevación de rol. `OrgAccessGuard` valida el
  // `organizationId` del cuerpo/query contra el token y publica el tenant en
  // `req.scopedOrganizationId`, que es el que usamos como autoridad.

  @Post('invitations')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Invite an email to a privileged role in an organization' })
  createInvitation(
    @Request() req: ScopedRequest,
    @Body()
    body: {
      organizationId?: string;
      email: string;
      role: UserRole;
      expiresInDays?: number;
    }
  ) {
    return this.invitations.createInvitation({
      organizationId: req.scopedOrganizationId ?? body.organizationId ?? '',
      email: body.email,
      role: body.role,
      inviterRole: req.user.role,
      inviterId: req.user.sub,
      inviterOrganizationId: req.user.organizationId ?? null,
      expiresInDays: body.expiresInDays,
    });
  }

  @Get('invitations')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List invitations for an organization' })
  listInvitations(@Request() req: ScopedRequest, @Query('organizationId') organizationId?: string) {
    return this.invitations.listByOrganization(req.scopedOrganizationId ?? organizationId);
  }

  @Delete('invitations/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, OrgAccessGuard)
  @Roles('ADMIN', 'SUPER_ADMIN', 'PROMOTER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  revokeInvitation(@Request() req: ScopedRequest, @Param('id') id: string) {
    // SUPER_ADMIN sin organización en el token revoca en cualquier tenant.
    const scoped = req.user.role === 'SUPER_ADMIN' ? null : req.scopedOrganizationId;
    return this.invitations.revokeInvitation(id, scoped);
  }
}
