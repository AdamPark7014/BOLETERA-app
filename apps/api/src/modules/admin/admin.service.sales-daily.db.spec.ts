import { PrismaClient } from '@prisma/client';
import { AdminService } from './admin.service';

/**
 * Venta por día contra Postgres de verdad (21-12-2026). El SQL (corte del día de México, fecha de pago, reembolsos
 * COMPLETED, aislamiento entre organizaciones) solo se puede probar con una base: los mocks no ven el `GROUP BY`.
 *
 * Solo corre si `SALES_DAILY_DB_URL` apunta a una base DESECHABLE (el nombre debe terminar en `_test`) con el esquema
 * aplicado (`prisma db push`); en la corrida normal se salta. Siembra dos organizaciones con prefijo propio y las borra.
 *
 *   SALES_DAILY_DB_URL=postgresql://postgres@127.0.0.1:55731/boletera_test pnpm --filter @boletera/api test sales-daily.db
 */
const url = process.env.SALES_DAILY_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

/** 23:00 del 20 de diciembre de 2026 en México (ya es 21 en UTC). */
const NOW = new Date('2026-12-21T05:00:00.000Z');
const TAG = 'vdd';

/** Zona de la sesión de Postgres: el corte de venta no puede depender de ella (México, UTC y una al otro lado). */
const SESSION_ZONES = ['America/Mexico_City', 'UTC', 'Asia/Tokyo'];

suite.each(SESSION_ZONES)('AdminService.salesByDay · contra Postgres, sesión en %s', (zone) => {
  let prisma: PrismaClient;
  let service: AdminService;
  const orgs: string[] = [];
  let seq = 0;

  async function seedOrg(slug: string) {
    const org = await prisma.organization.create({
      data: {
        name: `${TAG} ${slug}`,
        slug: `${TAG}-${slug}`,
        email: `${slug}@${TAG}.test`,
        country: 'MX',
      },
    });
    orgs.push(org.id);
    const user = await prisma.user.create({
      data: {
        email: `${slug}@${TAG}.test`,
        firstName: 'Prueba',
        lastName: slug,
        organizationId: org.id,
      },
    });
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: `${TAG} sede ${slug}`,
        slug: `${TAG}-sede-${slug}`,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    const event = await prisma.event.create({
      data: {
        slug: `${TAG}-ev-${slug}`,
        organizationId: org.id,
        venueId: venue.id,
        title: `${TAG} evento ${slug}`,
        startsAt: new Date('2027-03-01T03:00:00Z'),
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    return { org, user, event };
  }

  type Seed = Awaited<ReturnType<typeof seedOrg>>;

  async function order(
    s: Seed,
    o: {
      status?:
        | 'COMPLETED'
        | 'PARTIALLY_REFUNDED'
        | 'REFUNDED'
        | 'CANCELLED'
        | 'PENDING'
        | 'FAILED'
        | 'PENDING_REFUND';
      total: string;
      commission?: string;
      completedAt?: string | null;
      createdAt?: string;
      channel?: 'WEB' | 'TAQUILLA' | 'RESALE';
      refunds?: { amount: string; status: 'COMPLETED' | 'PENDING' | 'FAILED' }[];
    }
  ) {
    seq += 1;
    return prisma.order.create({
      data: {
        publicId: `${TAG}-${s.org.slug}-${seq}`,
        organizationId: s.org.id,
        eventId: s.event.id,
        userId: s.user.id,
        status: o.status ?? 'COMPLETED',
        buyerEmail: 'comprador@correo.test',
        buyerName: 'Comprador',
        subtotal: o.total,
        fees: '0',
        taxAmount: '0',
        totalAmount: o.total,
        commissionAmount: o.commission ?? '0',
        channel: o.channel ?? 'WEB',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
        createdAt: new Date(o.createdAt ?? o.completedAt ?? '2026-12-18T12:00:00.000Z'),
        completedAt:
          o.completedAt === null ? null : new Date(o.completedAt ?? '2026-12-18T12:00:00.000Z'),
        refunds: o.refunds
          ? {
              create: o.refunds.map((r) => ({
                amount: r.amount,
                status: r.status,
                requestedBy: 'prueba',
                reason: 'CUSTOMER_REQUEST',
              })),
            }
          : undefined,
      },
    });
  }

  beforeAll(async () => {
    const admin = new PrismaClient({ datasources: { db: { url: url! } } });
    const dbName = new URL(url!).pathname.slice(1);
    await admin.$executeRawUnsafe(`ALTER DATABASE "${dbName}" SET timezone TO '${zone}'`);
    await admin.$disconnect();
    // Conexiones nuevas: toman la zona recién fijada.
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    const [{ TimeZone }] = await prisma.$queryRaw<{ TimeZone: string }[]>`SHOW TIME ZONE`;
    expect(TimeZone).toBe(zone);
    service = new AdminService(prisma as never, {} as never, {} as never, {} as never, {} as never);
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      await prisma.refund.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  });

  it('corta el día a las 00:00 de México, usa la fecha de pago y suma lo mismo que el corte por canal', async () => {
    const a = await seedOrg(`a-${zone.replace(/\W/g, '')}`);
    const b = await seedOrg(`b-${zone.replace(/\W/g, '')}`);

    // Medianoche: el último milisegundo del 19 y el primero del 20 (hora de México).
    await order(a, { total: '100.10', completedAt: '2026-12-20T05:59:59.999Z' }); // 19 dic
    await order(a, { total: '200.20', completedAt: '2026-12-20T06:00:00.000Z' }); // 20 dic
    // Primer milisegundo de la ventana de 7 días (14 dic 00:00) y el anterior, que no entra.
    await order(a, { total: '11.00', completedAt: '2026-12-14T06:00:00.000Z' }); // 14 dic
    await order(a, { total: '999.00', completedAt: '2026-12-14T05:59:59.999Z' }); // 13 dic: fuera
    // Después de «ahora»: fuera.
    await order(a, { total: '888.00', completedAt: '2026-12-21T05:00:00.001Z' });
    // Fecha de pago manda: creada el 10, pagada el 18.
    await order(a, {
      total: '300.00',
      createdAt: '2026-12-10T12:00:00.000Z',
      completedAt: '2026-12-18T10:00:00.000Z',
    });
    // Sin pago registrado: cuenta por la fecha de creación.
    await order(a, { total: '50.55', createdAt: '2026-12-18T15:00:00.000Z', completedAt: null });
    // Pagada el 20 en la noche de México, creada el 19.
    await order(a, {
      total: '70.00',
      commission: '3.50',
      createdAt: '2026-12-19T10:00:00.000Z',
      completedAt: '2026-12-21T04:00:00.000Z',
      channel: 'TAQUILLA',
    });
    // Reembolso parcial: cuenta completa en venta; el neto resta SOLO el reembolso COMPLETED.
    await order(a, {
      status: 'PARTIALLY_REFUNDED',
      total: '1740.96',
      commission: '87.05',
      completedAt: '2026-12-19T18:00:00.000Z',
      // Dos reembolsos COMPLETED de la misma orden (300 + 200): si el JOIN duplicara filas, restaría de más.
      refunds: [
        { amount: '300.00', status: 'COMPLETED' },
        { amount: '200.00', status: 'COMPLETED' },
        { amount: '300.00', status: 'PENDING' },
        { amount: '100.00', status: 'FAILED' },
      ],
    });
    // Venta vieja con reembolso reciente: no es de este periodo, no cuenta ni resta.
    await order(a, {
      status: 'PARTIALLY_REFUNDED',
      total: '400.00',
      completedAt: '2026-11-01T18:00:00.000Z',
      refunds: [{ amount: '400.00', status: 'COMPLETED' }],
    });
    // Lo que no es venta.
    for (const status of [
      'REFUNDED',
      'CANCELLED',
      'PENDING',
      'FAILED',
      'PENDING_REFUND',
    ] as const) {
      await order(a, { status, total: '5000.00', completedAt: '2026-12-19T18:00:00.000Z' });
    }
    // Otra organización, misma ventana: nunca aparece en la de A.
    await order(b, { total: '123456.78', completedAt: '2026-12-19T18:00:00.000Z' });
    await order(b, { total: '1.00', completedAt: '2026-12-20T06:00:00.000Z' });

    const report = await service.salesByDay(a.org.id, { days: '7' }, NOW);
    const by = Object.fromEntries(report.series.map((p) => [p.date, p]));
    expect(report.from).toBe('2026-12-14');
    expect(report.to).toBe('2026-12-20');
    expect(report.series).toHaveLength(7);

    expect(by['2026-12-14']).toMatchObject({ orders: 1, amount: '11.00' });
    expect(by['2026-12-15']).toMatchObject({ orders: 0, amount: '0.00', net: '0.00' });
    expect(by['2026-12-18']).toMatchObject({ orders: 2, amount: '350.55' });
    expect(by['2026-12-19']).toMatchObject({ orders: 2, amount: '1841.06' });
    expect(by['2026-12-20']).toMatchObject({ orders: 2, amount: '270.20' });
    // 100.10 + 1740.96 − 87.05 − 500.00 = 1254.01 (el pendiente y el fallido no restan).
    expect(by['2026-12-19']!.net).toBe('1254.01');
    // 200.20 + 70.00 − 3.50
    expect(by['2026-12-20']!.net).toBe('266.70');
    expect(report.totals).toEqual({
      orders: 7,
      amount: '2472.81',
      commission: '90.55',
      refunds: '500.00',
      net: '1882.26',
    });

    // El total de los días ES el total del corte por canal de la misma ventana (mismo from/to).
    const byChannel = await service.salesReport(
      a.org.id,
      '2026-12-14T06:00:00.000Z',
      NOW.toISOString()
    );
    const channelTotal = byChannel.reduce(
      (s, r) => s + Math.round(Number(r._sum.totalAmount ?? 0) * 100),
      0
    );
    const channelOrders = byChannel.reduce((s, r) => s + Number(r._count), 0);
    expect(report.totals.amount).toBe((channelTotal / 100).toFixed(2));
    expect(report.totals.orders).toBe(channelOrders);
    const sameRange = await service.salesByDay(
      a.org.id,
      { from: '2026-12-14T06:00:00.000Z', to: NOW.toISOString() },
      NOW
    );
    expect(sameRange.totals).toEqual(report.totals);

    // Aislamiento: B ve lo suyo y nada de A.
    const reportB = await service.salesByDay(b.org.id, { days: '7' }, NOW);
    expect(reportB.totals.amount).toBe('123457.78');
    expect(reportB.totals.orders).toBe(2);
    expect(reportB.series.find((p) => p.date === '2026-12-20')).toMatchObject({
      orders: 1,
      amount: '1.00',
    });

    // Una organización sin ventas: todo en cero, la serie completa.
    const c = await seedOrg(`c-${zone.replace(/\W/g, '')}`);
    const empty = await service.salesByDay(c.org.id, { days: '90' }, NOW);
    expect(empty.series).toHaveLength(90);
    expect(empty.totals).toEqual({
      orders: 0,
      amount: '0.00',
      commission: '0.00',
      refunds: '0.00',
      net: '0.00',
    });
  });
});
