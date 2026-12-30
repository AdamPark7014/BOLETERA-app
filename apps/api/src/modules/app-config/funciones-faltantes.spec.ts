import { JwtService } from '@nestjs/jwt';
import { AccessService } from '../access/access.service';
import { REFRESH_TOKEN_PURPOSE } from '../auth/auth.service';
import { SessionRefreshService } from '../auth/session-refresh.service';
import {
  BuyerOutreachService,
  buyerEmailsEnabled,
  isRealBuyerEmail,
} from '../buyer-outreach/buyer-outreach.service';
import { FavoritesService } from '../favorites/favorites.service';
import { walletEventView } from '../orders/orders.service';
import { normalizePushDevice } from '../push-devices/push-devices.service';
import { buildAppConfig, compareVersions, parseVersion } from './app-config';

/** Funciones que pidió la app para llegar a 10 (Adam, 20-12-2026). */

describe('Cartera: estado del evento', () => {
  const base = {
    id: 'e1',
    title: 'Concierto',
    startsAt: new Date('2027-01-10T03:00:00Z'),
    doorsAt: null,
    status: 'SCHEDULED',
    cancelledAt: null,
    cancellationReason: null,
    rescheduledFrom: null,
    venue: { id: 'v1', name: 'Foro' },
  };
  it('sin cambios no trae aviso', () => {
    expect(walletEventView(base).notice).toBeNull();
    expect(walletEventView(base).venue).toBe('Foro');
  });
  it('cancelado y reprogramado traen su aviso y el motivo', () => {
    const c = walletEventView({
      ...base,
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancellationReason: 'Lluvia',
    });
    expect(c).toMatchObject({ notice: 'CANCELLED', cancellationReason: 'Lluvia' });
    expect(walletEventView({ ...base, rescheduledFrom: new Date() }).notice).toBe('RESCHEDULED');
  });
});

describe('Puerta: puertas y deshacer entrada', () => {
  function setup(opts: { lastReason?: string | null; minutesAgo?: number; by?: string } = {}) {
    const scannedAt = new Date(Date.now() - (opts.minutesAgo ?? 1) * 60_000);
    const prisma = {
      event: {
        findUnique: jest.fn().mockResolvedValue({
          organizationId: 'org1',
          venueId: 'v1',
          metadata: { access: { gates: { z1: { label: 'Puerta A', allowedZones: ['VIP'] } } } },
        }),
      },
      accessZone: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'z1', name: 'Norte', slug: 'norte', capacity: 500 },
          { id: 'z2', name: 'Sur', slug: 'sur', capacity: null },
        ]),
      },
      offer: {
        findMany: jest.fn().mockResolvedValue([
          { zone: 'VIP', name: 'VIP' },
          { zone: 'vip', name: 'VIP preventa' },
          { zone: 'General', name: 'General' },
        ]),
      },
      ticket: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 't1', eventId: 'e1', status: 'USED', code: 'BLT-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ticketScan: {
        findFirst: jest.fn().mockResolvedValue(
          opts.lastReason === undefined || opts.lastReason !== 'NONE'
            ? {
                id: 's1',
                reason: opts.lastReason === undefined ? 'ENTRY' : opts.lastReason,
                scannedAt,
                scannedBy: opts.by ?? 'u1',
              }
            : null
        ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    const audit = { log: jest.fn() };
    const svc = new AccessService(prisma as never, audit as never);
    return { svc, prisma, audit };
  }
  const scope = { scannerOrganizationId: 'org1', scannerRole: 'SCANNER' };

  it('lista las puertas del recinto con su regla', async () => {
    const { svc } = setup();
    const r = await svc.listGates('e1', { organizationId: 'org1', role: 'SCANNER' });
    expect(r.gateRules).toBe(true);
    expect(r.gates[0]).toMatchObject({ id: 'z1', label: 'Puerta A', allowedZones: ['VIP'] });
    expect(r.gates[1]).toMatchObject({ id: 'z2', label: 'Sur', allowedZones: [] });
    // Cada zona una sola vez, aunque se venda con varias ofertas.
    expect(r.zones.map((z) => z.name)).toEqual(['VIP', 'General']);
  });

  it('otra organización no ve las puertas', async () => {
    const { svc } = setup();
    await expect(svc.listGates('e1', { organizationId: 'org2', role: 'SCANNER' })).rejects.toThrow(
      /otra organización/
    );
  });

  it('deshace una entrada: el boleto vuelve a SOLD y el escaneo queda como deshecho', async () => {
    const { svc, prisma, audit } = setup();
    const r = await svc.undoEntry({ eventId: 'e1', ticketId: 't1', userId: 'u1', ...scope });
    expect(r).toMatchObject({ ok: true, status: 'SOLD', undone: 'ENTRY' });
    expect(prisma.ticketScan.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', success: true },
      data: { success: false, reason: 'ENTRY_UNDONE' },
    });
    expect(prisma.ticket.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'SOLD' });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ticket.entry_undone' })
    );
  });

  it('un reingreso deshecho deja el boleto usado (sigue adentro desde antes)', async () => {
    const { svc, prisma } = setup({ lastReason: 'REENTRY' });
    const r = await svc.undoEntry({ eventId: 'e1', ticketId: 't1', userId: 'u1', ...scope });
    expect(r.status).toBe('USED');
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
  });

  it('no deshace una salida, ni después de 10 min, ni lo de otro portero', async () => {
    await expect(
      setup({ lastReason: 'EXIT' }).svc.undoEntry({
        eventId: 'e1',
        ticketId: 't1',
        userId: 'u1',
        ...scope,
      })
    ).rejects.toThrow(/no es una entrada/);
    await expect(
      setup({ minutesAgo: 11 }).svc.undoEntry({
        eventId: 'e1',
        ticketId: 't1',
        userId: 'u1',
        ...scope,
      })
    ).rejects.toThrow(/10 minutos/);
    await expect(
      setup({ by: 'otro' }).svc.undoEntry({ eventId: 'e1', ticketId: 't1', userId: 'u1', ...scope })
    ).rejects.toThrow(/Solo quien marcó/);
    // Un administrador sí puede deshacer lo de otro.
    await expect(
      setup({ by: 'otro' }).svc.undoEntry({
        eventId: 'e1',
        ticketId: 't1',
        userId: 'u1',
        scannerOrganizationId: 'org1',
        scannerRole: 'ADMIN',
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it('dos toques a la vez: el segundo no encuentra la entrada', async () => {
    const { svc, prisma } = setup();
    prisma.ticketScan.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      svc.undoEntry({ eventId: 'e1', ticketId: 't1', userId: 'u1', ...scope })
    ).rejects.toThrow(/ya se deshizo/);
  });
});

describe('Versión mínima de la app', () => {
  const env = {
    APP_MIN_VERSION_ANDROID: '2.1.0',
    APP_LATEST_VERSION_ANDROID: '2.3',
    APP_STORE_URL_ANDROID: 'https://play.google.com/store/apps/details?id=x',
  } as NodeJS.ProcessEnv;
  it('compara versiones como números', () => {
    expect(compareVersions(parseVersion('2.10')!, parseVersion('2.9.9')!)).toBe(1);
    expect(compareVersions(parseVersion('1.2')!, parseVersion('1.2.0')!)).toBe(0);
    expect(parseVersion('2.x')).toBeNull();
  });
  it('pide actualizar debajo de la mínima y avisa debajo de la última', () => {
    expect(buildAppConfig({ platform: 'android', version: '2.0.9' }, env).status).toBe(
      'UPDATE_REQUIRED'
    );
    expect(buildAppConfig({ platform: 'android', version: '2.2' }, env).status).toBe(
      'UPDATE_AVAILABLE'
    );
    expect(buildAppConfig({ platform: 'android', version: '2.3.0' }, env).status).toBe('OK');
    // Sin mínima configurada (iOS) nunca obliga.
    expect(buildAppConfig({ platform: 'ios', version: '0.1' }, env).status).toBe('OK');
    expect(buildAppConfig({}, env).status).toBeNull();
  });
});

describe('Renovar sesión', () => {
  const jwt = new JwtService({ secret: 'secreto-de-prueba-de-32-caracteres!!' });
  const user = {
    id: 'u1',
    email: 'a@b.mx',
    firstName: 'A',
    lastName: 'B',
    role: 'CUSTOMER',
    organizationId: null,
    active: true,
    updatedAt: new Date(Date.now() - 3600_000),
  };
  function setup(u: object | null = user) {
    const used = new Set<string>();
    const redis = {
      acquireLock: jest.fn(async (k: string) => {
        if (used.has(k)) return 'TAKEN';
        used.add(k);
        return 'ACQUIRED';
      }),
    };
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(u) } };
    const auth = { issueSession: jest.fn().mockResolvedValue({ accessToken: 'nuevo' }) };
    const svc = new SessionRefreshService(jwt, prisma as never, redis as never, auth as never);
    return { svc, auth };
  }
  const token = (extra: object = {}) =>
    jwt.sign(
      { sub: 'u1', purpose: REFRESH_TOKEN_PURPOSE, jti: 'j1', ...extra },
      { expiresIn: '30d' }
    );

  it('cambia el token una sola vez', async () => {
    const { svc } = setup();
    const t = token();
    await expect(svc.refresh(t)).resolves.toEqual({ accessToken: 'nuevo' });
    await expect(svc.refresh(t)).rejects.toThrow(/venció/);
  });
  it('un token de acceso no sirve para renovar', async () => {
    const { svc } = setup();
    await expect(svc.refresh(jwt.sign({ sub: 'u1' }))).rejects.toThrow(/venció/);
  });
  it('«cerrar sesión en todos» (updatedAt nuevo) o la cuenta dada de baja lo invalidan', async () => {
    await expect(
      setup({ ...user, updatedAt: new Date(Date.now() + 120_000) }).svc.refresh(token())
    ).rejects.toThrow(/venció/);
    await expect(setup({ ...user, active: false }).svc.refresh(token())).rejects.toThrow(/venció/);
  });
});

describe('Favoritos', () => {
  function setup() {
    const prisma = {
      event: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      wishlist: {
        count: jest.fn().mockResolvedValue(0),
        upsert: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    return { svc: new FavoritesService(prisma as never), prisma };
  }
  it('no deja guardar un borrador ni un evento privado', async () => {
    const { svc, prisma } = setup();
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'DRAFT', metadata: null });
    await expect(svc.add('u1', 'e1')).rejects.toThrow(/no encontrado/);
    prisma.event.findUnique.mockResolvedValueOnce({
      status: 'SCHEDULED',
      metadata: { visibility: 'private' },
    });
    await expect(svc.add('u1', 'e1')).rejects.toThrow(/no encontrado/);
    expect(prisma.wishlist.upsert).not.toHaveBeenCalled();
  });
  it('guarda un evento publicado y junta los del teléfono sin duplicar', async () => {
    const { svc, prisma } = setup();
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'SCHEDULED', metadata: null });
    await expect(svc.add('u1', 'e1')).resolves.toMatchObject({ saved: true });
    prisma.event.findMany.mockResolvedValueOnce([
      { id: 'e1', status: 'SCHEDULED', metadata: null },
      { id: 'e2', status: 'DRAFT', metadata: null },
    ]);
    await svc.merge('u1', ['e1', 'e1', 'e2', 42]);
    expect(prisma.wishlist.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'u1', eventId: 'e1' }],
      skipDuplicates: true,
    });
  });
});

describe('Teléfonos para avisos', () => {
  it('normaliza plataforma y rechaza tokens raros', () => {
    expect(normalizePushDevice({ platform: 'ios', token: 'a'.repeat(64) })).toMatchObject({
      platform: 'IOS',
      appVersion: null,
    });
    expect(() => normalizePushDevice({ platform: 'web', token: 'a'.repeat(64) })).toThrow();
    expect(() => normalizePushDevice({ platform: 'ANDROID', token: 'corto' })).toThrow();
  });
});

describe('Avisos y cortesías por correo: nada sale sin el candado', () => {
  function setup() {
    const prisma = {
      event: { findUnique: jest.fn().mockResolvedValue({ id: 'e1', title: 'Show', slug: 'show' }) },
      ticket: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { buyerEmail: 'Ana@Mail.com' },
            { buyerEmail: 'ana@mail.com' },
            { buyerEmail: 'taquilla+t1@pos.boletera.local' },
            { buyerEmail: 'beto@mail.com' },
          ]),
      },
      offer: { findFirst: jest.fn().mockResolvedValue({ id: 'o1', name: 'General' }) },
    };
    const notifications = { enqueueEmail: jest.fn() };
    const redis = { acquireLock: jest.fn().mockResolvedValue('ACQUIRED') };
    const audit = { log: jest.fn() };
    const orders = { createOrder: jest.fn().mockResolvedValue({ publicId: 'ORD-1' }) };
    const inventory = { createHold: jest.fn().mockResolvedValue({ holds: [{ id: 'h1' }] }) };
    const svc = new BuyerOutreachService(
      prisma as never,
      notifications as never,
      redis as never,
      audit as never,
      orders as never,
      inventory as never
    );
    return { svc, notifications, orders };
  }
  const actor = { userId: 'admin1', role: 'ADMIN' };
  const prev = process.env.BUYER_EMAILS_ENABLED;
  afterEach(() => {
    process.env.BUYER_EMAILS_ENABLED = prev;
  });

  it('correos de la taquilla no cuentan; repetidos tampoco', async () => {
    expect(isRealBuyerEmail('taquilla+x@pos.boletera.local')).toBe(false);
    const { svc } = setup();
    await expect(svc.recipients('e1')).resolves.toEqual(['ana@mail.com', 'beto@mail.com']);
  });

  it('con el candado apagado ni el aviso ni las cortesías mandan nada', async () => {
    delete process.env.BUYER_EMAILS_ENABLED;
    expect(buyerEmailsEnabled()).toBe(false);
    const { svc, notifications, orders } = setup();
    const a = await svc.announce(
      'e1',
      { subject: 'Cambio de hora', message: 'Las puertas abren a las 8.', send: true },
      actor
    );
    expect(a).toMatchObject({ sent: false, reason: 'SENDING_DISABLED', recipients: 2 });
    const c = await svc.courtesies(
      'e1',
      {
        offerId: 'o1',
        recipients: [{ name: 'Luz', email: 'luz@mail.com', quantity: 2 }],
        send: true,
      },
      actor
    );
    expect(c).toMatchObject({ sent: false, tickets: 2 });
    expect(notifications.enqueueEmail).not.toHaveBeenCalled();
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  it('con el candado abierto y send: true, manda un correo por comprador', async () => {
    process.env.BUYER_EMAILS_ENABLED = 'true';
    const { svc, notifications, orders } = setup();
    await svc.announce(
      'e1',
      { subject: 'Cambio de hora', message: 'Las puertas abren a las 8.', send: true },
      actor
    );
    expect(notifications.enqueueEmail).toHaveBeenCalledTimes(2);
    const c = await svc.courtesies(
      'e1',
      {
        offerId: 'o1',
        recipients: [{ name: 'Luz', email: 'luz@mail.com', quantity: 2 }],
        send: true,
      },
      actor
    );
    expect(c.sent).toBe(true);
    expect(orders.createOrder.mock.calls[0][0]).toMatchObject({
      isComp: true,
      channel: 'COURTESY',
      buyerEmail: 'luz@mail.com',
    });
  });
});
