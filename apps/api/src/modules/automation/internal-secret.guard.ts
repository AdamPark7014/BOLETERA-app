import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqualString } from '@boletera/payments';
import { requireInternalApiSecret } from '../auth/jwt-secret';

/**
 * Puerta de las rutas internas (worker -> API): `X-Internal-Secret`.
 *
 * Mismo criterio que `POST payments/reconcile/spei`: `requireInternalApiSecret`
 * rechaza secretos ausentes, débiles o de ejemplo, la comparación es de tiempo
 * constante y, ante cualquier duda, se cierra sin decirle al llamador cómo está
 * configurado el servidor.
 */
@Injectable()
export class InternalSecretGuard implements CanActivate {
  private readonly logger = new Logger(InternalSecretGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ headers?: Record<string, unknown> }>();
    const raw = req.headers?.['x-internal-secret'];
    const provided = typeof raw === 'string' ? raw : undefined;

    let expected: string;
    try {
      expected = requireInternalApiSecret();
    } catch (error) {
      this.logger.error(
        `INTERNAL_API_SECRET no utilizable: ${error instanceof Error ? error.message : error}`
      );
      throw new UnauthorizedException('X-Internal-Secret required');
    }

    if (!provided || !timingSafeEqualString(expected, provided)) {
      throw new UnauthorizedException('X-Internal-Secret required');
    }
    return true;
  }
}
