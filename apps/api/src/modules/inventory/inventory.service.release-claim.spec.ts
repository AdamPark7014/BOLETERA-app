import { InventoryService } from './inventory.service';

/**
 * Soltar lugares que ya están en una orden EN CURSO (21-12-2026). Quien los apartó no puede soltarlos: se revenderían
 * mientras la orden sigue pagable (referencia SPEI/OXXO entregada, ventana de CentumPay abierta).
 */
describe('InventoryService.releaseHold · lugares ya reclamados por una orden', () => {
  function build(hold: Record<string, unknown>, orderStatus: string | null) {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      seatHold: { findUnique: jest.fn(async () => hold), updateMany },
      order: {
        findFirst: jest.fn(async ({ where }: { where: { status: string } }) =>
          orderStatus === where.status ? { id: 'o1' } : null
        ),
      },
      ticket: { updateMany: jest.fn(async () => ({ count: 1 })) },
    };
    const redis = {
      getJson: jest.fn(async () => null),
      del: jest.fn(),
      releaseLock: jest.fn(),
      decrement: jest.fn(),
    };
    const service = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(service, {
      prisma,
      redis,
      waitlist: { notifyBatch: jest.fn(async () => undefined) },
      assertHoldOwnership: jest.fn(),
      assertStaffOwnsEvent: jest.fn(async () => undefined),
      releaseGeneralAdmissionTickets: jest.fn(async () => undefined),
    });
    return { service, updateMany };
  }

  const hold = {
    id: 'h1',
    eventId: 'e1',
    seatId: 's1',
    offerId: 'of1',
    orderId: 'o1',
    sessionId: 'x',
    channel: 'WEB',
    quantity: 1,
  };

  it('el comprador NO suelta lugares de su orden PENDING: no se libera nada', async () => {
    const { service, updateMany } = build(hold, 'PENDING');
    await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
      released: false,
      reason: 'in_order',
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('si la orden ya no está PENDING (fallida, cancelada), sí los suelta', async () => {
    const { service, updateMany } = build(hold, null);
    await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
      released: true,
    });
    expect(updateMany).toHaveBeenCalled();
  });

  const personal = { staff: true, staffRole: 'ADMIN', staffOrganizationId: 'org' };

  it('ni administración suelta un lugar con pago en curso (25-12-2026)', async () => {
    const { service, updateMany } = build(hold, 'PENDING');
    await expect(service.releaseHold('h1', personal)).resolves.toEqual({
      released: false,
      reason: 'in_order',
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('el personal sí suelta apartados ajenos sin pago en curso, con el mismo CAS por orderId', async () => {
    const { service, updateMany } = build(hold, 'FAILED');
    await expect(service.releaseHold('h1', personal)).resolves.toEqual({ released: true });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'h1', status: 'ACTIVE', orderId: 'o1' },
      data: expect.objectContaining({ status: 'RELEASED' }),
    });
  });

  it('una llamada interna sin solicitante (cancelar una orden FAILED desde el panel, taquilla) tampoco suelta lugares de otra orden viva', async () => {
    const { service, updateMany } = build(hold, 'PENDING');
    await expect(service.releaseHold('h1')).resolves.toEqual({
      released: false,
      reason: 'in_order',
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('el CAS lleva el orderId que se leyó: si otra orden reclamó el lugar entre la lectura y el CAS, no se suelta', async () => {
    // La lectura vio el lugar libre (orderId nulo) y NO hay orden en curso; el CAS real ya no encuentra ese estado.
    const { service, updateMany } = build({ ...hold, orderId: null }, null);
    updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
      released: false,
      reason: 'not_active',
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'h1', status: 'ACTIVE', orderId: null },
      data: expect.objectContaining({ status: 'RELEASED' }),
    });
  });

  it('un lugar sin orden se suelta como siempre', async () => {
    const { service } = build({ ...hold, orderId: null }, 'PENDING');
    await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
      released: true,
    });
  });
});
