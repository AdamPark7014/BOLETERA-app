import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient, SalesChannel } from '@prisma/client';
import { InventoryService } from './inventory.service';
import { reclaimExpiredHoldsForEvent } from './reclaim-expired-holds';

/**
 * Admisión general: tomar o soltar EXACTAMENTE los boletos pedidos (25-12-2026).
 *
 * `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED LIMIT n)` no respeta `n` cuando Postgres elige un ciclo
 * anidado: vuelve a ejecutar la subconsulta por cada fila y cada vuelta toma otros `n`. Pedir 2 apartaba 3 y soltar un
 * apartado soltaba el boleto de otro. El plan depende de las estadísticas, así que aquí se le obliga para que la
 * prueba no dependa de la suerte.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (`_test`) con las migraciones aplicadas.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

const TAG = 'gal';
const RUN = Date.now().toString(36);
jest.setTimeout(40_000);

suite('Admisión general · exactamente los boletos pedidos · contra Postgres', () => {
  const clientes: PrismaClient[] = [];
  const orgs: string[] = [];
  let prisma: PrismaClient;
  let seq = 0;

  /** Una sola conexión por cliente, para que el plan forzado valga en todas sus consultas. */
  async function cliente() {
    const destino = new URL(url!);
    destino.searchParams.set('connection_limit', '1');
    const db = new PrismaClient({ datasources: { db: { url: destino.toString() } } });
    for (const opcion of ['hashjoin', 'mergejoin', 'hashagg', 'material', 'sort']) {
      await db.$executeRawUnsafe(`SET enable_${opcion} = off`);
    }
    clientes.push(db);
    return db;
  }

  beforeAll(async () => {
    prisma = await cliente();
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
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await Promise.all(clientes.map((c) => c.$disconnect()));
  }, 120_000);

  function inventory(db: PrismaClient) {
    const redis = {
      getJson: async () => null,
      setJson: async () => undefined,
      acquireLock: async () => 'ACQUIRED',
      releaseLock: async () => true,
      existingKeys: async () => new Set<string>(),
      incrementWithTtl: async () => 0,
      decrement: async () => 0,
      del: async () => 0,
    };
    return new InventoryService(
      db as never,
      redis as never,
      {
        getOrSet: async (_k: string, _t: number, load: () => unknown) => load(),
        invalidate: async () => undefined,
        availabilityKey: (id: string) => id,
      } as never,
      { assertAvailable: async () => undefined } as never,
      { notifyBatch: async () => undefined } as never,
      {
        assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
        releasePhaseQuota: async () => undefined,
      } as never
    );
  }

  /** Zona general con `total` boletos, los primeros `held` ya retenidos. */
  async function seed(total: number, held = 0) {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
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
        totalCapacity: total,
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
        totalCapacity: total,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: total,
        remainingQuantity: total,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await prisma.ticket.createMany({
      data: Array.from({ length: total }, (_, i) => ({
        eventId: event.id,
        offerId: offer.id,
        code: `${slug}-${i}`,
        status: i < held ? ('HELD' as const) : ('AVAILABLE' as const),
      })),
    });
    await prisma.$executeRawUnsafe('ANALYZE "Ticket"');
    return { event, offer };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  const apartado = (s: Seed, quantity: number, minutes: number) =>
    prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity,
        channel: SalesChannel.TAQUILLA,
        sessionId: 'otra-caja',
        expiresAt: new Date(Date.now() + minutes * 60_000),
      },
    });
  const retenidos = (s: Seed) =>
    prisma.ticket.count({ where: { eventId: s.event.id, status: 'HELD' } });
  const pedir = (db: PrismaClient, s: Seed, quantity: number, caja: string) =>
    inventory(db).createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity,
      sessionId: caja,
      channel: SalesChannel.TAQUILLA,
      cashierId: caja,
    });

  it('pedir 2 boletos aparta exactamente 2', async () => {
    const s = await seed(5);
    const result = await pedir(prisma, s, 2, 'caja-1');
    expect(result.holds).toHaveLength(2);
    expect(await retenidos(s)).toBe(2);
  });

  it('soltar un apartado de 2 no suelta el boleto del apartado de otro', async () => {
    const s = await seed(5, 3);
    const mio = await apartado(s, 2, 5);
    await apartado(s, 1, 5);
    await inventory(prisma).releaseHold(mio.id);
    expect(await retenidos(s)).toBe(1);
  });

  it('el barrido de un apartado vencido no suelta el boleto de uno vivo', async () => {
    const s = await seed(5, 3);
    await apartado(s, 2, -10);
    await apartado(s, 1, 5);
    await reclaimExpiredHoldsForEvent(prisma, s.event.id);
    expect(await retenidos(s)).toBe(1);
  });

  it('cuatro cajas a la vez: cada una recibe sus 3 y nadie toma los de otra', async () => {
    const s = await seed(12);
    const cajas = await Promise.all([cliente(), cliente(), cliente(), cliente()]);
    const results = await Promise.allSettled(cajas.map((db, i) => pedir(db, s, 3, `caja-${i}`)));
    const recibidos = results.map((r) => (r.status === 'fulfilled' ? r.value.holds.length : 0));
    expect(recibidos).toEqual([3, 3, 3, 3]);
    expect(await retenidos(s)).toBe(12);
  });
});

/** Corre siempre, sin base: el patrón que tomaba de más no puede volver a ninguna consulta de boletos. */
describe('Boletos: el límite va en un CTE, nunca en `IN (SELECT … LIMIT)`', () => {
  const apps = join(__dirname, '..', '..', '..', '..');
  const fuentes = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) return fuentes(ruta);
      return /\.ts$/.test(e.name) && !/\.(spec|test)\.ts$/.test(e.name) ? [ruta] : [];
    });

  it('en la API y en el worker', () => {
    const malas = ['api', 'worker']
      .flatMap((app) => fuentes(join(apps, app, 'src')))
      .filter((ruta) =>
        (readFileSync(ruta, 'utf8').match(/UPDATE "Ticket"[^`]*`/g) ?? []).some((sql) =>
          /\bIN\s*\(\s*SELECT\b[^`]*\bLIMIT\b/.test(sql)
        )
      );
    expect(malas).toEqual([]);
  });
});
