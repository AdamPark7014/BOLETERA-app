import { AccessService } from './access.service';

process.env.TICKET_QR_SECRET ??= 'solo-para-pruebas-secreto-de-qr-0123456789';

/** El QR es de quien tiene el boleto hoy, no de quien pagó la orden. */
describe('AccessService · QR de un boleto que cambió de manos', () => {
  const emails: Record<string, string> = { compra: 'compra@x.test', recibe: 'recibe@x.test' };
  const build = (buyerEmail: string | null, emailVerified = true) =>
    new AccessService(
      {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
            email: emails[where.id],
            emailVerified,
            role: 'CUSTOMER',
          })),
        },
        ticketTransfer: { findFirst: jest.fn(async () => null) },
        ticket: {
          findUnique: jest.fn(async () => ({
            id: 't1',
            eventId: 'e1',
            keyEpoch: 1,
            buyerEmail,
            orderItem: { order: { userId: 'compra', buyerEmail: 'compra@x.test' } },
            event: { organizationId: 'org-a' },
          })),
        },
      } as never,
      { log: jest.fn(async () => undefined) } as never
    );
  const compra = { sub: 'compra', email: 'Compra@x.test', role: 'CUSTOMER' } as never;
  const recibe = { sub: 'recibe', email: 'Recibe@x.test', role: 'CUSTOMER' } as never;

  it('transferido: quien lo recibió obtiene el QR y quien lo regaló ya no', async () => {
    const service = build('recibe@x.test');
    await expect(service.getQrForTicket('t1', recibe)).resolves.toMatchObject({
      reissuedByStaff: false,
    });
    await expect(service.getQrForTicket('t1', compra)).rejects.toMatchObject({ status: 403 });
  });

  it.each([null, 'compra@x.test'])('sin transferir (portador %s): solo el comprador', async (p) => {
    const service = build(p);
    await expect(service.getQrForTicket('t1', compra)).resolves.toBeTruthy();
    await expect(service.getQrForTicket('t1', recibe)).rejects.toMatchObject({ status: 403 });
  });

  it('el correo del portador sin verificar no abre el QR', async () => {
    const service = build('recibe@x.test', false);
    await expect(service.getQrForTicket('t1', recibe)).rejects.toMatchObject({ status: 403 });
  });

  it('comprado con otro correo desde su cuenta: sigue siendo suyo', async () => {
    const otro = { sub: 'compra', email: 'otro@x.test', role: 'CUSTOMER' } as never;
    await expect(build('compra@x.test').getQrForTicket('t1', otro)).resolves.toBeTruthy();
  });
});
