/** Artista y recinto (archivo, galería, parecidos, servicios) y el «Cuándo» del buscador. Datos inventados. */
import { ART_VARIANT_NAMES } from '../event-art/art-types';
import { CardItem, CatalogEntry, dayKeyOf, fold } from './catalog';
import { DiscoveryService } from './discovery.service';
import { galleryOf, similarArtists, venueServices } from './profiles';
import { searchCatalog, whenOptions } from './search';

const cache = {
  getOrSet: async (_k: string, _t: number, loader: () => Promise<unknown>) => loader(),
  catalogListKey: (_o: string, fp: string) => fp,
  catalogSlugKey: (o: string, slug: string) => o + ':' + slug,
  facetsKey: (o: string) => o,
} as never;

/** Arte guardado con lo mínimo para publicarse. */
const art = (id: string, page: string, kind = 'commons') => ({
  version: 1,
  id,
  updatedAt: '2026-12-01T00:00:00Z',
  source: { kind, pageUrl: page },
  focal: { x: 0.5, y: 0.5 },
  palette: { dominant: '#000000', accent: '#ffffff', dark: '#000000', hue: 38 },
  analysis: { icon: 'music', hasText: false },
  variants: Object.fromEntries(ART_VARIANT_NAMES.map((name) => [name, {}])),
  urlTemplate: '',
});
const shot = (slug: string, image: string | null, artwork: unknown = null) => ({
  slug,
  title: slug,
  image,
  artwork,
});

describe('galería del artista', () => {
  it('no repite fotos ni el retrato, y deja fuera el fondo tipográfico', () => {
    const gallery = galleryOf(
      [
        shot('a', 'https://img/retrato.jpg?w=1200'),
        shot('b', '/media/1/poster.jpg', art('art-1', 'https://fotos/escenario')),
        // La misma foto procesada otra vez, en otra carpeta.
        shot('c', '/media/2/poster.jpg', art('art-2', 'https://fotos/escenario')),
        shot('d', null, art('art-3', 'marca', 'tipografia')),
        shot('e', null, art('art-4', 'https://fotos/publico')),
        shot('f', null),
      ],
      { image: 'https://img/retrato.jpg', artwork: null }
    );
    expect(gallery.map((g) => g.eventSlug)).toEqual(['b', 'e']);
    expect(gallery[0].artwork).toMatchObject({ id: 'art-1', kind: 'commons' });
    expect(gallery[0].artwork).not.toHaveProperty('source');
  });
});

describe('artistas parecidos', () => {
  const who = (slug: string, genre: string | null, upcomingCount = 1) => ({
    slug,
    genre,
    upcomingCount,
    nextDate: '2027-01-10T00:00:00.000Z',
  });
  const me = { slug: 'yo', genre: 'Música Regional' };

  it('salen solo con tres o más del mismo género, sin contarse a sí mismo', () => {
    const two = [who('yo', 'Música Regional'), who('a', 'musica regional'), who('b', 'Rock')];
    expect(similarArtists(two, me)).toEqual([]);
    const three = [...two, who('c', 'MÚSICA REGIONAL', 4), who('d', 'Música regional')];
    expect(similarArtists(three, me).map((a) => a.slug)).toEqual(['c', 'a', 'd']);
  });

  it('sin género no se inventa parecido', () => {
    expect(
      similarArtists([who('a', null), who('b', null), who('c', null)], {
        slug: 'yo',
        genre: null,
      })
    ).toEqual([]);
  });
});

describe('servicios del recinto', () => {
  it('lee solo lo capturado y con forma válida', () => {
    const settings = {
      managerPinHash: 'no-sale',
      venueServices: {
        'ven-1': [
          { kind: 'auto', title: 'Estacionamiento', text: 'Junto a la puerta 2.', interno: 'x' },
          { title: 'Sin texto' },
          null,
        ],
      },
    };
    expect(venueServices(settings, 'ven-1')).toEqual([
      { kind: 'auto', title: 'Estacionamiento', text: 'Junto a la puerta 2.' },
    ]);
    expect(venueServices(settings, 'ven-2')).toEqual([]);
    expect(venueServices(null, 'ven-1')).toEqual([]);
  });
});

describe('DiscoveryService.getVenueBySlug', () => {
  it('suma archivo, planos, accesos y servicios sin inventar nada', async () => {
    const venue = {
      id: 'ven-1',
      organizationId: 'org-1',
      slug: 'foro',
      name: 'Foro',
      accessibilitySeats: 0,
    };
    const past = {
      id: 'e0',
      slug: 'pasado',
      title: 'Pasado',
      startsAt: new Date('2026-11-01T02:00:00Z'),
      timezone: 'America/Mexico_City',
      category: 'MUSIC',
      genre: null,
      image: null,
      artwork: null,
      esMuestra: false,
      venue: { name: 'Foro', slug: 'foro', city: 'Puebla' },
    };
    // Por orden: fechas próximas (cartelera), archivo y eventos con plano publicado.
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([past])
      .mockResolvedValueOnce([{ id: 'e1', slug: 'proximo', seatMap: { layoutId: 'lay-1' } }]);
    const service = new DiscoveryService(
      {
        venue: { findFirst: jest.fn().mockResolvedValue(venue) },
        event: { findMany },
        venueLayout: { findMany: jest.fn().mockResolvedValue([{ id: 'lay-1' }, { id: 'lay-2' }]) },
        accessZone: { findMany: jest.fn().mockResolvedValue([{ name: 'Puerta norte' }]) },
        organization: { findUnique: jest.fn().mockResolvedValue({ settings: null }) },
      } as never,
      cache
    );
    const body = await service.getVenueBySlug('foro', 'org-1');
    expect(body).toMatchObject({
      has3d: true,
      plans: [
        { layoutId: 'lay-1', eventId: 'e1', eventSlug: 'proximo' },
        { layoutId: 'lay-2', eventId: null, eventSlug: null },
      ],
      accesses: ['Puerta norte'],
      services: [],
      accessibleSeats: null,
      pastEvents: [{ slug: 'pasado', isSample: false }],
    });
    expect(body.pastEvents[0]).not.toHaveProperty('esMuestra');
    const [published, before] = findMany.mock.calls[1][0].where.AND;
    const pastWhere = published.AND;
    expect(before.startsAt.lt).toBeInstanceOf(Date);
    expect(pastWhere).toContainEqual({ organizationId: 'org-1' });
    expect(pastWhere).toContainEqual({ venueId: 'ven-1' });
  });
});

describe('DiscoveryService.getVenuePlan', () => {
  const con = (layout: unknown) => {
    const findFirst = jest.fn().mockResolvedValue(layout);
    const service = new DiscoveryService({ venueLayout: { findFirst } } as never, cache);
    return { service, findFirst };
  };

  it('da solo la geometría del plano en uso', async () => {
    const sections = [{ id: 's1', name: 'VIP', seats: [] }];
    const { service, findFirst } = con({
      mapData: { version: 2, venue: { openAir: true }, sections, notas: 'interno' },
    });
    expect(await service.getVenuePlan('lay-1')).toEqual({
      version: 2,
      venue: { openAir: true },
      viewport: undefined,
      sections,
    });
    expect(findFirst.mock.calls[0][0].where).toEqual({ id: 'lay-1', isActive: true });
  });

  it('un plano que no existe, no está en uso o está vacío contesta 404', async () => {
    await expect(con(null).service.getVenuePlan('x')).rejects.toThrow('Plan not found');
    await expect(con({ mapData: { sections: [] } }).service.getVenuePlan('x')).rejects.toThrow(
      'Plan not found'
    );
  });
});

describe('«Cuándo» del buscador', () => {
  // Viernes 25 de diciembre de 2026, mediodía en México.
  const NOW = new Date('2026-12-25T18:00:00Z');

  it('da las mismas fechas que ofrece la tienda, en días de México', () => {
    const opciones = whenOptions(NOW);
    expect(opciones).toHaveLength(15);
    expect(opciones[14]).toEqual({ key: '2027-11', from: '2027-11-01', to: '2027-11-30' });
    expect(opciones.slice(0, 7)).toEqual([
      { key: 'hoy', from: '2026-12-25', to: '2026-12-25' },
      { key: 'finde', from: '2026-12-26', to: '2026-12-27' },
      { key: 'semana', from: '2026-12-25', to: '2026-12-31' },
      { key: 'mes', from: '2026-12-25', to: '2026-12-31' },
      { key: '2027-01', from: '2027-01-01', to: '2027-01-31' },
      { key: '2027-02', from: '2027-02-01', to: '2027-02-28' },
      { key: '2027-03', from: '2027-03-01', to: '2027-03-31' },
    ]);
    // En domingo, el fin de semana es hoy.
    expect(whenOptions(new Date('2026-12-27T18:00:00Z'))[1]).toEqual({
      key: 'finde',
      from: '2026-12-27',
      to: '2026-12-27',
    });
  });

  function entry(id: string, startsAt: string, city = 'Puebla'): CatalogEntry {
    const item = {
      id,
      slug: id,
      title: id,
      startsAt: new Date(startsAt),
      timezone: 'America/Mexico_City',
      category: 'MUSIC',
      genre: null,
      minPriceAllIn: 500,
      offerCount: 1,
      venue: { name: 'Foro', city, slug: 'foro', latitude: null, longitude: null },
      series: null,
      saleState: 'onsale',
      lowStock: null,
    } as unknown as CardItem;
    return {
      item,
      showKey: id,
      dayKey: dayKeyOf(item.startsAt, item.timezone),
      searchText: fold(`${id} ${city}`),
      artists: [],
      venueId: 'foro',
      sold: 0,
      freeRatio: null,
    };
  }

  const entries = [
    entry('hoy', '2026-12-26T02:00:00Z'),
    entry('sabado', '2026-12-27T02:00:00Z', 'CDMX'),
    entry('enero', '2027-01-15T02:00:00Z'),
  ];

  it('cuenta con los demás filtros, sin la fecha elegida, y esconde las vacías', () => {
    const body = searchCatalog(entries, { from: '2027-01-01', city: 'Puebla' }, NOW);
    expect(body.items.map((i) => i.id)).toEqual(['enero']);
    expect(body.facets.when.map((o) => [o.key, o.count])).toEqual([
      ['hoy', 1],
      ['semana', 1],
      ['mes', 1],
      ['2027-01', 1],
    ]);
    // La fecha sí cuenta para las demás opciones.
    expect(body.facets.cities).toEqual([{ name: 'Puebla', count: 1 }]);
  });
});
