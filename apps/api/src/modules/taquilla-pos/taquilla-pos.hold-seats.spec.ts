import { TaquillaPosService } from './taquilla-pos.service';

/**
 * El apartado de la caja dice qué butacas apartó, también en venta por cantidad: la caja las congela con la venta
 * cobrada en la terminal y, si el apartado vence, vuelve a apartar esas mismas o la manda a «por devolver», nunca
 * otras en silencio (revisión del cobro en dos pasos, 26-12-2026).
 */
describe('TaquillaPosService.createPosHold · butacas apartadas', () => {
  function build(holds: Array<{ id: string; seatId: string | null }>) {
    const inventory = {
      createHold: jest.fn().mockResolvedValue({
        holds,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    };
    const svc = new TaquillaPosService({} as never, inventory as never, {} as never);
    jest
      .spyOn(svc as unknown as { assertSaleScope: () => Promise<void> }, 'assertSaleScope')
      .mockResolvedValue(undefined);
    return { svc, inventory };
  }

  it('por cantidad devuelve las butacas que eligió el servidor', async () => {
    const { svc, inventory } = build([
      { id: 'h1', seatId: 's-10' },
      { id: 'h2', seatId: 's-11' },
    ]);
    const r = await svc.createPosHold({
      terminalId: 't',
      sessionId: 'turno',
      eventId: 'ev',
      quantity: 2,
    });
    expect(inventory.createHold).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2 }));
    expect(r.holdIds).toEqual(['h1', 'h2']);
    expect(r.seatIds).toEqual(['s-10', 's-11']);
  });

  it('en admisión general no inventa butacas', async () => {
    const { svc } = build([{ id: 'h1', seatId: null }]);
    const r = await svc.createPosHold({
      terminalId: 't',
      sessionId: 'turno',
      eventId: 'ev',
      quantity: 1,
    });
    expect(r.holdIds).toEqual(['h1']);
    expect(r.seatIds).toEqual([]);
  });
});
