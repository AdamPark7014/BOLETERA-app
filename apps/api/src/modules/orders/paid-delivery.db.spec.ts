import { PrismaClient } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AuditService } from '../../common/audit.service';
import { PaymentService } from '../payment/payment.service';
import { PaidDeliveryService } from './paid-delivery.service';

/**
 * «Pagó y no recibió boletos» contra Postgres (25-12-2026): entregar a mano una compra cobrada que quedó por
 * reembolsar. Un solo juego de boletos aunque dos administradores entreguen a la vez, nunca un lugar vendido dos veces,
 * nunca un segundo cobro, y repetirlo responde lo mismo sin otro correo.
 *
 * Solo corre si `PAID_DELIVERY_DB_URL` (o `HOLD_CLAIM_DB_URL`) apunta a una base DESECHABLE (nombre terminado en
 * `_test`) con las migraciones aplicadas.
 */
const url = process.env.PAID_DELIVERY_DB_URL || process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const RUN = Date.now().toString(36);
const DAY = 86_400_000;

suite('Entrega de una compra cobrada sin boletos · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;
  const correo = jest.fn(async () => undefined);
  const lealtad = jest.fn(async () => undefined);

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  beforeEach(() => {
    correo.mockClear();
    lealtad.mockClear();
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

  const payments = () =>
    new PaymentService(
      prisma as never,
      { enqueueOrderConfirmation: correo } as never,
      { awardLoyaltyForPaidOrder: lealtad } as never,
      new AuditService(prisma as never),
      undefined,
      undefined
    );
  const entregas = () => new PaidDeliveryService(prisma as never, payments());

  /**
   * Orden SPEI cuyo cobro entró tarde: el apartado venció, la orden quedó «por reembolsar» con el cobro asentado y la
   * butaca (o el cupo general) sigue libre.
   */
  async function seed({ general = false }: { general?: boolean } = {}) {
    seq += 1;
    const slug = `pde-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@pde.test`, country: 'MX' },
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
        data: { layoutId: layout.id, name: 'Platea', slug: `${slug}-platea` },
      });
      const row = await prisma.seatRow.create({ data: { sectionId: section.id, label: 'H' } });
      seatId = (
        await prisma.seat.create({
          data: { sectionId: section.id, rowId: row.id, label: '5', x: 0, y: 0 },
        })
      ).id;
    }
    const ticket = await prisma.ticket.create({
      data: { eventId: event.id, offerId: offer.id, seatId, code: `${slug}-1` },
    });
    if (general) {
      await prisma.ticket.create({
        data: { eventId: event.id, offerId: offer.id, code: `${slug}-2` },
      });
    }
    const user = await prisma.user.create({
      data: { email: `cliente-${slug}@pde.test`, firstName: 'Ana', lastName: 'Pérez' },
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
    const payment = await prisma.payment.create({
      data: {
        externalId: `cobro-${slug}`,
        status: 'COMPLETED',
        amount: '100',
        currency: 'MXN',
        method: 'SPEI',
        processedAt: new Date(),
      },
    });
    const order = await newOrder('a', { status: 'PENDING_REFUND', paymentId: payment.id });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: event.id,
        seatId,
        offerId: offer.id,
        sessionId: `ses-${slug}`,
        status: 'EXPIRED',
        releasedAt: new Date(),
        expiresAt: new Date(Date.now() - 600_000),
        orderId: order.id,
      },
    });
    await prisma.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'BANORTE',
        externalId: `cobro-${slug}`,
        amount: '100',
        currency: 'MXN',
        status: 'CANCELLED',
        metadata: { holdIds: [hold.id], items: [{ offerId: offer.id, holdIds: [hold.id] }] },
      },
    });
    return { slug, org, event, offer, seatId, ticket, user, order, hold, payment, newOrder };
  }
  type Caso = Awaited<ReturnType<typeof seed>>;

  async function foto(s: Caso) {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: s.order.id },
      include: { items: { include: { tickets: true } } },
    });
    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: s.offer.id } });
    const audit = await prisma.auditEvent.findMany({
      where: { entityId: s.order.id, action: 'order.paid_delivery' },
    });
    return {
      status: order.status,
      paymentId: order.paymentId,
      boletos: order.items.flatMap((i) => i.tickets.map((t) => t.status)),
      vendidos: offer.soldQuantity,
      quedan: offer.remainingQuantity,
      entregas: audit.map((a) => a.userId),
      pagos: await prisma.payment.count({
        where: { externalId: { startsWith: `cobro-${s.slug}` } },
      }),
    };
  }

  const ENTREGADA = { status: 'COMPLETED', boletos: ['SOLD'], vendidos: 1, quedan: 1, pagos: 1 };
  const INTACTA = { status: 'PENDING_REFUND', boletos: [], vendidos: 0, quedan: 2, pagos: 1 };

  const rechaza = (p: Promise<unknown>, code: string, motivo?: RegExp) =>
    expect(p).rejects.toMatchObject({
      status: 409,
      response: { code, ...(motivo ? { message: expect.stringMatching(motivo) } : {}) },
    });

  it('dice que se puede y con qué lugares antes de entregar, sin cambiar nada', async () => {
    const s = await seed();
    const r = await entregas().revisar(s.org.id, s.order.publicId);
    expect(r).toEqual({
      puedeEntregar: true,
      motivo: null,
      aviso: null,
      lugares: [{ zona: 'Platea', fila: 'H', asiento: '5', libre: true }],
      entregada: null,
    });
    expect(await foto(s)).toMatchObject(INTACTA);
  });

  it('entrega los boletos una vez, sin cobrar de nuevo, con quién lo hizo y un correo', async () => {
    const s = await seed();
    const r = await entregas().entregar(s.org.id, s.order.id, 'admin-1');
    expect(r).toMatchObject({ boletos: 1, correo: s.user.email, entregadaPor: 'admin-1' });
    const f = await foto(s);
    expect(f).toMatchObject(ENTREGADA);
    expect(f.paymentId).toBe(s.payment.id);
    expect(f.entregas).toEqual(['admin-1']);
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it('dos administradores entregan a la vez: un solo juego de boletos y un correo', async () => {
    const s = await seed();
    const [a, b] = await Promise.all([
      entregas().entregar(s.org.id, s.order.id, 'admin-1'),
      entregas().entregar(s.org.id, s.order.id, 'admin-2'),
    ]);
    expect(a).toEqual(b);
    const f = await foto(s);
    expect(f).toMatchObject(ENTREGADA);
    expect(f.entregas).toHaveLength(1);
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it('repetir la entrega devuelve lo mismo, sin correo doble', async () => {
    const s = await seed();
    const primera = await entregas().entregar(s.org.id, s.order.id, 'admin-1');
    const segunda = await entregas().entregar(s.org.id, s.order.id, 'admin-2');
    expect(segunda).toEqual(primera);
    expect(correo).toHaveBeenCalledTimes(1);
    expect((await foto(s)).boletos).toEqual(['SOLD']);
    const revision = await entregas().revisar(s.org.id, s.order.id);
    expect(revision).toMatchObject({ puedeEntregar: false, entregada: primera });
  });

  it('el lugar ya vendido a otra persona: se niega y queda solo reembolsar', async () => {
    const s = await seed();
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'SOLD' } });
    const r = await entregas().revisar(s.org.id, s.order.id);
    expect(r).toMatchObject({ puedeEntregar: false, lugares: [{ asiento: '5', libre: false }] });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'admin-1'), 'SOLO_REEMBOLSO', /ya no/);
    expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
    expect(correo).not.toHaveBeenCalled();
  });

  it('otra persona tiene apartado el lugar: tampoco se le quita', async () => {
    const s = await seed();
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        seatId: s.seatId,
        offerId: s.offer.id,
        sessionId: 'otra-sesion',
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'admin-1'), 'SOLO_REEMBOLSO');
    expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
  });

  it('otra organización: 404, igual que una orden que no existe', async () => {
    const s = await seed();
    const otra = await seed();
    const ajena = entregas().entregar(otra.org.id, s.order.id, 'admin-x');
    const inexistente = entregas().entregar(otra.org.id, 'no-existe', 'admin-x');
    const [a, b] = await Promise.all([ajena.catch((e) => e), inexistente.catch((e) => e)]);
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(a.response).toEqual(b.response);
    await expect(entregas().revisar(otra.org.id, s.order.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await foto(s)).toMatchObject(INTACTA);
  });

  it('con una devolución registrada: solo reembolsar', async () => {
    const s = await seed();
    await prisma.refund.create({
      data: { orderId: s.order.id, amount: '100', requestedBy: 'admin-1' },
    });
    await rechaza(
      entregas().entregar(s.org.id, s.order.id, 'admin-1'),
      'SOLO_REEMBOLSO',
      /devolución/
    );
    expect(await foto(s)).toMatchObject(INTACTA);
  });

  it('cobrado de menos: solo reembolsar', async () => {
    const s = await seed();
    await prisma.payment.update({ where: { id: s.payment.id }, data: { amount: '80' } });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'admin-1'), 'SOLO_REEMBOLSO', /total/);
  });

  it('evento cancelado o ya pasado: solo reembolsar', async () => {
    const s = await seed();
    await prisma.event.update({ where: { id: s.event.id }, data: { status: 'CANCELLED' } });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'SOLO_REEMBOLSO', /cancelado/);
    const p = await seed();
    await prisma.event.update({
      where: { id: p.event.id },
      data: { startsAt: new Date(Date.now() - 2 * DAY) },
    });
    await rechaza(entregas().entregar(p.org.id, p.order.id, 'a'), 'SOLO_REEMBOLSO', /pasó/);
  });

  it('una orden que no está por reembolsar no se entrega', async () => {
    const s = await seed();
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'CANCELLED' } });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'SOLO_REEMBOLSO');
    expect((await foto(s)).boletos).toEqual([]);
  });

  it.each([{ channel: 'TAQUILLA' }, { cashierId: 'cajera-1' }])(
    'venta de caja (%o): no se entrega desde el panel, porque el dinero pudo devolverse en la ventanilla',
    async (dato) => {
      const s = await seed();
      await prisma.order.update({ where: { id: s.order.id }, data: dato as never });
      await rechaza(
        entregas().entregar(s.org.id, s.order.id, 'a', { confirmado: true }),
        'SOLO_REEMBOLSO',
        /caja/
      );
      expect(await foto(s)).toMatchObject(INTACTA);
    }
  );

  it('si ya tiene esa compra pagada en otra orden, pide confirmarlo', async () => {
    const s = await seed();
    const otra = await s.newOrder('b', { status: 'COMPLETED', completedAt: new Date() });
    const r = await entregas().revisar(s.org.id, s.order.id);
    expect(r.puedeEntregar).toBe(true);
    expect(r.aviso).toContain(otra.publicId);
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'CONFIRMAR');
    expect(await foto(s)).toMatchObject(INTACTA);
    await entregas().entregar(s.org.id, s.order.id, 'a', { confirmado: true });
    expect(await foto(s)).toMatchObject(ENTREGADA);
  });

  it('admisión general con cupo se entrega; sin cupo, solo reembolsar', async () => {
    const s = await seed({ general: true });
    await entregas().entregar(s.org.id, s.order.id, 'a');
    expect(await foto(s)).toMatchObject(ENTREGADA);
    const lleno = await seed({ general: true });
    await prisma.ticket.updateMany({
      where: { eventId: lleno.event.id },
      data: { status: 'SOLD' },
    });
    const r = await entregas().revisar(lleno.org.id, lleno.order.id);
    expect(r).toMatchObject({ puedeEntregar: false, lugares: [{ zona: 'VIP', libre: false }] });
    await rechaza(entregas().entregar(lleno.org.id, lleno.order.id, 'a'), 'SOLO_REEMBOLSO');
  });

  it.each([{ general: false }, { general: true }])(
    'apartado que reclamó otra orden en curso (%o): no se le quita el lugar',
    async ({ general }) => {
      const s = await seed({ general });
      // El comprador cambió de forma de pago: la orden nueva reclamó el mismo apartado y aún no paga.
      const nueva = await s.newOrder('b', { status: 'PENDING' });
      await prisma.seatHold.update({
        where: { id: s.hold.id },
        data: {
          status: 'ACTIVE',
          releasedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
          orderId: nueva.id,
        },
      });
      await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });

      const r = await entregas().revisar(s.org.id, s.order.id);
      expect(r).toMatchObject({ puedeEntregar: false, lugares: [{ libre: false }] });
      await rechaza(
        entregas().entregar(s.org.id, s.order.id, 'a', { confirmado: true }),
        'SOLO_REEMBOLSO',
        /ya no/
      );
      expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
      expect(await prisma.seatHold.findUniqueOrThrow({ where: { id: s.hold.id } })).toMatchObject({
        status: 'ACTIVE',
        orderId: nueva.id,
      });
      expect(await prisma.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } })).toMatchObject({
        status: 'HELD',
        orderItemId: null,
      });
    }
  );

  it('la butaca se pierde entre la revisión y retomarla: 409, nada cambia y el intento queda anotado', async () => {
    const s = await seed();
    const pagos = payments();
    const retomar = pagos.retomarLugar.bind(pagos);
    jest.spyOn(pagos, 'retomarLugar').mockImplementationOnce(async (...args) => {
      await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'SOLD' } });
      return retomar(...args);
    });
    await rechaza(
      new PaidDeliveryService(prisma as never, pagos).entregar(s.org.id, s.order.id, 'admin-1'),
      'SOLO_REEMBOLSO',
      /ya no/
    );
    expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
    const anotado = await prisma.auditEvent.findMany({
      where: { entityId: s.order.id, action: 'order.paid_delivery_blocked' },
    });
    expect(anotado).toMatchObject([{ userId: 'admin-1', organizationId: s.org.id }]);
    expect((anotado[0]!.metadata as { motivo: string }).motivo).toMatch(/^Entrega a mano de /);
    expect(correo).not.toHaveBeenCalled();
  });

  it('un fallo al avisar no convierte en error una entrega ya hecha', async () => {
    const s = await seed();
    const pagos = payments();
    jest.spyOn(pagos, 'avisarCompraEmitida').mockRejectedValueOnce(new Error('sin cola'));
    await expect(
      new PaidDeliveryService(prisma as never, pagos).entregar(s.org.id, s.order.id, 'a')
    ).resolves.toMatchObject({ boletos: 1 });
    expect(await foto(s)).toMatchObject(ENTREGADA);
  });

  /**
   * Toma el candado de la orden, forma en la fila a `primera` y luego a `segunda`, y suelta: así cada orden de llegada de
   * la carrera se prueba de verdad.
   */
  async function enFila<A, B>(
    orderId: string,
    primera: () => Promise<A>,
    segunda: () => Promise<B>
  ) {
    const esperando = async (n: number) => {
      for (let i = 0; i < 400; i += 1) {
        const [fila] = await prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'
             AND query LIKE '%FROM "Order" WHERE id%FOR UPDATE%'`;
        if (fila!.n >= n) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('nadie quedó esperando el candado de la orden');
    };
    let a!: Promise<PromiseSettledResult<A>>;
    let b!: Promise<PromiseSettledResult<B>>;
    const acaba = <T>(p: Promise<T>): Promise<PromiseSettledResult<T>> =>
      Promise.allSettled([p]).then(([r]) => r!);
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

  const devolver = (s: Caso) => () =>
    payments().createRefund({
      orderId: s.order.id,
      reason: 'CUSTOMER_REQUEST',
      requestedBy: 'admin-2',
      organizationId: s.org.id,
    });

  it('devolución y entrega a la vez, llega primero la devolución: no se entrega', async () => {
    const s = await seed();
    const [devolucion, entrega] = await enFila(s.order.id, devolver(s), () =>
      entregas().entregar(s.org.id, s.order.id, 'admin-1')
    );
    expect(devolucion.status).toBe('fulfilled');
    expect(entrega).toMatchObject({
      status: 'rejected',
      reason: { status: 409, response: { code: 'SOLO_REEMBOLSO' } },
    });
    expect(await foto(s)).toMatchObject({ boletos: [], vendidos: 0, entregas: [] });
    expect(correo).not.toHaveBeenCalled();
  });

  it('devolución y entrega a la vez, llega primero la entrega: se entrega una vez y luego se devuelve', async () => {
    const s = await seed();
    const [entrega, devolucion] = await enFila(
      s.order.id,
      () => entregas().entregar(s.org.id, s.order.id, 'admin-1'),
      devolver(s)
    );
    expect(entrega.status).toBe('fulfilled');
    expect(devolucion.status).toBe('fulfilled');
    expect(await prisma.refund.count({ where: { orderId: s.order.id } })).toBe(1);
    expect((await foto(s)).entregas).toEqual(['admin-1']);
    // Devuelta: ya no se presenta como entregada.
    await rechaza(entregas().revisar(s.org.id, s.order.id), 'SOLO_REEMBOLSO', /devol/);
  });

  it('entregada y con una devolución solo pedida: dice que está en curso, no que ya se devolvió', async () => {
    const s = await seed();
    await entregas().entregar(s.org.id, s.order.id, 'a');
    await prisma.refund.create({
      data: { orderId: s.order.id, amount: '100', requestedBy: 'admin-2' },
    });
    await rechaza(entregas().revisar(s.org.id, s.order.id), 'SOLO_REEMBOLSO', /en curso/);
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'SOLO_REEMBOLSO', /en curso/);
  });

  it('entregada a mano mientras la compra repetida esperaba su pago: esa se frena para devolver', async () => {
    const s = await seed({ general: true });
    // Volvió a comprar lo mismo (otra zona igual) y todavía no paga: la entrega no avisa nada.
    const b = await s.newOrder('b', { status: 'PENDING' });
    const boleto = await prisma.ticket.findFirstOrThrow({
      where: { eventId: s.event.id, id: { not: s.ticket.id } },
    });
    await prisma.ticket.update({ where: { id: boleto.id }, data: { status: 'HELD' } });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        sessionId: `ses-b-${s.slug}`,
        expiresAt: new Date(Date.now() + 600_000),
        orderId: b.id,
      },
    });
    await prisma.paymentIntent.create({
      data: {
        orderId: b.id,
        provider: 'BANORTE',
        externalId: `cobro-${s.slug}-b`,
        amount: '100',
        currency: 'MXN',
        status: 'PENDING',
        metadata: { holdIds: [hold.id], items: [{ offerId: s.offer.id, holdIds: [hold.id] }] },
      },
    });
    await expect(entregas().revisar(s.org.id, s.order.id)).resolves.toMatchObject({
      puedeEntregar: true,
      aviso: null,
    });
    await entregas().entregar(s.org.id, s.order.id, 'admin-1');

    await expect(
      payments().completeOrder(b.id, `cobro-${s.slug}-b`, {
        amount: 100,
        currency: 'MXN',
        source: 'banorte_ipn',
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      status: 'PENDING_REFUND',
    });
    expect(await prisma.ticket.count({ where: { orderItem: { orderId: b.id } } })).toBe(0);
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it('apartado ya convertido en boletos de otra compra: es lugar ocupado aunque se vea libre', async () => {
    const s = await seed();
    const otra = await s.newOrder('b', { status: 'REFUNDED', completedAt: new Date() });
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { status: 'CONVERTED', orderId: otra.id },
    });
    await expect(entregas().revisar(s.org.id, s.order.id)).resolves.toMatchObject({
      puedeEntregar: false,
      motivo: expect.stringMatching(/ya no/),
      lugares: [{ libre: false }],
    });
    await rechaza(
      entregas().entregar(s.org.id, s.order.id, 'a', { confirmado: true }),
      'SOLO_REEMBOLSO',
      /ya no/
    );
    expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
  });

  it('la butaca se pierde al convertirla: también es lugar ocupado', async () => {
    const s = await seed();
    const pagos = payments();
    const retomar = pagos.retomarLugar.bind(pagos);
    jest.spyOn(pagos, 'retomarLugar').mockImplementationOnce(async (...args) => {
      await retomar(...args);
      // Dentro de la misma transacción, que ya tiene el renglón: la conversión no lo encuentra apartado.
      await args[0].ticket.update({ where: { id: s.ticket.id }, data: { status: 'SOLD' } });
    });
    await rechaza(
      new PaidDeliveryService(prisma as never, pagos).entregar(s.org.id, s.order.id, 'a'),
      'SOLO_REEMBOLSO',
      /ya no/
    );
    expect(await foto(s)).toMatchObject({ ...INTACTA, entregas: [] });
  });

  it('entregada y después devuelta: consultar o repetir ya no dice «entregados»', async () => {
    const s = await seed();
    await entregas().entregar(s.org.id, s.order.id, 'a');
    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'REFUNDED' } });
    await rechaza(entregas().revisar(s.org.id, s.order.id), 'SOLO_REEMBOLSO', /devolvió/);
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'SOLO_REEMBOLSO', /devolvió/);
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['DRAFT', /publicado/],
    ['COMPLETED', /terminó/],
  ])('evento en %s: solo reembolsar', async (status, motivo) => {
    const s = await seed();
    await prisma.event.update({ where: { id: s.event.id }, data: { status: status as never } });
    await rechaza(entregas().entregar(s.org.id, s.order.id, 'a'), 'SOLO_REEMBOLSO', motivo);
    expect(await foto(s)).toMatchObject(INTACTA);
  });

  it('el cobro normal sigue igual: la orden pendiente con su apartado vivo se completa una vez', async () => {
    const s = await seed();
    await prisma.order.update({
      where: { id: s.order.id },
      data: { status: 'PENDING', paymentId: null },
    });
    await prisma.payment.delete({ where: { id: s.payment.id } });
    await prisma.seatHold.update({
      where: { id: s.hold.id },
      data: { status: 'ACTIVE', releasedAt: null, expiresAt: new Date(Date.now() + 600_000) },
    });
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'HELD' } });
    await prisma.paymentIntent.updateMany({
      where: { orderId: s.order.id },
      data: { status: 'PENDING' },
    });
    await payments().completeOrder(s.order.id, `cobro-${s.slug}`, {
      amount: 100,
      currency: 'MXN',
      source: 'banorte_ipn',
    });
    expect(await foto(s)).toMatchObject({ ...ENTREGADA, entregas: [] });
    expect(correo).toHaveBeenCalledTimes(1);
  });

  it('un aviso de cobro que llega después de entregar no emite ni cobra otra vez', async () => {
    const s = await seed();
    await entregas().entregar(s.org.id, s.order.id, 'a');
    await payments().completeOrder(s.order.id, `cobro-${s.slug}`, {
      amount: 100,
      currency: 'MXN',
      source: 'banorte_ipn',
    });
    expect(await foto(s)).toMatchObject(ENTREGADA);
    expect(correo).toHaveBeenCalledTimes(1);
  });
});
