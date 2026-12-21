import { GuestSessionService } from './guest-session.service';
import { InventoryController } from './inventory.controller';

/**
 * `POST holds/best-available` acepta `accessible` igual que `GET :eventId/best-available?accessible=` (21-12-2026).
 * Antes la propuesta mostraba solo butacas accesibles y el apartado ignoraba el filtro: podía apartar otra distinta.
 */
describe('InventoryController · POST holds/best-available · accessible', () => {
  const previo = process.env.GUEST_SESSION_SECRET;
  beforeAll(() => {
    process.env.GUEST_SESSION_SECRET = 'secreto-de-prueba-solo-para-jest-0123456789';
  });
  afterAll(() => {
    if (previo === undefined) delete process.env.GUEST_SESSION_SECRET;
    else process.env.GUEST_SESSION_SECRET = previo;
  });
  const guests = new GuestSessionService();

  function build() {
    const createBestAvailableHold = jest.fn(async () => ({
      holds: [{ id: 'h1' }],
      expiresAt: new Date(Date.now() + 60_000),
    }));
    const controller = new InventoryController(
      { createBestAvailableHold } as never,
      { isGated: jest.fn(async () => false), isSaleClosed: jest.fn(async () => false) } as never,
      guests,
      {} as never,
      {} as never,
      {} as never
    );
    // El reto humano y la sala de espera tienen sus propias pruebas.
    (controller as unknown as { assertHumanOrChallenge: jest.Mock }).assertHumanOrChallenge =
      jest.fn(async () => undefined);
    const call = (extra: Record<string, unknown>) =>
      controller.createBestAvailable(
        {} as never,
        {
          eventId: 'e1',
          offerId: 'o1',
          quantity: 2,
          sessionId: guests.issue().token,
          ...extra,
        },
        undefined as never
      );
    return { call, createBestAvailableHold };
  }

  it.each([
    [true, true],
    ['true', true],
    ['1', true],
    [1, true],
    [false, false],
    ['false', false],
    ['0', false],
    ['si', false],
    [undefined, false],
  ])('accessible=%p llega al servicio como %p', async (sent, expected) => {
    const { call, createBestAvailableHold } = build();
    await call(sent === undefined ? {} : { accessible: sent });
    const dto = createBestAvailableHold.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(dto[0].accessible).toBe(expected);
  });
});
