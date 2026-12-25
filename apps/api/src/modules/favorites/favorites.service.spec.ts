import { EventStatus } from '@prisma/client';
import { allInPrice, ratesFromSettings } from '../../common/pricing-rates';
import { FavoritesService } from './favorites.service';

function evento(over: Record<string, unknown> = {}) {
  return {
    id: 'ev-1',
    slug: 'concierto',
    title: 'Concierto',
    image: null,
    artwork: null,
    startsAt: new Date('2027-02-20T03:00:00Z'),
    timezone: 'America/Mexico_City',
    status: EventStatus.SCHEDULED,
    metadata: {},
    salesStartAt: new Date('2027-01-10T16:00:00Z'),
    organizationId: 'org-1',
    ticketVatTreatment: null,
    venue: { name: 'Auditorio', city: 'Puebla' },
    organization: { settings: {} },
    offers: [
      { basePrice: 900, remainingQuantity: 4 },
      { basePrice: 700, remainingQuantity: 0 },
    ],
    ...over,
  };
}

function servicio(eventos: ReturnType<typeof evento>[]) {
  const prisma = {
    wishlist: {
      findMany: async () => eventos.map((e) => ({ eventId: e.id, createdAt: new Date() })),
    },
    event: { findMany: async () => eventos },
  };
  return new FavoritesService(prisma as never);
}

describe('FavoritesService.list: lo que sirve para decidir', () => {
  it('trae apertura de venta, precio final más bajo y agotado sin pedir la ficha', async () => {
    const { items } = await servicio([evento()]).list('u1');
    const e = items[0]!.event;
    expect(e.salesStartAt).toEqual(new Date('2027-01-10T16:00:00Z'));
    expect(e.minPriceAllIn).toBe(allInPrice(700, ratesFromSettings({} as never)));
    expect(e.soldOut).toBe(false);
  });

  it('agotado cuando ninguna zona disponible tiene lugares', async () => {
    const { items } = await servicio([
      evento({ offers: [{ basePrice: 500, remainingQuantity: 0 }] }),
    ]).list('u1');
    expect(items[0]!.event.soldOut).toBe(true);
  });

  it('sin zonas a la venta no inventa precio ni agotado', async () => {
    const { items } = await servicio([evento({ offers: [] })]).list('u1');
    expect(items[0]!.event.minPriceAllIn).toBeNull();
    expect(items[0]!.event.soldOut).toBe(false);
  });

  it('no lista borradores', async () => {
    const { items } = await servicio([evento({ status: EventStatus.DRAFT })]).list('u1');
    expect(items).toHaveLength(0);
  });
});
