import { createHash } from 'node:crypto';
import { OrdersService } from './orders.service';

const TOKEN = 'enlace-de-prueba';

/** Compra de invitado. `cuentas` son las cuentas con correo verificado que puede traer quien abre. */
function servicio(cuentas: Record<string, string> = {}) {
  const order = {
    id: 'o1',
    publicId: 'BT-1',
    organizationId: 'org1',
    userId: null,
    status: 'COMPLETED',
    buyerName: 'Ana Prueba',
    buyerEmail: 'ana@example.com',
    buyerPhone: '+520000000000',
    accessTokenHash: createHash('sha256').update(TOKEN).digest('hex'),
    accessTokenAt: new Date(),
    accessTokenPrevHash: null,
    items: [
      {
        id: 'i1',
        tickets: [{ id: 't1', code: 'C1', buyerName: null, buyerEmail: 'ana@example.com' }],
      },
    ],
  };
  const prisma = {
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        cuentas[where.id]
          ? { email: cuentas[where.id], emailVerified: true, emailVerifiedAt: new Date() }
          : null
      ),
    },
  };
  const svc = Object.create(OrdersService.prototype) as OrdersService;
  Object.assign(svc, {
    prisma,
    getByPublicId: async () => order,
    ticketsHeldByRequester: async () => [{ id: 't1' }],
    deadlineDaysByOrg: async () => new Map(),
    buyerDeadlineDays: () => ({}),
  });
  return svc;
}

describe('GET orders/:publicId · datos del comprador', () => {
  it('un invitado abre su enlace: ve la compra completa, sin correo ni teléfono', async () => {
    const r = await servicio().getForRequester('BT-1', { accessToken: TOKEN } as never);
    expect(r).toMatchObject({ publicId: 'BT-1', status: 'COMPLETED', buyerName: 'Ana Prueba' });
    expect(r.items[0]!.tickets).toHaveLength(1);
    expect(JSON.stringify(r)).not.toMatch(/ana@example\.com|0000000000/);
  });

  it('el dueño con su cuenta sigue viendo su correo y teléfono', async () => {
    const r = await servicio({ u1: 'ana@example.com' }).getForRequester('BT-1', {
      userId: 'u1',
    } as never);
    expect(r).toMatchObject({ buyerEmail: 'ana@example.com', buyerPhone: '+520000000000' });
  });

  it('sin enlace ni cuenta no abre', async () => {
    await expect(servicio().getForRequester('BT-1', {} as never)).rejects.toThrow(
      'No tienes acceso'
    );
  });
});
