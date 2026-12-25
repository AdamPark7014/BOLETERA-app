import { PrismaClient } from '@prisma/client';
import { GuestSessionService } from '../inventory/guest-session.service';
import { PrismaService } from '../prisma/prisma.service';
import { heldQuotes } from '../../common/charges/held-quote';
import { initDefaultProviders } from '@boletera/payments';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { ReadCacheService } from '../../common/read-cache.service';
import { DiscoveryService } from '../discovery/discovery.service';
import { EventManagementService } from '../event-management/event-management.service';
import { EventPricesService } from '../event-management/event-prices.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { PaymentService } from '../payment/payment.service';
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
const guests = new GuestSessionService();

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
    const quotes = new PricingController(pricing, {} as never, guests);
    const prices = new EventPricesService(prisma as never, rules);
    return {
      prices,
      pricing,
      quotes,
      discovery,
      events,
      inventory,
      orders,
      rules,
      audit,
      createIntent,
    };
  }

  type Api = ReturnType<typeof makeApi>;

  /** Aparta como lo hace la compra: el apartado guarda su cotización con el cálculo real. */
  async function hold(
    api: Api,
    s: Seeded,
    channel: 'WEB' | 'MOBILE' | 'AFFILIATE' | 'TAQUILLA' = 'WEB'
  ) {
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

  /** Cargo del recinto solo con tarjeta, sin IVA. */
  const cardFee = (s: Seeded, fixedAmount: string) =>
    prisma.chargeRule.create({
      data: {
        concept: 'FACILITY_FEE',
        scope: 'EVENT',
        organizationId: s.org.id,
        eventId: s.event.id,
        paymentMethod: 'CARD',
        fixedAmount,
        vatRate: '0',
      },
    });
  const boxCard = { paymentMethod: 'CARD', channel: 'TAQUILLA', untrustedRequest: false };

  it('cargo solo con tarjeta: el lugar apartado paga lo mismo que dijo la pantalla, en taquilla y en línea', async () => {
    const s = await seed();
    await cardFee(s, '100');
    const api = makeApi();

    expect(await quote(api, s, { paymentMethod: 'CARD', channel: 'TAQUILLA' })).toBe(600);
    const approved = { ...boxCard, expectedTotal: 600, totalEnsayado: 600 };
    const card = await order(api, s, await hold(api, s, 'TAQUILLA'), approved);
    expect(Number(card.totalAmount)).toBe(600);
    // La caja que todavía no manda el total que enseñó cobra como hasta hoy: tope con la cotización de la web.
    const old = await order(api, s, await hold(api, s, 'TAQUILLA'), boxCard);
    expect(Number(old.totalAmount)).toBe(558);
    const box = await order(api, s, await hold(api, s, 'TAQUILLA'), cash);
    expect(Number(box.totalAmount)).toBe(500);

    expect(await quote(api, s, { paymentMethod: 'CARD' })).toBe(658);
    expect(Number((await order(api, s, await hold(api, s))).totalAmount)).toBe(658);
    const spei = await order(api, s, await hold(api, s), { paymentMethod: 'SPEI' });
    expect(Number(spei.totalAmount)).toBe(558);
  });

  it('cargo solo con tarjeta y sube el precio después de apartar: no sube ni el boleto ni el cargo', async () => {
    const s = await seed();
    await cardFee(s, '100');
    const api = makeApi();
    const held = await hold(api, s, 'TAQUILLA');
    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
    const approved = { ...boxCard, expectedTotal: 600, totalEnsayado: 600 };
    expect(Number((await order(api, s, held, approved)).totalAmount)).toBe(600);
  });

  it('un cargo que se crea después de apartar no se cobra a quien ya tenía su lugar', async () => {
    const s = await seed();
    const api = makeApi();
    const held = await hold(api, s, 'TAQUILLA');
    await cardFee(s, '100');
    api.rules.invalidate();
    const approved = { ...boxCard, expectedTotal: 500, totalEnsayado: 500 };
    expect(Number((await order(api, s, held, approved)).totalAmount)).toBe(500);
  });

  it('en taquilla el tope es el precio de taquilla: subir $40 después de apartar no se cobra', async () => {
    const s = await seed();
    const api = makeApi();
    const [held, old] = [await hold(api, s, 'TAQUILLA'), await hold(api, s, 'TAQUILLA')];
    await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 540 });
    const approved = { ...cash, expectedTotal: 500, totalEnsayado: 500 };
    expect(Number((await order(api, s, held, approved)).totalAmount)).toBe(500);
    // Las cajas de hoy ya mandan `expectedTotal`, y a la terminal le piden ese monto: la orden no puede quedar en menos.
    const today = { ...cash, expectedTotal: 540 };
    expect(Number((await order(api, s, old, today)).totalAmount)).toBe(540);
  });

  describe('tope con la foto del precio al apartar', () => {
    const before = process.env.PRICE_BY_METHOD_ENABLED;
    afterEach(() => {
      if (before === undefined) delete process.env.PRICE_BY_METHOD_ENABLED;
      else process.env.PRICE_BY_METHOD_ENABLED = before;
    });

    const otherZone = (s: Seeded) =>
      prisma.offer.create({
        data: {
          eventId: s.event.id,
          name: 'VIP',
          zone: 'VIP',
          basePrice: '900.00',
          totalQuantity: 5,
          remainingQuantity: 5,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 86_400_000),
        },
      });

    it('precio dinámico: se cobra lo que decía la pantalla y si sube después no pasa de ahí', async () => {
      const s = await seed();
      const api = makeApi();
      await prisma.event.update({ where: { id: s.event.id }, data: { enableDynamic: true } });
      const shown = await quote(api, s, { paymentMethod: 'CARD' });
      expect(shown).toBe(585.9); // 500 × 1.05 a 20 días = 525 + 52.50 + 8.40
      const first = await hold(api, s);
      const second = await hold(api, s);
      expect(Number((await order(api, s, first)).totalAmount)).toBe(shown);
      await prisma.event.update({
        where: { id: s.event.id },
        data: { startsAt: new Date(Date.now() + 2 * 86_400_000) },
      });
      expect(await quote(api, s, { paymentMethod: 'CARD' })).toBeGreaterThan(shown);
      expect(Number((await order(api, s, second)).totalAmount)).toBe(shown);
    });

    it('editar un cargo de otra zona no le quita su cargo de tarjeta a quien ya apartó', async () => {
      const s = await seed();
      const api = makeApi();
      await cardFee(s, '40.00');
      const other = await otherZone(s);
      const shown = await quote(api, s, { paymentMethod: 'CARD' });
      const held = await hold(api, s);
      await prisma.chargeRule.create({
        data: {
          concept: 'FACILITY_FEE',
          scope: 'OFFER',
          organizationId: s.org.id,
          eventId: s.event.id,
          offerId: other.id,
          fixedAmount: '15.00',
          payer: 'BUYER',
          beneficiary: 'VENUE',
        } as never,
      });
      api.rules.invalidate();
      expect(Number((await order(api, s, held)).totalAmount)).toBe(shown);
    });

    it('apartó desde la app y la orden entra como web: paga lo que cotiza la web, con el precio de cuando apartó', async () => {
      const s = await seed();
      const api = makeApi();
      await prisma.chargeRule.create({
        data: {
          concept: 'FACILITY_FEE',
          scope: 'EVENT',
          organizationId: s.org.id,
          eventId: s.event.id,
          channel: 'WEB',
          fixedAmount: '25.00',
          payer: 'BUYER',
          beneficiary: 'VENUE',
        } as never,
      });
      const shown = await quote(api, s, { paymentMethod: 'CARD', channel: 'WEB' });
      expect(shown).toBe(587); // 558 + 25 de instalaciones + IVA
      const held = await hold(api, s, 'MOBILE');
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      expect(Number((await order(api, s, held, { channel: 'WEB' })).totalAmount)).toBe(shown);
    });

    it('efectivo: si sube el precio o se quita el descuento, paga el de efectivo que vio', async () => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
      const s = await seed();
      const api = makeApi();
      await prisma.event.update({ where: { id: s.event.id }, data: { cashPercentOff: 10 } });
      const [a, b, c] = [
        await hold(api, s, 'TAQUILLA'),
        await hold(api, s, 'TAQUILLA'),
        await hold(api, s, 'TAQUILLA'),
      ];
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 540 });
      const approved = { ...cash, expectedTotal: 450, totalEnsayado: 450 };
      expect(Number((await order(api, s, a, approved)).totalAmount)).toBe(450);
      await prisma.event.update({ where: { id: s.event.id }, data: { cashPercentOff: null } });
      expect(Number((await order(api, s, b, approved)).totalAmount)).toBe(450);
      // La caja que no manda el total que enseñó cobra como hasta hoy: el precio vigente.
      expect(Number((await order(api, s, c, cash)).totalAmount)).toBe(540);
    });

    type Line = { concept: string; payer: string; amount: number; vat: number; absorbed?: boolean };
    const linesOf = (o: { chargeLines: unknown }) => o.chargeLines as Line[];

    it('la comisión del promotor no se pierde cuando se cobra el tope', async () => {
      const s = await seed();
      await prisma.organization.update({ where: { id: s.org.id }, data: { commissionRate: 0.08 } });
      const api = makeApi();
      const held = await hold(api, s);
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      const o = await order(api, s, held);
      expect(Number(o.totalAmount)).toBe(558);
      expect(linesOf(o).find((l) => l.concept === 'PROMOTER_COMMISSION')?.amount).toBe(40);
    });

    // El tope congela el precio, no el canal: el cargo sale de las reglas del canal donde se vende.
    describe.each(['absorbido por el promotor', 'pagado por el comprador'])(
      'cargo de afiliado %s',
      (who) => {
        const absorbed = who.startsWith('absorbido');
        it.each([
          ['WEB', 'WEB', 800],
          ['WEB', 'AFFILIATE', 800],
          ['AFFILIATE', 'WEB', 800],
          ['AFFILIATE', 'AFFILIATE', 800],
          ['WEB', 'AFFILIATE', 300],
          ['AFFILIATE', 'WEB', 300],
        ])('aparta en %s, compra en %s, el precio pasa de 500 a %d', async (from, to, next) => {
          const s = await seed();
          await prisma.chargeRule.create({
            data: {
              concept: 'SERVICE_FEE',
              scope: 'EVENT',
              organizationId: s.org.id,
              eventId: s.event.id,
              channel: 'AFFILIATE',
              percent: '0.05',
              vatRate: '0.16',
              payer: 'BUYER',
              absorbedByPromoter: absorbed,
              beneficiary: 'PLATFORM',
            } as never,
          });
          const api = makeApi();
          const held = await hold(api, s, from as 'WEB' | 'AFFILIATE');
          await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: next });
          const o = await order(api, s, held, { channel: to, untrustedRequest: false });
          const price = Math.min(500, next);
          // Web: 10 % + IVA lo paga el comprador. Afiliado: 5 % + IVA, de quien diga la regla.
          const fee = Math.round(price * (to === 'WEB' ? 0.1 : 0.05) * 1.16 * 100) / 100;
          const byPromoter = to === 'AFFILIATE' && absorbed;
          const lines = linesOf(o).filter((l) => l.concept === 'SERVICE_FEE');
          expect(lines).toHaveLength(1);
          expect(lines[0]!.amount + lines[0]!.vat).toBeCloseTo(fee, 2);
          expect(Boolean(lines[0]!.absorbed)).toBe(byPromoter);
          expect(Number(o.totalAmount)).toBeCloseTo(price + (byPromoter ? 0 : fee), 2);
        });
      }
    );

    it('con precio dinámico el tope cuadra al centavo con lo que enseñó la pantalla', async () => {
      const s = await seed('100.98');
      await prisma.event.update({
        where: { id: s.event.id },
        data: { enableDynamic: true, startsAt: new Date(Date.now() + 2.5 * 86_400_000) },
      });
      const api = makeApi();
      const holds = [await hold(api, s), await hold(api, s), await hold(api, s)];
      const seen = await api.pricing.calculatePrice({
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity: 3,
        channel: 'WEB',
        held: heldQuotes(await prisma.seatHold.findMany({ where: { id: { in: holds } } })),
      } as never);
      expect(seen.ceiling?.total).toBe(Number(seen.total));
    });

    it('si no se pudo guardar el precio, el apartado se suelta y el boleto vuelve a la venta', async () => {
      const s = await seed();
      const api = makeApi();
      const id = await hold(api, s);
      const row = await prisma.seatHold.findUniqueOrThrow({ where: { id } });
      const inventory = Object.assign(api.inventory as never, {
        waitlist: { notifyBatch: async () => undefined },
        attachHoldQuotes: async () => {
          throw new Error('sin base');
        },
      }) as unknown as { attachQuotesOrRelease(h: unknown[]): Promise<void> };
      await expect(inventory.attachQuotesOrRelease([row])).rejects.toThrow('sin base');
      expect((await prisma.seatHold.findUniqueOrThrow({ where: { id } })).status).toBe('RELEASED');
      expect(
        await prisma.ticket.count({ where: { eventId: s.event.id, status: 'AVAILABLE' } })
      ).toBe(1);
    });

    it('si no se pudo guardar el precio, la caja conserva el apartado y su idempotencia; en línea no', async () => {
      const s = await seed();
      for (const [channel, calls] of [
        ['TAQUILLA', ['guarda la llave', 'foto', 'devuelve cupo']],
        ['WEB', ['foto', 'suelta']],
      ] as const) {
        const api = makeApi();
        const done: string[] = [];
        const row = { id: 'h1', eventId: s.event.id, offerId: s.offer.id };
        const inventory = Object.assign(api.inventory as never, {
          saleWindow: {
            assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
            releasePhaseQuota: async () => undefined,
          },
          quotas: { assertAvailable: async () => undefined },
          reclaimExpiredHolds: async () => undefined,
          shouldDistributeBySeats: async () => false,
          holdTtlForEvent: async () => 600,
          assertSessionBudget: async () => undefined,
          createGeneralAdmissionHold: async () => ({ holds: [row] }),
          persistIdempotentHold: async () => done.push('guarda la llave'),
          refundSessionBudget: async () => done.push('devuelve cupo'),
          attachHoldQuotes: async () => {
            done.push('foto');
            throw new Error('sin base');
          },
          releaseLocked: async () => {
            done.push('suelta');
            return { soltados: [] };
          },
        }) as unknown as { createHoldCore(dto: object, key: string): Promise<unknown> };
        await expect(
          inventory.createHoldCore(
            { eventId: s.event.id, offerId: s.offer.id, quantity: 1, channel },
            'llave'
          )
        ).rejects.toThrow('sin base');
        expect(done).toEqual(calls);
      }
    });

    it('la foto guarda solo las reglas de su zona, y con ellas cobra lo mismo', async () => {
      const s = await seed();
      const api = makeApi();
      await cardFee(s, '40.00');
      const other = await otherZone(s);
      for (const offerId of [s.offer.id, other.id]) {
        await prisma.chargeRule.create({
          data: {
            concept: 'FACILITY_FEE',
            scope: 'OFFER',
            organizationId: s.org.id,
            eventId: s.event.id,
            offerId,
            fixedAmount: '15.00',
            payer: 'BUYER',
            beneficiary: 'VENUE',
          } as never,
        });
      }
      api.rules.invalidate();
      const shown = await quote(api, s, { paymentMethod: 'CARD' });
      const id = await hold(api, s);
      const row = await prisma.seatHold.findUniqueOrThrow({ where: { id } });
      const rules = (row.quote as never as { rates: { env: { rules: { offerId?: string }[] } } })
        .rates.env.rules;
      expect(rules.some((r) => r.offerId === s.offer.id)).toBe(true);
      expect(rules.some((r) => r.offerId === other.id)).toBe(false);
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      expect(Number((await order(api, s, id)).totalAmount)).toBe(shown);
    });

    it('un apartado de una zona no le pone su precio a otra', async () => {
      const s = await seed();
      const api = makeApi();
      const mine = guests.issue();
      const vip = await otherZone(s);
      const id = await hold(api, s);
      await prisma.seatHold.update({ where: { id }, data: { sessionId: mine.id } });
      const cart = await api.quotes.calculateCart(
        { eventId: s.event.id, items: [{ offerId: vip.id, quantity: 1, holdIds: [id] }] },
        undefined,
        mine.token
      );
      expect(cart.total).toBe('1004.40');
    });

    it('un cuerpo mal formado es un 400 y un canal que no es texto se cotiza como la web', async () => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
      const s = await seed();
      const api = makeApi();
      const item = { offerId: s.offer.id, quantity: 1 };
      const cart = (body: unknown) => api.quotes.calculateCart(body as never);
      expect((await cart({ eventId: s.event.id, items: [item], channel: 7 })).total).toBe('558.00');
      expect((await cart({ eventId: s.event.id, items: [null, item] })).total).toBe('558.00');
      expect((await cart(undefined)).total).toBe('0');
      for (const bad of [
        { eventId: 7, items: [item] },
        { items: [item] },
        { eventId: s.event.id, items: 'x' },
        { eventId: s.event.id, items: [{ ...item, offerId: 7 }] },
        { eventId: s.event.id, items: [{ ...item, quantity: -1 }] },
        { eventId: s.event.id, items: [{ ...item, quantity: 1.5 }] },
        { eventId: s.event.id, items: [item], promotionCode: 7 },
        { eventId: s.event.id, items: [item], buyerTypes: 'x' },
      ]) {
        await expect(cart(bad)).rejects.toMatchObject({ status: 400 });
      }
    });

    it('la comisión del promotor no sale en las cotizaciones públicas, ni con el precio del apartado', async () => {
      const s = await seed();
      await prisma.organization.update({ where: { id: s.org.id }, data: { commissionRate: 0.05 } });
      const api = makeApi();
      const mine = guests.issue();
      const id = await hold(api, s);
      await prisma.seatHold.update({ where: { id }, data: { sessionId: mine.id } });
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      const base = { eventId: s.event.id, offerId: s.offer.id, quantity: 1 };
      // La orden sí la necesita: el servicio la sigue dando.
      expect(JSON.stringify(await api.pricing.calculatePrice(base))).toContain(
        'PROMOTER_COMMISSION'
      );
      const held = await api.quotes.calculateCart(
        { eventId: s.event.id, items: [{ offerId: s.offer.id, quantity: 1, holdIds: [id] }] },
        undefined,
        mine.token
      );
      expect(held.total).toBe('558.00');
      for (const answer of [await api.quotes.calculatePrice(base), held]) {
        expect(JSON.stringify(answer)).toContain('SERVICE_FEE');
        expect(JSON.stringify(answer)).not.toContain('PROMOTER_COMMISSION');
      }
    });

    it('si sube el precio después de apartar, la pantalla de pago sigue enseñando lo que se va a cobrar', async () => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
      const s = await seed();
      await prisma.event.update({ where: { id: s.event.id }, data: { cashPercentOff: 10 } });
      const api = makeApi();
      const mine = guests.issue();
      const own = (holdId: string) =>
        prisma.seatHold.update({ where: { id: holdId }, data: { sessionId: mine.id } });
      const id = await hold(api, s);
      await own(id);
      const cart = (holdIds?: string[], more: object = {}) =>
        api.quotes.calculateCart(
          {
            eventId: s.event.id,
            items: [{ offerId: s.offer.id, quantity: 1, holdIds }],
            paymentMethod: 'CARD',
            ...more,
          } as never,
          undefined,
          mine.token
        ) as Promise<{ total: string; methodTotals?: Record<string, string> }>;
      const before = await cart([id]);
      expect([before.total, before.methodTotals?.OXXO]).toEqual(['558.00', '502.20']);
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      const after = await cart([id]);
      expect([after.total, after.methodTotals?.OXXO]).toEqual(['558.00', '502.20']);
      expect(JSON.stringify(after)).not.toMatch(/ceiling|promoterCommissionRate/);
      // Sin apartado, con uno de otro evento o con menos apartados que boletos vale el precio de hoy.
      expect((await cart()).total).toBe('892.80');
      const other = await seed();
      const elsewhere = await hold(api, other);
      await own(elsewhere);
      expect((await cart([elsewhere])).total).toBe('892.80');
      expect(
        (await cart(undefined, { items: [{ offerId: s.offer.id, quantity: 2, holdIds: [id] }] }))
          .total
      ).toBe('1785.60');
      // La caja aplica el tope solo con el total ensayado: su cotización no cambia aquí.
      expect((await cart([id], { channel: 'TAQUILLA' })).total).toBe('800.00');
      // Si baja, paga lo de hoy.
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 300 });
      expect((await cart([id])).total).toBe('334.80');
      expect(
        Number(
          (await order(api, s, id, { expectedTotal: 334.8, holderSessionId: mine.id })).totalAmount
        )
      ).toBe(334.8);
    }, 30_000);

    it('un apartado ajeno, vencido o que no existe cotiza el precio de hoy, sin error ni pista', async () => {
      const s = await seed();
      const api = makeApi();
      const [mine, stranger] = [guests.issue(), guests.issue()];
      const users = await Promise.all(
        ['duena', 'ajena'].map((who) =>
          prisma.user.create({
            data: {
              email: `${who}-${RUN}-${(seq += 1)}@${TAG}.test`,
              firstName: who,
              lastName: 'Prueba',
            },
          })
        )
      );
      const make = async (data: object) => {
        const id = await hold(api, s);
        await prisma.seatHold.update({ where: { id }, data });
        return id;
      };
      const guest = await make({ sessionId: mine.id });
      const account = await make({ userId: users[0]!.id });
      const expired = await make({ sessionId: mine.id, expiresAt: new Date(Date.now() - 1000) });
      const released = await make({ sessionId: mine.id, status: 'RELEASED' });
      const cashier = await make({ sessionId: mine.id, cashierId: 'caja-1' });
      const ownerless = await make({});
      await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
      const cart = (id: string, userId?: string, session?: string) =>
        api.quotes.calculateCart(
          { eventId: s.event.id, items: [{ offerId: s.offer.id, quantity: 1, holdIds: [id] }] },
          userId ? { sub: userId } : undefined,
          session
        );
      expect((await cart(guest, undefined, mine.token)).total).toBe('558.00');
      expect((await cart(account, users[0]!.id)).total).toBe('558.00');
      // Lo que recibe quien pregunta por algo que no existe es, idéntico, lo que recibe por algo ajeno.
      const unknown = JSON.stringify(await cart('no-existe', users[1]!.id, stranger.token));
      expect(JSON.parse(unknown).total).toBe('892.80');
      const forged = `${mine.token.slice(0, -4)}AAAA`;
      for (const [id, userId, session] of [
        [guest, undefined, stranger.token],
        [guest, undefined, undefined],
        [guest, undefined, mine.id],
        [guest, undefined, forged],
        [guest, users[0]!.id, undefined],
        [account, users[1]!.id, stranger.token],
        [account, undefined, undefined],
        [expired, undefined, mine.token],
        [released, undefined, mine.token],
        [cashier, undefined, mine.token],
        [ownerless, users[1]!.id, stranger.token],
      ] as [string, string | undefined, string | undefined][]) {
        expect(JSON.stringify(await cart(id, userId, session))).toBe(unknown);
      }
    }, 30_000);

    it('la foto del precio no sale en ninguna lectura que no la pida', async () => {
      const s = await seed();
      const api = makeApi();
      const id = await hold(api, s);
      const saved = process.env.DATABASE_URL;
      process.env.DATABASE_URL = url!;
      const service = new PrismaService();
      try {
        expect(await service.seatHold.findUnique({ where: { id } })).not.toHaveProperty('quote');
        const asked = await service.seatHold.findUnique({ where: { id }, omit: { quote: false } });
        expect(asked?.quote).toBeTruthy();
      } finally {
        await service.$disconnect();
        if (saved === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = saved;
      }
    });

    it('el código que no descontó nada no queda ligado a la orden ni gasta un uso', async () => {
      const s = await seed();
      const api = makeApi();
      const code = `NADA-${TAG}-${RUN}-${seq}`.toUpperCase();
      await prisma.promotion.create({
        data: {
          code,
          name: code,
          type: 'PERCENTAGE',
          value: 20,
          minOrderAmount: 900,
          organizationId: s.org.id,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 86_400_000),
        } as never,
      });
      try {
        const o = await order(api, s, await hold(api, s), { promotionCode: code });
        expect([Number(o.totalAmount), o.promotionId]).toEqual([558, null]);
        // La caja lo sigue ligando, como siempre.
        const box = await order(api, s, await hold(api, s, 'TAQUILLA'), {
          ...cash,
          promotionCode: code,
        });
        expect([Number(box.totalAmount), box.promotionId]).toEqual([500, expect.any(String)]);
      } finally {
        await prisma.promotion.deleteMany({ where: { code } });
      }
    });

    it('en caja no manda totales por forma si tarjeta y efectivo cuestan igual', async () => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
      const s = await seed();
      await prisma.event.update({ where: { id: s.event.id }, data: { transferPercentOff: 10 } });
      const cart = (channel: string) =>
        makeApi().quotes.calculateCart({
          eventId: s.event.id,
          items: [{ offerId: s.offer.id, quantity: 1 }],
          channel,
        } as never);
      expect(await cart('TAQUILLA')).not.toHaveProperty('methodTotals');
      expect(await cart('WEB')).toHaveProperty('methodTotals');
    });

    it('el mínimo del código se mide con el precio que vio al apartar', async () => {
      const s = await seed();
      const api = makeApi();
      const code = `MIN-${TAG}-${RUN}-${seq}`.toUpperCase();
      const promo = await prisma.promotion.create({
        data: {
          code,
          name: code,
          type: 'PERCENTAGE',
          value: 20,
          minOrderAmount: 600,
          organizationId: s.org.id,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 86_400_000),
        } as never,
      });
      try {
        const held = await hold(api, s);
        // $500 no llegaba al mínimo; el precio nuevo sí, y con descuento ($640) cuesta más que lo que vio.
        await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
        const o = await order(api, s, held, { promotionCode: code });
        expect([Number(o.totalAmount), Number(o.discountAmount)]).toEqual([558, 0]);
      } finally {
        await prisma.order.updateMany({
          where: { promotionId: promo.id },
          data: { promotionId: null },
        });
        await prisma.promotion.delete({ where: { id: promo.id } });
      }
    });

    it('con código de descuento el tope también lo lleva y la orden cuadra', async () => {
      const s = await seed();
      const api = makeApi();
      const code = `${TAG}-${RUN}-${seq}`.toUpperCase();
      const promo = await prisma.promotion.create({
        data: {
          code,
          name: code,
          type: 'PERCENTAGE',
          value: 20,
          organizationId: s.org.id,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 86_400_000),
        } as never,
      });
      try {
        const shown = await quote(api, s, { paymentMethod: 'CARD', promotionCode: code });
        const [a, b] = [await hold(api, s), await hold(api, s)];
        const same = await order(api, s, a, { promotionCode: code });
        await api.events.updateOffer(s.event.id, s.offer.id, { basePrice: 800 });
        const capped = await order(api, s, b, { promotionCode: code });
        for (const o of [same, capped]) {
          expect(Number(o.totalAmount)).toBe(shown);
          expect(Number(o.discountAmount)).toBe(100);
          expect(Number(o.subtotal)).toBe(Number(same.subtotal));
          expect(Number(o.fees)).toBe(Number(same.fees));
        }
      } finally {
        await prisma.order.updateMany({
          where: { promotionId: promo.id },
          data: { promotionId: null },
        });
        await prisma.promotion.delete({ where: { id: promo.id } });
      }
    });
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

  describe('precio por forma de pago', () => {
    const flag = process.env.PRICE_BY_METHOD_ENABLED;
    beforeEach(() => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
    });
    afterEach(() => {
      if (flag === undefined) delete process.env.PRICE_BY_METHOD_ENABLED;
      else process.env.PRICE_BY_METHOD_ENABLED = flag;
    });

    it('con el interruptor apagado no se guarda, lo ya guardado no cuenta y el precio normal sí cambia', async () => {
      const s = await seed();
      const api = makeApi();
      await api.prices.save(s.event.id, { transferPercentOff: 4, cashPercentOff: 10 });
      process.env.PRICE_BY_METHOD_ENABLED = 'false';

      for (const change of [
        { cashPercentOff: 5 },
        { transferPercentOff: 5 },
        { zones: [{ offerId: s.offer.id, cashPrice: 400 }] },
        { zones: [{ offerId: s.offer.id, transferPrice: 400 }] },
      ]) {
        const error = await api.prices.save(s.event.id, change).catch((e: unknown) => e);
        expect(error).toMatchObject({ status: 409 });
        expect((error as Error).message.length).toBeLessThan(160);
      }
      expect(await api.prices.read(s.event.id)).toMatchObject({ byMethod: false });

      await api.prices.save(s.event.id, {
        zones: [{ offerId: s.offer.id, basePrice: 600, transferPrice: null, cashPrice: null }],
      });
      for (const paymentMethod of ['CARD', 'SPEI', 'OXXO']) {
        expect(await quote(api, s, { paymentMethod })).toBe(669.6);
      }
      expect(await quote(api, s, { paymentMethod: 'CASH', channel: 'TAQUILLA' })).toBe(600);
      const box = await order(api, s, await hold(api, s, 'TAQUILLA'), cash);
      expect(Number(box.totalAmount)).toBe(600);
    });

    // $500 con tarjeta, 4 % menos por transferencia ($480) y 10 % menos en efectivo ($450).
    // En línea: 558.00, 535.68 y 502.20. En taquilla, sin cargo: 500 y 450.
    it('precio por forma de pago: lo que se cotiza es lo que cobran la tienda, la pasarela y la taquilla', async () => {
      const s = await seed();
      const api = makeApi();
      const heldBefore = await hold(api, s);
      await api.prices.save(s.event.id, { transferPercentOff: 4, cashPercentOff: 10 });

      // Se anuncia el precio con tarjeta.
      expect(await published(api, s)).toEqual({ cartelera: 558, ficha: 558, zona: 558 });

      for (const [paymentMethod, total, unit] of [
        ['CARD', 558, 500],
        ['SPEI', 535.68, 480],
        ['OXXO', 502.2, 450],
      ] as const) {
        expect(await quote(api, s, { paymentMethod })).toBe(total);
        const web = await order(api, s, await hold(api, s), { paymentMethod });
        expect(Number(web.totalAmount)).toBe(total);
        expect(web.items.map((i) => Number(i.unitPrice))).toEqual([unit]);
        expect(web.intents.map((i) => Number(i.amount))).toEqual([total]);
      }
      // Un lugar apartado antes del cambio también paga menos en efectivo.
      expect(Number((await order(api, s, heldBefore, { paymentMethod: 'OXXO' })).totalAmount)).toBe(
        502.2
      );

      expect(await quote(api, s, { paymentMethod: 'CASH', channel: 'TAQUILLA' })).toBe(450);
      expect(await quote(api, s, { paymentMethod: 'CARD', channel: 'TAQUILLA' })).toBe(500);
      const box = await order(api, s, await hold(api, s, 'TAQUILLA'), cash);
      expect(Number(box.totalAmount)).toBe(450);
      expect(box.status).toBe('COMPLETED');
      // Sin decir cómo se paga, el precio normal.
      expect(await quote(api, s)).toBe(558);
    });

    it('la cotización trae el total de cada forma de pago, y nada si no hay precios distintos', async () => {
      const s = await seed();
      const api = makeApi();
      const cart = (extra = {}) =>
        api.quotes.calculateCart({
          eventId: s.event.id,
          items: [{ offerId: s.offer.id, quantity: 2 }],
          paymentMethod: 'CARD',
          ...extra,
        });
      expect(await cart()).not.toHaveProperty('methodTotals');
      await prisma.event.update({
        where: { id: s.event.id },
        data: { transferPercentOff: 4, cashPercentOff: 10 },
      });
      // 2 × $480 + 10 % + IVA del cargo; 2 × $450 + 10 % + IVA del cargo.
      expect(await cart()).toMatchObject({
        total: '1116.00',
        methodTotals: { CARD: '1116.00', SPEI: '1071.36', OXXO: '1004.40' },
      });
      expect(await cart({ channel: 'TAQUILLA', paymentMethod: 'CASH' })).toMatchObject({
        total: '900.00',
        methodTotals: { CARD: '1000.00', CASH: '900.00' },
      });
      // Una zona con precio propio igual al normal no cobra distinto, aunque el evento tenga descuento.
      await prisma.offer.update({
        where: { id: s.offer.id },
        data: { transferPrice: 500, cashPrice: 500 },
      });
      expect(await cart()).not.toHaveProperty('methodTotals');
      await prisma.offer.update({
        where: { id: s.offer.id },
        data: { transferPrice: null, cashPrice: null },
      });
      process.env.PRICE_BY_METHOD_ENABLED = 'false';
      expect(await cart()).not.toHaveProperty('methodTotals');
    });

    it('el ahorro es contra tarjeta de contado aunque se elijan meses, y no se cotiza dos veces lo mismo', async () => {
      const s = await seed();
      const api = makeApi();
      await prisma.event.update({ where: { id: s.event.id }, data: { cashPercentOff: 10 } });
      await prisma.chargeRule.create({
        data: {
          concept: 'FACILITY_FEE',
          scope: 'EVENT',
          organizationId: s.org.id,
          eventId: s.event.id,
          paymentMethod: 'CARD',
          minInstallments: 3,
          fixedAmount: '100.00',
          payer: 'BUYER',
          beneficiary: 'PLATFORM',
        } as never,
      });
      api.rules.invalidate();
      const calls = jest.spyOn(api.pricing, 'calculatePrice');
      const cart = (installments?: number) =>
        api.quotes.calculateCart({
          eventId: s.event.id,
          items: [{ offerId: s.offer.id, quantity: 1 }],
          paymentMethod: 'CARD',
          installments,
        });
      const once = await cart();
      expect(calls).toHaveBeenCalledTimes(3);
      expect(once).toMatchObject({
        methodTotals: { CARD: '558.00', SPEI: '558.00', OXXO: '502.20' },
        methodSavings: { OXXO: '55.80' },
      });
      const months = (await cart(6)) as typeof once & {
        methodTotals: Record<string, string>;
        methodSavings: Record<string, string>;
      };
      expect(Number(months.methodTotals.CARD)).toBeGreaterThan(650);
      expect(months.methodSavings).toEqual({ OXXO: '55.80' });
    });

    it('el precio propio de la zona le gana al % del evento y la vista previa dice lo que se cobra', async () => {
      const s = await seed('1500.00');
      const api = makeApi();
      await api.prices.save(s.event.id, {
        cashPercentOff: 10,
        zones: [{ offerId: s.offer.id, cashPrice: 1400 }],
      });
      expect(await quote(api, s, { paymentMethod: 'CASH', channel: 'TAQUILLA' })).toBe(1400);
      const { quotes } = await api.prices.preview(s.event.id, {
        offerId: s.offer.id,
        card: '1500',
        transfer: '1500',
        cash: '1400',
      });
      for (const q of quotes) {
        expect(await quote(api, s, { paymentMethod: q.method, channel: q.channel })).toBe(q.total);
      }
      // Al quitarlo vuelve a mandar el %.
      await api.prices.save(s.event.id, { zones: [{ offerId: s.offer.id, cashPrice: null }] });
      expect(await quote(api, s, { paymentMethod: 'CASH', channel: 'TAQUILLA' })).toBe(1350);
    });

    it('una orden con precio de efectivo no se paga con tarjeta', async () => {
      const s = await seed();
      const api = makeApi();
      await api.prices.save(s.event.id, { cashPercentOff: 10 });
      const oxxo = await order(api, s, await hold(api, s), { paymentMethod: 'OXXO' });
      expect(Number(oxxo.totalAmount)).toBe(502.2);

      const createIntent = jest.fn(async () => ({
        intentId: `otro-${oxxo.id}`,
        status: 'pending',
        metadata: {},
      }));
      const payments = new PaymentService(
        prisma as never,
        {} as never,
        {} as never,
        api.audit as never,
        undefined,
        undefined
      );
      (payments as unknown as { banorte: unknown }).banorte = { createIntent };
      const pay = (paymentMethod?: string) =>
        payments.createPaymentIntent({
          orderId: oxxo.id,
          buyerEmail: `ana@${TAG}.test`,
          buyerName: 'Ana Pérez',
          paymentMethod,
          idempotencyKey: `cambio-${paymentMethod}`,
        });
      for (const other of ['CARD', 'SPEI', 'APPLE_PAY']) {
        await expect(pay(other)).rejects.toMatchObject({ status: 409 });
      }
      expect(createIntent).not.toHaveBeenCalled();
      await pay('OXXO');
      expect(createIntent).toHaveBeenCalledWith(expect.objectContaining({ amount: 502.2 }));
    });

    it('guardar precios deja quién, antes y después; un precio inválido no guarda nada', async () => {
      const s = await seed();
      const api = makeApi();
      const zone = (change: Record<string, unknown>) => ({
        zones: [{ offerId: s.offer.id, ...change }],
      });
      for (const bad of [
        { cashPercentOff: 60 },
        { transferPercentOff: -1 },
        { cashPercentOff: '10' as never },
        zone({ cashPrice: 501 }),
        zone({ basePrice: 0 }),
        zone({ basePrice: 400, transferPrice: 450 }),
        { cashPercentOff: 10, zones: [{ offerId: 'otra', basePrice: 100 }] },
      ]) {
        await expect(api.prices.save(s.event.id, bad)).rejects.toMatchObject({ status: 400 });
      }
      expect(await api.prices.read(s.event.id)).toMatchObject({
        transferPercentOff: null,
        cashPercentOff: null,
        zones: [{ basePrice: 500, transferPrice: null, cashPrice: null }],
      });

      await api.prices.save(s.event.id, { cashPercentOff: 10, ...zone({ basePrice: 600 }) });
      await api.prices.save(s.event.id, { cashPercentOff: 10, ...zone({ basePrice: 600 }) });
      const trail = await prisma.auditEvent.findMany({
        where: { entityId: s.event.id, action: 'EVENT_PRICES_CHANGE' },
      });
      expect(trail).toHaveLength(1);
      expect(trail[0]!.metadata).toMatchObject({
        before: { cashPercentOff: null, zones: [{ basePrice: 500 }] },
        after: { cashPercentOff: 10, zones: [{ basePrice: 600 }] },
      });
      const event = await prisma.event.findUniqueOrThrow({ where: { id: s.event.id } });
      expect([Number(event.minPrice), Number(event.maxPrice)]).toEqual([600, 600]);
    });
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
