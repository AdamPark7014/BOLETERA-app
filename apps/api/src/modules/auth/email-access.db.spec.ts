import { JwtService } from '@nestjs/jwt';
import { PrismaClient, UserRole } from '@prisma/client';
import { initDefaultProviders } from '@boletera/payments';
import { AccessService } from '../access/access.service';
import { OrdersService } from '../orders/orders.service';
import { TicketTransferService } from '../ticket-transfer/ticket-transfer.service';
import { AccountDeletionService } from './account-deletion.service';
import { AuthService } from './auth.service';
import { EmailCodeLoginService } from './email-code-login.service';
import { InvitationsService } from './invitations.service';
import { clearAuthCache, JwtStrategy } from './jwt.strategy';
import { SessionRefreshService } from './session-refresh.service';
import { MembershipsService } from '../memberships/memberships.service';
import { SeasonService } from '../season/season.service';

/**
 * Nada se entrega por coincidencia de correo si la cuenta no probó que el correo es suyo (25-12-2026).
 *
 * Contra Postgres de verdad: Prisma traduce `equals` sin distinguir mayúsculas a ILIKE sin escapar, así que `%` y `_`
 * eran comodines y un mock no lo reproduce. Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (`_test`)
 * con las migraciones aplicadas.
 *
 *   HOLD_CLAIM_DB_URL=postgresql://…@127.0.0.1:5432/x_test node node_modules/jest/bin/jest.js email-access.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(40_000);

process.env.JWT_SECRET = process.env.JWT_SECRET || 'j'.repeat(64);
process.env.TICKET_QR_SECRET = process.env.TICKET_QR_SECRET || 'q'.repeat(64);

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const DOM = `eac-${RUN}.test`;
const PASS = `Prueba-${RUN}`;
const at = (name: string) => `${name}@${DOM}`;

/** Redis en memoria con la semántica que usan el código por correo y la renovación de sesión. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    isReady: true,
    acquireLock: async (key: string) => {
      if (store.has(key)) return 'TAKEN';
      store.set(key, '1');
      return 'ACQUIRED';
    },
    incrementWithTtl: async (key: string, amount: number) => {
      const next = Number(store.get(key) ?? 0) + amount;
      store.set(key, String(next));
      return next;
    },
    setJson: async (key: string, value: unknown) => {
      store.set(key, JSON.stringify(value));
      return true;
    },
    getJson: async (key: string) => {
      const raw = store.get(key);
      return raw ? JSON.parse(raw) : null;
    },
    del: async (key: string) => {
      store.delete(key);
    },
  };
}

/** Cualquier método responde bien: avisos y auditoría no importan aquí. */
function anything(overrides: Record<string, unknown> = {}) {
  return new Proxy(overrides, {
    get: (target, prop: string) => {
      if (prop === 'then') return undefined;
      if (!(prop in target)) target[prop] = jest.fn(async () => undefined);
      return target[prop];
    },
  }) as never;
}

suite('Correo sin verificar: nada se entrega por coincidencia · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

  const jwt = new JwtService({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '2h' } });
  const redis = fakeRedis();
  const inbox: Array<{ to: string; text?: string }> = [];
  const mail = {
    send: async (message: { to: string; text?: string }) => {
      inbox.push(message);
    },
  };
  const notifications = anything();
  const audit = anything();

  let auth: AuthService;
  let codes: EmailCodeLoginService;
  let orders: OrdersService;
  let transfers: TicketTransferService;
  let access: AccessService;
  let deletion: AccountDeletionService;
  let strategy: JwtStrategy;
  let refresher: SessionRefreshService;

  beforeAll(() => {
    initDefaultProviders();
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    auth = new AuthService(
      prisma as never,
      jwt,
      notifications,
      new InvitationsService(prisma as never),
      { effectivePermissions: async () => new Set<string>() } as never
    );
    codes = new EmailCodeLoginService(prisma as never, redis as never, mail as never, auth);
    orders = new OrdersService(
      prisma as never,
      {
        calculatePrice: async ({ quantity }: { quantity: number }) => ({
          subtotal: 100 * quantity,
          fees: 0,
          taxes: 0,
          total: 100 * quantity,
          discount: 0,
          lines: [],
          breakdown: { appliedRules: [] },
        }),
      } as never,
      anything({
        analyzeFraud: async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 }),
      }),
      notifications,
      audit,
      anything({ loyaltyChargeCode: async () => null }),
      anything(),
      { buildPdfBuffer: async () => Buffer.from('pdf') } as never,
      { stampOrderInvoice: async () => ({ uuid: 'cfdi-prueba' }) } as never,
      anything(),
      anything({ holdsHaveQueuePass: async () => true }),
      anything({ isSaleClosed: async () => false, isGated: async () => false })
    );
    transfers = new TicketTransferService(prisma as never, audit, notifications);
    access = new AccessService(prisma as never, audit);
    deletion = new AccountDeletionService(prisma as never, {} as never, audit, codes);
    strategy = new JwtStrategy(prisma as never);
    refresher = new SessionRefreshService(jwt, prisma as never, redis as never, auth);
  });

  afterAll(async () => {
    if (!prisma) return;
    const userIds = new Set<string>(
      (
        await prisma.user.findMany({
          where: { email: { endsWith: '.test' } },
          select: { id: true, email: true },
        })
      )
        .filter((u) => u.email.includes(RUN))
        .map((u) => u.id)
    );
    for (const id of orgs) {
      const events = await prisma.event.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      const eventIds = events.map((e) => e.id);
      const found = await prisma.order.findMany({
        where: { organizationId: id },
        select: { userId: true, paymentId: true },
      });
      found.forEach((o) => userIds.add(o.userId));
      await prisma.ticketTransfer.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } });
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
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
    }
    await prisma.auditEvent.deleteMany({ where: { userId: { in: [...userIds] } } });
    await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
    for (const id of orgs)
      await prisma.organization.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 180_000);

  async function seedEvent() {
    seq += 1;
    const slug = `eac-${RUN}-${seq}`;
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
        startsAt: new Date(Date.now() + 30 * 86_400_000),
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
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    return { org, event, offer };
  }
  type Seed = Awaited<ReturnType<typeof seedEvent>>;

  async function makeUser(email: string, data: Record<string, unknown> = {}) {
    return prisma.user.create({
      data: { email, firstName: 'Persona', lastName: 'Prueba', ...data },
    });
  }

  /** Compra ya pagada, escrita directo en la base: boletos SOLD a nombre de `email`, orden de `userId`. */
  async function purchase(s: Seed, userId: string, email: string) {
    seq += 1;
    const order = await prisma.order.create({
      data: {
        publicId: `EAC-${RUN}-${seq}`,
        organizationId: s.org.id,
        eventId: s.event.id,
        userId,
        buyerEmail: email,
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
        code: `EAC-${RUN}-${seq}-T`,
        eventId: s.event.id,
        offerId: s.offer.id,
        status: 'SOLD',
        orderItemId: order.items[0].id,
        buyerEmail: email,
      },
    });
    return { order, ticket };
  }

  /** Compra por la ruta real (`createOrder`), con o sin sesión; efectivo de taquilla para que quede pagada. */
  async function buy(s: Seed, buyerEmail: string, userId?: string) {
    seq += 1;
    await prisma.ticket.create({
      data: {
        code: `EAC-${RUN}-${seq}-H`,
        eventId: s.event.id,
        offerId: s.offer.id,
        status: 'HELD',
      },
    });
    const hold = await prisma.seatHold.create({
      data: {
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity: 1,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const created = (await orders.createOrder({
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: [hold.id],
      buyerName: 'Persona Prueba',
      buyerEmail,
      userId,
      actorUserId: userId,
      paymentMethod: 'CASH',
      channel: 'TAQUILLA' as never,
      idempotencyKey: `${RUN}-${seq}`,
    } as never)) as unknown as { publicId: string };
    return prisma.order.findUniqueOrThrow({
      where: { publicId: created.publicId },
      include: { items: { include: { tickets: true } } },
    });
  }

  async function register(email: string) {
    return auth.register({ email, password: PASS, firstName: 'Persona', lastName: 'Prueba' });
  }

  async function codeFor(email: string) {
    redis.store.clear();
    const before = inbox.length;
    await codes.requestCode(email);
    const message = inbox.slice(before).at(-1);
    return String(message?.text ?? '').match(/\b\d{6}\b/)?.[0] ?? '';
  }

  const enterWithCode = async (email: string) => codes.verifyCode(email, await codeFor(email));

  const walletCodes = async (userId: string) =>
    (await orders.getWalletForUser(userId)).events.flatMap((e) => e.tickets.map((t) => t.code));

  const listedIds = async (userId: string) => (await orders.listForUser(userId)).map((o) => o.id);

  const tokenAlive = async (token: string) => {
    clearAuthCache();
    return strategy.validate(jwt.verify(token)).then(
      () => true,
      () => false
    );
  };

  const statusOf = async (work: () => Promise<unknown>) => {
    try {
      await work();
      return 200;
    } catch (error) {
      return (error as { getStatus?: () => number }).getStatus?.() ?? 500;
    }
  };

  // ==================== Registro con contraseña ====================

  it('registro con contraseña: sin verificar, lo que coincide por correo no se entrega por ninguna vía', async () => {
    const s = await seedEvent();
    const email = at('sin-verificar');
    const friend = await makeUser(at('amiga'));
    const { order, ticket } = await purchase(s, friend.id, email);
    const gift = await purchase(s, friend.id, friend.email);
    const offered = await transfers.initiate({
      ticketId: gift.ticket.id,
      fromUserId: friend.id,
      toEmail: email,
    });

    const session = await register(email);
    const me = session.user.id;
    const requester = { userId: me, email };

    expect(await walletCodes(me)).toEqual([]);
    expect(await listedIds(me)).toEqual([]);
    expect(await statusOf(() => orders.getForRequester(order.publicId, requester))).toBe(403);
    expect(await statusOf(() => orders.getQrCodesForOrder(order.publicId, requester))).toBe(403);
    expect(await statusOf(() => orders.getWalletForOrder(order.publicId, requester))).toBe(403);
    expect(await statusOf(() => orders.buildTicketsPdf(order.publicId, requester))).toBe(403);
    // CLABE, reenvío y reintento de pago pasan por aquí.
    expect(await statusOf(() => orders.authorizeBuyerAction(order.publicId, requester))).toBe(403);
    expect(
      await statusOf(() =>
        orders.requestCfdiForBuyer(order.publicId, me, {
          receptorRfc: 'XAXX010101000',
          receptorNombre: 'X',
        })
      )
    ).toBe(403);
    expect(
      await statusOf(() => access.getQrForTicket(ticket.id, { sub: me, email, role: 'CUSTOMER' }))
    ).toBe(403);
    expect((await transfers.listByUser(me)).received).toEqual([]);
    expect(await statusOf(() => transfers.accept(offered.transferCode, me))).toBe(403);

    // Con el código, todo eso ya es suyo.
    const verified = await enterWithCode(email);
    expect(verified.user.id).toBe(me);
    expect(await walletCodes(me)).toEqual([ticket.code]);
    expect(await listedIds(me)).toEqual([order.id]);
    expect(await statusOf(() => orders.getQrCodesForOrder(order.publicId, requester))).toBe(200);
    expect((await transfers.listByUser(me)).received).toHaveLength(1);
    expect(await statusOf(() => transfers.accept(offered.transferCode, me))).toBe(200);
  });

  it('registrarse a media compra no frena la compra: lo que compra ya con sesión es suyo sin código', async () => {
    const s = await seedEvent();
    const session = await register(at('a-media-compra'));
    const me = session.user.id;

    const own = await buy(s, at('a-media-compra'), me);
    // En el pago escribió otro correo (el de su oficina): sigue siendo su compra.
    const other = await buy(s, at('otro-correo'), me);

    expect(own.userId).toBe(me);
    expect(other.userId).toBe(me);
    const mine = [...own.items, ...other.items].flatMap((i) => i.tickets.map((t) => t.code)).sort();
    expect((await walletCodes(me)).sort()).toEqual(mine);
    expect((await listedIds(me)).sort()).toEqual([own.id, other.id].sort());
    for (const order of [own, other]) {
      const seen = await orders.getForRequester(order.publicId, {
        userId: me,
        email: at('a-media-compra'),
      });
      expect(seen.items[0].tickets[0].code).toBe(order.items[0].tickets[0].code);
    }
  });

  // ==================== Apropiación previa ====================

  it('quien registró un correo ajeno no recibe las compras; al entrar la dueña mueren su contraseña y sus sesiones', async () => {
    const s = await seedEvent();
    const email = at('duena');
    const intruder = await register(email);

    const order = await buy(s, email);
    const code = order.items[0].tickets[0].code;
    expect(order.userId).not.toBe(intruder.user.id);
    expect(await walletCodes(intruder.user.id)).toEqual([]);
    expect(await listedIds(intruder.user.id)).toEqual([]);

    const owner = await enterWithCode(email);
    expect(owner.user.id).toBe(intruder.user.id);
    expect(await walletCodes(owner.user.id)).toEqual([code]);
    expect(await listedIds(owner.user.id)).toEqual([order.id]);
    // La compra ya es suya de verdad: puede regalar el boleto.
    expect(
      await statusOf(() =>
        transfers.initiate({
          ticketId: order.items[0].tickets[0].id,
          fromUserId: owner.user.id,
          toEmail: at('regalo'),
        })
      )
    ).toBe(200);

    await expect(auth.login(email, PASS)).rejects.toThrow();
    expect(await tokenAlive(intruder.accessToken)).toBe(false);
    await expect(refresher.refresh(intruder.refreshToken)).rejects.toThrow();
    expect(await tokenAlive(owner.accessToken)).toBe(true);
  });

  it('restablecer la contraseña prueba el correo: queda verificado y ve sus compras', async () => {
    const s = await seedEvent();
    const email = at('restablece');
    const friend = await makeUser(at('amiga-2'));
    const { ticket } = await purchase(s, friend.id, email);
    const session = await register(email);
    const me = session.user.id;

    const enqueue = (notifications as unknown as { enqueueEmail: jest.Mock }).enqueueEmail;
    await auth.forgotPassword(email);
    const resetUrl = new URL(enqueue.mock.calls.at(-1)![0].data.resetUrl);
    await auth.resetPassword(resetUrl.searchParams.get('token')!, email, `${PASS}-nueva`);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(row.emailVerified).toBe(true);
    expect(await walletCodes(me)).toEqual([ticket.code]);
    await expect(auth.login(email, `${PASS}-nueva`)).resolves.toBeDefined();
  });

  it('pedir el enlace de la contraseña no le cierra las sesiones a nadie', async () => {
    const email = at('pide-enlace');
    const user = await makeUser(email, { updatedAt: new Date(Date.now() - 2 * 3_600_000) });
    const open = jwt.sign({
      sub: user.id,
      email,
      role: 'CUSTOMER',
      iat: Math.floor(Date.now() / 1000) - 3600,
    });
    expect(await tokenAlive(open)).toBe(true);
    await auth.forgotPassword(email);
    expect(await tokenAlive(open)).toBe(true);
  });

  it('a quien se le quitó la contraseña al verificar puede poner otra con «Olvidé la contraseña»', async () => {
    const email = at('sin-clave');
    const session = await register(email);
    await enterWithCode(email);
    await expect(auth.login(email, PASS)).rejects.toMatchObject({ status: 401 });

    const enqueue = (notifications as unknown as { enqueueEmail: jest.Mock }).enqueueEmail;
    enqueue.mockClear();
    await auth.forgotPassword(email);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const resetUrl = new URL(enqueue.mock.calls[0][0].data.resetUrl);
    await auth.resetPassword(resetUrl.searchParams.get('token')!, email, `${PASS}-otra`);
    await expect(auth.login(email, `${PASS}-otra`)).resolves.toMatchObject({
      user: { id: session.user.id },
    });
    await expect(auth.me(session.user.id)).resolves.toMatchObject({
      emailVerificationRequired: false,
    });
  });

  // ==================== Proveedores ====================

  function fakeProvider(profile: Record<string, unknown>) {
    process.env.GOOGLE_CLIENT_ID = 'id-de-prueba';
    process.env.GOOGLE_CLIENT_SECRET = 'secreto-de-prueba';
    process.env.MICROSOFT_CLIENT_ID = 'id-de-prueba';
    process.env.MICROSOFT_CLIENT_SECRET = 'secreto-de-prueba';
    process.env.MICROSOFT_TENANT_ID = '11111111-2222-3333-4444-555555555555';
    return jest.spyOn(global, 'fetch').mockImplementation(
      async (input) =>
        ({
          ok: true,
          json: async () => (String(input).includes('token') ? { access_token: 'a' } : profile),
        }) as Response
    );
  }

  it('Google web con email_verified=false no verifica ni entra', async () => {
    const email = at('google-sin-verificar');
    const spy = fakeProvider({ sub: `g-${RUN}`, email, email_verified: false });
    try {
      await expect(auth.loginWithOauth('google', 'x', 'http://localhost/cb')).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    const row = await prisma.user.findFirst({ where: { email, emailVerified: true } });
    expect(row).toBeNull();
  });

  it('Microsoft no cuenta como prueba del correo, ni abre una cuenta de compras sin verificar', async () => {
    const s = await seedEvent();
    const spy = fakeProvider({ id: `m-${RUN}`, mail: at('microsoft') });
    try {
      const session = await auth.loginWithOauth('microsoft', 'x', 'http://localhost/cb');
      const row = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id } });
      expect(row.emailVerified).toBe(false);
    } finally {
      spy.mockRestore();
    }

    const guest = await buy(s, at('invitada'));
    const spy2 = fakeProvider({ id: `m2-${RUN}`, mail: at('invitada') });
    try {
      await expect(auth.loginWithOauth('microsoft', 'x', 'http://localhost/cb')).rejects.toThrow();
    } finally {
      spy2.mockRestore();
    }
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: guest.userId } })).emailVerified
    ).toBe(false);
  });

  // ==================== Lo que quien registró el correo deja puesto ====================

  const userRow = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

  it('al verificar se quitan los Google o Apple que otra persona haya ligado a la cuenta', async () => {
    const email = at('identidad-ajena');
    const intruder = await register(email);
    await prisma.userIdentity.create({
      data: {
        userId: intruder.user.id,
        provider: 'google',
        subject: `ajeno-${RUN}`,
        email: at('otra-persona'),
      },
    });
    await enterWithCode(email);
    expect(await prisma.userIdentity.count({ where: { userId: intruder.user.id } })).toBe(0);
  });

  it('una invitación de personal no se aplica a una cuenta sin el correo verificado', async () => {
    const s = await seedEvent();
    const email = at('invitado-equipo');
    const account = await register(email);
    await prisma.orgInvitation.create({
      data: {
        organizationId: s.org.id,
        email,
        role: 'SCANNER',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const invitations = new InvitationsService(prisma as never);
    await invitations.applyPendingInvitation(await userRow(account.user.id));
    expect((await userRow(account.user.id)).role).toBe('CUSTOMER');

    await enterWithCode(email);
    await invitations.applyPendingInvitation(await userRow(account.user.id));
    expect((await userRow(account.user.id)).role).toBe('SCANNER');
  });

  it('Microsoft no abre por correo una cuenta de comprador, ni verificada; el personal sí entra', async () => {
    const email = at('ms-verificada');
    await register(email);
    await enterWithCode(email);
    const staffEmail = at('ms-personal');
    await makeUser(staffEmail, { role: UserRole.SCANNER });

    const intruder = fakeProvider({ id: `intruso-${RUN}`, mail: email });
    try {
      await expect(auth.loginWithOauth('microsoft', 'x', 'http://localhost/cb')).rejects.toThrow();
    } finally {
      intruder.mockRestore();
    }
    const staff = fakeProvider({ id: `ms-staff-${RUN}`, mail: staffEmail });
    try {
      const session = await auth.loginWithOauth('microsoft', 'x', 'http://localhost/cb');
      expect(session.user.role).toBe('SCANNER');
    } finally {
      staff.mockRestore();
    }
  });

  it('si el correo se verifica a media entrada con contraseña, esa sesión nace sin valor', async () => {
    const email = at('carrera');
    const account = await register(email);
    // El objeto real del módulo: el `import * as` del servicio lo lee por getter.
    const bcrypt = jest.requireActual<typeof import('bcrypt')>('bcrypt');
    const spy = jest.spyOn(bcrypt, 'compare').mockImplementationOnce((async () => {
      await enterWithCode(email);
      return true;
    }) as never);
    try {
      const stale = await auth.login(email, PASS);
      expect(await tokenAlive(stale.accessToken)).toBe(false);
    } finally {
      spy.mockRestore();
    }
    // Tampoco revive lo anterior: el sello de acceso no regresa `updatedAt` a antes de verificar.
    const row = await userRow(account.user.id);
    expect(row.updatedAt.getTime()).toBeGreaterThanOrEqual(row.emailVerifiedAt!.getTime() - 1000);
  });

  it('el abono de caja a un correo registrado sin probar espera a su dueña', async () => {
    const s = await seedEvent();
    const email = at('abono');
    const squatter = await register(email);
    const pass = await prisma.seasonPass.create({
      data: {
        organizationId: s.org.id,
        name: 'Temporada',
        slug: `temporada-${RUN}`,
        seasonLabel: '2027',
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 90 * 86_400_000),
        price: '500.00',
      },
    });
    const seasons = new SeasonService(prisma as never, audit);
    const sold = await seasons.sellAtCounter(s.org.id, pass.id, {
      buyerEmail: email,
      buyerName: 'Persona Prueba',
    });
    expect(sold.userId).toBeNull();
    await enterWithCode(email);
    const mine = await prisma.seasonPassPurchase.findUniqueOrThrow({ where: { id: sold.id } });
    expect(mine.userId).toBe(squatter.user.id);
  });

  it('la membresía de caja pide que la cuenta confirme antes su correo', async () => {
    const s = await seedEvent();
    const email = at('membresia');
    await register(email);
    const plan = await prisma.membershipPlan.create({
      data: {
        organizationId: s.org.id,
        name: 'Socios',
        slug: `socios-${RUN}`,
        tier: 'BASE',
        price: '900.00',
      },
    });
    const memberships = new MembershipsService(prisma as never, audit);
    const actor = { userId: undefined } as never;
    await expect(
      memberships.enroll(s.org.id, { planId: plan.id, userEmail: email }, actor)
    ).rejects.toMatchObject({ status: 409 });
    await enterWithCode(email);
    await expect(
      memberships.enroll(s.org.id, { planId: plan.id, userEmail: email }, actor)
    ).resolves.toBeDefined();
  });

  it('una compra apartada que quedó sin reclamar se recupera al volver a entrar', async () => {
    const s = await seedEvent();
    const email = at('rezagada');
    const session = await register(email);
    await enterWithCode(email);
    const holding = await makeUser(`guest-rezagada-${RUN}@guest.invalid`);
    const { order } = await purchase(s, holding.id, email);
    await enterWithCode(email);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).userId).toBe(
      session.user.id
    );
  });

  // ==================== Exentos ====================

  it('personal y cuentas de revisión entran sin código, conservan su contraseña y no reciben nada por correo', async () => {
    const s = await seedEvent();
    const staffEmail = at('puerta');
    const hash = await (await import('bcrypt')).hash(PASS, 10);
    await makeUser(staffEmail, { password: hash, role: UserRole.SCANNER });
    const friend = await makeUser(at('amiga-3'));
    await purchase(s, friend.id, staffEmail);

    const staff = await auth.login(staffEmail, PASS);
    expect(await walletCodes(staff.user.id)).toEqual([]);
    expect(await listedIds(staff.user.id)).toEqual([]);
    await enterWithCode(staffEmail);
    await expect(auth.login(staffEmail, PASS)).resolves.toBeDefined();
    expect(await tokenAlive(staff.accessToken)).toBe(true);

    const reviewEmail = at('revision');
    process.env.REVIEW_ACCOUNT_EMAILS = ` ${reviewEmail.toUpperCase()} `;
    try {
      const reviewer = await register(reviewEmail);
      await enterWithCode(reviewEmail);
      await expect(auth.login(reviewEmail, PASS)).resolves.toBeDefined();
      expect(await tokenAlive(reviewer.accessToken)).toBe(true);
    } finally {
      delete process.env.REVIEW_ACCOUNT_EMAILS;
    }
  });

  // ==================== Comodines ====================

  it('un correo con % no alcanza boletos, claves ni órdenes ajenas, ni antes ni después de verificarlo', async () => {
    const s = await seedEvent();
    const domain = `comodin-${RUN}.test`;
    // Las cuentas con comodín se abren antes que la de la víctima: así pasan el «ese correo ya tiene cuenta».
    const wild = await register(`%@${domain}`);
    const email = `v%@${domain}`;
    const second = await register(email);
    const victim = await makeUser(`victima@${domain}`);
    const { order } = await purchase(s, victim.id, victim.email);

    expect(await walletCodes(wild.user.id)).toEqual([]);
    await deletion.deleteAccount(wild.user.id, { password: PASS, confirmar: true });
    let kept = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(kept.buyerEmail).toBe(victim.email);

    await enterWithCode(email);
    expect(await walletCodes(second.user.id)).toEqual([]);
    expect(await listedIds(second.user.id)).toEqual([]);
    await deletion.deleteAccount(second.user.id, { code: await codeFor(email), confirmar: true });
    kept = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(kept.buyerEmail).toBe(victim.email);
  });

  it('% no cae en la cuenta más antigua al pedir código, entrar ni restablecer', async () => {
    const domain = `solo-${RUN}.test`;
    const hash = await (await import('bcrypt')).hash(PASS, 10);
    const oldest = await makeUser(`primera@${domain}`, { password: hash });

    redis.store.clear();
    const before = inbox.length;
    await codes.requestCode(`%@${domain}`);
    expect(inbox.length).toBe(before);
    await expect(auth.login(`%@${domain}`, PASS)).rejects.toThrow();
    await auth.forgotPassword(`%@${domain}`);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: oldest.id } });
    expect(row.passwordResetToken).toBeNull();
  });

  it('el guion bajo es una letra: ana_lopez no cae en la cuenta de ana.lopez al comprar de invitada', async () => {
    const s = await seedEvent();
    const dotted = await makeUser(at('ana.lopez'), { emailVerified: true });
    const order = await buy(s, at('ana_lopez'));
    expect(order.userId).not.toBe(dotted.id);
    expect(await walletCodes(dotted.id)).toEqual([]);
  });

  // ==================== El código ====================

  it('el código tiene tope de intentos y la respuesta no dice si el correo existe', async () => {
    const email = at('con-codigo');
    await register(email);
    redis.store.clear();
    const existing = await codes.requestCode(email);
    redis.store.clear();
    const missing = await codes.requestCode(at('no-existe'));
    expect(missing).toEqual(existing);

    const good = await codeFor(email);
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      await expect(codes.verifyCode(email, bad)).rejects.toThrow();
    }
    await expect(codes.verifyCode(email, good)).rejects.toThrow();
  });

  it('nadie puede registrar el dominio reservado de las compras apartadas', async () => {
    await expect(register(`guest-${RUN}@guest.invalid`)).rejects.toThrow();
  });
});
