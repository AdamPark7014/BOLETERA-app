import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AccountDeletionService, deletedEmailFor } from './account-deletion.service';
import { SocialProofService } from './social-proof.service';
import { SocialTokenVerifier } from './social-token.verifier';
import {
  TEST_APPLE_AUDIENCE,
  TEST_GOOGLE_AUDIENCE,
  createProofStore,
  createTestIssuer,
  type TestIssuer,
} from './social-test-keys-spec';

const NOW = new Date('2026-12-13T18:00:00.000Z');

type UserRow = {
  id: string;
  email: string;
  role: string;
  organizationId: string | null;
  password: string | null;
  provider: string | null;
  providerId: string | null;
  active: boolean;
  emailVerified: boolean;
  identities: { provider: string; subject: string }[];
};

describe('AccountDeletionService', () => {
  let issuer: TestIssuer;
  let hash: string;
  const saved = {
    g: process.env.GOOGLE_CLIENT_IDS,
    a: process.env.APPLE_AUDIENCES,
    n: process.env.SOCIAL_NONCE_REQUIRED,
  };

  beforeAll(async () => {
    issuer = await createTestIssuer();
    hash = await bcrypt.hash('clave-segura-1', 4);
  }, 60_000);

  // El nonce del servidor se prueba en social-proof.service.spec.ts; aquí se apaga salvo
  // en el caso que lo pide.
  beforeEach(() => {
    process.env.SOCIAL_NONCE_REQUIRED = 'false';
  });

  afterAll(() => {
    for (const [name, value] of [
      ['GOOGLE_CLIENT_IDS', saved.g],
      ['APPLE_AUDIENCES', saved.a],
      ['SOCIAL_NONCE_REQUIRED', saved.n],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  function build(
    user: Partial<UserRow> = {},
    world: {
      futureTickets?: unknown[];
      otherAdmins?: number;
      activeListings?: number;
      resalePayouts?: number;
      refundPayouts?: number;
    } = {}
  ) {
    process.env.GOOGLE_CLIENT_IDS = TEST_GOOGLE_AUDIENCE;
    process.env.APPLE_AUDIENCES = TEST_APPLE_AUDIENCE;
    const row: UserRow = {
      id: 'user-1',
      email: 'Ana.Perez@example.com',
      role: 'CUSTOMER',
      organizationId: null,
      password: hash,
      provider: 'email',
      providerId: null,
      active: true,
      emailVerified: true,
      identities: [],
      ...user,
    };
    const ok = (count = 0) => jest.fn().mockResolvedValue({ count });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(0),
      order: { updateMany: ok(2) },
      ticket: {
        updateMany: ok(3),
        findMany: jest.fn().mockResolvedValue(world.futureTickets ?? []),
      },
      ticketTransfer: { updateMany: ok() },
      resaleListing: {
        updateMany: ok(),
        count: jest.fn().mockResolvedValue(world.activeListings ?? 0),
      },
      resaleCheckout: {
        updateMany: ok(),
        count: jest.fn().mockResolvedValue(world.resalePayouts ?? 0),
      },
      resaleOffer: { updateMany: ok() },
      seasonPassPurchase: { updateMany: ok() },
      membershipCheckout: { updateMany: ok() },
      membership: { updateMany: ok() },
      orgInvitation: {
        deleteMany: ok(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
      refund: {
        updateMany: ok(),
        count: jest.fn().mockResolvedValue(world.refundPayouts ?? 0),
      },
      fraudFlag: { updateMany: ok() },
      auditEvent: { updateMany: ok() },
      waitlistEntry: { deleteMany: ok() },
      review: { updateMany: ok() },
      wishlist: { deleteMany: ok() },
      pushDevice: { deleteMany: ok() },
      follow: { deleteMany: ok() },
      saleAlert: { deleteMany: ok() },
      cart: { deleteMany: ok() },
      session: { deleteMany: ok(1) },
      userPermission: { deleteMany: ok() },
      eventPromoterAccess: { updateMany: ok() },
      userIdentity: { deleteMany: ok(1) },
      user: {
        // La lectura DENTRO de la transacción (ya con el candado de fila).
        findUnique: jest.fn().mockResolvedValue(row),
        count: jest.fn().mockResolvedValue(world.otherAdmins ?? 0),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const proofs = createProofStore();
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(row) },
      socialAuthProof: proofs.store,
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown, _options?: unknown) => fn(tx)),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const verifier = new SocialTokenVerifier();
    verifier.useKeySet('google', issuer.keySet);
    verifier.useKeySet('apple', issuer.keySet);
    const proof = new SocialProofService(prisma as never, verifier);
    const service = new AccountDeletionService(prisma as never, proof, audit as never);
    return { service, prisma, tx, audit, row, proof };
  }

  const futureTicket = {
    id: 't1',
    code: 'BLT-AAAA',
    eventId: 'ev-1',
    section: 'Luneta',
    row: 'A',
    seatNumber: '4',
    event: { title: 'Ballet', startsAt: new Date('2026-12-20T02:00:00.000Z') },
  };

  describe('cuenta con contraseña', () => {
    it('anonimiza: sin nombre, correo, teléfono, contraseña ni identidades; conserva órdenes y boletos', async () => {
      const { service, tx } = build({ organizationId: null });

      const res = await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(res).toMatchObject({ ok: true, deleted: true, forfeitedTickets: 0 });
      const data = tx.user.update.mock.calls[0][0].data;
      expect(tx.user.update.mock.calls[0][0].where).toEqual({ id: 'user-1' });
      expect(data).toMatchObject({
        email: deletedEmailFor('user-1'),
        firstName: 'Cuenta eliminada',
        lastName: '',
        phone: null,
        password: null,
        profileImage: null,
        provider: null,
        providerId: null,
        twoFactorSecret: null,
        resalePayoutClabe: null,
        active: false,
        role: 'CUSTOMER',
        organizationId: null,
      });
      expect(deletedEmailFor('user-1')).toMatch(/^[^@\s]+@[^@\s]+\.invalid$/);
      // Se revocan sesiones, permisos, portal de promotor e identidades.
      expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
      expect(tx.userPermission.deleteMany).toHaveBeenCalled();
      expect(tx.eventPromoterAccess.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { revokedAt: NOW } })
      );
      expect(tx.userIdentity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
      // Órdenes y boletos se conservan: solo cambian los datos de la persona.
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: {
          OR: [
            { userId: 'user-1' },
            { buyerEmail: { equals: 'Ana.Perez@example.com', mode: 'insensitive' } },
          ],
        },
        data: expect.objectContaining({
          buyerEmail: deletedEmailFor('user-1'),
          buyerName: 'Cuenta eliminada',
          buyerPhone: null,
          billingAddress: null,
          accessTokenHash: null,
        }),
      });
      expect(tx.ticket.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { buyerName: null, buyerEmail: null } })
      );
      // Nada se borra de las tablas de contabilidad.
      expect(Object.keys(tx)).not.toContain('orderItem');
    });

    it('bitácora sin datos personales', async () => {
      const { service, audit } = build({ role: 'CUSTOMER' });
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(audit.log).toHaveBeenCalledTimes(1);
      const call = audit.log.mock.calls[0][0];
      expect(call).toMatchObject({
        action: 'auth.account.deleted',
        entityType: 'User',
        entityId: 'user-1',
        metadata: { role: 'CUSTOMER', hadPassword: true, forfeitedFutureTickets: 0 },
      });
      const text = JSON.stringify(call).toLowerCase();
      expect(text).not.toContain('ana.perez');
      expect(text).not.toContain('example.com');
      expect(call.ipAddress).toBeUndefined();
    });

    it('contraseña incorrecta: 403 (no 401, para que la app no cierre sesión) y no cambia nada', async () => {
      const { service, tx, prisma } = build();
      await expect(
        service.deleteAccount('user-1', { password: 'otra-cosa' }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'REAUTH_FAILED' } });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('sin contraseña en la petición: 400 que dice qué hace falta', async () => {
      const { service } = build();
      await expect(service.deleteAccount('user-1', {}, NOW)).rejects.toMatchObject({
        status: 400,
        response: { code: 'REAUTH_REQUIRED', methods: ['password'] },
      });
    });
  });

  describe('cuenta solo de Apple o Google', () => {
    const appleUser = {
      password: null,
      provider: 'apple',
      providerId: 'a-1',
      identities: [{ provider: 'apple', subject: 'a-1' }],
    };

    it('sin ID token: 400 con los métodos disponibles', async () => {
      const { service } = build(appleUser);
      await expect(service.deleteAccount('user-1', {}, NOW)).rejects.toMatchObject({
        status: 400,
        response: { code: 'REAUTH_REQUIRED', methods: ['apple'] },
      });
    });

    it('con un ID token reciente de su propia cuenta: elimina', async () => {
      const { service, tx } = build(appleUser);
      const idToken = await issuer.sign(
        'apple',
        { email: 'rel@privaterelay.appleid.com', email_verified: 'true' },
        { subject: 'a-1', issuedAgoSeconds: 20 }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW)
      ).resolves.toMatchObject({ deleted: true });
      expect(tx.user.update).toHaveBeenCalled();
    });

    it('rechaza un ID token viejo (más de 5 minutos)', async () => {
      const { service, tx } = build(appleUser);
      const idToken = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true },
        { subject: 'a-1', issuedAgoSeconds: 1500, expiresInSeconds: 1800 }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'ID_TOKEN_EXPIRED' } });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('rechaza el ID token de OTRA cuenta de Apple', async () => {
      const { service, tx } = build(appleUser);
      const idToken = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true },
        { subject: 'a-ajeno' }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'REAUTH_FAILED' } });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('una cuenta de Google ligada no se confirma con un token de Apple', async () => {
      const { service } = build({
        password: null,
        identities: [{ provider: 'google', subject: 'g-1' }],
      });
      const idToken = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true },
        { subject: 'g-1' }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW)
      ).rejects.toMatchObject({ status: 403 });
    });

    it('cuenta sin contraseña ni identidad: 403 y manda a soporte', async () => {
      const { service } = build({ password: null, provider: 'email', identities: [] });
      await expect(service.deleteAccount('user-1', {}, NOW)).rejects.toMatchObject({
        status: 403,
        response: { code: 'NO_REAUTH_METHOD' },
      });
    });
  });

  describe('quién no puede eliminarse', () => {
    it('SUPER_ADMIN: 403 antes de pedir nada', async () => {
      const { service, tx } = build({ role: 'SUPER_ADMIN' });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'SUPER_ADMIN_PROTECTED' } });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('el único ADMIN de una organización: 409', async () => {
      const { service, tx } = build({ role: 'ADMIN', organizationId: 'org-1' }, { otherAdmins: 0 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 409, response: { code: 'SOLE_ADMIN' } });
      expect(tx.user.count).toHaveBeenCalledWith({
        where: {
          organizationId: 'org-1',
          role: 'ADMIN',
          active: true,
          id: { not: 'user-1' },
        },
      });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('un ADMIN con otro administrador activo sí puede', async () => {
      const { service, tx } = build({ role: 'ADMIN', organizationId: 'org-1' }, { otherAdmins: 1 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).resolves.toMatchObject({ deleted: true });
      // Pierde el rol y la organización junto con su identidad.
      expect(tx.user.update.mock.calls[0][0].data).toMatchObject({
        role: 'CUSTOMER',
        organizationId: null,
      });
    });

    it('con una reventa activa: 409, aunque confirme', async () => {
      const { service, tx } = build({}, { activeListings: 1 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1', confirmar: true }, NOW)
      ).rejects.toMatchObject({ status: 409, response: { code: 'ACTIVE_RESALE' } });
      expect(tx.user.update).not.toHaveBeenCalled();
    });
  });

  describe('boletos de eventos futuros', () => {
    it('409 con la lista y sin tocar nada si no confirma', async () => {
      const { service, tx, prisma } = build({}, { futureTickets: [futureTicket] });
      const err: any = await service
        .deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
        .catch((e) => e);

      expect(err.status).toBe(409);
      expect(err.response).toMatchObject({
        code: 'FUTURE_TICKETS',
        total: 1,
        tickets: [
          {
            id: 't1',
            code: 'BLT-AAAA',
            eventId: 'ev-1',
            eventTitle: 'Ballet',
            startsAt: '2026-12-20T02:00:00.000Z',
            section: 'Luneta',
            row: 'A',
            seatNumber: '4',
          },
        ],
      });
      // Se aborta dentro de la transacción: nada se escribió.
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('con confirmar=true elimina y avisa cuántos boletos perdió', async () => {
      const { service, tx, audit } = build({}, { futureTickets: [futureTicket, futureTicket] });
      const res = await service.deleteAccount(
        'user-1',
        { password: 'clave-segura-1', confirmar: true },
        NOW
      );
      expect(res).toMatchObject({ deleted: true, forfeitedTickets: 2 });
      expect(tx.user.update).toHaveBeenCalled();
      expect(audit.log.mock.calls[0][0].metadata).toMatchObject({ forfeitedFutureTickets: 2 });
    });

    it('«futuro» = evento sin cancelar que no ha terminado, de este titular', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);
      const where = tx.ticket.findMany.mock.calls[0][0].where;
      expect(where.status).toBe('SOLD');
      expect(where.event.status).toEqual({ notIn: ['CANCELLED', 'COMPLETED'] });
      expect(where.event.OR).toEqual([
        { endsAt: { gt: NOW } },
        { endsAt: null, startsAt: { gt: new Date(NOW.getTime() - 12 * 3_600_000) } },
      ]);
      expect(where.OR).toEqual([
        { buyerEmail: { equals: 'Ana.Perez@example.com', mode: 'insensitive' } },
        { buyerEmail: null, orderItem: { order: { userId: 'user-1' } } },
      ]);
    });
  });

  it('cuenta ya inactiva o inexistente: 404', async () => {
    const { service, prisma } = build();
    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.deleteAccount('user-1', { password: 'x' }, NOW)).rejects.toMatchObject({
      status: 404,
    });
  });

  describe('las validaciones y la baja van en UNA transacción serializable', () => {
    it('abre la transacción Serializable y toma candado de fila sobre la cuenta', async () => {
      const { service, prisma, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      const options = prisma.$transaction.mock.calls[0][1] as Record<string, unknown>;
      expect(options).toMatchObject({
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
      // El primer paso dentro de la transacción es bloquear la fila de la cuenta.
      const first = tx.$queryRaw.mock.calls[0];
      expect(String(first[0].join('?'))).toContain('FOR UPDATE');
      expect(first[1]).toBe('user-1');
    });

    it('un ADMIN bloquea de un golpe a todos los administradores de su organización, en orden de id', async () => {
      const { service, tx } = build({ role: 'ADMIN', organizationId: 'org-1' }, { otherAdmins: 1 });
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      // Un solo orden de bloqueo (los admins de la organización, incluida su fila): así dos
      // bajas a la vez no se interbloquean.
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      const sql = String(tx.$queryRaw.mock.calls[0][0].join('?'));
      expect(sql).toContain('ORDER BY id FOR UPDATE');
      expect(sql).toContain('"organizationId" =');
      expect(tx.$queryRaw.mock.calls[0][1]).toBe('org-1');
    });

    it('si entre la lectura y el candado cambió de rol u organización: 409 TRY_AGAIN, sin escribir', async () => {
      const { service, tx, row } = build(
        { role: 'ADMIN', organizationId: 'org-1' },
        { otherAdmins: 1 }
      );
      tx.user.findUnique
        .mockResolvedValueOnce({ role: 'ADMIN', organizationId: 'org-1' }) // lectura previa
        .mockResolvedValueOnce({ ...row, role: 'CUSTOMER', organizationId: null }); // ya con candado
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 409, response: { code: 'TRY_AGAIN' } });
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('relee la cuenta dentro: si dejó de ser quien era (otro admin la degradó o la dio de baja) se respeta', async () => {
      // Fuera de la transacción parecía un ADMIN con colegas; dentro ya es el único.
      const { service, tx } = build({ role: 'ADMIN', organizationId: 'org-1' }, { otherAdmins: 0 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ response: { code: 'SOLE_ADMIN' } });
      expect(tx.user.update).not.toHaveBeenCalled();

      // Y si dentro ya está inactiva, es 404 y no se escribe nada.
      const gone = build();
      gone.tx.user.findUnique.mockResolvedValue({ ...gone.row, active: false });
      await expect(
        gone.service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 404 });
      expect(gone.tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('si dentro de la transacción ya es SUPER_ADMIN: 403, sin escribir', async () => {
      const { service, tx } = build();
      tx.user.findUnique.mockResolvedValue({ ...build().row, role: 'SUPER_ADMIN' });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'SUPER_ADMIN_PROTECTED' } });
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('la reventa activa se revisa dentro (la publicó otra petición a la vez)', async () => {
      const { service, tx } = build({}, { activeListings: 1 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1', confirmar: true }, NOW)
      ).rejects.toMatchObject({ response: { code: 'ACTIVE_RESALE' } });
      expect(tx.resaleListing.count).toHaveBeenCalledWith({
        where: { sellerId: 'user-1', status: 'ACTIVE' },
      });
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('si la base aborta la transacción por chocar con otra (P2034) se repite y termina', async () => {
      const { service, prisma, tx } = build();
      const collision = new Prisma.PrismaClientKnownRequestError('write conflict', {
        code: 'P2034',
        clientVersion: 'test',
      });
      const real = prisma.$transaction.getMockImplementation()!;
      prisma.$transaction.mockImplementationOnce(async () => {
        throw collision;
      });
      prisma.$transaction.mockImplementation(real);

      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).resolves.toMatchObject({ deleted: true });
      expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      expect(tx.user.update).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['P2010', { code: '40001' }],
      ['P2010', { code: '40P01' }],
    ])(
      'un choque en una consulta cruda (%s con código de Postgres %j) también se repite',
      async (code, meta) => {
        const { service, prisma } = build();
        const collision = new Prisma.PrismaClientKnownRequestError('Raw query failed', {
          code,
          clientVersion: 'test',
          meta,
        });
        const real = prisma.$transaction.getMockImplementation()!;
        prisma.$transaction.mockImplementationOnce(async () => {
          throw collision;
        });
        prisma.$transaction.mockImplementation(real);
        await expect(
          service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
        ).resolves.toMatchObject({ deleted: true });
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      }
    );

    it('una consulta cruda que falla por OTRA razón (P2010 sin 40001) no se reintenta', async () => {
      const { service, prisma } = build();
      prisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Raw query failed', {
          code: 'P2010',
          clientVersion: 'test',
          meta: { code: '42P01' },
        })
      );
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ code: 'P2010' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('si choca tres veces seguidas: 409 TRY_AGAIN y nada cambió', async () => {
      const { service, prisma, tx } = build();
      prisma.$transaction.mockImplementation(async () => {
        throw new Prisma.PrismaClientKnownRequestError('write conflict', {
          code: 'P2034',
          clientVersion: 'test',
        });
      });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toMatchObject({ status: 409, response: { code: 'TRY_AGAIN' } });
      expect(prisma.$transaction).toHaveBeenCalledTimes(3);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('un error que no es de choque no se reintenta', async () => {
      const { service, prisma } = build();
      prisma.$transaction.mockRejectedValue(new Error('se cayó la base'));
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).rejects.toThrow('se cayó la base');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('dinero pendiente: 409 PENDING_PAYOUT', () => {
    it('una venta de reventa cobrada y sin depositar al vendedor', async () => {
      const { service, tx } = build({}, { resalePayouts: 1 });
      const err: any = await service
        .deleteAccount('user-1', { password: 'clave-segura-1', confirmar: true }, NOW)
        .catch((e) => e);
      expect(err.status).toBe(409);
      expect(err.response).toMatchObject({ code: 'PENDING_PAYOUT', resalePayouts: 1, refunds: 0 });
      expect(tx.resaleCheckout.count).toHaveBeenCalledWith({
        where: {
          listing: { sellerId: 'user-1' },
          payoutStatus: 'PENDING',
          OR: [{ status: 'COMPLETED' }, { status: 'PENDING', expiresAt: { gt: NOW } }],
        },
      });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('un reembolso por SPEI/OXXO pendiente (tiene CLABE por depositar)', async () => {
      const { service, tx } = build({}, { refundPayouts: 2 });
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1', confirmar: true }, NOW)
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PENDING_PAYOUT', resalePayouts: 0, refunds: 2 },
      });
      expect(tx.refund.count).toHaveBeenCalledWith({
        where: { order: { userId: 'user-1' }, status: 'PENDING', payoutClabe: { not: null } },
      });
      expect(tx.refund.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('anonimización completa', () => {
    const original = { equals: 'Ana.Perez@example.com', mode: 'insensitive' };
    const anon = deletedEmailFor('user-1');

    it('sin el correo verificado solo toca lo que es de la cuenta, nunca por coincidencia', async () => {
      const { service, tx } = build({ emailVerified: false });
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      const byEmail = JSON.stringify([
        tx.order.updateMany.mock.calls,
        tx.resaleOffer.updateMany.mock.calls,
        tx.seasonPassPurchase.updateMany.mock.calls,
        tx.membershipCheckout.updateMany.mock.calls,
        tx.ticketTransfer.updateMany.mock.calls[0]?.[0]?.where,
        tx.orgInvitation.deleteMany.mock.calls,
      ]);
      expect(byEmail).not.toContain('Ana.Perez@example.com');
      expect(tx.ticket.findMany.mock.calls[0][0].where.OR).toEqual([
        { buyerEmail: original, orderItem: { order: { userId: 'user-1' } } },
        { buyerEmail: original, transfers: { some: { toUserId: 'user-1', status: 'ACCEPTED' } } },
        { buyerEmail: null, orderItem: { order: { userId: 'user-1' } } },
      ]);
      expect(tx.waitlistEntry.deleteMany).not.toHaveBeenCalled();
    });

    it('reventa: compras (correo y nombre), ofertas, y la CLABE ya cobrada del vendedor', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(tx.resaleCheckout.updateMany).toHaveBeenCalledWith({
        where: { listing: { sellerId: 'user-1' } },
        data: { sellerClabe: null },
      });
      expect(tx.resaleCheckout.updateMany).toHaveBeenCalledWith({
        where: { OR: [{ buyerId: 'user-1' }, { buyerEmail: original }] },
        data: { buyerEmail: anon, buyerName: 'Cuenta eliminada' },
      });
      expect(tx.resaleOffer.updateMany).toHaveBeenCalledWith({
        where: { OR: [{ buyerId: 'user-1' }, { buyerEmail: original }] },
        data: { buyerEmail: anon },
      });
      expect(tx.resaleListing.updateMany).toHaveBeenCalledWith({
        where: { sellerId: 'user-1' },
        data: { sellerName: 'Cuenta eliminada' },
      });
    });

    it('pases de temporada y membresías compradas, por cuenta y por correo', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);
      for (const model of [tx.seasonPassPurchase, tx.membershipCheckout]) {
        expect(model.updateMany).toHaveBeenCalledWith({
          where: { OR: [{ userId: 'user-1' }, { buyerEmail: original }] },
          data: { buyerEmail: anon, buyerName: 'Cuenta eliminada' },
        });
      }
    });

    it('invitaciones: las pendientes se borran; las aceptadas quedan con un correo inválido distinto por fila', async () => {
      const { service, tx } = build();
      tx.orgInvitation.findMany.mockResolvedValue([{ id: 'inv-1' }, { id: 'inv-2' }]);
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(tx.orgInvitation.deleteMany).toHaveBeenCalledWith({
        where: { email: original, acceptedAt: null },
      });
      expect(tx.orgInvitation.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { email: 'deleted-invitation-inv-1@deleted.invalid' },
      });
      expect(tx.orgInvitation.update).toHaveBeenCalledWith({
        where: { id: 'inv-2' },
        data: { email: 'deleted-invitation-inv-2@deleted.invalid' },
      });
    });

    it('reembolsos: borra la CLABE y el titular de la cuenta de depósito y quién los pidió o procesó', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(tx.refund.updateMany).toHaveBeenCalledWith({
        where: { order: { userId: 'user-1' } },
        data: { payoutClabe: null, payoutAccountHolder: null, payoutClabeAt: null },
      });
      for (const column of ['requestedBy', 'processedBy']) {
        expect(tx.refund.updateMany).toHaveBeenCalledWith({
          where: { OR: [{ [column]: original }, { [column]: 'user-1' }] },
          data: { [column]: anon },
        });
      }
    });

    it('antifraude: sin IP ni huella del dispositivo, y sin correos en su JSON', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(tx.fraudFlag.updateMany).toHaveBeenCalledWith({
        where: { OR: [{ userId: 'user-1' }, { order: { userId: 'user-1' } }] },
        data: { ipAddress: null, deviceFingerprint: null },
      });
      const sqls = tx.$executeRaw.mock.calls.map((c) => String(c[0].join('?')));
      expect(sqls.some((q) => q.includes('"FraudFlag"') && q.includes('regexp_replace'))).toBe(
        true
      );
    });

    it('bitácora: sin IP y sin correos en el JSON, tanto de lo que hizo como de lo que le hicieron', async () => {
      const { service, tx } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);

      expect(tx.auditEvent.updateMany).toHaveBeenCalledWith({
        where: { OR: [{ userId: 'user-1' }, { entityType: 'User', entityId: 'user-1' }] },
        data: { ipAddress: null },
      });
      const call = tx.$executeRaw.mock.calls.find((c) =>
        String(c[0].join('?')).includes('"AuditEvent"')
      )!;
      const sql = String(call[0].join('?'));
      expect(sql).toContain('regexp_replace');
      expect(sql).toContain(`"userId" =`);
      expect(sql).toContain(`"entityType" = 'User'`);
      // El patrón de correo y el reemplazo van como parámetros; el id de la cuenta también.
      expect(call.slice(1)).toEqual([
        expect.stringContaining('@'),
        '[eliminado]',
        'user-1',
        'user-1',
      ]);
    });

    it('la bitácora de la baja no lleva ni correo, ni nombre, ni IP', async () => {
      const { service, audit } = build();
      await service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW);
      expect(JSON.stringify(audit.log.mock.calls).toLowerCase()).not.toMatch(
        /ana\.perez|example\.com/
      );
    });

    it('todo ocurre dentro de la misma transacción (ninguna escritura usa el cliente suelto)', async () => {
      const { service, prisma } = build();
      // `prisma` solo tiene `user.findUnique`, el almacén de pruebas y `$transaction`: si el
      // servicio escribiera fuera de la transacción, esta llamada fallaría con TypeError.
      await expect(
        service.deleteAccount('user-1', { password: 'clave-segura-1' }, NOW)
      ).resolves.toMatchObject({ deleted: true });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('el ID token de re-autenticación también es de un solo uso', () => {
    const appleUser = {
      password: null,
      provider: 'apple',
      providerId: 'a-1',
      identities: [{ provider: 'apple', subject: 'a-1' }],
    };

    it('el mismo token no se acepta dos veces', async () => {
      const first = build(appleUser);
      const idToken = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true },
        { subject: 'a-1', issuedAgoSeconds: 10 }
      );
      await first.service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW);

      // Mismo almacén de pruebas (mismo `prisma`): un segundo intento con el token ya gastado.
      const second = build(appleUser);
      await second.proof.verify('apple', idToken); // lo marca como usado en ESTE almacén
      await expect(
        second.service.deleteAccount('user-1', { provider: 'apple', idToken }, NOW)
      ).rejects.toMatchObject({ status: 403, response: { code: 'ID_TOKEN_REUSED' } });
      expect(second.tx.user.update).not.toHaveBeenCalled();
    });

    it('con el nonce obligatorio hay que mandar el nonce que emitió el servidor', async () => {
      delete process.env.SOCIAL_NONCE_REQUIRED;
      const { service, proof, tx } = build(appleUser);
      const sin = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true },
        { subject: 'a-1', issuedAgoSeconds: 10 }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken: sin }, NOW)
      ).rejects.toMatchObject({ status: 400, response: { code: 'NONCE_REQUIRED' } });

      const { nonce } = await proof.issueNonce();
      const con = await issuer.sign(
        'apple',
        { email: 'a@example.com', email_verified: true, nonce },
        { subject: 'a-1', issuedAgoSeconds: 10 }
      );
      await expect(
        service.deleteAccount('user-1', { provider: 'apple', idToken: con, nonce }, NOW)
      ).resolves.toMatchObject({ deleted: true });
      expect(tx.user.update).toHaveBeenCalled();
    });
  });
});
