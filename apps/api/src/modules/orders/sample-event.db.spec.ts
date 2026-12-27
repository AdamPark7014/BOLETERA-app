import { Prisma, PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { SAMPLE_LABEL } from '../../common/sample-event';
import { EventStatementService } from '../../common/charges/event-statement.service';
import { AccessService } from '../access/access.service';
import { AdminService } from '../admin/admin.service';
import { CustomersService } from '../admin/customers.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { BillingService } from '../billing/billing.service';
import { EventManagementService } from '../event-management/event-management.service';
import { MetricsService } from '../metrics/metrics.service';
import { TodayBoardService } from '../metrics/today-board.service';
import { NotificationService } from '../notification/notification.service';
import { PaymentService } from '../payment/payment.service';
import { ReportingService } from '../reporting-service/reporting.service';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { OrderDeviceService } from './order-device.service';
import { OrdersService } from './orders.service';

/**
 * Evento de muestra (25-12-2026): se compra de principio a fin con pago de demostración y nada de eso es dinero, entrada
 * ni aviso de verdad. Contra Postgres: los filtros de los reportes son consultas reales.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones:
 *   HOLD_CLAIM_DB_URL=postgresql://…/boletera_claim_test node node_modules/jest/bin/jest.js sample-event.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);

const TAG = 'muestra';
const RUN = Date.now().toString(36);

suite('Evento de muestra · candados en el servidor · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;
  const env = { ...process.env };

  beforeAll(() => {
    // Como en producción con el cobro real encendido: la muestra no debe enterarse.
    process.env.CENTUMPAY_LIVE = 'true';
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
    process.env = env;
    if (!prisma) return;
    for (const id of orgs) {
      const events = await prisma.event.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      const eventIds = events.map((e) => e.id);
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, paymentId: true },
      });
      const orderIds = orders.map((o) => o.id);
      await prisma.ticketScan.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.map((o) => o.paymentId).filter((p): p is string => !!p) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    // Las cuentas de invitado que creó la compra (sin organización), ya sin órdenes.
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${TAG}.test` }, orders: { none: {} } },
    });
    await prisma.$disconnect();
  }, 120_000);

  async function seedOrg() {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: slug,
        slug,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    const user = await prisma.user.create({
      data: { email: `cliente-${slug}@${TAG}.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    return { org, venue, user, slug };
  }

  type Org = Awaited<ReturnType<typeof seedOrg>>;

  /** Evento de admisión general con `n` lugares apartados. */
  async function seedEvent(o: Org, esMuestra: boolean, n = 1) {
    seq += 1;
    const slug = `${o.slug}-e${seq}`;
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: o.org.id,
        venueId: o.venue.id,
        title: `Evento ${slug}`,
        startsAt: new Date(Date.now() + 3 * 86_400_000),
        timezone: 'America/Mexico_City',
        status: 'SCHEDULED',
        totalCapacity: 100,
        esMuestra,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 3 * 86_400_000),
      },
    });
    const holdIds: string[] = [];
    for (let i = 0; i < n; i += 1) {
      await prisma.ticket.create({
        data: { code: `${slug}-t${i}`, eventId: event.id, offerId: offer.id, status: 'HELD' },
      });
      const hold = await prisma.seatHold.create({
        data: {
          eventId: event.id,
          offerId: offer.id,
          quantity: 1,
          expiresAt: new Date(Date.now() + 10 * 60_000),
          quotedSubtotal: '100.00',
          quotedFees: '15.00',
          quotedTaxes: '2.40',
          quotedTotal: '117.40',
        },
      });
      holdIds.push(hold.id);
    }
    return { event, offer, holdIds };
  }

  type Ev = Awaited<ReturnType<typeof seedEvent>>;

  function makeOrders() {
    // Una pasarela real «encendida»: cualquier llamada a ella en la muestra es un fallo.
    const gateways = {
      accountForSale: jest.fn(async () => ({ id: 'cuenta-real' })),
      accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
      provider: { createIntent: jest.fn(), capture: jest.fn() },
    };
    const fraud = jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 }));
    const notifications = {
      enqueueOrderConfirmation: jest.fn(async () => undefined),
      enqueuePaymentPending: jest.fn(async () => undefined),
      enqueueFraudAlert: jest.fn(async () => undefined),
    };
    const audit = { log: jest.fn(async () => undefined) };
    const loyalty = {
      loyaltyChargeCode: jest.fn(async () => null),
      recordPromotionUse: jest.fn(async () => undefined),
      awardLoyaltyForPaidOrder: jest.fn(async () => undefined),
    };
    const orders = new OrdersService(
      prisma as never,
      {
        calculatePrice: jest.fn(async ({ quantity }: { quantity: number }) => ({
          subtotal: 100 * quantity,
          fees: 15 * quantity,
          taxes: 2.4 * quantity,
          total: 117.4 * quantity,
          discount: 0,
          lines: [],
          breakdown: { appliedRules: [] },
        })),
      } as never,
      { analyzeFraud: fraud } as never,
      notifications as never,
      audit as never,
      loyalty as never,
      { assertAvailable: jest.fn(async () => undefined), consume: jest.fn() } as never,
      {} as never,
      {} as never,
      { assertCanBuy: jest.fn(async () => undefined) } as never,
      { holdsHaveQueuePass: jest.fn(async () => true) } as never,
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never,
      gateways as never
    );
    const payments = new PaymentService(
      prisma as never,
      notifications as never,
      loyalty as never,
      audit as never,
      undefined,
      gateways as never
    );
    return { orders, payments, gateways, fraud, notifications, loyalty };
  }

  const buy = (s: Ev, extra: Record<string, unknown> = {}) => ({
    eventId: s.event.id,
    offerId: s.offer.id,
    holdIds: s.holdIds,
    buyerName: 'Ana Pérez',
    buyerEmail: `ana-${s.event.id}@${TAG}.test`,
    paymentMethod: 'CARD',
    untrustedRequest: true,
    idempotencyKey: `${RUN}-${s.event.id}-${Math.random().toString(36).slice(2)}`,
    ...extra,
  });

  type Created = {
    id: string;
    publicId: string;
    accessToken?: string;
    paymentAction?: { redirectUrl?: string };
  };

  const code = (e: unknown) =>
    (e as { getResponse?: () => { code?: string } }).getResponse?.().code;

  it('compra: ninguna pasarela real aunque esté encendida; solo tarjeta, en línea y sin códigos', async () => {
    const o = await seedOrg();
    const s = await seedEvent(o, true, 2);
    const { orders, gateways, fraud, notifications } = makeOrders();

    for (const extra of [
      { paymentMethod: 'SPEI' },
      { paymentMethod: 'OXXO' },
      { paymentMethod: 'CASH', untrustedRequest: false, channel: 'TAQUILLA' },
      { paymentMethod: 'COMP', isComp: true, untrustedRequest: false },
      { promotionCode: 'DIEZ' },
    ]) {
      const error = await orders.createOrder(buy(s, extra) as never).catch((e) => e);
      expect(error).toMatchObject({ status: 403 });
      expect(code(error)).toBe('EVENT_IS_SAMPLE');
    }
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(0);

    const created = (await orders.createOrder(buy(s) as never)) as unknown as Created;
    expect(created.paymentAction?.redirectUrl).toContain('demo=1');
    expect(gateways.accountForSale).not.toHaveBeenCalled();
    expect(gateways.provider.createIntent).not.toHaveBeenCalled();
    expect(fraud).not.toHaveBeenCalled();
    expect(notifications.enqueuePaymentPending).not.toHaveBeenCalled();
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: created.id },
      include: { items: true },
    });
    expect(order.status).toBe('PENDING');
    expect(Number(order.commissionAmount)).toBe(0);
    expect(order.items.map((i) => i.buyerTypeName)).toEqual([SAMPLE_LABEL]);
  });

  it('pago: solo la confirmación de demostración la completa; sin correo, sin devolución ni reintento', async () => {
    const o = await seedOrg();
    const s = await seedEvent(o, true, 1);
    const { orders, payments, gateways, notifications, loyalty } = makeOrders();
    const created = (await orders.createOrder(buy(s) as never)) as unknown as Created;
    const order = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
    const amount = Number(order.totalAmount);

    for (const source of ['centumpay_webhook', 'centumpay_reconcile', 'banorte_ipn', 'manual']) {
      const error = await payments
        .completeOrder(created.id, 'ref-real', { amount, currency: 'MXN', source } as never)
        .catch((e) => e);
      expect(code(error)).toBe('EVENT_IS_SAMPLE');
    }
    const retry = await orders
      .retryCardPayment(created.publicId, { accessToken: created.accessToken })
      .catch((e) => e);
    expect(code(retry)).toBe('EVENT_IS_SAMPLE');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.id } })).status).toBe(
      'PENDING'
    );

    await payments.confirmBuyerDemoPurchase(created.id, created.publicId);
    const done = await prisma.order.findUniqueOrThrow({
      where: { id: created.id },
      include: { items: { include: { tickets: true } } },
    });
    expect(done.status).toBe('COMPLETED');
    expect(done.items.flatMap((i) => i.tickets.map((t) => t.status))).toEqual(['SOLD']);
    expect(notifications.enqueueOrderConfirmation).not.toHaveBeenCalled();
    expect(loyalty.awardLoyaltyForPaidOrder).not.toHaveBeenCalled();
    expect(gateways.provider.capture).not.toHaveBeenCalled();
  });

  /** Una venta real de $100 y una de muestra de $999, las dos pagadas hoy, en la misma organización. */
  async function seedSales() {
    const o = await seedOrg();
    const real = await seedEvent(o, false, 0);
    const sample = await seedEvent(o, true, 0);
    for (const [s, total] of [
      [real, '100.00'],
      [sample, '999.00'],
    ] as const) {
      const payment = await prisma.payment.create({
        data: {
          externalId: `${TAG}-${s.event.id}`,
          amount: new Prisma.Decimal(total),
          currency: 'MXN',
          status: 'COMPLETED',
          gateway: 'BANORTE',
          method: 'CARD',
        },
      });
      const order = await prisma.order.create({
        data: {
          publicId: `${TAG}-${s.event.id}`,
          organizationId: o.org.id,
          eventId: s.event.id,
          userId: o.user.id,
          status: 'COMPLETED',
          buyerEmail: o.user.email,
          buyerName: 'Ana Pérez',
          subtotal: total,
          fees: '0',
          taxAmount: '0',
          totalAmount: total,
          commissionAmount: '0',
          paymentId: payment.id,
          expiresAt: new Date(Date.now() + 86_400_000),
          completedAt: new Date(),
        },
      });
      await prisma.orderItem.create({
        data: {
          orderId: order.id,
          offerId: s.offer.id,
          quantity: 1,
          unitPrice: total,
          unitFees: '0',
          subtotal: total,
        },
      });
    }
    return { o, real, sample };
  }

  /**
   * El reporte sin sus horas ni sus identificadores: un `generatedAt` que cae en «.999Z» o un id con «999» no es el dinero
   * de la muestra. Los importes, las etiquetas y los folios se quedan.
   */
  const sinRuido = (reporte: unknown) =>
    (typeof reporte === 'string' ? reporte : JSON.stringify(reporte))
      .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '<hora>')
      .replace(/\bc[a-z0-9]{24}\b/g, '<id>');

  it('el filtro de ruido no esconde un importe', () => {
    const id = `c${'9'.repeat(24)}`;
    const limpio = sinRuido({ id, at: '2026-12-27T02:35:09.999Z', total: 100 });
    expect(limpio).not.toMatch(/999|1099/);
    expect(sinRuido({ id, total: 999 })).toMatch(/999/);
    expect(sinRuido({ total: '1099.00' })).toMatch(/1099/);
  });

  it('dinero: tableros, reportes, clientes, estado de cuenta y liquidaciones solo cuentan la venta real', async () => {
    const { o, sample } = await seedSales();
    const id = o.org.id;
    const db = prisma as never;

    const admin = new AdminService(db, {} as never, {} as never, {} as never, {} as never);
    const board = await admin.dashboard(id);
    expect(board.revenueToday).toBe(100);
    expect(board.ordersToday).toBe(1);
    const byChannel = await admin.salesReport(id);
    expect(byChannel.map((c) => Number(c._sum.totalAmount))).toEqual([100]);
    const byDay = sinRuido(await admin.salesByDay(id));
    expect(byDay).not.toMatch(/999|1099/);
    const payouts = sinRuido(await admin.listPayouts(id));
    expect(payouts).not.toMatch(/999|1099/);

    const reporting = new ReportingService(db);
    const realtime = sinRuido(await reporting.getRealtimeDashboard(id));
    expect(realtime).not.toMatch(/999|1099/);
    const csv = sinRuido((await reporting.exportSalesCsv(id)).csv);
    expect(csv).toContain('100');
    expect(csv).not.toContain('999');

    const customers = sinRuido(await new CustomersService(db).overview(id));
    expect(customers).not.toMatch(/999|1099/);

    const metrics = new MetricsService(db);
    const executive = sinRuido(await metrics.executive({ organizationId: id }));
    expect(executive).not.toMatch(/999|1099/);
    const settlements = sinRuido(await metrics.settlements({ organizationId: id }));
    expect(settlements).not.toMatch(/999|1099/);
    const today = await new TodayBoardService(db).board(id);
    expect(sinRuido(today)).not.toMatch(/999|1099/);

    const promoter = sinRuido(await new AnalyticsService(db).getPromoterDashboard(id));
    expect(promoter).not.toMatch(/999|1099/);

    const statement = sinRuido(await new EventStatementService(db).build(sample.event.id, id));
    expect(statement).not.toContain('999');

    // Conciliación suma lo cobrado para cuadrar con el banco: la muestra no es dinero.
    const payments = new PaymentService(db, {} as never, {} as never, {} as never);
    const report = await payments.reconciliationReport({ organizationId: id });
    expect(report.ordersScanned).toBe(1);
    expect(sinRuido(report)).not.toMatch(/999|1099/);
  });

  it('factura: una compra de muestra no se timbra', async () => {
    const { o, sample } = await seedSales();
    await prisma.fiscalProfile.create({
      data: {
        organizationId: o.org.id,
        rfc: 'XAXX010101000',
        legalName: 'Prueba',
        codigoPostal: '72000',
      },
    });
    const order = await prisma.order.findFirstOrThrow({ where: { eventId: sample.event.id } });
    const error = await new BillingService(prisma as never, { log: jest.fn() } as never)
      .stampOrderInvoice(o.org.id, {
        orderId: order.id,
        receptorRfc: 'XAXX010101000',
        receptorNombre: 'Público',
      })
      .catch((e) => e);
    expect(code(error)).toBe('EVENT_IS_SAMPLE');
    expect(await prisma.cfdiInvoice.count({ where: { orderId: order.id } })).toBe(0);
    await prisma.fiscalProfile.deleteMany({ where: { organizationId: o.org.id } });
  });

  it('taquilla y puerta la rechazan; el boleto de muestra no se marca como usado', async () => {
    const o = await seedOrg();
    const real = await seedEvent(o, false, 0);
    const sample = await seedEvent(o, true, 0);
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: o.org.id, name: 'Caja 1', locationName: 'Taquilla' },
    });
    const pos = new TaquillaPosService(prisma as never, {} as never, {} as never);
    const listed = (await pos.listPosEvents(o.org.id)).map((e) => e.id);
    expect(listed).toContain(real.event.id);
    expect(listed).not.toContain(sample.event.id);
    const hold = await pos
      .createPosHold({
        terminalId: terminal.id,
        sessionId: 's',
        eventId: sample.event.id,
        quantity: 1,
        organizationId: o.org.id,
      })
      .catch((e) => e);
    expect(code(hold)).toBe('EVENT_IS_SAMPLE');

    const ticket = await prisma.ticket.create({
      data: {
        code: `${o.slug}-puerta`,
        eventId: sample.event.id,
        offerId: sample.offer.id,
        status: 'SOLD',
      },
    });
    const access = new AccessService(prisma as never, { log: jest.fn() } as never);
    const scanner = {
      scannedBy: 'guardia',
      channel: 'MOBILE',
      scannerOrganizationId: o.org.id,
      scannerRole: 'ADMIN',
    };
    for (const eventId of [undefined, sample.event.id]) {
      const error = await access
        .scanTicket({ ...scanner, ticketCode: ticket.code, eventId })
        .catch((e) => e);
      expect(code(error)).toBe('EVENT_IS_SAMPLE');
    }
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe(
      'SOLD'
    );
    const manifest = await access
      .getEventManifest(sample.event.id, { organizationId: o.org.id, role: 'ADMIN' })
      .catch((e) => e);
    expect(code(manifest)).toBe('EVENT_IS_SAMPLE');
  });

  it('correo: un aviso de la muestra no se encola; el de una venta real sí', async () => {
    const { o, real, sample } = await seedSales();
    const queue = { add: jest.fn(async () => ({ id: 1 })), isReady: jest.fn(async () => true) };
    const notifications = new NotificationService(
      queue as never,
      { get: () => undefined } as never,
      prisma as never,
      { save: jest.fn() } as never
    );
    const order = (eventId: string) => prisma.order.findFirstOrThrow({ where: { eventId } });

    await notifications.enqueueOrderConfirmation(
      (await order(sample.event.id)).id,
      o.user.email,
      'Ana'
    );
    await notifications.enqueueEventCancelled(sample.event.id);
    expect(queue.add).not.toHaveBeenCalled();

    await notifications.enqueueOrderConfirmation(
      (await order(real.event.id)).id,
      o.user.email,
      'Ana'
    );
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it('código al correo: la muestra no lo manda aunque haya cola y correo; la venta real sí', async () => {
    const { real, sample } = await seedSales();
    const order = (eventId: string) => prisma.order.findFirstOrThrow({ where: { eventId } });
    const mail = { send: jest.fn(async () => undefined) };
    const redis = {
      isReady: true,
      acquireLock: jest.fn(async () => 'ACQUIRED'),
      incrementWithTtl: jest.fn(async () => 1),
      setJson: jest.fn(async () => true),
      del: jest.fn(async () => undefined),
    };
    const serviceFor = async (eventId: string) => {
      const found = await order(eventId);
      return new OrderDeviceService(
        { authorizeBuyerAction: jest.fn(async () => found) } as never,
        prisma as never,
        redis as never,
        mail as never
      );
    };

    const blocked = await serviceFor(sample.event.id);
    await expect(
      blocked.sendDeviceCode('x', {}).catch((e) => Promise.reject(code(e)))
    ).rejects.toBe('EVENT_IS_SAMPLE');
    expect(mail.send).not.toHaveBeenCalled();

    await (await serviceFor(real.event.id)).sendDeviceCode('x', {});
    expect(mail.send).toHaveBeenCalledTimes(1);
  });

  it('duplicar una muestra deja la copia marcada: la marca no se quita copiando', async () => {
    const o = await seedOrg();
    const sample = await seedEvent(o, true, 0);
    const management = new EventManagementService(prisma as never, {} as never, {} as never);
    const copy = await prisma.$transaction((tx) =>
      management.cloneEvent(tx, o.org.id, sample.event.id, {
        startsAt: new Date(Date.now() + 10 * 86_400_000),
        slugSuffix: `-${RUN}`,
      })
    );
    const row = await prisma.event.findUniqueOrThrow({
      where: { id: (copy as { id: string }).id },
    });
    expect(row.esMuestra).toBe(true);
  });
});
