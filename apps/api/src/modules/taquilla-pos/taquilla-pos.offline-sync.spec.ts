import { ConflictException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';

/**
 * Sincronización de ventas sin señal (21-12-2026): una orden que ya existe con esa clientSaleId solo cuenta como
 * sincronizada si la venta salió. Una fallida o «por devolver» es una venta cobrada al cliente que alguien debe resolver:
 * contarla como sincronizada la sacaba de la cola de la caja sin avisar. `failures` (aditivo) trae el código del 409.
 */
describe('TaquillaPosService.syncOfflineTransactions · ventas que no salieron', () => {
  const existingOrder = (over: Record<string, unknown> = {}) => ({
    id: 'ord-1',
    status: 'COMPLETED',
    publicId: 'ORD-1',
    totalAmount: 250,
    currency: 'MXN',
    paymentMethod: 'CASH',
    ...over,
  });

  function build(findOrder: jest.Mock) {
    const prisma = {
      posTerminal: {
        findUnique: jest.fn().mockResolvedValue({ id: 'term', organizationId: 'org-demo' }),
        update: jest.fn().mockResolvedValue({}),
      },
      order: { findUnique: findOrder },
      // Nadie ha resuelto estas ventas a mano.
      auditEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'marca' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // La marca de «subiendo» se pone a solas, en una transacción con candado.
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn(function (this: unknown, fn: (tx: unknown) => unknown) {
        return fn(prisma);
      }),
      posCashierSession: { findUnique: jest.fn().mockResolvedValue(null) },
      // Sin fila de venta en el servidor: nadie la anotó ni la cerró.
      posVenta: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { service, prisma };
  }
  const sale = (clientSaleId?: string) => ({
    sessionId: 'ses',
    clientSaleId,
    checkoutData: { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CASH' as const },
  });

  it('una orden COMPLETED con esa llave cuenta como sincronizada', async () => {
    const { service } = build(jest.fn().mockResolvedValue(existingOrder()));
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r).toMatchObject({ synced: 1, failed: 0, errors: [], failures: [] });
  });

  it('una orden FAILED NO es sincronizada: falla con code ORDER_FAILED y queda en errors', async () => {
    const { service } = build(jest.fn().mockResolvedValue(existingOrder({ status: 'FAILED' })));
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r.synced).toBe(0);
    expect(r.failed).toBe(1);
    expect(r.errors).toHaveLength(1);
    expect(r.failures).toEqual([
      expect.objectContaining({
        clientSaleId: 'cs-1',
        code: 'ORDER_FAILED',
        publicId: 'ORD-1',
        message: r.errors[0],
      }),
    ]);
  });

  it('una orden PENDING_REFUND en efectivo falla con el mismo aviso de devolver el dinero', async () => {
    const { service } = build(
      jest.fn().mockResolvedValue(existingOrder({ status: 'PENDING_REFUND' }))
    );
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r.synced).toBe(0);
    expect(r.failures).toEqual([
      expect.objectContaining({
        clientSaleId: 'cs-1',
        code: 'SETTLEMENT_REFUND_REQUIRED',
        publicId: 'ORD-1',
        refundAmount: 250,
        currency: 'MXN',
        paymentMethod: 'CASH',
        message: expect.stringContaining('Devuelve'),
      }),
    ]);
  });

  it('una orden que sigue PENDING no se da por sincronizada: queda en la cola (ORDER_PENDING)', async () => {
    const { service } = build(jest.fn().mockResolvedValue(existingOrder({ status: 'PENDING' })));
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r.synced).toBe(0);
    expect(r.failures[0]).toMatchObject({ code: 'ORDER_PENDING', publicId: 'ORD-1' });
  });

  it('ORDER_PENDING trae `expiresAt` (ISO) para que la caja decida cuándo pasarla a «Por revisar»', async () => {
    const expiresAt = new Date('2026-12-21T19:30:00.000Z');
    const { service, prisma } = build(
      jest.fn().mockResolvedValue(existingOrder({ status: 'PENDING', expiresAt }))
    );
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r.failures[0]).toMatchObject({
      code: 'ORDER_PENDING',
      publicId: 'ORD-1',
      expiresAt: '2026-12-21T19:30:00.000Z',
    });
    // La consulta lo pide: sin `expiresAt` en el select el campo nunca llegaría.
    const query = prisma.order.findUnique.mock.calls[0][0] as { select: Record<string, boolean> };
    expect(query.select.expiresAt).toBe(true);
  });

  it('ORDER_PENDING sin fecha válida sigue siendo el aviso de siempre, sin inventar `expiresAt`', async () => {
    const { service } = build(jest.fn().mockResolvedValue(existingOrder({ status: 'PENDING' })));
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r.failures[0].code).toBe('ORDER_PENDING');
    expect(r.failures[0]).not.toHaveProperty('expiresAt');
  });

  it('una orden CANCELLED (venció sin cobrarse o la canceló el panel) NO se da por sincronizada: avisa como ORDER_FAILED', async () => {
    const { service } = build(jest.fn().mockResolvedValue(existingOrder({ status: 'CANCELLED' })));
    const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
    expect(r).toMatchObject({ synced: 0, failed: 1 });
    expect(r.failures[0]).toMatchObject({ code: 'ORDER_FAILED', publicId: 'ORD-1' });
  });

  it('una venta ya devuelta por el cajero sí cuenta como resuelta', async () => {
    for (const status of ['REFUNDED', 'PARTIALLY_REFUNDED']) {
      const { service } = build(jest.fn().mockResolvedValue(existingOrder({ status })));
      const r = await service.syncOfflineTransactions('term', [sale('cs-1')] as never, 'org-demo');
      expect(r).toMatchObject({ synced: 1, failed: 0 });
    }
  });

  it('un 409 al crear la venta llega a failures con su code y sus datos; errors sigue siendo texto', async () => {
    const { service } = build(jest.fn().mockResolvedValue(null));
    jest.spyOn(service, 'quickCheckout').mockRejectedValue(
      new ConflictException({
        statusCode: 409,
        code: 'ORDER_TOTAL_CHANGED',
        message: 'El total cambió',
        expectedTotal: 100,
        total: 117.4,
        currency: 'MXN',
      })
    );
    const r = await service.syncOfflineTransactions('term', [sale('cs-2')] as never, 'org-demo');
    expect(r.errors).toEqual(['El total cambió']);
    expect(r.failures).toEqual([
      {
        clientSaleId: 'cs-2',
        code: 'ORDER_TOTAL_CHANGED',
        message: 'El total cambió',
        status: 409,
        expectedTotal: 100,
        total: 117.4,
        currency: 'MXN',
      },
    ]);
  });

  it('un error sin código (técnico) trae solo el texto, sin inventar un code', async () => {
    const { service } = build(jest.fn().mockResolvedValue(null));
    jest.spyOn(service, 'quickCheckout').mockRejectedValue(new Error('boom'));
    const r = await service.syncOfflineTransactions('term', [sale('cs-3')] as never, 'org-demo');
    // Un error técnico va como 500: la caja lo reintenta solo con la misma clave.
    expect(r.failures).toEqual([{ clientSaleId: 'cs-3', message: 'boom', status: 500 }]);
    expect(r.failures[0]).not.toHaveProperty('code');
  });

  it('carrera: otra sincronización creó la venta, pero quedó FAILED, tampoco se da por buena', async () => {
    const findOrder = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingOrder({ status: 'FAILED' }));
    const { service } = build(findOrder);
    jest
      .spyOn(service, 'quickCheckout')
      .mockRejectedValue(
        new ConflictException('Ya existe una orden con esa llave de idempotencia')
      );
    const r = await service.syncOfflineTransactions('term', [sale('cs-4')] as never, 'org-demo');
    expect(r.synced).toBe(0);
    expect(r.failures[0]).toMatchObject({ code: 'ORDER_FAILED', clientSaleId: 'cs-4' });
  });

  it('una venta sin clientSaleId falla con registro en failures', async () => {
    const { service } = build(jest.fn());
    const r = await service.syncOfflineTransactions('term', [sale(undefined)] as never, 'org-demo');
    expect(r.synced).toBe(0);
    expect(r.errors).toEqual(['offline sale missing clientSaleId']);
    expect(r.failures).toEqual([{ message: 'offline sale missing clientSaleId' }]);
  });

  it('varias ventas: una entrada en failures por cada fallo, las buenas se cuentan', async () => {
    const findOrder = jest
      .fn()
      .mockResolvedValueOnce(existingOrder())
      .mockResolvedValueOnce(existingOrder({ status: 'FAILED', publicId: 'ORD-2' }))
      .mockResolvedValueOnce(existingOrder({ status: 'PENDING_REFUND', publicId: 'ORD-3' }));
    const { service } = build(findOrder);
    const r = await service.syncOfflineTransactions(
      'term',
      [sale('a'), sale('b'), sale('c')] as never,
      'org-demo'
    );
    expect(r.synced).toBe(1);
    expect(r.failed).toBe(2);
    expect(r.failures.map((f) => f.clientSaleId)).toEqual(['b', 'c']);
  });
});
