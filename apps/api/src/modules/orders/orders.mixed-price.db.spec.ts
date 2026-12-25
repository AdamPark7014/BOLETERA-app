import { ValidationPipe } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { PricingService } from '../pricing/pricing.service';
import { CreateOrderDto } from './orders.dto';
import { OrdersService } from './orders.service';

/**
 * Venta mixta de caja (parte en efectivo, parte con tarjeta). La orden se guarda como CASH para el corte, pero con el
 * precio por forma de pago encendido se cotiza como tarjeta: el descuento de efectivo es solo para quien paga todo en
 * efectivo. Con el interruptor apagado, la mixta cobra lo mismo que antes, también con reglas de cargo por método.
 *
 * La parte contra Postgres solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`).
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);

const TAG = 'mixta';
const RUN = Date.now().toString(36);

/** La compra pública no puede declararse mixta: solo la caja (`taquilla-pos`) arma `posOps`. */
describe('POST /orders · nadie fuera de la caja manda posOps', () => {
  it('el cuerpo con posOps se rechaza con las reglas de validación del API', async () => {
    // Las mismas opciones que `main.ts`.
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const error = await pipe
      .transform(
        {
          eventId: 'e1',
          buyerName: 'Ana Pérez',
          buyerEmail: `ana@${TAG}.test`,
          posOps: { mixed: true },
        },
        { type: 'body', metatype: CreateOrderDto }
      )
      .then(() => null)
      .catch((e: { getResponse(): { message: string[] } }) => e.getResponse().message);
    expect(error).toEqual(['property posOps should not exist']);
  });
});

suite('Venta mixta · con qué precio se cobra · contra Postgres', () => {
  let prisma: PrismaClient;
  let seq = 0;
  const orgs: string[] = [];
  const flag = process.env.PRICE_BY_METHOD_ENABLED;

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterEach(() => {
    if (flag === undefined) delete process.env.PRICE_BY_METHOD_ENABLED;
    else process.env.PRICE_BY_METHOD_ENABLED = flag;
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
      await prisma.chargeRule.deleteMany({ where: { organizationId: id } });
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

  /** Zona de $500 con 10 % menos en efectivo ($450). En taquilla el comprador no paga cargo por servicio. */
  async function seed() {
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
        cashPercentOff: '10',
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '500.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 20 * 86_400_000),
      },
    });
    return { org, event, offer, slug };
  }

  function makeOrders() {
    const audit = { log: jest.fn(async (_entry: Record<string, unknown>) => undefined) };
    const campaigns = {
      loyaltyChargeCode: jest.fn(async () => null),
      gatePromotionCode: jest.fn(async () => ({ blocked: false })),
      recordPromotionUse: jest.fn(async () => undefined),
      awardLoyaltyForPaidOrder: jest.fn(async () => undefined),
    };
    const pricing = new PricingService(
      prisma as never,
      audit as never,
      campaigns as never,
      new ChargeRulesService(prisma as never)
    );
    return new OrdersService(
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
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never
    );
  }

  type Sale = 'mixta' | 'efectivo' | 'tarjeta';

  /** La venta tal como la manda `taquilla-pos`: la mixta con efectivo va como CASH y marcada en `posOps`. */
  async function sell(s: Awaited<ReturnType<typeof seed>>, sale: Sale) {
    seq += 1;
    await prisma.ticket.create({
      data: { code: `${s.slug}-t${seq}`, eventId: s.event.id, offerId: s.offer.id, status: 'HELD' },
    });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        channel: 'TAQUILLA',
        quantity: 1,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const created = (await makeOrders().createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [hold.id],
      buyerName: 'Ana Pérez',
      buyerEmail: `ana-${seq}@${TAG}.test`,
      channel: 'TAQUILLA',
      paymentMethod: sale === 'tarjeta' ? 'CARD' : 'CASH',
      idempotencyKey: `${RUN}-${seq}`,
      ...(sale === 'mixta' ? { posOps: { mixed: true } } : {}),
    } as never)) as unknown as { id: string };
    const row = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
    return { total: Number(row.totalAmount), method: row.paymentMethod };
  }

  async function sellAll(s: Awaited<ReturnType<typeof seed>>) {
    return {
      mixta: (await sell(s, 'mixta')).total,
      efectivo: (await sell(s, 'efectivo')).total,
      tarjeta: (await sell(s, 'tarjeta')).total,
    };
  }

  it('interruptor apagado: las tres cobran el precio normal', async () => {
    delete process.env.PRICE_BY_METHOD_ENABLED;
    expect(await sellAll(await seed())).toEqual({ mixta: 500, efectivo: 500, tarjeta: 500 });
  });

  it('interruptor encendido: solo quien paga todo en efectivo tiene el precio de efectivo', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    expect(await sellAll(s)).toEqual({ mixta: 500, efectivo: 450, tarjeta: 500 });
    // Para el corte la mixta sigue entrando como venta de caja en efectivo.
    expect((await sell(s, 'mixta')).method).toBe('CASH');
  });

  /** Cargo del recinto de $20 solo con tarjeta, sin IVA: hoy la mixta no lo paga porque se cotiza como CASH. */
  async function cardFee(s: Awaited<ReturnType<typeof seed>>) {
    await prisma.chargeRule.create({
      data: {
        concept: 'FACILITY_FEE',
        scope: 'EVENT',
        organizationId: s.org.id,
        eventId: s.event.id,
        paymentMethod: 'CARD',
        fixedAmount: '20',
        vatRate: '0',
      },
    });
  }

  it('interruptor apagado y con un cargo solo de tarjeta: la mixta cobra lo mismo que antes', async () => {
    delete process.env.PRICE_BY_METHOD_ENABLED;
    const s = await seed();
    await cardFee(s);
    expect(await sellAll(s)).toEqual({ mixta: 500, efectivo: 500, tarjeta: 520 });
  });

  it('interruptor encendido y con un cargo solo de tarjeta: la mixta se cotiza entera como tarjeta', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    await cardFee(s);
    expect(await sellAll(s)).toEqual({ mixta: 520, efectivo: 450, tarjeta: 520 });
  });
});
