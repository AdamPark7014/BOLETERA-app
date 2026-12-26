import { RequestMethod } from '@nestjs/common';
import { GuestSessionService } from './guest-session.service';
import { InventoryController } from './inventory.controller';

/**
 * Renovar y consultar el apartado: quién dice el controlador que pide. El comprador, con su cuenta o con la sesión
 * firmada de `x-session-id` (la misma prueba que pide pagar); la caja, con su token y su turno.
 */
describe('InventoryController · renovar y consultar el apartado', () => {
  const previo = process.env.GUEST_SESSION_SECRET;
  beforeAll(() => {
    process.env.GUEST_SESSION_SECRET = 'secreto-de-prueba-solo-para-jest-0123456789';
  });
  afterAll(() => {
    if (previo === undefined) delete process.env.GUEST_SESSION_SECRET;
    else process.env.GUEST_SESSION_SECRET = previo;
  });
  const guestSession = new GuestSessionService();

  function build() {
    const renewHolds = jest.fn().mockResolvedValue({});
    const holdStatus = jest.fn().mockResolvedValue({});
    const controller = new InventoryController(
      { renewHolds, holdStatus } as never,
      {} as never,
      guestSession,
      {} as never,
      {} as never,
      {} as never
    );
    return { controller, renewHolds, holdStatus };
  }

  it('el comprador sin cuenta demuestra la sesión con el token firmado; un id pelado no cuenta', () => {
    const { controller, renewHolds, holdStatus } = build();
    const issued = guestSession.issue();

    controller.renew({ holdIds: ['h1'] }, undefined as never, issued.token);
    expect(renewHolds).toHaveBeenLastCalledWith(['h1'], {
      comprador: { sessionId: issued.id, userId: undefined },
    });

    controller.status('h1,h2', undefined as never, issued.id);
    expect(holdStatus).toHaveBeenLastCalledWith('h1,h2', {
      comprador: { sessionId: undefined, userId: undefined },
    });
  });

  it('con cuenta va la cuenta, con o sin sesión', () => {
    const { controller, renewHolds } = build();
    controller.renew({ holdIds: ['h1'] }, { sub: 'u1' } as never, undefined);
    expect(renewHolds).toHaveBeenLastCalledWith(['h1'], {
      comprador: { sessionId: undefined, userId: 'u1' },
    });
  });

  it('la caja: el cajero del token y el turno que manda la app', () => {
    const { controller, renewHolds, holdStatus } = build();
    controller.renewAsStaff({ sub: 'cajera' }, { holdIds: ['h1'], sessionId: 'turno' });
    controller.statusAsStaff({ sub: 'cajera' }, 'h1', 'turno');
    const caja = { caja: { cashierId: 'cajera', sessionId: 'turno' } };
    expect(renewHolds).toHaveBeenLastCalledWith(['h1'], caja);
    expect(holdStatus).toHaveBeenLastCalledWith('h1', caja);
  });

  it('antes de la terminal la caja pide confirmar para cobrar; el comprador no puede', () => {
    const { controller, renewHolds } = build();
    const caja = { caja: { cashierId: 'cajera', sessionId: 'turno' } };
    controller.renewAsStaff(
      { sub: 'cajera' },
      { holdIds: ['h1'], sessionId: 'turno', paraCobrar: true }
    );
    expect(renewHolds).toHaveBeenLastCalledWith(['h1'], caja, { paraCobrar: true });
    controller.renew(
      { holdIds: ['h1'], paraCobrar: true } as never,
      { sub: 'u1' } as never,
      undefined
    );
    expect(renewHolds).toHaveBeenLastCalledWith(['h1'], {
      comprador: { sessionId: undefined, userId: 'u1' },
    });
  });

  it('las rutas que las apps llaman', () => {
    const ruta = (name: keyof InventoryController) => {
      const fn = InventoryController.prototype[name] as object;
      return [
        RequestMethod[Reflect.getMetadata('method', fn) as number],
        Reflect.getMetadata('path', fn),
      ];
    };
    expect(ruta('renew')).toEqual(['POST', 'holds/renew']);
    expect(ruta('status')).toEqual(['GET', 'holds/status']);
    expect(ruta('renewAsStaff')).toEqual(['POST', 'staff/holds/renew']);
    expect(ruta('statusAsStaff')).toEqual(['GET', 'staff/holds/status']);
  });
});
