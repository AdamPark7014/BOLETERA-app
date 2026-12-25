import { PrismaClient } from '@prisma/client';
import { CatalogVersionService } from '../../common/catalog-version.service';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { ReadCacheService } from '../../common/read-cache.service';
import { SmartSearchService } from '../smart-search/smart-search.service';
import { DiscoveryService } from './discovery.service';

/**
 * Un precio cambiado en la base se ve de inmediato en el buscador, la cartelera, la ficha, la portada, la búsqueda y el
 * calendario, con las cachés puestas. Aquí la base es de verdad y Redis es un doble en memoria que sí guarda.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

const RUN = `fresco${Date.now().toString(36)}`;

function memoryRedis() {
  const store = new Map<string, { value: string; until: number }>();
  const read = (key: string) => {
    const hit = store.get(key);
    return hit && hit.until > Date.now() ? hit.value : null;
  };
  const write = (key: string, value: string, ttlSeconds: number) =>
    void store.set(key, { value, until: Date.now() + ttlSeconds * 1000 });
  return {
    get: async (key: string) => read(key),
    getJson: async (key: string) => JSON.parse(read(key) ?? 'null'),
    setJson: async (key: string, value: unknown, ttl: number) => {
      write(key, JSON.stringify(value), ttl);
      return true;
    },
    incrementWithTtl: async (key: string, amount: number, ttl: number) => {
      const next = Number(read(key) ?? 0) + amount;
      write(key, String(next), ttl);
      return next;
    },
    acquireLock: async () => 'ACQUIRED',
    releaseLock: async () => true,
    del: async (key: string) => void store.delete(key),
  };
}

suite('Precio nuevo en todos los listados · contra Postgres', () => {
  let prisma: PrismaClient;
  let orgId = '';

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    if (orgId) {
      await prisma.offer.deleteMany({ where: { event: { organizationId: orgId } } });
      await prisma.eventSeatMap.deleteMany({ where: { event: { organizationId: orgId } } });
      await prisma.venueLayout.deleteMany({ where: { venue: { organizationId: orgId } } });
      await prisma.event.deleteMany({ where: { organizationId: orgId } });
      await prisma.venue.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } });
    }
    await prisma.$disconnect();
  }, 60_000);

  it('cambia el precio y ningún listado enseña el viejo', async () => {
    const org = await prisma.organization.create({
      data: { name: RUN, slug: RUN, email: `${RUN}@fresco.test`, country: 'MX' },
    });
    orgId = org.id;
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: `Foro ${RUN}`,
        slug: RUN,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    const event = await prisma.event.create({
      data: {
        slug: RUN,
        organizationId: org.id,
        venueId: venue.id,
        title: `Concierto ${RUN}`,
        startsAt,
        timezone: 'America/Mexico_City',
        status: 'SCHEDULED',
        totalCapacity: 100,
        minPrice: '500.00',
        maxPrice: '500.00',
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '500.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: startsAt,
      },
    });

    // El plano publicado: la ficha lo manda junto a las ofertas, que son las que traen el precio de cada zona.
    const plan = { sections: [{ id: 'general', name: 'General', seats: [] }] };
    const layout = await prisma.venueLayout.create({
      data: { venueId: venue.id, name: RUN, mapData: plan },
    });
    await prisma.eventSeatMap.create({
      data: { eventId: event.id, layoutId: layout.id, snapshotData: plan },
    });

    const redis = memoryRedis();
    const db = prisma as never;
    const rules = new ChargeRulesService(db);
    const versions = new CatalogVersionService(redis as never, db);
    const discovery = new DiscoveryService(
      db,
      new ReadCacheService(redis as never),
      rules,
      versions
    );
    const smart = new SmartSearchService(
      db,
      redis as never,
      { isConfigured: () => false } as never,
      rules,
      versions
    );
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(
      startsAt
    );

    /** El precio final que enseña cada listado, como sale por HTTP. */
    async function shown() {
      const json = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T;
      const list = json(await discovery.listEvents({ orgId }));
      const page = json(await discovery.getBySlug(RUN, orgId));
      const home = json(await discovery.home(orgId));
      const search = json(await discovery.search(orgId, {}));
      const calendar = json(await discovery.calendar(orgId, { from: day }));
      const found = json(await smart.search({ q: RUN, orgId }));
      return {
        cartelera: list[0]?.minPriceAllIn,
        ficha: page.minPriceAllIn,
        portada: home.hero[0]?.minPriceAllIn,
        busqueda: search.items[0]?.minPriceAllIn,
        calendario: calendar[0]?.events[0]?.minPriceAllIn,
        buscador: found.results[0]?.minPriceAllIn,
      };
    }
    const all = (price: number) => ({
      cartelera: price,
      ficha: price,
      portada: price,
      busqueda: price,
      calendario: price,
      buscador: price,
    });
    /** Lo que pinta el plano de la ficha: el plano y el precio de su zona. */
    const planned = async () => {
      const page = JSON.parse(JSON.stringify(await discovery.getBySlug(RUN, orgId)));
      return {
        plano: page.seatMap?.snapshotData.sections[0].id,
        zona: Number(page.offers[0].basePrice),
        final: page.offers[0].allInPrice,
      };
    };
    const cheap = async () =>
      (await smart.search({ q: `${RUN} menos de 600`, orgId })).results.length;

    // $500: cargo 10 % = 50 + IVA 8 = $558. $800: 80 + 12.80 = $892.80.
    expect(await shown()).toEqual(all(558));
    expect(await planned()).toEqual({ plano: 'general', zona: 500, final: 558 });
    expect(await cheap()).toBe(1);

    await prisma.offer.update({ where: { id: offer.id }, data: { basePrice: '800.00' } });
    // Las cachés sí están puestas: sin avisar, la cartelera todavía enseña lo guardado; el buscador ya lee la base.
    expect(await shown()).toEqual({ ...all(558), buscador: 892.8 });

    await versions.markEventChanged(event.id);
    expect(await shown()).toEqual(all(892.8));
    expect(await planned()).toEqual({ plano: 'general', zona: 800, final: 892.8 });
    expect(await cheap()).toBe(0);

    // Agotado: el buscador lo dice al momento, sin avisar.
    await prisma.offer.update({ where: { id: offer.id }, data: { remainingQuantity: 0 } });
    expect((await smart.search({ q: RUN, orgId })).results[0]).toMatchObject({ available: false });

    // Oculto: sale del buscador aunque la lista guardada todavía lo traiga.
    await prisma.event.update({
      where: { id: event.id },
      data: { metadata: { visibility: 'hidden' } },
    });
    expect((await smart.search({ q: RUN, orgId })).results).toEqual([]);
  }, 60_000);
});
