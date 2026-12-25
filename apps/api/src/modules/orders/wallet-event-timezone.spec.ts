import { OrdersService, walletEventView } from './orders.service';

/**
 * La zona horaria del evento llega a «Mis boletos» y a la cartera (21-12-2026): orders/mine, orders/mine/wallet y
 * orders/:publicId/wallet llevan `event.timezone` para pintar la hora del evento en SU zona y no en la del teléfono.
 */
describe('event.timezone en «Mis boletos» y la cartera', () => {
  beforeAll(() => {
    process.env.TICKET_QR_SECRET ||= 'x'.repeat(48);
  });

  const row = {
    id: 'e1',
    title: 'Concierto',
    startsAt: new Date('2027-03-01T02:00:00Z'),
    doorsAt: null,
    status: 'PUBLISHED',
    cancelledAt: null,
    cancellationReason: null,
    rescheduledFrom: null,
    venue: { id: 'v1', name: 'Foro' },
  };

  it('walletEventView entrega la zona del evento, o null si no viene', () => {
    expect(walletEventView({ ...row, timezone: 'America/Tijuana' }).timezone).toBe(
      'America/Tijuana'
    );
    expect(walletEventView(row).timezone).toBeNull();
  });

  it('orders/mine pide event.timezone', async () => {
    const findMany = jest.fn(async (_args: unknown) => []);
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, {
      prisma: {
        user: { findUnique: jest.fn(async () => ({ email: 'a@b.test' })) },
        order: { findMany },
      },
    });
    await svc.listForUser('u1');
    const args = findMany.mock.calls[0][0] as {
      include: { event: { select: Record<string, unknown> } };
    };
    expect(args.include.event.select.timezone).toBe(true);
  });

  it('orders/mine/wallet pide event.timezone y lo entrega agrupado por evento', async () => {
    const findMany = jest.fn(async (_args: unknown) => [
      {
        id: 't1',
        code: 'C1',
        section: null,
        row: null,
        seatNumber: null,
        status: 'SOLD',
        keyEpoch: 0,
        eventId: 'e1',
        event: { ...row, timezone: 'America/Tijuana' },
        offer: { zone: 'General' },
        orderItem: { buyerTypeName: null, order: { userId: 'u1' } },
      },
    ]);
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, {
      prisma: {
        user: { findUnique: jest.fn(async () => ({ email: 'a@b.test' })) },
        ticket: { findMany },
        ticketTransfer: { findMany: jest.fn(async () => []) },
        accessZone: { findMany: jest.fn(async () => []) },
      },
    });
    const wallet = (await svc.getWalletForUser('u1')) as unknown as {
      events?: Array<{ event: { timezone: string | null } }>;
    };
    const args = findMany.mock.calls[0][0] as {
      include: { event: { select: Record<string, unknown> } };
    };
    expect(args.include.event.select.timezone).toBe(true);
    expect(JSON.stringify(wallet)).toContain('America/Tijuana');
  });

  it('orders/:publicId/wallet pide event.timezone y lo entrega', async () => {
    const eventFindUnique = jest.fn(async (_args: unknown) => ({
      ...row,
      timezone: 'America/Cancun',
    }));
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, {
      prisma: {
        event: { findUnique: eventFindUnique },
        accessZone: { findMany: jest.fn(async () => []) },
      },
      getByPublicId: jest.fn(async () => ({
        id: 'o1',
        publicId: 'BT-1',
        status: 'COMPLETED',
        eventId: 'e1',
        event: { title: 'Concierto', startsAt: row.startsAt, venue: { name: 'Foro' } },
        items: [],
      })),
      assertTicketAccess: jest.fn(async () => undefined),
      ticketsHeldByRequester: jest.fn(async () => []),
    });
    const wallet = (await svc.getWalletForOrder('BT-1', {} as never)) as unknown as {
      event: { timezone: string | null };
    };
    const args = eventFindUnique.mock.calls[0][0] as { select: Record<string, unknown> };
    expect(args.select.timezone).toBe(true);
    expect(wallet.event.timezone).toBe('America/Cancun');
  });
});
