import { PrismaClient, SalesChannel } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { GuestSessionService } from '../inventory/guest-session.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

/**
 * `POST /orders`: un apartado solo lo paga quien lo apartó (25-12-2026). Saber su id no basta.
 *
 * La parte de base solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las
 * migraciones aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
jest.setTimeout(40_000);

const TAG = 'hown';
const RUN = Date.now().toString(36);

describe('POST /orders · la sesión con la que se apartó', () => {
  const ver = (header: string | undefined) => {
    const createOrder = jest.fn(async () => ({}));
    const otros = {} as never;
    const controller = new OrdersController(
      { createOrder } as never,
      otros,
      otros,
      otros,
      new GuestSessionService()
    );
    void controller.create({} as never, { headers: {} } as never, undefined, undefined, header);
    return (createOrder.mock.calls[0] as unknown as [Record<string, unknown>])[0];
  };

  it('firmada: cuenta para pagar y para retomar la orden', () => {
    const guests = new GuestSessionService();
    const { token, id } = guests.issue();
    expect(ver(token)).toMatchObject({ holderSessionId: id, guestSessionId: id });
  });

  it('sin firma (navegador que no pudo pedirla): sirve para pagar lo suyo, no para retomar', () => {
    const dto = ver('local-abc123');
    expect(dto.holderSessionId).toBe('local-abc123');
    expect(dto.guestSessionId).toBeUndefined();
  });

  it('firmada y ya vencida: todavía paga lo que apartó (el apartado tiene su plazo), pero no retoma', () => {
    const guests = new GuestSessionService();
    const reloj = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - 13 * 3_600_000);
    const { token, id } = guests.issue();
    reloj.mockRestore();

    const dto = ver(token);
    expect(dto.holderSessionId).toBe(id);
    expect(dto.guestSessionId).toBeUndefined();
  });

  it('el id interno de una sesión firmada (lo ve el panel) no sirve sin su firma', () => {
    const { id } = new GuestSessionService().issue();
    expect(ver(id).holderSessionId).toBeUndefined();
  });

  it('firma falsa: no prueba nada', () => {
    const dto = ver('v2.otro.1.firma-falsa');
    expect(dto.holderSessionId).toBeUndefined();
    expect(dto.guestSessionId).toBeUndefined();
  });
});

suite('POST /orders · de quién es el apartado · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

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
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      const ordenes = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: ordenes.map((o) => o.id) } },
      });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  type Dueno = { sessionId?: string; userId?: string; cashierId?: string };

  async function cuenta(organizationId: string, nombre: string) {
    return prisma.user.create({
      data: {
        organizationId,
        email: `${nombre}-${RUN}-${seq}@${TAG}.test`,
        firstName: nombre,
        lastName: 'Prueba',
      },
    });
  }

  /** Evento con un lugar apartado; `dueno` dice quién lo apartó (puede usar la cuenta que se le pasa). */
  async function seed(dueno: (userId: string) => Dueno) {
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
        totalCapacity: 10,
      },
    });
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: `Evento ${slug}`,
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 5,
        remainingQuantity: 5,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, status: 'HELD', code: `${slug}-1` },
    });
    const user = await cuenta(org.id, 'compra');
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
        offerId: offer.id,
        channel: SalesChannel.WEB,
        ...dueno(user.id),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        quotedSubtotal: '100.00',
        quotedFees: '15.00',
        quotedTaxes: '2.40',
        quotedTotal: '117.40',
      },
    });
    return { org, event, offer, hold, user };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  function orders() {
    const createIntent = jest.fn(async (ctx: { orderId: string }) => ({
      intentId: `ci-${ctx.orderId}`,
      externalId: `ci-${ctx.orderId}`,
      redirectUrl: `https://pay.centum.test/${ctx.orderId}`,
      metadata: { redirectUrl: `https://pay.centum.test/${ctx.orderId}` },
    }));
    const service = new OrdersService(
      prisma as never,
      {
        calculatePrice: jest.fn(async () => ({
          subtotal: 100,
          fees: 15,
          taxes: 2.4,
          total: 117.4,
          discount: 0,
          lines: [],
          breakdown: { appliedRules: [] },
        })),
      } as never,
      {
        analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
      } as never,
      {
        enqueueOrderConfirmation: jest.fn(async () => undefined),
        enqueuePaymentPending: jest.fn(async () => undefined),
        enqueueFraudAlert: jest.fn(async () => undefined),
      } as never,
      { log: jest.fn(async () => undefined) } as never,
      {
        loyaltyChargeCode: jest.fn(async () => null),
        recordPromotionUse: jest.fn(async () => undefined),
        awardLoyaltyForPaidOrder: jest.fn(async () => undefined),
      } as never,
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
    return { service, createIntent };
  }

  let pedido = 0;
  const comprar = (service: OrdersService, s: Seed, quien: Record<string, unknown>) => {
    pedido += 1;
    return service.createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [s.hold.id],
      buyerName: 'Ana Pérez',
      buyerEmail: `ana-${s.event.id}@${TAG}.test`,
      paymentMethod: 'CARD',
      untrustedRequest: true,
      idempotencyKey: `${RUN}-${pedido}`,
      ...quien,
    } as never) as unknown as Promise<{ id: string }>;
  };

  const rechazado = async (s: Seed, quien: Record<string, unknown>) => {
    const { service, createIntent } = orders();
    const error = await comprar(service, s, quien).then(
      () => null,
      (e: { getStatus?: () => number; getResponse?: () => { code?: string; message?: string } }) =>
        e
    );
    expect(error?.getStatus?.()).toBe(409);
    expect(error?.getResponse?.().code).toBe('HOLD_NOT_YOURS');
    // Android clasifica por palabras: «sesión» lo mandaría a volver a entrar; «apartado», a elegir de nuevo.
    expect(error?.getResponse?.().message).toMatch(/apartado/i);
    expect(error?.getResponse?.().message).not.toMatch(/sesi[oó]n/i);
    expect(createIntent).not.toHaveBeenCalled();
    expect(await prisma.order.count({ where: { organizationId: s.org.id } })).toBe(0);
    expect((await prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } })).orderId).toBe(
      null
    );
  };

  const pagado = async (s: Seed, quien: Record<string, unknown>) => {
    const { service } = orders();
    const order = await comprar(service, s, quien);
    expect((await prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } })).orderId).toBe(
      order.id
    );
  };

  it('saber el id del apartado no basta: sin prueba, con otra sesión o con otra cuenta, 409', async () => {
    const s = await seed(() => ({ sessionId: 'sesion-dueno' }));
    const otra = await cuenta(s.org.id, 'ajeno');

    await rechazado(s, {});
    await rechazado(s, { holderSessionId: 'sesion-ajena' });
    await rechazado(s, { actorUserId: otra.id, holderSessionId: 'sesion-ajena' });
  });

  it('quien compra sin cuenta paga lo que apartó', async () => {
    const s = await seed(() => ({ sessionId: 'sesion-invitado' }));

    await pagado(s, { holderSessionId: 'sesion-invitado' });
  });

  it('quien inicia sesión a media compra paga lo que apartó como invitado', async () => {
    const s = await seed(() => ({ sessionId: 'sesion-antes-de-entrar' }));

    await pagado(s, { actorUserId: s.user.id, holderSessionId: 'sesion-antes-de-entrar' });
  });

  it('quien apartó con su cuenta paga con ella, y también si su token venció a media compra', async () => {
    const conCuenta = await seed((userId) => ({ userId, sessionId: 'sesion-a' }));
    await pagado(conCuenta, { actorUserId: conCuenta.user.id });

    const vencido = await seed((userId) => ({ userId, sessionId: 'sesion-b' }));
    await pagado(vencido, { holderSessionId: 'sesion-b' });
  });

  it('lo que apartó una caja se cobra en la caja: por la vía pública no, ni ese mismo cajero', async () => {
    const s = await seed((userId) => ({ cashierId: userId, sessionId: 'turno-1' }));
    const otro = await cuenta(s.org.id, 'otrocajero');

    await rechazado(s, { holderSessionId: 'turno-1' });
    await rechazado(s, { actorUserId: otro.id });
    // Aquí no hay turno que comprobar: el cajero cobra en /taquilla/checkout, que exige cajero y turno.
    await rechazado(s, { actorUserId: s.user.id, holderSessionId: 'turno-1' });
  });
});
