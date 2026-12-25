import { GuestSessionService } from '../inventory/guest-session.service';
import { OrdersController } from './orders.controller';
import type { CreateOrderDto } from './orders.dto';

/**
 * `POST /orders` y la prueba de quién retoma una orden (21-12-2026).
 *
 * Solo una sesión de invitado FIRMADA por el servidor (header `x-session-id`) sirve de prueba. Una ausente, sin firma
 * (un id elegido por el cliente) o falsificada no prueba nada y NUNCA rompe la compra. La sesión sale del header ya
 * verificado, jamás del cuerpo.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);

describe('OrdersController.create · sesión de invitado firmada', () => {
  const guests = new GuestSessionService();

  function setup() {
    const createOrder = jest.fn(async (dto: unknown) => ({ dto }));
    const controller = new OrdersController(
      { createOrder } as never,
      {} as never,
      {} as never,
      {} as never,
      guests
    );
    const call = (sessionHeader?: string, body: Record<string, unknown> = {}) =>
      controller.create(
        { eventId: 'e1', ...body } as unknown as CreateOrderDto,
        { user: undefined },
        undefined,
        'k-1',
        sessionHeader
      );
    return { createOrder, call };
  }

  const sentDto = (createOrder: jest.Mock) =>
    createOrder.mock.calls[0][0] as Record<string, unknown>;

  it('una sesión firmada llega al servicio con su id, no con el token', async () => {
    const { createOrder, call } = setup();
    const session = guests.issue();
    await call(session.token);
    expect(sentDto(createOrder).guestSessionId).toBe(session.id);
    expect(sentDto(createOrder).untrustedRequest).toBe(true);
  });

  it.each([
    ['sin header', undefined],
    ['vacío', '   '],
    ['un id elegido por el cliente (sin firma)', 'mi-id-inventado'],
    ['firma falsificada', 'v2.abc.1700000000000.firma-falsa'],
  ])('%s: no prueba nada y la compra sigue', async (_name, header) => {
    const { createOrder, call } = setup();
    await call(header);
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(sentDto(createOrder).guestSessionId).toBeUndefined();
  });

  it('el cuerpo no puede fijar la sesión: manda la del header verificado', async () => {
    const { createOrder, call } = setup();
    await call(undefined, { guestSessionId: 'robada' });
    expect(sentDto(createOrder).guestSessionId).toBeUndefined();
  });

  it('la IP es la del proxy de confianza, no el x-forwarded-for que escriba el cliente', async () => {
    const { createOrder } = setup();
    const controller = new OrdersController(
      { createOrder } as never,
      {} as never,
      {} as never,
      {} as never,
      guests
    );
    await controller.create({ eventId: 'e1' } as unknown as CreateOrderDto, {
      ip: '200.1.1.1',
      headers: { 'x-forwarded-for': '9.9.9.9' },
    });
    expect(sentDto(createOrder).ipAddress).toBe('200.1.1.1');
  });
});
