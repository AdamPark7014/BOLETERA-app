import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { AdminService } from '../admin/admin.service';
import { MetricsService } from '../metrics/metrics.service';
import { PaymentService } from './payment.service';

/**
 * Segundo cobro distinto de una orden ya pagada (25-12-2026): quedaba solo en la bitácora; nadie se enteraba y no había
 * dónde decir que ya se devolvió. Ahora avisa en la campana y una persona lo marca. Contra Postgres.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base desechable (nombre terminado en `_test`).
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const RUN = Date.now().toString(36);
const DAY = 86_400_000;

suite('Cobro duplicado: avisa y una persona lo devuelve · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  const users: string[] = [];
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
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.flatMap((o) => (o.paymentId ? [o.paymentId] : [])) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  }, 120_000);

  const banorte = { refund: jest.fn() };
  const payments = () => {
    const service = new PaymentService(
      prisma as never,
      { enqueueOrderConfirmation: jest.fn(async () => undefined) } as never,
      { awardLoyaltyForPaidOrder: jest.fn(async () => undefined) } as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );
    (service as unknown as { banorte: unknown }).banorte = banorte;
    return service;
  };

  /** Una orden en línea pagada y, después, un segundo cobro distinto de la misma orden. */
  async function cobradaDosVeces() {
    seq += 1;
    const slug = `dup-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@dup.test`, country: 'MX' },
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
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 2,
        remainingQuantity: 2,
        startDate: new Date(Date.now() - DAY),
        endDate: new Date(Date.now() + 30 * DAY),
      },
    });
    await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, status: 'HELD', code: `${slug}-1` },
    });
    const user = await prisma.user.create({
      data: { email: `${slug}@dup.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    users.push(user.id);
    const order = await prisma.order.create({
      data: {
        publicId: slug.toUpperCase(),
        organizationId: org.id,
        eventId: event.id,
        userId: user.id,
        buyerEmail: `${slug}@dup.test`,
        buyerName: 'Ana Pérez',
        paymentMethod: 'SPEI',
        subtotal: '100',
        fees: '0',
        taxAmount: '0',
        totalAmount: '100',
        commissionAmount: '0',
        expiresAt: new Date(Date.now() + DAY),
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
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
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
    const llega = (externalId: string) =>
      payments().completeOrder(order.id, externalId, {
        amount: 100,
        currency: 'MXN',
        source: 'banorte_ipn',
      });
    await llega(`cobro-${order.id}`);
    await llega(`otro-${order.id}`);
    return { org, order, externalId: `otro-${order.id}` };
  }

  const avisos = async (organizationId: string) =>
    (await new MetricsService(prisma as never).alerts({ organizationId })).alerts.filter(
      (a) => a.domain === 'orders'
    );

  const detalle = (organizationId: string, orderId: string) =>
    new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    ).getOrderDetail(organizationId, orderId);

  const incidentes = async (organizationId: string) =>
    (
      await payments().listSettlementIncidents({
        organizationId,
        action: 'payment.duplicate_settlement',
        // La fila recién escrita puede llevar un sello un instante adelante del reloj de Node (la base redondea).
        to: new Date(Date.now() + 60_000).toISOString(),
      })
    ).data;

  const paso = (
    s: { order: { id: string }; org: { id: string }; externalId: string },
    que: 'autorizar' | 'devuelto' | 'mismo',
    extra: Partial<{
      externalId: string;
      organizationId: string | undefined;
      processedBy: string;
      reference: string;
      esAdministrador: boolean;
    }> = {}
  ) =>
    payments().resolveDuplicateCharge({
      orderId: s.order.id,
      organizationId: s.org.id,
      externalId: s.externalId,
      processedBy: 'gerencia',
      paso: que,
      ...extra,
    });

  const anota = (
    s: { order: { id: string }; org: { id: string } },
    metadata: Record<string, unknown>
  ) =>
    prisma.auditEvent.create({
      data: {
        action: 'payment.duplicate_settlement',
        entityType: 'Order',
        entityId: s.order.id,
        organizationId: s.org.id,
        metadata: metadata as object,
      },
    });

  const cerrado = async (s: { order: { id: string }; org: { id: string } }) => {
    expect(await avisos(s.org.id)).toEqual([]);
    expect((await detalle(s.org.id, s.order.id)).cobrosDuplicados).toEqual([]);
    // La conciliación deja de pedir que se devuelva: si no, alguien lo pagaría dos veces.
    expect(await incidentes(s.org.id)).toEqual([]);
  };

  it('avisa en la campana y se ve en la orden hasta que una persona lo devuelve', async () => {
    const s = await cobradaDosVeces();

    expect(await avisos(s.org.id)).toEqual([
      expect.objectContaining({
        severity: 'critical',
        entityType: 'order',
        entityId: s.order.id,
        entityLabel: s.order.publicId,
      }),
    ]);
    expect((await detalle(s.org.id, s.order.id)).cobrosDuplicados).toEqual([
      expect.objectContaining({
        externalId: s.externalId,
        cobroDeLaVenta: `cobro-${s.order.id}`,
        monto: 100,
        autorizado: null,
      }),
    ]);
    expect(await incidentes(s.org.id)).toHaveLength(1);

    await paso(s, 'autorizar');
    // Autorizada no es devuelta: sigue a la vista, con quién la tiene.
    expect((await detalle(s.org.id, s.order.id)).cobrosDuplicados).toEqual([
      expect.objectContaining({ autorizado: expect.objectContaining({ por: 'gerencia' }) }),
    ]);
    await paso(s, 'devuelto', { reference: 'portal-123' });

    await cerrado(s);
    // La venta buena no se toca y al banco no se le pide nada.
    const order = await prisma.order.findUniqueOrThrow({ where: { id: s.order.id } });
    expect(order.status).toBe('COMPLETED');
    expect(banorte.refund).not.toHaveBeenCalled();
    const rastro = await prisma.auditEvent.findFirstOrThrow({
      where: { entityId: s.order.id, action: 'payment.duplicate_refunded' },
    });
    expect(rastro.metadata).toMatchObject({
      externalId: s.externalId,
      amount: 100,
      reference: 'portal-123',
      processedBy: 'gerencia',
    });
  });

  it('solo una persona la aparta, y nadie la marca sin haberla autorizado', async () => {
    const s = await cobradaDosVeces();

    await expect(paso(s, 'devuelto')).rejects.toMatchObject({ status: 409 });
    const dos = await Promise.allSettled([
      paso(s, 'autorizar', { processedBy: 'ana' }),
      paso(s, 'autorizar', { processedBy: 'beto' }),
    ]);
    expect(dos.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const quien = { processedBy: dos[0]!.status === 'fulfilled' ? 'ana' : 'beto' };
    const marcas = await Promise.allSettled([
      paso(s, 'devuelto', quien),
      paso(s, 'devuelto', quien),
    ]);
    expect(marcas.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('otra organización no lo marca, ni se devuelve el cobro de la venta', async () => {
    const s = await cobradaDosVeces();
    const otra = await cobradaDosVeces();

    await expect(paso(s, 'autorizar', { organizationId: otra.org.id })).rejects.toMatchObject({
      status: 404,
    });
    await expect(paso(s, 'autorizar', { externalId: `cobro-${s.order.id}` })).rejects.toMatchObject(
      { status: 409 }
    );
  });

  it('un administrador sin organización deja la constancia en la de la orden', async () => {
    const s = await cobradaDosVeces();

    await paso(s, 'autorizar', { organizationId: undefined });
    await paso(s, 'devuelto', { organizationId: undefined });

    await cerrado(s);
    await expect(paso(s, 'autorizar')).rejects.toMatchObject({ status: 409 });
  });

  it('si en el banco es un solo cargo, se cierra sin registrar una devolución', async () => {
    const s = await cobradaDosVeces();

    await paso(s, 'mismo');

    await cerrado(s);
    expect(
      await prisma.auditEvent.count({
        where: { entityId: s.order.id, action: 'payment.duplicate_refunded' },
      })
    ).toBe(0);
  });

  it('no pide devolver el cobro de la venta, marca el aviso sin número y usa el importe que haya', async () => {
    const s = await cobradaDosVeces();
    // Filas como las que ya pueden estar en la base.
    await anota(s, { externalId: `cobro-${s.order.id}`, amount: 100 });
    await anota(s, { externalId: `banorte_${s.order.id}`, amount: 100 });
    await anota(s, { externalId: 'tercero', settledAmount: 55 });
    await anota(s, { externalId: 'tercero', amount: null });

    const pendientes = (await detalle(s.org.id, s.order.id)).cobrosDuplicados;
    expect(pendientes.map((c) => [c.externalId, c.monto, c.sinNumero])).toEqual([
      [s.externalId, 100, false],
      [`banorte_${s.order.id}`, 100, true],
      ['tercero', 55, false],
    ]);
    // Sin número no se sabe si es otro cargo: se revisa en la ficha y en conciliación, sin sonar la campana.
    expect((await avisos(s.org.id)).map((a) => a.id)).toEqual([
      `cobro-duplicado:${s.order.id}:${s.externalId}`,
      `cobro-duplicado:${s.order.id}:tercero`,
    ]);
  });

  it('un aviso de Banorte sin número sí es otro cargo cuando la venta la pagó otra pasarela', async () => {
    const s = await cobradaDosVeces();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: s.order.id } });
    await prisma.payment.update({
      where: { id: order.paymentId! },
      data: { gateway: 'CENTUMPAY' },
    });
    await anota(s, { externalId: `banorte_${s.order.id}`, amount: 100 });

    const pendientes = (await detalle(s.org.id, s.order.id)).cobrosDuplicados;
    expect(pendientes.map((c) => c.externalId)).toContain(`banorte_${s.order.id}`);
    expect(await avisos(s.org.id)).toHaveLength(2);
  });

  it('la conciliación pide devolver solo lo mismo que la ficha', async () => {
    const s = await cobradaDosVeces();
    await anota(s, { externalId: `cobro-${s.order.id}`, amount: 100 });
    await anota(s, { externalId: `banorte_${s.order.id}`, amount: 100 });

    const refs = (await incidentes(s.org.id)).map((f) => {
      const m = f.metadata as Record<string, unknown>;
      return m.duplicateExternalId ?? m.externalId;
    });
    expect(refs.sort()).toEqual([`banorte_${s.order.id}`, s.externalId].sort());
  });

  it('lo apartado solo lo cierra quien lo apartó; un administrador, solo si primero la toma', async () => {
    const s = await cobradaDosVeces();
    await paso(s, 'autorizar', { processedBy: 'ana' });

    const jefa = { processedBy: 'jefa', esAdministrador: true };
    for (const que of ['autorizar', 'devuelto', 'mismo'] as const) {
      await expect(paso(s, que, { processedBy: 'beto' })).rejects.toMatchObject({ status: 409 });
    }
    for (const que of ['devuelto', 'mismo'] as const) {
      await expect(paso(s, que, jefa)).rejects.toMatchObject({ status: 409 });
    }
    await paso(s, 'autorizar', jefa);
    expect((await detalle(s.org.id, s.order.id)).cobrosDuplicados).toEqual([
      expect.objectContaining({ autorizado: expect.objectContaining({ por: 'jefa' }) }),
    ]);
    await expect(paso(s, 'devuelto', { processedBy: 'ana' })).rejects.toMatchObject({
      status: 409,
    });
    await paso(s, 'devuelto', jefa);
    await cerrado(s);
  });
});
