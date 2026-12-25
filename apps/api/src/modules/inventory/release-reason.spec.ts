import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { InventoryController } from './inventory.controller';

/**
 * Adam (25-12-2026): quien suelta como personal deja dicho por qué, y lo exige el API. Que la bitácora se escriba en la
 * misma transacción que suelta se prueba contra Postgres en `common/seat-paying.db.spec.ts`.
 */
describe('motivo obligatorio al soltar como personal', () => {
  const admin = { sub: 'u-admin', role: 'ADMIN', organizationId: 'org' };

  function inventario() {
    return jest.fn(async () => ({ released: 1, holdIds: ['h1'] }));
  }

  function controller() {
    const releaseHoldsAsStaff = inventario();
    const instance = Object.create(InventoryController.prototype) as InventoryController;
    Object.assign(instance, { inventory: { releaseHoldsAsStaff } });
    return { instance, releaseHoldsAsStaff };
  }

  function caja() {
    const releaseHoldsAsStaff = inventario();
    const instance = Object.create(TaquillaPosService.prototype) as TaquillaPosService;
    Object.assign(instance, { inventory: { releaseHoldsAsStaff } });
    return { instance, releaseHoldsAsStaff };
  }

  it.each([undefined, {}, { reason: '' }, { reason: '   corto ' }, { reason: 'x'.repeat(301) }])(
    'soltar sin motivo suficiente (%j): 400 y no se toca nada',
    async (body) => {
      const { instance, releaseHoldsAsStaff } = controller();
      await expect(instance.releaseAsStaff('h1', admin, body)).rejects.toMatchObject({
        status: 400,
      });
      await expect(async () =>
        instance.releaseManyAsStaff(admin, { ...body, holdIds: ['h1'] })
      ).rejects.toMatchObject({ status: 400 });
      expect(releaseHoldsAsStaff).not.toHaveBeenCalled();
    }
  );

  it('soltar uno o varios con motivo manda la bitácora con el soltado', async () => {
    const { instance, releaseHoldsAsStaff } = controller();
    await expect(
      instance.releaseAsStaff('h1', admin, { reason: ' El cliente no llegó ' })
    ).resolves.toEqual({ released: true });
    await instance.releaseManyAsStaff(admin, {
      holdIds: ['h1', 'h2'],
      reason: 'El cliente no llegó',
      category: 'INCIDENCIA',
    });
    const quien = {
      staff: true,
      staffRole: 'ADMIN',
      staffOrganizationId: 'org',
      userId: 'u-admin',
    };
    const bitacora = { action: 'INVENTORY_STAFF_RELEASE', reason: 'El cliente no llegó' };
    expect(releaseHoldsAsStaff.mock.calls).toEqual([
      [['h1'], quien, { bitacora }],
      [['h1', 'h2'], quien, { bitacora: { ...bitacora, category: 'INCIDENCIA' } }],
    ]);
  });

  it('el lote sin apartados o con más de 1000: 400', async () => {
    const { instance, releaseHoldsAsStaff } = controller();
    for (const holdIds of [undefined, [], 'h1', Array.from({ length: 1001 }, (_, i) => `h${i}`)]) {
      await expect(async () =>
        instance.releaseManyAsStaff(admin, { holdIds, reason: 'El cliente no llegó' })
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(releaseHoldsAsStaff).not.toHaveBeenCalled();
  });

  it('el lote de la caja: sin motivo, solo lo de sus turnos abiertos y se anota «Quitado de la venta»', async () => {
    const { instance, releaseHoldsAsStaff } = caja();
    Object.assign(instance, {
      prisma: { posCashierSession: { findMany: jest.fn(async () => [{ id: 'turno-1' }]) } },
    });
    const operator = { userId: 'caja-1', role: 'TAQUILLA' };
    const quien = {
      staff: true,
      staffRole: 'TAQUILLA',
      staffOrganizationId: 'org',
      userId: 'caja-1',
    };
    await instance.releaseHolds(['h1'], 'org', operator);
    await instance.releaseHolds(['h1'], 'org', operator, 'El cliente no llegó');
    expect(releaseHoldsAsStaff.mock.calls).toEqual([
      [
        ['h1'],
        quien,
        {
          organizationId: 'org',
          soloDeLaVenta: { cashierId: 'caja-1', sessionIds: ['turno-1'] },
          bitacora: { action: 'POS_HOLDS_RELEASE', reason: 'Quitado de la venta' },
        },
      ],
      [
        ['h1'],
        quien,
        {
          organizationId: 'org',
          bitacora: { action: 'POS_HOLDS_RELEASE', reason: 'El cliente no llegó' },
        },
      ],
    ]);
  });

  it('la caja con un motivo a medias: 400 y no se toca nada', async () => {
    const { instance, releaseHoldsAsStaff } = caja();
    await expect(
      instance.releaseHolds(['h1'], 'org', { userId: 'caja-1', role: 'TAQUILLA' }, 'corto')
    ).rejects.toMatchObject({ status: 400 });
    expect(releaseHoldsAsStaff).not.toHaveBeenCalled();
  });
});
