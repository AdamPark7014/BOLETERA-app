import { AdminService } from './admin.service';

/**
 * `GET admin/orders/:id`: cómo se pagó (aditivo, 21-12-2026). Una venta mixta de taquilla tiene `paymentMethod` y
 * `payment.method` en CASH por el total y sus partes solo en `posOps`: el panel lee `paymentParts` para decir
 * «Mixto · $50 efectivo + $450 tarjeta» en vez de «Efectivo».
 */
describe('AdminService.getOrder · paymentParts', () => {
  function build(order: Record<string, unknown>) {
    const findFirst = jest.fn().mockResolvedValue({
      accessTokenHash: 'h',
      accessTokenAt: new Date(),
      accessTokenPrevHash: null,
      refunds: [],
      items: [],
      event: { id: 'e1', title: 'Show', slug: 'show' },
      ...order,
    });
    const service = new AdminService(
      { order: { findFirst } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    );
    return { service, findFirst };
  }

  it('la venta mixta trae sus dos partes; el método guardado y el pago siguen igual', async () => {
    const { service } = build({
      id: 'o1',
      paymentMethod: 'CASH',
      totalAmount: 500,
      payment: { method: 'CASH', amount: 500 },
      posOps: {
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      },
    });
    const o = await service.getOrder('org1', 'o1');
    expect(o.paymentParts).toEqual([
      { method: 'CASH', amount: 50 },
      { method: 'CARD', amount: 450 },
    ]);
    expect(o.paymentMethod).toBe('CASH');
    expect(o.payment).toMatchObject({ method: 'CASH', amount: 500 });
    // Lo que ya se quitaba, se sigue quitando.
    expect(o).not.toHaveProperty('accessTokenHash');
  });

  it('una orden web trae una sola parte con su método y el total', async () => {
    const { service } = build({
      id: 'o2',
      paymentMethod: 'CARD',
      totalAmount: 1200,
      payment: { method: 'CARD', amount: 1200 },
      posOps: null,
    });
    const o = await service.getOrder('org1', 'o2');
    expect(o.paymentParts).toEqual([{ method: 'CARD', amount: 1200 }]);
  });
});
