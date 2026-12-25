import { PrismaClient, SalesChannel } from '@prisma/client';
import { HoldMapService } from './hold-map.service';

/**
 * El plano de apartados contra Postgres de verdad: «está pagando» sale de una consulta sobre JSON y el aislamiento entre
 * organizaciones depende de los filtros reales. Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (`_test`)
 * con las migraciones aplicadas.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const TAG = 'hmp';
const RUN = Date.now().toString(36);

suite('Plano de apartados · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

  beforeAll(() => {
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
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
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

  /** Evento con una butaca apartada en línea (reclamada por una orden) y un bloqueo. */
  async function seed() {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const cajera = await prisma.user.create({
      data: {
        email: `caja-${slug}@${TAG}.test`,
        firstName: 'Rosa',
        lastName: 'Martínez',
        role: 'TAQUILLA',
        organizationId: org.id,
      },
    });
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
    const seats = await Promise.all(
      ['1', '2', '3'].map((label, i) =>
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
        totalQuantity: 3,
        remainingQuantity: 3,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    const tickets = await Promise.all(
      seats.map((seat, i) =>
        prisma.ticket.create({
          data: {
            eventId: event.id,
            offerId: offer.id,
            seatId: seat.id,
            status: (['HELD', 'HELD', 'BLOCKED'] as const)[i],
            code: `${slug}-${i}`,
          },
        })
      )
    );
    const order = await prisma.order.create({
      data: {
        publicId: `BT-${slug}`,
        organizationId: org.id,
        eventId: event.id,
        userId: cajera.id,
        status: 'PENDING',
        buyerName: 'Comprador Secreto',
        buyerEmail: 'secreto@comprador.test',
        buyerPhone: '2221234567',
        subtotal: '100.00',
        fees: '0.00',
        taxAmount: '0.00',
        totalAmount: '100.00',
        commissionAmount: '0.00',
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const base = {
      eventId: event.id,
      offerId: offer.id,
      expiresAt: new Date(Date.now() + 600_000),
    };
    const enLinea = await prisma.seatHold.create({
      data: { ...base, seatId: seats[0]!.id, channel: SalesChannel.WEB, orderId: order.id },
    });
    const enCaja = await prisma.seatHold.create({
      data: {
        ...base,
        seatId: seats[1]!.id,
        channel: SalesChannel.TAQUILLA,
        cashierId: cajera.id,
        sessionId: 'turno',
      },
    });
    const intent = await prisma.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'CENTUMPAY',
        amount: '100.00',
        currency: 'MXN',
        metadata: { holdIds: [enLinea.id] },
      },
    });
    await prisma.inventoryBlock.create({
      data: {
        eventId: event.id,
        ticketId: tickets[2]!.id,
        seatId: seats[2]!.id,
        reason: 'Cortesías del patrocinador',
        category: 'CORTESIA',
        blockedBy: cajera.id,
      },
    });
    return { org, event, cajera, order, intent, enLinea, enCaja, seats };
  }

  const service = () => new HoldMapService(prisma as never);

  it('marca «está pagando» con el mismo criterio que soltar, y deja de hacerlo con el rechazo', async () => {
    const s = await seed();
    const admin = { userId: 'jefa', role: 'ADMIN' };
    const leer = async () => {
      const map = await service().read(s.event.id, s.org.id, admin);
      return Object.fromEntries(map.holds.map((h) => [h.id, [h.kind, h.paying, h.canRelease]]));
    };
    expect(await leer()).toEqual({
      [s.enLinea.id]: ['online', true, false],
      [s.enCaja.id]: ['box', false, true],
    });

    await prisma.order.update({ where: { id: s.order.id }, data: { status: 'FAILED' } });
    await prisma.paymentIntent.update({ where: { id: s.intent.id }, data: { status: 'FAILED' } });
    expect((await leer())[s.enLinea.id]).toEqual(['online', false, true]);
  });

  it('no entrega nada del comprador y solo lee su organización', async () => {
    const s = await seed();
    const otra = await seed();
    const map = await service().read(s.event.id, s.org.id, {
      userId: s.cajera.id,
      role: 'TAQUILLA',
    });
    const texto = JSON.stringify(map);
    for (const dato of ['secreto@comprador.test', '2221234567', 'Comprador Secreto', s.order.id]) {
      expect(texto).not.toContain(dato);
    }
    expect(texto).not.toContain(otra.enCaja.id);
    expect(map.holds.find((h) => h.id === s.enCaja.id)).toMatchObject({
      who: 'Rosa M.',
      mine: true,
      canRelease: true,
    });
    expect(map.blocks).toEqual([
      expect.objectContaining({ category: 'CORTESIA', reason: 'Cortesías del patrocinador' }),
    ]);
    expect(map.seats.blocked).toEqual([s.seats[2]!.id]);
    await expect(
      service().read(s.event.id, otra.org.id, { userId: 'x', role: 'ADMIN' })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('al artista no le llega ningún nombre ni dato de comprador, ni motivos', async () => {
    const s = await seed();
    // Aunque el apartado fuera suyo en la base, de solo lectura no sale quién.
    const map = await service().read(s.event.id, s.org.id, { userId: 'artista', role: 'ARTIST' });
    const texto = JSON.stringify(map);
    for (const dato of [
      'secreto@comprador.test',
      '2221234567',
      'Comprador Secreto',
      s.order.id,
      s.order.publicId,
      s.cajera.id,
      s.cajera.email,
      'Rosa',
      'Martínez',
      'patrocinador',
    ]) {
      expect(texto).not.toContain(dato);
    }
    expect(map.access).toBe('read');
    expect(map.holds).toHaveLength(2);
    for (const h of map.holds) {
      expect(h).toMatchObject({ who: null, mine: false, canRelease: false });
    }
    expect(map.blocks).toEqual([
      expect.objectContaining({ category: 'CORTESIA', label: null, reason: null, by: null }),
    ]);
  });
});
