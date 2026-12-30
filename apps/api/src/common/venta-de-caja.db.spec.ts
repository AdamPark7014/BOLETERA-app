import { Prisma, PrismaClient, SalesChannel } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from './audit.service';
import { PaymentService } from '../modules/payment/payment.service';
import { ReadCacheService } from './read-cache.service';
import { ChargeRulesService } from './charges/charge-rules.service';
import { AdminService } from '../modules/admin/admin.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { OrdersService } from '../modules/orders/orders.service';
import { PricingService } from '../modules/pricing/pricing.service';
import { TaquillaPosService } from '../modules/taquilla-pos/taquilla-pos.service';
import { VentaDeCajaService } from '../modules/taquilla-pos/venta-de-caja.service';
import { estadoDe, leerVenta } from './venta-de-caja';
import { CIERRE_CON_PENDIENTES, VENTA_PENDIENTE } from '../modules/taquilla-pos/pendientes';
import { settlementRefundWhere, SETTLEMENT_ORDERS } from './sales';

/**
 * La verdad de cada venta de caja vive en el servidor (26-12-2026): anotar, registrar, revisar y devolver comparten un
 * candado; ANULADA, POR_DEVOLVER y DEVUELTA nunca vuelven a registrarse; lo cobrado sin boletos se ve en «por devolver».
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);
jest.setTimeout(60_000);

const TAG = 'posventa';
const RUN = Date.now().toString(36);
const PIN = '4321';
const MOTIVO = 'Se devolvió en la terminal';

suite('Venta de caja en el servidor · contra Postgres', () => {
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
      const terminals = await prisma.posTerminal.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.posDevolucion.deleteMany({ where: { organizationId: id } });
      await prisma.posVenta.deleteMany({ where: { organizationId: id } });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.refund.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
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

  /** Zona general de $500 con `libres` boletos, una terminal, un turno de `caja-1` y el PIN del gerente. */
  async function seed(libres = 3) {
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
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '500.00',
        totalQuantity: libres,
        remainingQuantity: libres,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 20 * 86_400_000),
      },
    });
    for (let i = 0; i < libres; i += 1) {
      await prisma.ticket.create({
        data: { code: `${slug}-b${i}`, eventId: event.id, offerId: offer.id },
      });
    }
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: 'caja-1' },
    });
    await services().caja.setManagerPin(org.id, PIN);
    return { org, event, offer, slug, terminal, turno };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  function services(con: { campaigns?: unknown } = {}) {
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
    const inventory = inventarioDePrueba();
    const caja = new TaquillaPosService(prisma as never, inventory as never, orders);
    const ventas = new VentaDeCajaService(prisma as never, caja);
    return { caja, ventas, inventory };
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

  const yo = { userId: 'caja-1', actorId: 'caja-1', role: 'TAQUILLA' };
  const otro = { userId: 'caja-2', actorId: 'caja-2', role: 'TAQUILLA' };
  const clave = () => `${RUN}-v${(seq += 1)}`;

  async function apartar(s: Seed, cuantos = 1) {
    const { holds } = await services().inventory.createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity: cuantos,
      sessionId: s.turno.id,
      channel: SalesChannel.TAQUILLA,
      cashierId: 'caja-1',
    });
    return holds.map((h) => h.id);
  }

  const venta = (s: Seed, clientSaleId: string, holdIds?: string[]) => ({
    eventId: s.event.id,
    offerId: s.offer.id,
    quantity: holdIds?.length ?? 1,
    holdIds,
    paymentMethod: 'CARD' as const,
    clientSaleId,
    buyerEmail: `ana-${RUN}-${(seq += 1)}@${TAG}.test`,
  });

  const cobrar = (
    s: Seed,
    data: ReturnType<typeof venta> & { expectedTotal?: number },
    actorId = 'caja-1'
  ) => services().caja.quickCheckout(s.terminal.id, s.turno.id, data, s.org.id, { actorId });

  /** Como la manda la caja que registra lo que devuelve; sin esto es la petición de la 1.1.0. */
  const registra = <T extends object>(data: T) => ({ ...data, registraDevoluciones: true });

  const anotar = (s: Seed, id: string, extra: Record<string, unknown> = {}, quien = yo) =>
    services().ventas.anotar(
      id,
      { terminalId: s.terminal.id, sessionId: s.turno.id, monto: 500, forma: 'CARD', ...extra },
      s.org.id,
      quien
    );

  // Por omisión una devolución nueva y a la tarjeta (no sale del cajón).
  const devolver = (s: Seed, id: string, extra: Record<string, unknown> = {}, quien = yo) =>
    services().ventas.devolver(
      id,
      { terminalId: s.terminal.id, devolucionId: `dev-${clave()}`, delCajon: false, ...extra },
      s.org.id,
      quien
    );

  const revisar = (s: Seed, id: string, cardToRefund = 500) =>
    services().caja.reviewSale(
      { terminalId: s.terminal.id, clientSaleId: id, managerPin: PIN, cardToRefund },
      s.org.id,
      'gerente-1'
    );

  /** La fila tal cual, con el estado que se calcula hoy y el motivo de su última devolución. */
  const fila = async (s: Seed, id: string) => {
    const leida = await leerVenta(prisma, s.org.id, id);
    if (!leida.venta) return null;
    const ultima = leida.devoluciones[leida.devoluciones.length - 1];
    return { ...leida.venta, estado: estadoDe(leida), devolucionMotivo: ultima?.motivo ?? null };
  };

  const pagosDe = () =>
    new PaymentService(
      prisma as never,
      { enqueueRefundNotification: jest.fn(async () => undefined) } as never,
      { awardLoyaltyForPaidOrder: jest.fn(async () => undefined) } as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );

  /** El cobro llega tarde y ya no puede emitir: lo asienta el mismo camino que el aviso del banco. */
  const cobroTardio = (orderId: string, clientSaleId: string, monto: number) =>
    (
      pagosDe() as unknown as {
        markOrderPendingRefund: (
          id: string,
          externo: string,
          error: unknown,
          cobro: unknown
        ) => Promise<void>;
      }
    ).markOrderPendingRefund(
      orderId,
      `tarde-${clientSaleId}`,
      { action: 'payment.late_settlement', message: 'tarde', metadata: {} },
      { amount: monto, currency: 'MXN', gateway: 'BANORTE' }
    );

  const resumen = (s: Seed, sessionId = s.turno.id) =>
    services().caja.getSessionSummary(sessionId, s.org.id);

  const ordenes = (s: Seed, id: string) =>
    prisma.order.count({ where: { organizationId: s.org.id, clientSaleId: id } });

  const porDevolver = (s: Seed) =>
    AdminService.prototype.porDevolver.call({ prisma } as never, s.org.id);

  const cerrarTurno = (s: Seed) =>
    prisma.posCashierSession.update({
      where: { id: s.turno.id },
      data: { status: 'CLOSED', endedAt: new Date() },
    });

  const rechazo = (status: number, code: string) => ({ status, response: { code } });

  /** El cobro asentado de una orden, como lo deja el aviso del banco. */
  const cobroDe = (clientSaleId: string, monto: number, gateway: string, method: string) =>
    prisma.payment.create({
      data: {
        gateway: gateway as never,
        externalId: `pago-${clientSaleId}`,
        status: 'COMPLETED',
        amount: monto,
        currency: 'MXN',
        method: method as never,
        processedAt: new Date(),
      },
    });

  type ComoOrden = {
    status?: string;
    pago?: boolean;
    method?: 'CARD' | 'CASH';
    gateway?: string;
    /** La cobró una caja que no registra lo que devuelve (1.1.0 o la web sin el interruptor). */
    vieja?: boolean;
    /** Cobrada antes de esta versión o fuera de la caja: sin la marca. */
    sinMarca?: boolean;
  };

  /**
   * Una venta de `caja-1` que se cobró y quedó sin boletos: orden con su cajero, su caja y su turno, por defecto por
   * devolver y con su pago asentado.
   */
  async function ordenPorDevolver(s: Seed, clientSaleId: string, monto = 500, como: ComoOrden = {}) {
    const method = como.method ?? 'CARD';
    const pago =
      como.pago === false
        ? null
        : await cobroDe(clientSaleId, monto, como.gateway ?? 'BANORTE', method);
    const comprador = await prisma.user.create({
      data: {
        email: `c-${clientSaleId}@${TAG}.test`,
        organizationId: s.org.id,
        password: 'x',
        firstName: 'Ana',
        lastName: 'Compra',
      },
    });
    return prisma.order.create({
      data: {
        userId: comprador.id,
        buyerName: 'Ana Compra',
        commissionAmount: 0,
        publicId: `P-${clientSaleId}`,
        organizationId: s.org.id,
        eventId: s.event.id,
        status: (como.status ?? 'PENDING_REFUND') as never,
        buyerEmail: `x-${RUN}@${TAG}.test`,
        subtotal: monto,
        fees: 0,
        taxAmount: 0,
        totalAmount: monto,
        currency: 'MXN',
        channel: SalesChannel.TAQUILLA,
        clientSaleId,
        cashierId: 'caja-1',
        paymentMethod: method,
        posOps: {
          clientSaleId,
          terminalId: s.terminal.id,
          sessionId: s.turno.id,
          ...(como.sinMarca ? {} : { cobroDeCaja: true }),
          ...(como.vieja ? {} : { registraDevoluciones: true }),
        },
        ...(pago ? { paymentId: pago.id } : {}),
        expiresAt: new Date(),
      },
    });
  }

  /** Pone a dos en fila para el candado de la orden, en ese orden, y los suelta. */
  async function enFilaDeOrden(
    orderId: string,
    primera: () => Promise<unknown>,
    segunda: () => Promise<unknown>
  ) {
    const esperando = async (n: number) => {
      for (let i = 0; i < 600; i += 1) {
        const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'
             AND (query LIKE '%FROM "Order"%FOR UPDATE%' OR query LIKE '%pg_advisory_xact_lock(hashtext(%')`;
        if (f!.n >= n) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('nadie quedó esperando el candado de la orden');
    };
    const acaba = (p: Promise<unknown>) => Promise.allSettled([p]).then(([r]) => r!);
    let a!: Promise<PromiseSettledResult<unknown>>;
    let b!: Promise<PromiseSettledResult<unknown>>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
        a = acaba(primera());
        await esperando(1);
        b = acaba(segunda());
        await esperando(2);
      },
      { timeout: 30_000 }
    );
    return [await a, await b] as const;
  }

  const cerrada = async (orderId: string) =>
    prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { status: true, refundedAt: true, refunds: { select: { status: true, amount: true } } },
    });

  it('anular y luego cobrar: 409 y ninguna orden, con o sin anotar antes', async () => {
    const s = await seed();
    for (const anotada of [false, true]) {
      const id = clave();
      if (anotada) await anotar(s, id);
      const r = await revisar(s, id);
      expect(r).toMatchObject({ decision: 'RELEASE', venta: { estado: 'ANULADA', monto: 500 } });
      await expect(cobrar(s, registra(venta(s, id)))).rejects.toMatchObject(
        rechazo(409, 'VENTA_ANULADA')
      );
      expect(await ordenes(s, id)).toBe(0);
    }
    // Lo que el cobro rechazado apartó por su cuenta no se queda tomado.
    expect(
      await prisma.seatHold.count({ where: { eventId: s.event.id, status: 'ACTIVE' } })
    ).toBe(0);
  });

  /** Pone a dos en fila para el candado de la venta, en ese orden, y los suelta. */
  async function enFila<A, B>(
    s: Seed,
    id: string,
    primera: () => Promise<A>,
    segunda: () => Promise<B>
  ) {
    const esperando = async (n: number) => {
      for (let i = 0; i < 600; i += 1) {
        const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'
             AND query LIKE '%pg_advisory_xact_lock(hashtext(%'`;
        if (f!.n >= n) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('nadie quedó esperando el candado de la venta');
    };
    const acaba = <T>(p: Promise<T>): Promise<PromiseSettledResult<T>> =>
      Promise.allSettled([p]).then(([r]) => r!);
    let a!: Promise<PromiseSettledResult<A>>;
    let b!: Promise<PromiseSettledResult<B>>;
    const llave = `venta-sin-red:${s.org.id}:${id}`;
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${llave}))`;
        a = acaba(primera());
        await esperando(1);
        b = acaba(segunda());
        await esperando(2);
      },
      { timeout: 30_000 }
    );
    return [await a, await b] as const;
  }

  it('cobro en vuelo y revisión a la vez: llega primero la revisión → anulada y sin orden', async () => {
    const s = await seed();
    const id = clave();
    const holds = await apartar(s);
    const [revision, cobro] = await enFila(
      s,
      id,
      () => revisar(s, id),
      () => cobrar(s, registra(venta(s, id, holds)))
    );
    expect(revision).toMatchObject({ status: 'fulfilled', value: { decision: 'RELEASE' } });
    expect(cobro).toMatchObject({ status: 'rejected', reason: rechazo(409, 'VENTA_ANULADA') });
    expect(await ordenes(s, id)).toBe(0);
    expect(await fila(s, id)).toMatchObject({ estado: 'ANULADA' });
  });

  it('cobro en vuelo y revisión a la vez: llega primero el cobro → no se libera y queda registrada', async () => {
    const s = await seed();
    const id = clave();
    const holds = await apartar(s);
    const [cobro, revision] = await enFila(
      s,
      id,
      () => cobrar(s, venta(s, id, holds)),
      () => revisar(s, id)
    );
    expect(cobro.status).toBe('fulfilled');
    expect(revision.status).toBe('fulfilled');
    expect((revision as PromiseFulfilledResult<{ decision: string }>).value.decision).not.toBe(
      'RELEASE'
    );
    expect(await ordenes(s, id)).toBe(1);
    expect(await fila(s, id)).toMatchObject({ estado: 'REGISTRADA' });
  });

  it('anotar y cobrar: queda registrada con el total de la orden; repetir anotar solo completa la referencia', async () => {
    const s = await seed();
    const id = clave();
    const holds = await apartar(s);
    expect(await anotar(s, id, { holdIds: holds, monto: 499 })).toMatchObject({
      estado: 'SIN_REGISTRAR',
      monto: 499,
      referencia: null,
      moneda: 'MXN',
    });
    expect(await anotar(s, id, { monto: 1, referencia: 'AUT-1' })).toMatchObject({
      monto: 499,
      referencia: 'AUT-1',
    });
    expect(await anotar(s, id, { referencia: 'AUT-2' })).toMatchObject({ referencia: 'AUT-1' });
    await cobrar(s, venta(s, id, holds));
    expect(await fila(s, id)).toMatchObject({ estado: 'REGISTRADA', referencia: 'AUT-1' });
    const una = await services().ventas.ver(id, s.terminal.id, s.org.id);
    expect(una).toMatchObject({ estado: 'REGISTRADA', monto: 500 });
    expect(una.orderPublicId).toBeTruthy();
    // En la lista del turno va con su monto; con el corte a ciegas y el turno sin contar, sin él.
    const { ventas } = await services().ventas.lista(s.turno.id, s.org.id, yo);
    expect(ventas).toEqual([expect.objectContaining({ estado: 'REGISTRADA', monto: 500 })]);
    await prisma.organization.update({
      where: { id: s.org.id },
      data: { settings: { posBlindCount: true } },
    });
    const aCiegas = await services().ventas.lista(s.turno.id, s.org.id, yo);
    expect(aCiegas.ventas).toEqual([
      expect.objectContaining({ estado: 'REGISTRADA', monto: null }),
    ]);
    await expect(services().ventas.lista(s.turno.id, s.org.id, otro)).rejects.toMatchObject({
      status: 403,
    });
    await expect(devolver(s, id, { referencia: 'DEV-1' })).rejects.toMatchObject(
      rechazo(409, 'TRANSICION_INVALIDA')
    );
    // Repetir el cobro contesta la misma venta.
    await expect(cobrar(s, venta(s, id, holds))).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(await ordenes(s, id)).toBe(1);
  });

  it('devolver: tarjeta con referencia sin PIN; efectivo, sin referencia o de otro cajero piden PIN y motivo', async () => {
    const s = await seed();
    const tarjeta = clave();
    await anotar(s, tarjeta);
    await expect(devolver(s, tarjeta)).rejects.toMatchObject(rechazo(400, 'MOTIVO_REQUERIDO'));
    await expect(devolver(s, tarjeta, { motivo: MOTIVO })).rejects.toMatchObject(
      rechazo(403, 'PIN_REQUERIDO')
    );
    await expect(devolver(s, tarjeta, { referencia: 'DEV-9' }, otro)).rejects.toMatchObject(
      rechazo(400, 'MOTIVO_REQUERIDO')
    );
    await expect(
      devolver(s, tarjeta, { referencia: 'DEV-9', motivo: MOTIVO }, otro)
    ).rejects.toMatchObject(rechazo(403, 'PIN_REQUERIDO'));
    expect(await devolver(s, tarjeta, { referencia: 'DEV-9' })).toMatchObject({
      estado: 'DEVUELTA',
      devolucionReferencia: 'DEV-9',
    });
    // Repetirlo contesta la misma fila.
    expect(await devolver(s, tarjeta, { referencia: 'DEV-10' })).toMatchObject({
      devolucionReferencia: 'DEV-9',
    });

    const efectivo = clave();
    const nueva = { monto: 500, forma: 'CASH', sessionId: s.turno.id, referencia: 'X' };
    await expect(devolver(s, efectivo, { ...nueva, motivo: MOTIVO })).rejects.toMatchObject(
      rechazo(403, 'PIN_REQUERIDO')
    );
    await expect(
      devolver(s, efectivo, { ...nueva, motivo: MOTIVO, managerPin: '0000' })
    ).rejects.toMatchObject({ status: 403 });
    expect(await fila(s, efectivo)).toBeNull();
    expect(await devolver(s, efectivo, { ...nueva, motivo: MOTIVO, managerPin: PIN })).toMatchObject(
      { estado: 'DEVUELTA', monto: 500, devolucionMotivo: MOTIVO }
    );
  });

  it('DEVUELTA, ANULADA y POR_DEVOLVER nunca vuelven a registrarse', async () => {
    const s = await seed(6);
    const devuelta = clave();
    await anotar(s, devuelta);
    await devolver(s, devuelta, { referencia: 'DEV-1' });
    await expect(cobrar(s, registra(venta(s, devuelta)))).rejects.toMatchObject(
      rechazo(409, 'VENTA_DEVUELTA')
    );
    expect(await anotar(s, devuelta)).toMatchObject({ estado: 'DEVUELTA' });
    await revisar(s, devuelta);
    expect(await fila(s, devuelta)).toMatchObject({ estado: 'DEVUELTA' });

    const anulada = clave();
    await revisar(s, anulada);
    expect(await devolver(s, anulada, { referencia: 'DEV-2' })).toMatchObject({
      estado: 'DEVUELTA',
    });
    await expect(cobrar(s, registra(venta(s, anulada)))).rejects.toMatchObject(
      rechazo(409, 'VENTA_DEVUELTA')
    );

    // La cola sin red tampoco la sube.
    const subida = await services().caja.syncOfflineTransactions(
      s.terminal.id,
      [{ sessionId: s.turno.id, clientSaleId: devuelta, checkoutData: venta(s, devuelta) }],
      s.org.id,
      'caja-1'
    );
    expect(subida.failures).toEqual([
      expect.objectContaining({ clientSaleId: devuelta, code: 'SALE_ALREADY_RESOLVED' }),
    ]);
    for (const id of [devuelta, anulada]) expect(await ordenes(s, id)).toBe(0);
  });

  it('cobro rechazado en firme de una venta anotada: queda por devolver (turno cerrado, otro cajero, otro total)', async () => {
    const s = await seed(6);
    const total = clave();
    await anotar(s, total);
    await expect(cobrar(s, { ...venta(s, total), expectedTotal: 450 })).rejects.toMatchObject(
      rechazo(409, 'VENTA_POR_DEVOLVER')
    );
    const ajena = clave();
    await anotar(s, ajena);
    await expect(cobrar(s, venta(s, ajena), 'caja-2')).rejects.toMatchObject(
      rechazo(409, 'VENTA_POR_DEVOLVER')
    );
    const tarde = clave();
    await anotar(s, tarde);
    const sinAnotar = clave();
    await cerrarTurno(s);
    await expect(cobrar(s, venta(s, tarde))).rejects.toMatchObject(
      rechazo(409, 'VENTA_POR_DEVOLVER')
    );
    // Sin anotar, los errores son los de siempre y no nace ninguna fila.
    await expect(cobrar(s, venta(s, sinAnotar))).rejects.toMatchObject({ status: 400 });
    expect(await fila(s, sinAnotar)).toBeNull();
    for (const id of [total, ajena, tarde]) {
      expect(await fila(s, id)).toMatchObject({ estado: 'POR_DEVOLVER' });
      expect(await ordenes(s, id)).toBe(0);
    }
  });

  const vencer = (holdIds: string[]) =>
    prisma.seatHold.updateMany({
      where: { id: { in: holdIds } },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

  it('apartado vencido antes del límite: el servidor aparta los mismos lugares y registra', async () => {
    const s = await seed(1);
    const id = clave();
    const holds = await apartar(s);
    await anotar(s, id, { holdIds: holds });
    await vencer(holds);
    await expect(cobrar(s, venta(s, id, holds))).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(await fila(s, id)).toMatchObject({ estado: 'REGISTRADA' });
    expect(await ordenes(s, id)).toBe(1);
  });

  it('apartado vencido y el lugar ya es de otro, o pasado el límite: por devolver, nunca otros lugares', async () => {
    const s = await seed(1);
    const id = clave();
    const holds = await apartar(s);
    await anotar(s, id, { holdIds: holds });
    await vencer(holds);
    // Otra caja se queda con el único lugar.
    await services().inventory.createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity: 1,
      sessionId: 'otra-caja',
      channel: SalesChannel.TAQUILLA,
      cashierId: 'caja-2',
    });
    // Apartado por otro todavía puede volver: se queda sin registrar.
    await expect(cobrar(s, venta(s, id, holds))).rejects.toMatchObject({ status: 409 });
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR' });
    // Vendido ya no vuelve.
    await prisma.ticket.updateMany({ where: { eventId: s.event.id }, data: { status: 'SOLD' } });
    await expect(cobrar(s, venta(s, id, holds))).rejects.toMatchObject(
      rechazo(409, 'VENTA_POR_DEVOLVER')
    );
    expect(await ordenes(s, id)).toBe(0);

    const t = await seed(3);
    const vieja = clave();
    const suyos = await apartar(t);
    await anotar(t, vieja, { holdIds: suyos });
    await prisma.posVenta.updateMany({
      where: { organizationId: t.org.id, clientSaleId: vieja },
      data: { limiteRegistro: new Date(Date.now() - 1_000) },
    });
    await expect(cobrar(t, venta(t, vieja, suyos))).rejects.toMatchObject(
      rechazo(409, 'VENTA_POR_DEVOLVER')
    );
    expect(await ordenes(t, vieja)).toBe(0);
  });

  it('la cola sin red no da nada por perdido: sin lugar, la venta sigue sin registrar', async () => {
    const s = await seed(1);
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    await services().inventory.createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity: 1,
      sessionId: 'otra-caja',
      channel: SalesChannel.TAQUILLA,
      cashierId: 'caja-2',
    });
    const subida = await services().caja.syncOfflineTransactions(
      s.terminal.id,
      [
        {
          sessionId: s.turno.id,
          clientSaleId: id,
          checkoutData: { ...venta(s, id), paymentMethod: 'CASH' },
        },
      ],
      s.org.id,
      'caja-1'
    );
    expect(subida.failures).toHaveLength(1);
    expect(await ordenes(s, id)).toBe(0);
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR' });

    const t = await seed(3);
    const sinAnotar = clave();
    const otra = await services().caja.syncOfflineTransactions(
      t.terminal.id,
      [
        {
          sessionId: t.turno.id,
          clientSaleId: sinAnotar,
          checkoutData: { ...venta(t, sinAnotar), paymentMethod: 'CASH', expectedTotal: 450 },
        },
      ],
      t.org.id,
      'caja-1'
    );
    expect(otra.failures).toHaveLength(1);
    expect(await ordenes(t, sinAnotar)).toBe(0);
    const { ventas } = await services().ventas.lista(t.turno.id, t.org.id, yo);
    expect(ventas).toEqual([
      expect.objectContaining({
        clientSaleId: sinAnotar,
        estado: 'SIN_REGISTRAR',
        monto: 450,
        forma: 'CASH',
        moneda: 'MXN',
      }),
    ]);

    // La tarjeta cobró de más al subir: la orden se deshace y el dinero queda por devolver, no desaparece.
    const u = await seed(3);
    const demas = clave();
    const tercera = await services().caja.syncOfflineTransactions(
      u.terminal.id,
      [
        {
          sessionId: u.turno.id,
          clientSaleId: demas,
          checkoutData: {
            ...venta(u, demas),
            paymentMethod: 'CASH',
            paymentParts: [
              { method: 'CARD', amount: 10_000 },
              { method: 'CASH', amount: 1 },
            ],
          },
        },
      ],
      u.org.id,
      'caja-1'
    );
    expect(tercera.failures).toHaveLength(1);
    // Ya no hay cobro que cancelar: se debe todo lo que entró, la tarjeta y el efectivo.
    expect(await fila(u, demas)).toMatchObject({ estado: 'POR_DEVOLVER', forma: 'MIXED' });
    expect(await porDevolver(u)).toMatchObject({
      count: 1,
      amounts: [{ currency: 'MXN', amount: 10_001 }],
    });
  });

  it('otra organización no ve ni toca la fila', async () => {
    const s = await seed();
    const ajena = await seed();
    const id = clave();
    await anotar(s, id);
    const { ventas } = services();
    await expect(ventas.ver(id, s.terminal.id, ajena.org.id)).rejects.toMatchObject({
      status: 400,
    });
    await expect(ventas.ver(id, ajena.terminal.id, ajena.org.id)).rejects.toMatchObject(
      rechazo(404, 'VENTA_NO_ENCONTRADA')
    );
    await expect(
      ventas.devolver(
        id,
        { terminalId: s.terminal.id, devolucionId: 'ajena', referencia: 'D' },
        ajena.org.id,
        yo
      )
    ).rejects.toMatchObject({ status: 400 });
    await expect(ventas.lista(s.turno.id, ajena.org.id, yo)).rejects.toMatchObject({
      status: 404,
    });
    await expect(revisar(ajena, id)).resolves.toMatchObject({ decision: 'RELEASE' });
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR' });
  });

  it('por devolver: suma lo anulado y lo por devolver por moneda, sin lo devuelto ni dos veces lo mismo', async () => {
    const s = await seed();
    const pesos = clave();
    await anotar(s, pesos, { monto: 100.1 });
    await revisar(s, pesos);
    const dolares = clave();
    await anotar(s, dolares, { monto: 20, moneda: 'USD' });
    await revisar(s, dolares);
    const devuelta = clave();
    await anotar(s, devuelta, { monto: 999 });
    await devolver(s, devuelta, { referencia: 'DEV-1' });
    const sinRegistrar = clave();
    await anotar(s, sinRegistrar, { monto: 888 });
    // Una orden que ya espera devolución se cuenta por la orden, no otra vez por su fila.
    const conOrden = clave();
    await ordenPorDevolver(s, conOrden, 50);
    await anotar(s, conOrden, { monto: 50 });
    expect(await fila(s, conOrden)).toMatchObject({ estado: 'POR_DEVOLVER' });

    const r = await porDevolver(s);
    expect(r.count).toBe(3);
    expect([...r.amounts].sort((a, b) => a.currency.localeCompare(b.currency))).toEqual([
      { currency: 'MXN', amount: 150.1 },
      { currency: 'USD', amount: 20 },
    ]);
    expect(r.since).toBeTruthy();
  });

  it('devolver cierra la orden por devolver: no se devuelve dos veces y el reintento dice devuelta', async () => {
    const s = await seed();
    for (const anotada of [true, false]) {
      const id = clave();
      const orden = await ordenPorDevolver(s, id);
      if (anotada) await anotar(s, id);
      const nueva = anotada ? {} : { monto: 500, forma: 'CARD', sessionId: s.turno.id };
      expect(await devolver(s, id, { ...nueva, referencia: 'DEV-1' })).toMatchObject({
        estado: 'DEVUELTA',
      });
      await devolver(s, id, { ...nueva, referencia: 'DEV-2' });
      const o = await cerrada(orden.id);
      expect(o).toMatchObject({ status: 'CANCELLED', refunds: [{ status: 'COMPLETED' }] });
      expect(o.refundedAt).toBeTruthy();
      expect(Number(o.refunds[0]!.amount)).toBe(500);
      await expect(cobrar(s, registra(venta(s, id)))).rejects.toMatchObject(
        rechazo(409, 'VENTA_DEVUELTA')
      );
    }
    expect((await porDevolver(s)).count).toBe(0);

    const id = clave();
    const orden = await ordenPorDevolver(s, id);
    await services().caja.resolvePendingSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: id,
        managerPin: PIN,
        motivo: MOTIVO,
        sessionId: s.turno.id,
        total: 500,
        forma: 'CARD',
      },
      s.org.id,
      'caja-1'
    );
    expect(await cerrada(orden.id)).toMatchObject({ status: 'CANCELLED' });
    expect((await porDevolver(s)).count).toBe(0);
  });

  it('doble toque con el apartado vencido: una sola orden y nunca por devolver', async () => {
    const s = await seed(1);
    const id = clave();
    const holds = await apartar(s);
    await anotar(s, id, { holdIds: holds });
    await vencer(holds);
    const data = venta(s, id, holds);
    const r = await Promise.allSettled([cobrar(s, data), cobrar(s, data)]);
    expect(r.filter((x) => x.status === 'fulfilled').length).toBeGreaterThan(0);
    expect(await ordenes(s, id)).toBe(1);
    expect(await fila(s, id)).toMatchObject({ estado: 'REGISTRADA' });
  });

  it('devolver sin PIN solo en la misma caja, con su turno abierto y cajero conocido', async () => {
    const s = await seed();
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    const pide = (id: string, extra: Record<string, unknown> = {}) =>
      expect(
        devolver(s, id, { referencia: 'DEV-1', motivo: MOTIVO, ...extra })
      ).rejects.toMatchObject(rechazo(403, 'PIN_REQUERIDO'));

    const desdeOtra = clave();
    await anotar(s, desdeOtra);
    await pide(desdeOtra, { terminalId: otraCaja.id });

    const sinCajero = clave();
    await anotar(s, sinCajero);
    await prisma.posVenta.updateMany({
      where: { organizationId: s.org.id, clientSaleId: sinCajero },
      data: { cashierId: null },
    });
    await pide(sinCajero);

    const turnoCerrado = clave();
    await anotar(s, turnoCerrado);
    await cerrarTurno(s);
    await pide(turnoCerrado);
    expect(
      await devolver(s, turnoCerrado, { referencia: 'DEV-1', motivo: MOTIVO, managerPin: PIN })
    ).toMatchObject({ estado: 'DEVUELTA' });
  });

  it('la tarjeta cobró de más: la orden se deshace y la fila queda por devolver a la vez', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'MIXED' });
    await expect(
      cobrar(s, {
        ...venta(s, id),
        paymentMethod: 'CASH',
        registraDevoluciones: true,
        paymentParts: [
          { method: 'CARD', amount: 10_000 },
          { method: 'CASH', amount: 1 },
        ],
      } as never)
    ).rejects.toMatchObject(rechazo(409, 'VENTA_POR_DEVOLVER'));
    expect(await fila(s, id)).toMatchObject({ estado: 'POR_DEVOLVER', forma: 'MIXED' });
    expect(Number((await fila(s, id))!.monto)).toBe(10_001);
    expect(
      await prisma.order.findFirst({ where: { organizationId: s.org.id, clientSaleId: id } })
    ).toMatchObject({ status: 'CANCELLED' });
    expect(await porDevolver(s)).toMatchObject({
      count: 1,
      amounts: [{ currency: 'MXN', amount: 10_001 }],
    });
  });

  it('la tarjeta cobró de más en una caja que no registra: cancela en la terminal y no queda deuda', async () => {
    const s = await seed();
    const id = clave();
    const datos = {
      ...venta(s, id),
      paymentMethod: 'CASH',
      paymentParts: [
        { method: 'CARD', amount: 10_000 },
        { method: 'CASH', amount: 1 },
      ],
    };
    await expect(cobrar(s, datos as never)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('Cancela ese cobro en la terminal'),
    });
    expect(
      await prisma.order.findFirst({
        where: { organizationId: s.org.id, clientSaleId: id },
        select: { status: true, payment: { select: { status: true } } },
      })
    ).toMatchObject({ status: 'CANCELLED', payment: { status: 'CANCELLED' } });
    // La fila no se borra: queda cerrada, sin deuda y sin sumar al cajón.
    expect(await fila(s, id)).toMatchObject({
      estado: 'ANULADA',
      cerradaPor: 'SERVIDOR',
      sinCobro: true,
    });
    expect((await porDevolver(s)).count).toBe(0);
    expect(await resumen(s)).toMatchObject({ expectedCash: 0, devolucionesPorRegistrar: 0 });
    // La 1.1.0 repite y oye lo de siempre; la caja que registra, que la venta está anulada.
    await expect(cobrar(s, datos as never)).rejects.toMatchObject(rechazo(409, 'ORDER_FAILED'));
    await expect(cobrar(s, registra(datos) as never)).rejects.toMatchObject(
      rechazo(409, 'VENTA_ANULADA')
    );
  });

  it('liberada sin montos: queda «por confirmar», nunca en cero, y sigue por devolver', async () => {
    const s = await seed();
    const id = clave();
    await services().caja.reviewSale(
      { terminalId: s.terminal.id, clientSaleId: id, managerPin: PIN },
      s.org.id,
      'gerente-1'
    );
    expect(await fila(s, id)).toMatchObject({ estado: 'ANULADA', monto: null });
    expect(await porDevolver(s)).toMatchObject({ count: 1, amounts: [] });
    const { ventas } = await services().ventas.lista(s.turno.id, s.org.id, yo);
    expect(ventas).toEqual([expect.objectContaining({ estado: 'ANULADA', monto: null })]);
    expect(
      await devolver(s, id, { monto: 500, motivo: MOTIVO, managerPin: PIN })
    ).toMatchObject({ estado: 'DEVUELTA', monto: 500 });
    expect((await porDevolver(s)).count).toBe(0);
  });

  it('otra caja u otro cajero no toman la venta anotada sin PIN de gerente', async () => {
    const s = await seed();
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    const otroTurno = await prisma.posCashierSession.create({
      data: { terminalId: otraCaja.id, cashierId: 'caja-2' },
    });
    const id = clave();
    await anotar(s, id);
    const suyo = { terminalId: otraCaja.id, sessionId: otroTurno.id };
    await expect(anotar(s, id, suyo, otro)).rejects.toMatchObject(
      rechazo(409, 'TRANSICION_INVALIDA')
    );
    await expect(
      services().caja.quickCheckout(otraCaja.id, otroTurno.id, venta(s, id), s.org.id, {
        actorId: 'caja-2',
      })
    ).rejects.toMatchObject(rechazo(409, 'TRANSICION_INVALIDA'));
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR', cashierId: 'caja-1' });
    expect(await ordenes(s, id)).toBe(0);
    expect(await anotar(s, id, { ...suyo, managerPin: PIN }, otro)).toMatchObject({
      estado: 'SIN_REGISTRAR',
      cashierId: 'caja-1',
    });
  });

  it('cobro 0 y 0 declarado: sin cobro, no queda por devolver', async () => {
    const s = await seed();
    const id = clave();
    await services().caja.reviewSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: id,
        managerPin: PIN,
        cashToRefund: 0,
        cardToRefund: 0,
      },
      s.org.id,
      'gerente-1'
    );
    expect(await fila(s, id)).toMatchObject({ estado: 'ANULADA', sinCobro: true });
    expect(Number((await fila(s, id))!.monto)).toBe(0);
    expect((await porDevolver(s)).count).toBe(0);
    const { ventas } = await services().ventas.lista(s.turno.id, s.org.id, yo);
    expect(ventas).toEqual([expect.objectContaining({ monto: 0, sinCobro: true })]);
  });

  it('el corte anota lo que el servidor tiene sin cerrar, aunque la caja no lo mande', async () => {
    const s = await seed();
    const sinRegistrar = clave();
    await anotar(s, sinRegistrar, { referencia: 'REF-1' });
    const sinCobro = clave();
    await services().caja.reviewSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: sinCobro,
        managerPin: PIN,
        cashToRefund: 0,
        cardToRefund: 0,
      },
      s.org.id,
      'gerente-1'
    );
    const devuelta = clave();
    await anotar(s, devuelta);
    await devolver(s, devuelta, { referencia: 'DEV-1' });

    const corte = await services().caja.endCashierSession(s.turno.id, 'caja-1', 0);
    expect(corte.ventasSinCerrar).toMatchObject({
      cuantas: 1,
      montos: [{ currency: 'MXN', amount: 500 }],
      porConfirmar: 0,
      sinCobro: 1,
    });
    expect(corte.ventasSinCerrar!.ventas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clientSaleId: sinRegistrar,
          estado: 'SIN_REGISTRAR',
          monto: 500,
          referencia: 'REF-1',
        }),
        expect.objectContaining({ clientSaleId: sinCobro, monto: 0, sinCobro: true }),
      ])
    );
    expect(corte.ventasSinCerrar!.ventas).toHaveLength(2);
    expect(
      await prisma.auditEvent.findFirst({
        where: {
          organizationId: s.org.id,
          action: 'POS_SHIFT_CLOSED_WITH_UNSETTLED',
          entityId: s.turno.id,
        },
      })
    ).toBeTruthy();
    // El corte archivado lo lee cualquier cajero: sin el detalle.
    const [archivado] = await services().caja.listZReports(s.org.id);
    expect(archivado!.report).toMatchObject({ ventasSinCerrar: { cuantas: 1, sinCobro: 1 } });
    expect(
      (archivado!.report as { ventasSinCerrar: { ventas?: unknown } }).ventasSinCerrar.ventas
    ).toBeUndefined();
  });

  it('«ya se resolvió» en la caja deja la venta devuelta', async () => {
    const s = await seed();
    const id = clave();
    await services().caja.resolvePendingSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: id,
        managerPin: PIN,
        motivo: MOTIVO,
        sessionId: s.turno.id,
        total: 500,
        forma: 'CASH',
      },
      s.org.id,
      'caja-1'
    );
    expect(await fila(s, id)).toMatchObject({ estado: 'DEVUELTA', devolucionMotivo: MOTIVO });
    await expect(cobrar(s, registra(venta(s, id)))).rejects.toMatchObject(
      rechazo(409, 'VENTA_DEVUELTA')
    );
  });

  it('con orden mandan su forma y su dueño: decir «tarjeta» no quita el PIN de una venta en efectivo', async () => {
    const s = await seed();
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    const otroTurno = await prisma.posCashierSession.create({
      data: { terminalId: otraCaja.id, cashierId: 'caja-2' },
    });
    const suya = { terminalId: otraCaja.id, sessionId: otroTurno.id };
    const id = clave();
    const orden = await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH' });
    const conTarjeta = { monto: 500, forma: 'CARD', referencia: 'DEV-1', motivo: MOTIVO };

    await expect(devolver(s, id, { ...suya, ...conTarjeta }, otro)).rejects.toMatchObject(
      rechazo(403, 'PIN_REQUERIDO')
    );
    await expect(anotar(s, id, suya, otro)).rejects.toMatchObject(
      rechazo(409, 'TRANSICION_INVALIDA')
    );
    // Ni su cajero sin PIN: en la orden fue efectivo.
    await expect(devolver(s, id, conTarjeta)).rejects.toMatchObject(
      rechazo(403, 'PIN_REQUERIDO')
    );
    expect(await cerrada(orden.id)).toMatchObject({ status: 'PENDING_REFUND', refunds: [] });
    expect(await devolver(s, id, { motivo: MOTIVO, managerPin: PIN })).toMatchObject({
      estado: 'DEVUELTA',
      forma: 'CASH',
      monto: 500,
      cashierId: 'caja-1',
      terminalId: s.terminal.id,
    });
  });

  it('devuelta sin cobro asentado y el cobro llega tarde: se compensa, no se devuelve dos veces', async () => {
    const s = await seed();
    const id = clave();
    const orden = await ordenPorDevolver(s, id, 500, { status: 'CANCELLED', pago: false });
    await revisar(s, id);
    expect(await devolver(s, id, { referencia: 'DEV-1' })).toMatchObject({
      estado: 'DEVUELTA',
      porDevolver: 0,
    });
    // Sin asiento todavía no hay reembolso: no resta ventas.
    expect((await cerrada(orden.id)).refunds).toEqual([]);

    await cobroTardio(orden.id, id, 500);
    expect((await porDevolver(s)).count).toBe(0);
    expect(await services().ventas.ver(id, s.terminal.id, s.org.id)).toMatchObject({
      estado: 'DEVUELTA',
      porDevolver: 0,
    });
    expect(await devolver(s, id, { referencia: 'DEV-2' })).toMatchObject({
      estado: 'DEVUELTA',
      devolucionReferencia: 'DEV-1',
      montoDelCajon: 0,
    });
    await expect(
      pagosDe().createRefund({ orderId: orden.id, reason: 'CUSTOMER_REQUEST' })
    ).rejects.toMatchObject({ status: 400 });
    const o = await cerrada(orden.id);
    expect(o.status).toBe('CANCELLED');
    expect(o.refunds.map((r) => [r.status, Number(r.amount)])).toEqual([['COMPLETED', 500]]);
  });

  it('devolver en caja y reembolsar desde el panel a la vez: el dinero sale una sola vez', async () => {
    const s = await seed();
    const pagos = pagosDe();
    for (const primeroElPanel of [true, false]) {
      const id = clave();
      // Cobro que se devuelve a mano: el reembolso del panel queda pendiente hasta que alguien lo cierra.
      const orden = await ordenPorDevolver(s, id, 500, { gateway: 'CENTUMPAY' });
      const panel = () =>
        pagos.createRefund({
          orderId: orden.id,
          reason: 'CUSTOMER_REQUEST',
          requestedBy: 'soporte',
          organizationId: s.org.id,
        });
      const caja = () => devolver(s, id, { referencia: 'DEV-1', monto: 500 });
      if (primeroElPanel) {
        const [delPanel, deCaja] = await enFilaDeOrden(orden.id, panel, caja);
        expect(delPanel.status).toBe('fulfilled');
        expect(deCaja).toMatchObject({
          status: 'rejected',
          reason: rechazo(409, 'REEMBOLSO_EN_CURSO'),
        });
      } else {
        const [deCaja, delPanel] = await enFilaDeOrden(orden.id, caja, panel);
        expect(deCaja.status).toBe('fulfilled');
        expect(delPanel).toMatchObject({ status: 'rejected', reason: { status: 400 } });
      }
      const o = await cerrada(orden.id);
      expect(o.refunds.map((r) => Number(r.amount))).toEqual([500]);
    }
  });

  it('una orden fallida pero cobrada nunca queda «sin cobro», diga lo que diga la caja', async () => {
    const s = await seed();
    const sinCobro = (id: string) =>
      services().caja.reviewSale(
        {
          terminalId: s.terminal.id,
          clientSaleId: id,
          managerPin: PIN,
          cashToRefund: 0,
          cardToRefund: 0,
        },
        s.org.id,
        'gerente-1'
      );
    const cobrada = clave();
    await ordenPorDevolver(s, cobrada, 500, { status: 'FAILED' });
    await sinCobro(cobrada);
    expect(await fila(s, cobrada)).toMatchObject({ estado: 'ANULADA', sinCobro: false });
    // Consultarla no la saca de anulada: sigue por devolver, con quien la anuló.
    expect(await services().ventas.ver(cobrada, s.terminal.id, s.org.id)).toMatchObject({
      estado: 'ANULADA',
      monto: 500,
    });
    expect(await fila(s, cobrada)).toMatchObject({ cerradaUsuario: 'gerente-1' });
    expect(Number((await fila(s, cobrada))!.monto)).toBe(500);
    expect(await porDevolver(s)).toMatchObject({
      count: 1,
      amounts: [{ currency: 'MXN', amount: 500 }],
    });
    const fallida = clave();
    await ordenPorDevolver(s, fallida, 500, { status: 'FAILED', pago: false });
    await sinCobro(fallida);
    expect(await fila(s, fallida)).toMatchObject({ sinCobro: false });

    // Un cobro que no se asentó no saca de la lista lo que la caja dice que cobró.
    const rechazada = clave();
    const orden = await ordenPorDevolver(s, rechazada, 500, { status: 'FAILED' });
    await prisma.payment.update({ where: { id: orden.paymentId! }, data: { status: 'FAILED' } });
    await anotar(s, rechazada);
    expect(await porDevolver(s)).toMatchObject({
      count: 3,
      amounts: [{ currency: 'MXN', amount: 1500 }],
    });
  });

  it('devolver cierra la orden con sus boletos, su intento de cobro y la bitácora', async () => {
    const s = await seed(3);
    const id = clave();
    const orden = await ordenPorDevolver(s, id);
    const item = await prisma.orderItem.create({
      data: {
        orderId: orden.id,
        offerId: s.offer.id,
        quantity: 1,
        unitPrice: 500,
        unitFees: 0,
        subtotal: 500,
      },
    });
    const boleto = await prisma.ticket.findFirstOrThrow({ where: { offerId: s.offer.id } });
    await prisma.ticket.update({
      where: { id: boleto.id },
      data: { orderItemId: item.id, status: 'SOLD' },
    });
    await prisma.offer.update({
      where: { id: s.offer.id },
      data: { soldQuantity: 1, remainingQuantity: 2 },
    });
    const intento = await prisma.paymentIntent.create({
      data: {
        orderId: orden.id,
        provider: 'BANORTE',
        externalId: `intento-${id}`,
        amount: 500,
        currency: 'MXN',
        status: 'COMPLETED',
      },
    });
    expect(await devolver(s, id, { referencia: 'DEV-1', monto: 500 })).toMatchObject({
      estado: 'DEVUELTA',
      cashierId: 'caja-1',
    });
    expect(await prisma.ticket.findUniqueOrThrow({ where: { id: boleto.id } })).toMatchObject({
      status: 'AVAILABLE',
      orderItemId: null,
    });
    expect(await prisma.offer.findUniqueOrThrow({ where: { id: s.offer.id } })).toMatchObject({
      soldQuantity: 0,
      remainingQuantity: 3,
    });
    expect(await prisma.paymentIntent.findUniqueOrThrow({ where: { id: intento.id } })).toMatchObject(
      { status: 'REFUNDED' }
    );
    expect(await cerrada(orden.id)).toMatchObject({ status: 'CANCELLED' });
    expect(
      await prisma.auditEvent.findFirst({
        where: { organizationId: s.org.id, action: 'REFUND_MANUAL_COMPLETED' },
      })
    ).toMatchObject({ userId: 'caja-1' });
  });

  it('el mismo devolucionId no asienta dos veces; con otro monto, 409', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    const pedido = {
      devolucionId: `una-${id}`,
      delCajon: undefined,
      monto: 200,
      motivo: MOTIVO,
      managerPin: PIN,
    };
    const primera = await devolver(s, id, pedido);
    expect(primera).toMatchObject({ estado: 'POR_DEVOLVER', porDevolver: 300, montoDelCajon: 200 });
    expect(await devolver(s, id, pedido)).toMatchObject({ porDevolver: 300, montoDelCajon: 200 });
    await expect(devolver(s, id, { ...pedido, monto: 300 })).rejects.toMatchObject(
      rechazo(409, 'DEVOLUCION_DISTINTA')
    );
    await expect(devolver(s, id, { ...pedido, delCajon: false })).rejects.toMatchObject(
      rechazo(409, 'DEVOLUCION_DISTINTA')
    );
    await expect(devolver(s, id, { ...pedido, devolucionId: undefined })).rejects.toMatchObject(
      rechazo(400, 'DEVOLUCION_ID_REQUERIDO')
    );
    expect(await prisma.posDevolucion.count({ where: { organizationId: s.org.id } })).toBe(1);
    await expect(
      devolver(s, id, { motivo: MOTIVO, managerPin: PIN, monto: 301 })
    ).rejects.toMatchObject(rechazo(400, 'MONTO_INVALIDO'));
    // Lo que falta, en una segunda devolución.
    expect(await devolver(s, id, { motivo: MOTIVO, managerPin: PIN })).toMatchObject({
      estado: 'DEVUELTA',
      porDevolver: 0,
      devuelto: 500,
    });
  });

  it('con tarjeta o mixta hay que decir si salió del cajón', async () => {
    const s = await seed();
    for (const forma of ['CARD', 'MIXED']) {
      const id = clave();
      await anotar(s, id, { forma, efectivo: 200 });
      await expect(
        devolver(s, id, { delCajon: undefined, motivo: MOTIVO, managerPin: PIN })
      ).rejects.toMatchObject(rechazo(400, 'FALTA_DEL_CAJON'));
    }
    const efectivo = clave();
    await anotar(s, efectivo, { forma: 'CASH' });
    expect(
      await devolver(s, efectivo, { delCajon: undefined, motivo: MOTIVO, managerPin: PIN })
    ).toMatchObject({ montoDelCajon: 500 });
  });

  it('mixta: el reparto se dice y debe sumar; sin él no se adivina', async () => {
    const s = await seed();
    const conPin = { motivo: MOTIVO, managerPin: PIN };
    await expect(
      anotar(s, clave(), { forma: 'MIXED', efectivo: 200, tarjeta: 200 })
    ).rejects.toMatchObject(rechazo(400, 'REPARTO_NO_CUADRA'));
    await expect(anotar(s, clave(), { forma: 'MIXED', efectivo: 500 })).rejects.toMatchObject(
      rechazo(400, 'REPARTO_NO_CUADRA')
    );

    const id = clave();
    expect(await anotar(s, id, { forma: 'MIXED' })).toMatchObject({
      repartoConocido: false,
      reparto: null,
    });
    const delCajon = { ...conPin, delCajon: true, monto: 200, devolucionId: `ef-${id}` };
    await expect(devolver(s, id, delCajon)).rejects.toMatchObject(
      rechazo(400, 'REPARTO_REQUERIDO')
    );
    await expect(
      devolver(s, id, { ...delCajon, cobroEfectivo: 200, cobroTarjeta: 200 })
    ).rejects.toMatchObject(rechazo(400, 'REPARTO_NO_CUADRA'));
    expect(await resumen(s)).toMatchObject({ devueltoEnCaja: 0, devolucionesPorRegistrar: 0 });

    expect(
      await devolver(s, id, { ...delCajon, cobroEfectivo: 200, cobroTarjeta: 300 })
    ).toMatchObject({
      estado: 'POR_DEVOLVER',
      porDevolver: 300,
      repartoConocido: true,
      reparto: { efectivo: 200, tarjeta: 300, porDevolverEfectivo: 0, porDevolverTarjeta: 300 },
    });
    // Entraron 200 en efectivo y salieron 200; faltan los 300 de la tarjeta.
    expect(await resumen(s)).toMatchObject({
      expectedCash: 0,
      efectivoSinBoleto: 200,
      devueltoEnCaja: 200,
      devolucionesPorRegistrar: 300,
    });
  });

  it('venta que no se conoce y es mixta: con el reparto se devuelve por partes', async () => {
    const s = await seed();
    const id = clave();
    const base = {
      forma: 'MIXED',
      sessionId: s.turno.id,
      cobroEfectivo: 200,
      cobroTarjeta: 300,
      motivo: MOTIVO,
      managerPin: PIN,
    };
    expect(
      await devolver(s, id, { ...base, delCajon: true, monto: 200, devolucionId: `ef-${id}` })
    ).toMatchObject({ estado: 'POR_DEVOLVER', monto: 500, porDevolver: 300 });
    expect(
      await devolver(s, id, { ...base, monto: 300, referencia: 'DEV-1', devolucionId: `tj-${id}` })
    ).toMatchObject({ estado: 'DEVUELTA', porDevolver: 0 });
  });

  it('un PIN equivocado se rechaza aunque la devolución no lo pidiera', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id);
    await expect(
      devolver(s, id, { referencia: 'DEV-2', motivo: MOTIVO, managerPin: '0000' })
    ).rejects.toMatchObject({ status: 403 });
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR' });
  });

  it('corte: cuenta movimientos de efectivo, no turnos (a, b, c y tarjeta devuelta en efectivo)', async () => {
    const conPin = { delCajon: true, motivo: MOTIVO, managerPin: PIN };
    // a) cobrado sin boletos y devuelto en el mismo turno.
    const a = await seed();
    const deA = clave();
    await ordenPorDevolver(a, deA, 500, { method: 'CASH', gateway: 'CASH' });
    await anotar(a, deA, { forma: 'CASH' });
    expect(await resumen(a)).toMatchObject({ expectedCash: 500, efectivoSinBoleto: 500 });
    await devolver(a, deA, conPin);
    expect(await resumen(a)).toMatchObject({ expectedCash: 0, devueltoEnCaja: 500 });

    // b) el cobro se asienta después de devolver: no cuenta dos veces.
    const b = await seed();
    const deB = clave();
    const orden = await ordenPorDevolver(b, deB, 500, {
      status: 'CANCELLED',
      pago: false,
      method: 'CASH',
    });
    await anotar(b, deB, { forma: 'CASH' });
    await devolver(b, deB, conPin);
    await cobroTardio(orden.id, deB, 500);
    expect(await resumen(b)).toMatchObject({
      expectedCash: 0,
      efectivoSinBoleto: 500,
      devueltoEnCaja: 500,
    });

    // c) cobrado en un turno y registrado cuando ya cerró: cuenta solo en el que lo cobró.
    const c = await seed();
    const deC = clave();
    await anotar(c, deC, { forma: 'CASH' });
    expect(await services().caja.endCashierSession(c.turno.id, 'caja-1', 500)).toMatchObject({
      expectedCash: 500,
      variance: 0,
    });
    const otro = await prisma.posCashierSession.create({
      data: { terminalId: c.terminal.id, cashierId: 'caja-1' },
    });
    await services().caja.quickCheckout(
      c.terminal.id,
      otro.id,
      { ...venta(c, deC), paymentMethod: 'CASH' as never },
      c.org.id,
      { actorId: 'caja-1' }
    );
    expect(await resumen(c)).toMatchObject({ expectedCash: 500 });
    expect(await resumen(c, otro.id)).toMatchObject({ expectedCash: 0, cashSales: 0 });

    // Cobrado en un turno y devuelto en el siguiente con PIN: el cerrado no cambia y el dinero sale del de ahora.
    const e = await seed();
    const deE = clave();
    await anotar(e, deE, { forma: 'CASH' });
    await cerrarTurno(e);
    const segundo = await prisma.posCashierSession.create({
      data: { terminalId: e.terminal.id, cashierId: 'caja-1', metadata: { openingCash: 500 } },
    });
    await devolver(e, deE, conPin);
    expect(await resumen(e)).toMatchObject({ expectedCash: 500 });
    expect(await resumen(e, segundo.id)).toMatchObject({ expectedCash: 0, devueltoEnCaja: 500 });

    // Tarjeta devuelta en efectivo: resta lo que nunca entró al cajón.
    const t = await seed();
    const deT = clave();
    await anotar(t, deT);
    await devolver(t, deT, conPin);
    expect(await resumen(t)).toMatchObject({ expectedCash: -500, efectivoSinBoleto: 0 });
  });

  /** Como la sube la caja: la devolvió sin conexión, así que no lleva ni PIN ni motivo. */
  const sinConexion = (s: Seed, extra: Record<string, unknown> = {}) => ({
    devolucionId: `dev-${clave()}`,
    delCajon: true,
    monto: 500,
    anotadaSinRed: true,
    devueltaEnTurno: s.turno.id,
    ...extra,
  });
  const devolucionesDe = (s: Seed, id: string) =>
    prisma.posDevolucion.findMany({ where: { organizationId: s.org.id, clientSaleId: id } });
  const registrar = (s: Seed, id: string, extra: Record<string, unknown> = {}, quien = yo) =>
    services().ventas.registrar(
      id,
      { terminalId: s.terminal.id, motivo: MOTIVO, managerPin: PIN, ...extra },
      s.org.id,
      quien
    );
  const pendientesDeGerente = (s: Seed) => services().caja.listPendingSales(s.org.id);

  it('sin conexión y sin PIN: el efectivo no se registra solo; queda por registrar en el turno y para el gerente', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    const subida = sinConexion(s);
    expect(await devolver(s, id, subida)).toMatchObject({
      estado: 'POR_DEVOLVER',
      porDevolver: 0,
      porRegistrar: 500,
      montoDelCajon: 500,
    });
    // Cero asientos registrados.
    expect((await devolucionesDe(s, id)).filter((d) => !d.porRegistrar)).toEqual([]);
    expect(await resumen(s)).toMatchObject({
      devolucionesPorRegistrar: 500,
      devolucionesPorRegistrarCuantas: 1,
    });
    expect(await pendientesDeGerente(s)).toMatchObject([{ clientSaleId: id, porRegistrar: 500 }]);
    // Repetir la subida no la cuenta dos veces ni la registra.
    expect(await devolver(s, id, subida)).toMatchObject({ porRegistrar: 500 });
    expect(await devolucionesDe(s, id)).toMatchObject([{ porRegistrar: true }]);
    // Sin conexión, con la referencia y a la tarjeta, por su cajero en su turno: esa sí queda registrada.
    const deTarjeta = clave();
    await anotar(s, deTarjeta);
    expect(
      await devolver(s, deTarjeta, sinConexion(s, { delCajon: false, referencia: 'DEV-9' }))
    ).toMatchObject({ estado: 'DEVUELTA', porRegistrar: 0 });
  });

  it('al registrarla el gerente queda la misma devolución, una sola vez', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    const subida = sinConexion(s);
    await devolver(s, id, subida);
    await expect(registrar(s, id, { managerPin: '0000' })).rejects.toMatchObject({ status: 403 });
    await expect(registrar(s, id, { motivo: 'corto' })).rejects.toMatchObject(
      rechazo(400, 'MOTIVO_REQUERIDO')
    );
    expect(await devolucionesDe(s, id)).toMatchObject([{ porRegistrar: true }]);
    expect(await registrar(s, id)).toMatchObject({
      estado: 'DEVUELTA',
      porDevolver: 0,
      porRegistrar: 0,
    });
    await registrar(s, id);
    await devolver(s, id, { ...subida, anotadaSinRed: false, motivo: MOTIVO, managerPin: PIN });
    expect(await devolucionesDe(s, id)).toMatchObject([
      { llave: subida.devolucionId, porRegistrar: false },
    ]);
    expect(await resumen(s)).toMatchObject({
      devolucionesPorRegistrar: 0,
      devolucionesPorRegistrarCuantas: 0,
      devueltoEnCaja: 500,
    });
    expect(await pendientesDeGerente(s)).toEqual([]);

    // La misma devolución mandada con PIN (la caja con conexión) también la registra.
    const otra = clave();
    await anotar(s, otra, { forma: 'CASH' });
    const suya = sinConexion(s);
    await devolver(s, otra, suya);
    expect(
      await devolver(s, otra, { ...suya, anotadaSinRed: false, motivo: MOTIVO, managerPin: PIN })
    ).toMatchObject({ estado: 'DEVUELTA', porRegistrar: 0 });
    expect(await devolucionesDe(s, otra)).toMatchObject([{ porRegistrar: false }]);
  });

  it('sin conexión y con el turno de la venta cerrado: no resta del turno de ahora, pero se ve y pide PIN', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    expect(await resumen(s)).toMatchObject({ expectedCash: 500, devueltoEnCaja: 0 });
    await cerrarTurno(s);
    const siguiente = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-1', metadata: { openingCash: 500 } },
    });
    await devolver(s, id, sinConexion(s, { devueltaEnTurno: siguiente.id }));
    expect(await resumen(s, siguiente.id)).toMatchObject({
      expectedCash: 500,
      devueltoEnCaja: 0,
      devolucionesPorRegistrar: 500,
      devolucionesPorRegistrarCuantas: 1,
    });
    expect(await devolucionesDe(s, id)).toMatchObject([{ sessionId: null, porRegistrar: true }]);
    await expect(
      services().caja.endCashierSession(siguiente.id, 'caja-1', 500)
    ).rejects.toMatchObject(rechazo(400, 'PIN_GERENTE_REQUERIDO'));
    expect(await resumen(s)).toMatchObject({
      expectedCash: 500,
      devueltoEnCaja: 0,
      devolucionesPorRegistrar: 0,
    });
    // El gerente la registra con su PIN: sale del turno en que se devolvió, que sigue abierto.
    await registrar(s, id);
    expect(await devolucionesDe(s, id)).toMatchObject([
      { sessionId: siguiente.id, porRegistrar: false },
    ]);
    expect(await resumen(s, siguiente.id)).toMatchObject({
      expectedCash: 0,
      devueltoEnCaja: 500,
      devolucionesPorRegistrar: 0,
    });
    expect(await resumen(s)).toMatchObject({ expectedCash: 500, devueltoEnCaja: 0 });
  });

  it('el cobro que llega después no vuelve a pedir lo que está por registrar', async () => {
    const s = await seed();
    const id = clave();
    const orden = await ordenPorDevolver(s, id, 500, {
      status: 'CANCELLED',
      pago: false,
      method: 'CASH',
    });
    await anotar(s, id, { forma: 'CASH' });
    await devolver(s, id, sinConexion(s));
    await cobroTardio(orden.id, id, 500);
    expect(await services().ventas.ver(id, s.terminal.id, s.org.id)).toMatchObject({
      estado: 'POR_DEVOLVER',
      porDevolver: 0,
      porRegistrar: 500,
    });
    expect(await porDevolver(s)).toMatchObject({ count: 0 });
    expect(await prisma.refund.count({ where: { orderId: orden.id } })).toBe(0);
    // Otra devolución con PIN no saca el dinero dos veces: registra la que estaba y no asienta más.
    await devolver(s, id, { delCajon: true, motivo: MOTIVO, managerPin: PIN });
    expect(await devolucionesDe(s, id)).toMatchObject([{ porRegistrar: false }]);
    expect(await prisma.refund.count({ where: { orderId: orden.id } })).toBe(1);
    expect(
      await prisma.order.findUnique({ where: { id: orden.id }, select: { status: true } })
    ).toEqual({ status: 'CANCELLED' });
  });

  it('si la sube otro cajero u otra caja no se cierra: queda abierta para el gerente', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    await expect(devolver(s, id, sinConexion(s), otro)).rejects.toMatchObject(
      rechazo(403, 'PIN_REQUERIDO')
    );
    await expect(
      devolver(s, id, sinConexion(s, { terminalId: otraCaja.id }))
    ).rejects.toMatchObject(rechazo(403, 'PIN_REQUERIDO'));
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR', cerradaEn: null });
    expect(await devolucionesDe(s, id)).toEqual([]);
  });

  it('con devoluciones sin registrar el turno se cierra solo con PIN de gerente, y queda quién y cuánto', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    // Dos partes de la misma venta: una venta, la suma de las dos.
    await devolver(s, id, sinConexion(s, { monto: 200 }));
    await devolver(s, id, sinConexion(s, { monto: 300 }));
    const cierra = (pin?: string) =>
      services().caja.endCashierSession(s.turno.id, 'supervisora-1', 0, pin);
    await expect(cierra()).rejects.toMatchObject({
      status: 400,
      response: { code: 'PIN_GERENTE_REQUERIDO', cuantas: 1, monto: 500 },
    });
    await expect(cierra('0000')).rejects.toMatchObject({ status: 403 });
    const turno = () => prisma.posCashierSession.findUnique({ where: { id: s.turno.id } });
    expect(await turno()).toMatchObject({ status: 'ACTIVE' });
    expect(await cierra(PIN)).toMatchObject({ status: 'CLOSED', devolucionesPorRegistrar: 500 });
    const evento = await prisma.auditEvent.findFirst({
      where: {
        organizationId: s.org.id,
        action: 'POS_SHIFT_CLOSED_WITH_UNREGISTERED_REFUNDS',
        entityId: s.turno.id,
      },
    });
    expect(evento?.metadata).toMatchObject({
      cuantas: 1,
      monto: 500,
      autorizadoCon: 'PIN de gerente',
      cerradoPor: 'supervisora-1',
      cajero: 'caja-1',
    });
    // Cerrado no es olvidado: sigue para el gerente.
    expect(await pendientesDeGerente(s)).toMatchObject([{ clientSaleId: id, porRegistrar: 500 }]);
  });

  it('una caja que quedó abierta se cierra desde el panel: contada, con motivo y firmada por quien la cerró', async () => {
    const s = await seed();
    await prisma.posCashierSession.update({
      where: { id: s.turno.id },
      data: { metadata: { openingCash: 1000 } },
    });
    const vendida = await services().caja.reviewSale(
      { terminalId: s.terminal.id, clientSaleId: clave(), managerPin: PIN, cashToRefund: 500 },
      s.org.id,
      'gerente-1'
    );
    expect(vendida).toBeTruthy();
    const ordenes = () =>
      prisma.order.findMany({ where: { organizationId: s.org.id }, orderBy: { id: 'asc' } });
    const antes = await ordenes();
    const turno = () => prisma.posCashierSession.findUnique({ where: { id: s.turno.id } });
    const cierra = (data: Record<string, unknown>) =>
      services().caja.closeOpenSession(s.turno.id, 'supervisora-1', data);
    const motivo = 'Se fue sin cerrar su caja';

    await expect(cierra({ closingCashCounted: 1000 })).rejects.toMatchObject({ status: 400 });
    await expect(cierra({ closingCashCounted: 1000, motivo: 'corto' })).rejects.toMatchObject({
      status: 400,
    });
    for (const closingCashCounted of [undefined, '', '1000', -1, NaN])
      await expect(cierra({ closingCashCounted, motivo })).rejects.toMatchObject({ status: 400 });
    // Le faltan 900: sin el PIN de gerente no se cierra.
    await expect(cierra({ closingCashCounted: 100, motivo })).rejects.toMatchObject({
      response: { code: 'PIN_REQUERIDO' },
    });
    expect(await turno()).toMatchObject({ status: 'ACTIVE', endedAt: null });

    expect(await cierra({ closingCashCounted: 100, motivo, managerPin: PIN })).toMatchObject({
      status: 'CLOSED',
      cashierId: 'caja-1',
      expectedCash: 1000,
      closingCashCounted: 100,
      variance: -900,
      cerradoDesdePanel: { por: 'supervisora-1', motivo },
    });
    const eventos = () =>
      prisma.auditEvent.findMany({
        where: { organizationId: s.org.id, action: 'POS_SHIFT_CLOSED_FROM_PANEL' },
      });
    expect(await eventos()).toMatchObject([
      {
        userId: 'supervisora-1',
        entityId: s.turno.id,
        metadata: { motivo, cajero: 'caja-1', esperado: 1000, contado: 100, diferencia: -900 },
      },
    ]);
    expect(await ordenes()).toEqual(antes);

    // Un corte hecho no se vuelve a hacer ni cambia.
    const hecho = await turno();
    await expect(
      cierra({ closingCashCounted: 1000, motivo, managerPin: PIN })
    ).rejects.toMatchObject({ status: 400 });
    expect(await turno()).toEqual(hecho);
    expect(await eventos()).toHaveLength(1);
    // El cierre normal de la caja no deja esa marca.
    const otro = await seed();
    await services().caja.endCashierSession(otro.turno.id, 'caja-1', 0);
    expect(
      await prisma.auditEvent.count({
        where: { organizationId: otro.org.id, action: 'POS_SHIFT_CLOSED_FROM_PANEL' },
      })
    ).toBe(0);
  });

  it('un turno sin devoluciones sin registrar cierra sin PIN, como lo manda la 1.1.0', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    await devolver(s, id, sinConexion(s));
    await cerrarTurno(s);
    // El turno siguiente tiene una venta que todavía falta devolver, pero nada anotado sin red.
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-1' },
    });
    const sinBoletos = clave();
    await ordenPorDevolver({ ...s, turno }, sinBoletos, 500, {
      status: 'CANCELLED',
      pago: false,
      method: 'CASH',
    });
    await anotar({ ...s, turno }, sinBoletos, { forma: 'CASH' });
    expect(await resumen(s, turno.id)).toMatchObject({ devolucionesPorRegistrar: 500 });
    expect(await services().caja.endCashierSession(turno.id, 'caja-1', 500)).toMatchObject({
      status: 'CLOSED',
    });
    expect(
      await prisma.auditEvent.count({
        where: { organizationId: s.org.id, action: 'POS_SHIFT_CLOSED_WITH_UNREGISTERED_REFUNDS' },
      })
    ).toBe(0);
  });

  const conFondo = (s: Seed) =>
    prisma.posCashierSession.update({
      where: { id: s.turno.id },
      data: { metadata: { openingCash: 1000 } },
    });

  it('1.1.0: cobra 500, el servidor rechaza, devuelve en pantalla: el corte queda en el fondo y cierra sin PIN', async () => {
    // Liquidación rechazada (409 SETTLEMENT_REFUND_REQUIRED) y liberada por el gerente (RELEASE), sin declarar nada.
    const rechazada = await seed();
    await conFondo(rechazada);
    await ordenPorDevolver(rechazada, clave(), 500, { method: 'CASH', gateway: 'CASH', vieja: true });
    const liberada = await seed();
    await conFondo(liberada);
    await services().caja.reviewSale(
      { terminalId: liberada.terminal.id, clientSaleId: clave(), managerPin: PIN, cashToRefund: 500 },
      liberada.org.id,
      'gerente-1'
    );
    for (const s of [rechazada, liberada]) {
      expect(await resumen(s)).toMatchObject({ expectedCash: 1000, efectivoSinBoleto: 0 });
      expect(await services().caja.endCashierSession(s.turno.id, 'caja-1', 1000)).toMatchObject({
        status: 'CLOSED',
        expectedCash: 1000,
        variance: 0,
      });
      // La deuda no se esconde: el gerente la ve en el panel.
      expect(await porDevolver(s)).toMatchObject({ count: 1 });
    }
    // La caja que registra lo que devuelve sí cuenta ese efectivo hasta que lo registre.
    const nueva = await seed();
    await services().caja.reviewSale(
      {
        terminalId: nueva.terminal.id,
        clientSaleId: clave(),
        managerPin: PIN,
        cashToRefund: 500,
        sessionId: nueva.turno.id,
        registraDevoluciones: true,
      },
      nueva.org.id,
      'gerente-1'
    );
    expect(await resumen(nueva)).toMatchObject({ expectedCash: 500, efectivoSinBoleto: 500 });
  });

  it('lo liberado cuenta en el turno que cobró, no en el que está abierto', async () => {
    const s = await seed();
    await cerrarTurno(s);
    const siguiente = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-2' },
    });
    const id = clave();
    await services().caja.reviewSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: id,
        managerPin: PIN,
        cashToRefund: 500,
        sessionId: s.turno.id,
        registraDevoluciones: true,
      },
      s.org.id,
      'gerente-1'
    );
    expect(await fila(s, id)).toMatchObject({
      sessionId: s.turno.id,
      cashierId: 'caja-1',
      registraDevoluciones: false,
    });
    expect(await resumen(s, siguiente.id)).toMatchObject({ expectedCash: 0 });
  });

  it('devuelto antes del cobro por más de lo que llega: el reembolso es por lo cobrado y el resto queda dicho', async () => {
    const s = await seed();
    const id = clave();
    const orden = await ordenPorDevolver(s, id, 3000, {
      status: 'CANCELLED',
      pago: false,
      method: 'CASH',
    });
    await anotar(s, id, { forma: 'CASH', monto: 3000 });
    const conPin = { delCajon: true, motivo: MOTIVO, managerPin: PIN };
    await devolver(s, id, { ...conPin, monto: 1000 });
    await devolver(s, id, { ...conPin, monto: 2000 });
    await cobroTardio(orden.id, id, 2500);
    const o = await cerrada(orden.id);
    expect(o.refunds.map((r) => Number(r.amount)).sort()).toEqual([1000, 1500]);
    expect(o.status).toBe('CANCELLED');
    const filas = await devolucionesDe(s, id);
    expect(filas.map((f) => Number(f.espejado)).sort()).toEqual([1000, 1500]);
    expect(await resumen(s)).toMatchObject({ devueltoEnCaja: 3000 });
    expect((await porDevolver(s)).count).toBe(0);
  });

  it('sin PIN solo se devuelve con el turno abierto: ni uno ya cerrado ni ninguno', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    await cerrarTurno(s);
    // Sin turno abierto: ni diciendo el cerrado ni sin decir ninguno.
    for (const extra of [sinConexion(s), sinConexion(s, { devueltaEnTurno: undefined })]) {
      await expect(devolver(s, id, extra)).rejects.toMatchObject({ status: 403 });
    }
    const abierto = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-1' },
    });
    // Con otro turno abierto, el cerrado sigue sin servir.
    await expect(devolver(s, id, sinConexion(s))).rejects.toMatchObject({ status: 403 });
    expect(await devolucionesDe(s, id)).toHaveLength(0);
    await devolver(s, id, sinConexion(s, { devueltaEnTurno: abierto.id }));
    expect(await devolucionesDe(s, id)).toMatchObject([
      { sessionId: null, porRegistrar: true },
    ]);
  });

  it.each([
    { tipo: 'CAJA' as const, porRegistrar: true },
    // Resolver una venta en la caja con efectivo del cajón.
    { tipo: 'RESUELTA' as const, porRegistrar: false },
  ])('una salida $tipo que se anota mientras se cierra no se queda fuera del corte', async (salida) => {
    const s = await seed();
    const acaba = (p: Promise<unknown>) => Promise.allSettled([p]).then(([r]) => r!);
    let cierre!: Promise<PromiseSettledResult<unknown>>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "PosCashierSession" WHERE id = ${s.turno.id} FOR SHARE`;
        cierre = acaba(services().caja.endCashierSession(s.turno.id, 'caja-1', 0));
        for (let i = 0; i < 600; i += 1) {
          const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'
               AND query LIKE '%"PosCashierSession"%'`;
          if (f!.n >= 1) break;
          await new Promise((r) => setTimeout(r, 25));
        }
        await tx.posDevolucion.create({
          data: {
            organizationId: s.org.id,
            clientSaleId: clave(),
            llave: 'a',
            ...salida,
            monto: 100,
            delCajon: 100,
            forma: 'CASH',
            sessionId: s.turno.id,
            userId: 'caja-1',
          },
        });
      },
      { timeout: 30_000 }
    );
    expect(await cierre).toMatchObject({
      status: 'rejected',
      reason: { status: 400, response: { code: 'CORTE_CAMBIO' } },
    });
    expect(
      await prisma.posCashierSession.findUnique({ where: { id: s.turno.id } })
    ).toMatchObject({ status: 'ACTIVE' });
  });

  it('una orden deshecha de antes o en línea no se reabre como deuda ni se reembolsa sola', async () => {
    const s = await seed();
    const orden = await ordenPorDevolver(s, clave(), 500, { status: 'CANCELLED', sinMarca: true });
    await ordenPorDevolver(s, clave(), 500, { status: 'FAILED', sinMarca: true });
    expect((await porDevolver(s)).count).toBe(0);
    await expect(
      pagosDe().recordSettledRefund({ orderId: orden.id, requestedBy: 'gerente-1' })
    ).rejects.toMatchObject({ status: 400 });
    expect((await cerrada(orden.id)).refunds).toHaveLength(0);
  });

  it('repetir el cobro de una venta que se reembolsó contesta lo de siempre, como lo espera la 1.1.0', async () => {
    const s = await seed();
    const id = clave();
    const datos = venta(s, id);
    const primera = await cobrar(s, datos);
    await pagosDe().recordSettledRefund({
      orderId: primera.orderId,
      requestedBy: 'gerente-1',
      reason: 'CUSTOMER_REQUEST',
    });
    expect(await cobrar(s, datos)).toMatchObject({ orderId: primera.orderId });
    expect(await ordenes(s, id)).toBe(1);
  });

  it('la 1.1.0 no recibe «venta cerrada»: se le registra como siempre, en su turno', async () => {
    const s = await seed();
    const id = clave();
    await revisar(s, id);
    expect(await cobrar(s, venta(s, id))).toMatchObject({ status: 'COMPLETED' });
    expect(await ordenes(s, id)).toBe(1);
    expect(await fila(s, id)).toMatchObject({ estado: 'REGISTRADA', sessionId: s.turno.id });
    expect(await resumen(s)).toMatchObject({ expectedCash: 0, cardSales: 500 });
  });

  it('la 1.1.0 cierra su turno como siempre aunque entre una venta suya a la vez', async () => {
    const s = await seed();
    const acaba = (p: Promise<unknown>) => Promise.allSettled([p]).then(([r]) => r!);
    let cierre!: Promise<PromiseSettledResult<unknown>>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "PosCashierSession" WHERE id = ${s.turno.id} FOR SHARE`;
        cierre = acaba(services().caja.endCashierSession(s.turno.id, 'caja-1', 0));
        for (let i = 0; i < 600; i += 1) {
          const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'
               AND query LIKE '%"PosCashierSession"%'`;
          if (f!.n >= 1) break;
          await new Promise((r) => setTimeout(r, 25));
        }
        await cobrar(s, venta(s, clave()));
      },
      { timeout: 30_000 }
    );
    expect(await cierre).toMatchObject({ status: 'fulfilled', value: { status: 'CLOSED' } });
  });

  it('cola 1.1.0 fallida y resuelta en el panel al cerrar: el turno cierra como siempre', async () => {
    const s = await seed(3);
    const id = clave();
    const subida = await services().caja.syncOfflineTransactions(
      s.terminal.id,
      [
        {
          sessionId: s.turno.id,
          clientSaleId: id,
          checkoutData: { ...venta(s, id), paymentMethod: 'CASH', expectedTotal: 450 },
        },
      ],
      s.org.id,
      'caja-1'
    );
    expect(subida.failures).toHaveLength(1);
    expect(await fila(s, id)).toMatchObject({ estado: 'SIN_REGISTRAR', sessionId: s.turno.id });
    // Un corte la dejó por revisar: por eso el panel la puede atender.
    await prisma.auditEvent.create({
      data: {
        organizationId: s.org.id,
        userId: 'caja-1',
        action: CIERRE_CON_PENDIENTES,
        entityType: VENTA_PENDIENTE,
        entityId: s.turno.id,
        metadata: { motivo: 'sin red', ventas: [{ clientSaleId: id, total: 450, forma: 'CASH' }] },
      },
    });
    const acaba = (p: Promise<unknown>) => Promise.allSettled([p]).then(([r]) => r!);
    let cierre!: Promise<PromiseSettledResult<unknown>>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "PosCashierSession" WHERE id = ${s.turno.id} FOR SHARE`;
        cierre = acaba(services().caja.endCashierSession(s.turno.id, 'caja-1', 0));
        for (let i = 0; i < 600; i += 1) {
          const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'
               AND query LIKE '%"PosCashierSession"%'`;
          if (f!.n >= 1) break;
          await new Promise((r) => setTimeout(r, 25));
        }
        await services().caja.attendPendingSale(s.org.id, id, 'admin-1', 'Se devolvió el efectivo');
      },
      { timeout: 30_000 }
    );
    expect(await cierre).toMatchObject({ status: 'fulfilled', value: { status: 'CLOSED' } });
    expect((await fila(s, id))?.cerradaEn).toBeTruthy();
  });

  it('la orden 1.1.0 revisada desde otra caja no cambia el corte de quien cobró', async () => {
    const s = await seed();
    const id = clave();
    const o = await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH', vieja: true });
    const antes = await resumen(s);
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    await otroTurno(otraCaja.id, 'caja-2');
    await services().caja.reviewSale(
      {
        terminalId: otraCaja.id,
        clientSaleId: id,
        managerPin: PIN,
        cashToRefund: 500,
        registraDevoluciones: true,
      },
      s.org.id,
      'caja-2'
    );
    expect(
      await prisma.posVenta.findFirstOrThrow({ where: { orderId: o.id } })
    ).toMatchObject({ sessionId: s.turno.id, registraDevoluciones: false });
    expect(await resumen(s)).toMatchObject({ expectedCash: antes.expectedCash });
  });

  it('el identificador de la devolución no puede imitar al que pone el servidor', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id);
    await expect(
      devolver(s, id, { devolucionId: 'resuelta:1', motivo: MOTIVO, managerPin: PIN })
    ).rejects.toMatchObject(rechazo(400, 'DEVOLUCION_ID_INVALIDO'));
  });

  it('el reflejo de una orden cancelada no resta en la liquidación: la venta nunca contó', async () => {
    const s = await seed();
    const id = clave();
    await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH' });
    await anotar(s, id, { forma: 'CASH' });
    await devolver(s, id, { delCajon: true, motivo: MOTIVO, managerPin: PIN });
    expect(await prisma.refund.count({ where: { order: { organizationId: s.org.id } } })).toBe(1);
    const periodo = { gte: new Date(Date.now() - 3_600_000), lte: new Date(Date.now() + 3_600_000) };
    expect(
      await prisma.refund.findMany({ where: settlementRefundWhere(s.org.id, periodo) })
    ).toHaveLength(0);
    expect(
      await prisma.order.count({ where: { organizationId: s.org.id, status: SETTLEMENT_ORDERS } })
    ).toBe(0);
  });

  it('en cualquier orden (anotar, cancelar, cobro tardío, devolver en dos partes) sale lo que entró, una vez', async () => {
    const s = await seed();
    type Paso = 'A' | 'X' | 'C' | 'D1' | 'D';
    const ordenesDe = <T>(l: T[]): T[][] =>
      l.length <= 1 ? [l] : l.flatMap((x, i) => ordenesDe([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r]));
    for (const pasos of ordenesDe<Paso>(['A', 'X', 'C', 'D1', 'D'])) {
      const id = clave();
      const orden = await ordenPorDevolver(s, id, 500, { status: 'PENDING', pago: false });
      const d = { motivo: MOTIVO, managerPin: PIN };
      const hacer: Record<Paso, () => Promise<unknown>> = {
        A: () => anotar(s, id),
        X: () =>
          prisma.order.updateMany({
            where: { id: orden.id, status: 'PENDING' },
            data: { status: 'CANCELLED' },
          }),
        C: () => cobroTardio(orden.id, id, 500),
        D1: () => devolver(s, id, { ...d, devolucionId: `p1-${id}`, monto: 200 }),
        D: () => devolver(s, id, { ...d, devolucionId: `p2-${id}` }),
      };
      // Los rechazos (en proceso, ya devuelta) son parte del caso; al final llega el cobro y se reintenta todo.
      for (const paso of [...pasos, 'C', 'D1', 'D', 'D'] as Paso[]) {
        await hacer[paso]().catch((e: { status?: number }) => {
          if (!e.status) throw e;
        });
      }
      const o = await cerrada(orden.id);
      const sinEspejo = await prisma.posDevolucion.aggregate({
        _sum: { monto: true, espejado: true },
        where: { organizationId: s.org.id, clientSaleId: id },
      });
      const salio =
        o.refunds.reduce((t, r) => t + Number(r.amount), 0) +
        Number(sinEspejo._sum.monto ?? 0) -
        Number(sinEspejo._sum.espejado ?? 0);
      expect([pasos.join(' '), salio, o.status]).toEqual([pasos.join(' '), 500, 'CANCELLED']);
    }
    expect((await porDevolver(s)).count).toBe(0);
  }, 180_000);

  const efectivo = (s: Seed, id: string) => ({ ...venta(s, id), paymentMethod: 'CASH' as never });
  const conUnToque = (s: Seed, id: string, extra: Record<string, unknown> = {}, quien = yo) =>
    devolver(s, id, { delCajon: true, ...extra }, quien);
  const otroTurno = (terminalId: string, cashierId = 'caja-1') =>
    prisma.posCashierSession.create({ data: { terminalId, cashierId } });

  /** La caja cobró 450 en efectivo y el boleto ya vale 500: el servidor la rechaza y no queda orden. */
  async function rechazada(s: Seed, forma: 'CASH' | 'CARD' = 'CASH', anotada = 450) {
    const id = clave();
    await anotar(s, id, { forma, monto: anotada });
    await expect(
      cobrar(s, { ...venta(s, id), paymentMethod: forma as never, expectedTotal: 450 })
    ).rejects.toMatchObject(rechazo(409, 'VENTA_POR_DEVOLVER'));
    expect(await ordenes(s, id)).toBe(0);
    return id;
  }

  it('un toque, sin orden: rechazada en efectivo, mismo cajero y turno; entrada y salida dan cero', async () => {
    const s = await seed();
    const id = await rechazada(s);
    expect(await conUnToque(s, id)).toMatchObject({ estado: 'DEVUELTA', monto: 450 });
    expect(await devolucionesDe(s, id)).toMatchObject([
      { sessionId: s.turno.id, efectivoSinPin: true, porRegistrar: false, userId: 'caja-1' },
    ]);
    expect(await resumen(s)).toMatchObject({
      expectedCash: 0,
      efectivoSinBoleto: 450,
      devueltoEnCaja: 450,
      devolucionesSinPin: 1,
      devolucionesPorRegistrar: 0,
    });
    expect(await services().caja.endCashierSession(s.turno.id, 'caja-1', 0)).toMatchObject({
      status: 'CLOSED',
      devolucionesSinPin: 1,
      variance: 0,
    });
  });

  it('un toque con el 409 real de «registrada para reembolso»: se cierra la orden y el corte queda en cero', async () => {
    const s = await seed();
    const id = clave();
    const espia = jest
      .spyOn(
        OrdersService.prototype as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
        'claimGeneralAdmissionTicket'
      )
      .mockImplementation(async () => {
        throw new Prisma.PrismaClientKnownRequestError('deadlock', {
          code: 'P2034',
          clientVersion: 'test',
        });
      });
    try {
      await expect(
        cobrar(s, { ...efectivo(s, id), expectedTotal: 500 })
      ).rejects.toMatchObject(rechazo(409, 'SETTLEMENT_REFUND_REQUIRED'));
    } finally {
      espia.mockRestore();
    }
    expect(await conUnToque(s, id)).toMatchObject({ estado: 'DEVUELTA' });
    const orden = await prisma.order.findFirstOrThrow({
      where: { organizationId: s.org.id, clientSaleId: id },
      select: { id: true },
    });
    expect(await cerrada(orden.id)).toMatchObject({
      status: 'CANCELLED',
      refunds: [{ status: 'COMPLETED' }],
    });
    expect(await resumen(s)).toMatchObject({
      expectedCash: 0,
      efectivoSinBoleto: 500,
      devueltoEnCaja: 500,
      devolucionesSinPin: 1,
    });
  });

  it('un toque no: la venta que liberó el gerente pide su PIN', async () => {
    const s = await seed();
    const id = clave();
    const espia = jest
      .spyOn(
        OrdersService.prototype as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
        'claimGeneralAdmissionTicket'
      )
      .mockImplementation(async () => {
        throw new Prisma.PrismaClientKnownRequestError('deadlock', {
          code: 'P2034',
          clientVersion: 'test',
        });
      });
    try {
      await expect(
        cobrar(s, { ...efectivo(s, id), expectedTotal: 500 })
      ).rejects.toMatchObject(rechazo(409, 'SETTLEMENT_REFUND_REQUIRED'));
    } finally {
      espia.mockRestore();
    }
    await services().caja.reviewSale(
      { terminalId: s.terminal.id, clientSaleId: id, managerPin: PIN, cashToRefund: 500 },
      s.org.id,
      'gerente-1'
    );
    await expect(conUnToque(s, id)).rejects.toMatchObject(rechazo(400, 'PIN_GERENTE_REQUERIDO'));
    expect(await prisma.posDevolucion.count({ where: { clientSaleId: id } })).toBe(0);
  });

  it('un toque: cada condición que falta pide el PIN de gerente y no asienta nada', async () => {
    const s = await seed(20);
    const otraCaja = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: 'Caja 2', locationName: 'Puerta' },
    });
    await otroTurno(otraCaja.id);
    const orden = async (como: ComoOrden = {}) => {
      const id = clave();
      const o = await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH', ...como });
      return { id, o };
    };
    const pide = async (
      caso: string,
      id: string,
      extra: Record<string, unknown> = {},
      quien = yo
    ) => {
      const r = await conUnToque(s, id, extra, quien).then(
        () => 'devuelta',
        (e: { response?: { code?: string } }) => e.response?.code
      );
      expect([caso, r, await devolucionesDe(s, id)]).toEqual([caso, 'PIN_GERENTE_REQUERIDO', []]);
    };
    // El mismo caso, completo, sí pasa.
    expect(await conUnToque(s, (await orden()).id)).toMatchObject({ estado: 'DEVUELTA' });

    await pide('tarjeta', (await orden({ method: 'CARD', gateway: 'BANORTE' })).id);
    const mixta = await orden();
    await prisma.order.update({
      where: { id: mixta.o.id },
      data: {
        posOps: {
          ...(mixta.o.posOps as object),
          mixed: true,
          paymentParts: [
            { method: 'CASH', amount: 200 },
            { method: 'CARD', amount: 300 },
          ],
        },
      },
    });
    await pide('mixta', mixta.id);
    await pide('otro cajero', (await orden()).id, {}, otro);
    await pide('otra caja', (await orden()).id, { terminalId: otraCaja.id });
    await pide('monto parcial', (await orden()).id, { monto: 200 });
    await pide('orden sin la marca de la caja', (await orden({ sinMarca: true })).id);

    const reembolsada = await orden();
    await prisma.refund.create({
      data: {
        orderId: reembolsada.o.id,
        amount: 100,
        status: 'COMPLETED',
        reason: 'TICKET_NOT_RECEIVED',
        requestedBy: 'admin',
      },
    });
    await pide('ya tiene un reembolso', reembolsada.id);

    const conBoleto = await orden();
    const item = await prisma.orderItem.create({
      data: {
        orderId: conBoleto.o.id,
        offerId: s.offer.id,
        quantity: 1,
        unitPrice: 500,
        unitFees: 0,
        subtotal: 500,
      },
    });
    const libre = await prisma.ticket.findFirstOrThrow({
      where: { eventId: s.event.id, orderItemId: null },
    });
    await prisma.ticket.update({ where: { id: libre.id }, data: { orderItemId: item.id } });
    await pide('tiene un boleto', conBoleto.id);

    const anotada = clave();
    await anotar(s, anotada, { forma: 'CASH' });
    await pide('anotada y nunca rechazada', anotada);
    await pide('rechazada con tarjeta', await rechazada(s, 'CARD'));
    await pide('rechazada, pero la venta decía otra cifra', await rechazada(s, 'CASH', 500));

    const deAntes = (await orden()).id;
    const sinOrden = await rechazada(s);
    await cerrarTurno(s);
    await pide('sin turno abierto', deAntes);
    await otroTurno(s.terminal.id);
    await pide('otro turno, con orden', deAntes);
    await pide('otro turno, sin orden', sinOrden);
  });

  it('«ya se resolvió» con el turno que cobró cerrado: el efectivo sale del de ahora y el cerrado no cambia', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH' });
    await cerrarTurno(s);
    const siguiente = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-1', metadata: { openingCash: 1000 } },
    });
    await services().caja.resolvePendingSale(
      {
        terminalId: s.terminal.id,
        clientSaleId: id,
        managerPin: PIN,
        motivo: MOTIVO,
        sessionId: siguiente.id,
        total: 500,
        forma: 'CASH',
      },
      s.org.id,
      'caja-1'
    );
    expect(await devolucionesDe(s, id)).toMatchObject([{ sessionId: siguiente.id }]);
    expect(await resumen(s, siguiente.id)).toMatchObject({
      expectedCash: 500,
      devueltoEnCaja: 500,
    });
    expect(await resumen(s)).toMatchObject({ expectedCash: 500, devueltoEnCaja: 0 });
  });

  it('cobrado en un turno ya cerrado y devuelto con PIN: sale del cajón de ahora, y el cerrado queda igual', async () => {
    const s = await seed();
    const id = clave();
    await anotar(s, id, { forma: 'CASH', monto: 3000 });
    expect(await resumen(s)).toMatchObject({ expectedCash: 3000 });
    await cerrarTurno(s);
    const ahora = await prisma.posCashierSession.create({
      data: { terminalId: s.terminal.id, cashierId: 'caja-1', metadata: { openingCash: 5000 } },
    });
    const suya = { delCajon: true, motivo: MOTIVO };
    await expect(devolver(s, id, suya)).rejects.toMatchObject(
      rechazo(400, 'PIN_GERENTE_REQUERIDO')
    );
    await devolver(s, id, { ...suya, managerPin: PIN });
    expect(await devolucionesDe(s, id)).toMatchObject([{ sessionId: ahora.id }]);
    expect(await resumen(s, ahora.id)).toMatchObject({ expectedCash: 2000, devueltoEnCaja: 3000 });
    expect(await resumen(s)).toMatchObject({ expectedCash: 3000, devueltoEnCaja: 0 });
  });

  it('con el turno cerrado no se anota ni se declara sin gerente', async () => {
    const s = await seed();
    await cerrarTurno(s);
    const id = clave();
    await expect(anotar(s, id, { forma: 'CASH' })).rejects.toMatchObject(
      rechazo(400, 'TURNO_CERRADO')
    );
    const conGerente = clave();
    expect(await anotar(s, conGerente, { forma: 'CASH', managerPin: PIN })).toMatchObject({
      estado: 'SIN_REGISTRAR',
    });
    expect(await fila(s, conGerente)).toMatchObject({ registraDevoluciones: false });
    const declarada = {
      monto: 500,
      forma: 'CASH',
      sessionId: s.turno.id,
      delCajon: true,
      motivo: MOTIVO,
    };
    await expect(devolver(s, id, declarada)).rejects.toMatchObject(
      rechazo(400, 'PIN_GERENTE_REQUERIDO')
    );
    expect(await fila(s, id)).toBeNull();
    await devolver(s, id, { ...declarada, managerPin: PIN });
    expect(await devolucionesDe(s, id)).toMatchObject([{ sessionId: null }]);
  });

  it('la señal «registra lo que devuelve» no la pone el servidor', async () => {
    const s = await seed();
    const id = clave();
    await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH', vieja: true });
    await devolver(s, id, { motivo: MOTIVO, managerPin: PIN });
    expect(await fila(s, id)).toMatchObject({ registraDevoluciones: false });
    expect(await resumen(s)).toMatchObject({ expectedCash: 0, efectivoSinBoleto: 0 });
  });

  it('tarjeta que cobró de más sin «Ya cobré»: la deuda queda escrita y el corte la cuenta', async () => {
    const s = await seed();
    const id = clave();
    await expect(
      services().caja.quickCheckout(
        s.terminal.id,
        s.turno.id,
        {
          ...venta(s, id),
          paymentMethod: 'CASH' as never,
          registraDevoluciones: true,
          paymentParts: [
            { method: 'CARD' as const, amount: 600 },
            { method: 'CASH' as const, amount: 100 },
          ],
        },
        s.org.id,
        { actorId: 'caja-1' }
      )
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'VENTA_POR_DEVOLVER', refundAmount: 700, paymentMethod: 'MIXED' },
    });
    expect(await fila(s, id)).toMatchObject({ estado: 'POR_DEVOLVER', cerradaPor: 'SERVIDOR' });
    expect(await resumen(s)).toMatchObject({
      efectivoSinBoleto: 100,
      devolucionesPorRegistrar: 700,
    });
    await expect(cobrar(s, registra(venta(s, id)))).rejects.toMatchObject({
      status: 409,
      response: { code: 'VENTA_POR_DEVOLVER', refundAmount: 700 },
    });
    await expect(conUnToque(s, id)).rejects.toMatchObject(rechazo(400, 'PIN_GERENTE_REQUERIDO'));
  });

  describe('un cobro sin respuesta no se vuelve dos ventas', () => {
    const cobrarCon = (
      s: Seed,
      id: string,
      holdIds: string[],
      ventasSinRespuesta?: string[],
      paymentMethod: 'CASH' | 'CARD' = 'CASH'
    ) =>
      services().caja.quickCheckout(
        s.terminal.id,
        s.turno.id,
        registra({ ...venta(s, id, holdIds), paymentMethod, ventasSinRespuesta }),
        s.org.id,
        { actorId: 'caja-1' }
      );
    const ensayarCon = (s: Seed, holdIds: string[], ventasSinRespuesta?: string[]) =>
      services().caja.ensayarCobro(
        s.terminal.id,
        s.turno.id,
        { ...venta(s, clave(), holdIds), ventasSinRespuesta },
        s.org.id,
        'caja-1'
      );
    const enTotal = (s: Seed) => prisma.order.count({ where: { organizationId: s.org.id } });

    it('los mismos lugares con otra clave: dice en qué venta quedaron, no «vencido»', async () => {
      const s = await seed();
      const lugares = await apartar(s);
      const hecha = await cobrarCon(s, clave(), lugares);
      const yaVendidos = {
        status: 422,
        response: { code: 'HOLDS_ALREADY_SOLD', publicId: hecha.publicId, paymentMethod: 'CASH' },
      };
      await expect(cobrarCon(s, clave(), lugares, undefined, 'CARD')).rejects.toMatchObject(
        yaVendidos
      );
      await expect(ensayarCon(s, lugares)).rejects.toMatchObject(yaVendidos);
      expect(await enTotal(s)).toBe(1);
    });

    it('un apartado vencido sigue contestando «vencido»', async () => {
      const s = await seed();
      const lugares = await apartar(s);
      await prisma.seatHold.updateMany({
        where: { id: { in: lugares } },
        data: { status: 'RELEASED' },
      });
      await expect(cobrarCon(s, clave(), lugares)).rejects.toMatchObject({
        status: 400,
        message: 'Some holds expired or missing',
      });
    });

    it('la anterior sí quedó: ni se ensaya ni se cobra la nueva, y sin esa clave ya se puede', async () => {
      const s = await seed();
      const anterior = clave();
      const hecha = await cobrarCon(s, anterior, await apartar(s));
      const otros = await apartar(s);
      const quedo = {
        status: 409,
        response: {
          code: 'VENTA_ANTERIOR_REGISTRADA',
          clientSaleId: anterior,
          publicId: hecha.publicId,
          paymentMethod: 'CASH',
        },
      };
      await expect(ensayarCon(s, otros, [anterior])).rejects.toMatchObject(quedo);
      await expect(cobrarCon(s, clave(), otros, [anterior])).rejects.toMatchObject(quedo);
      expect(await enTotal(s)).toBe(1);
      await cobrarCon(s, clave(), otros);
      expect(await enTotal(s)).toBe(2);
    });

    it('la anterior nunca llegó: se cobra la nueva y la vieja ya no entra tarde', async () => {
      const s = await seed();
      const anterior = clave();
      const suyos = await apartar(s);
      await cobrarCon(s, clave(), await apartar(s), [anterior]);
      expect(await fila(s, anterior)).toMatchObject({ estado: 'ANULADA', sinCobro: true });
      await expect(cobrarCon(s, anterior, suyos)).rejects.toMatchObject({ status: 409 });
      expect(await ordenes(s, anterior)).toBe(0);
      expect(await enTotal(s)).toBe(1);
    });

    it('la vieja y la nueva a la vez: queda una sola venta', async () => {
      const s = await seed();
      const anterior = clave();
      const [suyos, otros] = [await apartar(s), await apartar(s)];
      await Promise.allSettled([
        cobrarCon(s, anterior, suyos),
        cobrarCon(s, clave(), otros, [anterior]),
      ]);
      expect(await enTotal(s)).toBe(1);
    });

    it('la que la terminal ya cobró no se cierra sin cobro', async () => {
      const s = await seed();
      const anterior = clave();
      await anotar(s, anterior);
      await cobrarCon(s, clave(), await apartar(s), [anterior]);
      expect(await fila(s, anterior)).toMatchObject({ sinCobro: false, cerradaEn: null });
    });

    it('la de otro cajero no se dice', async () => {
      const s = await seed();
      const ajena = clave();
      await cobrarCon(s, ajena, await apartar(s));
      await prisma.order.updateMany({
        where: { organizationId: s.org.id, clientSaleId: ajena },
        data: { cashierId: 'caja-2' },
      });
      await cobrarCon(s, clave(), await apartar(s), [ajena]);
      expect(await enTotal(s)).toBe(2);
    });
  });

  it('un reembolso parcial del panel resta su parte, no la venta entera', async () => {
    const s = await seed();
    const id = clave();
    const o = await ordenPorDevolver(s, id, 500, { method: 'CASH', gateway: 'CASH' });
    await prisma.refund.create({
      data: {
        orderId: o.id,
        amount: 200,
        status: 'COMPLETED',
        reason: 'TICKET_NOT_RECEIVED',
        requestedBy: 'admin',
      },
    });
    expect(await resumen(s)).toMatchObject({ efectivoSinBoleto: 300, expectedCash: 300 });
  });

  it('una venta que se anota mientras se cierra el turno tampoco se queda fuera del corte', async () => {
    const s = await seed();
    const acaba = (p: Promise<unknown>) => Promise.allSettled([p]).then(([r]) => r!);
    let cierre!: Promise<PromiseSettledResult<unknown>>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "PosCashierSession" WHERE id = ${s.turno.id} FOR SHARE`;
        cierre = acaba(services().caja.endCashierSession(s.turno.id, 'caja-1', 0));
        for (let i = 0; i < 600; i += 1) {
          const [f] = await prisma.$queryRaw<Array<{ n: number }>>`
            SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'
               AND query LIKE '%"PosCashierSession"%'`;
          if (f!.n >= 1) break;
          await new Promise((r) => setTimeout(r, 25));
        }
        await tx.posVenta.create({
          data: {
            organizationId: s.org.id,
            clientSaleId: clave(),
            terminalId: s.terminal.id,
            sessionId: s.turno.id,
            cashierId: 'caja-1',
            monto: 100,
            efectivo: 100,
            forma: 'CASH',
            holdIds: [],
            registraDevoluciones: true,
          },
        });
      },
      { timeout: 30_000 }
    );
    expect(await cierre).toMatchObject({
      status: 'rejected',
      reason: { status: 400, response: { code: 'CORTE_CAMBIO' } },
    });
  });
});
