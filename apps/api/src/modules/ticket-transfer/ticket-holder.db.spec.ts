import { PrismaClient } from '@prisma/client';
import { createHmac } from 'crypto';
import { buildQrPayload, deriveTicketKeyHex, signTicketPayload } from '@boletera/crypto';
import { AccessService } from '../access/access.service';
import { OrdersService } from '../orders/orders.service';
import { ResaleCheckoutService } from '../resale/resale-checkout.service';
import { ResaleService } from '../resale/resale.service';
import { TicketTransferService } from './ticket-transfer.service';
import { NotificationProcessor } from '../notification/notification.processor';

/**
 * Regalar y vender (25-12-2026): el código de antes deja de servir en la puerta (con y sin internet), solo el titular
 * de hoy ve el nuevo y quien lo tenía antes ve «Transferido» sin código. Contra Postgres de verdad: solo corre si
 * `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (`_test`) con las migraciones aplicadas.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'j'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);
const SECRET = () => process.env.TICKET_QR_SECRET!;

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

const at = (name: string) => `${name}@th-${RUN}.test`;

function anything(overrides: Record<string, unknown> = {}) {
  return new Proxy(overrides, {
    get: (target, prop: string) => {
      if (prop === 'then') return undefined;
      if (!(prop in target)) target[prop] = jest.fn(async () => undefined);
      return target[prop];
    },
  }) as never;
}

suite('Regalar y vender: un solo titular y un solo código vigente · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  const users: string[] = [];
  let seq = 0;

  let orders: OrdersService;
  let transfers: TicketTransferService;
  let access: AccessService;
  let resale: ResaleService;
  let resaleCheckout: ResaleCheckoutService;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    const nothing = anything();
    orders = new OrdersService(
      prisma as never,
      nothing,
      nothing,
      nothing,
      nothing,
      nothing,
      nothing,
      { buildPdfBuffer: async () => Buffer.from('pdf') } as never,
      nothing,
      nothing,
      nothing,
      nothing
    );
    transfers = new TicketTransferService(prisma as never, nothing, nothing);
    access = new AccessService(prisma as never, nothing);
    resale = new ResaleService(prisma as never);
    resaleCheckout = new ResaleCheckoutService(prisma as never, nothing, nothing);
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const events = await prisma.event.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      const eventIds = events.map((e) => e.id);
      const found = await prisma.order.findMany({
        where: { organizationId: id },
        select: { paymentId: true },
      });
      await prisma.resaleCheckout.deleteMany({ where: { organizationId: id } });
      await prisma.resaleListing.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } });
      await prisma.ticketTransfer.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } });
      await prisma.ticketScan.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } });
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: found.map((o) => o.paymentId).filter((p): p is string => !!p) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
    }
    await prisma.auditEvent.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    for (const id of orgs)
      await prisma.organization.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 180_000);

  async function seedEvent() {
    seq += 1;
    const slug = `th-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: at(`org${seq}`), country: 'MX' },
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
        totalCapacity: 100,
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
        totalCapacity: 100,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 86_400_000),
      },
    });
    return { org, event, offer };
  }
  type Seed = Awaited<ReturnType<typeof seedEvent>>;

  async function person(name: string) {
    seq += 1;
    const user = await prisma.user.create({
      data: {
        email: at(`${name}${seq}`),
        firstName: name,
        lastName: 'Prueba',
        emailVerified: true,
      },
    });
    users.push(user.id);
    return user;
  }
  type Person = Awaited<ReturnType<typeof person>>;

  async function purchase(s: Seed, buyer: Person) {
    seq += 1;
    const order = await prisma.order.create({
      data: {
        publicId: `TH-${RUN}-${seq}`,
        organizationId: s.org.id,
        eventId: s.event.id,
        userId: buyer.id,
        buyerEmail: buyer.email,
        buyerName: 'Persona Prueba',
        status: 'COMPLETED',
        subtotal: 100,
        fees: 0,
        taxAmount: 0,
        totalAmount: 100,
        commissionAmount: 0,
        expiresAt: new Date(),
        completedAt: new Date(),
        items: {
          create: { offerId: s.offer.id, quantity: 1, unitPrice: 100, unitFees: 0, subtotal: 100 },
        },
      },
      include: { items: true },
    });
    const ticket = await prisma.ticket.create({
      data: {
        code: `TH-${RUN}-${seq}-T`,
        eventId: s.event.id,
        offerId: s.offer.id,
        status: 'SOLD',
        orderItemId: order.items[0].id,
        buyerEmail: buyer.email,
      },
    });
    return { order, ticket };
  }

  async function give(ticketId: string, from: Person, to: Person) {
    const offered = await transfers.initiate({ ticketId, fromUserId: from.id, toEmail: to.email });
    await transfers.accept(offered.transferCode, to.id);
  }

  async function sell(s: Seed, ticketId: string, seller: Person, buyer: Person) {
    const listing = await resale.createListing({ ticketId, askingPrice: 100, sellerId: seller.id });
    seq += 1;
    const checkout = await prisma.resaleCheckout.create({
      data: {
        publicId: `RC-${RUN}-${seq}`,
        organizationId: s.org.id,
        listingId: listing.id,
        buyerId: buyer.id,
        buyerEmail: buyer.email,
        buyerName: 'Compradora Reventa',
        amount: 105,
        fee: 5,
        sellerPayout: 100,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const payment = await prisma.payment.create({
      data: {
        externalId: `pay-${RUN}-${seq}`,
        status: 'COMPLETED',
        amount: 105,
        currency: 'MXN',
        method: 'CARD',
      },
    });
    await prisma.$transaction((tx) =>
      resaleCheckout.activate(tx, { id: checkout.id } as never, payment.id)
    );
  }

  const ticketRow = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id } });
  /** La firma que mostraba el teléfono a esa hora (una captura vieja). */
  const signedAt = (ticketId: string, eventId: string, epoch: number, ms: number) =>
    'v2.' +
    createHmac('sha256', Buffer.from(deriveTicketKeyHex(ticketId, eventId, SECRET(), epoch), 'hex'))
      .update(`v2:${ticketId}:${eventId}:${Math.floor(ms / 15_000)}`)
      .digest('hex')
      .slice(0, 32);
  const me = (user: Person) => ({ userId: user.id, email: user.email });
  const gate = (s: Seed) => ({
    scannedBy: 'puerta-prueba',
    channel: 'WEB',
    scannerOrganizationId: s.org.id,
    scannerRole: 'SCANNER',
  });

  const statusOf = async (work: () => Promise<unknown>) => {
    try {
      await work();
      return 200;
    } catch (error) {
      return (error as { getStatus?: () => number }).getStatus?.() ?? 500;
    }
  };

  /** Todo lo que un titular anterior puede abrir: nada de esto debe traer el código ni la clave de hoy. */
  async function everythingSeenBy(user: Person, orderPublicId: string) {
    const seen: unknown[] = [];
    seen.push(await transfers.listByUser(user.id));
    seen.push(await orders.getWalletForUser(user.id));
    seen.push(await orders.listForUser(user.id));
    for (const read of [
      () => orders.getForRequester(orderPublicId, me(user)),
      () => orders.getQrCodesForOrder(orderPublicId, me(user)),
      () => orders.getWalletForOrder(orderPublicId, me(user)),
    ]) {
      seen.push(await read().catch(() => null));
    }
    return JSON.stringify(seen);
  }

  it('regalado: quien lo dio ve «Transferido» sin código y la puerta solo acepta el nuevo', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { order, ticket } = await purchase(s, ana);
    const oldQr = buildQrPayload(ticket.id, s.event.id, SECRET(), 0);

    await give(ticket.id, ana, beto);
    const now = await ticketRow(ticket.id);
    expect(now.code).not.toBe(ticket.code);
    expect(now.keyEpoch).toBe(1);

    const seen = await everythingSeenBy(ana, order.publicId);
    expect(seen).not.toContain(now.code);
    expect(seen).not.toContain(deriveTicketKeyHex(ticket.id, s.event.id, SECRET(), 1));
    // Tampoco quién lo tiene ahora: ni con su sesión ni con el enlace del correo.
    const link = await orders.mintShareLink(order.id);
    for (const requester of [me(ana), { accessToken: link.accessToken }]) {
      const detail = await orders.getForRequester(order.publicId, requester);
      const gone = detail.items[0].tickets[0] as Record<string, unknown>;
      expect(gone).toMatchObject({ code: null, transferred: true });
      expect(gone.buyerEmail).toBeNull();
      expect(gone.buyerName).toBeNull();
      expect(JSON.stringify(detail)).not.toContain(beto.email);
    }
    const sent = (await transfers.listByUser(ana.id)).sent[0].ticket as Record<string, unknown>;
    expect(sent).toMatchObject({ code: null, transferred: true });
    const listed = (await orders.listForUser(ana.id))[0].items[0].tickets[0] as Record<
      string,
      unknown
    >;
    expect(listed).toMatchObject({ code: null, transferred: true, buyerName: null });
    expect(listed.buyerEmail).toBeUndefined();
    expect(
      await statusOf(() =>
        access.getQrForTicket(ticket.id, { sub: ana.id, email: ana.email, role: 'CUSTOMER' })
      )
    ).toBe(403);
    expect(
      await statusOf(() =>
        transfers.initiate({ ticketId: ticket.id, fromUserId: ana.id, toEmail: at('x') })
      )
    ).toBe(401);

    expect((await orders.getWalletForUser(beto.id)).events[0].tickets[0].code).toBe(now.code);

    expect(await statusOf(() => access.scanTicket({ ...gate(s), qrPayload: oldQr }))).toBe(400);
    expect(await statusOf(() => access.scanTicket({ ...gate(s), ticketCode: ticket.code }))).toBe(
      404
    );
    expect(
      await statusOf(() =>
        access.scanTicket({
          ...gate(s),
          qrPayload: buildQrPayload(ticket.id, s.event.id, SECRET(), 1),
        })
      )
    ).toBe(200);
  });

  it('regalado y luego vendido: quien lo vendió ya no lo mueve ni lo ve, y la compradora sí es la titular', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const carla = await person('carla');
    const { order, ticket } = await purchase(s, ana);
    await give(ticket.id, ana, beto);
    await sell(s, ticket.id, beto, carla);
    const now = await ticketRow(ticket.id);
    expect(now.keyEpoch).toBe(2);

    for (const before of [beto, ana]) {
      expect(
        await statusOf(() =>
          transfers.initiate({ ticketId: ticket.id, fromUserId: before.id, toEmail: at('x') })
        )
      ).toBe(401);
      expect(
        await statusOf(() =>
          resale.createListing({ ticketId: ticket.id, askingPrice: 100, sellerId: before.id })
        )
      ).toBe(403);
      const seen = await everythingSeenBy(before, order.publicId);
      expect(seen).not.toContain(now.code);
      expect(
        await statusOf(() =>
          access.getQrForTicket(ticket.id, {
            sub: before.id,
            email: before.email,
            role: 'CUSTOMER',
          })
        )
      ).toBe(403);
    }

    expect((await orders.getWalletForUser(carla.id)).events[0].tickets[0].code).toBe(now.code);
    expect(
      await statusOf(() =>
        access.getQrForTicket(ticket.id, { sub: carla.id, email: carla.email, role: 'CUSTOMER' })
      )
    ).toBe(200);
    expect(await statusOf(() => transfers.setHolderName(ticket.id, carla.id, 'Carla Prueba'))).toBe(
      200
    );
    expect(
      await statusOf(() =>
        transfers.initiate({ ticketId: ticket.id, fromUserId: carla.id, toEmail: at('y') })
      )
    ).toBe(200);
  });

  it('la lista de la puerta trae la clave nueva y marca las anteriores como revocadas, con y sin claves del día', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { ticket } = await purchase(s, ana);
    const untouched = await purchase(s, ana);
    await give(ticket.id, ana, beto);
    const oldKey = deriveTicketKeyHex(ticket.id, s.event.id, SECRET(), 0);
    const newKey = deriveTicketKeyHex(ticket.id, s.event.id, SECRET(), 1);
    const scope = { organizationId: s.org.id, role: 'SCANNER', userId: ana.id };
    type Entry = { id: string; k?: string; rk?: string[] };

    const withKeys = await access.getEventManifest(s.event.id, scope, { withKeys: true });
    const entry = (withKeys.entries as Entry[]).find((e) => e.id === ticket.id)!;
    expect(entry.k).toBe(newKey);
    expect(entry.rk).toEqual([oldKey]);
    expect(
      (withKeys.entries as Entry[]).find((e) => e.id === untouched.ticket.id)!.rk
    ).toBeUndefined();

    const plain = await access.getEventManifest(s.event.id, scope);
    const bare = (plain.entries as Entry[]).find((e) => e.id === ticket.id)!;
    expect(bare.k).toBeUndefined();
    expect(bare.rk).toEqual([oldKey]);
  });

  it('un escaneo hecho sin red con el código viejo no quema el boleto de quien lo recibió', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { ticket } = await purchase(s, ana);
    const oldSignature = signTicketPayload(ticket.id, s.event.id, SECRET(), 0);
    await give(ticket.id, ana, beto);
    const scannedAt = new Date().toISOString();

    const stale = await access.syncOfflineScans({
      ...gate(s),
      scans: [{ ticketId: ticket.id, scannedAt, mode: 'ENTRY', signature: oldSignature } as never],
    });
    expect(stale.accepted).toEqual([]);
    expect(stale.unverified).toEqual([{ ticketId: ticket.id, scannedAt }]);
    expect((await ticketRow(ticket.id)).status).toBe('SOLD');

    const fresh = await access.syncOfflineScans({
      ...gate(s),
      scans: [
        {
          ticketId: ticket.id,
          scannedAt: new Date().toISOString(),
          mode: 'ENTRY',
          signature: signTicketPayload(ticket.id, s.event.id, SECRET(), 1),
        } as never,
      ],
    });
    expect(fresh.accepted).toHaveLength(1);
    expect((await ticketRow(ticket.id)).status).toBe('USED');

    // Un escáner sin actualizar no manda la firma: queda anotado para revisión y no quema el boleto.
    const old = await purchase(s, ana);
    const legacy = await access.syncOfflineScans({
      ...gate(s),
      scans: [{ ticketId: old.ticket.id, scannedAt: new Date().toISOString(), mode: 'ENTRY' }],
    });
    expect(legacy.accepted).toEqual([]);
    expect(legacy.unverified).toHaveLength(1);
    expect((await ticketRow(old.ticket.id)).status).toBe('SOLD');
  });

  it('quien entró sin red antes de regalar su boleto queda como entrada: no entra otra persona con él', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { ticket } = await purchase(s, ana);
    const scannedAt = new Date().toISOString();
    const signature = signTicketPayload(ticket.id, s.event.id, SECRET(), 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await give(ticket.id, ana, beto);

    const synced = await access.syncOfflineScans({
      ...gate(s),
      scans: [{ ticketId: ticket.id, scannedAt, mode: 'ENTRY', signature } as never],
    });
    expect(synced.rejected).toEqual([]);
    expect(synced.accepted).toHaveLength(1);
    expect((await ticketRow(ticket.id)).status).toBe('USED');
  });

  it('pasar el boleto muchas veces no hace que la clave vieja deje de reconocerse', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { ticket } = await purchase(s, ana);
    const oldSignature = signTicketPayload(ticket.id, s.event.id, SECRET(), 0);
    for (let i = 0; i < 4; i += 1) {
      await give(ticket.id, ana, beto);
      await give(ticket.id, beto, ana);
    }
    const plain = await access.getEventManifest(s.event.id, {
      organizationId: s.org.id,
      role: 'SCANNER',
      userId: ana.id,
    });
    const entry = (plain.entries as { id: string; rk?: string[] }[]).find(
      (e) => e.id === ticket.id
    );
    expect(entry!.rk).toContain(deriveTicketKeyHex(ticket.id, s.event.id, SECRET(), 0));
    const stale = await access.syncOfflineScans({
      ...gate(s),
      scans: [
        {
          ticketId: ticket.id,
          scannedAt: new Date().toISOString(),
          mode: 'ENTRY',
          signature: oldSignature,
        } as never,
      ],
    });
    expect(stale.accepted).toEqual([]);
    expect(stale.unverified).toHaveLength(1);
  });

  it('sin red, un boleto regalado solo lo quema la firma de su dueño de ese momento', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { ticket } = await purchase(s, ana);
    // La captura que Ana guardó dos horas antes de regalarlo, un escáner sin firma y una inventada.
    const capture = signedAt(ticket.id, s.event.id, 0, Date.now() - 2 * 3_600_000);
    await give(ticket.id, ana, beto);
    for (const signature of [capture, undefined, `v2.${'0'.repeat(32)}`]) {
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [
          {
            ticketId: ticket.id,
            scannedAt: new Date().toISOString(),
            mode: 'ENTRY',
            signature,
          } as never,
        ],
      });
      expect(synced.accepted).toEqual([]);
      expect(synced.unverified).toHaveLength(1);
    }
    expect((await ticketRow(ticket.id)).status).toBe('SOLD');

    // Quien lo recibió sí entra, aunque enseñe una captura de hace horas (solo él puede tener la firma de hoy).
    const own = await access.syncOfflineScans({
      ...gate(s),
      scans: [
        {
          ticketId: ticket.id,
          scannedAt: new Date().toISOString(),
          mode: 'ENTRY',
          signature: signedAt(ticket.id, s.event.id, 1, Date.now() - 2 * 3_600_000),
        } as never,
      ],
    });
    expect(own.accepted).toHaveLength(1);
  });

  describe('sin red solo quema la firma vigente; lo demás queda «Entró sin comprobar»', () => {
    type Extra = {
      signature?: string;
      manual?: boolean;
      at?: number;
      zoneId?: string;
      mode?: 'ENTRY' | 'EXIT';
    };
    const sync = (s: Seed, ticketId: string, extra: Extra = {}, by = 'puerta-prueba') =>
      access.syncOfflineScans({
        ...gate(s),
        scannedBy: by,
        scans: [
          {
            ticketId,
            scannedAt: new Date(extra.at ?? Date.now()).toISOString(),
            mode: extra.mode ?? 'ENTRY',
            signature: extra.signature,
            manual: extra.manual,
            zoneId: extra.zoneId,
          } as never,
        ],
      });
    const review = (s: Seed) =>
      access.listForReview(s.event.id, { organizationId: s.org.id, role: 'SCANNER' });
    const bought = async () => {
      const s = await seedEvent();
      const ana = await person('ana');
      const { ticket } = await purchase(s, ana);
      const live = (ms = Date.now()) => signedAt(ticket.id, s.event.id, 0, ms);
      return { s, ana, ticket, live };
    };

    it('un QR inventado sin firma o con una inválida no quema; el del comprador sí', async () => {
      const { s, ticket, live } = await bought();
      for (const signature of [undefined, `v2.${'0'.repeat(32)}`, 'cualquier cosa']) {
        const forged = await sync(s, ticket.id, { signature });
        expect(forged.accepted).toEqual([]);
        expect(forged.unverified).toHaveLength(1);
        expect((await ticketRow(ticket.id)).status).toBe('SOLD');
      }
      const own = await sync(s, ticket.id, { signature: live() });
      expect(own.accepted).toHaveLength(1);
      expect((await ticketRow(ticket.id)).status).toBe('USED');

      // Dos escaneos válidos del mismo boleto: el segundo se rechaza como siempre.
      const again = await sync(s, ticket.id, { signature: live(Date.now() + 15_000) });
      expect(again.accepted).toEqual([]);
      expect(again.conflicts).toHaveLength(1);
    });

    it('un boleto con firma vigente queda usado aunque se sincronice días tarde o el reloj vaya atrasado', async () => {
      const late = await bought();
      const then = Date.now() - 3 * 86_400_000;
      const old = await sync(late.s, late.ticket.id, { at: then, signature: late.live(then) });
      expect(old.accepted).toHaveLength(1);
      expect((await ticketRow(late.ticket.id)).status).toBe('USED');

      const slow = await bought();
      const behind = await sync(slow.s, slow.ticket.id, {
        at: Date.now() - 10 * 60_000,
        signature: slow.live(),
      });
      expect(behind.accepted).toHaveLength(1);
    });

    it('dos puertas sin red con el mismo boleto: el panel enseña las dos entradas, con puerta y personal', async () => {
      const { s, ticket } = await bought();
      const zone = await prisma.accessZone.create({
        data: {
          venueId: s.event.venueId,
          name: 'Puerta Norte',
          slug: `norte-${RUN}-${s.event.id}`,
        },
      });
      const staff = await person('puertero');
      const at1 = Date.now() - 60_000;
      await sync(s, ticket.id, { at: at1, zoneId: zone.id }, staff.id);
      await sync(s, ticket.id, { at: at1 }, staff.id); // el mismo aparato lo vuelve a mandar: no se repite
      await sync(s, ticket.id, { at: at1 + 30_000, manual: true }, 'otra-puerta');
      // Volver a mandar el mismo lote no duplica.
      await sync(s, ticket.id, { at: at1 + 30_000, manual: true }, 'otra-puerta');

      const list = await review(s);
      expect(list.items).toHaveLength(1);
      expect(list.items[0].ticketId).toBe(ticket.id);
      expect(list.items[0].entries.map((e) => e.kind)).toEqual(['UNVERIFIED', 'MANUAL']);
      expect(list.items[0].entries[0]).toMatchObject({
        gate: 'Puerta Norte',
        staff: 'puertero Prueba',
      });
    });

    it('dos puertas con la firma buena: una quema, la otra sale repetida y el panel enseña las dos', async () => {
      const { s, ticket, live } = await bought();
      await sync(s, ticket.id, { at: Date.now() - 30_000, signature: live(Date.now() - 30_000) });
      await sync(s, ticket.id, { signature: live() }, 'otra-puerta');
      const list = await review(s);
      expect(list.items[0].entries.map((e) => e.kind)).toEqual(['VERIFIED', 'DUPLICATE']);
    });

    it('después de «sin comprobar», en línea avisa y decide el personal; no queda libre para entrar muchas veces', async () => {
      const { s, ticket } = await bought();
      await sync(s, ticket.id);
      const online = (confirmUnverified?: boolean) =>
        access.scanTicket({
          ...gate(s),
          ticketCode: ticket.code,
          eventId: s.event.id,
          confirmUnverified,
        });
      await expect(online()).rejects.toMatchObject({
        status: 400,
        response: expect.objectContaining({
          code: 'TICKET_ENTERED_UNVERIFIED',
          message: 'Ya entró una vez sin comprobar. Revisa al cliente y decide',
        }),
      });
      expect((await ticketRow(ticket.id)).status).toBe('SOLD');
      await expect(online(true)).resolves.toMatchObject({ success: true, action: 'ENTRY' });
      await expect(online(true)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'TICKET_ALREADY_SCANNED' }),
      });
    });

    it('el comprador con su QR firmado entra sin aviso aunque alguien haya pasado antes sin comprobar', async () => {
      const { s, ticket } = await bought();
      await sync(s, ticket.id);
      await expect(
        access.scanTicket({
          ...gate(s),
          qrPayload: buildQrPayload(ticket.id, s.event.id, SECRET(), 0),
          eventId: s.event.id,
        })
      ).resolves.toMatchObject({ success: true, action: 'ENTRY' });
      expect((await review(s)).items).toHaveLength(1);
    });

    it('dejado pasar a mano con la firma vigente queda usado y anotado; la salida con firma vieja se rechaza', async () => {
      const { s, ana, ticket } = await bought();
      const beto = await person('beto');
      await give(ticket.id, ana, beto);
      const log = jest.fn(async () => undefined);
      const door = new AccessService(prisma as never, { log } as never);
      const own = await door.syncOfflineScans({
        ...gate(s),
        scans: [
          {
            ticketId: ticket.id,
            scannedAt: new Date().toISOString(),
            mode: 'ENTRY',
            manual: true,
            signature: signedAt(ticket.id, s.event.id, 1, Date.now()),
          } as never,
        ],
      });
      expect(own.accepted).toHaveLength(1);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'ticket.manual_let_in', userId: 'puerta-prueba' })
      );

      const stale = await sync(s, ticket.id, {
        mode: 'EXIT',
        signature: signedAt(ticket.id, s.event.id, 0, Date.now()),
      });
      expect(stale.accepted).toEqual([]);
      expect(stale.rejected).toEqual([{ ticketId: ticket.id, reason: 'TICKET_TRANSFERRED' }]);
    });

    it('el código del PDF o impreso leído sin red se sube por código y no quema el boleto', async () => {
      const { s, ticket } = await bought();
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [{ ticketCode: ticket.code, scannedAt: new Date().toISOString() } as never],
      });
      expect(synced.unverified).toHaveLength(1);
      expect(synced.accepted).toEqual([]);
      expect((await ticketRow(ticket.id)).status).toBe('SOLD');
      expect((await review(s)).items).toHaveLength(1);
    });

    it('un id o un código inventado no tumba el lote: lo demás sí se sube', async () => {
      const { s, ticket, live } = await bought();
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [
          { ticketId: `no-existe-${RUN}`, scannedAt: new Date().toISOString() },
          { ticketCode: `NO-EXISTE-${RUN}`, scannedAt: new Date().toISOString() },
          { ticketId: ticket.id, scannedAt: new Date().toISOString(), signature: live() },
        ] as never,
      });
      expect(synced.rejected).toHaveLength(2);
      expect(synced.accepted).toHaveLength(1);
      // Y en línea, un QR con un id inventado es un rechazo, no un error del servidor.
      await expect(
        access.scanTicket({
          ...gate(s),
          qrPayload: JSON.stringify({ v: 2, t: `no-existe-${RUN}`, e: s.event.id, s: 'v2.x' }),
        })
      ).rejects.toMatchObject({ status: 400 });
    });

    it('un pase a mano de un boleto que ya entró bien también se ve en el panel', async () => {
      const { s, ana, ticket } = await bought();
      const beto = await person('beto');
      await give(ticket.id, ana, beto);
      await sync(s, ticket.id, { signature: signedAt(ticket.id, s.event.id, 1, Date.now()) });
      const manual = await sync(s, ticket.id, { manual: true }, 'otra-puerta');
      expect(manual.unverified).toHaveLength(1);
      const list = await review(s);
      expect(list.items[0].entries.map((e) => e.kind)).toEqual(['VERIFIED', 'MANUAL']);
    });

    it('el QR bueno de otra función subido desde esta puerta no quema nada', async () => {
      const { s, ticket, live } = await bought();
      const otra = await seedEvent();
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [
          {
            ticketId: ticket.id,
            eventId: otra.event.id,
            scannedAt: new Date().toISOString(),
            signature: live(),
          } as never,
        ],
      });
      expect(synced.accepted).toEqual([]);
      expect(synced.rejected).toEqual([{ ticketId: ticket.id, reason: 'WRONG_EVENT' }]);
      expect((await ticketRow(ticket.id)).status).toBe('SOLD');
    });

    it('un código de otra función no queda «sin comprobar» ni frena después a su comprador', async () => {
      const { s, ticket } = await bought();
      const otraFuncion = await prisma.event.create({
        data: {
          slug: `otra-${RUN}-${s.event.id}`,
          organizationId: s.org.id,
          venueId: s.event.venueId,
          title: 'Otra función',
          startsAt: new Date(Date.now() + 60 * 60_000),
          timezone: 'America/Mexico_City',
          totalCapacity: 100,
        },
      });
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [
          {
            ticketCode: ticket.code,
            eventId: otraFuncion.id,
            scannedAt: new Date().toISOString(),
          } as never,
        ],
      });
      expect(synced.unverified).toEqual([]);
      expect(synced.rejected).toEqual([{ ticketId: ticket.id, reason: 'WRONG_EVENT' }]);
      expect((await review(s)).items).toEqual([]);
      await expect(
        access.scanTicket({ ...gate(s), ticketCode: ticket.code, eventId: s.event.id })
      ).resolves.toMatchObject({ success: true, action: 'ENTRY' });
    });

    it('el código de otra organización es «no encontrado»: ni id ni registro', async () => {
      const { s } = await bought();
      const ajeno = await bought();
      await give(ajeno.ticket.id, ajeno.ana, await person('beto'));
      const fila = await ticketRow(ajeno.ticket.id);
      const antes = await prisma.ticketScan.count({ where: { ticketId: ajeno.ticket.id } });
      const synced = await access.syncOfflineScans({
        ...gate(s),
        scans: [{ ticketCode: fila.code, scannedAt: new Date().toISOString() } as never],
      });
      expect(synced.rejected).toEqual([{ ticketId: '', reason: 'Ticket not found' }]);
      expect(synced.unverified).toEqual([]);
      expect(await prisma.ticketScan.count({ where: { ticketId: ajeno.ticket.id } })).toBe(antes);
    });

    it('volver a mandar una entrada buena no la cuenta como repetida', async () => {
      const { s, ticket, live } = await bought();
      const at = Date.now() - 5_000;
      await sync(s, ticket.id, { at, signature: live(at) });
      const again = await sync(s, ticket.id, { at, signature: live(at) });
      expect(again.accepted).toHaveLength(1);
      expect(again.conflicts).toEqual([]);
      expect((await review(s)).items).toEqual([]);
    });
  });

  it('volver a mandar los boletos no le entrega a quien regaló uno su código nuevo', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { order, ticket } = await purchase(s, ana);
    const kept = await prisma.ticket.create({
      data: {
        code: `TH-${RUN}-conserva`,
        eventId: s.event.id,
        offerId: s.offer.id,
        status: 'SOLD',
        orderItemId: order.items[0].id,
        buyerEmail: ana.email,
      },
    });
    await give(ticket.id, ana, beto);
    const fresh = (await ticketRow(ticket.id)).code;

    const sent: string[] = [];
    const printed: string[] = [];
    const processor = new NotificationProcessor(
      prisma as never,
      {
        sendDocument: async (_to: string, document: unknown) => {
          sent.push(JSON.stringify(document));
        },
      } as never,
      {
        buildPdfBuffer: async (data: { tickets: { code: string }[] }) => {
          printed.push(...data.tickets.map((t) => t.code));
          return Buffer.from('pdf');
        },
      } as never,
      { get: () => undefined } as never,
      { add: async () => undefined, client: { set: async () => 'OK', del: async () => 1 } } as never
    );
    for (const type of ['order.confirmation', 'ticket.pdf'] as const) {
      await processor.handle({ data: { type, orderId: order.id, email: ana.email } } as never);
    }
    expect(sent.join()).toContain(kept.code);
    expect(sent.join()).not.toContain(fresh);
    expect(printed).toEqual([kept.code]);
  });

  it('si quien recibió el boleto borra su cuenta, quien lo regaló no lo recupera', async () => {
    const s = await seedEvent();
    const ana = await person('ana');
    const beto = await person('beto');
    const { order, ticket } = await purchase(s, ana);
    await give(ticket.id, ana, beto);
    // Lo que deja la baja: el boleto sin nombre ni correo.
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { buyerEmail: null, buyerName: null },
    });
    const now = await ticketRow(ticket.id);
    expect(JSON.stringify(await orders.getWalletForUser(ana.id))).not.toContain(now.code);
    expect(JSON.stringify(await orders.listForUser(ana.id))).not.toContain(now.code);
    expect(
      await statusOf(() =>
        access.getQrForTicket(ticket.id, { sub: ana.id, email: ana.email, role: 'CUSTOMER' })
      )
    ).toBe(403);
    const link = await orders.mintShareLink(order.id);
    const byLink = await orders.getForRequester(order.publicId, { accessToken: link.accessToken });
    expect(JSON.stringify(byLink)).not.toContain(now.code);
  });
});
