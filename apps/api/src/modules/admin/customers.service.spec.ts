import { BadRequestException } from '@nestjs/common';
import { CustomersService } from './customers.service';

/** 21 de diciembre de 2026, 06:00 en México. */
const NOW = new Date('2026-12-21T12:00:00Z');
const day = (d: number) => new Date(NOW.getTime() - d * 24 * 60 * 60 * 1000);

const agg = (
  email: string,
  orders: number,
  spend: number,
  idle: number,
  extra: Record<string, unknown> = {}
) => ({
  email,
  name: email.split('@')[0],
  phone: null,
  orders,
  spend_cents: BigInt(spend * 100),
  first_at: day(idle + 200),
  last_at: day(idle),
  channels: ['WEB'],
  ...extra,
});

function build(
  rows: unknown[],
  win = { orders: 84, cents: 1212599248n, anon_orders: 21, identified_cents: 1200000000n }
) {
  const queryRaw = jest.fn().mockResolvedValueOnce(rows).mockResolvedValue([win]);
  const count = jest.fn().mockResolvedValue(58);
  const service = new CustomersService({
    $queryRaw: queryRaw,
    waitlistEntry: { count },
  } as never);
  return { queryRaw, count, service };
}

const base = [
  agg('vip@x.mx', 9, 9000, 2),
  agg('rec@x.mx', 3, 300, 10),
  agg('nuevo@x.mx', 1, 100, 5),
  agg('3a6@x.mx', 3, 600, 120),
  agg('3a6b@x.mx', 2, 200, 100),
  agg('inactivo@x.mx', 1, 50, 300),
];

describe('CustomersService.overview', () => {
  it('pide una organización: sin ella 400, no clientes de nadie', async () => {
    const { service } = build([]);
    await expect(service.overview('', '30', NOW)).rejects.toThrow(BadRequestException);
  });

  it('cuenta segmentos, riesgo y activos con las reglas únicas', async () => {
    const { service, count } = build(base);
    const out = await service.overview('orgA', '30', NOW);
    expect(out.totals.customers).toBe(6);
    expect(out.totals.active).toBe(3); // compraron en los últimos 30 días
    expect(out.totals.repeatRate).toBe(66.7); // 2 de 3 activos ya habían comprado antes
    expect(out.totals.atRisk).toBe(2);
    expect(out.totals.frequent).toBe(3);
    expect(Object.fromEntries(out.segments.map((s) => [s.key, s.count]))).toEqual({
      vip: 1,
      repeat: 1,
      new: 1,
      lapsing: 2,
      inactive: 1,
    });
    expect(out.atRisk.map((c) => c.email)).toEqual(['3a6@x.mx', '3a6b@x.mx']);
    expect(out.atRisk[0]!.risk).toBe('high');
    expect(out.topBuyers[0]!.email).toBe('vip@x.mx');
    expect(out.waitlist).toBe(58);
    expect(count).toHaveBeenCalledWith({
      where: { status: 'PENDING', event: { organizationId: 'orgA' } },
    });
  });

  it('las órdenes y el gasto de la ventana son TODA la venta (cuadran con Reportes), también la de mostrador', async () => {
    const { service } = build(base);
    const out = await service.overview('orgA', '30', NOW);
    expect(out.totals.orders).toBe(84);
    expect(out.totals.spend).toBe(12125992.48);
    expect(out.totals.anonymousOrders).toBe(21);
  });

  it('acota la consulta por organización', async () => {
    const { queryRaw, service } = build(base);
    await service.overview('orgA', '90', NOW);
    for (const call of queryRaw.mock.calls) {
      expect((call.slice(1) as unknown[]).includes('orgA')).toBe(true);
    }
  });
});

describe('CustomersService.list', () => {
  it('filtra por segmento, busca por nombre o correo y pagina', async () => {
    const { service } = build(base);
    const lapsing = await service.list('orgA', { segment: 'lapsing' }, NOW);
    expect(lapsing.total).toBe(2);
    const buscado = await service.list('orgA', { search: ' VIP@' }, NOW);
    expect(buscado.data.map((c) => c.email)).toEqual(['vip@x.mx']);
    const pagina = await service.list('orgA', { limit: '2', page: '2' }, NOW);
    expect(pagina.data).toHaveLength(2);
    expect(pagina.hasMore).toBe(true);
    expect(pagina.total).toBe(6);
  });

  it('un segmento inventado es 400', async () => {
    const { service } = build(base);
    await expect(service.list('orgA', { segment: 'oro' }, NOW)).rejects.toThrow(
      BadRequestException
    );
  });

  it('no manda el gasto en centavos ni datos de otra cosa', async () => {
    const { service } = build(base);
    const out = await service.list('orgA', {}, NOW);
    expect(Object.keys(out.data[0]!).sort()).toEqual(
      [
        'channels',
        'email',
        'firstAt',
        'lastAt',
        'name',
        'orders',
        'phone',
        'risk',
        'segment',
        'spend',
      ].sort()
    );
  });
});
