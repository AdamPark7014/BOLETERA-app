import { buildQrPayload } from '@boletera/crypto';
import { PrismaClient } from '@prisma/client';
import { AccessService } from '../modules/access/access.service';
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

process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);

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
      const deLaOrg = { event: { organizationId: id } };
      await prisma.ticketScan.deleteMany({ where: { ticket: deLaOrg } });
      await prisma.ticket.deleteMany({ where: deLaOrg });
      await prisma.refund.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.offer.deleteMany({ where: deLaOrg });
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

  /** Una orden de caja cobrada en efectivo, hecha en el turno que se diga. */
  async function orden(
    s: Awaited<ReturnType<typeof seed>>,
    clientSaleId: string,
    sessionId: string,
    total = 250
  ) {
    await prisma.order.create({
      data: {
        organizationId: s.org.id,
        eventId: s.event.id,
        publicId: `ORD-${clientSaleId}`,
        clientSaleId,
        channel: 'TAQUILLA',
        paymentMethod: 'CASH',
        cashierId: s.turno.cashierId,
        posOps: { sessionId },
        buyerEmail: 'caja@example.com',
        buyerName: 'Ana',
        userId: s.user.id,
        subtotal: total,
        fees: 0,
        taxAmount: 0,
        commissionAmount: 0,
        totalAmount: total,
        status: 'COMPLETED',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
  }
  const subir = (s: Awaited<ReturnType<typeof seed>>) =>
    s.caja.syncOfflineTransactions(
      s.terminal.id,
      [
        {
          sessionId: s.turno.id,
          clientSaleId: s.venta.clientSaleId,
          checkoutData: { eventId: s.event.id, offerId: 'of', quantity: 1, paymentMethod: 'CASH' },
        },
      ] as never,
      s.org.id
    );
  const YA_RESUELTA = {
    synced: 0,
    failed: 1,
    failures: [expect.objectContaining({ code: 'SALE_ALREADY_RESOLVED' })],
  };

  it('lo que administración ya atendió no se registra aunque la caja lo vuelva a mandar', async () => {
    const s = await seed();
    await s.cerrar(PIN, 'No subió por falla de red');
    await s.caja.attendPendingSale(s.org.id, s.venta.clientSaleId, 'admin-1', 'Se devolvió todo');
    await expect(subir(s)).resolves.toMatchObject(YA_RESUELTA);
    expect(await prisma.order.count({ where: { organizationId: s.org.id } })).toBe(0);
  });

  it('resolver en la caja pide PIN y motivo, queda anotado y la venta ya no se puede registrar', async () => {
    const s = await seed();
    const resolver = (managerPin?: string, motivo?: string) =>
      s.caja.resolvePendingSale(
        {
          terminalId: s.terminal.id,
          sessionId: s.turno.id,
          clientSaleId: s.venta.clientSaleId,
          total: s.venta.total,
          forma: 'CASH',
          managerPin,
          motivo,
        },
        s.org.id,
        s.turno.cashierId
      );
    await expect(resolver(undefined, 'Se devolvió el efectivo')).rejects.toMatchObject({
      status: 403,
    });
    await expect(resolver(PIN, 'no')).rejects.toMatchObject({ status: 400 });
    await expect(resolver(PIN, 'Se devolvió el efectivo')).resolves.toEqual({ ok: true });
    await expect(resolver(PIN, 'Se devolvió el efectivo')).resolves.toEqual({ ok: true });
    expect(
      await prisma.auditEvent.findMany({
        where: { organizationId: s.org.id, action: 'POS_PENDING_SALE_ATTENDED' },
        select: { userId: true, entityId: true },
      })
    ).toEqual([{ userId: s.turno.cashierId, entityId: s.venta.clientSaleId }]);
    await expect(subir(s)).resolves.toMatchObject(YA_RESUELTA);

    await s.cerrar(undefined, undefined, []);
    const [corte] = await s.caja.listZReports(s.org.id);
    expect(corte).toMatchObject({ resueltas: { cuantas: 1, total: 250 } });
  });

  it('si el servidor sí tiene la venta no deja devolver el dinero', async () => {
    const s = await seed();
    await orden(s, s.venta.clientSaleId, s.turno.id);
    await expect(
      s.caja.resolvePendingSale(
        {
          terminalId: s.terminal.id,
          clientSaleId: s.venta.clientSaleId,
          managerPin: PIN,
          motivo: 'Se devolvió el efectivo',
        },
        s.org.id,
        s.turno.cashierId
      )
    ).rejects.toMatchObject({ status: 409, response: { code: 'SALE_REGISTERED' } });
  });

  it('la venta de un turno cerrado que sube después no infla el turno nuevo y queda en su corte', async () => {
    const s = await seed();
    await s.cerrar(PIN, 'No subió por falla de red');
    const nuevo = await prisma.posCashierSession.create({
      data: {
        terminalId: s.terminal.id,
        cashierId: s.turno.cashierId,
        startedAt: new Date(Date.now() - 1000),
      },
    });
    await orden(s, s.venta.clientSaleId, s.turno.id);
    await orden(s, `${s.venta.clientSaleId}-hoy`, nuevo.id, 100);
    await expect(s.caja.getSessionSummary(nuevo.id)).resolves.toMatchObject({
      totalTransactions: 1,
      cashSales: 100,
    });
    const [corte] = await s.caja.listZReports(s.org.id);
    expect(corte).toMatchObject({
      sessionId: s.turno.id,
      registradasDespues: { cuantas: 1, efectivo: 250 },
    });
    // El corte archivado no lleva a quién se le vendió: lo lee cualquier cajero.
    expect((corte!.report as { pendientes: object }).pendientes).not.toHaveProperty('ventas');
  });

  it('una venta que subió tarde no se anula ni se cambia desde el turno nuevo', async () => {
    const s = await seed();
    await s.cerrar(PIN, 'No subió por falla de red');
    const nuevo = await prisma.posCashierSession.create({
      data: {
        terminalId: s.terminal.id,
        cashierId: s.turno.cashierId,
        startedAt: new Date(Date.now() - 1000),
      },
    });
    await orden(s, s.venta.clientSaleId, s.turno.id);
    await orden(s, `${s.venta.clientSaleId}-hoy`, nuevo.id, 100);
    const de = (clientSaleId: string) =>
      prisma.order.findFirstOrThrow({
        where: { organizationId: s.org.id, clientSaleId },
        select: { id: true, status: true },
      });
    const tarde = await de(s.venta.clientSaleId);
    const pedido = {
      orderId: tarde.id,
      sessionId: nuevo.id,
      cashierId: s.turno.cashierId,
      managerPin: PIN,
    };
    // Su dinero entró en el turno anterior: devolverlo del cajón de hoy lo dejaría corto.
    await expect(s.caja.voidOrder(pedido)).rejects.toMatchObject({ status: 400 });
    await expect(
      s.caja.exchange({ ...pedido, terminalId: s.terminal.id, paymentMethod: 'CASH' })
    ).rejects.toMatchObject({ status: 400 });
    expect((await de(s.venta.clientSaleId)).status).toBe('COMPLETED');
    // La de otro turno que sigue abierto (un supervisor anula la de un cajero) se anula como siempre.
    const otraCaja = await prisma.posCashierSession.create({
      data: {
        terminalId: s.terminal.id,
        cashierId: 'otro-cajero',
        startedAt: new Date(Date.now() - 1000),
      },
    });
    await orden(s, `${s.venta.clientSaleId}-otra`, otraCaja.id, 100);
    const otra = await de(`${s.venta.clientSaleId}-otra`);
    await s.caja.voidOrder({ orderId: otra.id, sessionId: nuevo.id, managerPin: PIN });
    expect((await de(`${s.venta.clientSaleId}-otra`)).status).toBe('REFUNDED');
    const hoy = await de(`${s.venta.clientSaleId}-hoy`);
    await s.caja.voidOrder({ ...pedido, orderId: hoy.id });
    expect((await de(`${s.venta.clientSaleId}-hoy`)).status).toBe('REFUNDED');
  });

  it('anular en la caja: el QR del comprador deja de abrir y el boleto revendido no vuelve a la venta', async () => {
    const s = await seed();
    await prisma.event.update({
      where: { id: s.event.id },
      data: { startsAt: new Date(Date.now() + 60 * 60_000) },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'General',
        zone: 'general',
        basePrice: '100.00',
        totalQuantity: 2,
        remainingQuantity: 0,
        soldQuantity: 2,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 86_400_000),
      },
    });
    /** Una orden de caja con sus boletos de esa zona. */
    const conBoletos = async (clave: string, boletos: number) => {
      await orden(s, clave, s.turno.id, 100 * boletos);
      const { id } = await prisma.order.findFirstOrThrow({
        where: { organizationId: s.org.id, clientSaleId: clave },
      });
      const renglon = await prisma.orderItem.create({
        data: {
          orderId: id,
          offerId: offer.id,
          quantity: boletos,
          unitPrice: 100,
          unitFees: 0,
          subtotal: 100 * boletos,
        },
      });
      return { id, renglon: renglon.id };
    };
    const venta = await conBoletos(s.venta.clientSaleId, 2);
    const reventa = await conBoletos(`${s.venta.clientSaleId}-reventa`, 1);
    const boleto = (n: number, orderItemId: string) =>
      prisma.ticket.create({
        data: {
          eventId: s.event.id,
          offerId: offer.id,
          code: `${s.venta.clientSaleId}-b${n}`,
          status: 'SOLD',
          orderItemId,
        },
      });
    const suyo = await boleto(1, venta.renglon);
    // El segundo ya es de quien lo compró en reventa.
    const revendido = await boleto(2, reventa.renglon);
    const qrViejo = buildQrPayload(
      suyo.id,
      s.event.id,
      process.env.TICKET_QR_SECRET!,
      suyo.keyEpoch
    );

    await s.caja.voidOrder({
      orderId: venta.id,
      sessionId: s.turno.id,
      cashierId: s.turno.cashierId,
      managerPin: PIN,
    });

    const de = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id } });
    await expect(de(suyo.id)).resolves.toMatchObject({
      status: 'AVAILABLE',
      orderItemId: null,
      keyEpoch: suyo.keyEpoch + 1,
    });
    await expect(de(revendido.id)).resolves.toMatchObject({
      status: 'SOLD',
      orderItemId: reventa.renglon,
      keyEpoch: revendido.keyEpoch,
    });
    await expect(
      prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })
    ).resolves.toMatchObject({ soldQuantity: 1, remainingQuantity: 1 });
    // El lugar se vuelve a vender: el QR de quien anuló no lo abre.
    await prisma.ticket.update({
      where: { id: suyo.id },
      data: { status: 'SOLD', orderItemId: reventa.renglon },
    });
    const puerta = new AccessService(
      prisma as never,
      new Proxy({} as Record<string, unknown>, {
        get: (t, p: string) =>
          p === 'then' ? undefined : (t[p] ??= jest.fn(async () => undefined)),
      }) as never
    );
    await expect(
      puerta.scanTicket({
        scannedBy: 'puerta',
        channel: 'WEB',
        scannerOrganizationId: s.org.id,
        scannerRole: 'SCANNER',
        qrPayload: qrViejo,
      })
    ).rejects.toMatchObject({ status: 400 });
  });

  it('si la caja no pudo leer su lista, cerrar pide PIN y motivo y el corte lo dice', async () => {
    const s = await seed();
    const cerrar = (pin?: string) =>
      s.caja.endCashierSession(
        s.turno.id,
        s.turno.cashierId,
        0,
        pin,
        [],
        'No abre la lista guardada',
        true
      );
    await expect(cerrar()).rejects.toMatchObject({ status: 403 });
    await expect(cerrar(PIN)).resolves.toMatchObject({
      pendientes: { cuantas: 0, sinLeer: true },
    });
  });

  describe('devolver mientras la caja sube (carrera)', () => {
    const cuantos = (s: Awaited<ReturnType<typeof seed>>, action: string) =>
      prisma.auditEvent.count({ where: { organizationId: s.org.id, action } });
    const devueltas = (s: Awaited<ReturnType<typeof seed>>) =>
      cuantos(s, 'POS_PENDING_SALE_ATTENDED');
    const atender = (s: Awaited<ReturnType<typeof seed>>) =>
      s.caja.attendPendingSale(
        s.org.id,
        s.venta.clientSaleId,
        'admin-1',
        'Se devolvió el efectivo'
      );
    const resolver = (s: Awaited<ReturnType<typeof seed>>) =>
      s.caja.resolvePendingSale(
        {
          terminalId: s.terminal.id,
          clientSaleId: s.venta.clientSaleId,
          managerPin: PIN,
          motivo: 'Se devolvió el efectivo',
        },
        s.org.id,
        s.turno.cashierId
      );

    it.each([
      ['administración', atender],
      ['la caja', resolver],
    ])('%s no la puede dar por devuelta mientras se está registrando', async (_, devolver) => {
      const s = await seed();
      await s.cerrar(PIN, 'No subió por falla de red');
      let intento: unknown;
      jest.spyOn(s.caja, 'quickCheckout').mockImplementation(async () => {
        // La venta va en camino: alguien la quiere dar por devuelta justo ahora.
        intento = await devolver(s).then(
          () => 'devuelta',
          (e: { response?: { code?: string } }) => e.response?.code
        );
        await orden(s, s.venta.clientSaleId, s.turno.id);
        return {} as never;
      });
      await expect(subir(s)).resolves.toMatchObject({ synced: 1 });
      expect(intento).toBe('SALE_SYNCING');
      expect(await devueltas(s)).toBe(0);
      // Terminada la subida no queda marca, y ahora se sabe que el servidor la tiene.
      expect(await cuantos(s, 'POS_PENDING_SALE_SYNCING')).toBe(0);
      await expect(resolver(s)).rejects.toMatchObject({ response: { code: 'SALE_REGISTERED' } });
    });

    it('si la venta aparece justo antes de anotarla como devuelta, no se anota', async () => {
      const s = await seed();
      await s.cerrar(PIN, 'No subió por falla de red');
      const original = s.caja.listPendingSales.bind(s.caja);
      jest.spyOn(s.caja, 'listPendingSales').mockImplementation(async (org: string) => {
        const esperan = await original(org);
        await orden(s, s.venta.clientSaleId, s.turno.id);
        return esperan;
      });
      await expect(atender(s)).rejects.toMatchObject({ response: { code: 'SALE_REGISTERED' } });
      expect(await devueltas(s)).toBe(0);
    });

    it('subir y dar por devuelta a la vez: nunca quedan las dos cosas, y alguna gana', async () => {
      for (let vuelta = 0; vuelta < 6; vuelta += 1) {
        const s = await seed();
        await s.cerrar(PIN, 'No subió por falla de red');
        jest.spyOn(s.caja, 'quickCheckout').mockImplementation(async () => {
          await orden(s, s.venta.clientSaleId, s.turno.id);
          return {} as never;
        });
        const devolver = vuelta % 2 ? resolver : atender;
        await Promise.allSettled(vuelta < 3 ? [subir(s), devolver(s)] : [devolver(s), subir(s)]);
        const registradas = await prisma.order.count({ where: { organizationId: s.org.id } });
        expect(registradas + (await devueltas(s))).toBe(1);
        expect(await cuantos(s, 'POS_PENDING_SALE_SYNCING')).toBe(0);
      }
    });

    it('una venta en proceso no se da por devuelta; la que se atoró hace rato se cierra y sí', async () => {
      const s = await seed();
      await s.cerrar(PIN, 'No subió por falla de red');
      await orden(s, s.venta.clientSaleId, s.turno.id);
      const where = { clientSaleId: s.venta.clientSaleId };
      await prisma.order.updateMany({ where, data: { status: 'PENDING' } });
      await expect(atender(s)).rejects.toMatchObject({ response: { code: 'ORDER_PENDING' } });
      expect(await devueltas(s)).toBe(0);
      await prisma.order.updateMany({
        where,
        data: { createdAt: new Date(Date.now() - 60 * 60_000) },
      });
      await expect(atender(s)).resolves.toEqual({ ok: true });
      const final = await prisma.order.findFirstOrThrow({ where, select: { status: true } });
      expect(final.status).toBe('CANCELLED');
    });

    it('la atorada que ya se dio por devuelta vuelve a la caja como resuelta, no como «devuelve»', async () => {
      const s = await seed();
      await s.cerrar(PIN, 'No subió por falla de red');
      await orden(s, s.venta.clientSaleId, s.turno.id);
      await prisma.order.updateMany({
        where: { clientSaleId: s.venta.clientSaleId },
        data: { status: 'PENDING', createdAt: new Date(Date.now() - 60 * 60_000) },
      });
      await expect(atender(s)).resolves.toEqual({ ok: true });
      await expect(subir(s)).resolves.toMatchObject(YA_RESUELTA);
    });

    it('una subida que se quedó a medias hace rato ya no estorba, y la que falla no deja marca', async () => {
      const s = await seed();
      await s.cerrar(PIN, 'No subió por falla de red');
      await prisma.auditEvent.create({
        data: {
          organizationId: s.org.id,
          action: 'POS_PENDING_SALE_SYNCING',
          entityType: 'PosPendingSale',
          entityId: s.venta.clientSaleId,
          createdAt: new Date(Date.now() - 10 * 60_000),
        },
      });
      jest.spyOn(s.caja, 'quickCheckout').mockRejectedValue(new Error('sin cupo'));
      await expect(subir(s)).resolves.toMatchObject({ synced: 0, failed: 1 });
      expect(await cuantos(s, 'POS_PENDING_SALE_SYNCING')).toBe(1);
      await expect(atender(s)).resolves.toEqual({ ok: true });
    });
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
