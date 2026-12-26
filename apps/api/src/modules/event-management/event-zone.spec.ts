import { BadRequestException, ConflictException } from '@nestjs/common';
import { eventTimeZone } from '@boletera/shared';
import { EventManagementService } from './event-management.service';

/**
 * Regla de la zona del evento: manda `Event.timezone` (la que ya imprimen correo, PDF y puerta). La del recinto no la
 * sustituye en silencio; solo la fija al crear o al cambiar de recinto, o cuando quien edita la cambia a propósito.
 */
describe('zona del evento', () => {
  describe('calendario', () => {
    it('agrupa por el día en la zona guardada en el evento, aunque el recinto sea de otra', async () => {
      // 05:30 UTC: en México es 23:30 del 26; en Cancún ya sería la 00:30 del 27.
      const startsAt = new Date('2027-02-27T05:30:00.000Z');
      const prisma = {
        event: {
          findMany: jest.fn(async () => [
            {
              id: 'e1',
              title: 'Gala',
              startsAt,
              timezone: 'America/Mexico_City',
              venue: { name: 'Foro Cancún', timezone: 'America/Cancun' },
              totalCapacity: 100,
              status: 'SCHEDULED',
              metadata: {},
            },
          ]),
        },
      };
      const service = new EventManagementService(prisma as never, {} as never, {} as never);
      const result = await service.getEventCalendar('org1', 2, 2027);
      expect(Object.keys(result.calendar)).toEqual(['2027-02-26']);
      const item = result.calendar['2027-02-26'][0] as { timezone: string; startTime: string };
      expect(item.timezone).toBe('America/Mexico_City');
      expect(item.startTime).toBe('23:30');
    });
  });

  describe('ficha del evento', () => {
    it('trae la zona del recinto junto a la del evento para poder avisar cuando no coinciden', async () => {
      const findFirst = jest.fn(async () => null);
      const service = new EventManagementService(
        { event: { findFirst } } as never,
        {} as never,
        {} as never
      );
      await expect(service.getEventHub('ev1', 'org1')).rejects.toThrow('Event not found');
      const args = findFirst.mock.calls[0] as unknown as [
        { include: { venue: { select: Record<string, boolean> } } },
      ];
      expect(args[0].include.venue.select.timezone).toBe(true);
    });
  });

  describe('updateEvent con zona explícita', () => {
    function make(opts: { orders: number }) {
      const current = {
        id: 'ev1',
        organizationId: 'org1',
        title: 'Gala',
        startsAt: new Date('2027-02-27T05:30:00.000Z'),
        endsAt: null,
        doorsAt: null,
        salesStartAt: null,
        salesEndAt: null,
        venueId: 'v1',
        timezone: 'America/Mexico_City',
        metadata: {},
      };
      const prisma = {
        event: {
          findFirst: jest.fn(async () => current),
          update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            ...current,
            ...data,
          })),
          findUniqueOrThrow: jest.fn(async () => current),
        },
        $queryRaw: jest.fn(async () => []),
        $transaction: async (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => fn(prisma),
        venue: { findFirst: jest.fn(async () => ({ id: 'v1', timezone: 'America/Cancun' })) },
        order: { count: jest.fn(async () => opts.orders) },
        ticket: { count: jest.fn(async () => 0) },
      };
      const service = new EventManagementService(prisma as never, {} as never, {} as never);
      return { service, prisma };
    }

    it('cambia la zona cuando quien edita lo decide y aún no hay compras', async () => {
      const { service, prisma } = make({ orders: 0 });
      await service.updateEvent('org1', 'ev1', { timezone: 'America/Cancun' });
      expect(prisma.event.update.mock.calls[0][0].data.timezone).toBe('America/Cancun');
    });

    it('con compras no cambia la zona: la hora ya está impresa en los boletos', async () => {
      const { service, prisma } = make({ orders: 3 });
      await expect(
        service.updateEvent('org1', 'ev1', { timezone: 'America/Cancun' })
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it('rechaza una zona que no existe', async () => {
      const { service } = make({ orders: 0 });
      await expect(
        service.updateEvent('org1', 'ev1', { timezone: 'Mars/Olympus' })
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('editar otra cosa no toca la zona guardada aunque el recinto sea de otra zona', async () => {
      const { service, prisma } = make({ orders: 0 });
      await service.updateEvent('org1', 'ev1', { title: 'Gala 2027' });
      expect(prisma.event.update.mock.calls[0][0].data).not.toHaveProperty('timezone');
    });
  });

  describe('eventTimeZone', () => {
    it('es la misma regla que usan correo, PDF y manifiesto', () => {
      expect(
        eventTimeZone({ timezone: 'America/Mexico_City', venue: { timezone: 'America/Cancun' } })
      ).toBe('America/Mexico_City');
    });
  });
});
