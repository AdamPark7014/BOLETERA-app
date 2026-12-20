import { SaleAlertsService, saleIsOpen } from '../sale-alerts/sale-alerts.service';

/** Ola 4 (Adam, 20-12-2026): «Avísame cuando abra la venta», con el correo apagado. */

describe('Avísame cuando abra la venta', () => {
  const future = new Date(Date.now() + 86_400_000);
  const past = new Date(Date.now() - 86_400_000);
  const event = (over: Record<string, unknown> = {}) => ({
    id: 'e1',
    title: 'Show',
    slug: 'show',
    status: 'SCHEDULED',
    metadata: null,
    salesStartAt: future,
    salesEndAt: null,
    ...over,
  });
  function build(ev: unknown, waiting: unknown[] = []) {
    const prisma = {
      event: { findUnique: jest.fn().mockResolvedValue(ev) },
      saleAlert: {
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue(waiting),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const notifications = { enqueueEmail: jest.fn() };
    const audit = { log: jest.fn() };
    return {
      svc: new SaleAlertsService(prisma as never, notifications as never, audit as never),
      prisma,
      notifications,
    };
  }
  afterEach(() => {
    delete process.env.SALE_ALERT_EMAILS_ENABLED;
  });

  it('sabe cuándo está abierta la venta', () => {
    expect(saleIsOpen({ status: 'SCHEDULED', salesStartAt: future, salesEndAt: null })).toBe(false);
    expect(saleIsOpen({ status: 'SCHEDULED', salesStartAt: past, salesEndAt: null })).toBe(true);
    expect(saleIsOpen({ status: 'SCHEDULED', salesStartAt: past, salesEndAt: past })).toBe(false);
    expect(saleIsOpen({ status: 'CANCELLED', salesStartAt: null, salesEndAt: null })).toBe(false);
  });

  it('guarda el aviso si la venta no ha abierto, y no si ya abrió', async () => {
    const a = build(event());
    await expect(a.svc.add('u1', 'e1')).resolves.toMatchObject({ alert: true });
    expect(a.prisma.saleAlert.upsert).toHaveBeenCalled();
    const b = build(event({ salesStartAt: past }));
    await expect(b.svc.add('u1', 'e1')).resolves.toMatchObject({ alert: false, saleOpen: true });
    expect(b.prisma.saleAlert.upsert).not.toHaveBeenCalled();
  });

  it('un borrador o un evento privado no se encuentran', async () => {
    await expect(build(event({ status: 'DRAFT' })).svc.add('u1', 'e1')).rejects.toThrow();
    await expect(
      build(event({ metadata: { visibility: 'private' } })).svc.add('u1', 'e1')
    ).rejects.toThrow();
  });

  it('con el candado apagado no manda nada aunque pidan enviar', async () => {
    const waiting = [{ id: 'a1', user: { email: 'ana@correo.mx', active: true } }];
    const { svc, notifications, prisma } = build(event({ salesStartAt: past }), waiting);
    const r = await svc.notify('e1', { send: true }, { userId: 'adm' });
    expect(r).toMatchObject({ sent: false, reason: 'SENDING_DISABLED', reachable: 1 });
    expect(notifications.enqueueEmail).not.toHaveBeenCalled();
    expect(prisma.saleAlert.updateMany).not.toHaveBeenCalled();
  });

  it('con el candado encendido avisa una vez y salta correos de relleno', async () => {
    process.env.SALE_ALERT_EMAILS_ENABLED = 'true';
    const waiting = [
      { id: 'a1', user: { email: 'ana@correo.mx', active: true } },
      { id: 'a2', user: { email: 'taquilla+1@pos.boletera.local', active: true } },
    ];
    const { svc, notifications } = build(event({ salesStartAt: past }), waiting);
    const r = await svc.notify('e1', { send: true }, { userId: 'adm' });
    expect(r).toMatchObject({ sent: true, delivered: 1 });
    expect(notifications.enqueueEmail).toHaveBeenCalledTimes(1);
  });

  it('antes de abrir la venta no avisa', async () => {
    process.env.SALE_ALERT_EMAILS_ENABLED = 'true';
    const r = await build(event()).svc.notify('e1', { send: true }, { userId: 'adm' });
    expect(r).toMatchObject({ sent: false, reason: 'SALE_NOT_OPEN' });
  });
});
