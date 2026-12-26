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
          .mockResolvedValueOnce({ id: 'o1', organizationId: 'org', status: 'COMPLETED' })
          .mockResolvedValueOnce({
            id: 'o2',
            organizationId: 'org',
            status: 'COMPLETED',
            buyerEmail: 'ana@example.com',
          }),
      },
    };
    const orders = {
      mintStaffShareLink: jest.fn().mockResolvedValue({ shareUrl: 'https://x/orders/1?t=z' }),
    };
    const svc = new TaquillaPosService(prisma as never, {} as never, orders as never);
    await expect(svc.shareLink('o1', 'org')).rejects.toThrow('Order not found');
    await expect(svc.shareLink('o1', 'org')).rejects.toThrow('cobrada');
    // Venta sin correo: la caja debe pedirlo (el enlace no abre los boletos sin el código del correo).
    await expect(svc.shareLink('o1', 'org')).resolves.toEqual({
      orderId: 'o1',
      shareUrl: 'https://x/orders/1?t=z',
      necesitaCorreo: true,
    });
    await expect(svc.shareLink('o2', 'org')).resolves.toMatchObject({ necesitaCorreo: false });
  });
});

describe('Enviar por correo desde la taquilla', () => {
  const venta = (cambios: Record<string, unknown> = {}) => ({
    id: 'o1',
    organizationId: 'org',
    status: 'COMPLETED',
    cashierId: 'u2',
    buyerEmail: 'ana@example.com',
    ...cambios,
  });
  const armar = (order: Record<string, unknown> | null) => {
    const resendTicketsAsStaff = jest
      .fn()
      .mockResolvedValue({ ok: true, sentTo: 'a***@example.com' });
    const prisma = { order: { findUnique: jest.fn().mockResolvedValue(order) } };
    const svc = new TaquillaPosService(
      prisma as never,
      {} as never,
      {} as never,
      { resendTicketsAsStaff } as never
    );
    return { svc, resendTicketsAsStaff };
  };

  it('reenvía con la ruta de personal, sin el token del comprador', async () => {
    const { svc, resendTicketsAsStaff } = armar(venta());
    await expect(svc.sendTickets('o1', 'org')).resolves.toEqual({
      orderId: 'o1',
      sentTo: 'a***@example.com',
    });
    expect(resendTicketsAsStaff).toHaveBeenCalledWith('o1');
  });

  it('no envía de otra organización, sin cobrar, sin correo real ni ventas ajenas del gerente', async () => {
    for (const [order, args, msg] of [
      [venta({ organizationId: 'otra' }), ['o1', 'org'], 'Order not found'],
      [venta({ status: 'PENDING' }), ['o1', 'org'], 'cobrada'],
      [venta({ buyerEmail: 'taquilla+t1@pos.boletera.local' }), ['o1', 'org'], 'correo'],
      [venta(), ['o1', 'org', 'u1', 'u1'], 'Order not found'],
    ] as const) {
      const { svc, resendTicketsAsStaff } = armar(order);
      await expect(svc.sendTickets(...(args as [string, string]))).rejects.toThrow(msg);
      expect(resendTicketsAsStaff).not.toHaveBeenCalled();
    }
  });
});

describe('Enlace de una venta para el gerente de recinto', () => {
  it('solo se crea en la venta que él cobró', async () => {
    const mintStaffShareLink = jest.fn().mockResolvedValue({ shareUrl: 'https://x/orders/1?t=z' });
    const order = { id: 'o1', organizationId: 'org', status: 'COMPLETED', cashierId: 'u2' };
    const prisma = { order: { findUnique: jest.fn().mockResolvedValue(order) } };
    const svc = new TaquillaPosService(
      prisma as never,
      {} as never,
      { mintStaffShareLink } as never
    );
    await expect(svc.shareLink('o1', 'org', 'u1', 'u1')).rejects.toThrow('Order not found');
    expect(mintStaffShareLink).not.toHaveBeenCalled();
    await expect(svc.shareLink('o1', 'org', 'u2', 'u2')).resolves.toMatchObject({ orderId: 'o1' });
  });
});

describe('Correo del comprador en una venta de taquilla', () => {
  const RELLENO = 'taquilla+t1@pos.boletera.local';
  const build = (order: Record<string, unknown> | null, escritos = 1) => {
    let actual: Record<string, unknown> = { ...(order ?? {}) };
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        updateMany: jest.fn().mockImplementation(({ data }) => {
          actual = { ...actual, ...data };
          return { count: escritos };
        }),
        findUniqueOrThrow: jest.fn().mockImplementation(() => ({
          id: 'o1',
          publicId: 'BT-1',
          buyerEmail: actual.buyerEmail,
          buyerName: actual.buyerName,
          buyerPhone: actual.buyerPhone,
        })),
      },
      ticket: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      auditEvent: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    const device = { olvidarCodigo: jest.fn() };
    const svc = new TaquillaPosService(
      prisma as never,
      {} as never,
      {} as never,
      undefined,
      device as never
    );
    return { svc, prisma, device };
  };
  const paid = {
    id: 'o1',
    publicId: 'BT-1',
    organizationId: 'org',
    status: 'COMPLETED',
    channel: 'TAQUILLA',
    cashierId: 'u1',
    buyerEmail: RELLENO,
    buyerName: 'Antes',
    buyerPhone: null,
  };
  const conCorreo = { ...paid, buyerEmail: 'ana@correo.mx' };
  const ADMIN = { userId: 'u9', role: 'ADMIN' };
  const audit = (prisma: ReturnType<typeof build>['prisma']) =>
    prisma.auditEvent.create.mock.calls[0][0].data;

  it('del correo de relleno a uno real: pone el correo, mueve los boletos y lo audita', async () => {
    const { svc, prisma, device } = build(paid);
    const r = await svc.updateBuyer(
      'o1',
      { email: ' Ana@Correo.MX ', phone: '222 123 4567' },
      'org',
      'u1'
    );
    expect(r).toEqual(
      expect.objectContaining({ buyerEmail: 'ana@correo.mx', buyerPhone: '+522221234567' })
    );
    // Solo si el correo sigue siendo el revisado.
    expect(prisma.order.updateMany.mock.calls[0][0].where).toEqual({
      id: 'o1',
      buyerEmail: RELLENO,
    });
    // Los usados o transferidos (otro correo, otro estado) no entran.
    expect(prisma.ticket.updateMany).toHaveBeenCalledWith({
      where: {
        orderItem: { orderId: 'o1' },
        buyerEmail: RELLENO,
        status: 'SOLD',
        checkedInAt: null,
        usedAt: null,
      },
      data: { buyerEmail: 'ana@correo.mx' },
    });
    expect(audit(prisma).action).toBe('pos.order_buyer_updated');
    expect(audit(prisma).metadata).toMatchObject({
      before: { email: RELLENO },
      after: { email: 'ana@correo.mx' },
      via: 'relleno',
    });
    expect(device.olvidarCodigo).toHaveBeenCalledWith('o1');
  });

  it('desde la caja, un correo real no se cambia por otro', async () => {
    const { svc, prisma } = build(conCorreo);
    await expect(svc.updateBuyer('o1', { email: 'otro@correo.mx' }, 'org', 'u1')).rejects.toThrow(
      'pídeselo a un administrador'
    );
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });

  it('poner el mismo correo corrige nombre o teléfono sin mover boletos', async () => {
    const { svc, prisma, device } = build(conCorreo);
    await svc.updateBuyer('o1', { email: 'ANA@correo.mx', phone: '2221234567' }, 'org', 'u1');
    expect(prisma.order.updateMany).toHaveBeenCalled();
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
    expect(device.olvidarCodigo).not.toHaveBeenCalled();
    expect(audit(prisma).metadata.via).toBe('mismo-correo');
  });

  it('un administrador cambia un correo real sin mover boletos y queda quién fue', async () => {
    const admin = build(conCorreo);
    await admin.svc.updateBuyer('o1', { email: 'otro@correo.mx' }, 'org', undefined, undefined, {
      userId: 'su1',
      role: 'SUPER_ADMIN',
    });
    expect(admin.prisma.order.updateMany).toHaveBeenCalled();
    expect(admin.prisma.ticket.updateMany).not.toHaveBeenCalled();
    expect(audit(admin.prisma).metadata).toMatchObject({
      before: { email: 'ana@correo.mx' },
      after: { email: 'otro@correo.mx' },
      via: 'administrador',
      hechoPor: { userId: 'su1', role: 'SUPER_ADMIN' },
    });
    expect(admin.device.olvidarCodigo).toHaveBeenCalledWith('o1');
  });

  it('si el correo cambió entre la revisión y la escritura, no pisa ni audita', async () => {
    const { svc, prisma } = build(paid, 0);
    await expect(svc.updateBuyer('o1', { email: 'ana@correo.mx' }, 'org', 'u1')).rejects.toThrow(
      'acaba de cambiar'
    );
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });

  it('el gerente de recinto solo corrige la venta que él cobró', async () => {
    const ajena = build({ ...paid, cashierId: 'u2' });
    await expect(
      ajena.svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org', 'u1', 'u1')
    ).rejects.toMatchObject({ status: 404 });
    expect(ajena.prisma.order.updateMany).not.toHaveBeenCalled();
    const propia = build({ ...paid, cashierId: 'u1' });
    await propia.svc.updateBuyer('o1', { email: 'a@b.mx' }, 'org', 'u1', 'u1');
    expect(propia.prisma.order.updateMany).toHaveBeenCalled();
  });

  it('rechaza otra organización (404), correos inválidos y ventas no cobradas', async () => {
    const otra = build(paid);
    await expect(
      otra.svc.updateBuyer('o1', { email: 'a@b.mx' }, 'otra', undefined, undefined, ADMIN)
    ).rejects.toMatchObject({ status: 404 });
    expect(otra.prisma.order.updateMany).not.toHaveBeenCalled();
    expect(otra.prisma.ticket.updateMany).not.toHaveBeenCalled();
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
