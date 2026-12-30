import { PrismaClient } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { AccessService } from './access.service';

/**
 * Puertas y reingreso contra Postgres de verdad: solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE
 * (nombre terminado en `_test`) con las migraciones aplicadas.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(60_000);

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

suite('Puertas de una función · contra Postgres', () => {
  let prisma: PrismaClient;
  let access: AccessService;
  const orgs: string[] = [];
  let seq = 0;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    access = new AccessService(prisma as never, new AuditService(prisma as never));
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const organizationId of orgs) {
      const deEvento = { event: { organizationId } };
      await prisma.ticketScan.deleteMany({ where: { ticket: deEvento } });
      await prisma.ticket.deleteMany({ where: deEvento });
      await prisma.offer.deleteMany({ where: deEvento });
      await prisma.event.deleteMany({ where: { organizationId } });
      await prisma.venue.deleteMany({ where: { organizationId } });
      await prisma.organization.delete({ where: { id: organizationId } }).catch(() => undefined);
    }
    await prisma.auditEvent.deleteMany({ where: { userId: `admin-${RUN}` } });
    await prisma.$disconnect();
  });

  async function seed() {
    seq += 1;
    const slug = `pta-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@pta.test`, country: 'MX' },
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
    const evento = async (n: string) => {
      const event = await prisma.event.create({
        data: {
          slug: `${slug}-${n}`,
          organizationId: org.id,
          venueId: venue.id,
          title: `Evento ${n}`,
          startsAt: new Date(Date.now() + 3_600_000),
          timezone: 'America/Mexico_City',
          totalCapacity: 10,
          metadata: { eventKind: 'single' },
        },
      });
      const tickets: Record<string, { id: string; code: string }> = {};
      for (const [name, zone] of [
        ['VIP', 'vip'],
        ['General', 'general'],
      ]) {
        const offer = await prisma.offer.create({
          data: {
            eventId: event.id,
            name,
            zone,
            basePrice: zone === 'vip' ? '500.00' : '100.00',
            totalQuantity: 5,
            remainingQuantity: 5,
            startDate: new Date(Date.now() - 86_400_000),
            endDate: new Date(Date.now() + 86_400_000),
          },
        });
        tickets[zone] = await prisma.ticket.create({
          data: {
            eventId: event.id,
            offerId: offer.id,
            code: `${slug}-${n}-${zone}`,
            status: 'SOLD',
          },
          select: { id: true, code: true },
        });
      }
      return { id: event.id, tickets };
    };
    const actor = { userId: `admin-${RUN}`, organizationId: org.id, role: 'ADMIN' };
    const gate = {
      scannedBy: `puerta-${RUN}`,
      channel: 'ADMIN',
      scannerOrganizationId: org.id,
      scannerRole: 'SCANNER',
    };
    return { org, venue, uno: await evento('a'), otro: await evento('b'), actor, gate };
  }

  const reparto = [
    { name: 'Norte', allowedZones: ['vip'] },
    { name: 'Sur', allowedZones: ['general'] },
  ];

  it('se guardan, la puerta equivocada lo dice y la correcta deja pasar', async () => {
    const s = await seed();
    const saved = await access.saveGates(
      s.uno.id,
      { gates: reparto, reentryAllowed: true, maxReentries: 2 },
      s.actor
    );
    expect(saved).toMatchObject({ gateRules: true, reentryAllowed: true, maxReentries: 2 });
    expect(saved.zones.map((z) => z.name)).toEqual(['VIP', 'General']);
    expect(saved.gates.map((g) => [g.name, g.allowedZones])).toEqual([
      ['Norte', ['vip']],
      ['Sur', ['general']],
    ]);
    // Lo demás de los datos del evento sigue ahí.
    const event = await prisma.event.findUniqueOrThrow({ where: { id: s.uno.id } });
    expect(event.metadata).toMatchObject({ eventKind: 'single' });

    const [norte, sur] = saved.gates;
    const scan = (zoneId: string) =>
      access.scanTicket({
        ...s.gate,
        eventId: s.uno.id,
        ticketCode: s.uno.tickets.vip.code,
        zoneId,
      });
    const err = await scan(sur.id).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'WRONG_GATE', correctGateLabel: 'Norte' });
    await expect(scan(norte.id)).resolves.toMatchObject({ action: 'ENTRY' });
    const again = await scan(norte.id).catch((e) => e);
    expect(again.getResponse()).toMatchObject({ firstScanZoneName: 'Norte' });
  });

  it('no quita una puerta con entradas ni una que usa otro evento por venir', async () => {
    const s = await seed();
    const { gates } = await access.saveGates(s.uno.id, { gates: reparto }, s.actor);
    const [norte, sur] = gates.map((g) => ({ id: g.id, name: g.name, allowedZones: [] }));
    await access.saveGates(s.otro.id, { gates: [norte, sur] }, s.actor);
    await expect(access.saveGates(s.uno.id, { gates: [norte] }, s.actor)).rejects.toThrow(
      'también la usa «Evento b»'
    );

    await access.scanTicket({
      ...s.gate,
      eventId: s.uno.id,
      ticketCode: s.uno.tickets.general.code,
      zoneId: sur.id,
    });
    await expect(access.saveGates(s.uno.id, { gates: [norte] }, s.actor)).rejects.toThrow(
      'ya tiene entradas registradas'
    );
    expect(await prisma.accessZone.count({ where: { venueId: s.venue.id } })).toBe(2);
  });

  it('otra organización no las toca, y en un recinto ajeno no se crean', async () => {
    const s = await seed();
    const ajeno = await seed();
    await expect(access.saveGates(s.uno.id, { gates: reparto }, ajeno.actor)).rejects.toMatchObject(
      { status: 403 }
    );

    await prisma.event.update({ where: { id: s.uno.id }, data: { venueId: ajeno.venue.id } });
    await expect(access.saveGates(s.uno.id, { gates: reparto }, s.actor)).rejects.toThrow(
      'de otra organización'
    );
  });

  it('un reingreso y una salida a la vez en varias puertas: solo una pasa', async () => {
    const s = await seed();
    await access.saveGates(s.uno.id, { gates: [], reentryAllowed: true, maxReentries: 5 }, s.actor);
    const scan = (mode: 'ENTRY' | 'EXIT') =>
      access.scanTicket({
        ...s.gate,
        eventId: s.uno.id,
        ticketCode: s.uno.tickets.vip.code,
        mode,
      });
    await scan('ENTRY');
    for (const mode of ['EXIT', 'ENTRY'] as const) {
      const results = await Promise.allSettled([scan(mode), scan(mode), scan(mode), scan(mode)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    }
  });
});
