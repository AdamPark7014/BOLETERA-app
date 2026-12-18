import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const PAGE = 50;

/** «ana lópez» → cada palabra debe aparecer en nombre, apellidos, correo o teléfono. */
export function buyerFilter(q?: string): Prisma.PastBuyerWhereInput {
  const words = (q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5);
  return {
    AND: words.map((word) => ({
      OR: (['firstName', 'lastName', 'email', 'phone'] as const).map((field) => ({
        [field]: { contains: word, mode: 'insensitive' },
      })),
    })),
  };
}

/** Compradores, correos y promotores traídos del sistema anterior. Archivo: de aquí no se envía nada. */
@Injectable()
export class SalesHistoryService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService
  ) {}

  async buyers(organizationId: string, q?: string, page = 1) {
    const where = { organizationId, ...buyerFilter(q) };
    const [total, rows] = await Promise.all([
      this.prisma.pastBuyer.count({ where }),
      this.prisma.pastBuyer.findMany({
        where,
        omit: { data: true, organizationId: true },
        orderBy: [{ registeredAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
      }),
    ]);
    return { total, page, pages: Math.max(1, Math.ceil(total / PAGE)), rows };
  }

  async mailingSummary(organizationId: string) {
    const [active, optedOut] = await Promise.all([
      this.prisma.mailingContact.count({ where: { organizationId, optedOut: false } }),
      this.prisma.mailingContact.count({ where: { organizationId, optedOut: true } }),
    ]);
    return { active, optedOut };
  }

  /** Un correo por renglón, sin repetidos y sin quienes no quieren publicidad. Queda en la bitácora. */
  async mailingCsv(organizationId: string, userId: string) {
    const rows = await this.prisma.mailingContact.findMany({
      where: { organizationId, optedOut: false },
      select: { email: true },
      orderBy: { email: 'asc' },
    });
    await this.audit.log({
      action: 'mailing.export',
      entityType: 'MailingContact',
      organizationId,
      userId,
      metadata: { correos: rows.length },
    });
    return ['correo', ...rows.map((row) => row.email)].join('\n');
  }

  async promoters(organizationId: string) {
    return this.prisma.pastPromoter.findMany({
      where: { organizationId },
      select: {
        id: true,
        name: true,
        events: {
          select: { id: true, title: true, startsAt: true },
          orderBy: { startsAt: 'desc' },
        },
        venues: {
          select: { id: true, name: true, _count: { select: { events: true } } },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async renamePromoter(organizationId: string, id: string, name: string) {
    const clean = name.trim().slice(0, 120);
    if (!clean) throw new BadRequestException('Escribe el nombre del promotor');
    const { count } = await this.prisma.pastPromoter.updateMany({
      where: { id, organizationId },
      data: { name: clean },
    });
    if (!count) throw new NotFoundException('Promotor no encontrado');
    return { id, name: clean };
  }
}
