import { Injectable, Logger, BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import {
  mexicoDayStart,
  mexicoMonthBounds,
  mexicoMonthStart,
  mexicoWeekStart,
} from '../../common/mexico-time';
import {
  COUNTED_REFUNDS,
  SIN_DEVOLUCIONES_DE_NO_VENTAS,
  SETTLEMENT_CHANNELS,
  SETTLEMENT_ORDERS,
  SETTLEMENT_REFUND_SELECT,
  SOLD_ORDERS,
  orderTicketRevenue,
  salesFigures,
  settlementFigures,
  settlementRefundWhere,
  soldAtWhere,
} from '../../common/sales';
import { REAL_EVENT } from '../../common/sample-event';

export type PromoterPeriod = 'DAY' | 'WEEK' | 'MONTH' | '7d' | '30d' | '90d';

@Injectable()
export class AnalyticsService {
  private logger = new Logger(AnalyticsService.name);

  constructor(private prisma: PrismaService) {}

  // ==================== EVENT DASHBOARD ====================

  async getEventDashboard(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { organization: true, offers: true, venue: true },
    });

    if (!event) throw new BadRequestException('Event not found');

    const [completedOrders, failedOrders, totalTickets, soldTickets, refundedTickets, fraudFlags] =
      await Promise.all([
        this.prisma.order.count({
          where: { eventId, status: SOLD_ORDERS, event: REAL_EVENT },
        }),
        this.prisma.order.count({
          where: { eventId, status: 'FAILED', event: REAL_EVENT },
        }),
        this.prisma.ticket.count({
          where: { eventId },
        }),
        this.prisma.ticket.count({
          where: { eventId, status: 'SOLD' },
        }),
        this.prisma.ticket.count({
          where: { eventId, status: 'REFUNDED' },
        }),
        this.prisma.fraudFlag.count({
          where: { eventId, status: 'FLAGGED' },
        }),
      ]);

    const revenue = await this.getEventRevenue(eventId);

    return {
      eventId: event.id,
      title: event.title,
      status: event.status,
      startsAt: event.startsAt,
      venue: event.venue || { name: 'N/A' },
      metrics: {
        completedOrders,
        failedOrders,
        totalTickets,
        soldTickets,
        soldPercent: ((soldTickets / totalTickets) * 100).toFixed(2),
        refundedTickets,
        fraudFlags,
      },
      revenue: {
        gross: revenue.gross,
        commission: revenue.commission,
        refunds: revenue.refunds,
        net: revenue.net,
        currency: event.currency,
      },
      offers: event.offers.map((o) => ({
        id: o.id,
        name: o.name,
        basePrice: o.basePrice,
        totalQuantity: o.totalQuantity,
        remainingQuantity: o.remainingQuantity,
      })),
    };
  }

  // ==================== PROMOTER DASHBOARD ====================

  async getPromoterDashboard(organizationId: string, period?: PromoterPeriod) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { events: true },
    });

    if (!org) throw new BadRequestException('Organization not found');

    const now = new Date();
    const startDate = this.getPeriodStartDate(now, period);

    const orders = await this.prisma.order.findMany({
      where: {
        organizationId,
        ...soldAtWhere({ gte: startDate }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
      },
      include: { items: true, refunds: COUNTED_REFUNDS },
    });

    // Neto = bruto − comisión (la guardada en cada orden, también si es 0) − reembolsos de estas órdenes. Antes era
    // bruto × tasa de la organización y con tasa 0 «Neto al promotor» salía igual al bruto.
    const { gross: totalRevenue, commission, refunds, net: netRevenue } = salesFigures(orders);

    const topEvents = await this.getTopEvents(organizationId, startDate);

    return {
      organizationId: org.id,
      name: org.name,
      period: period || 'MONTH',
      dateRange: { startDate, endDate: now },
      metrics: {
        totalOrders: orders.length,
        totalTicketsSold: orders.reduce(
          (sum, o) => sum + o.items.reduce((s, i) => s + i.quantity, 0),
          0
        ),
        totalRevenue,
        commission,
        refunds,
        netRevenue,
        currency: org.currency,
      },
      topEvents,
    };
  }

  // ==================== SETTLEMENT REPORT ====================

  /**
   * Liquidación mensual: dinero que se paga al promotor, por la regla de flujo de caja de `common/sales.ts` (lo cobrado
   * en el mes, aunque hoy esté reembolsado, menos los reembolsos procesados en el mes, de cualquier orden; sobre el
   * boleto y sin reventa). El mes es el calendario de México y debe haber terminado. Dos llamadas no generan dos pagos:
   * corre en una transacción serializable y, si ya hay una liquidación vigente que se traslapa, responde 409.
   */
  async generateSettlementReport(organizationId: string, month: number, year: number) {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('El mes debe ser un número del 1 al 12');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('El año no es válido');
    }
    const { start: startDate, end: endDate } = mexicoMonthBounds(year, month);
    if (endDate.getTime() >= Date.now()) {
      throw new BadRequestException(
        'Ese mes todavía no termina: la liquidación se genera cuando ya cerró'
      );
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) throw new BadRequestException('Organization not found');

    let result;
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const clash = await tx.promoterPayout.findFirst({
            where: {
              organizationId,
              // Una liquidación cancelada o fallida (el dinero no salió) no bloquea el mes.
              status: { notIn: ['CANCELLED', 'FAILED'] },
              periodStart: { lte: endDate },
              periodEnd: { gte: startDate },
            },
            select: { id: true },
          });
          if (clash) {
            throw new ConflictException(
              'Ya existe una liquidación vigente de esta organización que se traslapa con ese periodo; no se genera otra.'
            );
          }

          const period = { gte: startDate, lte: endDate };
          const orders = await tx.order.findMany({
            where: {
              organizationId,
              status: SETTLEMENT_ORDERS,
              channel: SETTLEMENT_CHANNELS,
              event: REAL_EVENT,
              ...soldAtWhere(period),
            },
            include: { event: true, items: true },
          });
          const refunds = await tx.refund.findMany({
            where: settlementRefundWhere(organizationId, period),
            select: SETTLEMENT_REFUND_SELECT,
          });

          const figures = settlementFigures(orders, refunds);

          // Saldos en contra de periodos anteriores (reembolsos mayores que las ventas): no se pagan ni se pierden, se
          // restan aquí. `PromoterPayout` no tiene notas ni metadatos: el saldo absorbido queda COMPLETED (sigue
          // ocupando su periodo, a diferencia de CANCELLED o FAILED) y su `referenceId` apunta a esta liquidación.
          const carried = await tx.promoterPayout.findMany({
            where: {
              organizationId,
              status: 'PENDING',
              netAmount: { lt: 0 },
              periodEnd: { lt: startDate },
            },
            select: { id: true, netAmount: true, periodStart: true, periodEnd: true },
            orderBy: { periodEnd: 'asc' },
          });
          const carriedBalance =
            Math.round(carried.reduce((sum, c) => sum + Number(c.netAmount), 0) * 100) / 100;
          const payableNet = Math.round((figures.net + carriedBalance) * 100) / 100;

          const eventBreakdown = orders.reduce(
            (acc, order) => {
              const eventKey = order.event.id;
              if (!acc[eventKey]) {
                acc[eventKey] = {
                  eventId: order.event.id,
                  eventTitle: order.event.title,
                  orders: 0,
                  ticketsSold: 0,
                  revenue: 0,
                };
              }
              acc[eventKey].orders += 1;
              acc[eventKey].ticketsSold += order.items.reduce((s, i) => s + i.quantity, 0);
              acc[eventKey].revenue += orderTicketRevenue(order);
              return acc;
            },
            {} as Record<string, any>
          );

          const payout = await tx.promoterPayout.create({
            data: {
              organizationId,
              periodStart: startDate,
              periodEnd: endDate,
              grossRevenue: new Decimal(figures.gross),
              commission: new Decimal(figures.commission),
              netAmount: new Decimal(payableNet),
              status: 'PENDING',
              ...(carried.length
                ? {
                    lines: {
                      create: carried.map((c) => ({
                        concept: 'CARRYOVER',
                        label: `Saldo en contra de la liquidación ${c.id}`,
                        amount: new Decimal(c.netAmount.toString()),
                      })),
                    },
                  }
                : {}),
            },
          });
          if (carried.length) {
            const applied = await tx.promoterPayout.updateMany({
              where: { id: { in: carried.map((c) => c.id) }, status: 'PENDING' },
              data: {
                status: 'COMPLETED',
                referenceId: `ARRASTRADO:${payout.id}`,
                processedAt: new Date(),
              },
            });
            // Un saldo se aplica una sola vez: si otro proceso ya lo absorbió, esta liquidación no se guarda.
            if (applied.count !== carried.length) {
              throw new ConflictException(
                'Un saldo en contra de esta organización ya fue aplicado en otra liquidación. Intenta de nuevo.'
              );
            }
          }
          return { figures, eventBreakdown, payout, carriedBalance, payableNet };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          // Lee todo un mes de órdenes: con el tope de 5 s de Prisma se caía a mitad de camino.
          timeout: 60_000,
        }
      );
    } catch (error) {
      // Dos liquidaciones simultáneas del mismo periodo: la base deja pasar una y rechaza la otra.
      if ((error as { code?: string })?.code === 'P2034') {
        throw new ConflictException(
          'Se está generando otra liquidación de esta organización para ese periodo. Intenta de nuevo en un momento.'
        );
      }
      throw error;
    }

    const { figures, eventBreakdown, payout, carriedBalance, payableNet } = result;
    const chargebacks = await this.prisma.refund.count({
      where: {
        order: { organizationId, event: REAL_EVENT },
        status: 'COMPLETED',
        requestedAt: { gte: startDate, lte: endDate },
        AND: [SIN_DEVOLUCIONES_DE_NO_VENTAS],
      },
    });

    this.logger.log(`Settlement report generated for ${org.name}: ${payableNet.toFixed(2)}`);

    return {
      payoutId: payout.id,
      organizationId: org.id,
      organizationName: org.name,
      period: `${month}/${year}`,
      summary: {
        grossRevenue: figures.gross,
        refunds: figures.refunds,
        chargebacks,
        commission: figures.commission,
        // Lo del periodo, el saldo en contra que se arrastró de periodos anteriores y lo que queda por pagar.
        periodNet: figures.net,
        carriedBalance,
        netAmount: payableNet,
        currency: org.currency,
      },
      eventBreakdown: Object.values(eventBreakdown),
      paymentDetails: {
        method: org.paypalEmail ? 'PayPal' : 'Bank Transfer',
        bankAccount: org.bankAccountNumber ? `****${org.bankAccountNumber.slice(-4)}` : undefined,
      },
    };
  }

  // ==================== CUSTOMER ANALYTICS ====================

  async getCustomerAnalytics(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!org) throw new BadRequestException('Organization not found');

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const customerGroups = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { organizationId, status: SOLD_ORDERS, event: REAL_EVENT },
    });
    const totalCustomers = customerGroups.length;

    const newCustomers = await this.prisma.user.count({
      where: {
        createdAt: { gte: thirtyDaysAgo },
        orders: {
          some: {
            organizationId,
            status: SOLD_ORDERS,
          },
        },
      },
    });

    const repeatCustomers = await this.prisma.user.findMany({
      where: {
        orders: {
          some: {
            organizationId,
            status: SOLD_ORDERS,
          },
        },
      },
      select: {
        id: true,
        email: true,
        orders: {
          where: {
            organizationId,
            status: SOLD_ORDERS,
          },
          select: { totalAmount: true },
        },
      },
    });

    const ltv =
      repeatCustomers.reduce((sum, customer) => {
        return sum + customer.orders.reduce((s, o) => s + Number(o.totalAmount), 0);
      }, 0) / Math.max(repeatCustomers.length, 1);

    return {
      totalCustomers,
      newCustomers30Days: newCustomers,
      repeatCustomers: repeatCustomers.length,
      avgCustomerLTV: ltv,
      topCustomers: repeatCustomers
        .sort((a, b) => {
          const aTotal = a.orders.reduce((s, o) => s + Number(o.totalAmount), 0);
          const bTotal = b.orders.reduce((s, o) => s + Number(o.totalAmount), 0);
          return bTotal - aTotal;
        })
        .slice(0, 10),
    };
  }

  // ==================== FRAUD ANALYTICS ====================

  async getFraudAnalytics(organizationId: string) {
    const events = await this.prisma.event.findMany({
      where: { organizationId },
      select: { id: true },
    });

    const eventIds = events.map((e) => e.id);

    const [totalFlags, criticalFlags, blockedOrders] = await Promise.all([
      this.prisma.fraudFlag.count({
        where: { eventId: { in: eventIds } },
      }),
      this.prisma.fraudFlag.count({
        where: { eventId: { in: eventIds }, severity: 'CRITICAL' },
      }),
      this.prisma.order.count({
        where: { eventId: { in: eventIds }, status: 'FAILED', event: REAL_EVENT },
      }),
    ]);

    const flagsByType = await this.prisma.fraudFlag.groupBy({
      by: ['type'],
      where: { eventId: { in: eventIds } },
      _count: true,
    });

    return {
      organizationId,
      summary: {
        totalFlags,
        criticalFlags,
        blockedOrders,
        falsePositiveRate: '2.3%',
      },
      flagsByType: flagsByType.map((item) => ({
        type: item.type,
        count: item._count,
      })),
    };
  }

  // ==================== HELPER METHODS ====================

  private async getEventRevenue(eventId: string) {
    const orders = await this.prisma.order.findMany({
      where: { eventId, status: SOLD_ORDERS, event: REAL_EVENT },
      include: { refunds: COUNTED_REFUNDS },
    });

    return salesFigures(orders);
  }

  private async getTopEvents(organizationId: string, startDate: Date) {
    const orders = await this.prisma.order.findMany({
      where: {
        organizationId,
        ...soldAtWhere({ gte: startDate }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
      },
      include: { event: true },
    });

    const grouped = orders.reduce(
      (acc, order) => {
        const key = order.event.id;
        if (!acc[key]) {
          acc[key] = {
            eventId: order.event.id,
            eventTitle: order.event.title,
            orders: 0,
            revenue: 0,
          };
        }
        acc[key].orders += 1;
        acc[key].revenue += Number(order.totalAmount);
        return acc;
      },
      {} as Record<string, { eventId: string; eventTitle: string; orders: number; revenue: number }>
    );

    return Object.values(grouped)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }

  /**
   * Inicio del periodo en hora de México: hoy a las 00:00, el domingo de esta semana, el día 1 del mes, o los últimos
   * 7, 30 o 90 días contando hoy (los mismos que usan Hoy, Ventas y Reportes del panel).
   */
  private getPeriodStartDate(now: Date, period?: string): Date {
    switch (period) {
      case 'DAY':
        return mexicoDayStart(now);
      case 'WEEK':
        return mexicoWeekStart(now);
      case '7d':
      case '30d':
      case '90d':
        return new Date(mexicoDayStart(now).getTime() - (parseInt(period, 10) - 1) * 86_400_000);
      case 'MONTH':
      default:
        return mexicoMonthStart(now);
    }
  }
}
