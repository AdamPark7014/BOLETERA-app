import { randomBytes } from 'node:crypto';
import { HoldStatus, OrderStatus, PrismaClient, SalesChannel } from '@prisma/client';
import { getProvider, initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { heldCeiling, heldQuotes, holdQuote } from '../../common/charges/held-quote';
import { alargarParaCobro } from '../../common/hold-payment-window';
import { ratesFromSettings } from '../../common/pricing-rates';
import { AdminService } from '../admin/admin.service';
import { reclaimExpiredHoldsForEvent } from '../inventory/reclaim-expired-holds';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentService } from '../payment/payment.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { PricingService } from '../pricing/pricing.service';
import { OrdersService } from './orders.service';

/**
 * El apartado «en pago» contra Postgres (25-12-2026): mientras un cobro real está en curso, ni el barrido ni otra compra
 * toman los lugares, con un tope absoluto de 45 min desde que se apartaron. Un cobro que llega tarde y ya no tiene lugar
 * queda «por devolver», con correo al comprador y sin cerrarse hasta que alguien confirme la devolución con su referencia.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);
// Secreto de prueba: firmar el acceso del comprador lo exige. No es de ningún ambiente.
process.env.JWT_SECRET ??= randomBytes(48).toString('base64');

const RUN = Date.now().toString(36);
const MIN = 60_000;
const DAY = 86_400_000;

suite('Apartado en pago · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;
  const avisos = {
    enqueueOrderConfirmation: jest.fn(async () => undefined),
    enqueuePendingRefund: jest.fn(async () => undefined),
    enqueueRefundNotification: jest.fn(async () => undefined),
  };

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const eventIds = (
        await prisma.event.findMany({ where: { organizationId: id }, select: { id: true } })
      ).map((e) => e.id);
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, userId: true, paymentId: true },
      });
      const orderIds = orders.map((o) => o.id);
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.refund.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.flatMap((o) => (o.paymentId ? [o.paymentId] : [])) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.posCashierSession.deleteMany({ where: { terminal: { organizationId: id } } });
      await prisma.posTerminal.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      const venues = await prisma.venue.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.venueLayout.deleteMany({ where: { venueId: { in: venues.map((v) => v.id) } } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } }).catch(() => undefined);
    }
    const gente = { email: { endsWith: `@pago-${RUN}.test` } };
    // Base desechable: si algo más apunta a la cuenta de prueba, se queda.
    await prisma.user.deleteMany({ where: gente }).catch(() => undefined);
    await prisma.$disconnect();
  }, 120_000);

  /** Una butaca, apartada hace `edadMin` y a la que le quedan `quedaMin`. */
  async function seed({ edadMin = 0, quedaMin = 1 }: { edadMin?: number; quedaMin?: number } = {}) {
    seq += 1;
    const slug = `pago-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@pago-${RUN}.test`, country: 'MX' },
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
        status: 'SCHEDULED',
        startsAt: new Date(Date.now() + 30 * DAY),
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
        totalQuantity: 1,
        remainingQuantity: 1,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 30 * DAY),
      },
    });
    const layout = await prisma.venueLayout.create({
      data: { venueId: venue.id, name: slug, mapData: {} },
    });
    const section = await prisma.section.create({
      data: { layoutId: layout.id, name: 'VIP', slug: `${slug}-vip` },
    });
    const seatId = (
      await prisma.seat.create({ data: { sectionId: section.id, label: '1', x: 0, y: 0 } })
    ).id;
    const ticket = await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, seatId, status: 'HELD', code: `${slug}-1` },
    });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
        seatId,
        offerId: offer.id,
        sessionId: `ses-${slug}`,
        createdAt: new Date(Date.now() - edadMin * MIN),
        expiresAt: new Date(Date.now() + quedaMin * MIN),
      },
    });
    return { slug, org, event, offer, seatId, ticket, hold };
  }
  type Caso = Awaited<ReturnType<typeof seed>>;

  /** Pasa el tiempo: se recorre el apartado al pasado, que es lo que ven los barridos. */
  async function pasan(s: Caso, minutos: number) {
    const holds = await prisma.seatHold.findMany({ where: { eventId: s.event.id } });
    for (const h of holds) {
      await prisma.seatHold.update({
        where: { id: h.id },
        data: {
          createdAt: new Date(h.createdAt.getTime() - minutos * MIN),
          expiresAt: new Date(h.expiresAt.getTime() - minutos * MIN),
        },
      });
    }
  }
  const barrer = (s: Caso) => reclaimExpiredHoldsForEvent(prisma, s.event.id);
  const boleto = async (s: Caso) =>
    (await prisma.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } })).status;
  const apartado = async (s: Caso) =>
    prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } });
  const quedanMin = async (s: Caso) => ((await apartado(s)).expiresAt.getTime() - Date.now()) / MIN;

  /** La cuenta de cobro en línea (ventana de la pasarela): abre el cobro y el aviso llega después. */
  const pasarela = (falla = false) => ({
    accountForSale: jest.fn(async () => ({ id: 'cuenta-prueba', testMode: true })),
    provider: {
      createIntent: jest.fn(async (x: { orderId: string }) => {
        if (falla) throw new Error('la pasarela no respondió');
        return {
          intentId: `cobro-${x.orderId}`,
          externalId: `cobro-${x.orderId}`,
          status: 'requires_action',
          redirectUrl: 'https://pago.invalid/ventana',
          metadata: {},
        };
      }),
    },
  });

  function orders(gateways: unknown = pasarela(), precios?: unknown) {
    return new OrdersService(
      prisma as never,
      (precios as never) ??
        ({
          calculatePrice: jest.fn(async () => ({
            subtotal: 100,
            fees: 0,
            taxes: 0,
            total: 100,
            discount: 0,
            lines: [],
            breakdown: { appliedRules: [] },
          })),
        } as never),
      {
        analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
      } as never,
      avisos as never,
      new AuditService(prisma as never),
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
  }

  const payments = () =>
    new PaymentService(
      prisma as never,
      avisos as never,
      { awardLoyaltyForPaidOrder: jest.fn(async () => undefined) } as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );

  const comprar = (
    s: Caso,
    extra: Record<string, unknown> = {},
    gateways?: unknown,
    precios?: unknown
  ) =>
    orders(gateways, precios).createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [s.hold.id],
      buyerEmail: `ana-${s.slug}@pago-${RUN}.test`,
      buyerName: 'Ana',
      paymentMethod: 'CARD',
      channel: SalesChannel.WEB,
      idempotencyKey: `${s.slug}-a`,
      ...extra,
    } as never);
  const orden = (s: Caso) =>
    prisma.order.findFirstOrThrow({
      where: { eventId: s.event.id },
      orderBy: { createdAt: 'asc' },
    });
  const avisoDelBanco = async (s: Caso) => {
    const o = await orden(s);
    return payments().completeOrder(o.id, `cobro-${o.id}`, { amount: 100, currency: 'MXN' });
  };

  it('pagar tarda más que el apartado: el barrido no suelta la butaca y el cobro entrega el boleto', async () => {
    const s = await seed({ quedaMin: 1 });
    await comprar(s);
    // Orden e intent dicen la misma hora que el apartado.
    const abierta = await orden(s);
    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { orderId: abierta.id } });
    expect(abierta.expiresAt).toEqual((await apartado(s)).expiresAt);
    expect(intent.expiresAt).toEqual((await apartado(s)).expiresAt);
    await pasan(s, 8);
    await barrer(s);
    expect((await apartado(s)).status).toBe(HoldStatus.ACTIVE);
    expect(await boleto(s)).toBe('HELD');
    await avisoDelBanco(s);
    expect((await orden(s)).status).toBe(OrderStatus.COMPLETED);
    expect(await boleto(s)).toBe('SOLD');
  });

  it('dos compradores por el mismo lugar: mientras el primero paga, el segundo no lo puede tomar', async () => {
    const s = await seed({ quedaMin: 1 });
    await comprar(s);
    await pasan(s, 5);
    await barrer(s);
    // Otro comprador solo lo consigue si el boleto vuelve a estar libre.
    const libres = await prisma.ticket.count({
      where: { eventId: s.event.id, seatId: s.seatId, status: 'AVAILABLE' },
    });
    expect(libres).toBe(0);
  });

  it('pago abandonado: al vencer el límite, el lugar regresa a la venta', async () => {
    const s = await seed({ quedaMin: 1 });
    await comprar(s);
    await pasan(s, 10);
    await barrer(s);
    expect(await boleto(s)).toBe('HELD');
    await pasan(s, 6);
    await barrer(s);
    expect((await apartado(s)).status).toBe(HoldStatus.EXPIRED);
    expect(await boleto(s)).toBe('AVAILABLE');
  });

  it('tope absoluto de 45 min: empezar a pagar no alarga más allá, se reintente lo que se reintente', async () => {
    const s = await seed({ edadMin: 40, quedaMin: 1 });
    await comprar(s);
    const h = await apartado(s);
    expect(h.expiresAt.getTime()).toBeLessThanOrEqual(h.createdAt.getTime() + 45 * MIN);
    expect(await quedanMin(s)).toBeGreaterThan(4);
  });

  it('repetir la misma compra (abrir o recargar el pago) no vuelve a alargar', async () => {
    const s = await seed({ quedaMin: 1 });
    await comprar(s);
    await pasan(s, 6);
    const antes = (await apartado(s)).expiresAt.getTime();
    await comprar(s);
    expect((await apartado(s)).expiresAt.getTime()).toBe(antes);
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(1);
  });

  it('si la pasarela falla, el apartado no queda por debajo del reloj que ya veía el comprador', async () => {
    const s = await seed({ quedaMin: 30 });
    const antes = (await apartado(s)).expiresAt.getTime();
    await expect(comprar(s, {}, pasarela(true))).rejects.toThrow('la pasarela no respondió');
    expect((await apartado(s)).expiresAt.getTime()).toBeGreaterThanOrEqual(antes);
    expect((await apartado(s)).status).toBe(HoldStatus.ACTIVE);
  });

  it('si la pasarela no abre, el apartado vuelve a lo que tenía: no se queda con los 15 min del cobro', async () => {
    const s = await seed({ quedaMin: 3 });
    const antes = (await apartado(s)).expiresAt.getTime();
    await expect(comprar(s, {}, pasarela(true))).rejects.toThrow('la pasarela no respondió');
    expect((await apartado(s)).expiresAt.getTime()).toBe(antes);
  });

  it('OXXO que no se pudo abrir a los 40 min: tampoco pasa de 45 desde que se apartó', async () => {
    const s = await seed({ edadMin: 40, quedaMin: 2 });
    const antes = (await apartado(s)).expiresAt.getTime();
    const banorte = getProvider('banorte', 'WEB') as unknown as {
      requiresAsyncCapture: (x: unknown) => boolean;
      createIntent: (x: unknown) => Promise<unknown>;
    };
    jest.spyOn(banorte, 'requiresAsyncCapture').mockReturnValue(true);
    jest.spyOn(banorte, 'createIntent').mockRejectedValue(new Error('sin referencia'));
    await expect(comprar(s, { paymentMethod: 'OXXO' })).rejects.toThrow();
    const h = await apartado(s);
    expect(h.expiresAt.getTime()).toBeGreaterThanOrEqual(antes);
    expect(h.expiresAt.getTime()).toBeLessThanOrEqual(h.createdAt.getTime() + 45 * MIN);
  });

  it('la venta de caja alarga 5 min (la terminal está enfrente), no los 15 del comprador en línea', async () => {
    const s = await seed({ quedaMin: 0.5 });
    const banorte = getProvider('banorte', 'TAQUILLA') as unknown as {
      requiresAsyncCapture: (x: unknown) => boolean;
      createIntent: (x: unknown) => Promise<unknown>;
      capture: (a: unknown, b: unknown) => Promise<unknown>;
    };
    jest.spyOn(banorte, 'requiresAsyncCapture').mockReturnValue(false);
    jest.spyOn(banorte, 'createIntent').mockResolvedValue({ intentId: 'i', externalId: 'i' });
    // Captura sin respuesta: la orden sigue en curso y el apartado conserva el plazo del cobro.
    jest.spyOn(banorte, 'capture').mockRejectedValue(new Error('la terminal no contestó'));
    await expect(
      comprar(s, { channel: SalesChannel.TAQUILLA, idempotencyKey: `${s.slug}-caja` })
    ).rejects.toThrow('la terminal no contestó');
    expect(await quedanMin(s)).toBeGreaterThan(4);
    expect(await quedanMin(s)).toBeLessThanOrEqual(5);
  });

  it('OXXO que no se pudo abrir: se acorta, pero nunca por debajo de lo que ya veía', async () => {
    const s = await seed({ quedaMin: 30 });
    const antes = (await apartado(s)).expiresAt.getTime();
    const banorte = getProvider('banorte', 'WEB') as unknown as {
      requiresAsyncCapture: (x: unknown) => boolean;
      createIntent: (x: unknown) => Promise<unknown>;
    };
    jest.spyOn(banorte, 'requiresAsyncCapture').mockReturnValue(true);
    jest.spyOn(banorte, 'createIntent').mockRejectedValue(new Error('sin referencia'));
    await expect(comprar(s, { paymentMethod: 'OXXO' })).rejects.toThrow();
    expect((await apartado(s)).expiresAt.getTime()).toBeGreaterThanOrEqual(antes);
    expect(await quedanMin(s)).toBeLessThan(31);
  });

  it('el aviso del banco llega tarde y la butaca ya es de otro: por devolver, con correo y en el panel', async () => {
    const s = await seed({ quedaMin: 1 });
    await comprar(s);
    await pasan(s, 16);
    await barrer(s);
    // Otra persona la compra.
    await prisma.ticket.update({
      where: { id: s.ticket.id },
      data: { status: 'SOLD', buyerEmail: `otro-${s.slug}@pago-${RUN}.test` },
    });
    await expect(avisoDelBanco(s)).rejects.toThrow();
    const o = await orden(s);
    expect(o.status).toBe(OrderStatus.PENDING_REFUND);
    expect(avisos.enqueuePendingRefund).toHaveBeenCalledWith(o.id, o.buyerEmail, 100, 'MXN');

    const admin = new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    );
    const porDevolver = await admin.porDevolver(s.org.id);
    expect(porDevolver).toMatchObject({ count: 1, amounts: [{ currency: 'MXN', amount: 100 }] });
    expect(Date.parse(porDevolver.since!)).toBeLessThanOrEqual(Date.now());

    const refund = await prisma.refund.create({
      data: { orderId: o.id, amount: '100', status: 'PENDING', requestedBy: 'soporte' },
    });
    await payments().completeManualRefund(refund.id, 'soporte', 'PORTAL-123', s.org.id);
    // Sin boletos, una orden devuelta completa se cierra como CANCELLED (ya era así) y sale de «por devolver».
    expect((await orden(s)).status).toBe(OrderStatus.CANCELLED);
    const cerrada = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
    expect(cerrada).toMatchObject({ status: 'COMPLETED', notes: 'Banorte ref: PORTAL-123' });
    expect((await admin.porDevolver(s.org.id)).count).toBe(0);
  });

  /** El aviso del banco llega tarde y la butaca ya es de otro: la orden queda «por devolver». */
  async function porDevolverTrasAvisoTarde(s: Caso, canal?: SalesChannel) {
    await comprar(s);
    if (canal) {
      await prisma.order.updateMany({ where: { eventId: s.event.id }, data: { channel: canal } });
    }
    await pasan(s, 16);
    await barrer(s);
    await prisma.ticket.update({
      where: { id: s.ticket.id },
      data: { status: 'SOLD', buyerEmail: `otro-${s.slug}@pago-${RUN}.test` },
    });
    await expect(avisoDelBanco(s)).rejects.toThrow();
    const o = await orden(s);
    expect(o.status).toBe(OrderStatus.PENDING_REFUND);
    return o;
  }

  it('en caja no se manda el correo de «no pudimos darte tus boletos», llegue por donde llegue', async () => {
    await porDevolverTrasAvisoTarde(await seed({ quedaMin: 1 }), SalesChannel.TAQUILLA);
    expect(avisos.enqueuePendingRefund).not.toHaveBeenCalled();
  });

  it('cerrar sin referencia se acepta y queda marcado para revisar, con quién y cuándo', async () => {
    const s = await seed({ quedaMin: 1 });
    const o = await porDevolverTrasAvisoTarde(s);
    const refund = await prisma.refund.create({
      data: { orderId: o.id, amount: '100', status: 'PENDING', requestedBy: 'soporte' },
    });

    await payments().completeManualRefund(refund.id, 'soporte', '  ', s.org.id);

    const cerrada = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
    expect(cerrada).toMatchObject({
      status: 'COMPLETED',
      processedBy: 'soporte',
      notes: 'Sin referencia: por revisar',
    });
    expect(cerrada.processedAt).not.toBeNull();
    const rastro = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'REFUND_MANUAL_COMPLETED', entityId: refund.id },
    });
    expect(rastro.metadata).toMatchObject({ processedBy: 'soporte', sinReferencia: true });
    expect((await orden(s)).status).toBe(OrderStatus.CANCELLED);
  });

  it('apartado alargado por el pago: conserva su foto y la orden cobra ese precio, no el de hoy', async () => {
    const s = await seed({ quedaMin: 1 });
    // Apartó cuando valía 80; la zona ya vale 100.
    const foto = holdQuote(80, 1, {}, ratesFromSettings(undefined));
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { quote: foto as never } });
    const precios = new PricingService(
      prisma as never,
      { log: jest.fn() } as never,
      {
        loyaltyChargeCode: jest.fn(async () => null),
        gatePromotionCode: jest.fn(async () => ({ blocked: false })),
      } as never,
      new ChargeRulesService(prisma as never)
    );
    const venta = { offerId: s.offer.id, channel: 'WEB', paymentMethod: 'CARD' };
    const hoy = await precios.calculatePrice({ eventId: s.event.id, quantity: 1, ...venta });
    const apartadoA = heldCeiling(
      heldQuotes([{ createdAt: s.hold.createdAt, quote: foto }])!,
      venta,
      () => 0
    ).total;
    expect(apartadoA).toBeLessThan(Number(hoy.total));
    // Un intento de cobro anterior ya lo había alargado.
    await prisma.$transaction((tx) => alargarParaCobro(tx, [s.hold.id]));
    await comprar(s, {}, undefined, precios);
    expect(Number((await orden(s)).totalAmount)).toBe(apartadoA);
    expect((await apartado(s)).quote).toEqual(foto);
  });

  it('caja: antes de abrir la terminal se confirma y se alarga; vencido, no se cobra', async () => {
    const s = await seed({ quedaMin: 0.5 });
    const user = await prisma.user.create({
      data: { email: `caja-${s.slug}@pago-${RUN}.test`, firstName: 'C', lastName: 'C' },
    });
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: `T-${s.slug}`, locationName: s.slug },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: user.id },
    });
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { cashierId: user.id, sessionId: turno.id, channel: SalesChannel.TAQUILLA },
    });
    const redis = {
      setJson: jest.fn(async () => true),
      getJson: jest.fn(async () => null),
      expire: jest.fn(async () => undefined),
      refreshLock: jest.fn(async () => true),
    };
    const inventory = new InventoryService(
      prisma as never,
      redis as never,
      {} as never,
      { assertAvailable: async () => undefined } as never,
      {} as never,
      {} as never
    );
    const yo = { caja: { cashierId: user.id, sessionId: turno.id } };
    const r = await inventory.renewHolds([s.hold.id], yo, { paraCobrar: true });
    expect(r.ttlSeconds).toBeGreaterThan(280);
    expect(r.ttlSeconds).toBeLessThanOrEqual(300);

    await pasan(s, 6);
    await expect(inventory.renewHolds([s.hold.id], yo, { paraCobrar: true })).rejects.toMatchObject(
      { response: { code: 'HOLD_EXPIRED' } }
    );
  });
});
