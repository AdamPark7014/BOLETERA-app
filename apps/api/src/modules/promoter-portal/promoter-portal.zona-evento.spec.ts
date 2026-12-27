import { PromoterPortalService } from './promoter-portal.service';

/**
 * Zona horaria del evento en el portal del promotor (21-12-2026).
 *
 * Los eventos del promotor se escriben en la hora de su recinto («20:00 · hora de Cancún»). `GET promoter/events` y el `event` del
 * resumen mandan `timezone` con la zona guardada en el evento (luego la del recinto y al final la de la plataforma), igual que
 * correo, PDF y manifiesto de puerta.
 */
describe('PromoterPortalService · zona horaria del evento', () => {
  const audit = { log: jest.fn() };
  const actor = { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' };

  const evento = (id: string, timezone: string | null, venueTimezone: string | null) => ({
    id,
    title: `Evento ${id}`,
    slug: id,
    image: null,
    status: 'SCHEDULED',
    startsAt: new Date('2027-01-08T02:00:00Z'),
    timezone,
    organizationId: 'org1',
    venue: { name: 'Arena', city: 'Cancún', timezone: venueTimezone },
    offers: [{ totalQuantity: 10, soldQuantity: 4 }],
  });

  function buildList(events: unknown[]) {
    // La segunda consulta es la de los pasados: aquí no hay.
    const findMany = jest.fn().mockResolvedValue([]).mockResolvedValueOnce(events);
    const prisma = { event: { findMany } };
    return { prisma, service: new PromoterPortalService(prisma as never, audit as never) };
  }

  describe('GET promoter/events', () => {
    it('pide la zona del evento y la del recinto', async () => {
      const { prisma, service } = buildList([]);
      await service.listEvents(actor);
      const { select } = prisma.event.findMany.mock.calls[0][0];
      expect(select.timezone).toBe(true);
      expect(select.venue.select).toEqual({ name: true, city: true, timezone: true });
    });

    it('manda `timezone` resuelta y deja la del recinto en `venue.timezone`', async () => {
      const { service } = buildList([evento('cancun', 'America/Cancun', 'America/Cancun')]);
      const [e] = await service.listEvents(actor);
      expect(e).toMatchObject({
        timezone: 'America/Cancun',
        venue: { name: 'Arena', city: 'Cancún', timezone: 'America/Cancun' },
        capacity: 10,
        sold: 4,
      });
    });

    it('la zona del evento manda; sin zona válida, la del recinto; al final, Ciudad de México', async () => {
      const { service } = buildList([
        evento('a', 'America/Tijuana', 'America/Mexico_City'),
        evento('b', '', 'America/Cancun'),
        evento('c', 'No/Existe', null),
      ]);
      const lista = await service.listEvents(actor);
      expect(lista.map((e) => e.timezone)).toEqual([
        'America/Tijuana',
        'America/Cancun',
        'America/Mexico_City',
      ]);
    });
  });

  describe('GET promoter/events/:id/summary', () => {
    function buildSummary(timezone: string | null, venueTimezone: string | null) {
      const prisma = {
        event: { findUnique: jest.fn().mockResolvedValue(evento('ev1', timezone, venueTimezone)) },
        eventPromoterAccess: { findUnique: jest.fn().mockResolvedValue({ revokedAt: null }) },
        offer: { findMany: jest.fn().mockResolvedValue([]) },
        ticket: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
        orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
        order: {
          aggregate: jest.fn().mockResolvedValue({
            _count: { _all: 0 },
            _sum: {
              subtotal: 0,
              discountAmount: 0,
              fees: 0,
              commissionAmount: 0,
              taxAmount: 0,
              totalAmount: 0,
            },
          }),
        },
        refund: { findMany: jest.fn().mockResolvedValue([]) },
        $queryRaw: jest.fn().mockResolvedValue([]),
      };
      return new PromoterPortalService(prisma as never, audit as never);
    }

    it('el evento del resumen trae su zona', async () => {
      const r = await buildSummary('America/Cancun', 'America/Cancun').summary(actor, 'ev1');
      expect(r.event.timezone).toBe('America/Cancun');
      expect(r.event.venue).toMatchObject({ name: 'Arena', timezone: 'America/Cancun' });
    });

    it('sin zona en el evento usa la del recinto', async () => {
      const r = await buildSummary('', 'America/Tijuana').summary(actor, 'ev1');
      expect(r.event.timezone).toBe('America/Tijuana');
    });
  });
});
