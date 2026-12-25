import { PrismaClient } from '@prisma/client';
import { TaquillaPosService } from '../modules/taquilla-pos/taquilla-pos.service';

/**
 * Cerrar el corte con ventas sin red que aún no están registradas (25-12-2026): pide PIN de gerente y motivo, el corte
 * queda marcado con cuántas son y cuánto suman, y administración las ve en «esperan tu decisión» hasta que la venta se
 * registre o alguien la atienda. El cajero no queda atrapado y ninguna venta se pierde.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

const RUN = `pend${Date.now().toString(36)}`;
const PIN = '4321';

suite('Corte con ventas por revisar · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const terminals = await prisma.posTerminal.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.posCashierSession.deleteMany({
        where: { terminalId: { in: terminals.map((t) => t.id) } },
      });
      await prisma.posTerminal.deleteMany({ where: { organizationId: id } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  });

  async function seed() {
    const n = `${RUN}-${++seq}`;
    const org = await prisma.organization.create({
      data: { name: n, slug: n, email: `${n}@pend.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: n,
        slug: n,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const event = await prisma.event.create({
      data: {
        slug: n,
        organizationId: org.id,
        venueId: venue.id,
        title: n,
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const user = await prisma.user.create({
      data: {
        email: `u-${n}@pend.test`,
        organizationId: org.id,
        password: 'x',
        firstName: 'Caja',
        lastName: 'Uno',
      },
    });
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: org.id, name: 'Caja 1', locationName: 'Puerta' },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: `caja-${n}` },
    });
    const caja = new TaquillaPosService(prisma as never, {} as never, {} as never);
    await caja.setManagerPin(org.id, PIN);
    const venta = {
      clientSaleId: `sin-red-${n}`,
      total: 250,
      forma: 'CASH' as const,
      creada: new Date().toISOString(),
      cliente: 'Ana Pérez',
      detalle: '1 boleto · General',
      razon: 'Ya no quedan boletos suficientes en esa zona.',
    };
    /** Cierra el turno con el efectivo contado que se espera (sin diferencia). */
    const cerrar = (pin?: string, motivo?: string, pendientes = [venta]) =>
      caja.endCashierSession(turno.id, turno.cashierId, 0, pin, pendientes, motivo);
    const estado = async () =>
      (await prisma.posCashierSession.findUniqueOrThrow({ where: { id: turno.id } })).status;
    return { org, event, user, terminal, turno, caja, venta, cerrar, estado };
  }

  it('sin PIN de gerente o sin motivo no se cierra: el turno sigue abierto', async () => {
    const s = await seed();
    await expect(s.cerrar(undefined, 'No subió por falla de red')).rejects.toMatchObject({
      status: 403,
      response: { code: 'PIN_REQUERIDO' },
    });
    await expect(s.cerrar(PIN, 'corto')).rejects.toMatchObject({ status: 400 });
    await expect(s.cerrar('0000', 'No subió por falla de red')).rejects.toMatchObject({
      status: 403,
    });
    expect(await s.estado()).toBe('ACTIVE');
    await expect(s.caja.listPendingSales(s.org.id)).resolves.toEqual([]);
  });

  it('con gerente y motivo cierra, queda marcado y administración la ve', async () => {
    const s = await seed();
    const report = await s.cerrar(PIN, 'No subió por falla de red');
    expect(report).toMatchObject({
      pendientes: { cuantas: 1, total: 250, motivo: 'No subió por falla de red' },
    });
    expect(await s.estado()).toBe('CLOSED');
    const [corte] = await s.caja.listZReports(s.org.id);
    expect(corte!.report).toMatchObject({ pendientes: { cuantas: 1, total: 250 } });
    await expect(s.caja.listPendingSales(s.org.id)).resolves.toEqual([
      expect.objectContaining({
        ...s.venta,
        caja: 'Caja 1',
        sessionId: s.turno.id,
        motivoCierre: 'No subió por falla de red',
      }),
    ]);
  });

  it('deja de esperar decisión cuando la venta se registra o alguien la atiende', async () => {
    const s = await seed();
    const otra = { ...s.venta, clientSaleId: `${s.venta.clientSaleId}-2`, total: 100 };
    await s.cerrar(PIN, 'No subió por falla de red', [s.venta, otra]);
    await prisma.order.create({
      data: {
        organizationId: s.org.id,
        eventId: s.event.id,
        publicId: `ORD-${s.venta.clientSaleId}`,
        clientSaleId: s.venta.clientSaleId,
        buyerEmail: 'caja@example.com',
        buyerName: 'Ana',
        userId: s.user.id,
        subtotal: 250,
        fees: 0,
        taxAmount: 0,
        commissionAmount: 0,
        totalAmount: 250,
        status: 'COMPLETED',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const quedan = await s.caja.listPendingSales(s.org.id);
    expect(quedan.map((v) => v.clientSaleId)).toEqual([otra.clientSaleId]);

    await expect(
      s.caja.attendPendingSale(s.org.id, otra.clientSaleId, 'admin-1', 'x')
    ).rejects.toMatchObject({ status: 400 });
    await s.caja.attendPendingSale(
      s.org.id,
      otra.clientSaleId,
      'admin-1',
      'Se devolvió el efectivo'
    );
    await expect(s.caja.listPendingSales(s.org.id)).resolves.toEqual([]);
  });

  it('otra organización no la ve ni la puede atender', async () => {
    const s = await seed();
    const ajena = await seed();
    await s.cerrar(PIN, 'No subió por falla de red');
    await expect(ajena.caja.listPendingSales(ajena.org.id)).resolves.toEqual([]);
    await expect(
      ajena.caja.attendPendingSale(
        ajena.org.id,
        s.venta.clientSaleId,
        'admin-2',
        'No es mía pero la cierro'
      )
    ).rejects.toMatchObject({ status: 404 });
    await expect(s.caja.listPendingSales(s.org.id)).resolves.toHaveLength(1);
  });
});
