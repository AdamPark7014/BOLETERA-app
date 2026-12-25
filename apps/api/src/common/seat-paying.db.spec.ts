import { PrismaClient, SalesChannel } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AdminService } from '../modules/admin/admin.service';
import { EventManagementService } from '../modules/event-management/event-management.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { OrdersService } from '../modules/orders/orders.service';
import { SEAT_PAYING_CODE } from './seat-paying';

/**
 * Soltar contra pagar, contra Postgres de verdad (25-12-2026): la carrera solo existe con dos conexiones. Un candado
 * externo sobre la fila del apartado forma la fila de espera en el orden que cada prueba quiere.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones
 * aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
// Varias pruebas siembran un evento y esperan candados: 5 s no bastan en una máquina cargada.
jest.setTimeout(40_000);

const TAG = 'spg';
const RUN = Date.now().toString(36);

suite('Apartados · soltar contra pagar · contra Postgres', () => {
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
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      const venues = await prisma.venue.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.venueLayout.deleteMany({ where: { venueId: { in: venues.map((v) => v.id) } } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Evento con una butaca apartada por la caja `caja-1` y otra libre. */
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
        totalCapacity: 10,
      },
    });
    const layout = await prisma.venueLayout.create({
      data: { venueId: venue.id, name: slug, mapData: {} },
    });
    const section = await prisma.section.create({
      data: { layoutId: layout.id, name: 'VIP', slug: `${slug}-vip` },
    });
    const [seat, libre] = await Promise.all(
      ['1', '2'].map((label, i) =>
        prisma.seat.create({ data: { sectionId: section.id, label, x: i, y: 0 } })
      )
    );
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
        name: 'VIP',
        zone: 'VIP',
        basePrice: '100.00',
        totalQuantity: 5,
        remainingQuantity: 5,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    const ticket = await prisma.ticket.create({
      data: {
        eventId: event.id,
        offerId: offer.id,
        seatId: seat!.id,
        status: 'HELD',
        code: `${slug}-1`,
      },
    });
    await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, seatId: libre!.id, code: `${slug}-2` },
    });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
        offerId: offer.id,
        seatId: seat!.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-1',
        expiresAt: new Date(Date.now() + 10 * 60_000),
        quotedSubtotal: '100.00',
        quotedFees: '15.00',
        quotedTaxes: '2.40',
        quotedTotal: '117.40',
      },
    });
    return { org, event, offer, hold, ticket, libre: libre!, seat: seat! };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  function inventory(fallas: Record<string, unknown> = {}) {
    const redis = {
      acquireLock: jest.fn().mockResolvedValue('ACQUIRED'),
      releaseLock: jest.fn().mockResolvedValue(true),
      setJson: jest.fn().mockResolvedValue(true),
      getJson: jest.fn().mockResolvedValue(null),
      del: jest.fn().mockResolvedValue(1),
      decrement: jest.fn().mockResolvedValue(0),
      ...fallas,
    };
    return new InventoryService(
      prisma as never,
      redis as never,
      {
        getOrSet: async (_k: string, _t: number, load: () => unknown) => load(),
        invalidate: async () => undefined,
        availabilityKey: (id: string) => id,
      } as never,
      { assertAvailable: async () => undefined } as never,
      { notifyBatch: async () => undefined } as never,
      {
        assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
        releasePhaseQuota: async () => undefined,
      } as never
    );
  }

  function orders() {
    const createIntent = jest.fn(async (ctx: { orderId: string }) => ({
      intentId: `ci-${ctx.orderId}`,
      externalId: `ci-${ctx.orderId}`,
      redirectUrl: `https://pay.centum.test/${ctx.orderId}`,
      metadata: { redirectUrl: `https://pay.centum.test/${ctx.orderId}` },
    }));
    const capture = jest.fn(async () => ({
      success: false as boolean,
      errorCode: 'AWAITING_CONFIRMATION',
    }));
    const gateways = {
      accountForSale: jest.fn(async () => ({ id: 'acc-prueba' })),
      accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
      provider: { createIntent, capture },
    };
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
      gateways as never
    );
    return { service, createIntent };
  }

  const buy = (service: OrdersService, s: Seed, key: string) =>
    service.createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [s.hold.id],
      buyerName: 'Ana Pérez',
      buyerEmail: `ana-${s.event.id}@${TAG}.test`,
      paymentMethod: 'CARD',
      // El apartado sembrado es de caja, que por la vía pública no se paga (hold-claim.ts): aquí solo importa la carrera.
      untrustedRequest: false,
      idempotencyKey: `${RUN}-${key}`,
    } as never) as unknown as Promise<{ id: string; publicId: string }>;

  const admin = (s: Seed) => ({
    staff: true,
    staffRole: 'ADMIN',
    staffOrganizationId: s.org.id,
    userId: 'admin-1',
  });
  const caja = (s: Seed, userId: string) => ({ ...admin(s), staffRole: 'TAQUILLA', userId });

  async function waitUntilBlocked(count: number, timeoutMs = 10_000) {
    const t0 = Date.now();
    for (;;) {
      const rows = await prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(*)::bigint AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`;
      if (Number(rows[0]?.n ?? 0) >= count) return;
      if (Date.now() - t0 > timeoutMs)
        throw new Error(`Nadie quedó esperando un candado (${count})`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }

  /** Con la fila bloqueada, arranca `primero` y luego `segundo`: al soltar el candado entran en ese orden. */
  async function enFila(
    holdId: string,
    primero: () => Promise<unknown>,
    segundo: () => Promise<unknown>
  ) {
    const atrapar = (p: Promise<unknown>) =>
      p.then(
        (ok) => ({ ok, error: null as unknown }),
        (error: unknown) => ({ ok: null, error })
      );
    let a!: ReturnType<typeof atrapar>;
    let b!: ReturnType<typeof atrapar>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id = ${holdId} FOR UPDATE`;
        a = atrapar(primero());
        await waitUntilBlocked(1);
        b = atrapar(segundo());
        await waitUntilBlocked(2);
      },
      { timeout: 30_000 }
    );
    return [await a, await b] as const;
  }

  const estado = async (s: Seed) => ({
    hold: (await prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } })).status,
    boleto: (await prisma.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } })).status,
  });
  const codigo = (e: unknown) =>
    (e as { getResponse?: () => { code?: string } } | null)?.getResponse?.().code;

  it('pagar llega primero: soltar espera el candado y responde 409 «Está pagando» con la hora', async () => {
    const s = await seed();
    const { service } = orders();
    const [compra, soltado] = await enFila(
      s.hold.id,
      () => buy(service, s, `paga-${seq}`),
      () => inventory().releaseHold(s.hold.id, admin(s))
    );
    expect(compra.error).toBeNull();
    expect(codigo(soltado.error)).toBe(SEAT_PAYING_CODE);
    expect(
      (soltado.error as { getResponse: () => { venceEn: string } }).getResponse().venceEn
    ).toBe(s.hold.expiresAt.toISOString());
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('soltar llega primero: la compra no abre orden ni toca la pasarela', async () => {
    const s = await seed();
    const { service, createIntent } = orders();
    const [soltado, compra] = await enFila(
      s.hold.id,
      () => inventory().releaseHold(s.hold.id, admin(s)),
      () => buy(service, s, `suelta-${seq}`)
    );
    expect(soltado.ok).toEqual({ released: true });
    expect(compra.error).toBeTruthy();
    expect(createIntent).not.toHaveBeenCalled();
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(0);
    expect(await estado(s)).toEqual({ hold: 'RELEASED', boleto: 'AVAILABLE' });
  });

  /** Una compra rechazada en firme por el proveedor: orden e intento FAILED. */
  async function rechazada(s: Seed, service: OrdersService, key: string) {
    const order = await buy(service, s, key);
    await prisma.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
    await prisma.paymentIntent.updateMany({
      where: { orderId: order.id },
      data: { status: 'FAILED' },
    });
    return order;
  }
  const retry = async (service: OrdersService, orderId: string, publicId: string) => {
    const { userId } = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    return service.retryCardPayment(publicId, { userId: userId! } as never);
  };

  it('reintento de tarjeta contra soltar: si el reintento entra primero, soltar da 409', async () => {
    const s = await seed();
    const { service } = orders();
    const order = await rechazada(s, service, `reintenta-${seq}`);
    const [reintento, soltado] = await enFila(
      s.hold.id,
      () => retry(service, order.id, order.publicId),
      () => inventory().releaseHold(s.hold.id, admin(s))
    );
    expect(reintento.error).toBeNull();
    expect(codigo(soltado.error)).toBe(SEAT_PAYING_CODE);
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('reintento de tarjeta contra soltar: si soltar entra primero, no se abre otra venta', async () => {
    const s = await seed();
    const { service, createIntent } = orders();
    const order = await rechazada(s, service, `tarde-${seq}`);
    createIntent.mockClear();
    const [soltado, reintento] = await enFila(
      s.hold.id,
      () => inventory().releaseHold(s.hold.id, admin(s)),
      () => retry(service, order.id, order.publicId)
    );
    expect(soltado.ok).toEqual({ released: true });
    expect(reintento.error).toBeTruthy();
    expect(createIntent).not.toHaveBeenCalled();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'FAILED'
    );
  });

  it('rechazo confirmado: se suelta; con la venta sin cerrar en la pasarela, no', async () => {
    const s = await seed();
    const { service } = orders();
    const order = await buy(service, s, `webhook-${seq}`);
    // Lo que deja el aviso «rechazado»: la orden FAILED y el intento todavía PENDING.
    await prisma.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
    await expect(inventory().releaseHold(s.hold.id, admin(s))).rejects.toMatchObject({
      status: 409,
    });
    await prisma.paymentIntent.updateMany({
      where: { orderId: order.id },
      data: { status: 'FAILED' },
    });
    await expect(inventory().releaseHold(s.hold.id, admin(s))).resolves.toEqual({ released: true });
  });

  it('el reclamo que cambió de dueño no borra que la orden anterior pueda cobrar', async () => {
    const s = await seed();
    const { service } = orders();
    const first = await buy(service, s, `antes-${seq}`);
    await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });
    const second = await buy(service, s, `despues-${seq}`);
    await prisma.order.update({ where: { id: second.id }, data: { status: 'FAILED' } });
    await prisma.paymentIntent.updateMany({
      where: { orderId: second.id },
      data: { status: 'FAILED' },
    });
    // La primera sigue con su venta abierta en la pasarela.
    await expect(inventory().releaseHold(s.hold.id, admin(s))).rejects.toMatchObject({
      status: 409,
    });
  });

  it('dos cajas sobre el mismo asiento: la otra no lo suelta ni lo aparta; la dueña lo suelta una sola vez', async () => {
    const s = await seed();
    const inv = inventory();
    await expect(inv.releaseHold(s.hold.id, caja(s, 'caja-2'))).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      inv.createHold({
        eventId: s.event.id,
        seatIds: [s.seat.id],
        sessionId: 'caja-2',
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-2',
      })
    ).rejects.toThrow();

    const [uno, dos] = await enFila(
      s.hold.id,
      () => inventory().releaseHold(s.hold.id, caja(s, 'caja-1')),
      () => inventory().releaseHold(s.hold.id, admin(s))
    );
    expect(uno.ok).toEqual({ released: true });
    expect(dos.ok).toEqual({ released: false, reason: 'not_active' });
    expect(await estado(s)).toEqual({ hold: 'RELEASED', boleto: 'AVAILABLE' });
  });

  it('dos cajas apartan a la vez la misma butaca libre: solo una se la queda', async () => {
    const s = await seed();
    const apartar = (cashierId: string) =>
      inventory().createHold({
        eventId: s.event.id,
        seatIds: [s.libre.id],
        sessionId: cashierId,
        channel: SalesChannel.TAQUILLA,
        cashierId,
      });
    const results = await Promise.allSettled([apartar('caja-1'), apartar('caja-2')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.seatHold.count({ where: { seatId: s.libre.id, status: 'ACTIVE' } })).toBe(
      1
    );
  });

  it('varios a la vez: con uno pagando no se suelta ninguno', async () => {
    const s = await seed();
    const { service } = orders();
    await buy(service, s, `lote-${seq}`);
    const otro = await inventory().createHold({
      eventId: s.event.id,
      seatIds: [s.libre.id],
      sessionId: 'caja-1',
      channel: SalesChannel.TAQUILLA,
      cashierId: 'caja-1',
    });
    const ids = [s.hold.id, otro.holds[0]!.id];
    await expect(inventory().releaseHoldsAsStaff(ids, admin(s))).rejects.toMatchObject({
      status: 409,
    });
    expect(await prisma.seatHold.count({ where: { id: { in: ids }, status: 'ACTIVE' } })).toBe(2);
  });

  const panel = () =>
    new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      { log: jest.fn() } as never,
      inventory()
    );
  const estadoOrden = async (id: string) =>
    (await prisma.order.findUniqueOrThrow({ where: { id } })).status;

  it('cancelar una orden cuyos lugares ya son de otra no suelta los de la otra', async () => {
    const s = await seed();
    const { service } = orders();
    const vieja = await buy(service, s, `vieja-${seq}`);
    await prisma.order.update({ where: { id: vieja.id }, data: { status: 'FAILED' } });
    await rechazada(s, service, `nueva-${seq}`);
    await panel().cancelOrderForOrg(s.org.id, vieja.id, 'orden repetida', 'admin-1', 'ADMIN');
    expect(await estadoOrden(vieja.id)).toBe('CANCELLED');
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('cancelar la orden nueva también responde 409 si la anterior dejó su venta abierta', async () => {
    const s = await seed();
    const { service } = orders();
    const vieja = await buy(service, s, `abierta-${seq}`);
    // Cambio de método: la vieja CANCELLED con su venta abierta; la nueva, rechazada en firme.
    await prisma.order.update({ where: { id: vieja.id }, data: { status: 'CANCELLED' } });
    const nueva = await rechazada(s, service, `rechazada-${seq}`);
    await expect(
      panel().cancelOrderForOrg(s.org.id, nueva.id, 'orden repetida', 'admin-1', 'ADMIN')
    ).rejects.toMatchObject({ status: 409 });
    expect(await estadoOrden(nueva.id)).toBe('FAILED');
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('un supervisor de taquilla no cancela una orden con lugares de un comprador en línea', async () => {
    const s = await seed();
    const { service } = orders();
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { cashierId: null, channel: 'WEB' },
    });
    const order = await rechazada(s, service, `super-${seq}`);
    await expect(
      panel().cancelOrderForOrg(
        s.org.id,
        order.id,
        'quiero el lugar',
        'super-1',
        'TAQUILLA_SUPERVISOR'
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(await estadoOrden(order.id)).toBe('FAILED');
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });

    await panel().cancelOrderForOrg(s.org.id, order.id, 'pedido del cliente', 'admin-1', 'ADMIN');
    expect(await estado(s)).toEqual({ hold: 'RELEASED', boleto: 'AVAILABLE' });
  });

  it('una orden reemplazada que dejó su venta abierta sigue contando como «está pagando»', async () => {
    const s = await seed();
    const { service } = orders();
    const vieja = await buy(service, s, `reemplazada-${seq}`);
    // Lo que deja el reemplazo por cambio de método: la vieja CANCELLED con su venta todavía abierta.
    await prisma.order.update({ where: { id: vieja.id }, data: { status: 'CANCELLED' } });
    await expect(inventory().releaseHold(s.hold.id, admin(s))).rejects.toMatchObject({
      status: 409,
    });
    await prisma.paymentIntent.updateMany({
      where: { orderId: vieja.id },
      data: { status: 'FAILED' },
    });
    await expect(inventory().releaseHold(s.hold.id, admin(s))).resolves.toEqual({ released: true });
  });

  it('cambiar la duración del apartado deja en la bitácora el antes, el después y quién', async () => {
    const s = await seed();
    const eventos = new EventManagementService(prisma as never, {} as never, {} as never);
    const bitacora = () =>
      prisma.auditEvent.findMany({
        where: { organizationId: s.org.id, action: 'EVENT_HOLD_DURATION_CHANGE' },
        orderBy: { createdAt: 'asc' },
        select: { userId: true, entityId: true, metadata: true },
      });
    await eventos.updateAnnouncedHold(s.org.id, s.event.id, 20, 'admin-1');
    await eventos.updateAnnouncedHold(s.org.id, s.event.id, 20, 'admin-1');
    await eventos.updateAnnouncedHold(s.org.id, s.event.id, 45, 'admin-2');
    const primero = (await bitacora())[0]!.metadata as { beforeSeconds: number | null };
    expect(await bitacora()).toEqual([
      {
        userId: 'admin-1',
        entityId: s.event.id,
        metadata: { beforeSeconds: primero.beforeSeconds, afterSeconds: 1200 },
      },
      {
        userId: 'admin-2',
        entityId: s.event.id,
        metadata: { beforeSeconds: 1200, afterSeconds: 2700 },
      },
    ]);
    await expect(eventos.updateAnnouncedHold('otra-org', s.event.id, 5, 'x')).rejects.toMatchObject(
      { status: 404 }
    );
    expect(await bitacora()).toHaveLength(2);
  });

  it('con Redis caído, lo soltado vuelve a la venta igual', async () => {
    const s = await seed();
    const caido = jest.fn().mockRejectedValue(new Error('Redis caído'));
    await expect(
      inventory({ getJson: caido, del: caido, decrement: caido }).releaseHoldsAsStaff(
        [s.hold.id],
        admin(s)
      )
    ).resolves.toMatchObject({ released: 1 });
    expect(await estado(s)).toEqual({ hold: 'RELEASED', boleto: 'AVAILABLE' });
  });
});
