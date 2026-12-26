import { BadRequestException } from '@nestjs/common';
import { DiscoveryService } from './discovery.service';
import { publicEventPolicies, readAgeInput } from './public-event';

const cache = {
  getOrSet: async (_k: string, _t: number, loader: () => Promise<unknown>) => loader(),
  invalidate: async () => undefined,
  catalogListKey: (_o: string, fp: string) => 'list:' + fp,
  catalogSlugKey: (o: string, slug: string) => o + ':' + slug,
  facetsKey: (o: string) => 'facets:' + o,
  etagFor: () => 'etag',
} as never;

const venue = {
  id: 'ven-1',
  externalId: null,
  organizationId: 'org-1',
  name: 'Auditorio Centro',
  slug: 'auditorio-centro',
  description: null,
  address: 'Av. Reforma 1',
  city: 'Puebla',
  state: 'Puebla',
  country: 'MX',
  postalCode: '72000',
  latitude: 19.04,
  longitude: -98.2,
  timezone: 'America/Mexico_City',
  totalCapacity: 3000,
  accessibilitySeats: 0,
  premiumSeats: 0,
  generalSeats: 0,
  phone: null,
  email: 'interno@recinto.mx',
  website: null,
  image: null,
  boxOfficeHours: 'Lun a sáb 10:00–19:00',
};

function eventRow() {
  return {
    id: 'evt-1',
    externalId: 'ext-9',
    slug: 'concierto',
    organizationId: 'org-1',
    venueId: 'ven-1',
    title: 'Concierto',
    description: 'Una noche',
    image: null,
    bannerImage: null,
    category: 'MUSIC',
    genre: null,
    rating: null,
    startsAt: new Date('2026-12-12T03:00:00Z'),
    endsAt: null,
    timezone: 'America/Mexico_City',
    doorsAt: null,
    durationMinutes: null,
    status: 'SCHEDULED',
    publishedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    rescheduledFrom: null,
    salesStartAt: null,
    salesEndAt: null,
    currency: 'MXN',
    minPrice: 0,
    maxPrice: 1000,
    totalCapacity: 3000,
    holdableCapacity: 2900,
    allowResale: true,
    transferAllowed: true,
    refundable: true,
    nonTransferable: false,
    holdExpiration: 900,
    enableDynamic: true,
    surgeThreshold: 0.8,
    surgePriceMultiplier: 1.25,
    metadata: {
      posterAspect: '2:3',
      campaigns: [{ code: 'INTERNO50' }],
      eventPolicies: { minAge: 18, ticketFromAge: 3, resaleMaxPercent: 1.2, secret: 'x' },
    },
    venue,
    organization: {
      name: 'Promotora',
      slug: 'promotora',
      settings: { managerPinHash: 'hash-secreto', serviceFeeRate: 0.1, taxRate: 0.16 },
      tenantTheme: { siteContent: { supportWhatsapp: '+52 1 222 123 4567' } },
    },
    offers: [
      {
        id: 'off-1',
        eventId: 'evt-1',
        name: 'Platea',
        zone: 'PLATEA',
        description: null,
        basePrice: 1000,
        fees: 0,
        currency: 'MXN',
        totalQuantity: 100,
        remainingQuantity: 40,
        soldQuantity: 55,
        holdQuantity: 5,
        minPerOrder: 1,
        maxPerOrder: 8,
        minAge: 18,
        restrictedCards: ['AMEX-PLATINO'],
        startDate: new Date('2026-11-01T00:00:00Z'),
        endDate: new Date('2026-12-12T00:00:00Z'),
        isAvailable: true,
      },
    ],
    seatMap: { id: 'map-1', snapshotData: { seats: [] } },
    // La consulta ya filtra los inactivos (`where: { isActive: true }`).
    buyerTypes: [
      {
        id: 't-nino',
        eventId: 'evt-1',
        name: 'Niño',
        discountPercent: 50,
        offerIds: [],
        maxPerOrder: 4,
        requiresGeneral: true,
        doorNote: 'Verificar edad',
        isActive: true,
        sortOrder: 0,
      },
      {
        id: 't-vip',
        eventId: 'evt-1',
        name: 'Prensa',
        discountPercent: 100,
        offerIds: ['otra-zona'],
        maxPerOrder: null,
        requiresGeneral: false,
        doorNote: null,
        isActive: true,
        sortOrder: 1,
      },
    ],
    artists: [
      {
        eventId: 'evt-1',
        artistId: 'a1',
        role: 'HEADLINER',
        sortOrder: 0,
        artist: { name: 'Banda Uno', slug: 'banda-uno', image: null, genre: 'Banda' },
      },
    ],
  };
}

describe('DiscoveryService.getBySlug · ficha pública', () => {
  const findUnique = jest.fn();
  // La ficha cuenta los boletos de la función para el estado de venta.
  const ticket = { groupBy: jest.fn().mockResolvedValue([]) };
  const service = new DiscoveryService({ event: { findUnique }, ticket } as never, cache);

  beforeEach(() => findUnique.mockReset().mockResolvedValue(eventRow()));

  it('no expone cuentas, configuración ni metadata interna de la organización', async () => {
    const body = (await service.getBySlug('concierto', 'org-1')) as Record<string, unknown>;
    const json = JSON.stringify(body);
    expect(json).not.toContain('hash-secreto');
    expect(json).not.toContain('INTERNO50');
    expect(json).not.toContain('interno@recinto.mx');
    expect(json).not.toContain('AMEX-PLATINO');
    expect(body.organization).toEqual({ name: 'Promotora', slug: 'promotora' });
    expect(body).not.toHaveProperty('externalId');
    expect(body).not.toHaveProperty('enableDynamic');
    expect(body).not.toHaveProperty('holdableCapacity');
    expect(body.metadata).toEqual({ posterAspect: '2:3' });
    const offer = (body.offers as Record<string, unknown>[])[0];
    expect(offer).not.toHaveProperty('soldQuantity');
    expect(offer).not.toHaveProperty('holdQuantity');
    expect(offer.minAge).toBe(18);
  });

  it('publica edades, taquilla y WhatsApp listos para usar', async () => {
    const body = await service.getBySlug('concierto', 'org-1');
    expect(body.policies).toMatchObject({
      minAge: 18,
      ticketFromAge: 3,
      resaleMaxPercent: 1.2,
      ageSummary: 'Solo mayores de 18 años.',
    });
    expect(body.policies).not.toHaveProperty('secret');
    expect(body.venue.boxOfficeHours).toBe('Lun a sáb 10:00–19:00');
    expect(body.supportWhatsapp).toBe('522221234567');
  });

  it('sin número de WhatsApp manda null', async () => {
    const row = eventRow();
    row.organization.tenantTheme = null as never;
    findUnique.mockResolvedValue(row);
    const body = (await service.getBySlug('concierto', 'org-1')) as Record<string, unknown>;
    expect(body.supportWhatsapp).toBeNull();
  });

  it('un evento de otra organización no existe', async () => {
    await expect(service.getBySlug('concierto', 'org-2')).rejects.toThrow('Event not found');
  });

  it('publica tipos de comprador con su precio final por zona y quién se presenta', async () => {
    const body = await service.getBySlug('concierto', 'org-1');
    expect(body.buyerTypes.map((t) => t.name)).toEqual(['Niño', 'Prensa']);
    expect(body.artists).toEqual([
      {
        name: 'Banda Uno',
        slug: 'banda-uno',
        image: null,
        artwork: null,
        genre: 'Banda',
        role: 'HEADLINER',
      },
    ]);
    const [platea] = body.offers;
    // Desde 16-12-2026 el IVA va sobre el cargo, no sobre el boleto exento:
    // 1000 + cargo 100 + IVA del cargo 16 = 1116; Niño −50 % = 558.
    expect(platea.allInPrice).toBe(1116);
    // «Prensa» solo aplica a otra zona: no aparece en Platea.
    expect(platea.buyerTypePrices).toEqual([
      { buyerTypeId: 't-nino', name: 'Niño', discountPercent: 50, allInPrice: 558 },
    ]);
  });
});

describe('DiscoveryService.getArtistBySlug', () => {
  it('trae solo los eventos públicos del artista y su papel en cada uno', async () => {
    const artist = {
      id: 'a1',
      name: 'Banda Uno',
      slug: 'banda-uno',
      bio: 'Desde Mazatlán',
      image: null,
      genre: 'Banda',
      website: null,
      instagram: null,
      spotify: null,
    };
    const eventFindMany = jest.fn().mockResolvedValue([]);
    const service = new DiscoveryService(
      {
        artist: {
          findFirst: jest.fn().mockResolvedValue(artist),
          findMany: jest.fn().mockResolvedValue([]),
        },
        eventArtist: {
          findMany: jest.fn().mockResolvedValue([{ eventId: 'evt-1', role: 'SUPPORT' }]),
        },
        event: { findMany: eventFindMany },
      } as never,
      cache
    );
    const body = await service.getArtistBySlug('banda-uno', 'org-1');
    // El id es público: con él se sigue al artista (me/follows/ARTIST/:id).
    expect(body).toMatchObject({
      id: 'a1',
      name: 'Banda Uno',
      bio: 'Desde Mazatlán',
      truncated: false,
    });
    const where = eventFindMany.mock.calls[0][0].where;
    expect(where.id).toEqual({ in: ['evt-1'] });
    expect(where.organizationId).toBe('org-1');
  });

  it('un artista de otra organización no existe', async () => {
    const service = new DiscoveryService(
      { artist: { findFirst: jest.fn().mockResolvedValue(null) } } as never,
      cache
    );
    await expect(service.getArtistBySlug('x', 'org-2')).rejects.toThrow('Artist not found');
  });
});

describe('DiscoveryService.listPointsOfSale', () => {
  it('agrupa por ciudad los recintos con taquilla y eventos próximos', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { ...venue, events: [], _count: { events: 2 } },
      { ...venue, slug: 'arena', name: 'Arena', city: 'CDMX', events: [], _count: { events: 1 } },
      { ...venue, slug: 'vacio', boxOfficeHours: '   ', events: [], _count: { events: 1 } },
    ]);
    const service = new DiscoveryService({ venue: { findMany } } as never, cache);
    const body = await service.listPointsOfSale('org-1');
    const where = findMany.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org-1');
    expect(where.boxOfficeHours).toEqual({ not: null });
    expect(body.cities.map((c) => c.city)).toEqual(['Puebla', 'CDMX']);
    expect(body.cities[0].points).toHaveLength(1);
    expect(body.cities[0].points[0]).toMatchObject({ upcomingCount: 2, slug: 'auditorio-centro' });
    expect(JSON.stringify(body)).not.toContain('interno@recinto.mx');
  });
});

describe('DiscoveryService.listArtists: zona de la próxima fecha', () => {
  it('manda la zona del evento que da `nextDate`, no la de otro', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        name: 'Ana',
        slug: 'ana',
        image: null,
        artwork: null,
        genre: null,
        events: [
          {
            event: {
              startsAt: new Date('2027-03-01T03:00:00Z'),
              timezone: 'America/Mexico_City',
              venue: { city: 'CDMX' },
            },
          },
          {
            event: {
              startsAt: new Date('2027-02-01T03:00:00Z'),
              timezone: 'America/Cancun',
              venue: { city: 'Cancún' },
            },
          },
        ],
      },
    ]);
    const service = new DiscoveryService({ artist: { findMany } } as never, cache);
    const [artist] = await service.listArtists('org-1');
    expect(artist.nextDate).toEqual(new Date('2027-02-01T03:00:00Z'));
    expect(artist.nextDateTimezone).toBe('America/Cancun');
  });
});

describe('políticas y edades', () => {
  it('ignora edades fuera de rango guardadas a mano', () => {
    expect(
      publicEventPolicies({ eventPolicies: { minAge: 150, ticketFromAge: -1 } })
    ).toMatchObject({ minAge: null, ticketFromAge: null });
    expect(publicEventPolicies(null).minAge).toBeNull();
    expect(publicEventPolicies(null).refundTerms).toBeNull();
    expect(publicEventPolicies({ cancellationPolicy: ' Hasta 48 h antes. ' }).refundTerms).toBe(
      'Hasta 48 h antes.'
    );
  });

  it('valida la edad que llega del admin', () => {
    expect(readAgeInput(undefined, 'Edad')).toBeUndefined();
    expect(readAgeInput('', 'Edad')).toBeNull();
    expect(readAgeInput(null, 'Edad')).toBeNull();
    expect(readAgeInput('18', 'Edad')).toBe(18);
    expect(readAgeInput(3, 'Edad')).toBe(3);
    expect(() => readAgeInput(3.5, 'Edad')).toThrow(BadRequestException);
    expect(() => readAgeInput('cien', 'Edad')).toThrow(BadRequestException);
    expect(() => readAgeInput(100, 'Edad')).toThrow(BadRequestException);
  });
});
