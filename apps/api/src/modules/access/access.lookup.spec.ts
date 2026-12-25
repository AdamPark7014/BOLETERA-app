import { AccessService } from './access.service';

/** Buscador de la puerta: cuándo y por cuál puerta entró, y sin el correo completo. */
describe('AccessService · buscador de la puerta', () => {
  it('trae la primera entrada, el último movimiento y el correo enmascarado', async () => {
    const at1 = new Date('2026-12-19T20:00:00Z');
    const at2 = new Date('2026-12-19T21:00:00Z');
    const prisma = {
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-a' }) },
      ticket: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 't1',
            code: 'BLT-1',
            buyerName: 'Ana Ruiz',
            buyerEmail: 'ana.ruiz@mail.com',
            status: 'USED',
            offer: { name: 'General', zone: 'General' },
            orderItem: null,
          },
        ]),
      },
      ticketScan: {
        findMany: jest.fn().mockResolvedValue([
          { ticketId: 't1', scannedAt: at1, reason: 'ENTRY', zone: { name: 'Puerta 2' } },
          { ticketId: 't1', scannedAt: at2, reason: 'EXIT', zone: { name: 'Puerta 1' } },
        ]),
      },
    };
    const service = new AccessService(prisma as never, {} as never);
    const res = await service.searchTickets('ev', 'ana', {
      organizationId: 'org-a',
      role: 'SCANNER',
    });
    expect(res.tickets[0]).toMatchObject({
      buyerEmail: 'a***@mail.com',
      enteredAt: at1,
      enteredGate: 'Puerta 2',
      lastScan: { action: 'EXIT', at: at2, gate: 'Puerta 1' },
    });
  });

  it('en el correo, «%» y «_» son letras y no comodines', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-a' }) },
      ticket: { findMany },
      ticketScan: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new AccessService(prisma as never, {} as never);
    await service.searchTickets('ev', 'a_%@', { organizationId: 'org-a', role: 'SCANNER' });
    expect(findMany.mock.calls[0][0].where.OR).toContainEqual({
      buyerEmail: { contains: 'a\\_\\%@', mode: 'insensitive' },
    });
  });
});
