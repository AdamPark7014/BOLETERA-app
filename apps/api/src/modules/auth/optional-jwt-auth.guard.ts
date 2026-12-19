import { CanActivate, ExecutionContext, Injectable, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtStrategy } from './jwt.strategy';

/**
 * Identifica al comprador si trae token, y deja pasar si no (guest checkout).
 *
 * NO CONFIERE AUTORIZACIÓN: deja únicamente `{sub, email}` en `req.user`, sin
 * `role` ni `organizationId`. Por eso nunca debe combinarse con `RolesGuard` ni con
 * `OrgAccessGuard` — con este guard, `user.role` es `undefined` y
 * `OrgAccessGuard` denegaría; para rutas con privilegios se usa `JwtAuthGuard`.
 *
 * Auditoría 19-12-2026: antes solo verificaba la firma. Un ticket de SSE (viaja en la
 * URL y queda en bitácoras) o un token de una cuenta desactivada o con la contraseña
 * cambiada seguía abriendo QR, cartera, PDF y CLABE de reembolso. Ahora pide un token
 * de sesión y aplica la misma revocación que `JwtAuthGuard`; si no pasa, se trata
 * como invitado (sin identidad), nunca como error.
 */
@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private jwt: JwtService,
    @Optional() private strategy?: JwtStrategy
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      user?: { sub: string; email?: string };
    }>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return true;
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        email?: string;
        purpose?: string;
        iat?: number;
      }>(header.slice(7));
      if (payload?.purpose && payload.purpose !== 'session') return true;
      if (this.strategy) {
        const live = await this.strategy.resolveUser(payload as never);
        req.user = { sub: live.sub, email: live.email };
      } else {
        req.user = { sub: payload.sub, email: payload.email };
      }
    } catch {
      /* guest checkout */
    }
    return true;
  }
}
