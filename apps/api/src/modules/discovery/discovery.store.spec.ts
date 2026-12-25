/**
 * Tienda en grande: umbrales de la portada, búsqueda, calendario, «últimos lugares» con el conteo real de
 * boletos y facetas sin funciones pasadas. Los datos son inventados solo para la prueba.
 */
import { BadRequestException } from '@nestjs/common';
import { buildCalendar, calendarRange } from './calendar';
import { CardItem, Catalog, CatalogEntry, dayKeyOf, fold } from './catalog';
import { DiscoveryService } from './discovery.service';
import { buildHome } from './home';
import { lowStockOf, saleStateOf, ZoneStock } from './sale-state';
import { searchCatalog } from './search';
import { StaleCache } from './stale-cache';

const NOW = new Date('2026-12-25T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);

type EntryInput = Partial<CardItem> & {
  days?: number;
  city?: string;
  venueSlug?: string;
  seriesId?: string;
  sold?: number;
  artists?: string[];
  coords?: boolean;
};

let seq = 0;

function entry(input: EntryInput = {}): CatalogEntry {
  seq += 1;
  const id = input.id ?? `evt-${seq}`;
  const startsAt = input.startsAt ?? inDays(input.days ?? 3);
  const city = input.city ?? 'Puebla';
  const item: CardItem = {
    id,
    slug: id,
    title: input.title ?? `Función ${seq}`,
    startsAt,
    timezone: 'America/Mexico_City',
    category: input.category ?? 'MUSIC',
    genre: input.genre ?? null,
    image: null,
    bannerImage: null,
    artwork: null,
    minPriceAllIn: input.minPriceAllIn ?? 500,
    offerCount: input.offerCount ?? 1,
    venue: {
      name: input.venueSlug ?? 'Recinto',
      city,
      slug: input.venueSlug ?? 'recinto',
      latitude: input.coords === false ? null : 19,
      longitude: input.coords === false ? null : -98,
    },
    series: input.seriesId ? { id: input.seriesId, name: 'Temporada', dateCount: 2 } : null,
    salesStartAt: input.salesStartAt ?? null,
    saleState: input.saleState ?? 'onsale',
    presale: input.presale ?? null,
    lowStock: input.lowStock ?? null,
    isSample: false,
  };
  const artists = (input.artists ?? []).map((slug) => ({
    slug,
    name: slug,
    image: null,
    genre: null,
    artwork: null,
  }));
  return {
    item,
    showKey: input.seriesId ?? id,
    dayKey: dayKeyOf(startsAt, item.timezone),
    searchText: fold(`${item.title} ${city} ${artists.map((a) => a.name).join(' ')}`),
    artists,
    venueId: input.venueSlug ?? 'recinto',
    sold: input.sold ?? 0,
    freeRatio: input.lowStock ? 0.1 : 0.9,
  };
}

const many = (n: number, input: EntryInput = {}) => Array.from({ length: n }, () => entry(input));
const catalog = (entries: CatalogEntry[]): Catalog => ({ entries, venues3d: [] });

describe('portada: cada sección solo si llega a su umbral', () => {
  it('con un solo evento solo hay carrusel', () => {
    const home = buildHome(catalog(many(1)), { now: NOW });
    expect(home.hero).toHaveLength(1);
    expect(home).toMatchObject({
      categories: [],
      thisWeek: null,
      topSelling: [],
      presales: [],
      calendar: null,
      cities: [],
      venues3d: [],
      artists: [],
      tours: [],
      theater: [],
      family: [],
      lowStock: [],
    });
  });

  it('el calendario pide 10 funciones en 90 días', () => {
    expect(buildHome(catalog(many(9)), { now: NOW }).calendar).toBeNull();
    expect(buildHome(catalog(many(10)), { now: NOW }).calendar).toMatchObject({ total: 10 });
    expect(buildHome(catalog(many(10, { days: 120 })), { now: NOW }).calendar).toBeNull();
  });

  it('categorías y ciudades necesitan dos con contenido', () => {
    const one = buildHome(catalog(many(4)), { now: NOW });
    expect(one.categories).toEqual([]);
    expect(one.cities).toEqual([]);
    const two = buildHome(
      catalog([...many(3), ...many(3, { city: 'CDMX', category: 'THEATER' })]),
      { now: NOW }
    );
    expect(two.categories.map((c) => c.key)).toEqual(['MUSIC', 'THEATER']);
    expect(two.cities.map((c) => c.count)).toEqual([3, 3]);
    expect(two.theater).toEqual([]);
  });

  it('«esta semana» usa la ciudad pedida solo si llega a tres', () => {
    const entries = [...many(3, { city: 'CDMX' }), ...many(2), ...many(4, { days: 30 })];
    const home = buildHome(catalog(entries), { now: NOW, city: 'Puebla' });
    expect(home.thisWeek).toMatchObject({ city: 'CDMX', requestedCity: 'Puebla' });
    expect(home.thisWeek!.items).toHaveLength(3);
  });

  it('«lo más comprado» exige cinco espectáculos con ventas reales', () => {
    const sellers = (n: number) => [...many(n, { sold: 20 }), ...many(3, { sold: 2 })];
    expect(buildHome(catalog(sellers(4)), { now: NOW }).topSelling).toEqual([]);
    expect(buildHome(catalog(sellers(5)), { now: NOW }).topSelling).toHaveLength(5);
  });

  it('«últimos lugares» sale con tres o más', () => {
    const scarce = { lowStock: { zonas: 1, disponibles: 5 } };
    expect(buildHome(catalog(many(2, scarce)), { now: NOW }).lowStock).toEqual([]);
    expect(buildHome(catalog(many(3, scarce)), { now: NOW }).lowStock).toHaveLength(3);
  });

  it('no anuncia lo que ya empezó', () => {
    expect(buildHome(catalog(many(3, { days: -1 })), { now: NOW }).hero).toEqual([]);
  });

  it('ninguna sección lleva la cifra de ventas', () => {
    const home = buildHome(catalog(many(6, { sold: 40 })), { now: NOW });
    expect(JSON.stringify(home)).not.toContain('"sold"');
  });
});

describe('búsqueda', () => {
  const entries = [
    entry({ id: 'a', title: 'Música en vivo', minPriceAllIn: 900, days: 2, artists: ['luna'] }),
    entry({ id: 'b', title: 'Obra', category: 'THEATER', city: 'CDMX', minPriceAllIn: 250 }),
    entry({ id: 'c', title: 'Gira', seriesId: 's1', days: 10, minPriceAllIn: 450 }),
    entry({ id: 'd', title: 'Gira', seriesId: 's1', days: 11, minPriceAllIn: 450 }),
  ];
  const ids = (query: Parameters<typeof searchCatalog>[1]) =>
    searchCatalog(entries, query, NOW).items.map((i) => i.id);

  it('encuentra sin acentos y por artista', () => {
    expect(ids({ q: 'musica' })).toEqual(['a']);
    expect(ids({ q: 'LUNA' })).toEqual(['a']);
    expect(ids({ artistSlug: 'luna' })).toEqual(['a']);
  });

  it('una tarjeta por serie, o una por función', () => {
    expect(searchCatalog(entries, {}, NOW).total).toBe(3);
    expect(searchCatalog(entries, { grouped: '0' }, NOW).total).toBe(4);
  });

  it('filtra por precio y ordena por precio', () => {
    expect(ids({ priceMax: '500', sort: 'price' })).toEqual(['b', 'c']);
    expect(ids({ sort: 'price_desc' })).toEqual(['a', 'c', 'b']);
  });

  it('cada conteo aplica los otros filtros pero no el suyo', () => {
    const body = searchCatalog(entries, { city: 'CDMX' }, NOW);
    expect(body.facets.cities).toEqual([
      { name: 'Puebla', count: 2 },
      { name: 'CDMX', count: 1 },
    ]);
    expect(body.facets.categories).toEqual([{ key: 'THEATER', count: 1 }]);
    expect(body.facets.priceMax).toContainEqual({ value: 300, count: 1 });
  });

  it('pagina y da el total', () => {
    const body = searchCatalog(entries, { limit: '2', page: '2' }, NOW);
    expect(body).toMatchObject({ total: 3, pages: 2, page: 2, limit: 2 });
    expect(body.items).toHaveLength(1);
  });

  it('«popular» solo se ofrece con ventas reales', () => {
    expect(searchCatalog(entries, { sort: 'popular' }, NOW)).toMatchObject({ sort: 'date' });
    const sellers = many(5, { sold: 30 });
    const top = entry({ id: 'top', sold: 90, days: 20 });
    const body = searchCatalog([...sellers, top], { sort: 'popular' }, NOW);
    expect(body.sort).toBe('popular');
    expect(body.items[0].id).toBe('top');
  });

  it('el mapa pide que casi todo tenga coordenadas', () => {
    expect(searchCatalog(many(3), {}, NOW).map).toBe(true);
    expect(searchCatalog([...many(3), ...many(2, { coords: false })], {}, NOW).map).toBe(false);
  });

  it('rechaza una fecha que no existe', () => {
    expect(() => searchCatalog(entries, { from: '2026-02-30' }, NOW)).toThrow(BadRequestException);
    expect(ids({ from: '2027-01-01' })).toEqual(['c']);
  });
});

describe('calendario', () => {
  it('agrupa por el día en la zona del evento', () => {
    // 05:00 UTC del 28 = 23:00 del 27 en México.
    const late = entry({ startsAt: new Date('2026-12-28T05:00:00Z'), category: 'COMEDY' });
    const days = buildCalendar([late], { month: '2026-12' }, NOW);
    expect(days).toEqual([
      expect.objectContaining({ date: '2026-12-27', total: 1, porCategoria: { COMEDY: 1 } }),
    ]);
  });

  it('limita el rango y valida el mes', () => {
    expect(calendarRange({ month: '2027-02' }, NOW)).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
    expect(() => calendarRange({ from: '2027-01-01', to: '2027-12-31' }, NOW)).toThrow(
      BadRequestException
    );
    expect(() => calendarRange({ month: '2027-13' }, NOW)).toThrow(BadRequestException);
  });
});

describe('estado de venta y últimos lugares', () => {
  const offers = [
    { id: 'o1', remainingQuantity: 10 },
    { id: 'o2', remainingQuantity: 10 },
  ];
  const stock = (available: number, total: number): ZoneStock =>
    new Map([
      ['o1', { available, held: 0, total }],
      ['o2', { available: 0, held: 0, total: 0 }],
    ]);
  const base = { offers, startsAt: inDays(5), status: 'SCHEDULED' };

  it('avisa solo con 15 % o menos libre y boletos de verdad', () => {
    expect(lowStockOf(offers, stock(15, 100), 'onsale')).toEqual({ zonas: 1, disponibles: 15 });
    expect(lowStockOf(offers, stock(16, 100), 'onsale')).toBeNull();
    expect(lowStockOf(offers, stock(0, 100), 'onsale')).toBeNull();
    expect(lowStockOf(offers, undefined, 'onsale')).toBeNull();
    expect(lowStockOf(offers, stock(1, 100), 'presale')).toBeNull();
  });

  it('distingue preventa, agotado y cerrado', () => {
    expect(saleStateOf(base, stock(5, 10), NOW)).toBe('onsale');
    expect(saleStateOf({ ...base, salesStartAt: inDays(1) }, stock(5, 10), NOW)).toBe('presale');
    expect(saleStateOf(base, stock(0, 10), NOW)).toBe('soldout');
    const phase = { startsAt: inDays(-1), endsAt: inDays(1) };
    expect(saleStateOf({ ...base, salePhases: [phase] }, stock(5, 10), NOW)).toBe('presale');
    const closed = { waitingRoom: { saleClosed: true } };
    expect(saleStateOf({ ...base, metadata: closed }, stock(5, 10), NOW)).toBe('closed');
  });
});

/** Fila de evento como la devuelve la consulta de la cartelera. */
function row(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    slug: id,
    title: id,
    description: null,
    image: null,
    bannerImage: null,
    artwork: null,
    metadata: null,
    esMuestra: false,
    startsAt: new Date(Date.now() + 5 * DAY),
    endsAt: null,
    timezone: 'America/Mexico_City',
    status: 'SCHEDULED',
    category: 'MUSIC',
    genre: null,
    currency: 'MXN',
    maxPrice: null,
    salesStartAt: null,
    salesEndAt: null,
    seriesId: null,
    series: null,
    organizationId: 'org-1',
    venueId: 'ven-1',
    venue: { name: 'Arena', city: 'Puebla', slug: 'arena', latitude: 19, longitude: -98 },
    organization: { name: 'Promotora', slug: 'promotora', settings: {} },
    offers: [
      {
        id: `${id}-z`,
        name: 'General',
        zone: 'GENERAL',
        basePrice: 100,
        remainingQuantity: 10,
        isAvailable: true,
      },
    ],
    salePhases: [],
    artists: [],
    ...extra,
  };
}

const cache = {
  getOrSet: async (_k: string, _t: number, loader: () => Promise<unknown>) => loader(),
  catalogListKey: (_o: string, fp: string) => 'list:' + fp,
  facetsKey: (o: string) => 'facets:' + o,
} as never;

const tickets = (eventId: string, available: number, sold: number) => [
  { eventId, offerId: `${eventId}-z`, status: 'AVAILABLE', _count: { _all: available } },
  { eventId, offerId: `${eventId}-z`, status: 'SOLD', _count: { _all: sold } },
];

describe('DiscoveryService con el inventario y las ventas de la base', () => {
  const rows = [row('poco'), row('mucho'), row('muestra', { esMuestra: true })];
  const prisma = {
    event: { findMany: jest.fn().mockResolvedValue(rows) },
    venue: { findMany: jest.fn().mockResolvedValue([]) },
    ticket: {
      groupBy: jest
        .fn()
        .mockResolvedValue([
          ...tickets('poco', 1, 9),
          ...tickets('mucho', 8, 2),
          ...tickets('muestra', 1, 9),
        ]),
    },
    orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
  };

  it('«últimos lugares» sale del conteo de boletos de cada función', async () => {
    const service = new DiscoveryService(prisma as never, cache);
    const list = await service.listEvents({ orgId: 'org-1' });
    const byId = Object.fromEntries(list.map((e) => [e.id, e]));
    expect(byId.poco.lowStock).toEqual({ zonas: 1, disponibles: 1 });
    expect(byId.mucho.lowStock).toBeNull();
    expect(byId.muestra.isSample).toBe(true);
    // Solo los campos públicos del recinto y ninguno de la marca interna.
    expect(byId.poco).not.toHaveProperty('metadata');
    expect(byId.poco).not.toHaveProperty('esMuestra');
  });

  it('las ventas cuentan solo órdenes pagadas; la muestra también ordena la portada', async () => {
    const service = new DiscoveryService(prisma as never, cache);
    await service.search('org-1', {});
    const where = prisma.orderItem.groupBy.mock.calls[0][0].where.order;
    expect(where).toMatchObject({
      organizationId: 'org-1',
      status: 'COMPLETED',
      totalAmount: { gt: 0 },
      eventId: { in: ['poco', 'mucho', 'muestra'] },
    });
  });
});

describe('facetas', () => {
  it('no cuentan funciones que ya pasaron', async () => {
    const all = [
      { ...row('pasada'), startsAt: new Date(Date.now() - 3 * DAY), genre: 'Rock' },
      { ...row('proxima'), genre: 'Banda' },
    ];
    // La base hace el filtro: aquí se imita con la condición que manda el servicio.
    type Where = { AND?: { startsAt?: { gte?: Date } }[] };
    const findMany = jest.fn(async ({ where }: { where: Where }) => {
      const gte = where.AND?.find((c) => c.startsAt)?.startsAt?.gte;
      return all.filter((e) => !gte || e.startsAt >= gte);
    });
    const service = new DiscoveryService({ event: { findMany } } as never, cache);
    const facets = await service.facets('org-1');
    expect(facets.categories).toEqual([{ key: 'MUSIC', count: 1 }]);
    expect(facets.cities).toEqual([{ name: 'Puebla', count: 1 }]);
    expect(facets.genres).toEqual([{ category: 'MUSIC', name: 'Banda', count: 1 }]);
  });
});

describe('caché corta de la cartelera', () => {
  afterEach(() => jest.useRealTimers());

  it('una sola carga a la vez y sirve la anterior mientras recalcula', async () => {
    jest.useFakeTimers({ now: NOW });
    let calls = 0;
    const cached = new StaleCache<number>(1000, 5000);
    const load = async () => ++calls;
    expect(await Promise.all([cached.get('k', load), cached.get('k', load)])).toEqual([1, 1]);
    jest.setSystemTime(NOW.getTime() + 2000);
    expect(await cached.get('k', load)).toBe(1);
    await Promise.resolve();
    expect(await cached.get('k', load)).toBe(2);
    jest.setSystemTime(NOW.getTime() + 60_000);
    expect(await cached.get('k', load)).toBe(3);
  });

  it('un fallo no se queda guardado', async () => {
    const cached = new StaleCache<number>(1000, 5000);
    await expect(cached.get('k', () => Promise.reject(new Error('sin base')))).rejects.toThrow();
    expect(await cached.get('k', async () => 7)).toBe(7);
  });
});
