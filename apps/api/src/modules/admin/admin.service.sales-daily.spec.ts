import { Reflector } from '@nestjs/core';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

/** 20:30 del 20 de diciembre de 2026 en México (ya es 21 en UTC). */
const NOW = new Date('2026-12-21T02:30:00Z');

function build(rows: unknown[] = []) {
  const queryRaw = jest.fn().mockResolvedValue(rows);
  const service = new AdminService(
    { $queryRaw: queryRaw } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  );
  return { queryRaw, service };
}

/** Valores enlazados a la consulta SQL (todo lo que no es texto fijo): organización, desde, hasta. */
const bound = (queryRaw: jest.Mock, call = 0) => queryRaw.mock.calls[call]!.slice(1) as unknown[];
const sqlText = (queryRaw: jest.Mock, call = 0) =>
  (queryRaw.mock.calls[call]![0] as string[]).join('?');

describe('AdminService.salesByDay · la consulta', () => {
  it('acota por la organización de la petición y por la ventana, con la regla única de venta', async () => {
    const { queryRaw, service } = build();
    await service.salesByDay('orgA', { days: '30' }, NOW);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const values = bound(queryRaw);
    expect(values[0]).toBe('orgA');
    // Estados vendidos: los mismos que `salesReport` (SOLD_ORDERS), como SQL crudo.
    expect(values.map((v) => (v as { sql?: string }).sql)).toContain(
      "'COMPLETED', 'PARTIALLY_REFUNDED'"
    );
    const dates = values.filter((v): v is Date => v instanceof Date);
    // Desde y hasta dos veces: por pago y, si no hay pago, por creación.
    expect(dates.map((d) => d.toISOString())).toEqual([
      '2026-11-21T06:00:00.000Z',
      '2026-12-21T02:30:00.000Z',
      '2026-11-21T06:00:00.000Z',
      '2026-12-21T02:30:00.000Z',
    ]);
    const sql = sqlText(queryRaw);
    expect(sql).toContain('o."organizationId" =');
    expect(sql).toContain("interval '6 hours'");
    expect(sql).toContain('GROUP BY 1');
    // Fecha de venta única: el pago; la creación solo si falta (igual que `soldAtWhere`).
    expect(sql).toMatch(/o\."completedAt" IS NULL\s+AND o\."createdAt"/);
    // Sin depender de la zona de la sesión de Postgres: las fechas se comparan como UTC «sin zona».
    expect(sql).toContain("::timestamptz AT TIME ZONE 'UTC'");
    // Reembolsos: solo los COMPLETED de esas mismas órdenes.
    expect(sql).toContain('rf."status" = \'COMPLETED\'');
  });

  it('dos organizaciones nunca comparten consulta: cada una enlaza la suya y la petición no puede cambiarla', async () => {
    const a = build();
    const b = build();
    await a.service.salesByDay('orgA', { days: '7' }, NOW);
    await b.service.salesByDay('orgB', { days: '7' }, NOW);
    expect(bound(a.queryRaw)[0]).toBe('orgA');
    expect(bound(b.queryRaw)[0]).toBe('orgB');
    // La firma solo toma días/desde/hasta: un `organizationId` en la consulta no entra.
    const { queryRaw, service } = build();
    await service.salesByDay(
      'orgA',
      { days: '7', organizationId: 'orgB' } as unknown as { days: string },
      NOW
    );
    expect(bound(queryRaw)).not.toContain('orgB');
  });

  it('devuelve la serie completa con ceros y las cifras que llegan de Postgres', async () => {
    const { service } = build([
      {
        day: '2026-12-20',
        orders: 2,
        gross_cents: BigInt(334_800),
        commission_cents: BigInt(16_740),
        refund_cents: BigInt(0),
      },
    ]);
    const report = await service.salesByDay('orgA', { days: '7' }, NOW);
    expect(report.series).toHaveLength(7);
    expect(report.series[6]).toEqual({
      date: '2026-12-20',
      orders: 2,
      amount: '3348.00',
      net: '3180.60',
    });
    expect(report.series.slice(0, 6).every((p) => p.amount === '0.00' && p.orders === 0)).toBe(
      true
    );
    expect(report.totals.amount).toBe('3348.00');
  });

  it('sin organización (SUPER_ADMIN sin elegir una) es 400: no devuelve ceros como si no hubiera venta', async () => {
    const { queryRaw, service } = build();
    await expect(
      service.salesByDay(undefined as unknown as string, { days: '30' }, NOW)
    ).rejects.toThrow('Elige una organización');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('una ventana inválida es 400 y no llega a la base', async () => {
    const { queryRaw, service } = build();
    await expect(service.salesByDay('orgA', { days: '45' }, NOW)).rejects.toThrow(
      '`days` solo puede ser 7, 30 o 90.'
    );
    await expect(
      service.salesByDay('orgA', { from: '2020-01-01', to: '2026-12-01' }, NOW)
    ).rejects.toThrow('no puede pasar de');
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('AdminController.salesDaily · permisos y organización', () => {
  const reflector = new Reflector();
  const proto = AdminController.prototype as unknown as Record<string, () => unknown>;
  const rolesOf = (method: string) => reflector.get<string[]>(ROLES_KEY, proto[method]!) ?? [];

  it('lo ven los mismos roles que el corte de venta por canal, y ningún otro', () => {
    expect([...rolesOf('salesDaily')].sort()).toEqual([
      'ADMIN',
      'FINANCE',
      'PROMOTER',
      'SUPER_ADMIN',
      'VENUE_MANAGER',
    ]);
    expect([...rolesOf('salesDaily')].sort()).toEqual([...rolesOf('sales')].sort());
    for (const role of ['TAQUILLA', 'TAQUILLA_SUPERVISOR', 'SCANNER']) {
      expect(rolesOf('salesDaily')).not.toContain(role);
    }
  });

  it('Finanzas lee liquidaciones, pero no las procesa ni las completa', () => {
    expect(rolesOf('payouts')).toContain('FINANCE');
    expect(rolesOf('payouts')).not.toContain('VENUE_MANAGER');
    for (const m of ['processPayout', 'completePayout'])
      expect([...rolesOf(m)].sort()).toEqual(['ADMIN', 'SUPER_ADMIN']);
  });

  it.each(['FINANCE', 'VENUE_MANAGER'])('%s no lee otra organización, ni sin tener una', (role) => {
    const entra = (organizationId: string | null, query: Record<string, string>) => {
      const req = { user: { role, organizationId }, query, params: {}, body: {} };
      const context = { switchToHttp: () => ({ getRequest: () => req }) } as never;
      return { ok: new OrgAccessGuard().canActivate(context), req };
    };
    expect(Reflect.getMetadata('__guards__', AdminController)).toContain(OrgAccessGuard);
    expect(() => entra('orgA', { organizationId: 'orgB' })).toThrow('Organization access denied');
    expect(() => entra(null, {})).toThrow('Organization access denied');
    expect(entra('orgA', {}).req).toMatchObject({ scopedOrganizationId: 'orgA' });
  });

  it('usa la organización que resolvió el guard, no la del token ni una de la consulta', async () => {
    const salesByDay = jest.fn().mockResolvedValue({ series: [] });
    const controller = new AdminController({ salesByDay } as never, {} as never, {} as never);
    await controller.salesDaily(
      { user: { organizationId: 'orgDelToken' }, scopedOrganizationId: 'orgDelGuard' } as never,
      '30'
    );
    expect(salesByDay).toHaveBeenCalledWith('orgDelGuard', {
      days: '30',
      from: undefined,
      to: undefined,
    });
    await controller.salesDaily({ user: { organizationId: 'orgDelToken' } } as never, '7');
    expect(salesByDay).toHaveBeenLastCalledWith('orgDelToken', {
      days: '7',
      from: undefined,
      to: undefined,
    });
  });
});
