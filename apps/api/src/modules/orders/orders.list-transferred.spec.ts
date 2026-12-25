import { OrdersService } from './orders.service';

/** «Mis compras» no enseña el código de un boleto que ya es de otra persona. */
it('un boleto transferido va marcado, sin código y sin decir de quién es', async () => {
  const boleto = (id: string, buyerEmail: string | null) => ({
    id,
    code: `C-${id}`,
    status: 'SOLD',
    buyerEmail,
  });
  const service = Object.create(OrdersService.prototype) as OrdersService;
  Object.assign(service, {
    prisma: {
      user: {
        findUnique: jest.fn(async () => ({
          email: 'a@x.test',
          emailVerified: true,
          role: 'CUSTOMER',
        })),
      },
      ticketTransfer: { findMany: jest.fn(async () => []) },
      order: {
        findMany: jest.fn(async () => [
          {
            id: 'o1',
            organizationId: 'org',
            buyerEmail: 'A@x.test',
            event: { id: 'e1', title: 'Evento', artwork: null },
            refunds: [],
            items: [
              {
                quantity: 3,
                tickets: [boleto('1', null), boleto('2', 'a@x.test'), boleto('3', 'b@x.test')],
              },
            ],
          },
        ]),
      },
      organization: { findMany: jest.fn(async () => []) },
    },
  });
  const [order] = (await service.listForUser('u1')) as any[];
  // La orden de prueba no tiene cuenta: es suya por el correo, ya verificado.
  const [uno, dos, tres] = order.items[0].tickets;
  expect([uno.code, dos.code]).toEqual(['C-1', 'C-2']);
  expect(tres).toMatchObject({ code: null, transferred: true });
  expect(JSON.stringify(order.items)).not.toContain('b@x.test');
});
