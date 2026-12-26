import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { PaymentService } from '../payment/payment.service';
import { OrdersService } from './orders.service';

/**
 * Venta de caja que cobró y no pudo emitir (25-12-2026). Quedaba «por devolver» SIN `Payment`: el panel decía «devolver
 * $0.00», ningún reembolso se podía asentar y una cortesía (que nunca tuvo dinero) quedaba igual. Contra Postgres.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base desechable (nombre terminado en `_test`).
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);

const RUN = Date.now().toString(36);

suite('Venta de caja fallida: el dinero que entró se puede devolver · contra Postgres', () => {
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
      const eventIds = (
        await prisma.event.findMany({ where: { organizationId: id }, select: { id: true } })
      ).map((e) => e.id);
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, paymentId: true },
      });
      const orderIds = orders.map((o) => o.id);
      await prisma.refund.deleteMany({ where: { orderId: { in: orderIds } } });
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
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Un boleto general ya apartado en caja. */
  async function seed() {
    seq += 1;
    const slug = `rr-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@rr.test`, country: 'MX' },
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
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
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
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await prisma.ticket.create({
      data: { code: `${slug}-t`, eventId: event.id, offerId: offer.id, status: 'HELD' },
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
    return { org, event, offer, holdIds: [hold.id] };
  }

  function orders() {
    const mudo = { enqueueOrderConfirmation: jest.fn(async () => undefined) };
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
      mudo as never,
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
      undefined
    );
    // La emisión falla siempre: el dinero ya está en la caja y no hay boleto que entregar.
    jest
      .spyOn(
        service as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
        'claimGeneralAdmissionTicket'
      )
      .mockRejectedValue(new Error('la emisión falló'));
    return service;
  }

  const payments = () =>
    new PaymentService(
      prisma as never,
      { enqueueRefundNotification: jest.fn(async () => undefined) } as never,
      {} as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );

  async function venta(s: Awaited<ReturnType<typeof seed>>, extra: Record<string, unknown> = {}) {
    const error = await orders()
      .createOrder({
        eventId: s.event.id,
        offerId: s.offer.id,
        holdIds: s.holdIds,
        buyerEmail: `caja-${s.event.id}@rr.test`,
        buyerName: 'Público',
        paymentMethod: 'CASH',
        channel: 'TAQUILLA' as never,
        idempotencyKey: `${s.event.id}-venta`,
        ...extra,
      } as never)
      .catch((e: unknown) => e as { getResponse: () => { code: string; message: string } });
    const order = await prisma.order.findFirstOrThrow({
      where: { eventId: s.event.id },
      include: { payment: true },
    });
    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { orderId: order.id } });
    return {
      respuesta: (error as { getResponse: () => { code: string; message: string } }).getResponse(),
      order,
      intent,
    };
  }

  const cupo = async (offerId: string) => {
    const o = await prisma.offer.findUniqueOrThrow({ where: { id: offerId } });
    return [o.soldQuantity, o.remainingQuantity];
  };

  it('con efectivo cobrado nace con su cobro y se puede devolver y asentar', async () => {
    const s = await seed();
    const { order } = await venta(s);
    expect(order.status).toBe('PENDING_REFUND');
    expect(order.payment).toMatchObject({ gateway: 'CASH', status: 'COMPLETED' });
    expect(Number(order.payment!.amount)).toBe(117.4);

    const solicitud = {
      orderId: order.id,
      reason: 'CUSTOMER_REQUEST',
      requestedBy: 'gerencia',
      idempotencyKey: `dev-${order.id}`,
    };
    const pedido = await payments().createRefund(solicitud);
    // Es efectivo: nadie manda nada al banco; una persona lo entrega y lo marca. La caja ya lo había pedido al fallar.
    expect(pedido.refund.status).toBe('PENDING');
    expect(pedido.nextStep).toMatch(/ya pidió devolver este efectivo/);
    const repetido = await payments().createRefund(solicitud);
    expect(repetido.nextStep).toBe(pedido.nextStep);
    await payments().completeManualRefund(pedido.refund.id, 'gerencia', 'RECIBO-1');

    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe('CANCELLED');
    expect(await cupo(s.offer.id)).toEqual([0, 50]);
  });

  it('una cortesía que no se pudo emitir nunca tuvo dinero: queda fallida, no «por devolver»', async () => {
    const s = await seed();
    const { respuesta, order, intent } = await venta(s, { isComp: true });
    expect(order.status).toBe('FAILED');
    expect(order.payment).toBeNull();
    expect(intent.status).toBe('FAILED');
    expect(respuesta.code).toBe('ORDER_FAILED');
    // Conciliación lee `order.settlement_failed` como «se cobró y faltan boletos»: esto no lo es.
    const rastro = await prisma.auditEvent.findMany({
      where: { entityId: order.id, action: { startsWith: 'order.' } },
      select: { action: true },
    });
    expect(rastro.map((r) => r.action)).toContain('order.issue_failed');
    expect(rastro.map((r) => r.action)).not.toContain('order.settlement_failed');
  });

  it.each(['CASH', 'CARD'])(
    'un cambio de boletos (%s) que falla no cobró el total: no queda nada «por devolver»',
    async (paymentMethod) => {
      const s = await seed();
      // En un cambio la caja solo cobra la diferencia; el boleto viejo y su cobro siguen siendo válidos.
      const { respuesta, order } = await venta(s, {
        paymentMethod,
        posOps: { exchangeOf: 'orden-vieja-1', clientSaleId: 'exch-orden-vieja-1' },
      });
      expect(order.status).toBe('FAILED');
      expect(order.payment).toBeNull();
      expect(respuesta.code).toBe('ORDER_FAILED');

      // Las que ya habían quedado «por devolver» (sin la marca) tampoco reciben un cobro que nunca entró.
      await prisma.order.update({
        where: { id: order.id },
        data: { status: 'PENDING_REFUND', posOps: { clientSaleId: 'exch-orden-vieja-1' } },
      });
      await prisma.paymentIntent.updateMany({
        where: { orderId: order.id },
        data: { status: 'COMPLETED' },
      });
      await expect(
        payments().recordSettledRefund({ orderId: order.id, requestedBy: 'gerencia' })
      ).rejects.toMatchObject({ status: 400 });
    }
  );

  it('una venta normal cuya llave empieza como la de un cambio sigue siendo una venta cobrada', async () => {
    const s = await seed();
    const { order } = await venta(s, { posOps: { clientSaleId: 'exch-lo-que-sea' } });
    expect(order.status).toBe('PENDING_REFUND');
    expect(Number(order.payment!.amount)).toBe(117.4);
  });

  it('con tarjeta, avisa que la caja ya pidió anular en la terminal y no manda nada solo', async () => {
    const s = await seed();
    const { order } = await venta(s, { paymentMethod: 'CARD' });
    expect(order.status).toBe('PENDING_REFUND');
    const pedido = await payments().createRefund({
      orderId: order.id,
      reason: 'CUSTOMER_REQUEST',
      requestedBy: 'gerencia',
    });
    expect(pedido.refund.status).toBe('PENDING');
    expect(pedido.nextStep).toMatch(/ya pidió anular este cobro en la terminal/);
  });

  it('la nota de quien pide la devolución no tapa el aviso de que la caja ya la pidió', async () => {
    const s = await seed();
    const { order } = await venta(s);
    const pedido = await payments().createRefund({
      orderId: order.id,
      reason: 'CUSTOMER_REQUEST',
      requestedBy: 'gerencia',
      notes: 'Vino el cliente',
    });
    const guardado = await prisma.refund.findUniqueOrThrow({ where: { id: pedido.refund.id } });
    // Quien la cierra después desde la cola solo ve la nota.
    expect(guardado.notes).toMatch(/Vino el cliente/);
    expect(guardado.notes).toMatch(/ya pidió devolver este efectivo/);
  });

  it('en un pago mixto, una devolución parcial pide ese importe y no el total de cada vía', async () => {
    const s = await seed();
    const { order } = await venta(s, {
      posOps: {
        paymentParts: [
          { method: 'CASH', amount: 17.4 },
          { method: 'CARD', amount: 100 },
        ],
      },
    });
    const pedido = await payments().createRefund({
      orderId: order.id,
      reason: 'CUSTOMER_REQUEST',
      requestedBy: 'gerencia',
      amount: 50,
    });
    expect(pedido.nextStep).toMatch(/ya pidió devolver/);
    expect(pedido.nextStep).toMatch(/\$50\.00/);
    expect(pedido.nextStep).toMatch(/17\.40 en efectivo y \$100\.00 con tarjeta/);
    expect(pedido.nextStep).toMatch(/no devuelvas por una vía más de lo que entró/);
  });

  it('una que ya estaba «por devolver» sin cobro asentado también se puede asentar', async () => {
    const s = await seed();
    const { order } = await venta(s);
    // Como nacían antes: sin Payment.
    await prisma.order.update({ where: { id: order.id }, data: { paymentId: null } });
    await prisma.payment.delete({ where: { id: order.payment!.id } });

    await payments().recordSettledRefund({ orderId: order.id, requestedBy: 'gerencia' });

    const after = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { payment: true, refunds: true },
    });
    expect(after.status).toBe('CANCELLED');
    expect(Number(after.payment!.amount)).toBe(117.4);
    expect(after.refunds.map((r) => r.status)).toEqual(['COMPLETED']);
  });
});
