import { PrismaClient, SalesChannel } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AdminService } from '../modules/admin/admin.service';
import { GuestSessionService } from '../modules/inventory/guest-session.service';
import { InventoryController } from '../modules/inventory/inventory.controller';
import { EventManagementService } from '../modules/event-management/event-management.service';
import { TaquillaPosService } from '../modules/taquilla-pos/taquilla-pos.service';
import { LayoutManagementService } from '../modules/layout-management/layout-management.service';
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
      existingKeys: jest.fn().mockResolvedValue(new Set()),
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
  /** Soltar como lo hacen las rutas del personal (panel y caja): el lote, aunque sea de uno. */
  const soltar = (s: Seed, quien = admin(s)) => inventory().releaseHoldsAsStaff([s.hold.id], quien);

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
      () => soltar(s)
    );
    expect(compra.error).toBeNull();
    expect(codigo(soltado.error)).toBe(SEAT_PAYING_CODE);
    // La hora es la del apartado ya alargado por el cobro en curso, nunca antes de la que tenía.
    const ahora = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } });
    expect(ahora.expiresAt.getTime()).toBeGreaterThanOrEqual(s.hold.expiresAt.getTime());
    expect(
      (soltado.error as { getResponse: () => { venceEn: string } }).getResponse().venceEn
    ).toBe(ahora.expiresAt.toISOString());
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('soltar llega primero: la compra no abre orden ni toca la pasarela', async () => {
    const s = await seed();
    const { service, createIntent } = orders();
    const [soltado, compra] = await enFila(
      s.hold.id,
      () => soltar(s),
      () => buy(service, s, `suelta-${seq}`)
    );
    expect(soltado.ok).toMatchObject({ released: 1 });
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
      () => soltar(s)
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
      () => soltar(s),
      () => retry(service, order.id, order.publicId)
    );
    expect(soltado.ok).toMatchObject({ released: 1 });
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
    await expect(soltar(s)).rejects.toMatchObject({
      status: 409,
    });
    await prisma.paymentIntent.updateMany({
      where: { orderId: order.id },
      data: { status: 'FAILED' },
    });
    await expect(soltar(s)).resolves.toMatchObject({ released: 1 });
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
    await expect(soltar(s)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('dos cajas sobre el mismo asiento: la otra no lo suelta ni lo aparta; la dueña lo suelta una sola vez', async () => {
    const s = await seed();
    const inv = inventory();
    await expect(inv.releaseHoldsAsStaff([s.hold.id], caja(s, 'caja-2'))).rejects.toMatchObject({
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
      () => soltar(s, caja(s, 'caja-1')),
      () => soltar(s)
    );
    expect(uno.ok).toMatchObject({ released: 1 });
    expect(dos.ok).toEqual({ released: 0, holdIds: [] });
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
      response: {
        code: 'SEAT_PAYING',
        message: 'No se soltó nada: VIP 1 se está pagando.',
        impedimentos: [{ holdId: s.hold.id, seatId: s.seat.id, motivo: 'pagando' }],
      },
    });
    expect(await prisma.seatHold.count({ where: { id: { in: ids }, status: 'ACTIVE' } })).toBe(2);
  });

  /** La butaca libre, apartada además por una caja (o por el personal que se diga). */
  const apartarLibre = async (s: Seed, cashierId = 'caja-2') =>
    (
      await inventory().createHold({
        eventId: s.event.id,
        seatIds: [s.libre.id],
        sessionId: cashierId,
        userId: cashierId,
        channel: SalesChannel.TAQUILLA,
        cashierId,
      })
    ).holds[0]!;
  const vivos = (ids: string[]) =>
    prisma.seatHold.count({ where: { id: { in: ids }, status: 'ACTIVE' } });

  it('lote de una caja con uno ajeno: no se suelta ni el suyo y dice cuál lo impidió', async () => {
    const s = await seed();
    const ajeno = await apartarLibre(s);
    const ids = [s.hold.id, ajeno.id];
    await expect(inventory().releaseHoldsAsStaff(ids, caja(s, 'caja-1'))).rejects.toMatchObject({
      status: 403,
      response: {
        message:
          'No se soltó nada: VIP 2 lo apartó otra persona (solo administración puede soltarlo).',
        impedimentos: [{ holdId: ajeno.id, seatId: s.libre.id, lugar: 'VIP 2', motivo: 'de_otro' }],
      },
    });
    expect(await vivos(ids)).toBe(2);
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('lote con uno ya vendido o que no existe: tampoco se suelta ninguno', async () => {
    const s = await seed();
    const vendido = await apartarLibre(s);
    await prisma.seatHold.update({ where: { id: vendido.id }, data: { status: 'CONVERTED' } });
    await expect(
      inventory().releaseHoldsAsStaff([s.hold.id, vendido.id], admin(s))
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SEAT_SOLD', message: 'No se soltó nada: VIP 2 ya se vendió.' },
    });
    await expect(
      inventory().releaseHoldsAsStaff([s.hold.id, 'no-existe'], admin(s))
    ).rejects.toMatchObject({ status: 404 });
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('lote sin estorbos: se sueltan juntos con sus boletos, y repetirlo no hace nada', async () => {
    const s = await seed();
    const otro = await apartarLibre(s);
    const ids = [s.hold.id, otro.id];
    await expect(inventory().releaseHoldsAsStaff(ids, admin(s))).resolves.toMatchObject({
      released: 2,
    });
    expect(await vivos(ids)).toBe(0);
    expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'AVAILABLE' } })).toBe(
      2
    );
    await expect(inventory().releaseHoldsAsStaff(ids, admin(s))).resolves.toEqual({
      released: 0,
      holdIds: [],
    });
  });

  it('si un boleto no puede volver a la venta, el lote entero queda como estaba', async () => {
    const s = await seed();
    const otro = await apartarLibre(s);
    const ids = [s.hold.id, otro.id];
    const service = inventory();
    const interno = service as unknown as { devolverBoletos: (...a: unknown[]) => Promise<void> };
    const real = interno.devolverBoletos.bind(service);
    let van = 0;
    interno.devolverBoletos = (...args) =>
      ++van === 2 ? Promise.reject(new Error('sin base')) : real(...args);
    await expect(service.releaseHoldsAsStaff(ids, admin(s))).rejects.toThrow('sin base');
    expect(await vivos(ids)).toBe(2);
    expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'HELD' } })).toBe(2);
  });

  it('la bitácora se escribe con el soltado, en la organización del evento; si no se suelta, no hay nada', async () => {
    const s = await seed();
    const bitacora = { action: 'INVENTORY_STAFF_RELEASE', reason: 'El cliente no llegó' };
    const anotado = () =>
      prisma.auditEvent.findMany({
        where: { organizationId: s.org.id, action: bitacora.action },
        select: { userId: true, entityType: true, entityId: true, metadata: true },
      });
    await expect(
      inventory().releaseHoldsAsStaff([s.hold.id], caja(s, 'caja-2'), { bitacora })
    ).rejects.toMatchObject({ status: 403 });
    expect(await anotado()).toEqual([]);
    // Quien administra la plataforma no tiene organización propia: queda en la del evento.
    await inventory().releaseHoldsAsStaff(
      [s.hold.id],
      { staff: true, staffRole: 'SUPER_ADMIN', staffOrganizationId: null, userId: 'plataforma' },
      { bitacora }
    );
    expect(await anotado()).toEqual([
      {
        userId: 'plataforma',
        entityType: 'SeatHold',
        entityId: s.hold.id,
        metadata: { holdIds: [s.hold.id], role: 'SUPER_ADMIN', reason: 'El cliente no llegó' },
      },
    ]);
  });

  it('por butacas, una ya vendida sin apartado vivo impide soltar las demás y dice cuál', async () => {
    const s = await seed();
    await prisma.ticket.updateMany({ where: { seatId: s.libre.id }, data: { status: 'SOLD' } });
    const plano = new LayoutManagementService(prisma as never, {} as never, inventory(), {
      log: jest.fn(),
    } as never);
    const quien = { userId: 'admin-1', organizationId: s.org.id, role: 'ADMIN' };
    await expect(
      plano.releaseSeats(s.event.id, [s.seat.id, s.libre.id], quien, {
        reason: 'El cliente no llegó',
      })
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SEAT_SOLD', message: 'No se soltó nada: VIP 2 ya se vendió.' },
    });
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
    await expect(
      plano.releaseSeats(s.event.id, [s.seat.id], quien, { reason: 'El cliente no llegó' })
    ).resolves.toMatchObject({ released: 1, notActive: 0 });
    // La bitácora de esta ruta sale de la misma transacción, con las butacas que se pidieron.
    const anotados = await prisma.auditEvent.findMany({
      where: { organizationId: s.org.id, action: 'INVENTORY_ADMIN_RELEASE' },
      select: { userId: true, metadata: true },
    });
    expect(anotados).toEqual([
      {
        userId: 'admin-1',
        metadata: expect.objectContaining({
          reason: 'El cliente no llegó',
          holdIds: [s.hold.id],
          eventId: s.event.id,
          requested: 1,
        }),
      },
    ]);
  });

  it('por la caja, un apartado de otra organización cuenta como inexistente aunque pida SUPER_ADMIN', async () => {
    const s = await seed();
    const otra = await seed();
    await expect(
      inventory().releaseHoldsAsStaff(
        [s.hold.id, otra.hold.id],
        { staff: true, staffRole: 'SUPER_ADMIN', staffOrganizationId: s.org.id, userId: 'sa' },
        { organizationId: s.org.id }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(await vivos([s.hold.id, otra.hold.id])).toBe(2);
  });

  /** Abre el turno de `caja-1` y le pone su apartado de la semilla, como lo deja la venta en caja. */
  async function turnoDeCaja(s: Seed) {
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: `caja-1` },
    });
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { sessionId: turno.id } });
    return new TaquillaPosService(prisma as never, inventory(), {} as never);
  }
  const cajero = { userId: 'caja-1', role: 'TAQUILLA' };

  it('la caja quita lo de su venta sin escribir motivo: queda «Quitado de la venta», quién y cuándo', async () => {
    const s = await seed();
    const caja1 = await turnoDeCaja(s);
    const antes = Date.now();
    await expect(caja1.releaseHolds([s.hold.id], s.org.id, cajero)).resolves.toEqual({
      released: 1,
    });
    expect(await estado(s)).toEqual({ hold: 'RELEASED', boleto: 'AVAILABLE' });
    const [anotado] = await prisma.auditEvent.findMany({
      where: { organizationId: s.org.id, action: 'POS_HOLDS_RELEASE' },
    });
    expect(anotado).toMatchObject({
      userId: 'caja-1',
      metadata: { holdIds: [s.hold.id], reason: 'Quitado de la venta' },
    });
    expect(anotado!.createdAt.getTime()).toBeGreaterThanOrEqual(antes - 5_000);
  });

  it('sin motivo y con uno que no es de su venta: 400 con el lugar y no se suelta ninguno', async () => {
    const s = await seed();
    const caja1 = await turnoDeCaja(s);
    // Otra caja, y la misma cajera en un turno que ya no está abierto: ninguno es de la venta en curso.
    for (const de of ['caja-2', 'caja-1']) {
      const otro = await apartarLibre(s, de);
      await expect(
        caja1.releaseHolds([s.hold.id, otro.id], s.org.id, cajero)
      ).rejects.toMatchObject({
        status: 400,
        response: {
          code: 'RELEASE_REASON_REQUIRED',
          message: 'No se soltó nada: VIP 2 no es de tu venta en curso.',
        },
      });
      expect(await vivos([s.hold.id, otro.id])).toBe(2);
      await inventory().releaseHoldsAsStaff([otro.id], admin(s));
    }
  });

  /** El cobro de `caja-1` con el apartado de la semilla en su turno; la orden no se crea de verdad. */
  async function cobroDeCaja(s: Seed) {
    const createOrder = jest.fn();
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: 'caja-1' },
    });
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { sessionId: turno.id } });
    const caja = new TaquillaPosService(prisma as never, inventory(), { createOrder } as never);
    const vender = (pedido: { holdIds: string[]; quantity?: number; seatIds?: string[] }) =>
      caja.quickCheckout(
        terminal.id,
        turno.id,
        { eventId: s.event.id, offerId: s.offer.id, paymentMethod: 'CASH', ...pedido },
        s.org.id,
        { actorId: 'caja-1' }
      );
    return { vender, createOrder, turno };
  }
  const NO_SON = { status: 400, response: { code: 'HOLDS_MISMATCH' } };

  it('no se vende si lo apartado no son los lugares de la venta: ni uno de menos ni otra butaca', async () => {
    const s = await seed();
    const { vender, createOrder } = await cobroDeCaja(s);
    // La pantalla dice 2 boletos u otra butaca y solo hay un lugar apartado: antes se cobraba 2 y se vendía 1.
    for (const pedido of [
      { quantity: 2 },
      { seatIds: [s.seat.id, s.libre.id] },
      { seatIds: [s.libre.id] },
    ]) {
      await expect(vender({ holdIds: [s.hold.id], ...pedido })).rejects.toMatchObject(NO_SON);
    }
    expect(createOrder).not.toHaveBeenCalled();
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('no se vende un apartado de otra zona aunque la cantidad coincida', async () => {
    const s = await seed();
    const { vender, createOrder, turno } = await cobroDeCaja(s);
    // La orden sale de la zona del apartado: se cobraría Platea con la pantalla diciendo VIP.
    const platea = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'Platea',
        zone: 'PLATEA',
        basePrice: '50.00',
        totalQuantity: 5,
        remainingQuantity: 5,
        startDate: s.offer.startDate,
        endDate: s.offer.endDate,
      },
    });
    const dePlatea = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: platea.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-1',
        sessionId: turno.id,
        expiresAt: s.hold.expiresAt,
      },
    });
    for (const holdIds of [[dePlatea.id], [s.hold.id, dePlatea.id]]) {
      await expect(vender({ holdIds, quantity: holdIds.length })).rejects.toMatchObject(NO_SON);
    }
    expect(createOrder).not.toHaveBeenCalled();
    expect(await vivos([s.hold.id, dePlatea.id])).toBe(2);
  });

  it('no se vende un apartado de otra función aunque la cantidad coincida', async () => {
    const s = await seed();
    const { vender, createOrder, turno } = await cobroDeCaja(s);
    // Otra función de la MISMA organización; la de otra organización es el caso de abajo.
    const funcion = await prisma.event.create({
      data: {
        slug: `${s.event.slug}-b`,
        organizationId: s.org.id,
        venueId: s.event.venueId,
        title: 'Segunda función',
        startsAt: s.event.startsAt,
        timezone: s.event.timezone,
        totalCapacity: 10,
      },
    });
    const oferta = await prisma.offer.create({
      data: {
        eventId: funcion.id,
        name: 'VIP',
        zone: 'VIP',
        basePrice: '100.00',
        totalQuantity: 5,
        remainingQuantity: 5,
        startDate: s.offer.startDate,
        endDate: s.offer.endDate,
      },
    });
    const deOtraFuncion = await prisma.seatHold.create({
      data: {
        eventId: funcion.id,
        offerId: oferta.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-1',
        sessionId: turno.id,
        expiresAt: s.hold.expiresAt,
      },
    });
    await expect(vender({ holdIds: [deOtraFuncion.id], quantity: 1 })).rejects.toMatchObject(
      NO_SON
    );
    expect(createOrder).not.toHaveBeenCalled();
    expect(await vivos([deOtraFuncion.id])).toBe(1);
  });

  it('un apartado de otra organización no se vende y se contesta como inexistente', async () => {
    const s = await seed();
    const otra = await seed();
    const { vender, createOrder, turno } = await cobroDeCaja(s);
    await prisma.seatHold.update({ where: { id: otra.hold.id }, data: { sessionId: turno.id } });
    await expect(vender({ holdIds: [otra.hold.id], quantity: 1 })).rejects.toMatchObject({
      status: 404,
      response: { code: 'HOLD_NOT_FOUND' },
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect(await vivos([otra.hold.id])).toBe(1);
  });

  it('con motivo mandan los permisos: la caja no le quita a otra, administración sí', async () => {
    const s = await seed();
    const caja1 = await turnoDeCaja(s);
    const ajeno = await apartarLibre(s, 'caja-2');
    const motivo = 'El cliente no llegó';
    await expect(caja1.releaseHolds([ajeno.id], s.org.id, cajero, motivo)).rejects.toMatchObject({
      status: 403,
    });
    expect(await vivos([ajeno.id])).toBe(1);
    await expect(
      caja1.releaseHolds([ajeno.id], s.org.id, { userId: 'admin-1', role: 'ADMIN' }, motivo)
    ).resolves.toEqual({ released: 1 });
    expect(await vivos([ajeno.id])).toBe(0);
  });

  it('sin motivo tampoco se suelta lo que se está pagando', async () => {
    const s = await seed();
    const caja1 = await turnoDeCaja(s);
    await buy(orders().service, s, `caja-paga-${seq}`);
    await expect(caja1.releaseHolds([s.hold.id], s.org.id, cajero)).rejects.toMatchObject({
      status: 409,
      response: { code: SEAT_PAYING_CODE },
    });
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('la ruta pública no suelta lo que apartó el personal, ni a quien lo apartó', async () => {
    const s = await seed();
    const suyo = await apartarLibre(s, 'caja-1');
    await expect(
      inventory().releaseHold(suyo.id, { userId: 'caja-1', sessionId: 'caja-1', staff: false })
    ).rejects.toMatchObject({ status: 403 });
    expect(await vivos([suyo.id])).toBe(1);
  });

  it('el personal que ve la sesión de un comprador en línea no le suelta el apartado', async () => {
    const s = await seed();
    const invitados = new GuestSessionService();
    const tienda = new InventoryController(
      inventory() as never,
      {} as never,
      invitados,
      {} as never,
      {} as never,
      {} as never
    );
    const comprador = invitados.issue();
    const suyo = (
      await inventory().createHold({
        eventId: s.event.id,
        seatIds: [s.libre.id],
        sessionId: comprador.id,
        channel: SalesChannel.WEB,
        skipSessionLimit: true,
      })
    ).holds[0]!;
    const promotor = { sub: 'promotor-1', email: 'promotor@prueba.test' };

    // Lo que el personal puede ver es el id pelado, nunca el token firmado que guarda el navegador del comprador.
    for (const quien of [promotor, undefined]) {
      await expect(
        (async () => tienda.release(suyo.id, quien as never, { sessionId: comprador.id }))()
      ).rejects.toMatchObject({ status: 403 });
    }
    // Y por las rutas del personal, ni con motivo escrito.
    await expect(
      inventory().releaseHoldsAsStaff([suyo.id], {
        ...admin(s),
        staffRole: 'PROMOTER',
        userId: 'promotor-1',
      })
    ).rejects.toMatchObject({ status: 403 });
    expect(await vivos([suyo.id])).toBe(1);

    await expect(
      tienda.release(suyo.id, undefined as never, { sessionId: comprador.token })
    ).resolves.toEqual({ released: true });
    expect(await vivos([suyo.id])).toBe(0);
  });

  it('la lista de apartados del personal no trae la sesión de nadie', async () => {
    const s = await seed();
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { sessionId: 'sesion-de-quien-compra' },
    });
    const plano = new LayoutManagementService(prisma as never, {} as never, inventory(), {
      log: jest.fn(),
    } as never);
    const lista = await plano.listHolds(s.event.id, {
      userId: 'promotor-1',
      organizationId: s.org.id,
      role: 'PROMOTER',
    });
    expect(lista.holds.map((h) => h.id)).toEqual([s.hold.id]);
    expect(JSON.stringify(lista)).not.toContain('sesion-de-quien-compra');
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
    await expect(soltar(s)).rejects.toMatchObject({
      status: 409,
    });
    await prisma.paymentIntent.updateMany({
      where: { orderId: vieja.id },
      data: { status: 'FAILED' },
    });
    await expect(soltar(s)).resolves.toMatchObject({ released: 1 });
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

  /** La caja completa: turno de `caja-1` con el apartado de la semilla y órdenes de verdad. */
  async function cajaConOrdenes(s: Seed) {
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: 'caja-1' },
    });
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { sessionId: turno.id } });
    const caja = new TaquillaPosService(prisma as never, inventory(), orders().service as never);
    /** La venta como la deja la cola de la caja: butacas o cantidad. */
    const sinRed = (pedido: Record<string, unknown>) =>
      caja.syncOfflineTransactions(
        terminal.id,
        [
          {
            sessionId: turno.id,
            clientSaleId: `sin-red-${s.event.id}`,
            checkoutData: {
              eventId: s.event.id,
              offerId: s.offer.id,
              paymentMethod: 'CASH',
              ...pedido,
            },
          },
        ] as never,
        s.org.id,
        'caja-1'
      );
    return { caja, terminal, turno, sinRed };
  }
  const boletoDe = async (s: Seed, seatId: string) =>
    (await prisma.ticket.findFirstOrThrow({ where: { eventId: s.event.id, seatId } })).status;

  it('venta sin red con sus lugares aún apartados por esta caja: al sincronizar queda registrada', async () => {
    const s = await seed();
    const { sinRed } = await cajaConOrdenes(s);
    await expect(sinRed({ seatIds: [s.seat.id] })).resolves.toMatchObject({ synced: 1, failed: 0 });
    expect(await vivos([s.hold.id])).toBe(0);
    expect(await boletoDe(s, s.seat.id)).toBe('SOLD');
    const [anotado] = await prisma.auditEvent.findMany({
      where: { organizationId: s.org.id, action: 'POS_HOLDS_RELEASE' },
    });
    expect(anotado).toMatchObject({
      userId: 'caja-1',
      metadata: { holdIds: [s.hold.id], reason: 'Venta sin red: se vuelven a apartar' },
    });
  });

  it('venta sin red por cantidad: suelta solo tantos apartados suyos como lleva, los más viejos', async () => {
    const s = await seed();
    const general = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'General',
        zone: 'GENERAL',
        basePrice: '100.00',
        totalQuantity: 2,
        remainingQuantity: 2,
        startDate: s.offer.startDate,
        endDate: s.offer.endDate,
      },
    });
    const { sinRed, turno } = await cajaConOrdenes(s);
    for (const n of [1, 2]) {
      await prisma.ticket.create({
        data: {
          eventId: s.event.id,
          offerId: general.id,
          code: `${s.event.id}-g${n}`,
          status: 'HELD',
        },
      });
    }
    const apartar = (hace: number) =>
      prisma.seatHold.create({
        data: {
          eventId: s.event.id,
          offerId: general.id,
          channel: SalesChannel.TAQUILLA,
          cashierId: 'caja-1',
          sessionId: turno.id,
          createdAt: new Date(Date.now() - hace),
          expiresAt: s.hold.expiresAt,
        },
      });
    const delaVenta = await apartar(60_000);
    const enCurso = await apartar(1_000);
    await expect(sinRed({ offerId: general.id, quantity: 1 })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await vivos([delaVenta.id])).toBe(0);
    expect(await vivos([enCurso.id, s.hold.id])).toBe(2);
  });

  it('venta sin red que se guardó sin apartados: no suelta los de la venta que la caja tiene en curso', async () => {
    const s = await seed();
    const general = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'General',
        zone: 'GENERAL',
        basePrice: '100.00',
        totalQuantity: 2,
        remainingQuantity: 2,
        startDate: s.offer.startDate,
        endDate: s.offer.endDate,
      },
    });
    const { sinRed, turno } = await cajaConOrdenes(s);
    for (const [n, status] of [
      [1, 'HELD'],
      [2, 'AVAILABLE'],
    ] as const) {
      await prisma.ticket.create({
        data: { eventId: s.event.id, offerId: general.id, code: `${s.event.id}-i${n}`, status },
      });
    }
    const enCurso = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: general.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-1',
        sessionId: turno.id,
        expiresAt: s.hold.expiresAt,
      },
    });
    await expect(sinRed({ offerId: general.id, quantity: 1, holdIds: [] })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await vivos([enCurso.id, s.hold.id])).toBe(2);
  });

  /** El apartado de «mejor disponible» de la venta: una butaca del plano (la segunda), con la cantidad aparte. */
  async function apartarLaSegunda(s: Seed, turnoId: string, status: 'ACTIVE' | 'EXPIRED') {
    if (status === 'ACTIVE') {
      await prisma.ticket.updateMany({
        where: { eventId: s.event.id, seatId: s.libre.id },
        data: { status: 'HELD' },
      });
    }
    return prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        seatId: s.libre.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-1',
        sessionId: turnoId,
        status,
        expiresAt: s.hold.expiresAt,
      },
    });
  }

  it('venta sin red por cantidad en un plano: suelta su butaca y registra esa, no falla por su propio apartado', async () => {
    const s = await seed();
    const { sinRed, turno } = await cajaConOrdenes(s);
    // La primera butaca la tiene la venta que está en curso: la única libre es la de esta venta.
    const suyo = await apartarLaSegunda(s, turno.id, 'ACTIVE');
    await expect(sinRed({ quantity: 1, holdIds: [suyo.id] })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await boletoDe(s, s.libre.id)).toBe('SOLD');
    expect(await vivos([s.hold.id])).toBe(1);
  });

  it('venta sin red por cantidad cuyo apartado ya venció: si su butaca sigue libre, es esa y no otra', async () => {
    const s = await seed();
    const { sinRed, turno } = await cajaConOrdenes(s);
    // Las dos butacas libres: «mejor disponible» daría la primera.
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { status: 'RELEASED' } });
    await prisma.ticket.updateMany({
      where: { eventId: s.event.id },
      data: { status: 'AVAILABLE' },
    });
    const vencido = await apartarLaSegunda(s, turno.id, 'EXPIRED');
    await expect(sinRed({ quantity: 1, holdIds: [vencido.id] })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await boletoDe(s, s.libre.id)).toBe('SOLD');
    expect(await boletoDe(s, s.seat.id)).toBe('AVAILABLE');
  });

  it('venta sin red por cantidad cuya butaca ya tiene otro: se registra en la que quede libre', async () => {
    const s = await seed();
    const { sinRed, turno } = await cajaConOrdenes(s);
    const vencido = await apartarLaSegunda(s, turno.id, 'EXPIRED');
    // La butaca de esta venta la apartó otra caja; la primera quedó libre.
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { status: 'RELEASED' } });
    await prisma.ticket.updateMany({
      where: { eventId: s.event.id, seatId: s.seat.id },
      data: { status: 'AVAILABLE' },
    });
    await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        seatId: s.libre.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: 'caja-2',
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    await prisma.ticket.updateMany({
      where: { eventId: s.event.id, seatId: s.libre.id },
      data: { status: 'HELD' },
    });
    await expect(sinRed({ quantity: 1, holdIds: [vencido.id] })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await boletoDe(s, s.seat.id)).toBe('SOLD');
  });

  it('venta sin red que manda sus apartados: suelta esos y no los de otra venta, aunque sean más viejos', async () => {
    const s = await seed();
    const general = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'General',
        zone: 'GENERAL',
        basePrice: '100.00',
        totalQuantity: 2,
        remainingQuantity: 2,
        startDate: s.offer.startDate,
        endDate: s.offer.endDate,
      },
    });
    const { sinRed, turno } = await cajaConOrdenes(s);
    for (const n of [1, 2]) {
      await prisma.ticket.create({
        data: {
          eventId: s.event.id,
          offerId: general.id,
          code: `${s.event.id}-h${n}`,
          status: 'HELD',
        },
      });
    }
    const apartar = (hace: number) =>
      prisma.seatHold.create({
        data: {
          eventId: s.event.id,
          offerId: general.id,
          channel: SalesChannel.TAQUILLA,
          cashierId: 'caja-1',
          sessionId: turno.id,
          createdAt: new Date(Date.now() - hace),
          expiresAt: s.hold.expiresAt,
        },
      });
    const enCurso = await apartar(60_000);
    const delaVenta = await apartar(1_000);
    await expect(
      sinRed({ offerId: general.id, quantity: 1, holdIds: [delaVenta.id] })
    ).resolves.toMatchObject({ synced: 1, failed: 0 });
    expect(await vivos([delaVenta.id])).toBe(0);
    expect(await vivos([enCurso.id])).toBe(1);
  });

  it('venta sin red: nunca suelta lo de otra caja ni lo que se está pagando', async () => {
    const s = await seed();
    const ajeno = await apartarLibre(s, 'caja-2');
    const { sinRed } = await cajaConOrdenes(s);
    await expect(sinRed({ seatIds: [s.libre.id] })).resolves.toMatchObject({
      synced: 0,
      failed: 1,
    });
    expect(await vivos([ajeno.id])).toBe(1);

    await buy(orders().service, s, `paga-sin-red-${seq}`);
    await expect(sinRed({ seatIds: [s.seat.id] })).resolves.toMatchObject({ synced: 0, failed: 1 });
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('venta sin red de una cola vieja con apartados vencidos: se ignoran y se aparta de nuevo', async () => {
    const s = await seed();
    const { sinRed } = await cajaConOrdenes(s);
    await inventory().releaseHold(s.hold.id);
    await expect(sinRed({ seatIds: [s.seat.id], holdIds: [s.hold.id] })).resolves.toMatchObject({
      synced: 1,
      failed: 0,
    });
    expect(await boletoDe(s, s.seat.id)).toBe('SOLD');
  });

  it('no se vende con apartados si la venta no dice cuántos lugares son, ni con uno repetido', async () => {
    const s = await seed();
    const { vender, createOrder } = await cobroDeCaja(s);
    await expect(vender({ holdIds: [s.hold.id] })).rejects.toMatchObject({
      ...NO_SON,
      response: { code: 'HOLDS_MISMATCH', message: expect.stringContaining('cuántos lugares') },
    });
    await expect(vender({ holdIds: [s.hold.id, s.hold.id], quantity: 2 })).rejects.toMatchObject({
      ...NO_SON,
      response: { code: 'HOLDS_MISMATCH', message: expect.stringContaining('repite') },
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect(await estado(s)).toEqual({ hold: 'ACTIVE', boleto: 'HELD' });
  });

  it('con los lugares apartados que sí son los de la venta, la butaca se vende', async () => {
    const s = await seed();
    const { caja, terminal, turno } = await cajaConOrdenes(s);
    await expect(
      caja.quickCheckout(
        terminal.id,
        turno.id,
        {
          eventId: s.event.id,
          offerId: s.offer.id,
          paymentMethod: 'CASH',
          holdIds: [s.hold.id],
          seatIds: [s.seat.id],
        },
        s.org.id,
        { actorId: 'caja-1' }
      )
    ).resolves.toMatchObject({ quantity: 1 });
    expect(await estado(s)).toEqual({ hold: 'CONVERTED', boleto: 'SOLD' });
  });
});
