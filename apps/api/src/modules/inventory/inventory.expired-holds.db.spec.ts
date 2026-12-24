import { PrismaClient, SalesChannel } from '@prisma/client';
import { InventoryService } from './inventory.service';

/**
 * Un apartado vencido cuenta como libre al leer y al apartar, aunque el worker no corra (24-12-2026).
 *
 * Antes: si el worker (`releaseExpiredHolds`) estaba caído o atrasado, el boleto se quedaba HELD con su apartado
 * vencido; la caja y la tienda lo veían ocupado y apartarlo fallaba. Ahora la API barre los apartados vencidos del
 * evento antes de leer disponibilidad y antes de apartar. Un apartado VIVO no se toca: eso sería doble venta.
 *
 * Contra Postgres de verdad (la base de la laptop está en `America/Mexico_City`, así que también cubre que el corte
 * se haga en UTC). Solo corre con `HOLD_CLAIM_DB_URL` apuntando a una base DESECHABLE terminada en `_test` con las
 * migraciones aplicadas; en la corrida normal se salta.
 *
 *   HOLD_CLAIM_DB_URL=postgresql://…@127.0.0.1:5432/boletera_claim_test?schema=public \
 *     node node_modules/jest/bin/jest.js inventory.expired-holds.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

const TAG = 'exh';
const MIN = 60_000;

suite('InventoryService · apartados vencidos sin worker · contra Postgres', () => {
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
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      const venues = await prisma.venue.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.venueLayout.deleteMany({ where: { venueId: { in: venues.map((v) => v.id) } } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  function service() {
    const redis = {
      acquireLock: jest.fn().mockResolvedValue('ACQUIRED'),
      releaseLock: jest.fn().mockResolvedValue(true),
      setJson: jest.fn().mockResolvedValue(true),
      getJson: jest.fn().mockResolvedValue(null),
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
      {} as never,
      {
        assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
        releasePhaseQuota: async () => undefined,
      } as never
    );
  }

  /** Evento con una zona numerada de dos butacas y una general de tres boletos, todo HELD de entrada. */
  async function seed() {
    seq += 1;
    const slug = `${TAG}-${Date.now().toString(36)}-${seq}`;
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
    const [vencida, viva] = await Promise.all(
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
    const offer = (name: string) =>
      prisma.offer.create({
        data: {
          eventId: event.id,
          name,
          zone: name,
          basePrice: '100.00',
          totalQuantity: 5,
          remainingQuantity: 5,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 30 * 86_400_000),
        },
      });
    const vip = await offer('VIP');
    const general = await offer('General');

    let codes = 0;
    const ticket = (offerId: string, seatId: string | null) =>
      prisma.ticket.create({
        data: {
          eventId: event.id,
          offerId,
          seatId,
          status: 'HELD',
          code: `${slug}-${(codes += 1)}`,
        },
      });
    await ticket(vip.id, vencida.id);
    await ticket(vip.id, viva.id);
    for (let i = 0; i < 3; i++) await ticket(general.id, null);

    const hold = (data: { seatId?: string; offerId: string; quantity: number; minutes: number }) =>
      prisma.seatHold.create({
        data: {
          eventId: event.id,
          seatId: data.seatId,
          offerId: data.offerId,
          quantity: data.quantity,
          channel: SalesChannel.TAQUILLA,
          sessionId: `${slug}-otra-caja`,
          expiresAt: new Date(Date.now() + data.minutes * MIN),
        },
      });
    // Vencidos hace diez minutos (el worker no corrió) y vivos por cinco más.
    const holdVencido = await hold({
      seatId: vencida.id,
      offerId: vip.id,
      quantity: 1,
      minutes: -10,
    });
    const holdVivo = await hold({ seatId: viva.id, offerId: vip.id, quantity: 1, minutes: 5 });
    await hold({ offerId: general.id, quantity: 2, minutes: -10 });
    await hold({ offerId: general.id, quantity: 1, minutes: 5 });

    return { event, vip, general, vencida, viva, holdVencido, holdVivo };
  }

  it('la disponibilidad cuenta como libre la butaca y los boletos de apartados vencidos, no los vivos', async () => {
    const s = await seed();
    const snap = await service().getAvailability(s.event.id);
    expect(snap.totals.AVAILABLE).toBe(3); // la butaca vencida + 2 generales
    expect(snap.totals.HELD).toBe(2); // la butaca viva + 1 general
    expect(snap.activeHolds).toBe(2);

    const vencido = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdVencido.id } });
    expect(vencido.status).toBe('EXPIRED');
    const vivo = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdVivo.id } });
    expect(vivo.status).toBe('ACTIVE');
  });

  it('otra caja puede apartar la butaca de un apartado vencido; la de un apartado vivo sigue ocupada', async () => {
    const s = await seed();
    const inv = service();
    const caja = { eventId: s.event.id, channel: SalesChannel.TAQUILLA, sessionId: 'caja-b' };

    const ok = await inv.createHold({ ...caja, seatIds: [s.vencida.id] });
    expect(ok.holds).toHaveLength(1);
    expect(ok.holds[0].seatId).toBe(s.vencida.id);

    await expect(inv.createHold({ ...caja, seatIds: [s.viva.id] })).rejects.toThrow();

    // Sin doble venta: un solo boleto por butaca y un solo apartado vivo por butaca.
    const vivos = await prisma.seatHold.findMany({
      where: { eventId: s.event.id, seatId: { not: null }, status: 'ACTIVE' },
      select: { seatId: true },
    });
    expect(vivos.map((h) => h.seatId).sort()).toEqual([s.vencida.id, s.viva.id].sort());
  });

  it('en admisión general se pueden apartar los boletos de un apartado vencido, pero no los del vivo', async () => {
    const s = await seed();
    const inv = service();
    const caja = {
      eventId: s.event.id,
      channel: SalesChannel.TAQUILLA,
      sessionId: 'caja-b',
      offerId: s.general.id,
    };

    const ok = await inv.createHold({ ...caja, quantity: 2 });
    expect(ok.holds.reduce((n, h) => n + (h.quantity ?? 1), 0)).toBe(2);
    await expect(inv.createHold({ ...caja, quantity: 1 })).rejects.toThrow();

    const held = await prisma.ticket.count({
      where: { eventId: s.event.id, offerId: s.general.id, status: 'HELD' },
    });
    expect(held).toBe(3); // 2 de la caja B + 1 del apartado vivo
  });
});
