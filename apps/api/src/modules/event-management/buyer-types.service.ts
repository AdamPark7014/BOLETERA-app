import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { readBuyerTypeInput } from '../../common/buyer-types';

/**
 * Tipos de comprador de un evento (Niño, INAPAM, Estudiante…). Solo la organización dueña del
 * evento los ve y los cambia; la venta los aplica con common/buyer-types.ts.
 */
@Injectable()
export class BuyerTypesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService
  ) {}

  private async ownedEvent(eventId: string, orgId: string) {
    if (!orgId) throw new BadRequestException('Tu usuario no tiene organización');
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { id: true, offers: { select: { id: true } } },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    return { id: event.id, offerIds: event.offers.map((o) => o.id) };
  }

  async list(eventId: string, orgId: string) {
    await this.ownedEvent(eventId, orgId);
    const rows = await this.prisma.eventBuyerType.findMany({
      where: { eventId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { orderItems: true } } },
    });
    // Cuántos boletos se han vendido con cada tipo: el admin lo ve antes de borrarlo.
    const sold = await this.prisma.orderItem.groupBy({
      by: ['buyerTypeId'],
      where: { buyerTypeId: { in: rows.map((r) => r.id) }, order: { status: 'COMPLETED' } },
      _sum: { quantity: true },
    });
    const soldBy = new Map(sold.map((s) => [s.buyerTypeId, s._sum.quantity ?? 0]));
    return rows.map(({ _count, ...row }) => ({
      ...row,
      soldTickets: soldBy.get(row.id) ?? 0,
      hasOrders: _count.orderItems > 0,
    }));
  }

  async create(eventId: string, orgId: string, body: Record<string, unknown>, actorId?: string) {
    const event = await this.ownedEvent(eventId, orgId);
    const data = readBuyerTypeInput(body ?? {}, event.offerIds, false);
    try {
      const created = await this.prisma.eventBuyerType.create({
        data: {
          eventId,
          name: data.name!,
          discountPercent: data.discountPercent!,
          offerIds: data.offerIds ?? [],
          maxPerOrder: data.maxPerOrder ?? null,
          requiresGeneral: data.requiresGeneral ?? false,
          doorNote: data.doorNote ?? null,
          isActive: data.isActive ?? true,
          sortOrder: data.sortOrder ?? 0,
        },
      });
      await this.audit.log({
        action: 'event.buyer_type_created',
        entityType: 'EventBuyerType',
        entityId: created.id,
        organizationId: orgId,
        userId: actorId,
        metadata: { eventId, name: created.name, discountPercent: created.discountPercent },
      });
      return created;
    } catch (e) {
      throw this.duplicateName(e) ?? e;
    }
  }

  async update(
    eventId: string,
    typeId: string,
    orgId: string,
    body: Record<string, unknown>,
    actorId?: string
  ) {
    const event = await this.ownedEvent(eventId, orgId);
    const current = await this.prisma.eventBuyerType.findFirst({ where: { id: typeId, eventId } });
    if (!current) throw new NotFoundException('Tipo de boleto no encontrado');
    const data = readBuyerTypeInput(body ?? {}, event.offerIds, true);
    try {
      const updated = await this.prisma.eventBuyerType.update({ where: { id: typeId }, data });
      await this.audit.log({
        action: 'event.buyer_type_updated',
        entityType: 'EventBuyerType',
        entityId: typeId,
        organizationId: orgId,
        userId: actorId,
        metadata: { eventId, before: { ...current }, patch: data } as Record<string, unknown>,
      });
      return updated;
    } catch (e) {
      throw this.duplicateName(e) ?? e;
    }
  }

  /**
   * Borrar no toca lo vendido: cada partida guardó nombre, nota y precio. Aun así, con ventas se
   * recomienda desactivar para conservar el vínculo en reportes.
   */
  async remove(eventId: string, typeId: string, orgId: string, actorId?: string) {
    await this.ownedEvent(eventId, orgId);
    const current = await this.prisma.eventBuyerType.findFirst({ where: { id: typeId, eventId } });
    if (!current) throw new NotFoundException('Tipo de boleto no encontrado');
    await this.prisma.eventBuyerType.delete({ where: { id: typeId } });
    await this.audit.log({
      action: 'event.buyer_type_deleted',
      entityType: 'EventBuyerType',
      entityId: typeId,
      organizationId: orgId,
      userId: actorId,
      metadata: { eventId, name: current.name },
    });
    return { deleted: true };
  }

  private duplicateName(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException('Ya hay un tipo con ese nombre en este evento.');
    }
    return null;
  }
}
