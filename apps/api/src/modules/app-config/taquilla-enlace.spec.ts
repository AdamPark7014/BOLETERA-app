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
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, { prisma });
    const r = await svc.mintShareLink('o1');
    expect(r.shareUrl).toContain('/orders/BT-1?t=');
    const call = prisma.order.updateMany.mock.calls[0][0];
    // Solo rota si el hash sigue siendo el que se leyó: dos rotaciones a la vez no se pisan.
    expect(call.where).toEqual({ id: 'o1', accessTokenHash: 'viejo' });
    expect(call.data.accessTokenPrevHash).toBe('viejo');
    expect(call.data.accessTokenHash).not.toBe(r.accessToken);
  });

  it('dos rotaciones a la vez: la que pierde relee y rota sobre el hash nuevo, sin dejar muerto el token de la otra', async () => {
    const prisma = {
      order: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ publicId: 'BT-1', accessTokenHash: 'viejo' })
          .mockResolvedValueOnce({ publicId: 'BT-1', accessTokenHash: 'de-la-otra' }),
        updateMany: jest
          .fn()
          .mockResolvedValueOnce({ count: 0 })
          .mockResolvedValueOnce({ count: 1 }),
      },
    };
    const svc = Object.create(OrdersService.prototype) as OrdersService;
    Object.assign(svc, { prisma });
    const r = await svc.mintShareLink('o1');
    expect(r.accessToken).toBeTruthy();
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(2);
    const second = prisma.order.updateMany.mock.calls[1][0];
    expect(second.where.accessTokenHash).toBe('de-la-otra');
    expect(second.data.accessTokenPrevHash).toBe('de-la-otra');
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

describe('Enlace de una venta para el gerente de recinto', () => {
  it('solo se crea en la venta que él cobró', async () => {
    const mintShareLink = jest.fn().mockResolvedValue({ shareUrl: 'https://x/orders/1?t=z' });
    const order = { id: 'o1', organizationId: 'org', status: 'COMPLETED', cashierId: 'u2' };
    const prisma = { order: { findUnique: jest.fn().mockResolvedValue(order) } };
    const svc = new TaquillaPosService(prisma as never, {} as never, { mintShareLink } as never);
    await expect(svc.shareLink('o1', 'org', 'u1', 'u1')).rejects.toThrow('Order not found');
    expect(mintShareLink).not.toHaveBeenCalled();
    await expect(svc.shareLink('o1', 'org', 'u2', 'u2')).resolves.toMatchObject({ orderId: 'o1' });
  });
});

describe('Correo del comprador en una venta de taquilla', () => {
  const build = (order: Record<string, unknown> | null) => {
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        update: jest.fn().mockImplementation(({ data }) => ({
          id: 'o1',
          publicId: 'BT-1',
          buyerName: 'Antes',
          buyerPhone: null,
          ...data,
        })),
      },
      auditEvent: { create: jest.fn() },
    };
    const svc = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { svc, prisma };
  };
  const paid = {
    id: 'o1',
    publicId: 'BT-1',
    organizationId: 'org',
    status: 'COMPLETED',
    channel: 'TAQUILLA',
    buyerEmail: 'taquilla+t1@pos.boletera.local',
    buyerName: 'Antes',
    buyerPhone: null,
  };

  it('pone el correo y lo audita con el valor anterior', async () => {
    const { svc, prisma } = build(paid);
    const r = await svc.updateBuyer(
      'o1',
      { email: ' Ana@Correo.MX ', phone: '222 123 4567' },
      'org',
      'u1'
    );
    expect(r).toEqual(
      expect.objectContaining({ buyerEmail: 'ana@correo.mx', buyerPhone: '+522221234567' })
    );
    const audit = prisma.auditEvent.create.mock.calls[0][0].data;
    expect(audit.action).toBe('pos.order_buyer_updated');
    expect(audit.metadata.before.email).toBe('taquilla+t1@pos.boletera.local');
  });

  it('el gerente de recinto solo corrige la venta que él cobró', async () => {
    const ajena = build({ ...paid, cashierId: 'u2' });
    await expect(
      ajena.svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org', 'u1', 'u1')
    ).rejects.toThrow('Order not found');
    expect(ajena.prisma.order.update).not.toHaveBeenCalled();
    const propia = build({ ...paid, cashierId: 'u1' });
    await propia.svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org', 'u1', 'u1');
    expect(propia.prisma.order.update).toHaveBeenCalled();
  });

  it('rechaza otra organización, correos inválidos y ventas no cobradas', async () => {
    await expect(build(paid).svc.updateBuyer('o1', { email: 'a@b.mx' }, 'otra')).rejects.toThrow(
      'Order not found'
    );
    await expect(
      build(paid).svc.updateBuyer('o1', { email: 'no-es-correo' }, 'org')
    ).rejects.toThrow('correo');
    await expect(
      build({ ...paid, status: 'PENDING' }).svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org')
    ).rejects.toThrow('cobrada');
    await expect(
      build({ ...paid, channel: 'WEB' }).svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org')
    ).rejects.toThrow('taquilla');
  });
});
