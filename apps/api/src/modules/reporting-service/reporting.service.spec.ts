import { ReportingService } from './reporting.service';

/**
 * Regla única de ventas (20-12-2026) y CSV que abre bien en Excel en México.
 * Venta = COMPLETED o PARTIALLY_REFUNDED; reembolsos = los de esas mismas órdenes.
 */
const SOLD = { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] };
const NOW = new Date('2026-12-21T02:30:15Z'); // 20:30 del 20 de diciembre en México

function order(over: Record<string, unknown> = {}) {
  return {
    publicId: 'ORD-AAAA',
    status: 'COMPLETED',
    channel: 'WEB',
    totalAmount: '1000',
    commissionAmount: '0',
    currency: 'MXN',
    createdAt: NOW,
    buyerEmail: 'ana@example.com',
    event: { title: 'Concierto' },
    items: [{ quantity: 2 }],
    refunds: [],
    ...over,
  };
}

function build(orders: unknown[] = [], commissionRate = 0) {
  const prisma = {
    order: {
      findMany: jest.fn().mockResolvedValue(orders),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    organization: { findUnique: jest.fn().mockResolvedValue({ commissionRate }) },
    ticket: { count: jest.fn().mockResolvedValue(0) },
    event: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  return { prisma, service: new ReportingService(prisma as never) };
}

describe('ReportingService · regla única de ventas', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('el tablero en vivo cuenta las órdenes vendidas (también las de reembolso parcial)', async () => {
    const { prisma, service } = build();
    await service.getRealtimeDashboard('org');
    for (const call of prisma.order.findMany.mock.calls) {
      expect(call[0].where.status).toEqual(SOLD);
    }
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  // NOW = sábado 19 de diciembre, 20:30 en México (ya es domingo 20 en UTC).
  const MX = (iso: string) => new Date(`${iso}T06:00:00.000Z`);

  it('«hoy» empieza a las 00:00 de México y la venta cae el día de su pago (la creación solo si falta)', async () => {
    const { prisma, service } = build();
    await service.getRealtimeDashboard('org');
    const today = prisma.order.findMany.mock.calls[0][0].where;
    expect(today.OR).toEqual([
      { completedAt: { gte: MX('2026-12-20'), lt: MX('2026-12-21') } },
      { completedAt: null, createdAt: { gte: MX('2026-12-20'), lt: MX('2026-12-21') } },
    ]);
    expect(today.createdAt).toBeUndefined();
  });

  it('esta semana y la anterior son ventanas iguales de 7 días de México, una pegada a la otra', async () => {
    const { prisma, service } = build();
    await service.getRealtimeDashboard('org');
    const windowOf = (call: number) => {
      const where = prisma.order.findMany.mock.calls[call][0].where;
      return where.OR[0].completedAt as { gte: Date; lt: Date };
    };
    const week = windowOf(1);
    const previous = windowOf(2);
    const DAY = 24 * 60 * 60 * 1000;
    // Esta semana: los últimos 7 días de México, contando hoy; la anterior, los 7 de antes.
    expect(week.gte).toEqual(MX('2026-12-14'));
    expect(week.lt).toEqual(MX('2026-12-21'));
    expect(previous.gte).toEqual(MX('2026-12-07'));
    expect(previous.lt).toEqual(week.gte);
    expect(week.lt.getTime() - week.gte.getTime()).toBe(7 * DAY);
    expect(previous.lt.getTime() - previous.gte.getTime()).toBe(7 * DAY);
    // El desglose por canal usa la misma ventana que «esta semana».
    expect(prisma.order.groupBy.mock.calls[0][0].where.OR[0].completedAt).toEqual(week);
  });

  it('la liquidación del reporte corta día, semana (domingo) y mes en hora de México', async () => {
    const cases = [
      ['DAILY', '2026-12-20', '2026-12-21'],
      ['WEEKLY', '2026-12-20', '2026-12-27'],
      ['MONTHLY', '2026-12-01', '2027-01-01'],
    ] as const;
    for (const [period, from, to] of cases) {
      const { prisma, service } = build();
      await service.generateSettlementReport('org', period);
      const where = prisma.order.findMany.mock.calls[0][0].where;
      expect(where.OR[0].completedAt).toEqual({ gte: MX(from), lt: MX(to) });
      expect(where.createdAt).toBeUndefined();
    }
  });

  it('el pronóstico recorre días de México', async () => {
    const { prisma, service } = build();
    const result = await service.generateRevenueForecast('org', 2);
    expect(result.forecast.map((f) => f.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(prisma.order.findMany.mock.calls[0][0].where.OR[0].completedAt.gte).toEqual(
      MX('2026-12-20')
    );
  });

  it('canales, clientes y pronóstico cuentan las órdenes vendidas', async () => {
    const { prisma, service } = build([]);
    prisma.order.groupBy.mockResolvedValue([]);
    await service.getChannelPerformance('org');
    await service.getCustomerAnalytics('org');
    await service.generateRevenueForecast('org', 1);
    for (const call of prisma.order.findMany.mock.calls) {
      expect(call[0].where.status).toEqual(SOLD);
    }
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  it('la liquidación resta comisión guardada y reembolsos de las mismas órdenes', async () => {
    const { prisma, service } = build([
      order({ totalAmount: '1740.96', commissionAmount: '0', refunds: [{ amount: '500' }] }),
      order({ totalAmount: '1000', commissionAmount: '150' }),
    ]);

    const report = await service.generateSettlementReport('org', 'MONTHLY');

    expect(prisma.order.findMany.mock.calls[0][0].where.status).toEqual(SOLD);
    expect(report.summary).toMatchObject({
      grossRevenue: 2740.96,
      commission: 150,
      refunds: 500,
      netRevenue: 2090.96,
      totalOrders: 2,
    });
  });
});

describe('ReportingService.generateSettlementReport · comisión guardada', () => {
  it('manda lo guardado en cada orden, también el 0: la tasa de hoy de la organización no entra', async () => {
    jest.useFakeTimers().setSystemTime(NOW);
    const { service } = build([order({ totalAmount: '1000', commissionAmount: '0' })], 0.2);
    const report = await service.generateSettlementReport('org', 'MONTHLY');
    jest.useRealTimers();
    expect(report.summary).toMatchObject({ grossRevenue: 1000, commission: 0, netRevenue: 1000 });
  });
});

describe('ReportingService.exportSalesCsv', () => {
  it('pide las órdenes vendidas con sus reembolsos', async () => {
    const { prisma, service } = build();
    await service.exportSalesCsv('org');
    const args = prisma.order.findMany.mock.calls[0][0];
    expect(args.where.status).toEqual(SOLD);
    expect(args.include.refunds).toEqual({
      where: { status: 'COMPLETED' },
      select: { amount: true },
    });
  });

  it('abre bien en Excel: BOM, encabezados en español y hora de México', async () => {
    const { service } = build([
      order({
        publicId: 'ORD-1',
        channel: 'TAQUILLA',
        status: 'PARTIALLY_REFUNDED',
        totalAmount: '1740.96',
        refunds: [{ amount: '500' }],
        event: { title: 'Rock, "en vivo"' },
        buyerEmail: '=HIPERVINCULO("http://x")',
      }),
    ]);

    const { csv, filename } = await service.exportSalesCsv('org');

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [header, row] = csv.slice(1).split('\r\n');
    expect(header).toBe(
      'Orden,Evento,Canal,Estado,Total,Reembolsado,Moneda,Fecha y hora (México),Correo del comprador'
    );
    expect(row).toBe(
      `ORD-1,"Rock, ""en vivo""",Taquilla,Reembolso parcial,1740.96,500,MXN,2026-12-20 20:30:15,"'=HIPERVINCULO(""http://x"")"`
    );
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(filename).toMatch(/^ventas-org-\d+\.csv$/);
  });

  it('nada depende de los encabezados viejos en inglés', async () => {
    const { service } = build([order()]);
    const { csv } = await service.exportSalesCsv('org');
    expect(csv).not.toMatch(/publicId|buyerEmail|createdAt/);
  });

  it('sin órdenes entrega solo los encabezados', async () => {
    const { service } = build([]);
    const { csv } = await service.exportSalesCsv('org');
    expect(csv.slice(1).trimEnd().split('\r\n')).toHaveLength(1);
  });
});

describe('ReportingService.exportSalesCsv · lotes y aviso de corte', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** Una base con `total` órdenes que respeta `take`, `cursor` y `skip`, como Prisma. */
  function pagedBuild(total: number) {
    const rows = Array.from({ length: total }, (_, i) => ({
      ...order({ publicId: `ORD-${i}` }),
      id: `id-${i}`,
    }));
    const { prisma, service } = build();
    prisma.order.findMany.mockImplementation(
      async ({ take, cursor, skip }: { take: number; cursor?: { id: string }; skip?: number }) => {
        const from = cursor ? rows.findIndex((r) => r.id === cursor.id) + (skip ?? 0) : 0;
        return rows.slice(from, from + take);
      }
    );
    return { prisma, service };
  }

  const dataRows = (csv: string) => csv.slice(1).trimEnd().split('\r\n').length - 1;

  it('exporta todas las órdenes por lotes, no solo las primeras 5,000', async () => {
    const { prisma, service } = pagedBuild(5200);
    const { csv } = await service.exportSalesCsv('org');
    expect(dataRows(csv)).toBe(5200);
    expect(prisma.order.findMany.mock.calls.length).toBeGreaterThan(1);
    expect(csv).not.toMatch(/Aviso/);
  });

  it('si llega al tope lo dice en el propio archivo en vez de cortar sin avisar', async () => {
    const { service } = pagedBuild(30);
    const { csv } = await service.exportSalesCsv('org', undefined, undefined, 20);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + 20 + 1);
    expect(lines[lines.length - 1]).toMatch(/^"?Aviso: .*20 filas/);
  });

  it('ordena por la fecha de venta y por id, y cuenta el periodo por esa misma fecha', async () => {
    const { prisma, service } = pagedBuild(2);
    await service.exportSalesCsv(
      'org',
      new Date('2026-12-01T06:00:00Z'),
      new Date('2026-12-31T05:59:59Z')
    );
    const args = prisma.order.findMany.mock.calls[0][0];
    expect(args.orderBy).toEqual([
      { completedAt: { sort: 'desc', nulls: 'last' } },
      { id: 'desc' },
    ]);
    expect(args.where.OR).toHaveLength(2);
    expect(args.where.createdAt).toBeUndefined();
  });
});
