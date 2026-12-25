import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { isSample, sampleRefusal } from '../../common/sample-event';

import { hasUnprovenAccess } from '../auth/email-verification';

@Injectable()
export class SeasonService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService
  ) {}

  async create(
    orgId: string,
    data: {
      name: string;
      slug: string;
      description?: string;
      seasonLabel: string;
      startsAt: string;
      endsAt: string;
      price: number;
      venueId?: string;
      maxQuantity?: number;
      eventIds?: string[];
    }
  ) {
    // Auditoría 19-12-2026: `create` no cotejaba nada (sí `update`): un abono podía
    // incluir funciones o un recinto de otra organización y venderlas.
    const eventIds = data.eventIds === undefined ? undefined : readEventIds(data.eventIds);
    const startsAt = readInstant(data.startsAt, 'Abono desde');
    const endsAt = readInstant(data.endsAt, 'Abono hasta');
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('El abono termina antes de empezar');
    }
    if (eventIds && eventIds.length > 0) {
      await this.assertFuncionesDelAbono(orgId, eventIds, startsAt, endsAt);
    }
    if (data.venueId) {
      const venue = await this.prisma.venue.findFirst({
        where: { id: String(data.venueId), organizationId: orgId },
        select: { id: true },
      });
      if (!venue) throw new BadRequestException('El recinto no es de esta organización');
    }
    const pass = await this.prisma.seasonPass.create({
      data: {
        organizationId: orgId,
        venueId: data.venueId,
        name: data.name,
        slug: data.slug,
        description: data.description,
        seasonLabel: data.seasonLabel,
        startsAt,
        endsAt,
        price: data.price,
        maxQuantity: data.maxQuantity ?? 100,
        events: eventIds?.length ? { create: eventIds.map((eventId) => ({ eventId })) } : undefined,
      },
      include: { events: true },
    });

    await this.audit.log({
      action: 'SEASON_PASS_CREATED',
      entityType: 'SeasonPass',
      entityId: pass.id,
      organizationId: orgId,
    });

    return pass;
  }

  /**
   * Las funciones de un abono son de la organización y caen dentro de su vigencia: una función fuera de las fechas
   * del abono se vendería como parte de él sin poder usarse (o se usaría fuera de temporada).
   */
  private async assertFuncionesDelAbono(
    orgId: string,
    eventIds: string[],
    startsAt: Date,
    endsAt: Date
  ) {
    const events = await this.prisma.event.findMany({
      where: { organizationId: orgId, id: { in: eventIds } },
      select: { id: true, title: true, startsAt: true, esMuestra: true },
    });
    if (events.length !== eventIds.length) {
      throw new BadRequestException('Hay una función que no es de esta organización');
    }
    // Un abono se cobra de verdad: no lleva funciones de muestra.
    if (events.some(isSample)) throw sampleRefusal('season');
    const fuera = events.filter(
      (e) => e.startsAt.getTime() < startsAt.getTime() || e.startsAt.getTime() > endsAt.getTime()
    );
    if (fuera.length > 0) {
      const nombres = fuera
        .slice(0, 3)
        .map((e) => e.title)
        .join(', ');
      throw new BadRequestException(
        `Hay ${fuera.length === 1 ? 'una función' : `${fuera.length} funciones`} fuera de la vigencia del abono (${nombres}${fuera.length > 3 ? ' y más' : ''}). Ajusta la vigencia o quita ${fuera.length === 1 ? 'esa función' : 'esas funciones'}.`
      );
    }
  }

  async list(orgId: string) {
    return this.prisma.seasonPass.findMany({
      where: { organizationId: orgId },
      include: {
        events: { include: { event: { select: { id: true, title: true, startsAt: true } } } },
        _count: { select: { purchases: true } },
      },
      orderBy: { startsAt: 'desc' },
    });
  }

  async update(orgId: string, passId: string, body: SeasonPassWrite, actorId?: string) {
    const pass = await this.prisma.seasonPass.findFirst({
      where: { id: passId, organizationId: orgId },
    });
    if (!pass) throw new NotFoundException('Abono no encontrado');

    const data: Prisma.SeasonPassUpdateInput = {};
    if (body.name !== undefined) data.name = requiredText(body.name, 'Nombre del abono');
    if (body.slug !== undefined) data.slug = requiredText(body.slug, 'Slug del abono');
    if (body.description !== undefined)
      data.description = optionalText(body.description, 'Descripción del abono');
    if (body.seasonLabel !== undefined)
      data.seasonLabel = requiredText(body.seasonLabel, 'Temporada');
    if (body.price !== undefined) data.price = readMoney(body.price);
    if (body.currency !== undefined) {
      if (!isCurrency(body.currency))
        throw new BadRequestException('Moneda del abono no reconocida');
      data.currency = body.currency;
    }
    if (body.maxQuantity !== undefined) {
      const maxQuantity = requiredInt(body.maxQuantity, 'Cupo del abono', 0);
      if (maxQuantity < pass.soldQuantity) {
        throw new BadRequestException('El cupo no puede quedar debajo de los abonos vendidos');
      }
      data.maxQuantity = maxQuantity;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean')
        throw new BadRequestException('Abono activo no es un interruptor');
      data.active = body.active;
    }
    if (body.benefits !== undefined) data.benefits = readBenefits(body.benefits);
    if (body.startsAt !== undefined || body.endsAt !== undefined) {
      const startsAt =
        body.startsAt !== undefined ? readInstant(body.startsAt, 'Abono desde') : pass.startsAt;
      const endsAt =
        body.endsAt !== undefined ? readInstant(body.endsAt, 'Abono hasta') : pass.endsAt;
      if (endsAt.getTime() <= startsAt.getTime()) {
        throw new BadRequestException('El abono termina antes de empezar');
      }
      data.startsAt = startsAt;
      data.endsAt = endsAt;
    }

    const eventIds = body.eventIds === undefined ? undefined : readEventIds(body.eventIds);
    // Se cotejan las funciones nuevas, o las que ya tiene si cambian las fechas de vigencia.
    const cambiaVigencia = data.startsAt !== undefined || data.endsAt !== undefined;
    const aCotejar =
      eventIds ??
      (cambiaVigencia
        ? (
            await this.prisma.seasonPassEvent.findMany({
              where: { seasonPassId: passId },
              select: { eventId: true },
            })
          ).map((row) => row.eventId)
        : []);
    if (aCotejar.length > 0) {
      await this.assertFuncionesDelAbono(
        orgId,
        aCotejar,
        (data.startsAt as Date | undefined) ?? pass.startsAt,
        (data.endsAt as Date | undefined) ?? pass.endsAt
      );
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.seasonPass.update({ where: { id: passId }, data });
        if (eventIds) {
          await tx.seasonPassEvent.deleteMany({ where: { seasonPassId: passId } });
          if (eventIds.length > 0) {
            await tx.seasonPassEvent.createMany({
              data: eventIds.map((eventId) => ({ seasonPassId: passId, eventId })),
            });
          }
        }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ya hay un abono con ese slug');
      }
      throw error;
    }

    await this.audit.log({
      action: 'SEASON_PASS_UPDATED',
      entityType: 'SeasonPass',
      entityId: passId,
      organizationId: orgId,
      userId: actorId,
    });

    return this.prisma.seasonPass.findFirst({
      where: { id: passId },
      include: {
        events: { include: { event: { select: { id: true, title: true, startsAt: true } } } },
        _count: { select: { purchases: true } },
      },
    });
  }

  /**
   * Venta de abono en mostrador: la registra personal de la organización que cobró en caja.
   * Antes era una ruta pública que marcaba el abono como pagado sin sesión ni cobro, y el cupo
   * se revisaba fuera de la transacción (dos ventas a la vez podían pasarse del máximo).
   */
  async sellAtCounter(
    orgId: string,
    seasonPassId: string,
    data: SeasonPassSale,
    sellerId?: string
  ) {
    const sale = validateSale(data);
    const pass = await this.prisma.seasonPass.findUnique({ where: { id: seasonPassId } });
    if (!pass || pass.organizationId !== orgId || !pass.active) {
      throw new NotFoundException('Abono no encontrado');
    }

    const purchase = await this.prisma.$transaction(async (tx) => {
      // Incremento condicionado: solo una venta gana el último lugar.
      const taken = await tx.seasonPass.updateMany({
        where: {
          id: seasonPassId,
          active: true,
          soldQuantity: { lte: pass.maxQuantity - sale.quantity },
        },
        data: { soldQuantity: { increment: sale.quantity } },
      });
      if (taken.count !== 1) throw new ConflictException('Ya no quedan abonos suficientes');
      // A una cuenta que registró el correo sin probarlo no se le cuelga: lo recoge su dueña al confirmarlo.
      const buyer = await tx.user.findUnique({
        where: { email: sale.buyerEmail },
        select: { id: true, emailVerified: true, password: true, provider: true, providerId: true },
      });
      return tx.seasonPassPurchase.create({
        data: {
          seasonPassId,
          userId: buyer && !hasUnprovenAccess(buyer) ? buyer.id : null,
          buyerEmail: sale.buyerEmail,
          buyerName: sale.buyerName,
          quantity: sale.quantity,
          totalAmount: new Prisma.Decimal(pass.price).mul(sale.quantity),
          status: 'COMPLETED',
          seatSection: sale.seatSection,
        },
      });
    });

    await this.audit
      .log({
        userId: sellerId,
        action: 'SEASON_PASS_SOLD_AT_COUNTER',
        entityType: 'SeasonPass',
        entityId: seasonPassId,
        organizationId: orgId,
        metadata: { purchaseId: purchase.id, quantity: sale.quantity },
      })
      .catch(() => undefined);
    return purchase;
  }
}

export type SeasonPassSale = {
  buyerEmail?: unknown;
  buyerName?: unknown;
  quantity?: unknown;
  seatSection?: unknown;
};

/** Tope por venta en mostrador; un grupo mayor se registra en varias ventas. */
export const MAX_SEASON_PASSES_PER_SALE = 20;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSale(data: SeasonPassSale) {
  const buyerEmail =
    typeof data.buyerEmail === 'string' ? data.buyerEmail.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(buyerEmail))
    throw new BadRequestException('El correo del comprador no es válido');
  const buyerName = typeof data.buyerName === 'string' ? data.buyerName.trim() : '';
  if (!buyerName) throw new BadRequestException('Falta el nombre del comprador');
  const quantity = data.quantity === undefined ? 1 : data.quantity;
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_SEASON_PASSES_PER_SALE
  ) {
    throw new BadRequestException(
      `La cantidad debe ser un número entero de 1 a ${MAX_SEASON_PASSES_PER_SALE}`
    );
  }
  const seatSection =
    typeof data.seatSection === 'string' && data.seatSection.trim()
      ? data.seatSection.trim()
      : null;
  return { buyerEmail, buyerName, quantity, seatSection };
}

export type SeasonPassWrite = {
  name?: string;
  slug?: string;
  description?: string | null;
  seasonLabel?: string;
  startsAt?: string;
  endsAt?: string;
  price?: number;
  currency?: string;
  maxQuantity?: number;
  benefits?: unknown;
  active?: boolean;
  eventIds?: string[];
};

const CURRENCIES = new Set<string>(Object.values(Currency));

function isCurrency(value: string): value is Currency {
  return CURRENCIES.has(value);
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestException(`${field} no puede quedar vacío`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(`${field} no es texto`);
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function requiredInt(value: unknown, field: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new BadRequestException(`${field} tiene que ser un entero desde ${min}`);
  }
  return value;
}

function readMoney(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 9_999_999_999.99
  ) {
    throw new BadRequestException('Precio del abono no es válido');
  }
  return Math.round(value * 100) / 100;
}

function readInstant(value: unknown, field: string): Date {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new BadRequestException(`${field} no es una fecha`);
  }
  return new Date(value);
}

function readBenefits(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null) return Prisma.DbNull;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return Prisma.DbNull;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed) as Prisma.InputJsonValue;
      } catch {
        throw new BadRequestException('Beneficios no son JSON válido');
      }
    }
    return trimmed;
  }
  if (typeof value === 'object') return value as Prisma.InputJsonValue;
  throw new BadRequestException('Beneficios no se pueden guardar');
}

function readEventIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || id.trim() === '')) {
    throw new BadRequestException('Eventos del abono no es una lista');
  }
  return [...new Set(value)];
}
