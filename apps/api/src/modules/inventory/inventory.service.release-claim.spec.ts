import { InventoryService } from './inventory.service';

/**
 * Soltar lugares que ya están en una orden EN CURSO (21-12-2026). Quien los apartó no puede soltarlos: se revenderían
 * mientras la orden sigue pagable (referencia SPEI/OXXO entregada, ventana de CentumPay abierta). Desde el 25-12-2026
 * tampoco el personal: con un pago que aún puede entrar, 409 «Está pagando» (common/seat-paying.ts).
 */
describe('InventoryService.releaseHold · lugares ya reclamados por una orden', () => {
  function build(
    hold: Record<string, unknown>,
    orderStatus: string | null,
    intents: Array<{ status: string; metadata?: unknown }> = [{ status: 'PENDING' }]
  ) {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      seatHold: {
        findUnique: jest.fn(async () => hold),
        findMany: jest.fn(async () => [{ ...hold, expiresAt: new Date(Date.now() + 60_000) }]),
        updateMany,
      },
      order: {
        findFirst: jest.fn(async ({ where }: { where: { status: string } }) =>
          orderStatus === where.status ? { id: 'o1' } : null
        ),
        findMany: jest.fn(async () => (orderStatus ? [{ id: 'o1', status: orderStatus }] : [])),
      },
      paymentIntent: {
        findMany: jest.fn(async () => intents.map((i) => ({ orderId: 'o1', ...i }))),
      },
      ticket: { updateMany: jest.fn(async () => ({ count: 1 })) },
      seat: {
        findMany: jest.fn(async () => [{ id: 's1', label: 'A-1', section: { name: 'VIP' } }]),
      },
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown): Promise<unknown> => fn(prisma)),
    };
    const redis = {
      getJson: jest.fn(async () => null),
      del: jest.fn(async () => undefined),
      releaseLock: jest.fn(async () => undefined),
      decrement: jest.fn(async () => undefined),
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
    status: 'ACTIVE',
    cashierId: null as string | null,
  };

  it('el comprador NO suelta lugares de su orden PENDING: no se libera nada', async () => {
    const { service, updateMany } = build(hold, 'PENDING');
    await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
      released: false,
      reason: 'in_order',
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('orden cancelada o fallida con rechazo confirmado: sí los suelta', async () => {
    for (const [status, intent] of [
      ['CANCELLED', 'FAILED'],
      ['FAILED', 'FAILED'],
    ]) {
      const { service, updateMany } = build(hold, status!, [{ status: intent! }]);
      await expect(service.releaseHold('h1', { sessionId: 'x' })).resolves.toEqual({
        released: true,
      });
      expect(updateMany).toHaveBeenCalled();
    }
  });

  const admin = { staff: true, staffRole: 'ADMIN', staffOrganizationId: 'org', userId: 'u-admin' };

  it.each([
    ['PENDING', [{ status: 'PENDING' }]],
    ['FAILED', [{ status: 'PENDING' }]],
    ['FAILED', [{ status: 'FAILED', metadata: { captureUnconfirmed: 'AWAITING_CONFIRMATION' } }]],
    ['FAILED', [{ status: 'FAILED' }, { status: 'CANCELLED' }]],
  ])(
    'ni administración suelta lugares con un pago que aún puede entrar (%s): 409 «Está pagando»',
    async (status, intents) => {
      const { service, updateMany } = build(hold, status, intents);
      const error = await service.releaseHold('h1', admin).catch((e) => e);
      expect(error.getStatus()).toBe(409);
      expect(error.getResponse()).toMatchObject({
        code: 'SEAT_PAYING',
        venceEn: expect.any(String),
      });
      expect(updateMany).not.toHaveBeenCalled();
    }
  );

  it('cancelada con su venta todavía abierta (reemplazada): sigue pagando', async () => {
    const { service, updateMany } = build(hold, 'CANCELLED', [{ status: 'PENDING' }]);
    await expect(service.releaseHold('h1', admin)).rejects.toMatchObject({ status: 409 });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('si los boletos no vuelven, el apartado queda vencido para que el barrido lo termine', async () => {
    const { service, updateMany } = build(hold, 'FAILED', [{ status: 'FAILED' }]);
    const { prisma } = service as unknown as { prisma: { ticket: { updateMany: jest.Mock } } };
    prisma.ticket.updateMany.mockRejectedValueOnce(new Error('sin base'));
    await expect(service.releaseHold('h1', admin)).rejects.toThrow('sin base');
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: 'h1', status: 'RELEASED' },
      data: { status: 'ACTIVE', releasedAt: null, expiresAt: expect.any(Date) },
    });
  });

  it('administración suelta cuando el rechazo está confirmado', async () => {
    const { service } = build(hold, 'FAILED', [{ status: 'FAILED' }]);
    await expect(service.releaseHold('h1', admin)).resolves.toEqual({ released: true });
  });

  it('una caja solo suelta lo que apartó ella: ni lo de otra caja ni lo de un comprador en línea', async () => {
    const caja = { ...admin, staffRole: 'TAQUILLA', userId: 'caja-1' };
    for (const cashierId of ['caja-2', null]) {
      const { service, updateMany } = build({ ...hold, orderId: null, cashierId }, null);
      await expect(service.releaseHold('h1', caja)).rejects.toMatchObject({ status: 403 });
      expect(updateMany).not.toHaveBeenCalled();
    }
    const { service } = build({ ...hold, orderId: null, cashierId: 'caja-1' }, null);
    await expect(service.releaseHold('h1', caja)).resolves.toEqual({ released: true });
  });

  it('varios a la vez: con uno pagando no se suelta ninguno', async () => {
    const { service, updateMany } = build(hold, 'PENDING');
    await expect(service.releaseHoldsAsStaff(['h1'], admin)).rejects.toMatchObject({
      status: 409,
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('varios a la vez: la caja no toca los ajenos', async () => {
    const { service, updateMany } = build({ ...hold, orderId: null, cashierId: 'caja-2' }, null);
    await expect(
      service.releaseHoldsAsStaff(['h1'], { ...admin, staffRole: 'TAQUILLA', userId: 'caja-1' })
    ).rejects.toMatchObject({ status: 403 });
    expect(updateMany).not.toHaveBeenCalled();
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
