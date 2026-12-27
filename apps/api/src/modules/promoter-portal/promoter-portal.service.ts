import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RefundStatus, SalesChannel, TicketStatus } from '@prisma/client';
import { eventTimeZone } from '@boletera/shared';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { toCsv, readInBatches, csvTruncationNotice, CSV_EXPORT_LIMIT } from '../../common/csv';
import {
  COUNTED_REFUNDS,
  SOLD_ORDERS,
  SOLD_ORDER_STATUS_SQL,
  orderStatusLabel,
  refundTicketPart,
  soldAtOf,
} from '../../common/sales';
import { EventStatementService, statementCsv } from '../../common/charges/event-statement.service';
import { assembleHourly, hourlyWindow, type HourlyDbRow } from './hourly-sales';
import { REAL_EVENT, REAL_ORDER_SQL } from '../../common/sample-event';
import { SOBRA_POR_CUPO } from '../venue-layout/lugares-en-uso';

/** Quien pide: lo que deja JwtStrategy en `req.user`. */
export type PortalActor = { sub: string; role: string; organizationId?: string | null };

const SOLD: TicketStatus[] = [TicketStatus.SOLD, TicketStatus.USED, TicketStatus.TRANSFERRED];
const TZ = 'America/Mexico_City';
/**
 * Dinero de boletos: órdenes vendidas (COMPLETED o PARTIALLY_REFUNDED, regla única de `common/sales.ts`). Las
 * cortesías cuentan como boletos, no como venta.
 */
// La reventa tampoco es venta del promotor: ese dinero ya se le pagó al vendedor. Las cortesías no son cobro.
const PAID = {
  status: SOLD_ORDERS,
  channel: { notIn: [SalesChannel.COURTESY, SalesChannel.RESALE] as SalesChannel[] },
  event: REAL_EVENT,
} as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function money(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  return Math.round(Number(v) * 100) / 100;
}

/** Contraseña legible para dictarla: sin 0/O ni 1/l. */
export function generatePassword(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

/** Tope de la lista de eventos del portal. */
const MAX_EVENTOS = 200;

/**
 * Portal del promotor y alta de promotores por evento (regla de Adam, 12-12-2026).
 * El promotor ve solo los eventos que le dieron (EventPromoterAccess) y nunca el cargo por servicio ni la comisión:
 * esos van en `internal`, que solo se arma para el equipo de la boletera.
 */
@Injectable()
export class PromoterPortalService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    @Optional() private statements?: EventStatementService
  ) {}

  private isPromoter(actor: PortalActor) {
    return actor.role === 'PROMOTER';
  }

  /** El margen de la boletera (`internal`) es solo de su equipo: ni el promotor ni el gerente de recinto lo reciben. */
  private seesMargin(actor: PortalActor) {
    return !this.isPromoter(actor) && actor.role !== 'VENUE_MANAGER';
  }

  /** El evento, si quien pide puede verlo. 404 para no revelar si existe. */
  async eventFor(actor: PortalActor, eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        slug: true,
        image: true,
        status: true,
        startsAt: true,
        timezone: true,
        organizationId: true,
        venue: { select: { name: true, city: true, timezone: true } },
      },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    if (this.isPromoter(actor)) {
      const access = await this.prisma.eventPromoterAccess.findUnique({
        where: { eventId_userId: { eventId, userId: actor.sub } },
        select: { revokedAt: true },
      });
      if (!access || access.revokedAt) throw new NotFoundException('Evento no encontrado');
      return event;
    }
    if (actor.role !== 'SUPER_ADMIN' && event.organizationId !== actor.organizationId) {
      throw new NotFoundException('Evento no encontrado');
    }
    return event;
  }

  /**
   * Estado de cuenta del evento línea por línea (conceptos de cobro, 16-12-2026). El promotor ve lo que le toca y lo
   * que se le descuenta; el desglose de cargos que se queda la plataforma es solo para el equipo de la boletera.
   */
  async statement(actor: PortalActor, eventId: string) {
    const event = await this.eventFor(actor, eventId);
    if (!this.statements) throw new NotFoundException('Estado de cuenta no disponible');
    const s = await this.statements.build(event.id);
    if (!this.isPromoter(actor)) return s;
    return {
      ...s,
      fees: [],
      rows: s.rows.filter((r) => !r.key.startsWith('FEE_')),
    };
  }

  async statementCsv(actor: PortalActor, eventId: string) {
    return statementCsv((await this.statement(actor, eventId)) as never);
  }

  async listEvents(actor: PortalActor) {
    const where: Prisma.EventWhereInput = this.isPromoter(actor)
      ? { promoterAccess: { some: { userId: actor.sub, revokedAt: null } } }
      : actor.role === 'SUPER_ADMIN'
        ? {}
        : { organizationId: actor.organizationId ?? '__sin_organizacion__' };
    const select = {
      id: true,
      title: true,
      image: true,
      status: true,
      startsAt: true,
      timezone: true,
      venue: { select: { name: true, city: true, timezone: true } },
      offers: { select: { totalQuantity: true, soldQuantity: true } },
    } satisfies Prisma.EventSelect;
    // Primero los que vienen: ordenados desde el más viejo, con más de 200 eventos los próximos no salían. Lo que sobra
    // del tope se llena con los más recientes de los pasados. Uno de anoche todavía cuenta como próximo.
    const corte = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const proximos = await this.prisma.event.findMany({
      where: { AND: [where, { startsAt: { gte: corte } }] },
      orderBy: { startsAt: 'asc' },
      take: MAX_EVENTOS,
      select,
    });
    const pasados =
      proximos.length < MAX_EVENTOS
        ? await this.prisma.event.findMany({
            where: { AND: [where, { startsAt: { lt: corte } }] },
            orderBy: { startsAt: 'desc' },
            take: MAX_EVENTOS - proximos.length,
            select,
          })
        : [];
    const events = [...pasados.reverse(), ...proximos];
    return events.map(({ offers, ...e }) => ({
      ...e,
      // Zona en que se dice la hora del evento (Event.timezone, luego la del recinto): «20:00 · hora de Cancún».
      timezone: eventTimeZone(e),
      capacity: offers.reduce((n, o) => n + o.totalQuantity, 0),
      sold: offers.reduce((n, o) => n + o.soldQuantity, 0),
    }));
  }

  async summary(actor: PortalActor, eventId: string) {
    const event = await this.eventFor(actor, eventId);
    // Ventas por hora (hoy y los 7 días anteriores, hora de México) para «Ritmo de venta». Campo aditivo `hourly`.
    const hourlyWin = hourlyWindow(new Date());
    const [
      offers,
      ticketGroups,
      itemGroups,
      orderAgg,
      daily,
      hourlyRows,
      checkedIn,
      lastHour,
      refundRows,
    ] = await Promise.all([
      this.prisma.offer.findMany({
        where: { eventId },
        orderBy: { basePrice: 'asc' },
        select: {
          id: true,
          name: true,
          zone: true,
          basePrice: true,
          totalQuantity: true,
          soldQuantity: true,
          remainingQuantity: true,
          holdQuantity: true,
        },
      }),
      this.prisma.ticket.groupBy({
        by: ['offerId', 'status'],
        // Lo que sobra por cupo no es aforo de la zona.
        where: { eventId, NOT: SOBRA_POR_CUPO },
        _count: { _all: true },
      }),
      this.prisma.orderItem.groupBy({
        by: ['offerId'],
        where: { order: { ...PAID, eventId } },
        _sum: { subtotal: true, quantity: true },
      }),
      this.prisma.order.aggregate({
        where: { ...PAID, eventId },
        _count: { _all: true },
        _sum: {
          subtotal: true,
          discountAmount: true,
          fees: true,
          commissionAmount: true,
          taxAmount: true,
          totalAmount: true,
        },
      }),
      this.prisma.$queryRaw<
        Array<{ day: Date; orders: bigint; tickets: bigint; revenue: unknown }>
      >`
          SELECT date_trunc('day', COALESCE(o."completedAt", o."createdAt") AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS day,
                 COUNT(DISTINCT o.id) AS orders,
                 COALESCE(SUM(i.quantity), 0) AS tickets,
                 COALESCE(SUM(i.subtotal), 0) AS revenue
          FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id
          WHERE o."eventId" = ${eventId} AND o.status IN (${SOLD_ORDER_STATUS_SQL})
            AND o.channel NOT IN ('COURTESY', 'RESALE') AND ${REAL_ORDER_SQL}
          GROUP BY 1 ORDER BY 1`,
      // Misma cuenta que `daily`, abierta por hora de México y limitada a hoy y los 7 días anteriores.
      this.prisma.$queryRaw<HourlyDbRow[]>`
          SELECT date_trunc('hour', COALESCE(o."completedAt", o."createdAt") AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS hour,
                 COUNT(DISTINCT o.id) AS orders,
                 COALESCE(SUM(i.quantity), 0) AS tickets,
                 COALESCE(SUM(i.subtotal), 0) AS revenue
          FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id
          WHERE o."eventId" = ${eventId} AND o.status IN (${SOLD_ORDER_STATUS_SQL})
            AND o.channel NOT IN ('COURTESY', 'RESALE') AND ${REAL_ORDER_SQL}
            AND COALESCE(o."completedAt", o."createdAt") >= ${hourlyWin.start}::timestamptz AT TIME ZONE 'UTC'
          GROUP BY 1 ORDER BY 1`,
      this.prisma.ticket.count({ where: { eventId, checkedInAt: { not: null } } }),
      this.prisma.ticket.count({
        where: { eventId, checkedInAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
      }),
      // Reembolsos ya procesados de ESAS mismas órdenes (solo el equipo de la boletera ve el neto). Con la orden:
      // de cada uno el promotor solo devuelve la parte de boleto, no el cargo por servicio ni el IVA del comprador.
      !this.seesMargin(actor)
        ? Promise.resolve(null)
        : this.prisma.refund.findMany({
            where: { status: RefundStatus.COMPLETED, order: { ...PAID, eventId } },
            select: {
              amount: true,
              order: {
                select: {
                  totalAmount: true,
                  discountAmount: true,
                  items: { select: { subtotal: true } },
                },
              },
            },
          }),
    ]);

    // Puerta por día (hora de México): cuántos entraron y cuántos salieron. Un evento de varias fechas se lee
    // día por día. Solo lecturas válidas; la salida es la lectura con motivo EXIT y el reingreso cuenta como entrada.
    const door = await this.prisma.$queryRaw<Array<{ day: Date; entries: bigint; exits: bigint }>>`
      SELECT date_trunc('day', s."scannedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS day,
             COUNT(*) FILTER (WHERE s.reason IS DISTINCT FROM 'EXIT') AS entries,
             COUNT(*) FILTER (WHERE s.reason = 'EXIT') AS exits
      FROM "TicketScan" s JOIN "Ticket" t ON t.id = s."ticketId"
      WHERE t."eventId" = ${eventId} AND s.success = true
      GROUP BY 1 ORDER BY 1`;

    // Con mapa de butacas el boleto es la verdad; en admisión general cuentan los números de la oferta.
    const ticketsBy = new Map<string, { total: number; sold: number; held: number }>();
    for (const g of ticketGroups) {
      const row = ticketsBy.get(g.offerId) ?? { total: 0, sold: 0, held: 0 };
      row.total += g._count._all;
      if (SOLD.includes(g.status)) row.sold += g._count._all;
      if (g.status === TicketStatus.HELD) row.held += g._count._all;
      ticketsBy.set(g.offerId, row);
    }
    const revenueBy = new Map(itemGroups.map((g) => [g.offerId, money(g._sum.subtotal)]));

    const zones = offers.map((o) => {
      const t = ticketsBy.get(o.id);
      const capacity = t && t.total > 0 ? t.total : o.totalQuantity;
      const sold = t && t.total > 0 ? t.sold : o.soldQuantity;
      const held = t && t.total > 0 ? t.held : o.holdQuantity;
      return {
        offerId: o.id,
        name: o.name || o.zone,
        price: money(o.basePrice),
        capacity,
        sold,
        held,
        available: Math.max(0, capacity - sold - held),
        revenue: revenueBy.get(o.id) ?? 0,
        // Lo vendido a precio de lista: incluye taquilla y ventas fuera de línea que no pasan por una orden en línea.
        soldValue: money(sold * Number(o.basePrice)),
      };
    });

    const capacity = zones.reduce((n, z) => n + z.capacity, 0);
    const sold = zones.reduce((n, z) => n + z.sold, 0);
    const held = zones.reduce((n, z) => n + z.held, 0);
    // 19-12-2026: el Resumen sumaba `order.subtotal` ($18,620 en Concierto Demo) y Días y Zonas
    // sumaban las partidas ($11,700): órdenes viejas guardaron cargos dentro del subtotal. Ahora
    // las tres vistas salen de las mismas partidas, y Días incluye todas las fechas (antes solo
    // 60 días y solo órdenes con `completedAt`).
    const itemsRevenue = itemGroups.reduce((n, g) => n + Number(g._sum.subtotal ?? 0), 0);
    const ticketRevenue = money(itemsRevenue - Number(orderAgg._sum.discountAmount ?? 0));

    const result = {
      event: {
        id: event.id,
        title: event.title,
        slug: event.slug,
        image: event.image,
        status: event.status,
        startsAt: event.startsAt,
        timezone: eventTimeZone(event),
        venue: event.venue,
      },
      totals: {
        capacity,
        sold,
        held,
        available: Math.max(0, capacity - sold - held),
        orders: orderAgg._count._all,
        ticketRevenue,
        soldValue: money(zones.reduce((n, z) => n + z.soldValue, 0)),
        checkedIn,
        checkedInLastHour: lastHour,
      },
      zones,
      daily: daily.map((d) => ({
        day: d.day.toISOString().slice(0, 10),
        orders: Number(d.orders),
        tickets: Number(d.tickets),
        revenue: money(Number(d.revenue)),
      })),
      hourly: assembleHourly(hourlyRows ?? [], hourlyWin),
      door: door
        .filter((d) => d.day instanceof Date)
        .map((d) => ({
          day: d.day.toISOString().slice(0, 10),
          entries: Number(d.entries ?? 0),
          exits: Number(d.exits ?? 0),
        })),
    };
    if (!this.seesMargin(actor)) return result;
    const refunds = money((refundRows ?? []).reduce((n, r) => n + Number(r.amount), 0));
    const refundedTickets = money(
      (refundRows ?? []).reduce((n, r) => n + refundTicketPart(r.order, r.amount), 0)
    );
    return {
      ...result,
      // Solo el equipo de la boletera: lo que pagó el público, el cargo por servicio y nuestra comisión.
      internal: {
        collected: money(orderAgg._sum.totalAmount),
        serviceFees: money(orderAgg._sum.fees),
        commission: money(orderAgg._sum.commissionAmount),
        tax: money(orderAgg._sum.taxAmount),
        discounts: money(orderAgg._sum.discountAmount),
        ticketRevenue,
        ourMargin: money(
          Number(orderAgg._sum.fees ?? 0) + Number(orderAgg._sum.commissionAmount ?? 0)
        ),
        refunds,
        // La parte de boleto de esos reembolsos: lo único que sale del promotor.
        refundedTickets,
        // Neto = boletos − comisión − parte de boleto de los reembolsos de estas mismas órdenes.
        promoterNet: money(
          ticketRevenue - Number(orderAgg._sum.commissionAmount ?? 0) - refundedTickets
        ),
      },
    };
  }

  /**
   * Ventas por tipo de comprador (General, Niño, INAPAM…) y por zona, con lo pagado por boletos.
   * Sin cargo por servicio ni comisión: el promotor también lo ve. Cortesías fuera (no son venta).
   */
  async buyerTypes(actor: PortalActor, eventId: string) {
    await this.eventFor(actor, eventId);
    const groups = await this.prisma.orderItem.groupBy({
      by: ['buyerTypeName', 'offerId'],
      where: { order: { ...PAID, eventId } },
      _sum: { quantity: true, subtotal: true },
    });
    const offerIds = [...new Set(groups.map((g) => g.offerId))];
    const offers = offerIds.length
      ? await this.prisma.offer.findMany({
          where: { id: { in: offerIds } },
          select: { id: true, name: true, zone: true },
        })
      : [];
    const zoneName = new Map(offers.map((o) => [o.id, o.name || o.zone]));

    type Row = {
      type: string;
      tickets: number;
      revenue: number;
      zones: { zone: string; tickets: number; revenue: number }[];
    };
    const byType = new Map<string, Row>();
    let totalTickets = 0;
    let totalRevenue = 0;
    for (const g of groups) {
      const type = g.buyerTypeName?.trim() || 'General';
      const tickets = Number(g._sum.quantity ?? 0);
      const revenue = money(g._sum.subtotal);
      const row = byType.get(type) ?? { type, tickets: 0, revenue: 0, zones: [] };
      row.tickets += tickets;
      row.revenue = money(row.revenue + revenue);
      row.zones.push({ zone: zoneName.get(g.offerId) ?? 'Zona', tickets, revenue });
      byType.set(type, row);
      totalTickets += tickets;
      totalRevenue = money(totalRevenue + revenue);
    }
    const types = [...byType.values()]
      .map((r) => ({
        ...r,
        share: totalTickets ? Math.round((r.tickets / totalTickets) * 1000) / 10 : 0,
        zones: r.zones.sort((a, b) => b.tickets - a.tickets),
      }))
      .sort((a, b) =>
        a.type === 'General' ? -1 : b.type === 'General' ? 1 : b.tickets - a.tickets
      );
    return { eventId, totalTickets, totalRevenue, types };
  }

  /**
   * Ventas cruzadas: una celda por zona × día × canal × tipo de comprador, para que el panel arme la tabla que
   * pida (zonas contra canal, contra tipo de comprador o contra día) sin volver a preguntar. Solo boletos e importe
   * de boletos: sin cargo por servicio ni comisión, así que el promotor también lo ve. Cortesías fuera.
   */
  async salesMatrix(actor: PortalActor, eventId: string) {
    await this.eventFor(actor, eventId);
    const [offers, rows] = await Promise.all([
      this.prisma.offer.findMany({
        where: { eventId },
        orderBy: { basePrice: 'desc' },
        select: { id: true, name: true, zone: true, basePrice: true, totalQuantity: true },
      }),
      this.prisma.$queryRaw<
        Array<{
          offerId: string;
          day: Date;
          channel: string;
          buyerType: string | null;
          tickets: bigint;
          revenue: unknown;
          orders: bigint;
        }>
      >`
        SELECT i."offerId" AS "offerId",
               date_trunc('day', o."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS day,
               o.channel::text AS channel,
               NULLIF(TRIM(i."buyerTypeName"), '') AS "buyerType",
               COALESCE(SUM(i.quantity), 0) AS tickets,
               COALESCE(SUM(i.subtotal), 0) AS revenue,
               COUNT(DISTINCT o.id) AS orders
        FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id
        WHERE o."eventId" = ${eventId} AND o.status IN (${SOLD_ORDER_STATUS_SQL}) AND o."completedAt" IS NOT NULL
          AND o.channel NOT IN ('COURTESY', 'RESALE') AND ${REAL_ORDER_SQL}
        GROUP BY 1, 2, 3, 4`,
    ]);
    return {
      eventId,
      zones: offers.map((o) => ({
        offerId: o.id,
        name: o.name || o.zone,
        price: money(o.basePrice),
        capacity: o.totalQuantity,
      })),
      cells: rows
        .filter((r) => r.day instanceof Date)
        .map((r) => ({
          offerId: r.offerId,
          day: r.day.toISOString().slice(0, 10),
          channel: r.channel,
          buyerType: r.buyerType ?? 'General',
          tickets: Number(r.tickets),
          revenue: money(Number(r.revenue)),
          orders: Number(r.orders),
        })),
    };
  }

  /**
   * Ventas por orden, sin cargo por servicio ni comisión (es lo que el promotor puede bajar). Mismo formato que los
   * demás CSV (`common/csv.ts`): BOM, encabezados en español, hora de México, fórmulas neutralizadas. «Estado» dice si
   * la orden tiene reembolso y «Reembolsado (boletos)» la parte de boleto de lo devuelto (en la primera partida de la
   * orden). Se lee por lotes; si hay más del tope, el archivo termina con un aviso en vez de cortarse sin decirlo.
   */
  async salesCsv(actor: PortalActor, eventId: string): Promise<string> {
    await this.eventFor(actor, eventId);
    const { rows: orders, truncated } = await readInBatches(
      (take, cursor) =>
        this.prisma.order.findMany({
          where: { eventId, status: SOLD_ORDERS, event: REAL_EVENT },
          orderBy: [{ completedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            publicId: true,
            status: true,
            completedAt: true,
            createdAt: true,
            channel: true,
            totalAmount: true,
            discountAmount: true,
            refunds: COUNTED_REFUNDS,
            items: {
              select: {
                quantity: true,
                subtotal: true,
                offer: { select: { name: true, zone: true } },
              },
            },
          },
        }),
      CSV_EXPORT_LIMIT
    );
    const lines: unknown[][] = [];
    for (const o of orders) {
      const courtesy = o.channel === SalesChannel.COURTESY;
      const refunded = money(o.refunds.reduce((n, r) => n + refundTicketPart(o, r.amount), 0));
      o.items.forEach((it, index) => {
        lines.push([
          o.publicId,
          soldAtOf(o),
          orderStatusLabel(o.status),
          (it.offer?.name || it.offer?.zone || '') + (courtesy ? ' (cortesía)' : ''),
          it.quantity,
          courtesy ? 0 : money(it.subtotal),
          index === 0 && !courtesy ? refunded : 0,
        ]);
      });
    }
    const csv = toCsv(
      [
        'Orden',
        'Fecha y hora (México)',
        'Estado',
        'Zona',
        'Boletos',
        'Importe de boletos',
        'Reembolsado (boletos)',
      ],
      lines
    );
    return truncated ? csv + csvTruncationNotice(CSV_EXPORT_LIMIT) : csv;
  }

  // ------------------------------------------------------------------ alta de promotores (admin)

  private async adminEvent(actor: PortalActor, eventId: string) {
    if (this.isPromoter(actor)) throw new ForbiddenException();
    return this.eventFor(actor, eventId);
  }

  async listPromoters(actor: PortalActor, eventId: string) {
    await this.adminEvent(actor, eventId);
    const rows = await this.prisma.eventPromoterAccess.findMany({
      where: { eventId },
      orderBy: { createdAt: 'asc' },
      select: {
        createdAt: true,
        revokedAt: true,
        user: {
          select: { id: true, email: true, firstName: true, lastName: true, lastLogin: true },
        },
      },
    });
    return rows.map((r) => ({ ...r.user, grantedAt: r.createdAt, revokedAt: r.revokedAt }));
  }

  async createPromoter(actor: PortalActor, eventId: string, body: Record<string, unknown>) {
    const event = await this.adminEvent(actor, eventId);
    const email = String(body.email ?? '')
      .trim()
      .toLowerCase();
    const firstName = String(body.firstName ?? '').trim();
    const lastName = String(body.lastName ?? '').trim();
    const given = typeof body.password === 'string' ? body.password : '';
    if (!EMAIL.test(email)) throw new BadRequestException('Escribe un correo válido');
    if (firstName.length < 2) throw new BadRequestException('Escribe el nombre del promotor');
    if (given && given.length < 10) {
      throw new BadRequestException('La contraseña debe tener al menos 10 caracteres');
    }

    // Todo o nada: si falla el acceso no queda una cuenta suelta sin contraseña conocida.
    const { userId, password, newAccount } = await this.prisma
      .$transaction(async (tx) => {
        const existing = await tx.user.findUnique({
          where: { email },
          select: { id: true, role: true, organizationId: true },
        });
        let id: string;
        let pass: string | null = null;
        if (existing) {
          // Nunca se convierte en promotor una cuenta de cliente o de personal: daría acceso a quien no se pidió.
          if (existing.role !== 'PROMOTER' || existing.organizationId !== event.organizationId) {
            throw new ConflictException(
              'Ese correo ya tiene otra cuenta en Black Ticket. Usa otro correo para el promotor.'
            );
          }
          // Una cuenta que se volvió PROMOTER por otra vía (cambio de rol en Equipo) no entra por aquí: solo las que
          // nacieron en un evento. Así esta pantalla nunca toma ni cambia la contraseña de un cliente o empleado.
          const born = await tx.eventPromoterAccess.count({ where: { userId: existing.id } });
          if (born === 0) {
            throw new ConflictException(
              'Ese correo ya tiene otra cuenta en Black Ticket. Usa otro correo para el promotor.'
            );
          }
          id = existing.id;
          await tx.user.update({ where: { id }, data: { active: true } });
        } else {
          pass = given || generatePassword();
          const created = await tx.user.create({
            data: {
              email,
              firstName,
              lastName,
              role: 'PROMOTER',
              organizationId: event.organizationId,
              password: await bcrypt.hash(pass, 10),
              provider: 'email',
              // La contraseña se la queda quien lo da de alta: nadie probó el correo. Sin verificar no recibe nada
              // por coincidencia (entra igual: es personal).
              emailVerified: false,
            },
            select: { id: true },
          });
          id = created.id;
        }
        await tx.eventPromoterAccess.upsert({
          where: { eventId_userId: { eventId, userId: id } },
          create: { eventId, userId: id, createdById: actor.sub },
          update: { revokedAt: null },
        });
        return { userId: id, password: pass, newAccount: !existing };
      })
      .catch((e: unknown) => {
        // Dos altas con el mismo correo al mismo tiempo: la segunda choca con el correo único.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new ConflictException('Ese correo se acaba de registrar. Intenta de nuevo.');
        }
        throw e;
      });

    await this.audit.log({
      action: 'promoter.access_granted',
      entityType: 'Event',
      entityId: eventId,
      organizationId: event.organizationId,
      userId: actor.sub,
      metadata: { promoterUserId: userId, email, newAccount },
    });
    // La contraseña sale una sola vez: no se guarda en claro en ningún lado.
    return { userId, email, password, newAccount };
  }

  /** Contraseña nueva para un promotor de este evento (la olvidó o hay que cambiarla). Sale una sola vez. */
  async resetPromoterPassword(actor: PortalActor, eventId: string, userId: string) {
    const event = await this.adminEvent(actor, eventId);
    const row = await this.prisma.eventPromoterAccess.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { id: true, revokedAt: true, user: { select: { email: true, role: true } } },
    });
    if (!row || row.revokedAt || row.user.role !== 'PROMOTER') {
      throw new NotFoundException('Ese promotor no tiene acceso a este evento');
    }
    const password = generatePassword();
    await this.prisma.user.update({
      where: { id: userId },
      data: { password: await bcrypt.hash(password, 10) },
    });
    await this.audit.log({
      action: 'promoter.password_reset',
      entityType: 'Event',
      entityId: eventId,
      organizationId: event.organizationId,
      userId: actor.sub,
      metadata: { promoterUserId: userId },
    });
    return { userId, email: row.user.email, password, newAccount: false };
  }

  async revokePromoter(actor: PortalActor, eventId: string, userId: string) {
    const event = await this.adminEvent(actor, eventId);
    const row = await this.prisma.eventPromoterAccess.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });
    if (!row) throw new NotFoundException('Ese promotor no tiene acceso a este evento');
    // Sin eventos no hay nada que ver: la cuenta se apaga (se reactiva si le vuelven a dar uno). En una sola
    // transacción serializable para que un alta simultánea en otro evento no deje la cuenta apagada con acceso.
    await this.prisma.$transaction(
      async (tx) => {
        await tx.eventPromoterAccess.update({
          where: { id: row.id },
          data: { revokedAt: new Date() },
        });
        const still = await tx.eventPromoterAccess.count({ where: { userId, revokedAt: null } });
        if (still === 0) await tx.user.update({ where: { id: userId }, data: { active: false } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
    await this.audit.log({
      action: 'promoter.access_revoked',
      entityType: 'Event',
      entityId: eventId,
      organizationId: event.organizationId,
      userId: actor.sub,
      metadata: { promoterUserId: userId },
    });
    return { ok: true };
  }
}
