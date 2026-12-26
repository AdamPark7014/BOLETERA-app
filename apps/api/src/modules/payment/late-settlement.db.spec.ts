import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { SETTLEMENT_ORDERS } from '../../common/sales';
import { AdminService } from '../admin/admin.service';
import { OrdersService } from '../orders/orders.service';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { PaymentService } from './payment.service';

/**
 * Cobro tardío contra Postgres (25-12-2026). El dinero ya entró: si los lugares siguen siendo de quien pagó o están
 * libres, se emiten los boletos y queda en bitácora; si no, jamás se emiten y la orden queda «cobrado sin boleto, por
 * reembolsar». Nunca dos cobros con boletos para la misma compra. Ningún reembolso es automático.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones
 * aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const RUN = Date.now().toString(36);
const DAY = 86_400_000;

suite('Cobro tardío · contra Postgres', () => {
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
        select: { id: true, userId: true, paymentId: true },
      });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.refund.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
      await prisma.posDevolucion.deleteMany({ where: { organizationId: id } });
      await prisma.posVenta.deleteMany({ where: { organizationId: id } });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.flatMap((o) => (o.paymentId ? [o.paymentId] : [])) } },
      });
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
      await prisma.user.deleteMany({ where: { id: { in: orders.map((o) => o.userId) } } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  const payments = (db: unknown = prisma) =>
    new PaymentService(
      db as never,
      { enqueueOrderConfirmation: jest.fn(async () => undefined) } as never,
      { awardLoyaltyForPaidOrder: jest.fn(async () => undefined) } as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );

  /** Evento con una butaca (o `cupo` generales) y una orden SPEI pendiente que apartó una. */
  async function seed({ general = false }: { general?: boolean } = {}) {
    seq += 1;
    const slug = `tar-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@tar.test`, country: 'MX' },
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
        totalQuantity: 2,
        remainingQuantity: 2,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 30 * DAY),
      },
    });
    let seatId: string | null = null;
    if (!general) {
      const layout = await prisma.venueLayout.create({
        data: { venueId: venue.id, name: slug, mapData: {} },
      });
      const section = await prisma.section.create({
        data: { layoutId: layout.id, name: 'VIP', slug: `${slug}-vip` },
      });
      seatId = (
        await prisma.seat.create({ data: { sectionId: section.id, label: '1', x: 0, y: 0 } })
      ).id;
    }
    const ticket = await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, seatId, status: 'HELD', code: `${slug}-1` },
    });
    if (general) {
      await prisma.ticket.create({
        data: { eventId: event.id, offerId: offer.id, code: `${slug}-2` },
      });
    }
    const user = await prisma.user.create({
      data: { email: `cliente-${slug}@tar.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    const newOrder = async (tag: string, extra: Record<string, unknown> = {}) => {
      const order = await prisma.order.create({
        data: {
          publicId: `${slug}-${tag}`.toUpperCase(),
          organizationId: org.id,
          eventId: event.id,
          userId: user.id,
          buyerEmail: user.email,
          buyerName: 'Ana Pérez',
          paymentMethod: 'SPEI',
          subtotal: '100',
          fees: '0',
          taxAmount: '0',
          totalAmount: '100',
          commissionAmount: '0',
          expiresAt: new Date(Date.now() + DAY),
          ...extra,
        },
      });
      await prisma.orderItem.create({
        data: {
          orderId: order.id,
          offerId: offer.id,
          quantity: 1,
          unitPrice: '100',
          unitFees: '0',
          subtotal: '100',
        },
      });
      return order;
    };
    const order = await newOrder('a');
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
        seatId,
        offerId: offer.id,
        sessionId: `ses-${slug}`,
        expiresAt: new Date(Date.now() + 600_000),
        orderId: order.id,
      },
    });
    await prisma.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'BANORTE',
        externalId: `cobro-${order.id}`,
        amount: '100',
        currency: 'MXN',
        metadata: { holdIds: [hold.id], items: [{ offerId: offer.id, holdIds: [hold.id] }] },
      },
    });
    return { org, event, offer, seatId, ticket, user, order, hold, newOrder };
  }
  type Caso = Awaited<ReturnType<typeof seed>>;

  /** Lo que hace el barrido del worker: el apartado vence y su lugar vuelve a la venta. */
  async function vence(s: Caso) {
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { status: 'EXPIRED', releasedAt: new Date() },
    });
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'AVAILABLE' } });
  }

  /** Lo que hace `expire-pending-orders` pasada la gracia. */
  async function cancelaPorVencida(s: Caso) {
    await vence(s);
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'CANCELLED' } });
    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { orderId: s.order.id } });
    await prisma.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: 'CANCELLED',
        metadata: { ...(intent.metadata as object), cancelledReason: 'expired' },
      },
    });
  }

  const paga = (orderId: string) =>
    payments().completeOrder(orderId, `cobro-${orderId}`, {
      amount: 100,
      currency: 'MXN',
      source: 'banorte_ipn',
    });

  async function resultado(s: Caso) {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: s.order.id },
      include: { items: { include: { tickets: true } } },
    });
    const bitacora = (await prisma.auditEvent.findMany({ where: { entityId: s.order.id } })).map(
      (a) => a.action
    );
    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: s.offer.id } });
    return {
      status: order.status,
      boletos: order.items.flatMap((i) => i.tickets.map((t) => t.status)),
      bitacora,
      vendidos: offer.soldQuantity,
      quedan: offer.remainingQuantity,
    };
  }

  const EMITIDA = { status: 'COMPLETED', boletos: ['SOLD'], vendidos: 1, quedan: 1 };
  const POR_REEMBOLSAR = { status: 'PENDING_REFUND', boletos: [] };

  async function pagaYEmite(s: Caso) {
    await paga(s.order.id);
    const r = await resultado(s);
    expect(r).toMatchObject(EMITIDA);
    expect(r.bitacora).toContain('payment.late_issued');
  }

  /** Se emite aunque otra persona ya tenga su compra: la suya es aparte. */
  async function pagaYEmite2(s: Caso) {
    await paga(s.order.id);
    expect((await resultado(s)).status).toBe('COMPLETED');
  }

  async function pagaYNoEmite(s: Caso) {
    await expect(paga(s.order.id)).rejects.toMatchObject({ status: 409 });
    const r = await resultado(s);
    expect(r).toMatchObject(POR_REEMBOLSAR);
    expect(r.bitacora).toContain('payment.late_settlement');
  }

  it('el apartado venció y el lugar sigue libre: se emiten y queda en bitácora', async () => {
    const s = await seed();
    await vence(s);
    await pagaYEmite(s);
  });

  it('la orden se canceló por vencida y el lugar sigue libre: se emiten', async () => {
    const s = await seed();
    await cancelaPorVencida(s);
    await pagaYEmite(s);
  });

  it('rechazada con su apartado vivo y luego cobrada: se emiten y queda en bitácora', async () => {
    const s = await seed();
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    await pagaYEmite(s);
  });

  it('admisión general vencida con cupo: se emiten', async () => {
    const s = await seed({ general: true });
    await vence(s);
    await pagaYEmite(s);
  });

  it('admisión general sin cupo: por reembolsar', async () => {
    const s = await seed({ general: true });
    await vence(s);
    await prisma.ticket.updateMany({
      where: { eventId: s.event.id },
      data: { status: 'SOLD' },
    });
    await pagaYNoEmite(s);
  });

  it('el mismo comprador volvió a apartar su butaca: es suya, se emiten', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    const nuevo = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        seatId: s.seatId,
        offerId: s.offer.id,
        sessionId: s.hold.sessionId,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await pagaYEmite(s);
    const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: nuevo.id } });
    expect(hold.status).toBe('CONVERTED');
  });

  it('la butaca ya se vendió a otro: jamás se emite', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({
      where: { id: s.ticket.id },
      data: { status: 'SOLD', buyerEmail: 'otro@tar.test' },
    });
    await pagaYNoEmite(s);
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } });
    expect(ticket).toMatchObject({ status: 'SOLD', buyerEmail: 'otro@tar.test' });
  });

  it('la butaca la tiene apartada otra persona: no se le quita', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    const ajeno = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        seatId: s.seatId,
        offerId: s.offer.id,
        sessionId: 'sesion-de-otra-persona',
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await pagaYNoEmite(s);
    expect(await prisma.seatHold.findUniqueOrThrow({ where: { id: ajeno.id } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('la butaca quedó bloqueada: no se emite', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await pagaYNoEmite(s);
  });

  it('una orden cancelada sin haber vencido (reemplazada o a mano) no emite aunque el lugar esté libre', async () => {
    const s = await seed();
    await vence(s);
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'CANCELLED' } });
    await pagaYNoEmite(s);
  });

  it('quien pagó ya compró eso mismo después: el cobro tardío va a reembolso', async () => {
    const s = await seed({ general: true });
    await vence(s);
    await s.newOrder('b', { status: 'COMPLETED', completedAt: new Date() });
    await pagaYNoEmite(s);
  });

  /** La misma persona vuelve a comprar lo mismo (admisión general): otra orden con su apartado y su cobro. */
  async function reintento(s: Caso) {
    await prisma.ticket.updateMany({
      where: { code: `${s.event.slug}-2` },
      data: { status: 'HELD' },
    });
    const order = await s.newOrder('b');
    const hold = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        sessionId: s.hold.sessionId,
        expiresAt: new Date(Date.now() + 600_000),
        orderId: order.id,
      },
    });
    await prisma.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'BANORTE',
        externalId: `cobro-${order.id}`,
        amount: '100',
        currency: 'MXN',
        metadata: { holdIds: [hold.id], items: [{ offerId: s.offer.id, holdIds: [hold.id] }] },
      },
    });
    return order;
  }

  const estado = async (orderId: string) => {
    const o = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: { include: { tickets: true } } },
    });
    return `${o.status}:${o.items.flatMap((i) => i.tickets).length}`;
  };

  it('el cobro tardío ya entregó boletos: el del reintento que seguía en curso va a reembolso', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    const b = await reintento(s);
    await pagaYEmite(s);
    await expect(paga(b.id)).rejects.toMatchObject({ status: 409 });
    expect(await estado(b.id)).toBe('PENDING_REFUND:0');
  });

  it('una compra hecha después del cobro tardío es otra compra: emite', async () => {
    const s = await seed({ general: true });
    await vence(s);
    await pagaYEmite(s);
    const b = await reintento(s);
    await paga(b.id);
    expect(await estado(b.id)).toBe('COMPLETED:1');
  });

  it('dos compras normales a la vez de la misma persona emiten las dos', async () => {
    const s = await seed({ general: true });
    const b = await reintento(s);
    await paga(s.order.id);
    await paga(b.id);
    expect([await estado(s.order.id), await estado(b.id)]).toEqual(['COMPLETED:1', 'COMPLETED:1']);
  });

  it('el cobro tardío y el de su reintento a la vez: solo uno emite', async () => {
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const s = await seed({ general: true });
      await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
      const b = await reintento(s);
      await Promise.allSettled([paga(s.order.id), paga(b.id)]);
      expect([await estado(s.order.id), await estado(b.id)].sort()).toEqual([
        'COMPLETED:1',
        'PENDING_REFUND:0',
      ]);
    }
  });

  const CAJA = {
    channel: 'TAQUILLA' as const,
    cashierId: 'cajero-1',
    buyerEmail: 'taquilla+t1@pos.boletera.local',
  };

  it('caja: el cobro tardío de un cliente no le quita la butaca al siguiente del mismo turno', async () => {
    const s = await seed();
    await prisma.order.update({ where: { id: s.order.id }, data: { ...CAJA, status: 'FAILED' } });
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { cashierId: 'cajero-1' } });
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    const siguiente = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        seatId: s.seatId,
        offerId: s.offer.id,
        sessionId: s.hold.sessionId,
        cashierId: 'cajero-1',
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await pagaYNoEmite(s);
    expect(await prisma.seatHold.findUniqueOrThrow({ where: { id: siguiente.id } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('caja sin correo: la tarjeta que entra tarde, ya cobrada en efectivo, va a reembolso', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { ...CAJA, status: 'FAILED' } });
    await s.newOrder('efectivo', {
      ...CAJA,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      completedAt: new Date(),
    });
    await pagaYNoEmite(s);
  });

  it('caja: la venta ya anulada en el servidor no emite aunque la orden siga pendiente', async () => {
    const s = await seed();
    const clientSaleId = `anulada-${s.order.id}`;
    await prisma.order.update({ where: { id: s.order.id }, data: { ...CAJA, clientSaleId } });
    await prisma.posVenta.create({
      data: {
        organizationId: s.org.id,
        clientSaleId,
        cerradaEn: new Date(),
        cerradaPor: 'GERENTE',
        monto: 100,
        forma: 'CARD',
        holdIds: [],
      },
    });
    await pagaYNoEmite(s);
    expect(
      await prisma.posVenta.findFirstOrThrow({ where: { organizationId: s.org.id } })
    ).toMatchObject({ cerradaPor: 'GERENTE', monto: expect.anything() });
  });

  it('caja: un cobro tardío va a reembolso aunque su apartado siga vivo', async () => {
    // En caja no se sabe si el cliente ya pagó de otra forma, ni antes ni después de que entre la tarjeta.
    const s = await seed();
    await prisma.order.update({ where: { id: s.order.id }, data: { ...CAJA, status: 'FAILED' } });
    await prisma.seatHold.update({ where: { id: s.hold.id }, data: { cashierId: 'cajero-1' } });
    await pagaYNoEmite(s);
  });

  it('el mismo nombre sin acento en el mismo navegador sigue siendo la misma compra', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    const b = await reintento(s);
    const otro = await prisma.user.create({
      data: { email: `sinacento-${s.event.slug}@tar.test`, firstName: 'Ana', lastName: 'Perez' },
    });
    await prisma.order.update({
      where: { id: b.id },
      data: {
        userId: otro.id,
        buyerEmail: otro.email,
        buyerName: 'ana  perez',
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    await pagaYNoEmite(s);
    await prisma.order.delete({ where: { id: b.id } }).catch(() => undefined);
  });

  it('una cortesía posterior no cuenta como la compra ya pagada', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    await s.newOrder('cortesia', {
      channel: 'COURTESY',
      status: 'COMPLETED',
      completedAt: new Date(),
    });
    await pagaYEmite2(s);
  });

  it('otra persona en el mismo navegador no hace suya la compra', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    const b = await reintento(s);
    const beto = await prisma.user.create({
      data: { email: `beto-${s.event.slug}@tar.test`, firstName: 'Beto', lastName: 'Ruiz' },
    });
    await prisma.order.update({
      where: { id: b.id },
      data: {
        userId: beto.id,
        buyerEmail: beto.email,
        buyerName: 'Beto Ruiz',
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    await pagaYEmite2(s);
    await prisma.order.delete({ where: { id: b.id } }).catch(() => undefined);
  });

  it('un aviso con importe en cero deja asentado el total de la orden', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await expect(
      payments().completeOrder(s.order.id, `cobro-${s.order.id}`, { amount: 0, currency: 'MXN' })
    ).rejects.toBeDefined();
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: s.order.id },
      include: { payment: true },
    });
    expect(order.status).toBe('PENDING_REFUND');
    expect(Number(order.payment!.amount)).toBe(100);
  });

  /** Cobrada sin boletos por el gateway dado. */
  async function sinBoletos(gateway: 'BANORTE' | 'CENTUMPAY') {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await expect(
      payments().completeOrder(s.order.id, `cobro-${s.order.id}`, {
        amount: 100,
        currency: 'MXN',
        gateway,
      })
    ).rejects.toMatchObject({ status: 409 });
    return s;
  }

  async function quedaPendienteDePortal(s: Caso, portal: string) {
    const result = await payments().createRefund({
      orderId: s.order.id,
      reason: 'CUSTOMER_REQUEST',
    });
    expect(result.refund.status).toBe('PENDING');
    expect(result.nextStep).toContain(portal);
    expect((await resultado(s)).status).toBe('PENDING_REFUND');
    await payments().completeManualRefund(result.refund.id, 'caja', 'DEV-PRUEBA');
    expect((await resultado(s)).status).toBe('CANCELLED');
  }

  it('lo cobrado con CentumPay no se da por devuelto: queda pendiente para su portal', async () => {
    await quedaPendienteDePortal(await sinBoletos('CENTUMPAY'), 'CentumPay');
  });

  it('en producción sin credenciales del banco no se da por devuelto', async () => {
    const s = await sinBoletos('BANORTE');
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await quedaPendienteDePortal(s, 'Banorte');
    } finally {
      process.env.NODE_ENV = antes;
    }
  });

  it('el reintento con el correo corregido, en el mismo navegador, es la misma compra', async () => {
    const s = await seed({ general: true });
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    const b = await reintento(s);
    const otro = await prisma.user.create({
      data: { email: `bien-${s.event.slug}@tar.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    await prisma.order.update({
      where: { id: b.id },
      data: { buyerEmail: otro.email, userId: otro.id },
    });
    await pagaYEmite(s);
    await expect(paga(b.id)).rejects.toMatchObject({ status: 409 });
    expect(await estado(b.id)).toBe('PENDING_REFUND:0');
  });

  it('un correo parecido de otra persona («_» no es comodín) no cuenta como la misma compra', async () => {
    const s = await seed({ general: true });
    await vence(s);
    await prisma.order.update({
      where: { id: s.order.id },
      data: { buyerEmail: `ana_perez-${s.event.slug}@tar.test` },
    });
    const b = await reintento(s);
    const otra = await prisma.user.create({
      data: { email: `ana.perez-${s.event.slug}@tar.test`, firstName: 'Ana', lastName: 'Perez' },
    });
    await prisma.order.update({
      where: { id: b.id },
      data: { buyerEmail: otra.email, userId: otra.id },
    });
    await prisma.seatHold.updateMany({
      where: { orderId: b.id },
      data: { sessionId: 'sesion-de-otra-persona' },
    });
    await paga(b.id);
    await pagaYEmite2(s);
  });

  it('la butaca pasó a otra zona al republicar: no se emite y queda por reembolsar', async () => {
    const s = await seed();
    await vence(s);
    const oro = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'ORO',
        zone: 'ORO',
        basePrice: '200.00',
        totalQuantity: 1,
        remainingQuantity: 1,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 30 * DAY),
      },
    });
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { offerId: oro.id } });
    await prisma.offer.update({
      where: { id: s.offer.id },
      data: { totalQuantity: 0, remainingQuantity: 0 },
    });
    await pagaYNoEmite(s);
  });

  it('el apartado propio vence entre leerlo y convertirlo y otra persona lo toma: no se le quita', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    const datos = {
      eventId: s.event.id,
      seatId: s.seatId,
      offerId: s.offer.id,
    };
    const suyo = await prisma.seatHold.create({
      data: { ...datos, sessionId: s.hold.sessionId, expiresAt: new Date(Date.now() - 1000) },
    });
    let ajeno = '';
    // Justo después de leer el apartado, el barrido lo vence y otra persona toma la butaca.
    const conCruce = prisma.$extends({
      query: {
        seatHold: {
          async findFirst({ args, query }) {
            const leido = await query(args);
            if (leido && !ajeno) {
              await prisma.seatHold.update({ where: { id: suyo.id }, data: { status: 'EXPIRED' } });
              ajeno = (
                await prisma.seatHold.create({
                  data: {
                    ...datos,
                    sessionId: 'sesion-de-otra-persona',
                    expiresAt: new Date(Date.now() + 600_000),
                  },
                })
              ).id;
            }
            return leido;
          },
        },
      },
    });
    await expect(
      payments(conCruce).completeOrder(s.order.id, `cobro-${s.order.id}`, {
        amount: 100,
        currency: 'MXN',
        source: 'banorte_ipn',
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(await resultado(s)).toMatchObject(POR_REEMBOLSAR);
    expect(await prisma.seatHold.findUniqueOrThrow({ where: { id: ajeno } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('lo cobrado sin boleto queda asentado y una persona lo puede devolver', async () => {
    const s = await seed();
    await vence(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await pagaYNoEmite(s);
    const orden = () =>
      prisma.order.findUniqueOrThrow({
        where: { id: s.order.id },
        include: { payment: true },
      });
    expect((await orden()).payment).toMatchObject({
      externalId: `cobro-${s.order.id}`,
      status: 'COMPLETED',
    });
    expect(Number((await orden()).payment!.amount)).toBe(100);

    await payments().recordSettledRefund({ orderId: s.order.id, amount: 40, requestedBy: 'caja' });
    expect((await orden()).status).toBe('PENDING_REFUND');
    await payments().createRefund({ orderId: s.order.id, reason: 'CUSTOMER_REQUEST' });
    // Nunca fue venta: queda cancelada y la liquidación del promotor no la cuenta.
    expect((await orden()).status).toBe('CANCELLED');
    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: s.offer.id } });
    expect(offer).toMatchObject({ soldQuantity: 0, remainingQuantity: 2 });
    expect(await prisma.order.count({ where: { id: s.order.id, status: SETTLEMENT_ORDERS } })).toBe(
      0
    );
    // Pero el cobro y su devolución siguen en la conciliación con el banco.
    const report = await payments().reconciliationReport({ organizationId: s.org.id });
    expect(report.ordersScanned).toBe(1);
  });

  it.each(['vencida', 'rechazada'])(
    'devuelta entera (%s), el aviso repetido del mismo cobro no la revive ni emite',
    async (antes) => {
      const s = await seed();
      if (antes === 'vencida') await cancelaPorVencida(s);
      else {
        await vence(s);
        await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
      }
      await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
      await pagaYNoEmite(s);
      await payments().createRefund({ orderId: s.order.id, reason: 'CUSTOMER_REQUEST' });
      // El lugar vuelve a estar libre y el banco repite su aviso.
      await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'AVAILABLE' } });
      await expect(paga(s.order.id)).rejects.toMatchObject({ status: 409 });
      const r = await resultado(s);
      expect(r).toMatchObject({ status: 'CANCELLED', boletos: [] });
      expect(r.bitacora.filter((a) => a === 'payment.late_settlement')).toHaveLength(1);
      expect(r.bitacora).not.toContain('payment.duplicate_settlement');
    }
  );

  /** Los cuatro lugares por donde una pantalla lee la orden. */
  async function lecturas(s: Caso) {
    const conBase = <T>(clase: { prototype: T }) => {
      const servicio = Object.create(clase.prototype as object) as T;
      Object.assign(servicio as object, { prisma, logger: { warn: jest.fn(), error: jest.fn() } });
      return servicio;
    };
    const admin = conBase<AdminService>(AdminService);
    const compras = conBase<OrdersService>(OrdersService);
    const caja = conBase<TaquillaPosService>(TaquillaPosService);
    return {
      lista: (await admin.listOrders(s.org.id)).data.find((o) => o.id === s.order.id)!,
      detalle: await admin.getOrder(s.org.id, s.order.id),
      escaneo: await caja.scanBarcode('t1', s.order.publicId, s.org.id),
      compra: await compras.getByPublicId(s.order.publicId),
      misCompras: (await compras.listForUser(s.user.id)).find((o) => o.id === s.order.id)!,
    };
  }

  it('devuelta entera se lee con monto, fecha y quién; al comprador no se le dice quién del personal', async () => {
    const s = await sinBoletos('CENTUMPAY');
    const antes = await lecturas(s);
    for (const lectura of Object.values(antes)) expect(lectura).toMatchObject({ devolucion: null });

    const { refund } = await payments().createRefund({
      orderId: s.order.id,
      reason: 'CUSTOMER_REQUEST',
    });
    await payments().completeManualRefund(refund.id, 'finanzas@tar.test', 'DEV-PRUEBA');

    const despues = await lecturas(s);
    const devolucion = { monto: 100, moneda: 'MXN', fecha: expect.any(String) };
    for (const lectura of [despues.lista, despues.detalle, despues.escaneo]) {
      expect(lectura).toMatchObject({
        status: 'CANCELLED',
        devolucion: { ...devolucion, por: 'finanzas@tar.test' },
      });
    }
    for (const lectura of [despues.compra, despues.misCompras]) {
      expect(lectura).toMatchObject({ status: 'CANCELLED', devolucion });
      expect(JSON.stringify(lectura)).not.toContain('finanzas@tar.test');
    }
  });

  async function devuelve(s: Caso, quien: string, amount?: number) {
    const { refund } = await payments().createRefund({
      orderId: s.order.id,
      reason: 'CUSTOMER_REQUEST',
      ...(amount ? { amount } : {}),
    });
    await payments().completeManualRefund(refund.id, quien, 'DEV-PRUEBA');
  }

  it('la moneda es la del cobro, «quién» nombra a todos y el escáner de puerta no lo recibe', async () => {
    const s = await sinBoletos('CENTUMPAY');
    await prisma.payment.updateMany({
      where: { orders: { some: { id: s.order.id } } },
      data: { currency: 'USD' },
    });
    await devuelve(s, 'ana@tar.test', 80);
    await devuelve(s, 'beto@tar.test', 20);

    const { lista, detalle, compra, misCompras } = await lecturas(s);
    for (const lectura of [lista, detalle, compra, misCompras]) {
      expect(lectura.devolucion).toMatchObject({ monto: 100, moneda: 'USD' });
    }
    expect(detalle.devolucion!.por).toBe('ana@tar.test, beto@tar.test');
    expect(JSON.stringify(misCompras)).not.toContain('"payment"');

    const caja = Object.create(TaquillaPosService.prototype) as TaquillaPosService;
    Object.assign(caja, { prisma });
    const escanear = caja.scanBarcode.bind(caja) as (
      ...args: string[]
    ) => ReturnType<TaquillaPosService['scanBarcode']>;
    const puerta = await escanear('t1', s.order.publicId, s.org.id, 'SCANNER');
    expect(puerta).toMatchObject({ devolucion: { monto: 100 } });
    expect(JSON.stringify(puerta)).not.toContain('@tar.test');
  });

  it('el inicio del panel y la conciliación también saben que el dinero ya volvió', async () => {
    const s = await sinBoletos('CENTUMPAY');
    await devuelve(s, 'finanzas@tar.test');
    await prisma.payment.updateMany({
      where: { orders: { some: { id: s.order.id } } },
      data: { amount: 90 },
    });

    const admin = Object.create(AdminService.prototype) as AdminService;
    Object.assign(admin, { prisma });
    const inicio = await admin.platformOverview(s.org.id);
    expect(inicio.recentOrders.find((o) => o.publicId === s.order.publicId)).toMatchObject({
      status: 'CANCELLED',
      devolucion: { monto: 100, por: 'finanzas@tar.test' },
    });
    const report = await payments().reconciliationReport({ organizationId: s.org.id });
    expect(report.mismatches).toEqual([
      expect.objectContaining({ orderId: s.order.id, devuelta: true }),
    ]);
  });

  it('un pago a tiempo de un evento cancelado tampoco emite', async () => {
    const s = await seed();
    await prisma.event.update({ where: { id: s.event.id }, data: { status: 'CANCELLED' } });
    await pagaYNoEmite(s);
    const rastro = await prisma.auditEvent.findFirstOrThrow({
      where: { entityId: s.order.id, action: 'payment.late_settlement' },
    });
    expect((rastro.metadata as { message: string }).message).not.toContain('Segundo cobro');
  });

  it('el evento se canceló: no se emite', async () => {
    const s = await seed();
    await vence(s);
    await prisma.event.update({ where: { id: s.event.id }, data: { status: 'CANCELLED' } });
    await pagaYNoEmite(s);
  });

  it('dos avisos a la vez del mismo cobro tardío emiten una sola vez', async () => {
    const s = await seed();
    await vence(s);
    await Promise.allSettled([paga(s.order.id), paga(s.order.id)]);
    const r = await resultado(s);
    expect(r).toMatchObject(EMITIDA);
    expect(r.bitacora.filter((a) => a === 'payment.late_issued')).toHaveLength(1);
    expect(await prisma.payment.count({ where: { externalId: `cobro-${s.order.id}` } })).toBe(1);
  });

  describe('conciliación de CentumPay más allá de 6 h', () => {
    /** La venta de CentumPay se abrió hace `horas`; la pasarela dice que ESA ya se pagó. */
    async function concilia(s: Caso, horas: number) {
      await prisma.paymentIntent.updateMany({
        where: { orderId: s.order.id },
        data: {
          provider: 'CENTUMPAY',
          createdAt: new Date(Date.now() - horas * 3_600_000),
          updatedAt: new Date(0),
        },
      });
      const intent = await prisma.paymentIntent.findFirstOrThrow({
        where: { orderId: s.order.id },
      });
      await prisma.paymentIntent.update({
        where: { id: intent.id },
        data: {
          metadata: { ...(intent.metadata as object), gatewayAccountId: 'acc-prueba' },
          updatedAt: new Date(0),
        },
      });
      const capture = jest.fn(async (id: string) =>
        id === intent.externalId
          ? { success: true }
          : { success: false, errorCode: 'AWAITING_CONFIRMATION' }
      );
      const service = new PaymentService(
        prisma as never,
        { enqueueOrderConfirmation: jest.fn(async () => undefined) } as never,
        { awardLoyaltyForPaidOrder: jest.fn(async () => undefined) } as never,
        new AuditService(prisma as never),
        undefined,
        {
          accountForWebhook: async () => ({ account: {}, organizationId: null }),
          provider: { capture },
        } as never
      );
      await service.reconcileCentumPay();
      return capture.mock.calls.some(([id]) => id === intent.externalId);
    }

    it('una venta de hace 10 h que se pagó se ve y emite si el lugar sigue libre', async () => {
      const s = await seed();
      await vence(s);
      expect(await concilia(s, 10)).toBe(true);
      expect(await resultado(s)).toMatchObject(EMITIDA);
    });

    it('si el panel canceló la orden, el pago de hace 10 h queda por devolver', async () => {
      const s = await seed();
      await vence(s);
      await prisma.order.update({ where: { id: s.order.id }, data: { status: 'CANCELLED' } });
      expect(await concilia(s, 10)).toBe(true);
      expect(await resultado(s)).toMatchObject(POR_REEMBOLSAR);
    });

    it('si el asiento ya se vendió a otra persona, el pago de hace 10 h no se lo quita', async () => {
      const s = await seed();
      await vence(s);
      const otra = await s.newOrder('otra', { status: 'COMPLETED', buyerEmail: 'otra@tar.test' });
      const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: otra.id } });
      await prisma.ticket.update({
        where: { id: s.ticket.id },
        data: { status: 'SOLD', orderItemId: item.id },
      });
      expect(await concilia(s, 10)).toBe(true);
      expect(await resultado(s)).toMatchObject(POR_REEMBOLSAR);
      expect(await prisma.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } })).toMatchObject({
        status: 'SOLD',
        orderItemId: item.id,
      });
    });

    it('pasada la vida del token ya no se pregunta', async () => {
      const s = await seed();
      expect(await concilia(s, 40)).toBe(false);
      expect((await resultado(s)).status).toBe('PENDING');
    });
  });
});
