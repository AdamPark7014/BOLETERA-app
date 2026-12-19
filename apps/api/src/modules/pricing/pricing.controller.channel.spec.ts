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
