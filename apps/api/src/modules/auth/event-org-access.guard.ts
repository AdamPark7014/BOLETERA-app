import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { OrgScopedRequest } from './org-access.guard';

/**
 * F2-03 — Variante de `OrgAccessGuard` para rutas cuyo tenant no viaja en la
 * petición sino que se deduce del evento (`:eventId`).
 *
 * Resuelve la organización dueña del evento y la contrasta con la del token,
 * dejándola en `req.scopedOrganizationId`. Reutilizable por cualquier
 * controller con rutas por evento (analytics, reporting, campañas...).
 */

type GuardedRequest = {
  user?: { role?: string; organizationId?: string | null };
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
} & OrgScopedRequest;

/**
 * El `eventId` de la petición, mirando ruta, query Y cuerpo: cada handler lee de un sitio distinto, así que quedarse
 * con el primero validaba un evento y actuaba sobre otro (`?eventId=<mío>` con `eventId: <ajeno>` en el cuerpo de
 * `POST /inventory/staff/holds`, 25-12-2026). Todo lo que venga tiene que ser el MISMO texto; una lista, un objeto,
 * un vacío o un nulo se niegan.
 */
function readEventId(req: GuardedRequest): string | undefined {
  const present = [req.params?.eventId, req.query?.eventId, req.body?.eventId].filter(
    (value) => value !== undefined
  );
  if (!present.length) return undefined;
  const [first] = present;
  if (typeof first !== 'string' || !first.trim() || present.some((value) => value !== first)) {
    throw new ForbiddenException('El evento de la petición no coincide o no es válido.');
  }
  return first;
}

@Injectable()
export class EventOrgAccessGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<GuardedRequest>();
    const user = req.user;
    if (!user) throw new ForbiddenException('Authentication required');

    const eventId = readEventId(req);
    if (!eventId) throw new ForbiddenException('Event identifier required');

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true },
    });
    // Los eventos son entidades públicas del storefront: un 404 aquí no filtra
    // nada que no exponga ya el catálogo.
    if (!event) throw new NotFoundException('Event not found');

    // Sólo SUPER_ADMIN atraviesa organizaciones (ver F2-08).
    if (user.role === 'SUPER_ADMIN') {
      req.scopedOrganizationId = event.organizationId;
      return true;
    }

    if (!user.organizationId || user.organizationId !== event.organizationId) {
      throw new ForbiddenException('Organization access denied');
    }

    req.scopedOrganizationId = event.organizationId;
    return true;
  }
}
