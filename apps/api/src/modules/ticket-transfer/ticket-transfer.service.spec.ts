import { TicketTransferService } from './ticket-transfer.service';

/** La transferencia ya creada se responde como hecha aunque el aviso no salga (Redis caído). */
function build(aviso: () => Promise<unknown>) {
  const prisma = {
    ticket: {
      findUnique: jest.fn(async () => ({
        id: 't1',
        status: 'SOLD',
        event: {
          id: 'e1',
          title: 'Evento',
          transferAllowed: true,
          nonTransferable: false,
          organizationId: 'org1',
        },
        orderItem: { order: { userId: 'u1' } },
      })),
    },
    ticketTransfer: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: 'tr1', ...data })),
    },
    organization: { findUnique: jest.fn(async () => ({ settings: null })) },
  };
  const audit = { log: jest.fn(async () => undefined) };
  const notifications = { enqueueDurableEmail: jest.fn(aviso) };
  const service = new TicketTransferService(
    prisma as never,
    audit as never,
    notifications as never
  );
  return { service, prisma, audit, notifications };
}

const pedido = { ticketId: 't1', fromUserId: 'u1', toEmail: 'Ana@Example.test' };

describe('transferir un boleto', () => {
  it('avisa al destinatario con la organización del evento', async () => {
    const { service, notifications } = build(async () => 'queued');
    await service.initiate(pedido);
    expect(notifications.enqueueDurableEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'ana@example.test', template: 'ticket-transfer' }),
      { organizationId: 'org1' }
    );
  });

  it('si el aviso no sale, la transferencia creada se responde como hecha y queda auditada', async () => {
    const { service, prisma, audit } = build(async () => {
      throw new Error('Connection is closed.');
    });
    await expect(service.initiate(pedido)).resolves.toMatchObject({ id: 'tr1' });
    expect(prisma.ticketTransfer.create).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledTimes(1);
  });
});
