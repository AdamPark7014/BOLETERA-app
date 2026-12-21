import { TaquillaPosService } from './taquilla-pos.service';

/**
 * Zona horaria del evento en la taquilla (21-12-2026).
 *
 * La taquilla, la puerta y el promotor escriben la hora de una función en la hora de SU recinto («20:00 · hora de Cancún»), no la
 * del teléfono ni siempre la de Ciudad de México. Por eso `GET taquilla/events` (la lista de funciones que usan la taquilla y la
 * puerta) y el recibo mandan `timezone`: la guardada en el evento y, si falta o no es válida, la del recinto y al final la de la
 * plataforma (mismo ayudante que correo, PDF y manifiesto: `eventTimeZone` de `@boletera/shared`).
 */
describe('TaquillaPosService · zona horaria del evento', () => {
  const funcion = (id: string, timezone: string | null, venueTimezone: string | null) => ({
    id,
    title: `Función ${id}`,
    slug: id,
    category: 'MUSIC',
    image: null,
    bannerImage: null,
    startsAt: new Date('2026-12-21T01:00:00Z'),
    timezone,
    venue: { name: 'Auditorio', timezone: venueTimezone },
    offers: [],
    buyerTypes: [],
  });

  function build(events: unknown[]) {
    const prisma = {
      organization: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      event: { findMany: jest.fn().mockResolvedValue(events) },
    };
    return { prisma, service: new TaquillaPosService(prisma as never, {} as never, {} as never) };
  }

  describe('GET taquilla/events', () => {
    it('pide la zona del evento y la del recinto', async () => {
      const { prisma, service } = build([]);
      await service.listPosEvents('org-a');
      const { select } = prisma.event.findMany.mock.calls[0][0];
      expect(select.timezone).toBe(true);
      expect(select.venue).toEqual({ select: { name: true, timezone: true } });
    });

    it('manda `timezone` con la del evento y deja la del recinto en `venue.timezone`', async () => {
      const { service } = build([funcion('cancun', 'America/Cancun', 'America/Cancun')]);
      const [e] = await service.listPosEvents('org-a');
      expect(e.timezone).toBe('America/Cancun');
      expect(e.venue).toEqual({ name: 'Auditorio', timezone: 'America/Cancun' });
    });

    it('la zona guardada en el evento manda sobre la del recinto', async () => {
      const { service } = build([funcion('tijuana', 'America/Tijuana', 'America/Mexico_City')]);
      const [e] = await service.listPosEvents('org-a');
      expect(e.timezone).toBe('America/Tijuana');
    });

    it('sin zona válida en el evento usa la del recinto, y al final la de Ciudad de México', async () => {
      const { service } = build([
        funcion('a', '', 'America/Cancun'),
        funcion('b', 'No/Existe', 'America/Tijuana'),
        funcion('c', null, null),
      ]);
      const lista = await service.listPosEvents('org-a');
      expect(lista.map((e) => e.timezone)).toEqual([
        'America/Cancun',
        'America/Tijuana',
        'America/Mexico_City',
      ]);
    });

    it('no cambia nada más de la función (ofertas, tipos, arte, fecha)', async () => {
      const { service } = build([funcion('x', 'America/Mexico_City', 'America/Mexico_City')]);
      const [e] = await service.listPosEvents('org-a');
      expect(e).toMatchObject({
        id: 'x',
        title: 'Función x',
        startsAt: new Date('2026-12-21T01:00:00Z'),
        offers: [],
        buyerTypes: [],
      });
    });
  });

  describe('GET taquilla/receipt/:orderId', () => {
    const orden = (timezone: string) => ({
      id: 'ord-1',
      publicId: 'ORD-1',
      organizationId: 'org-a',
      paymentMethod: 'CASH',
      subtotal: 100,
      fees: 0,
      taxAmount: 0,
      totalAmount: 100,
      completedAt: new Date('2026-12-21T01:30:00Z'),
      createdAt: new Date('2026-12-21T01:30:00Z'),
      posOps: null,
      event: { title: 'Daniel Boaventura', timezone },
      items: [
        { quantity: 1, tickets: [{ code: 'T-1', section: 'GA', row: null, seatNumber: null }] },
      ],
    });

    it('el recibo dice en qué zona se imprime la hora de la venta', async () => {
      const prisma = {
        order: { findUnique: jest.fn().mockResolvedValue(orden('America/Cancun')) },
      };
      const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
      const receipt = await service.generateReceipt('ord-1', 'term', 'org-a');
      expect(receipt.timestamp).toBe('2026-12-21T01:30:00.000Z');
      expect(receipt.timezone).toBe('America/Cancun');
    });

    it('una zona inválida cae en la de Ciudad de México', async () => {
      const prisma = { order: { findUnique: jest.fn().mockResolvedValue(orden('No/Existe')) } };
      const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
      const receipt = await service.generateReceipt('ord-1', 'term', 'org-a');
      expect(receipt.timezone).toBe('America/Mexico_City');
    });
  });
});
