import { BadRequestException, Injectable } from '@nestjs/common';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { SOLD_ORDER_STATUS_SQL } from '../../common/sales';
import { PrismaService } from '../prisma/prisma.service';
import {
  ANONYMOUS_EMAIL_SUFFIX,
  CUSTOMER_SEGMENTS,
  cents,
  isCustomerSegment,
  resolveCustomersWindow,
  riskOf,
  segmentOf,
  vipThresholdCents,
  type CustomerAgg,
  type CustomerRisk,
  type CustomerSegment,
} from './customers.rules';
import { REAL_ORDER_SQL } from '../../common/sample-event';

/** Tope de compradores que se agregan por consulta: más allá se avisa con `truncated`, no se calla. */
export const CUSTOMERS_MAX_ROWS = 100_000;
const CACHE_MS = 15_000;

type AggRow = {
  email: string;
  name: string | null;
  phone: string | null;
  orders: number;
  spend_cents: bigint | number;
  first_at: Date;
  last_at: Date;
  channels: string[] | null;
};

type WindowRow = {
  orders: number;
  cents: bigint | number;
  anon_orders: number;
  identified_cents: bigint | number;
};

export type CustomerRow = {
  email: string;
  name: string;
  phone: string | null;
  segment: CustomerSegment;
  risk: CustomerRisk | null;
  orders: number;
  spend: number;
  firstAt: string;
  lastAt: string;
  channels: string[];
};

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** «Clientes» del panel: agregado por comprador (correo) de UNA organización, con la regla de venta única. */
@Injectable()
export class CustomersService {
  private cache = new Map<string, { at: number; rows: CustomerAgg[]; truncated: boolean }>();

  constructor(private prisma: PrismaService) {}

  private requireOrg(orgId: string) {
    // SUPER_ADMIN sin organización: no se adivina de quién son los clientes, se pide.
    if (!orgId) throw new BadRequestException('Elige una organización para ver sus clientes.');
  }

  /** Un renglón por comprador identificado. Agrupa en Postgres; segmenta en código (reglas en `customers.rules`). */
  private async load(orgId: string, now: Date) {
    const hit = this.cache.get(orgId);
    if (hit && now.getTime() - hit.at < CACHE_MS && now.getTime() >= hit.at) return hit;
    const rows = await this.prisma.$queryRaw<AggRow[]>`
      SELECT lower(o."buyerEmail") AS email,
             (array_agg(o."buyerName" ORDER BY COALESCE(o."completedAt", o."createdAt") DESC))[1] AS name,
             (array_agg(o."buyerPhone" ORDER BY COALESCE(o."completedAt", o."createdAt") DESC)
               FILTER (WHERE o."buyerPhone" IS NOT NULL AND o."buyerPhone" <> ''))[1] AS phone,
             COUNT(*)::int AS orders,
             COALESCE(SUM(ROUND(o."totalAmount" * 100)), 0)::bigint AS spend_cents,
             MIN(COALESCE(o."completedAt", o."createdAt")) AS first_at,
             MAX(COALESCE(o."completedAt", o."createdAt")) AS last_at,
             array_agg(DISTINCT o."channel"::text) AS channels
      FROM "Order" o
      WHERE o."organizationId" = ${orgId}
        AND o."status" IN (${SOLD_ORDER_STATUS_SQL})
        AND ${REAL_ORDER_SQL}
        AND o."buyerEmail" LIKE '%@%'
        AND lower(o."buyerEmail") NOT LIKE ${'%' + ANONYMOUS_EMAIL_SUFFIX}
      GROUP BY 1
      ORDER BY MAX(COALESCE(o."completedAt", o."createdAt")) DESC
      LIMIT ${CUSTOMERS_MAX_ROWS + 1}`;
    const truncated = rows.length > CUSTOMERS_MAX_ROWS;
    const aggs: CustomerAgg[] = rows
      .slice(0, CUSTOMERS_MAX_ROWS)
      .filter((r) => isRealBuyerEmail(r.email))
      .map((r) => ({
        email: r.email,
        name: (r.name ?? '').trim() || r.email,
        phone: r.phone,
        orders: n(r.orders),
        spendCents: n(r.spend_cents),
        firstAt: new Date(r.first_at),
        lastAt: new Date(r.last_at),
        channels: r.channels ?? [],
      }));
    const entry = { at: now.getTime(), rows: aggs, truncated };
    this.cache.set(orgId, entry);
    return entry;
  }

  private shape(rows: CustomerAgg[], now: Date): (CustomerRow & { spendCents: number })[] {
    const vip = vipThresholdCents(rows);
    return rows.map((r) => {
      const segment = segmentOf(r, now, vip);
      return {
        email: r.email,
        name: r.name,
        phone: r.phone,
        segment,
        risk: riskOf(r, segment),
        orders: r.orders,
        spend: cents(r.spendCents),
        spendCents: r.spendCents,
        firstAt: r.firstAt.toISOString(),
        lastAt: r.lastAt.toISOString(),
        channels: r.channels,
      };
    });
  }

  /** Cifras de la pantalla. Órdenes y gasto de la ventana son TODA la venta (cuadran con Reportes). */
  async overview(orgId: string, daysRaw?: string, now = new Date()) {
    this.requireOrg(orgId);
    const window = resolveCustomersWindow(daysRaw, now);
    const { rows, truncated } = await this.load(orgId, now);
    const all = this.shape(rows, now);

    const [win] = await this.prisma.$queryRaw<WindowRow[]>`
      SELECT COUNT(*)::int AS orders,
             COALESCE(SUM(ROUND(o."totalAmount" * 100)), 0)::bigint AS cents,
             COUNT(*) FILTER (WHERE NOT (o."buyerEmail" LIKE '%@%' AND lower(o."buyerEmail") NOT LIKE ${'%' + ANONYMOUS_EMAIL_SUFFIX}))::int AS anon_orders,
             COALESCE(SUM(ROUND(o."totalAmount" * 100)) FILTER (WHERE o."buyerEmail" LIKE '%@%' AND lower(o."buyerEmail") NOT LIKE ${'%' + ANONYMOUS_EMAIL_SUFFIX}), 0)::bigint AS identified_cents
      FROM "Order" o
      WHERE o."organizationId" = ${orgId}
        AND o."status" IN (${SOLD_ORDER_STATUS_SQL})
        AND ${REAL_ORDER_SQL}
        AND (
          (o."completedAt" >= ${window.start}::timestamptz AT TIME ZONE 'UTC'
            AND o."completedAt" <= ${window.end}::timestamptz AT TIME ZONE 'UTC')
          OR (o."completedAt" IS NULL
            AND o."createdAt" >= ${window.start}::timestamptz AT TIME ZONE 'UTC'
            AND o."createdAt" <= ${window.end}::timestamptz AT TIME ZONE 'UTC')
        )`;

    const waitlist = await this.prisma.waitlistEntry.count({
      where: { status: 'PENDING', event: { organizationId: orgId } },
    });

    const active = all.filter((c) => c.lastAt >= window.start.toISOString());
    const returning = active.filter((c) => c.orders >= 2).length;
    const identifiedCents = n(win?.identified_cents);
    const segments = CUSTOMER_SEGMENTS.map((key) => {
      const list = all.filter((c) => c.segment === key);
      return {
        key,
        count: list.length,
        amount: cents(list.reduce((sum, c) => sum + c.spendCents, 0)),
      };
    });
    const byRisk = (c: (typeof all)[number]) => c.risk !== null;
    const atRiskAll = all.filter(byRisk);
    const strip = ({ spendCents: _spendCents, ...row }: (typeof all)[number]) => row;

    return {
      window: { days: window.days, from: window.start.toISOString(), to: window.end.toISOString() },
      truncated,
      totals: {
        customers: all.length,
        active: active.length,
        avgSpend: active.length > 0 ? cents(identifiedCents / active.length) : 0,
        repeatRate: active.length > 0 ? Math.round((returning / active.length) * 1000) / 10 : 0,
        atRisk: atRiskAll.length,
        frequent: all.filter((c) => c.orders >= 3).length,
        orders: n(win?.orders),
        spend: cents(n(win?.cents)),
        anonymousOrders: n(win?.anon_orders),
      },
      segments,
      atRisk: [...atRiskAll]
        .sort((a, b) => b.spendCents - a.spendCents)
        .slice(0, 5)
        .map(strip),
      topBuyers: [...all]
        .sort((a, b) => b.spendCents - a.spendCents)
        .slice(0, 5)
        .map(strip),
      waitlist,
    };
  }

  /** Cartera paginada: búsqueda por nombre o correo, segmento y canal. Más recientes primero. */
  async list(
    orgId: string,
    query: { search?: string; segment?: string; channel?: string; page?: string; limit?: string },
    now = new Date()
  ) {
    this.requireOrg(orgId);
    if (query.segment && !isCustomerSegment(query.segment)) {
      throw new BadRequestException('Segmento desconocido.');
    }
    const limit = Math.min(Math.max(Math.trunc(Number(query.limit) || 25), 1), 100);
    const page = Math.max(Math.trunc(Number(query.page) || 1), 1);
    const { rows } = await this.load(orgId, now);
    const q = (query.search ?? '').trim().toLowerCase();
    const filtered = this.shape(rows, now).filter(
      (c) =>
        (!query.segment || c.segment === query.segment) &&
        (!query.channel || c.channels.includes(query.channel)) &&
        (!q || c.name.toLowerCase().includes(q) || c.email.includes(q))
    );
    const start = (page - 1) * limit;
    const data = filtered.slice(start, start + limit).map(({ spendCents: _s, ...row }) => row);
    return { data, page, limit, total: filtered.length, hasMore: start + limit < filtered.length };
  }

  /** Ficha de un cliente: lo que no cabe en el renglón (órdenes totales, evento favorito). */
  async detail(orgId: string, emailRaw: string, now = new Date()) {
    this.requireOrg(orgId);
    const email = (emailRaw ?? '').trim().toLowerCase();
    if (!isRealBuyerEmail(email)) throw new BadRequestException('Indica el correo del cliente.');
    const [summary] = await this.prisma.$queryRaw<{ total: number; sold: number }[]>`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE o."status" IN (${SOLD_ORDER_STATUS_SQL}))::int AS sold
      FROM "Order" o
      WHERE o."organizationId" = ${orgId} AND lower(o."buyerEmail") = ${email}
        AND ${REAL_ORDER_SQL}`;
    const favorite = await this.prisma.$queryRaw<{ title: string; n: number }[]>`
      SELECT e."title" AS title, COUNT(*)::int AS n
      FROM "Order" o JOIN "Event" e ON e."id" = o."eventId"
      WHERE o."organizationId" = ${orgId} AND lower(o."buyerEmail") = ${email}
        AND o."status" IN (${SOLD_ORDER_STATUS_SQL}) AND ${REAL_ORDER_SQL}
      GROUP BY e."title" ORDER BY n DESC, e."title" LIMIT 1`;
    const { rows } = await this.load(orgId, now);
    const mine = rows.find((r) => r.email === email);
    return {
      email,
      completedOrders: n(summary?.sold),
      totalOrders: n(summary?.total),
      favoriteEvent: favorite[0]?.title ?? null,
      phone: mine?.phone ?? null,
    };
  }
}
