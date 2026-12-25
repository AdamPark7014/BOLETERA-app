import { PrismaClient } from '@prisma/client';
import { EventDatesService } from './event-dates.service';

/**
 * Cambiar una fecha no puede llevarse los lugares que alguien bloqueó (25-12-2026). Cambiar de recinto borra el plano y
 * los boletos libres de esa fecha; los bloqueados tienen dueño y motivo.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones
 * aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const TAG = 'fbloq';
const RUN = Date.now().toString(36);

suite('Cambiar una fecha con lugares bloqueados · contra Postgres', () => {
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
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.eventSeries.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Una fecha en borrador con dos boletos: uno libre y otro bloqueado para producción. */
  async function seed() {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const recinto = (n: number) =>
      prisma.venue.create({
        data: {
          organizationId: org.id,
          name: `${slug}-r${n}`,
          slug: `${slug}-r${n}`,
          address: 'Calle 1',
          city: 'Puebla',
          state: 'Puebla',
          country: 'MX',
          timezone: 'America/Mexico_City',
          totalCapacity: 10,
        },
      });
    const [aqui, alla] = [await recinto(1), await recinto(2)];
    const series = await prisma.eventSeries.create({
      data: {
        organizationId: org.id,
        venueId: aqui.id,
        name: slug,
        slug,
        kind: 'SERIES',
        status: 'ACTIVE',
        timezone: 'America/Mexico_City',
      },
    });
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: aqui.id,
        seriesId: series.id,
        title: `Fecha ${slug}`,
        startsAt: new Date('2099-05-10T02:30:00.000Z'),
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
        startDate: new Date(),
        endDate: new Date('2099-05-10T02:30:00.000Z'),
      },
    });
    const boleto = (n: number) =>
      prisma.ticket.create({
        data: { eventId: event.id, offerId: offer.id, code: `${slug}-${n}` },
      });
    await boleto(1);
    const apartado = await boleto(2);
    return { org, series, event, alla, ticket: apartado };
  }
  type Caso = Awaited<ReturnType<typeof seed>>;

  async function bloquea(s: Caso) {
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await prisma.inventoryBlock.create({
      data: {
        eventId: s.event.id,
        ticketId: s.ticket.id,
        reason: 'cámara de producción',
        blockedBy: 'prueba',
      },
    });
  }

  function service(db: unknown = prisma) {
    const instance = Object.create(EventDatesService.prototype) as EventDatesService;
    Object.assign(instance, {
      prisma: db,
      series: { getSeries: jest.fn(async () => ({})) },
      audit: { log: jest.fn() },
      logger: { log: jest.fn(), warn: jest.fn() },
    });
    return instance;
  }

  const cambia = (s: Caso, patch: object, db?: unknown) =>
    service(db).updateDate(s.org.id, s.series.id, s.event.id, { ...patch, force: true });

  async function estado(s: Caso) {
    const [event, boletos, bloqueos] = await Promise.all([
      prisma.event.findUniqueOrThrow({ where: { id: s.event.id } }),
      prisma.ticket.findMany({ where: { eventId: s.event.id }, orderBy: { code: 'asc' } }),
      prisma.inventoryBlock.count({ where: { eventId: s.event.id, releasedAt: null } }),
    ]);
    return { venueId: event.venueId, boletos: boletos.map((t) => t.status), bloqueos };
  }

  it('cambiar de recinto con un lugar bloqueado se niega y no borra nada', async () => {
    const s = await seed();
    await bloquea(s);
    const error = (await cambia(s, { venueId: s.alla.id }).catch((e: unknown) => e)) as {
      status: number;
      message: string;
    };
    expect(error).toMatchObject({ status: 409 });
    expect(error.message).toContain('1 lugar bloqueado');
    // El panel cambia por «Alguien más cambió esto» cualquier mensaje de más de 160 (admin/lib/errors.ts).
    expect(error.message.length).toBeLessThanOrEqual(160);
    expect(await estado(s)).toEqual({
      venueId: s.event.venueId,
      boletos: ['AVAILABLE', 'BLOCKED'],
      bloqueos: 1,
    });
  });

  it('mover el día sí se puede: el bloqueo sigue donde estaba', async () => {
    const s = await seed();
    await bloquea(s);
    await cambia(s, { startLocal: '2099-06-10T20:30' });
    expect(await estado(s)).toMatchObject({ boletos: ['AVAILABLE', 'BLOCKED'], bloqueos: 1 });
  });

  it('desbloqueado, el cambio de recinto procede', async () => {
    const s = await seed();
    await bloquea(s);
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'AVAILABLE' } });
    await prisma.inventoryBlock.updateMany({
      where: { eventId: s.event.id },
      data: { releasedAt: new Date(), releasedBy: 'prueba' },
    });
    await cambia(s, { venueId: s.alla.id });
    expect(await estado(s)).toEqual({ venueId: s.alla.id, boletos: [], bloqueos: 0 });
  });

  it('lo que sobra por cupo no traba el cambio de recinto: no es un bloqueo de nadie', async () => {
    const s = await seed();
    await prisma.ticket.update({ where: { id: s.ticket.id }, data: { status: 'BLOCKED' } });
    await prisma.inventoryBlock.create({
      data: {
        eventId: s.event.id,
        ticketId: s.ticket.id,
        category: 'SOBRA_CUPO',
        reason: 'Sobra por cupo del plano',
        blockedBy: 'prueba',
      },
    });
    await cambia(s, { venueId: s.alla.id });
    expect(await estado(s)).toEqual({ venueId: s.alla.id, boletos: [], bloqueos: 0 });
  });

  it('bloqueado mientras se guardaba: no se borra ni se cambia', async () => {
    const s = await seed();
    const conBloqueoEnMedio = new Proxy(prisma, {
      get(target, key) {
        if (key !== '$transaction') return Reflect.get(target, key) as unknown;
        return async (fn: Parameters<PrismaClient['$transaction']>[0]) => {
          await bloquea(s);
          return target.$transaction(fn as never);
        };
      },
    });
    await expect(cambia(s, { venueId: s.alla.id }, conBloqueoEnMedio)).rejects.toMatchObject({
      status: 409,
    });
    expect(await estado(s)).toEqual({
      venueId: s.event.venueId,
      boletos: ['AVAILABLE', 'BLOCKED'],
      bloqueos: 1,
    });
  });
});
