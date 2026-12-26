import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaClient, SalesChannel } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { ReadCacheService } from '../../common/read-cache.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { PricingService } from '../pricing/pricing.service';
import { TaquillaPosService } from './taquilla-pos.service';

/**
 * `POST /taquilla/checkout/ensayo` contra Postgres de verdad: lo que devuelve es lo que cobra la orden, no crea nada y,
 * con `totalEnsayado`, el cobro no acepta ni un centavo de diferencia. Sin él (apps de antes, venta sin red) todo igual.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);
jest.setTimeout(40_000);

const TAG = 'ensayo';
const RUN = Date.now().toString(36);

suite('Cobro de caja · ensayo del total · contra Postgres', () => {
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
      const terminals = await prisma.posTerminal.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.chargeRule.deleteMany({ where: { organizationId: id } });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.promotion.deleteMany({ where: { organizationId: id } });
      await prisma.eventBuyerType.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.map((o) => o.paymentId).filter((p): p is string => !!p) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.posCashierSession.deleteMany({
        where: { terminalId: { in: terminals.map((t) => t.id) } },
      });
      await prisma.posTerminal.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${TAG}.test` }, orders: { none: {} } },
    });
    await prisma.$disconnect();
  }, 120_000);

  /** Zona de $500 con 10 % menos en efectivo ($450), terminal y turno abierto. */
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
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: 'caja-1' },
    });
    return { org, event, offer, slug, terminal, turno };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  /** Apartado de zona como los de la caja: un renglón por boleto. */
  async function hold(s: Seed, quoted?: { subtotal: string; total: string }) {
    seq += 1;
    await prisma.ticket.create({
      data: { code: `${s.slug}-t${seq}`, eventId: s.event.id, offerId: s.offer.id, status: 'HELD' },
    });
    const h = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        channel: SalesChannel.TAQUILLA,
        quantity: 1,
        sessionId: s.turno.id,
        cashierId: 'caja-1',
        expiresAt: new Date(Date.now() + 10 * 60_000),
        ...(quoted
          ? {
              quotedSubtotal: quoted.subtotal,
              quotedFees: '0.00',
              quotedTaxes: '0.00',
              quotedTotal: quoted.total,
            }
          : {}),
      },
    });
    return h.id;
  }

  function services(con: { campaigns?: unknown; inventory?: unknown } = {}) {
    const audit = { log: jest.fn(async (_entry: Record<string, unknown>) => undefined) };
    const campaigns = con.campaigns ?? {
      loyaltyChargeCode: jest.fn(async () => null),
      loyaltyPreview: jest.fn(async () => null),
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
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never
    );
    const caja = new TaquillaPosService(prisma as never, (con.inventory ?? {}) as never, orders);
    return { caja, audit };
  }

  async function boletosLibres(s: Seed, cuantos: number) {
    for (let i = 0; i < cuantos; i += 1) {
      seq += 1;
      await prisma.ticket.create({
        data: { code: `${s.slug}-f${seq}`, eventId: s.event.id, offerId: s.offer.id },
      });
    }
  }

  /** El inventario de verdad, sin Redis. */
  function inventarioDePrueba() {
    const redis = {
      getJson: jest.fn(async () => null),
      setJson: jest.fn(async () => undefined),
      acquireLock: jest.fn(async () => 'UNAVAILABLE'),
      releaseLock: jest.fn(async () => undefined),
      del: jest.fn(async () => undefined),
      getClient: () => null,
    };
    return new InventoryService(
      prisma as never,
      redis as never,
      new ReadCacheService(redis as never),
      { assertAvailable: jest.fn(async () => undefined) } as never,
      { notifyBatch: jest.fn(async () => undefined) } as never,
      {
        assertSaleWindowOpenAndReserve: jest.fn(async () => ({ quota: null })),
        releasePhaseQuota: jest.fn(async () => undefined),
      } as never,
      new ChargeRulesService(prisma as never)
    );
  }

  /** Como aparta la caja de verdad: con la foto del precio de cada forma de pago (`SeatHold.quote`). */
  async function apartarConFoto(s: Seed, cuantos = 1) {
    await boletosLibres(s, cuantos);
    const { holds } = await inventarioDePrueba().createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity: cuantos,
      sessionId: s.turno.id,
      channel: SalesChannel.TAQUILLA,
      cashierId: 'caja-1',
    });
    return holds.map((h) => h.id);
  }

  const subir = (s: Seed, basePrice: string) =>
    prisma.offer.update({ where: { id: s.offer.id }, data: { basePrice } });

  type Forma = 'efectivo' | 'tarjeta' | 'mixta';

  function venta(s: Seed, holdIds: string[], forma: Forma, partes?: [number, number]) {
    const [efectivo, tarjeta] = partes ?? [1, 1];
    return {
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity: holdIds.length,
      holdIds,
      paymentMethod: (forma === 'tarjeta' ? 'CARD' : 'CASH') as 'CASH' | 'CARD',
      buyerEmail: `ana-${RUN}-${(seq += 1)}@${TAG}.test`,
      ...(forma === 'mixta'
        ? {
            paymentParts: [
              { method: 'CASH' as const, amount: efectivo },
              { method: 'CARD' as const, amount: tarjeta },
            ],
          }
        : {}),
    };
  }

  const ensayar = (s: Seed, data: ReturnType<typeof venta>) =>
    services().caja.ensayarCobro(s.terminal.id, s.turno.id, data, s.org.id, 'caja-1');

  const cobrar = (s: Seed, data: ReturnType<typeof venta> & { totalEnsayado?: number }) =>
    services().caja.quickCheckout(
      s.terminal.id,
      s.turno.id,
      { ...data, clientSaleId: `${RUN}-${(seq += 1)}` },
      s.org.id,
      { actorId: 'caja-1' }
    );

  async function totalDeOrden(s: Seed) {
    const o = await prisma.order.findFirstOrThrow({
      where: { organizationId: s.org.id },
      orderBy: { createdAt: 'desc' },
    });
    return Number(o.totalAmount);
  }

  async function foto(s: Seed) {
    const holds = await prisma.seatHold.findMany({
      where: { eventId: s.event.id },
      orderBy: { id: 'asc' },
      select: { id: true, status: true, orderId: true, expiresAt: true, quotedTotal: true },
    });
    return {
      orders: await prisma.order.count({ where: { organizationId: s.org.id } }),
      items: await prisma.orderItem.count({ where: { order: { organizationId: s.org.id } } }),
      // Solo lo de esta prueba: contar la tabla entera chocaba con las otras suites en paralelo.
      payments: await prisma.payment.count({
        where: { orders: { some: { organizationId: s.org.id } } },
      }),
      intents: await prisma.paymentIntent.count({
        where: {
          orderId: {
            in: (
              await prisma.order.findMany({
                where: { organizationId: s.org.id },
                select: { id: true },
              })
            ).map((o) => o.id),
          },
        },
      }),
      users: await prisma.user.count({
        where: { OR: [{ email: { contains: RUN } }, { email: { contains: s.terminal.id } }] },
      }),
      bitacora: await prisma.auditEvent.count({ where: { organizationId: s.org.id } }),
      promos: await prisma.promotion.count({ where: { organizationId: s.org.id } }),
      holds: JSON.stringify(holds),
    };
  }

  it('no crea ni cambia nada: ni orden, pago, comprador, bitácora, apartado ni llave', async () => {
    const s = await seed();
    const data = venta(s, [await hold(s), await hold(s)], 'tarjeta');
    const antes = await foto(s);
    const { caja, audit } = services();
    const r = await caja.ensayarCobro(s.terminal.id, s.turno.id, data, s.org.id, 'caja-1');
    expect(r).toMatchObject({ total: 1000, cashDue: 0, pricedAs: 'CARD', currency: 'MXN' });
    expect(await foto(s)).toEqual(antes);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it.each([
    ['apagado', undefined, { efectivo: 500, tarjeta: 500, mixta: 500 }],
    ['encendido', 'true', { efectivo: 450, tarjeta: 500, mixta: 500 }],
  ])(
    'precio por forma de pago %s: el ensayo dice lo mismo que cobra la orden',
    async (_n, valor, esperado) => {
      if (valor) process.env.PRICE_BY_METHOD_ENABLED = valor;
      else delete process.env.PRICE_BY_METHOD_ENABLED;
      const s = await seed();
      for (const forma of ['efectivo', 'tarjeta', 'mixta'] as const) {
        const data = venta(s, [await hold(s)], forma, [100, esperado[forma] - 100]);
        const r = await ensayar(s, data);
        expect([forma, r.total]).toEqual([forma, esperado[forma]]);
        await cobrar(s, { ...data, totalEnsayado: r.total });
        expect([forma, await totalDeOrden(s)]).toEqual([forma, esperado[forma]]);
      }
    }
  );

  it.each([
    ['apagado', undefined, { efectivo: 500, tarjeta: 520, mixta: 500 }],
    ['encendido', 'true', { efectivo: 450, tarjeta: 520, mixta: 520 }],
  ])(
    'cargo solo de tarjeta con el interruptor %s: ensayo y orden coinciden',
    async (_n, valor, esperado) => {
      if (valor) process.env.PRICE_BY_METHOD_ENABLED = valor;
      else delete process.env.PRICE_BY_METHOD_ENABLED;
      const s = await seed();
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
      for (const forma of ['efectivo', 'tarjeta', 'mixta'] as const) {
        const data = venta(s, [await hold(s)], forma, [100, esperado[forma] - 100]);
        const r = await ensayar(s, data);
        expect([forma, r.total]).toEqual([forma, esperado[forma]]);
        await cobrar(s, { ...data, totalEnsayado: r.total });
        expect([forma, await totalDeOrden(s)]).toEqual([forma, esperado[forma]]);
      }
    }
  );

  it('con precios por forma de pago trae el total de cada una y lo que se ahorra, como calculate-cart', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const tarjeta = venta(s, [await hold(s)], 'tarjeta');
    const r = await ensayar(s, tarjeta);
    expect(r).toMatchObject({
      total: 500,
      methodTotals: { CARD: '500.00', CASH: '450.00' },
      methodSavings: { CASH: '50.00' },
    });
    // Pida la forma que pida, los mismos dos totales, y la orden cobra el suyo.
    const efectivo = venta(s, tarjeta.holdIds, 'efectivo');
    const enEfectivo = await ensayar(s, efectivo);
    expect(enEfectivo.methodTotals).toEqual(r.methodTotals);
    expect(enEfectivo.methodSavings).toEqual(r.methodSavings);
    await cobrar(s, { ...efectivo, totalEnsayado: 450 });
    expect(await totalDeOrden(s)).toBe(450);

    delete process.env.PRICE_BY_METHOD_ENABLED;
    const t = await seed();
    const sinPrecios = await ensayar(t, venta(t, [await hold(t)], 'efectivo'));
    expect(sinPrecios).not.toHaveProperty('methodTotals');
    expect(sinPrecios).not.toHaveProperty('methodSavings');
  });

  it('en la caja manda la foto del apartado: sube el precio y el ensayo y el cobro siguen con lo que se vio', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const efectivo = venta(s, await apartarConFoto(s, 2), 'efectivo');
    await subir(s, '600.00');
    const r = await ensayar(s, efectivo);
    expect(r).toMatchObject({
      total: 900,
      methodTotals: { CARD: '1000.00', CASH: '900.00' },
      methodSavings: { CASH: '100.00' },
    });
    await cobrar(s, { ...efectivo, totalEnsayado: r.total });
    expect(await totalDeOrden(s)).toBe(900);
  });

  it('cualquier otro número, arriba o abajo, es 409: ni se enciende el tope ni se crea nada', async () => {
    const s = await seed();
    const data = venta(s, await apartarConFoto(s), 'tarjeta');
    await subir(s, '600.00');
    expect((await ensayar(s, data)).total).toBe(500);
    const antes = await foto(s);
    for (const otro of [499.99, 500.01, 600, 0, -500]) {
      await expect(cobrar(s, { ...data, totalEnsayado: otro })).rejects.toMatchObject({
        response: { code: 'ORDER_TOTAL_CHANGED', expectedTotal: otro, total: 500 },
      });
    }
    expect(await foto(s)).toEqual(antes);
    await cobrar(s, { ...data, totalEnsayado: 500 });
    expect(await totalDeOrden(s)).toBe(500);
  });

  it('mixto: las partes que no suman se dicen antes de tocar la terminal', async () => {
    const s = await seed();
    const ids = [await hold(s)];
    expect(await ensayar(s, venta(s, ids, 'mixta', [100, 400]))).toMatchObject({
      total: 500,
      partsSum: 500,
      partsMatch: true,
      cashDue: 100,
    });
    expect(await ensayar(s, venta(s, ids, 'mixta', [100, 300]))).toMatchObject({
      partsSum: 400,
      partsMatch: false,
      cashDue: 200,
    });
  });

  it('devuelve lo que se cobrará: la cotización guardada del apartado es el tope', async () => {
    const s = await seed();
    const data = venta(s, [await hold(s, { subtotal: '480.00', total: '480.00' })], 'tarjeta');
    const r = await ensayar(s, data);
    expect(r.total).toBe(480);
    await cobrar(s, { ...data, totalEnsayado: 480 });
    expect(await totalDeOrden(s)).toBe(480);
  });

  it.each([
    ['subió', '600.00', 600],
    ['bajó', '400.00', 400],
  ])(
    'si el precio %s entre el ensayo y el cobro: con totalEnsayado no se vende y no se crea nada; sin él, como hoy',
    async (_n, nuevo, hoy) => {
      const s = await seed();
      const data = venta(s, [await hold(s)], 'tarjeta');
      const r = await ensayar(s, data);
      expect(r.total).toBe(500);
      await prisma.offer.update({ where: { id: s.offer.id }, data: { basePrice: nuevo } });
      const antes = await foto(s);
      await expect(cobrar(s, { ...data, totalEnsayado: r.total })).rejects.toMatchObject({
        response: { code: 'ORDER_TOTAL_CHANGED', expectedTotal: 500, total: hoy },
      });
      expect(await foto(s)).toEqual(antes);
      // La app de antes manda solo `expectedTotal` (o nada): si subió, 409 como siempre; si bajó, se cobra lo menor.
      if (hoy < 500) {
        await cobrar(s, { ...data, expectedTotal: 500 } as never);
        expect(await totalDeOrden(s)).toBe(hoy);
      } else {
        await cobrar(s, data);
        expect(await totalDeOrden(s)).toBe(hoy);
      }
    }
  );

  it('pide apartados propios, turno abierto y nada de cortesías', async () => {
    const s = await seed();
    const otro = await seed();
    const data = venta(s, [await hold(s)], 'efectivo');
    await expect(ensayar(s, { ...data, holdIds: [] })).rejects.toMatchObject({
      response: { code: 'HOLDS_REQUIRED' },
    });
    await expect(ensayar(s, { ...data, holdIds: [await hold(otro)] })).rejects.toBeTruthy();
    // El apartado de otra organización es como si no existiera (404, no 403).
    await expect(ensayar(s, { ...data, holdIds: [await hold(otro)] })).rejects.toMatchObject({
      status: 404,
      response: { code: 'HOLD_NOT_FOUND' },
    });
    await expect(ensayar(s, { ...data, paymentMethod: 'COMP' as never })).rejects.toThrow(
      'cortesías'
    );
    await expect(
      services().caja.ensayarCobro(s.terminal.id, s.turno.id, data, s.org.id, 'caja-2')
    ).rejects.toThrow('otro cajero');
    // Terminal de otra organización: 400 como «no existe» (las apps 1.1.0 solo olvidan la terminal con 400).
    await expect(
      services().caja.ensayarCobro(s.terminal.id, s.turno.id, data, otro.org.id, 'caja-1')
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(ensayar(s, { ...data, eventId: otro.event.id })).rejects.toBeInstanceOf(
      NotFoundException
    );
    // Con `code`: así la caja no los confunde con un servidor que todavía no tiene la ruta.
    await expect(
      services().caja.ensayarCobro(s.terminal.id, s.turno.id, data, otro.org.id, 'caja-1')
    ).rejects.toMatchObject({ response: { code: 'TERMINAL_NOT_FOUND' } });
    await expect(ensayar(s, { ...data, eventId: otro.event.id })).rejects.toMatchObject({
      response: { code: 'FUNCION_NOT_FOUND' },
    });
    await prisma.posCashierSession.update({
      where: { id: s.turno.id },
      data: { status: 'CLOSED' },
    });
    await expect(ensayar(s, data)).rejects.toThrow('turno está cerrado');
  });

  it('la app ensaya el mixto antes de repartir (`mixed: true`, sin partes) y la orden cobra eso', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const marcada = { ...venta(s, [await hold(s)], 'efectivo'), mixed: true };
    const r = await ensayar(s, marcada);
    expect(r).toMatchObject({
      total: 500,
      pricedAs: 'CARD',
      partsSum: null,
      partsMatch: true,
      cashDue: 0,
    });
    await cobrar(s, {
      ...marcada,
      paymentParts: [
        { method: 'CASH' as const, amount: 100 },
        { method: 'CARD' as const, amount: 400 },
      ],
      totalEnsayado: r.total,
    });
    expect(await totalDeOrden(s)).toBe(500);
  });

  it('un mixto sin repartir solo se ensaya: en línea no crea nada y sin red se toma como efectivo', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const marcada = { ...venta(s, [await hold(s)], 'efectivo'), mixed: true };
    const antes = await foto(s);
    await expect(cobrar(s, marcada)).rejects.toMatchObject({
      status: 400,
      response: { code: 'PAYMENT_PARTS_REQUIRED' },
    });
    // Y con las dos partes en $0 es lo mismo: no queda ninguna.
    const enCero = [
      { method: 'CASH' as const, amount: 0 },
      { method: 'CARD' as const, amount: 0 },
    ];
    await expect(cobrar(s, { ...marcada, paymentParts: enCero })).rejects.toMatchObject({
      status: 400,
      response: { code: 'PAYMENT_PARTS_REQUIRED' },
    });
    expect(await foto(s)).toEqual(antes);
    // La cola sin red no se rechaza: ese dinero ya se cobró.
    await boletosLibres(s, 1);
    const r = await services({ inventory: inventarioDePrueba() }).caja.syncOfflineTransactions(
      s.terminal.id,
      [
        {
          sessionId: s.turno.id,
          clientSaleId: `${RUN}-sinred-mixto`,
          checkoutData: {
            eventId: s.event.id,
            offerId: s.offer.id,
            quantity: 1,
            paymentMethod: 'CASH',
            mixed: true,
          },
        },
      ],
      s.org.id,
      'caja-1'
    );
    expect(r).toMatchObject({ synced: 1, failed: 0 });
    const orden = await prisma.order.findFirstOrThrow({ where: { organizationId: s.org.id } });
    expect([Number(orden.totalAmount), orden.paymentMethod]).toEqual([450, 'CASH']);
    expect((orden.posOps as { mixed?: boolean }).mixed).toBeFalsy();
  });

  it('dos partes de la misma forma no son un mixto', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const data = {
      ...venta(s, [await hold(s)], 'efectivo'),
      mixed: true,
      paymentParts: [
        { method: 'CASH' as const, amount: 100 },
        { method: 'CASH' as const, amount: 350 },
      ],
    };
    const r = await ensayar(s, data);
    expect(r).toMatchObject({
      total: 450,
      pricedAs: 'CASH',
      partsSum: 450,
      partsMatch: true,
      cashDue: 450,
    });
    await cobrar(s, { ...data, totalEnsayado: r.total });
    const orden = await prisma.order.findFirstOrThrow({ where: { organizationId: s.org.id } });
    expect([Number(orden.totalAmount), orden.paymentMethod]).toEqual([450, 'CASH']);
    expect(orden.posOps).toMatchObject({ paymentParts: [{ method: 'CASH', amount: 450 }] });
    expect((orden.posOps as { mixed?: boolean }).mixed).toBeFalsy();
  });

  it.each([
    ['todo con tarjeta', [0, 500] as [number, number], 500, 'CARD'],
    ['todo en efectivo', [450, 0] as [number, number], 450, 'CASH'],
  ])(
    'una parte en $0 ya no es mixto (%s): se cotiza y se cobra con la forma real',
    async (_n, partes, total, forma) => {
      process.env.PRICE_BY_METHOD_ENABLED = 'true';
      const s = await seed();
      // La app que reintenta tras perder la respuesta puede traer la marca y la parte en cero: mandan las partes.
      const data = { ...venta(s, [await hold(s)], 'mixta', partes), mixed: true };
      const r = await ensayar(s, data);
      expect(r).toMatchObject({ total, pricedAs: forma, partsMatch: true });
      await cobrar(s, { ...data, totalEnsayado: r.total });
      const orden = await prisma.order.findFirstOrThrow({ where: { organizationId: s.org.id } });
      expect([Number(orden.totalAmount), orden.paymentMethod]).toEqual([total, forma]);
    }
  );

  it('con código de promoción y tipo de comprador, ensayo y cobro coinciden en cada forma', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const codigo = `DIEZ-${s.slug}`.toUpperCase();
    await prisma.promotion.create({
      data: {
        code: codigo,
        organizationId: s.org.id,
        name: 'Diez',
        type: 'PERCENTAGE',
        value: '10',
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 86_400_000),
      },
    });
    const nino = await prisma.eventBuyerType.create({
      data: { eventId: s.event.id, name: 'Niño', discountPercent: 50 },
    });
    for (const [forma, total] of [
      ['efectivo', 607.5],
      ['tarjeta', 675],
    ] as const) {
      const data = {
        ...venta(s, [await hold(s), await hold(s)], forma),
        discountCode: codigo,
        buyerTypes: [{ buyerTypeId: nino.id, quantity: 1 }],
      };
      const r = await ensayar(s, data);
      expect([forma, r.total]).toEqual([forma, total]);
      expect(r.methodTotals).toEqual({ CARD: '675.00', CASH: '607.50' });
      await cobrar(s, { ...data, totalEnsayado: r.total });
      expect([forma, await totalDeOrden(s)]).toEqual([forma, total]);
    }
  });

  it('con lealtad el ensayo no escribe la promoción y dice lo que cobra la orden', async () => {
    const s = await seed();
    await prisma.event.update({
      where: { id: s.event.id },
      data: {
        metadata: {
          campaigns: [
            {
              id: `lealtad-${s.slug}`,
              type: 'loyalty',
              status: 'ACTIVE',
              name: 'Lealtad',
              discountType: 'percentage',
              discountValue: 10,
              startsAt: new Date(Date.now() - 86_400_000).toISOString(),
              endsAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
          ],
        },
      },
    });
    const real = () => services({ campaigns: new CampaignExecutionService(prisma as never) }).caja;
    const data = venta(s, [await hold(s)], 'tarjeta');
    const antes = await foto(s);
    const r = await real().ensayarCobro(s.terminal.id, s.turno.id, data, s.org.id, 'caja-1');
    expect(r).toMatchObject({ total: 450, discount: 50 });
    expect(await foto(s)).toEqual(antes);
    await real().quickCheckout(
      s.terminal.id,
      s.turno.id,
      { ...data, clientSaleId: `${RUN}-lealtad`, totalEnsayado: r.total },
      s.org.id,
      { actorId: 'caja-1' }
    );
    expect(await totalDeOrden(s)).toBe(450);
  });

  it('quitan el descuento en efectivo después de apartar: el ensayo sigue enseñando los dos totales', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    const data = venta(s, await apartarConFoto(s), 'efectivo');
    await prisma.event.update({ where: { id: s.event.id }, data: { cashPercentOff: null } });
    const r = await ensayar(s, data);
    expect(r).toMatchObject({
      total: 450,
      methodTotals: { CARD: '500.00', CASH: '450.00' },
      methodSavings: { CASH: '50.00' },
    });
    await cobrar(s, { ...data, totalEnsayado: r.total });
    expect(await totalDeOrden(s)).toBe(450);
  });

  it('un `totalEnsayado` vacío cuenta como ausente, no como $0', async () => {
    const s = await seed();
    const data = venta(s, [await hold(s)], 'tarjeta');
    await cobrar(s, { ...data, totalEnsayado: '' as never });
    expect(await totalDeOrden(s)).toBe(500);
  });

  it('un `totalEnsayado` que no es un número es 400: no se ignora ni se vende', async () => {
    const s = await seed();
    const data = venta(s, [await hold(s)], 'tarjeta');
    const antes = await foto(s);
    for (const raro of ['abc', 'NaN', '0x10', '1e2', true, {}]) {
      await expect(cobrar(s, { ...data, totalEnsayado: raro as never })).rejects.toMatchObject({
        status: 400,
        response: { code: 'INVALID_BODY' },
      });
    }
    expect(await foto(s)).toEqual(antes);
  });

  it('la venta sin red decide forma de pago y partes como main, no como el ensayo', async () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const s = await seed();
    await boletosLibres(s, 2);
    const encolada = (
      clave: string,
      paymentParts: { method: 'CASH' | 'CARD'; amount: number }[]
    ) => ({
      sessionId: s.turno.id,
      clientSaleId: `${RUN}-${clave}`,
      checkoutData: {
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity: 1,
        paymentMethod: 'CASH' as const,
        paymentParts,
      },
    });
    const r = await services({ inventory: inventarioDePrueba() }).caja.syncOfflineTransactions(
      s.terminal.id,
      [
        // La caja web encola el mixto como efectivo (venta/page.tsx), aunque todo haya ido con tarjeta.
        encolada('cero-efectivo', [
          { method: 'CASH', amount: 0 },
          { method: 'CARD', amount: 500 },
        ]),
        encolada('dos-efectivo', [
          { method: 'CASH', amount: 100 },
          { method: 'CASH', amount: 350 },
        ]),
      ],
      s.org.id,
      'caja-1'
    );
    expect(r).toMatchObject({ synced: 2, failed: 0 });
    const guardada = async (clave: string) => {
      const o = await prisma.order.findFirstOrThrow({
        where: { organizationId: s.org.id, clientSaleId: `${RUN}-${clave}` },
      });
      const pos = o.posOps as Record<string, unknown>;
      return {
        paymentMethod: o.paymentMethod,
        total: Number(o.totalAmount),
        cashPart: pos.cashPart,
        cardPart: pos.cardPart,
        paymentParts: pos.paymentParts,
        mixed: pos.mixed,
      };
    };
    // Lo que guarda main (a2c28d94) con esta misma cola, medido corriendo esta prueba contra su servicio.
    expect(await guardada('cero-efectivo')).toEqual({
      paymentMethod: 'CASH',
      total: 450,
      cashPart: 0,
      cardPart: 450,
      paymentParts: [{ method: 'CARD', amount: 450 }],
      mixed: undefined,
    });
    expect(await guardada('dos-efectivo')).toEqual({
      paymentMethod: 'CASH',
      total: 500,
      cashPart: 500,
      cardPart: 0,
      paymentParts: [{ method: 'CASH', amount: 500 }],
      mixed: true,
    });
  });

  it('la venta sin red queda como hoy (pendiente parche 5): no compara con el ensayo', async () => {
    const s = await seed();
    await boletosLibres(s, 3);
    await subir(s, '600.00');
    const encolada = (clave: string, extra: Record<string, number>) => ({
      sessionId: s.turno.id,
      clientSaleId: `${RUN}-${clave}`,
      checkoutData: {
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity: 1,
        paymentMethod: 'CASH' as const,
        ...extra,
      },
    });
    const r = await services({ inventory: inventarioDePrueba() }).caja.syncOfflineTransactions(
      s.terminal.id,
      [
        encolada('sinred', { totalEnsayado: 500 }),
        // La caja web manda `expectedTotal`: si hoy sale lo mismo o menos, se registra con el precio de hoy.
        encolada('sinred-web', { expectedTotal: 700 }),
        // Si hoy sale MÁS, main ya contestaba 409 y la deja para que el cajero confirme: igual hasta el parche 5.
        encolada('sinred-sube', { expectedTotal: 500 }),
      ],
      s.org.id,
      'caja-1'
    );
    expect(r).toMatchObject({
      synced: 2,
      failed: 1,
      failures: [{ clientSaleId: `${RUN}-sinred-sube`, status: 409, code: 'ORDER_TOTAL_CHANGED' }],
    });
    const ordenes = await prisma.order.findMany({ where: { organizationId: s.org.id } });
    expect(ordenes.map((o) => Number(o.totalAmount))).toEqual([600, 600]);
  });
});
