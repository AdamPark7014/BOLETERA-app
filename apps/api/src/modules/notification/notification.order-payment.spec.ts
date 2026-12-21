import { NotificationProcessor } from './notification.processor';
import { paymentMethodLabel } from './email-templates';

/**
 * Correo de confirmación de una venta mixta de taquilla (21-12-2026): la orden se guarda con `paymentMethod` CASH y
 * las partes en `posOps`; el correo decía «Efectivo en taquilla» aunque parte fuera con tarjeta.
 */
describe('NotificationProcessor · método de pago en el correo', () => {
  const processor = new NotificationProcessor(
    {} as never,
    {} as never,
    {} as never,
    { get: jest.fn() } as never,
    {} as never
  );
  const contexto = (order: Record<string, unknown>) =>
    (
      processor as unknown as { orderContext(o: unknown): { paymentMethod?: string | null } }
    ).orderContext({
      publicId: 'ORD-1',
      buyerName: 'Ana',
      totalAmount: 500,
      currency: 'MXN',
      items: [],
      event: null,
      ...order,
    });

  it('una venta mixta dice «Efectivo y tarjeta»', () => {
    const ctx = contexto({
      paymentMethod: 'CASH',
      posOps: {
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      },
    });
    expect(ctx.paymentMethod).toBe('MIXED');
    expect(paymentMethodLabel(ctx.paymentMethod)).toBe('Efectivo y tarjeta');
  });

  it('una venta normal conserva su método', () => {
    expect(
      paymentMethodLabel(contexto({ paymentMethod: 'CASH', posOps: null }).paymentMethod)
    ).toBe('Efectivo en taquilla');
    expect(paymentMethodLabel(contexto({ paymentMethod: 'CARD' }).paymentMethod)).toBe('Tarjeta');
  });
});
