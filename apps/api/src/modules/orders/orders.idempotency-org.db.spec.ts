import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { PaymentService } from '../payment/payment.service';
import { OrdersService } from './orders.service';

/**
 * La llave de idempotencia se buscaba en toda la base (25-12-2026): con la misma `clientSaleId`, la caja de otra
 * organización recibía la orden ajena en vez de vender, y con tarjeta además el cobro guardado de la otra. Contra Postgres.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base desechable (nombre terminado en `_test`).
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);

const RUN = Date.now().toString(36);

suite('Llave de idempotencia: cada organización la suya · contra Postgres', () => {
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
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.map((o) => o.paymentId).filter((p): p is string => !!p) } },
      });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Una organización con un boleto general ya apartado en caja. */
  async function seed() {
    seq += 1;
    const slug = `ik-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@ik.test`, country: 'MX' },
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
    return new OrdersService(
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
  }

  /** Lo que manda la caja: la llave de la venta es la `clientSaleId`. */
  const vender = (s: Awaited<ReturnType<typeof seed>>, llave: string, paymentMethod: string) =>
    orders().createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: s.holdIds,
      buyerEmail: `caja-${s.event.id}@ik.test`,
      buyerName: 'Público',
      paymentMethod,
      channel: 'TAQUILLA' as never,
      idempotencyKey: llave,
      posOps: { clientSaleId: llave },
    } as never) as Promise<{ id: string; eventId: string; status: string }>;

  it.each(['CASH', 'CARD'])(
    'la misma llave (%s) en otra organización es otra venta, no la orden ajena',
    async (paymentMethod) => {
      const a = await seed();
      const b = await seed();
      const llave = `venta-${RUN}-${paymentMethod}`;

      const primera = await vender(a, llave, paymentMethod);
      expect(primera.status).toBe('COMPLETED');

      const segunda = await vender(b, llave, paymentMethod);
      expect(segunda.id).not.toBe(primera.id);
      expect(segunda.eventId).toBe(b.event.id);
      expect(segunda.status).toBe('COMPLETED');

      // Y dentro de su organización, repetirla sigue devolviendo la misma venta (no vende dos veces).
      expect((await vender(a, llave, paymentMethod)).id).toBe(primera.id);
      expect((await vender(b, llave, paymentMethod)).id).toBe(segunda.id);
    }
  );

  /** `POST /payments/intents` es pública: la llave la escribe quien llama. */
  function pagos() {
    let n = 0;
    const banorte = {
      createIntent: jest.fn(async () => ({
        intentId: `int-${RUN}-${++n}-${Math.random()}`,
        status: 'pending',
      })),
    };
    const service = new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );
    // La pasarela no llega por el constructor: sin esto corría el proveedor de demostración.
    (service as unknown as { banorte: unknown }).banorte = banorte;
    const pagar = (orderId: string, idempotencyKey: string) =>
      service.createPaymentIntent({
        orderId,
        buyerEmail: 'en-linea@ik.test',
        buyerName: 'En línea',
        idempotencyKey,
      });
    return Object.assign(pagar, { cobrosAbiertos: () => banorte.createIntent.mock.calls.length });
  }

  const pendiente = (id: string) =>
    prisma.order.update({ where: { id }, data: { status: 'PENDING' } });

  it('en el pago en línea, la llave de otra organización abre su propio cobro y no el ajeno', async () => {
    const a = await seed();
    const b = await seed();
    const ajena = await vender(a, `pago-a-${RUN}`, 'CASH');
    const propia = await vender(b, `pago-b-${RUN}`, 'CASH');
    await pendiente(propia.id);
    const cobroAjeno = await prisma.paymentIntent.findFirstOrThrow({
      where: { orderId: ajena.id },
    });
    const pagar = pagos();

    for (const llave of [cobroAjeno.idempotencyKey!, `pago-a-${RUN}`]) {
      const mio = await pagar(propia.id, llave);
      expect(mio).not.toHaveProperty('replayed');
      const fila = await prisma.paymentIntent.findFirstOrThrow({
        where: { externalId: mio.intentId },
      });
      expect(fila.orderId).toBe(propia.id);
      // Repetirla devuelve el mismo cobro, no abre otro.
      expect((await pagar(propia.id, llave)).intentId).toBe(mio.intentId);
    }
    expect(pagar.cobrosAbiertos()).toBe(2);
  });

  it('una llave puesta desde el pago en línea no bloquea la caja de otra organización', async () => {
    const a = await seed();
    const c = await seed();
    const deA = await vender(a, `linea-a-${RUN}`, 'CASH');
    await pendiente(deA.id);
    const pagar = pagos();
    await pagar(deA.id, `${c.org.id}:caja-c-${RUN}`);
    expect(pagar.cobrosAbiertos()).toBe(1);

    expect((await vender(c, `caja-c-${RUN}`, 'CASH')).status).toBe('COMPLETED');
  });

  it('pagar en línea con la misma llave con que se abrió la orden no abre un segundo cobro', async () => {
    const a = await seed();
    const orden = await vender(a, `misma-${RUN}`, 'CASH');
    await pendiente(orden.id);

    const pagar = pagos();
    expect(await pagar(orden.id, `misma-${RUN}`)).toMatchObject({ replayed: true });
    expect(pagar.cobrosAbiertos()).toBe(0);
    expect(await prisma.paymentIntent.count({ where: { orderId: orden.id } })).toBe(1);
  });

  it('una venta guardada con la llave sin prefijo (anterior al cambio) se sigue reconociendo en la suya', async () => {
    const a = await seed();
    const b = await seed();
    const llave = `vieja-${RUN}`;
    const primera = await vender(a, llave, 'CASH');
    await prisma.paymentIntent.updateMany({
      where: { orderId: primera.id },
      data: { idempotencyKey: llave },
    });

    expect((await vender(a, llave, 'CASH')).id).toBe(primera.id);
    const otra = await vender(b, llave, 'CASH');
    expect(otra.id).not.toBe(primera.id);
    expect(otra.eventId).toBe(b.event.id);
  });
});
