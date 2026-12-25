import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { ReadCacheService } from '../../common/read-cache.service';
import { DiscoveryService } from '../discovery/discovery.service';
import { EventManagementService } from '../event-management/event-management.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';

/**
 * Cambiar el precio de una zona en el panel y seguirlo hasta el cobro: ficha y cartelera, cotización de la web y de la
 * taquilla, apartado, orden, monto que recibe la pasarela y venta en efectivo. Aquí el cálculo es el de verdad (en las
 * otras pruebas contra Postgres es un doble), así que un precio que no llegue a un lado se ve.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);

const TAG = 'precio';
const RUN = Date.now().toString(36);

suite('Cambio de precio en el panel · llega a todos lados · contra Postgres', () => {
  let prisma: PrismaClient;
  let seq = 0;
  const orgs: string[] = [];

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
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
      await prisma.chargeRule.deleteMany({
        where: { OR: [{ organizationId: id }, { eventId: { in: eventIds } }] },
      });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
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
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${TAG}.test` }, orders: { none: {} } },
    });
    await prisma.$disconnect();
  }, 120_000);

  async function seed(basePrice = '500.00') {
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
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: `Evento ${slug}`,
        startsAt: new Date(Date.now() + 20 * 86_400_000),
        timezone: 'America/Mexico_City',
        status: 'SCHEDULED',
        totalCapacity: 100,
        minPrice: basePrice,
        maxPrice: basePrice,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice,
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 20 * 86_400_000),
      },
    });
    return { org, event, offer, slug };
  }

  type Seeded = Awaited<ReturnType<typeof seed>>;

  function makeApi() {
    // Sin Redis: cada lectura va a la base (las cachés de la cartelera tienen sus propias pruebas).
    const redis = {
      getJson: jest.fn(async () => null),
      setJson: jest.fn(async () => undefined),
      acquireLock: jest.fn(async () => 'UNAVAILABLE'),
      releaseLock: jest.fn(async () => undefined),
      del: jest.fn(async () => undefined),
    };
    const audit = { log: jest.fn(async (_entry: Record<string, unknown>) => undefined) };
    const campaigns = {
      loyaltyChargeCode: jest.fn(async () => null),
      gatePromotionCode: jest.fn(async () => ({ blocked: false })),
      recordPromotionUse: jest.fn(async () => undefined),
      awardLoyaltyForPaidOrder: jest.fn(async () => undefined),
    };
    const rules = new ChargeRulesService(prisma as never);
    const pricing = new PricingService(prisma as never, audit as never, campaigns as never, rules);
    const discovery = new DiscoveryService(
      prisma as never,
      new ReadCacheService(redis as never),
      rules
    );
    const events = new EventManagementService(prisma as never, {} as never, {} as never);
    const inventory = new InventoryService(
      prisma as never,
      redis as never,
      new ReadCacheService(redis as never),
      {} as never,
      {} as never,
      {} as never,
      rules
    );
    const createIntent = jest.fn(async (ctx: { orderId: string; amount: number }) => ({
      intentId: `ci-${ctx.orderId}`,
      externalId: `ci-${ctx.orderId}`,
      redirectUrl: `https://pay.centum.test/${ctx.orderId}`,
      metadata: {},
    }));
    const orders = new OrdersService(
      prisma as never,
      pricing,
      {
        analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
      } as never,
      {
        enqueueOrderConfirmation: jest.fn(async () => undefined),
        enqueuePaymentPending: jest.fn(async () => undefined),
        enqueueFraudAlert: jest.fn(async () => undefined),
      } as never,
      audit as never,
      campaigns as never,
      { assertAvailable: jest.fn(async () => undefined), consume: jest.fn() } as never,
      {} as never,
      {} as never,
      { assertCanBuy: jest.fn(async () => undefined) } as never,
      { holdsHaveQueuePass: jest.fn(async () => true) } as never,
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never,
      {
        accountForSale: jest.fn(async () => ({ id: 'acc-prueba' })),
        accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
        provider: { createIntent, capture: jest.fn() },
      } as never
    );
    const quotes = new PricingController(pricing, {} as never);
    return { pricing, quotes, discovery, events, inventory, orders, rules, audit, createIntent };
  }

  type Api = ReturnType<typeof makeApi>;

  /** Aparta como lo hace la compra: el apartado guarda su cotización con el cálculo real. */
  async function hold(api: Api, s: Seeded, channel: 'WEB' | 'TAQUILLA' = 'WEB') {
    seq += 1;
    await prisma.ticket.create({
      data: {
        code: `${s.slug}-t${seq}`,
        eventId: s.event.id,
        offerId: s.offer.id,
        status: 'HELD',
      },
    });
    const row = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        channel,
        quantity: 1,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    await (
      api.inventory as unknown as { attachHoldQuotes(h: unknown[]): Promise<void> }
    ).attachHoldQuotes([row]);
    return row.id;
  }

  async function quote(api: Api, s: Seeded, extra: Record<string, unknown> = {}) {
    const cart = await api.quotes.calculateCart({
      eventId: s.event.id,
      items: [{ offerId: s.offer.id, quantity: 1 }],
      ...extra,
    });
    return Number(cart.total);
  }

  async function order(api: Api, s: Seeded, holdId: string, extra: Record<string, unknown> = {}) {
    seq += 1;
    const created = (await api.orders.createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [holdId],
      buyerName: 'Ana Pérez',
      buyerEmail: `ana-${seq}@${TAG}.test`,
      paymentMethod: 'CARD',
      untrustedRequest: true,
      idempotencyKey: `${RUN}-${seq}`,
      ...extra,
    } as never)) as unknown as { id: string };
    const row = await prisma.order.findUniqueOrThrow({
      where: { id: created.id },
      include: { items: true },
    });
    const intents = await prisma.paymentIntent.findMany({ where: { orderId: created.id } });
    return { ...row, intents };
  }

  const cash = { paymentMethod: 'CASH', channel: 'TAQUILLA', untrustedRequest: false };

  async function published(api: Api, s: Seeded) {
    const list = JSON.parse(JSON.stringify(await api.discovery.listEvents({ orgId: s.org.id })));
    const items = (list.items ?? list.events ?? list) as { id: string; minPriceAllIn: number }[];
    const page = JSON.parse(JSON.stringify(await api.discovery.getBySlug(s.slug, s.org.id)));
    return {
      cartelera: items.find((e) => e.id === s.event.id)?.minPriceAllIn,
      ficha: page.minPriceAllIn as number,
      zona: (page.offers as { id: string; allInPrice: number }[]).find((o) => o.id === s.offer.id)
        ?.allInPrice,
    };
  }

  // $500: cargo 10 % = 50 + IVA 8 = $558 en línea; en taquilla sin cargo = $500.
  // $800: cargo 80 + IVA 12.80 = $892.80 en línea; $800 en taquilla.
  it('subir el precio: cartelera, ficha, zona, cotización, orden, pasarela y taquilla cobran el nuevo', async () => {
    const s = await seed();
    const api = makeApi();
    expect(await published(api, s)).toEqual({ cartelera: 558, ficha: 558, zona: 558 });

    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });

    expect(await published(api, s)).toEqual({ cartelera: 892.8, ficha: 892.8, zona: 892.8 });
    expect(await quote(api, s, { paymentMethod: 'CARD' })).toBe(892.8);
    expect(await quote(api, s, { paymentMethod: 'CASH', channel: 'TAQUILLA' })).toBe(800);

    const web = await order(api, s, await hold(api, s));
    expect(Number(web.totalAmount)).toBe(892.8);
    expect(web.items.map((i) => Number(i.unitPrice))).toEqual([800]);
    expect(web.intents.map((i) => Number(i.amount))).toEqual([892.8]);
    expect(api.createIntent.mock.calls.map(([ctx]) => Number(ctx.amount))).toEqual([892.8]);

    const box = await order(api, s, await hold(api, s, 'TAQUILLA'), cash);
    expect(Number(box.totalAmount)).toBe(800);
    expect(box.status).toBe('COMPLETED');
  });

  it('bajar el precio con un lugar ya apartado: se cobra el menor', async () => {
    const s = await seed();
    const api = makeApi();
    const held = await hold(api, s);
    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 300 });
    expect(Number((await order(api, s, held)).totalAmount)).toBe(334.8);
  });

  it('subir el precio con un lugar ya apartado: respeta lo que vio; el siguiente paga el nuevo', async () => {
    const s = await seed();
    const api = makeApi();
    const held = await hold(api, s);
    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
    expect(Number((await order(api, s, held)).totalAmount)).toBe(558);
    expect(Number((await order(api, s, await hold(api, s))).totalAmount)).toBe(892.8);
  });

  it('el «desde» y el «hasta» del evento siguen al precio de sus zonas', async () => {
    const s = await seed();
    const api = makeApi();
    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
    const event = await prisma.event.findUniqueOrThrow({ where: { id: s.event.id } });
    expect([Number(event.minPrice), Number(event.maxPrice)]).toEqual([800, 800]);
  });

  it('un precio que no es un número válido no se guarda', async () => {
    const s = await seed();
    const api = makeApi();
    for (const basePrice of [-1, Number.NaN, 'abc' as never, null as never]) {
      await expect(
        api.events.updateOffer(s.event.id, s.offer.id, { basePrice })
      ).rejects.toMatchObject({ status: 400 });
    }
    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: s.offer.id } });
    expect(Number(offer.basePrice)).toBe(500);
  });

  it('cargo por forma de pago del panel: lo que se cotiza es lo que se cobra', async () => {
    const s = await seed();
    const api = makeApi();
    await prisma.chargeRule.create({
      data: {
        concept: 'PAYMENT_METHOD_FEE',
        scope: 'EVENT',
        organizationId: s.org.id,
        eventId: s.event.id,
        paymentMethod: 'CARD',
        percent: '0.03',
        perUnit: 'ORDER',
      },
    });
    const quoted = await quote(api, s, { paymentMethod: 'CARD' });
    const charged = Number((await order(api, s, await hold(api, s))).totalAmount);
    // Diagnóstico: hoy la regla existe en el panel y su simulador la suma, pero la venta no.
    expect({ quoted, charged }).toEqual({ quoted: 558, charged: 558 });
  });
});
