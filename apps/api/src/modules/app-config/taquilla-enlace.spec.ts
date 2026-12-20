import { OrdersService, orderShareUrl } from '../orders/orders.service';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';

/** Taquilla móvil (20-12-2026): enlace de la compra para WhatsApp o correo. */
describe('Enlace de la compra desde taquilla', () => {
  const env = process.env.WEB_URL;
  beforeAll(() => {
    process.env.WEB_URL = 'https://boletos.ejemplo.mx/';
  });
  afterAll(() => {
    process.env.WEB_URL = env;
  });

  it('arma el mismo enlace que el correo', () => {
    expect(orderShareUrl('BT-123', 'a+b')).toBe('https://boletos.ejemplo.mx/orders/BT-123?t=a%2Bb');
    expect(orderShareUrl('BT-123')).toBe('https://boletos.ejemplo.mx/orders/BT-123');
  });

  it('rotar conserva el enlace anterior como respaldo', async () => {
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue({ publicId: 'BT-1', accessTokenHash: 'viejo' }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, { prisma });
    const r = await svc.mintShareLink('o1');
    expect(r.shareUrl).toContain('/orders/BT-1?t=');
    const data = prisma.order.update.mock.calls[0][0].data;
    expect(data.accessTokenPrevHash).toBe('viejo');
    expect(data.accessTokenHash).not.toBe(r.accessToken);
  });

  it('solo comparte ventas cobradas de la misma organización', async () => {
    const prisma = {
      order: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ id: 'o1', organizationId: 'otra', status: 'COMPLETED' })
          .mockResolvedValueOnce({ id: 'o1', organizationId: 'org', status: 'PENDING' })
          .mockResolvedValueOnce({ id: 'o1', organizationId: 'org', status: 'COMPLETED' }),
      },
    };
    const orders = {
      mintShareLink: jest.fn().mockResolvedValue({ shareUrl: 'https://x/orders/1?t=z' }),
    };
    const svc = new TaquillaPosService(prisma as never, {} as never, orders as never);
    await expect(svc.shareLink('o1', 'org')).rejects.toThrow('Order not found');
    await expect(svc.shareLink('o1', 'org')).rejects.toThrow('cobrada');
    await expect(svc.shareLink('o1', 'org')).resolves.toEqual({
      orderId: 'o1',
      shareUrl: 'https://x/orders/1?t=z',
    });
  });
});
