import { PricingController } from './pricing.controller';

/**
 * La taquilla cotizaba con los cargos de la web ($558) y cobraba como taquilla ($500): la cotización
 * no recibía el canal. Ahora el canal y la forma de pago llegan a la calculadora; un canal que no
 * existe se ignora (cotiza como la web, igual que antes).
 */
describe('PricingController · el canal llega a la cotización', () => {
  function build() {
    const pricingService = {
      calculatePrice: jest.fn().mockResolvedValue({
        subtotal: 500,
        fees: 0,
        taxes: 0,
        total: 500,
        discount: 0,
        lines: [],
      }),
      buyerTypeRules: jest.fn().mockResolvedValue([]),
    };
    const controller = new PricingController(pricingService as never, {} as never);
    return { controller, pricingService };
  }

  it('calculate-cart pasa channel y paymentMethod de la taquilla', async () => {
    const { controller, pricingService } = build();
    await controller.calculateCart({
      eventId: 'ev',
      items: [{ offerId: 'of', quantity: 2 }],
      channel: 'TAQUILLA',
      paymentMethod: 'cash',
    });
    expect(pricingService.calculatePrice).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'TAQUILLA', paymentMethod: 'CASH' })
    );
  });

  it('calculate pasa el canal', async () => {
    const { controller, pricingService } = build();
    await controller.calculatePrice({
      eventId: 'ev',
      offerId: 'of',
      quantity: 1,
      channel: 'TAQUILLA',
    });
    expect(pricingService.calculatePrice).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'TAQUILLA' })
    );
  });

  it('calculate-cart pasa los meses (installments) igual que la orden', async () => {
    const { controller, pricingService } = build();
    await controller.calculateCart({
      eventId: 'ev',
      items: [{ offerId: 'of', quantity: 2 }],
      paymentMethod: 'CARD',
      installments: 6,
    });
    expect(pricingService.calculatePrice).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'CARD', installments: 6 })
    );
  });

  it('calculate también pasa los meses', async () => {
    const { controller, pricingService } = build();
    await controller.calculatePrice({
      eventId: 'ev',
      offerId: 'of',
      quantity: 1,
      paymentMethod: 'CARD',
      installments: 12,
    });
    expect(pricingService.calculatePrice).toHaveBeenCalledWith(
      expect.objectContaining({ installments: 12 })
    );
  });

  it.each([[0], [13], [1.5], ['abc'], [-3], [null]])(
    'meses fuera de rango o raros (%p) se ignoran: se cotiza de contado',
    async (bad) => {
      const { controller, pricingService } = build();
      await controller.calculateCart({
        eventId: 'ev',
        items: [{ offerId: 'of', quantity: 1 }],
        installments: bad as never,
      });
      expect(pricingService.calculatePrice.mock.calls[0][0].installments).toBeUndefined();
    }
  );

  it('un número escrito como texto ("3") también cuenta', async () => {
    const { controller, pricingService } = build();
    await controller.calculateCart({
      eventId: 'ev',
      items: [{ offerId: 'of', quantity: 1 }],
      installments: '3' as never,
    });
    expect(pricingService.calculatePrice.mock.calls[0][0].installments).toBe(3);
  });

  it('un canal desconocido se ignora y cotiza como la web', async () => {
    const { controller, pricingService } = build();
    await controller.calculateCart({
      eventId: 'ev',
      items: [{ offerId: 'of', quantity: 1 }],
      channel: 'GRATIS',
      paymentMethod: 'BITCOIN',
    });
    const ctx = pricingService.calculatePrice.mock.calls[0][0];
    expect(ctx.channel).toBeUndefined();
    expect(ctx.paymentMethod).toBeUndefined();
  });
});
