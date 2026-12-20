import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** México no tiene horario de verano desde 2022: el día va de 06:00 a 06:00 UTC. */
const MX_OFFSET_MS = 6 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Un pago que sigue «pendiente» después de esto ya no es un cliente pagando: es algo que revisar. */
const STUCK_PAYMENT_MS = 30 * 60 * 1000;

export function mexicoDayStart(now: Date): Date {
  const local = new Date(now.getTime() - MX_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + MX_OFFSET_MS
  );
}

type Sale = {
  at: Date;
  amount: number;
  tickets: number;
  channel?: string;
  commission?: number;
};

/** Grupos que enseña la app: web, app, taquilla y lo demás (cortesías, API, corporativo…). */
export function channelGroup(
  channel: string | null | undefined
): 'web' | 'app' | 'taquilla' | 'other' {
  if (channel === 'WEB') return 'web';
  if (channel === 'MOBILE') return 'app';
  if (channel === 'TAQUILLA') return 'taquilla';
  return 'other';
}

export function salesByChannel(sales: Sale[]) {
  const out = {
    web: { amount: 0, tickets: 0, orders: 0 },
    app: { amount: 0, tickets: 0, orders: 0 },
    taquilla: { amount: 0, tickets: 0, orders: 0 },
    other: { amount: 0, tickets: 0, orders: 0 },
  };
  for (const s of sales) {
    const g = out[channelGroup(s.channel)];
    g.amount += s.amount;
    g.tickets += s.tickets;
    g.orders += 1;
  }
  for (const g of Object.values(out)) g.amount = Math.round(g.amount * 100) / 100;
  return out;
}

/** Ventas por hora (0–23, hora de México) de un día que empieza en `dayStart`. */
export function hourlyCurve(sales: Sale[], dayStart: Date) {
  const amount = Array.from({ length: 24 }, () => 0);
  const tickets = Array.from({ length: 24 }, () => 0);
  for (const s of sales) {
    const h = Math.floor((s.at.getTime() - dayStart.getTime()) / HOUR_MS);
    if (h < 0 || h > 23) continue;
    amount[h] += s.amount;
    tickets[h] += s.tickets;
  }
  return { amount: amount.map((v) => Math.round(v * 100) / 100), tickets };
}

/**
 * Tablero «Hoy» de la app de administración (Adam, 20-12-2026; SISTEMA-V2 §8):
 * hoy contra ayer hora por hora (ayer cortado a la misma hora, para comparar parejo),
 * y los contadores de «Por atender». Ventas = órdenes COMPLETED por `completedAt`,
 * igual que el resumen ejecutivo.
 */
@Injectable()
export class TodayBoardService {
  constructor(private readonly prisma: PrismaService) {}

  async board(organizationId: string, eventId?: string, now = new Date()) {
    const todayStart = mexicoDayStart(now);
    const yesterdayStart = new Date(todayStart.getTime() - 24 * HOUR_MS);
    const sameTimeYesterday = new Date(now.getTime() - 24 * HOUR_MS);
    const scope = { organizationId, ...(eventId ? { eventId } : {}) };

    const [orders, pending, org, refundsToday] = await Promise.all([
      this.prisma.order.findMany({
        where: { ...scope, status: 'COMPLETED', completedAt: { gte: yesterdayStart, lte: now } },
        select: {
          totalAmount: true,
          commissionAmount: true,
          channel: true,
          completedAt: true,
          items: { select: { quantity: true } },
        },
      }),
      this.pending(organizationId, eventId, now),
      this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { commissionRate: true },
      }),
      this.prisma.refund.aggregate({
        _sum: { amount: true },
        where: { status: 'COMPLETED', processedAt: { gte: todayStart, lte: now }, order: scope },
      }),
    ]);
    const rate = Number(org?.commissionRate ?? 0);
    const sales: Sale[] = orders.map((o) => {
      const amount = Number(o.totalAmount);
      const stored = Number(o.commissionAmount ?? 0);
      return {
        at: o.completedAt!,
        amount,
        tickets: o.items.reduce((s, i) => s + i.quantity, 0),
        channel: o.channel,
        // Misma regla que el resumen ejecutivo (sumOrderCommission): la guardada o la tasa.
        commission: stored > 0 ? stored : amount * rate,
      };
    });
    const today = sales.filter((s) => s.at >= todayStart);
    const yesterday = sales.filter((s) => s.at < todayStart);
    const ytdSoFar = yesterday.filter((s) => s.at <= sameTimeYesterday);
    const sum = (list: Sale[], k: 'amount' | 'tickets') => list.reduce((a, s) => a + s[k], 0);
    const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null);

    const todayAmount = Math.round(sum(today, 'amount') * 100) / 100;
    const todayCommission = today.reduce((a, x) => a + (x.commission ?? 0), 0);
    const todayRefunds = Number(refundsToday._sum.amount ?? 0);
    const ytdAmount = Math.round(sum(ytdSoFar, 'amount') * 100) / 100;
    return {
      at: now.toISOString(),
      timezone: 'America/Mexico_City',
      currentHour: Math.min(23, Math.floor((now.getTime() - todayStart.getTime()) / HOUR_MS)),
      today: {
        amount: todayAmount,
        tickets: sum(today, 'tickets'),
        orders: today.length,
        avgOrder: today.length ? Math.round((todayAmount / today.length) * 100) / 100 : 0,
        /** Neto = ventas − comisión de la plataforma − reembolsos hechos hoy (igual que el ejecutivo). */
        commission: Math.round(todayCommission * 100) / 100,
        refunds: Math.round(todayRefunds * 100) / 100,
        net: Math.round((todayAmount - todayCommission - todayRefunds) * 100) / 100,
        byChannel: salesByChannel(today),
        byHour: hourlyCurve(today, todayStart),
      },
      yesterday: {
        /** Ayer hasta esta misma hora: la comparación justa. */
        amountSoFar: ytdAmount,
        ticketsSoFar: sum(ytdSoFar, 'tickets'),
        amountFullDay: Math.round(sum(yesterday, 'amount') * 100) / 100,
        byHour: hourlyCurve(yesterday, yesterdayStart),
      },
      /** % contra ayer a la misma hora; null si ayer no hubo ventas. */
      vsYesterdayPct: pct(todayAmount, ytdAmount),
      pending,
    };
  }

  /** «Por atender»: lo que alguien del equipo tiene que mover. */
  async pending(organizationId: string, eventId?: string, now = new Date()) {
    const order = { organizationId, ...(eventId ? { eventId } : {}) };
    const [refundRequests, paidNotIssued, disputes, stuckPayments] = await Promise.all([
      this.prisma.refund.count({ where: { status: 'PENDING', order } }),
      // El dinero entró pero no se pudo emitir: hay que devolverlo.
      this.prisma.order.count({ where: { ...order, status: 'PENDING_REFUND' } }),
      this.prisma.payment.count({ where: { status: 'DISPUTE', orders: { some: order } } }),
      this.prisma.order.count({
        where: {
          ...order,
          status: 'PENDING',
          createdAt: { lt: new Date(now.getTime() - STUCK_PAYMENT_MS) },
          payment: { isNot: null },
        },
      }),
    ]);
    return {
      refundRequests,
      paidNotIssued,
      disputes,
      stuckPayments,
      total: refundRequests + paidNotIssued + disputes + stuckPayments,
    };
  }
}
