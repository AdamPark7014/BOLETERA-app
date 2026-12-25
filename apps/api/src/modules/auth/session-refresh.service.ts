import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, REFRESH_TOKEN_PURPOSE } from './auth.service';
import { predatesVerification, TOKEN_ISSUANCE_SKEW_SECONDS } from './jwt.strategy';

type RefreshPayload = {
  sub?: string;
  purpose?: string;
  jti?: string;
  iat?: number;
  iatms?: number;
  exp?: number;
};

const EXPIRED = 'Tu sesión venció. Vuelve a entrar.';

/**
 * Cambia un token de renovación por una sesión nueva (acceso + renovación).
 *
 * - Uso único: el `jti` se quema en Redis; un token ya usado responde 401 (si alguien
 *   copió el token, la segunda vez no entra). Sin Redis se acepta igual: la revocación
 *   por `updatedAt` y la caducidad siguen valiendo.
 * - «Cerrar sesión en todos los aparatos», el cambio de rol o la baja suben
 *   `User.updatedAt` y dejan sin efecto los tokens emitidos antes, igual que en JwtStrategy.
 */
@Injectable()
export class SessionRefreshService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly auth: AuthService
  ) {}

  async refresh(rawToken: unknown) {
    if (typeof rawToken !== 'string' || !rawToken || rawToken.length > 2048) {
      throw new UnauthorizedException(EXPIRED);
    }
    let payload: RefreshPayload;
    try {
      payload = this.jwt.verify<RefreshPayload>(rawToken);
    } catch {
      throw new UnauthorizedException(EXPIRED);
    }
    if (payload.purpose !== REFRESH_TOKEN_PURPOSE || !payload.sub || !payload.jti) {
      throw new UnauthorizedException(EXPIRED);
    }

    const issuedAt = Date.now();
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user?.active) throw new UnauthorizedException(EXPIRED);
    if (
      payload.iat &&
      user.updatedAt.getTime() > (payload.iat + TOKEN_ISSUANCE_SKEW_SECONDS) * 1000
    ) {
      throw new UnauthorizedException(EXPIRED);
    }

    if (predatesVerification(payload, user)) throw new UnauthorizedException(EXPIRED);

    const ttl = Math.max(60, (payload.exp ?? 0) - Math.floor(Date.now() / 1000));
    const burned = await this.redis.acquireLock(`auth:refresh:used:${payload.jti}`, '1', ttl);
    if (burned === 'TAKEN') throw new UnauthorizedException(EXPIRED);

    return this.auth.issueSession(user, { issuedAt });
  }
}
