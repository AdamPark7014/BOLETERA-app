import { buildQrPayload, deriveTicketKeyHex, signTicketPayload } from '@boletera/crypto';
import { initDefaultProviders } from '@boletera/payments';
import { Prisma, PrismaClient } from '@prisma/client';
import { AccessService } from '../modules/access/access.service';
import { PaymentService } from '../modules/payment/payment.service';
import { AuditService } from './audit.service';
import { liberarBoletos } from './liberar-boleto';

/**
 * Un boleto reembolsado deja de ser de quien lo compró (25-12-2026): su QR no abre, ni en línea ni en la puerta sin
 * red, aunque el lugar se vuelva a vender. Contra Postgres de verdad: solo corre si `HOLD_CLAIM_DB_URL` apunta a una
 * base DESECHABLE (nombre terminado en `_test`) con las migraciones aplicadas.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'j'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);
const SECRET = () => process.env.TICKET_QR_SECRET!;

jest.setTimeout(60_000);

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Dentro de una hora, pero siempre HOY en México: la lista de la puerta solo trae claves el día del evento, y «dentro de una hora» es
 * mañana si la prueba corre entre las 23:00 y las 24:00 (así falló el CI el 27-12 a las 05:01 UTC).
 */
function dentroDeUnaHoraPeroHoy(): Date {
  const DIA = 86_400_000;
  const MEXICO = 6 * 3_600_000; // UTC-6 todo el año
  const ahora = Date.now();
  const finDeHoy = Math.floor((ahora - MEXICO) / DIA) * DIA + DIA + MEXICO - 1_000;
  return new Date(Math.min(ahora + 3_600_000, finDeHoy));
}

function anything() {
  return new Proxy({} as Record<string, unknown>, {
    get: (target, prop: string) => {
      if (prop === 'then') return undefined;
      if (!(prop in target)) target[prop] = jest.fn(async () => undefined);
      return target[prop];
    },
  }) as never;
}

suite('Liberar un boleto: el QR de antes deja de abrir · contra Postgres', () => {
  let prisma: PrismaClient;
  let access: AccessService;
  const orgs: string[] = [];
  const users: string[] = [];
  let seq = 0;

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    access = new AccessService(prisma as never, anything());
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const eventIds = (
        await prisma.event.findMany({ where: { organizationId: id }, select: { id: true } })
      ).map((e) => e.id);
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, paymentId: true },
      });
      const deEvento = { ticket: { eventId: { in: eventIds } } };
      await prisma.resaleListing.deleteMany({ where: deEvento });
      await prisma.ticketTransfer.deleteMany({ where: deEvento });
      await prisma.ticketScan.deleteMany({ where: deEvento });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.refund.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.flatMap((o) => (o.paymentId ? [o.paymentId] : [])) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } }).catch(() => undefined);
    }
    await prisma.auditEvent.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  }, 120_000);

  const payments = () =>
    new PaymentService(
      prisma as never,
      anything(),
      anything(),
      new AuditService(prisma as never),
      undefined,
      undefined
    );

  async function seed() {
    seq += 1;
    const slug = `lib-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@lib.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: slug,
        slug,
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
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: `Evento ${slug}`,
        // Hoy: la lista de la puerta trae claves.
        startsAt: dentroDeUnaHoraPeroHoy(),
        timezone: 'America/Mexico_City',
        totalCapacity: 10,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'general',
        basePrice: '100.00',
        totalQuantity: 3,
        remainingQuantity: 3,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 86_400_000),
      },
    });
    const tickets: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const t = await prisma.ticket.create({
        data: { eventId: event.id, offerId: offer.id, code: `${slug}-${i}` },
      });
      tickets.push(t.id);
    }
    return { slug, org, event, offer, tickets };
  }
  type Caso = Awaited<ReturnType<typeof seed>>;

  async function compra(s: Caso, quien: string, ticketIds: string[]) {
    const email = `${quien}@${s.slug}.test`;
    const user = await prisma.user.create({
      data: { email, firstName: quien, lastName: 'Prueba' },
    });
    users.push(user.id);
    const total = 100 * ticketIds.length;
    const payment = await prisma.payment.create({
      data: {
        externalId: `pago-${s.slug}-${quien}`,
        status: 'COMPLETED',
        amount: total,
        currency: 'MXN',
        method: 'CARD',
      },
    });
    const order = await prisma.order.create({
      data: {
        publicId: `${s.slug}-${quien}`.toUpperCase(),
        organizationId: s.org.id,
        eventId: s.event.id,
        userId: user.id,
        buyerEmail: email,
        buyerName: quien,
        status: 'COMPLETED',
        paymentId: payment.id,
        subtotal: total,
        fees: 0,
        taxAmount: 0,
        totalAmount: total,
        commissionAmount: 0,
        expiresAt: new Date(),
        items: {
          create: {
            offerId: s.offer.id,
            quantity: ticketIds.length,
            unitPrice: 100,
            unitFees: 0,
            subtotal: total,
          },
        },
      },
      include: { items: true },
    });
    await prisma.ticket.updateMany({
      where: { id: { in: ticketIds } },
      data: { status: 'SOLD', orderItemId: order.items[0].id, buyerEmail: email, buyerName: quien },
    });
    await prisma.offer.update({
      where: { id: s.offer.id },
      data: {
        soldQuantity: { increment: ticketIds.length },
        remainingQuantity: { decrement: ticketIds.length },
      },
    });
    return { user, order, itemId: order.items[0].id };
  }

  const boleto = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id } });

  const gate = (s: Caso) => ({
    scannedBy: 'puerta-prueba',
    channel: 'WEB',
    scannerOrganizationId: s.org.id,
    scannerRole: 'SCANNER',
  });

  const lista = (s: Caso) =>
    access.getEventManifest(
      s.event.id,
      { organizationId: s.org.id, role: 'SCANNER', userId: 'puerta' },
      { withKeys: true }
    ) as Promise<{ entries: Array<{ id: string; k?: string; rk?: string[] }> }>;

  const statusOf = async (work: () => Promise<unknown>) => {
    try {
      await work();
      return 200;
    } catch (error) {
      return (error as { getStatus?: () => number }).getStatus?.() ?? 500;
    }
  };

  it('reembolso total: el QR de antes no abre ni en línea ni sin red, y quien compra el mismo lugar sí entra', async () => {
    const s = await seed();
    const [lugar] = s.tickets;
    const ana = await compra(s, 'ana', [lugar]);
    const antes = await boleto(lugar);
    const qrDeAna = buildQrPayload(lugar, s.event.id, SECRET(), antes.keyEpoch);
    const firmaDeAna = signTicketPayload(lugar, s.event.id, SECRET(), antes.keyEpoch);

    await payments().recordSettledRefund({ orderId: ana.order.id, requestedBy: 'prueba' });

    const libre = await boleto(lugar);
    expect(libre).toMatchObject({
      status: 'AVAILABLE',
      orderItemId: null,
      buyerEmail: null,
      buyerName: null,
      keyEpoch: antes.keyEpoch + 1,
    });
    expect(libre.code).not.toBe(antes.code);
    await expect(prisma.offer.findUnique({ where: { id: s.offer.id } })).resolves.toMatchObject({
      soldQuantity: 0,
      remainingQuantity: 3,
    });
    // Con el lugar libre: en línea no pasa y la lista sin red ya no lo trae.
    expect(await statusOf(() => access.scanTicket({ ...gate(s), qrPayload: qrDeAna }))).toBe(400);
    expect((await lista(s)).entries.map((e) => e.id)).not.toContain(lugar);

    await compra(s, 'beto', [lugar]);
    const deBeto = await boleto(lugar);

    expect(await statusOf(() => access.scanTicket({ ...gate(s), qrPayload: qrDeAna }))).toBe(400);
    expect(await statusOf(() => access.scanTicket({ ...gate(s), ticketCode: antes.code }))).toBe(
      404
    );
    // La puerta sin red recibe la clave de Ana como revocada y la de Beto como vigente.
    const entrada = (await lista(s)).entries.find((e) => e.id === lugar)!;
    expect(entrada.rk).toContain(deriveTicketKeyHex(lugar, s.event.id, SECRET(), antes.keyEpoch));
    expect(entrada.k).toBe(deriveTicketKeyHex(lugar, s.event.id, SECRET(), deBeto.keyEpoch));
    // Y lo que Ana lograra colar sin red no gasta el boleto de Beto al sincronizar.
    const colado = await access.syncOfflineScans({
      ...gate(s),
      scans: [
        {
          ticketId: lugar,
          scannedAt: new Date().toISOString(),
          mode: 'ENTRY',
          signature: firmaDeAna,
        },
      ],
    });
    expect(colado.accepted).toEqual([]);
    expect((await boleto(lugar)).status).toBe('SOLD');

    const qrDeBeto = buildQrPayload(lugar, s.event.id, SECRET(), deBeto.keyEpoch);
    expect(await statusOf(() => access.scanTicket({ ...gate(s), qrPayload: qrDeBeto }))).toBe(200);
  });

  it('reembolso parcial: los boletos que siguen vigentes no se tocan', async () => {
    const s = await seed();
    const dos = s.tickets.slice(0, 2);
    const ana = await compra(s, 'ana', dos);
    const antes = await Promise.all(dos.map(boleto));

    await payments().recordSettledRefund({
      orderId: ana.order.id,
      amount: 100,
      requestedBy: 'prueba',
    });

    for (const t of antes) {
      await expect(boleto(t.id)).resolves.toMatchObject({
        status: 'SOLD',
        orderItemId: ana.itemId,
        keyEpoch: t.keyEpoch,
        code: t.code,
      });
      const qr = buildQrPayload(t.id, s.event.id, SECRET(), t.keyEpoch);
      expect(await statusOf(() => access.scanTicket({ ...gate(s), qrPayload: qr }))).toBe(200);
    }
  });

  it('dos reembolsos parciales que completan lo cobrado sueltan los boletos', async () => {
    const s = await seed();
    const dos = s.tickets.slice(0, 2);
    const ana = await compra(s, 'ana', dos);
    const antes = await Promise.all(dos.map(boleto));
    const mitad = { orderId: ana.order.id, amount: 100, requestedBy: 'prueba' };

    await payments().recordSettledRefund(mitad);
    await payments().recordSettledRefund(mitad);

    for (const t of antes) {
      await expect(boleto(t.id)).resolves.toMatchObject({
        status: 'AVAILABLE',
        orderItemId: null,
        keyEpoch: t.keyEpoch + 1,
      });
    }
  });

  it('al liberar se retiran la transferencia pendiente y el anuncio de reventa de esos boletos', async () => {
    const s = await seed();
    const [regalado, enVenta] = s.tickets;
    const ana = await compra(s, 'ana', [regalado, enVenta]);
    const transfer = await prisma.ticketTransfer.create({
      data: {
        ticketId: regalado,
        fromUserId: ana.user.id,
        toEmail: `carla@${s.slug}.test`,
        transferCode: `tc-${s.slug}`,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await prisma.ticket.update({ where: { id: enVenta }, data: { status: 'RESOLD' } });
    const anuncio = await prisma.resaleListing.create({
      data: {
        ticketId: enVenta,
        sellerId: ana.user.id,
        sellerName: 'ana',
        askingPrice: 100,
        fee: 5,
      },
    });

    await payments().recordSettledRefund({ orderId: ana.order.id, requestedBy: 'prueba' });

    await expect(
      prisma.ticketTransfer.findUnique({ where: { id: transfer.id } })
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    await expect(
      prisma.resaleListing.findUnique({ where: { id: anuncio.id } })
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    for (const id of [regalado, enVenta]) {
      await expect(boleto(id)).resolves.toMatchObject({ status: 'AVAILABLE', resalePrice: null });
    }
  });

  it('quien lo recibió regalado tampoco conserva el boleto: no se le vuelve a dar su QR', async () => {
    const s = await seed();
    const [lugar] = s.tickets;
    const ana = await compra(s, 'ana', [lugar]);
    const email = `carla@${s.slug}.test`;
    const carla = await prisma.user.create({
      data: { email, firstName: 'Carla', lastName: 'Prueba', emailVerified: true },
    });
    users.push(carla.id);
    // Lo que deja aceptar la transferencia.
    await prisma.ticketTransfer.create({
      data: {
        ticketId: lugar,
        fromUserId: ana.user.id,
        toUserId: carla.id,
        toEmail: email,
        transferCode: `tc-${s.slug}`,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await prisma.ticket.update({
      where: { id: lugar },
      data: { buyerEmail: email, keyEpoch: { increment: 1 } },
    });
    const pide = () => access.getQrForTicket(lugar, { sub: carla.id, role: 'CUSTOMER' });
    expect(await statusOf(pide)).toBe(200);

    await payments().recordSettledRefund({ orderId: ana.order.id, requestedBy: 'prueba' });

    // Con el lugar ya libre, un QR nuevo para Carla valdría también contra quien lo compre.
    expect(await statusOf(pide)).toBe(403);
  });

  it('un anuncio de reventa publicado a media liberación no se queda vivo', async () => {
    const s = await seed();
    const [lugar] = s.tickets;
    const ana = await compra(s, 'ana', [lugar]);
    let publicado = false;

    await prisma.$transaction(async (tx) => {
      const conReventaEnMedio = {
        ticket: tx.ticket,
        ticketTransfer: tx.ticketTransfer,
        resaleListing: {
          updateMany: async (args: Prisma.ResaleListingUpdateManyArgs) => {
            const r = await tx.resaleListing.updateMany(args);
            if (!publicado) {
              publicado = true;
              // Lo que hace publicar en reventa, por su propia conexión.
              await prisma.resaleListing.create({
                data: {
                  ticketId: lugar,
                  sellerId: ana.user.id,
                  sellerName: 'ana',
                  askingPrice: 100,
                  fee: 5,
                },
              });
              await prisma.ticket.update({ where: { id: lugar }, data: { status: 'RESOLD' } });
            }
            return r;
          },
        },
      } as unknown as Prisma.TransactionClient;
      await liberarBoletos(conReventaEnMedio, { orderItemId: ana.itemId });
    });

    await expect(
      prisma.resaleListing.findUnique({ where: { ticketId: lugar } })
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    await expect(boleto(lugar)).resolves.toMatchObject({ status: 'AVAILABLE' });
  });

  it('se cruza con el borrado de la cuenta de quien lo recibió sin trabarse', async () => {
    const s = await seed();
    const [lugar] = s.tickets;
    const ana = await compra(s, 'ana', [lugar]);
    const email = `carla@${s.slug}.test`;
    await prisma.ticketTransfer.create({
      data: {
        ticketId: lugar,
        fromUserId: ana.user.id,
        toEmail: email,
        transferCode: `tc-${s.slug}`,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    let liberacion: Promise<number> = Promise.resolve(0);

    // El orden del borrado de cuenta: primero el boleto, después sus transferencias.
    const borrado = prisma.$transaction(
      async (tx) => {
        await tx.ticket.updateMany({ where: { id: lugar }, data: { buyerName: null } });
        liberacion = prisma.$transaction(
          (otra) => liberarBoletos(otra, { orderItemId: ana.itemId }),
          { timeout: 20_000 }
        );
        liberacion.catch(() => undefined);
        await new Promise((r) => setTimeout(r, 700));
        await tx.ticketTransfer.updateMany({
          where: { toEmail: email },
          data: { message: null },
        });
      },
      { timeout: 20_000 }
    );

    await borrado;
    await expect(liberacion).resolves.toBe(1);
  });

  it('por renglón de la orden: el boleto que ya es de otra compra no se le quita a nadie', async () => {
    const s = await seed();
    const [queda, vendido] = s.tickets;
    const ana = await compra(s, 'ana', [queda, vendido]);
    const beto = await compra(s, 'beto', [s.tickets[2]]);
    // La reventa mueve el boleto al renglón de quien compra.
    await prisma.ticket.update({ where: { id: vendido }, data: { orderItemId: beto.itemId } });
    const antes = await boleto(vendido);

    const n = await prisma.$transaction((tx) => liberarBoletos(tx, { orderItemId: ana.itemId }));

    expect(n).toBe(1);
    await expect(boleto(vendido)).resolves.toMatchObject({
      status: 'SOLD',
      orderItemId: beto.itemId,
      keyEpoch: antes.keyEpoch,
      code: antes.code,
    });
  });
});
