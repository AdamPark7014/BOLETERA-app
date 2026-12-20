import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { SeatMapping3DService } from '../seat-mapping-3d/seat-mapping-3d.service';

describe('Resumen del turno sin sessionId (antes 500)', () => {
  const build = (active: unknown) => {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(active),
      },
    };
    const svc = Object.create(TaquillaPosService.prototype) as TaquillaPosService;
    Object.assign(svc, { prisma });
    return { svc, prisma };
  };

  it('sin turno abierto responde 404 con mensaje, no 500', async () => {
    const { svc, prisma } = build(null);
    await expect(svc.getSessionSummary(undefined, 'org', 'u1')).rejects.toThrow(
      'No tienes un turno abierto'
    );
    expect(prisma.posCashierSession.findUnique).not.toHaveBeenCalled();
    expect(prisma.posCashierSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cashierId: 'u1', status: 'ACTIVE' } })
    );
  });

  it('sin sessionId ni cajero responde 400', async () => {
    const { svc } = build(null);
    await expect(svc.getSessionSummary(undefined, 'org')).rejects.toThrow('Falta sessionId');
  });
});

describe('3D: «Accesible» sale del mapa', () => {
  it('toma metadata.accessible y su tipo', async () => {
    const map = {
      version: 1,
      sections: [
        {
          id: 's1',
          name: 'A',
          seats: [
            {
              id: 'a1',
              label: 'A1',
              x: 0,
              y: 0,
              metadata: { accessible: true, accessibleKind: 'wheelchair' },
            },
            { id: 'a2', label: 'A2', x: 1, y: 0 },
          ],
        },
      ],
    };
    const svc = Object.create(SeatMapping3DService.prototype) as SeatMapping3DService;
    Object.assign(svc, {
      loadEventMap: jest.fn().mockResolvedValue({ map, venueName: 'X' }),
      ticketStatusMap: jest.fn().mockResolvedValue(new Map()),
      logger: { log: jest.fn() },
    });
    const view = (await svc.getInteractiveSeatView('e1')) as unknown as {
      venue: { seats: { id: string; accessible: boolean; accessibleKind?: string }[] }[];
    };
    const seats = view.venue[0].seats;
    expect(seats[0]).toEqual(
      expect.objectContaining({ accessible: true, accessibleKind: 'wheelchair' })
    );
    expect(seats[1].accessible).toBe(false);
  });
});
