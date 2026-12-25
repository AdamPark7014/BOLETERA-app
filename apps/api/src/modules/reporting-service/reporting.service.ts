import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma, SalesChannel } from '@prisma/client';
import { Observable, from, map, mergeMap, timer } from 'rxjs';
import { CSV_EXPORT_LIMIT, csvTruncationNotice, readInBatches, toCsv } from '../../common/csv';
import {
  addMexicoDays,
  mexicoDayStart,
  mexicoMonthBoundsOf,
  mexicoWeekStart,
} from '../../common/mexico-time';
import {
  COUNTED_REFUNDS,
  SOLD_ORDERS,
  orderStatusLabel,
  salesChannelLabel,
  salesFigures,
  soldAtOf,
  soldAtWhere,
  sumOrderRefunds,
} from '../../common/sales';
import { PrismaService } from '../prisma/prisma.service';
import { REAL_EVENT } from '../../common/sample-event';

@Injectable()
export class ReportingService {
  private logger = new Logger(ReportingService.name);

  constructor(private prisma: PrismaService) {}

  // ==================== REAL-TIME DASHBOARD ====================

  async getRealtimeDashboard(organizationId: string, eventId?: string) {
    const now = new Date();
    // Días de México (el servidor corre en UTC) y una sola fecha de venta: el pago (`common/sales.ts`).
    const today = mexicoDayStart(now);
    const tomorrow = addMexicoDays(today, 1);
    // Esta semana = los últimos 7 días de México contando hoy; la anterior, los 7 de antes: ventanas iguales.
    const weekStart = addMexicoDays(today, -6);

    // F2-10: `?eventId=` es libre y el guard sólo valida `:organizationId`.
    // Los agregados de pedidos ya filtraban por organización, pero el título del
    // evento y los conteos de boletos (`totalTickets`/`soldTickets`) van sólo
    // por `eventId`: sin este filtro, apuntar al evento de otro promotor
    // devolvía su nombre y su ocupación real.
    const event = eventId
      ? await this.prisma.event.findFirst({
          where: { id: eventId, organizationId },
          include: { venue: true, organization: true },
        })
      : null;

    if (eventId && !event) {
      throw new ForbiddenException('Organization access denied');
    }

    // Today's sales
    const todaySales = await this.prisma.order.findMany({
      where: {
        organizationId,
        ...(eventId && { eventId }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere({ gte: today, lt: tomorrow }),
      },
    });

    const todayRevenue = todaySales.reduce((sum, o) => sum + Number(o.totalAmount), 0);

    // This week's sales
    const weekSales = await this.prisma.order.findMany({
      where: {
        organizationId,
        ...(eventId && { eventId }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere({ gte: weekStart, lt: tomorrow }),
      },
    });

    const weekRevenue = weekSales.reduce((sum, o) => sum + Number(o.totalAmount), 0);

    // Channel breakdown
    const channelSales = await this.prisma.order.groupBy({
      by: ['channel'],
      where: {
        organizationId,
        ...(eventId && { eventId }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere({ gte: weekStart, lt: tomorrow }),
      },
      _sum: { totalAmount: true },
      _count: true,
    });

    const channelData = channelSales.map((cs) => ({
      channel: cs.channel,
      orders: cs._count,
      revenue: Number(cs._sum.totalAmount ?? 0),
    }));

    // Occupancy
    const totalTickets = eventId ? await this.prisma.ticket.count({ where: { eventId } }) : 0;

    const soldTickets = eventId
      ? await this.prisma.ticket.count({
          where: { eventId, status: { in: ['SOLD', 'HELD'] } },
        })
      : 0;

    const occupancy = totalTickets > 0 ? (soldTickets / totalTickets) * 100 : 0;

    // Key metrics
    const avgOrderValue = todaySales.length > 0 ? todayRevenue / todaySales.length : 0;

    const previousWeekRevenue = await this.getPreviousWeekRevenue(
      organizationId,
      weekStart,
      eventId
    );
    const growthPct =
      previousWeekRevenue > 0
        ? (((weekRevenue - previousWeekRevenue) / previousWeekRevenue) * 100).toFixed(1)
        : weekRevenue > 0
          ? '100.0'
          : '0.0';

    return {
      generatedAt: now,
      event: event ? { id: event.id, title: event.title } : null,
      metrics: {
        todayRevenue: parseFloat(todayRevenue.toFixed(2)),
        todayOrders: todaySales.length,
        weekRevenue: parseFloat(weekRevenue.toFixed(2)),
        weekOrders: weekSales.length,
        avgOrderValue: parseFloat(avgOrderValue.toFixed(2)),
        occupancy: parseFloat(occupancy.toFixed(1)),
        soldTickets,
        totalTickets,
      },
      channels: channelData,
      trend: {
        previousWeekRevenue: parseFloat(previousWeekRevenue.toFixed(2)),
        growth: `${growthPct}%`,
      },
    };
  }

  // ==================== SETTLEMENT REPORTS ====================

  async generateSettlementReport(organizationId: string, period: 'DAILY' | 'WEEKLY' | 'MONTHLY') {
    const now = new Date();
    let dateFilter: { gte: Date; lt: Date };

    // Día, semana (de domingo a domingo) y mes calendario, en hora de México.
    if (period === 'DAILY') {
      const start = mexicoDayStart(now);
      dateFilter = { gte: start, lt: addMexicoDays(start, 1) };
    } else if (period === 'WEEKLY') {
      const start = mexicoWeekStart(now);
      dateFilter = { gte: start, lt: addMexicoDays(start, 7) };
    } else {
      const { start, nextStart } = mexicoMonthBoundsOf(now);
      dateFilter = { gte: start, lt: nextStart };
    }

    // Get all completed orders
    const orders = await this.prisma.order.findMany({
      where: {
        organizationId,
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere(dateFilter),
      },
      include: {
        event: true,
        items: true,
        payment: true,
        refunds: COUNTED_REFUNDS,
      },
    });

    // Regla única de ventas (`common/sales.ts`): neto = bruto − comisión (la guardada en cada orden, también si es 0)
    // − reembolsos de estas mismas órdenes.
    const {
      gross: grossRevenue,
      commission: commissionAmount,
      refunds: refundedAmount,
      net: netRevenue,
    } = salesFigures(orders);

    // Payment breakdown
    const paymentMethods: Record<string, { count: number; amount: number }> = {};

    for (const order of orders) {
      if (!order.payment) continue;
      const gateway = String(order.payment.gateway ?? 'unknown');
      if (!paymentMethods[gateway]) {
        paymentMethods[gateway] = { count: 0, amount: 0 };
      }
      paymentMethods[gateway].count++;
      paymentMethods[gateway].amount += Number(order.payment.amount ?? 0);
    }

    return {
      organizationId,
      period,
      dateRange: dateFilter,
      summary: {
        grossRevenue: parseFloat(grossRevenue.toFixed(2)),
        commission: parseFloat(commissionAmount.toFixed(2)),
        refunds: parseFloat(refundedAmount.toFixed(2)),
        netRevenue: parseFloat(netRevenue.toFixed(2)),
        totalOrders: orders.length,
        avgOrderValue:
          orders.length > 0 ? parseFloat((grossRevenue / orders.length).toFixed(2)) : 0,
      },
      paymentMethods,
      generatedAt: now,
    };
  }

  // ==================== HEATMAP ANALYTICS ====================

  async getOccupancyHeatmap(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    const tickets = await this.prisma.ticket.findMany({
      where: { eventId },
    });

    const heatmap: Record<string, { sold: number; total: number; percentage: number }> = {};

    for (const ticket of tickets) {
      const section = ticket.section || 'general';

      if (!heatmap[section]) {
        heatmap[section] = { sold: 0, total: 0, percentage: 0 };
      }

      heatmap[section].total++;
      if (ticket.status === 'SOLD') {
        heatmap[section].sold++;
      }
    }

    // Calculate percentages
    for (const section in heatmap) {
      heatmap[section].percentage = (heatmap[section].sold / heatmap[section].total) * 100 || 0;
    }

    return {
      eventId,
      eventTitle: event?.title,
      heatmap,
      generatedAt: new Date(),
    };
  }

  // ==================== PREDICTIVE ANALYTICS ====================

  async predictOccupancy(
    eventId: string
  ): Promise<{ predictedOccupancy: number; confidence: number; recommendation: string }> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { _count: { select: { orders: true, tickets: true } } },
    });

    if (!event) {
      return { predictedOccupancy: 0, confidence: 0, recommendation: 'Event not found' };
    }

    const currentOccupancy =
      event._count.tickets > 0 ? (event._count.orders / event._count.tickets) * 100 : 0;

    // Days until event
    const daysUntil = Math.ceil(
      (new Date(event.startsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );

    // Predictive model (simplified)
    // Assumptions: Sales accelerate closer to event date
    let predictedOccupancy = currentOccupancy;
    let confidence = 0;

    if (daysUntil > 60) {
      // Early stage: predict based on historical similar events
      predictedOccupancy = currentOccupancy + daysUntil * 0.5; // 0.5% per day
      confidence = 0.4;
    } else if (daysUntil > 14) {
      // Mid stage: acceleration predicted
      predictedOccupancy = currentOccupancy + daysUntil * 1.5;
      confidence = 0.65;
    } else if (daysUntil > 0) {
      // Final stage: high confidence
      predictedOccupancy = currentOccupancy + daysUntil * 3;
      confidence = 0.85;
    }

    predictedOccupancy = Math.min(predictedOccupancy, 100);

    // Recommendation
    let recommendation = '';
    if (predictedOccupancy > 85) {
      recommendation =
        'Event trending towards SOLD OUT. Consider price increase or demand-based pricing.';
    } else if (predictedOccupancy > 60) {
      recommendation = 'Event on track for strong sales. Monitor and optimize marketing.';
    } else if (predictedOccupancy > 30) {
      recommendation = 'Moderate sales. Consider promotional campaigns or price reductions.';
    } else {
      recommendation =
        'Low occupancy predicted. Urgent action required - evaluate pricing, marketing, or event details.';
    }

    return {
      predictedOccupancy: parseFloat(predictedOccupancy.toFixed(1)),
      confidence: parseFloat(confidence.toFixed(2)),
      recommendation,
    };
  }

  // ==================== CHANNEL PERFORMANCE ====================

  async getChannelPerformance(organizationId: string, eventId?: string) {
    const channels = Object.values(SalesChannel);

    const performance = await Promise.all(
      channels.map(async (channel) => {
        const orders = await this.prisma.order.findMany({
          where: {
            organizationId,
            channel,
            ...(eventId && { eventId }),
            status: SOLD_ORDERS,
            event: REAL_EVENT,
          },
        });

        const revenue = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
        const avgValue = orders.length > 0 ? revenue / orders.length : 0;

        return {
          channel,
          orders: orders.length,
          revenue: parseFloat(revenue.toFixed(2)),
          avgOrderValue: parseFloat(avgValue.toFixed(2)),
          percentage: 0, // Will calculate after all channels
        };
      })
    );

    const totalRevenue = performance.reduce((sum, p) => sum + p.revenue, 0);

    // Calculate percentages
    performance.forEach((p) => {
      p.percentage = totalRevenue > 0 ? (p.revenue / totalRevenue) * 100 : 0;
    });

    return {
      channels: performance,
      totalRevenue: parseFloat(totalRevenue.toFixed(2)),
      generatedAt: new Date(),
    };
  }

  // ==================== CUSTOMER ANALYTICS ====================

  async getCustomerAnalytics(organizationId: string) {
    // Repeat customers
    const customerOrders = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { organizationId, status: SOLD_ORDERS, event: REAL_EVENT },
      _count: { _all: true },
      _sum: { totalAmount: true },
    });

    const repeatCustomers = customerOrders.filter((co) => co._count._all >= 2).length;
    const newCustomers = customerOrders.filter((co) => co._count._all === 1).length;

    const totalSpent = customerOrders.reduce(
      (sum, co) => sum + Number(co._sum?.totalAmount ?? 0),
      0
    );
    const avgCustomerValue = customerOrders.length > 0 ? totalSpent / customerOrders.length : 0;

    return {
      uniqueCustomers: customerOrders.length,
      repeatCustomers,
      newCustomers,
      repeatRate: customerOrders.length > 0 ? (repeatCustomers / customerOrders.length) * 100 : 0,
      totalSpent: parseFloat(totalSpent.toFixed(2)),
      avgCustomerValue: parseFloat(avgCustomerValue.toFixed(2)),
    };
  }

  // ==================== REVENUE FORECAST ====================

  async generateRevenueForecast(organizationId: string, days: number = 30) {
    // `:days` viene de la URL sin validar y el bucle lanza una consulta por día:
    // `/forecast/:org/100000` eran 100 000 consultas secuenciales por petición.
    const horizon = Math.min(Math.max(Number.isFinite(days) ? Math.trunc(days) : 30, 1), 365);
    const forecast = [];
    const now = new Date();

    for (let i = 0; i < horizon; i++) {
      // Día de México; su inicio cae a las 06:00 UTC del mismo día, así que la fecha ISO es la de México.
      const date = addMexicoDays(mexicoDayStart(now), i);

      const actualOrders = await this.prisma.order.findMany({
        where: {
          organizationId,
          status: SOLD_ORDERS,
          event: REAL_EVENT,
          ...soldAtWhere({ gte: date, lt: addMexicoDays(date, 1) }),
        },
      });

      const actualRevenue = actualOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0);

      // Simple forecast: same as previous day + trend
      const predictedRevenue = actualRevenue * 1.05; // 5% growth assumption

      forecast.push({
        date: date.toISOString().split('T')[0],
        actual: parseFloat(actualRevenue.toFixed(2)),
        predicted: parseFloat(predictedRevenue.toFixed(2)),
      });
    }

    return {
      organizationId,
      forecastDays: horizon,
      forecast,
      generatedAt: now,
    };
  }

  // ==================== HELPER ====================

  streamRealtimeDashboard(organizationId: string, eventId?: string): Observable<MessageEvent> {
    return timer(0, 10_000).pipe(
      mergeMap(() => from(this.getRealtimeDashboard(organizationId, eventId))),
      map((data) => ({ data: JSON.stringify(data) }) as MessageEvent)
    );
  }

  /**
   * Ventas en CSV para Excel en México: BOM UTF-8, encabezados en español, hora de México, canal y estado con su
   * nombre y montos numéricos sin símbolo (`common/csv.ts`). Cuenta las mismas órdenes que las pantallas de cifras
   * (COMPLETED y PARTIALLY_REFUNDED) por la misma fecha de venta; «Reembolsado» es lo ya devuelto de cada una.
   * Lee por lotes hasta `limit` filas (antes cortaba en 5,000 sin avisar); si hay más, el archivo termina con un aviso.
   */
  async exportSalesCsv(
    organizationId: string,
    from?: Date,
    to?: Date,
    limit: number = CSV_EXPORT_LIMIT
  ) {
    const where = {
      organizationId,
      status: SOLD_ORDERS,
      event: REAL_EVENT,
      ...(from || to ? soldAtWhere({ ...(from && { gte: from }), ...(to && { lte: to }) }) : {}),
    };
    const { rows: orders, truncated } = await readInBatches(
      (take, cursor) => this.fetchSalesBatch(where, take, cursor),
      limit
    );

    let csv = toCsv(
      [
        'Orden',
        'Evento',
        'Canal',
        'Estado',
        'Total',
        'Reembolsado',
        'Moneda',
        'Fecha y hora (México)',
        'Correo del comprador',
      ],
      orders.map((o) => [
        o.publicId,
        o.event.title,
        salesChannelLabel(o.channel),
        orderStatusLabel(o.status),
        Number(o.totalAmount),
        Math.round(sumOrderRefunds([o]) * 100) / 100,
        o.currency,
        soldAtOf(o),
        o.buyerEmail,
      ])
    );
    if (truncated) csv += csvTruncationNotice(limit);
    return { filename: `ventas-${organizationId}-${Date.now()}.csv`, csv };
  }

  private fetchSalesBatch(where: Prisma.OrderWhereInput, take: number, cursor?: string) {
    return this.prisma.order.findMany({
      where,
      include: { event: { select: { title: true } }, refunds: COUNTED_REFUNDS },
      orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
  }

  /** La semana anterior: los 7 días de México justo antes de `weekStart`, del mismo tamaño que «esta semana». */
  private async getPreviousWeekRevenue(
    organizationId: string,
    weekStart: Date,
    eventId?: string
  ): Promise<number> {
    const previousWeekOrders = await this.prisma.order.findMany({
      where: {
        organizationId,
        ...(eventId && { eventId }),
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere({ gte: addMexicoDays(weekStart, -7), lt: weekStart }),
      },
    });

    return previousWeekOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
  }
}
