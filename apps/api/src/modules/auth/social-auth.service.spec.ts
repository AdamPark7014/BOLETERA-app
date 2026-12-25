import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { setAuthCacheBroadcaster } from './jwt.strategy';
import { SocialAuthService } from './social-auth.service';
import { SocialProofService } from './social-proof.service';
import { SocialTokenVerifier } from './social-token.verifier';
import {
  TEST_APPLE_AUDIENCE,
  TEST_GOOGLE_AUDIENCE,
  createProofStore,
  createTestIssuer,
  type TestIssuer,
} from './social-test-keys-spec';

type FakeUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  organizationId: string | null;
  password: string | null;
  passwordResetToken: string | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  resalePayoutClabe: string | null;
  provider: string | null;
  providerId: string | null;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  active: boolean;
  lastLogin: Date | null;
  updatedAt: Date;
};
type FakeIdentity = { provider: string; subject: string; userId: string; email: string | null };

const OLD_UPDATED_AT = new Date('2026-11-01T10:00:00Z');

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

/** Base en memoria con solo lo que usa el servicio. */
function fakeDb(seed: { users?: Partial<FakeUser>[]; identities?: FakeIdentity[] } = {}) {
  let n = 0;
  const users: FakeUser[] = (seed.users ?? []).map((u) => ({
    id: `u${++n}`,
    email: 'x@example.com',
    firstName: 'X',
    lastName: 'Y',
    role: 'CUSTOMER',
    organizationId: null,
    password: null,
    passwordResetToken: null,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    resalePayoutClabe: null,
    provider: null,
    providerId: null,
    // Las cuentas de estas pruebas son verificadas salvo que la prueba diga otra cosa.
    emailVerified: true,
    emailVerifiedAt: new Date('2026-10-01T10:00:00Z'),
    active: true,
    lastLogin: null,
    updatedAt: OLD_UPDATED_AT,
    ...u,
  }));
  const identities: FakeIdentity[] = [...(seed.identities ?? [])];
  const sessionsDeleted: string[] = [];
  const proofs = createProofStore();

  const identityRows = (userId: string, provider?: string) =>
    identities.filter((i) => i.userId === userId && (!provider || i.provider === provider));

  function applyNested(user: FakeUser, nested: any) {
    if (!nested?.create) return;
    const row = { ...nested.create, userId: user.id } as FakeIdentity;
    if (identities.some((i) => i.provider === row.provider && i.subject === row.subject))
      throw uniqueViolation();
    if (identityRows(user.id, row.provider).length > 0) throw uniqueViolation();
    identities.push(row);
  }

  const prisma = {
    userIdentity: {
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let i = identities.length - 1; i >= 0; i -= 1)
          if (identities[i].userId === where.userId) identities.splice(i, 1);
        return { count: 0 };
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const { provider, subject } = where.provider_subject;
        const row = identities.find((i) => i.provider === provider && i.subject === subject);
        return row ? { ...row, user: users.find((u) => u.id === row.userId) } : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const user = users.find((u) => u.id === data.userId)!;
        applyNested(user, {
          create: { provider: data.provider, subject: data.subject, email: data.email },
        });
        return data;
      }),
    },
    user: {
      findMany: jest.fn(async ({ where, include, take }: any) => {
        const wanted = String(where.email.equals).toLowerCase();
        const provider = include?.identities?.where?.provider;
        return users
          .filter((u) => u.email.toLowerCase() === wanted)
          .slice(0, take)
          .map((u) => ({
            ...u,
            identities: identityRows(u.id, provider).map(() => ({ id: 'i' })),
          }));
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) return null;
        return {
          ...user,
          identities: identityRows(user.id).map((i) => ({
            provider: i.provider,
            subject: i.subject,
          })),
        };
      }),
      create: jest.fn(async ({ data }: any) => {
        const { identities: nested, ...rest } = data;
        const user = { id: `u${++n}`, updatedAt: new Date(), ...rest } as FakeUser;
        users.push(user);
        applyNested(user, nested);
        return user;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const user = users.find((u) => u.id === where.id)!;
        const { identities: nested, ...rest } = data;
        // `@updatedAt` de Prisma: se mueve solo salvo que la escritura lo fije.
        if (!('updatedAt' in rest)) rest.updatedAt = new Date();
        Object.assign(user, rest);
        applyNested(user, nested);
        return user;
      }),
    },
    session: {
      deleteMany: jest.fn(async ({ where }: any) => {
        sessionsDeleted.push(where.userId);
        return { count: 1 };
      }),
    },
    socialAuthProof: proofs.store,
    organization: { findUnique: jest.fn().mockResolvedValue(null) },
    pushDevice: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    order: { findMany: jest.fn().mockResolvedValue([]) },
    seasonPassPurchase: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return { prisma, users, identities, sessionsDeleted, proofs };
}

describe('SocialAuthService', () => {
  let issuer: TestIssuer;
  const saved = {
    g: process.env.GOOGLE_CLIENT_IDS,
    a: process.env.APPLE_AUDIENCES,
    n: process.env.SOCIAL_NONCE_REQUIRED,
  };

  beforeAll(async () => {
    issuer = await createTestIssuer();
  }, 60_000);

  beforeEach(() => {
    // Estas pruebas no son del nonce (eso está en social-proof.service.spec.ts y en el
    // bloque «nonce» de abajo): se apaga para no tener que pedir uno en cada caso.
    process.env.SOCIAL_NONCE_REQUIRED = 'false';
  });

  afterEach(() => setAuthCacheBroadcaster(null));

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

  function build(seed: Parameters<typeof fakeDb>[0] = {}) {
    process.env.GOOGLE_CLIENT_IDS = TEST_GOOGLE_AUDIENCE;
    process.env.APPLE_AUDIENCES = TEST_APPLE_AUDIENCE;
    const db = fakeDb(seed);
    const jwt = { sign: jest.fn().mockReturnValue('jwt-de-prueba') };
    const auth = new AuthService(
      db.prisma as never,
      jwt as never,
      {} as never,
      {} as never,
      {} as never
    );
    const invitations = { applyPendingInvitation: jest.fn(async (u: unknown) => u) };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const verifier = new SocialTokenVerifier();
    verifier.useKeySet('google', issuer.keySet);
    verifier.useKeySet('apple', issuer.keySet);
    const proof = new SocialProofService(db.prisma as never, verifier);
    const service = new SocialAuthService(
      db.prisma as never,
      auth,
      invitations as never,
      proof,
      audit as never
    );
    return { ...db, service, proof, jwt, invitations, audit };
  }

  const ana = {
    email: 'ana@example.com',
    email_verified: true,
    given_name: 'Ana',
    family_name: 'Pérez',
  };

  it('cuenta nueva: crea un comprador sin organización y devuelve la misma sesión que el login', async () => {
    const { service, users, identities, jwt, audit } = build();
    const idToken = await issuer.sign('google', ana, { subject: 'g-1' });

    const res = await service.login('google', { idToken });

    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      email: 'ana@example.com',
      firstName: 'Ana',
      lastName: 'Pérez',
      role: 'CUSTOMER',
      organizationId: null,
      password: null,
      emailVerified: true,
      active: true,
    });
    expect(identities).toEqual([
      { provider: 'google', subject: 'g-1', userId: users[0].id, email: 'ana@example.com' },
    ]);
    // Misma forma que AuthService.login: { accessToken, user:{…, organizationName} }.
    expect(res).toMatchObject({
      accessToken: 'jwt-de-prueba',
      isNewAccount: true,
      passwordRemoved: false,
      user: {
        id: users[0].id,
        email: 'ana@example.com',
        role: 'CUSTOMER',
        organizationId: null,
        organizationName: null,
      },
    });
    expect(jwt.sign).toHaveBeenCalledWith({
      sub: users[0].id,
      email: 'ana@example.com',
      role: 'CUSTOMER',
      organizationId: null,
      iatms: expect.any(Number),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.social.signup', metadata: { provider: 'google' } })
    );
  });

  describe('ligar por correo a una cuenta existente', () => {
    it('cuenta de comprador con correo VERIFICADO: liga la identidad, conserva la contraseña y no revoca sesiones', async () => {
      const { service, users, identities, sessionsDeleted, audit } = build({
        users: [
          { email: 'Ana@Example.com', firstName: 'Ana', password: 'hash', emailVerified: true },
        ],
      });
      const idToken = await issuer.sign('google', ana, { subject: 'g-2' });

      const res = await service.login('google', { idToken });

      expect(users).toHaveLength(1);
      expect(identities).toEqual([
        { provider: 'google', subject: 'g-2', userId: users[0].id, email: 'ana@example.com' },
      ]);
      expect(users[0].password).toBe('hash');
      expect(users[0].updatedAt).toBe(OLD_UPDATED_AT);
      expect(sessionsDeleted).toEqual([]);
      expect(res).toMatchObject({
        isNewAccount: false,
        passwordRemoved: false,
        user: { id: users[0].id, role: 'CUSTOMER' },
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'auth.social.link', metadata: { provider: 'google' } })
      );
    });

    describe('toma de cuenta preparada: el correo de la cuenta NO estaba verificado', () => {
      const preHijacked = {
        email: 'ana@example.com',
        firstName: 'Atacante',
        password: 'hash-del-atacante',
        passwordResetToken: 'token-de-reseteo',
        twoFactorEnabled: true,
        twoFactorSecret: 'secreto-del-atacante',
        resalePayoutClabe: '012345678901234567',
        emailVerified: false,
        emailVerifiedAt: null,
      };

      it('borra la contraseña, el 2FA y la CLABE puestos por quien registró primero, revoca sesiones y verifica', async () => {
        const { service, users, sessionsDeleted, identities } = build({ users: [preHijacked] });
        const idToken = await issuer.sign('google', ana, { subject: 'g-real' });

        const res = await service.login('google', { idToken });

        expect(users[0]).toMatchObject({
          password: null,
          passwordResetToken: null,
          twoFactorEnabled: false,
          twoFactorSecret: null,
          resalePayoutClabe: null,
          emailVerified: true,
        });
        expect(users[0].emailVerifiedAt).toBeInstanceOf(Date);
        // Sesiones revocadas: se borran las filas y `updatedAt` se mueve (caducan los tokens previos).
        expect(sessionsDeleted).toEqual([users[0].id]);
        expect(users[0].updatedAt.getTime()).toBeGreaterThan(OLD_UPDATED_AT.getTime());
        expect(identities).toEqual([
          { provider: 'google', subject: 'g-real', userId: users[0].id, email: 'ana@example.com' },
        ]);
        expect(res).toMatchObject({ isNewAccount: false, passwordRemoved: true });
      });

      it('lo audita como auth.social.link_reset (sin datos personales) y tira la caché del JWT', async () => {
        const { service, users, audit } = build({ users: [preHijacked] });
        const broadcaster = jest.fn();
        setAuthCacheBroadcaster(broadcaster);
        const idToken = await issuer.sign('google', ana, { subject: 'g-real' });

        await service.login('google', { idToken });

        expect(audit.log).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'auth.social.link_reset',
            entityId: users[0].id,
            metadata: { provider: 'google', reason: 'unverified_email' },
          })
        );
        expect(JSON.stringify(audit.log.mock.calls)).not.toContain('ana@example.com');
        // Avisa a las demás instancias para que no sigan aceptando el token viejo.
        expect(broadcaster).toHaveBeenCalledWith(users[0].id);
      });

      it('la contraseña que puso el atacante ya no abre la cuenta (no queda hash que comparar)', async () => {
        const { service, users } = build({
          users: [{ ...preHijacked, password: await bcrypt.hash('la-del-atacante', 4) }],
        });
        const idToken = await issuer.sign('google', ana, { subject: 'g-real' });
        await service.login('google', { idToken });
        expect(users[0].password).toBeNull();
      });
    });

    it.each(['ADMIN', 'SUPER_ADMIN', 'SCANNER', 'TAQUILLA', 'PROMOTER', 'VENUE_MANAGER'])(
      'una cuenta %s NO se liga sola por correo: 409 LINK_REQUIRES_PASSWORD',
      async (role) => {
        const { service, users, identities, audit } = build({
          users: [{ email: 'ana@example.com', password: 'hash', role, organizationId: 'org-1' }],
        });
        const idToken = await issuer.sign('google', ana, { subject: 'g-staff' });

        await expect(service.login('google', { idToken })).rejects.toMatchObject({
          status: 409,
          response: { code: 'LINK_REQUIRES_PASSWORD' },
        });

        expect(identities).toHaveLength(0);
        expect(users[0]).toMatchObject({ role, organizationId: 'org-1', password: 'hash' });
        expect(audit.log).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'auth.social.link_blocked',
            metadata: { provider: 'google', role },
          })
        );
      }
    );

    it('tampoco se liga una cuenta de personal con correo sin verificar (no se le toca la contraseña)', async () => {
      const { service, users } = build({
        users: [
          { email: 'ana@example.com', role: 'ADMIN', password: 'hash', emailVerified: false },
        ],
      });
      const idToken = await issuer.sign('google', ana);
      await expect(service.login('google', { idToken })).rejects.toMatchObject({
        status: 409,
        response: { code: 'LINK_REQUIRES_PASSWORD' },
      });
      expect(users[0].password).toBe('hash');
    });

    it('dos cuentas con el mismo correo (mayúsculas distintas): 409 AMBIGUOUS_EMAIL, no se liga ninguna', async () => {
      const { service, identities, users } = build({
        users: [
          { email: 'Ana@example.com', password: 'h1' },
          { email: 'ana@example.com', password: 'h2' },
        ],
      });
      const idToken = await issuer.sign('google', ana);
      await expect(service.login('google', { idToken })).rejects.toMatchObject({
        status: 409,
        response: { code: 'AMBIGUOUS_EMAIL' },
      });
      expect(identities).toHaveLength(0);
      expect(users).toHaveLength(2);
    });

    it('el correo ya está ligado a OTRO Google: 409, no se liga a ciegas', async () => {
      const { service, identities } = build({
        users: [{ email: 'ana@example.com' }],
        identities: [
          { provider: 'google', subject: 'g-original', userId: 'u1', email: 'ana@example.com' },
        ],
      });
      const idToken = await issuer.sign('google', ana, { subject: 'g-otro' });
      await expect(service.login('google', { idToken })).rejects.toMatchObject({
        status: 409,
        response: { code: 'IDENTITY_CONFLICT' },
      });
      expect(identities).toHaveLength(1);
    });
  });

  it('segunda vez: entra por proveedor + sub aunque el correo del token ya sea otro', async () => {
    const { service, users, prisma } = build({
      users: [{ email: 'viejo@example.com' }],
      identities: [
        { provider: 'google', subject: 'g-3', userId: 'u1', email: 'viejo@example.com' },
      ],
    });
    const idToken = await issuer.sign(
      'google',
      { email: 'nuevo@example.com', email_verified: true },
      { subject: 'g-3' }
    );

    const res = await service.login('google', { idToken });

    expect(users).toHaveLength(1);
    expect(res.user.id).toBe('u1');
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(res.isNewAccount).toBe(false);
  });

  it('una cuenta de personal que ya ligó su Google (con contraseña) sí entra por su identidad', async () => {
    const { service } = build({
      users: [{ email: 'admin@example.com', role: 'ADMIN', organizationId: 'org-1' }],
      identities: [
        { provider: 'google', subject: 'g-adm', userId: 'u1', email: 'admin@example.com' },
      ],
    });
    const idToken = await issuer.sign('google', ana, { subject: 'g-adm' });
    await expect(service.login('google', { idToken })).resolves.toMatchObject({
      user: { id: 'u1', role: 'ADMIN', organizationId: 'org-1' },
    });
  });

  it('Apple: toma el nombre del cuerpo (solo llega la primera vez) y limpia el texto', async () => {
    const { service, users } = build();
    const idToken = await issuer.sign(
      'apple',
      { email: 'rel@privaterelay.appleid.com', email_verified: 'true' },
      { subject: 'a-1' }
    );

    await service.login('apple', {
      idToken,
      firstName: '  Luis \n',
      lastName: 'Gómez\u0000 López',
    });

    expect(users[0]).toMatchObject({
      email: 'rel@privaterelay.appleid.com',
      firstName: 'Luis',
      lastName: 'Gómez López',
      provider: 'apple',
      providerId: 'a-1',
    });
  });

  it('Apple sin nombre ni en el token ni en el cuerpo usa un nombre de respaldo', async () => {
    const { service, users } = build();
    const idToken = await issuer.sign('apple', { email: 'a@example.com', email_verified: true });
    await service.login('apple', { idToken });
    expect(users[0].firstName).toBe('Cliente');
  });

  it('Apple sin correo y sin identidad conocida: 400 con instrucciones, no crea cuenta', async () => {
    const { service, users } = build();
    const idToken = await issuer.sign('apple', {}, { subject: 'a-9' });
    await expect(service.login('apple', { idToken })).rejects.toMatchObject({
      status: 400,
      response: { code: 'EMAIL_REQUIRED' },
    });
    expect(users).toHaveLength(0);
  });

  it('Apple sin correo pero con identidad conocida entra', async () => {
    const { service } = build({
      users: [{ email: 'a@example.com' }],
      identities: [{ provider: 'apple', subject: 'a-5', userId: 'u1', email: 'a@example.com' }],
    });
    const idToken = await issuer.sign('apple', {}, { subject: 'a-5' });
    await expect(service.login('apple', { idToken })).resolves.toMatchObject({
      user: { id: 'u1' },
    });
  });

  it('correo sin verificar en el token: 401 y no toca la base', async () => {
    const { service, users, prisma } = build({ users: [{ email: 'ana@example.com' }] });
    const idToken = await issuer.sign('google', {
      email: 'ana@example.com',
      email_verified: false,
    });
    await expect(service.login('google', { idToken })).rejects.toMatchObject({
      status: 401,
      response: { code: 'EMAIL_NOT_VERIFIED' },
    });
    expect(users).toHaveLength(1);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('audiencia incorrecta o token caducado: 401 sin crear cuentas', async () => {
    const { service, users } = build();
    const badAud = await issuer.sign('google', ana, { audience: 'otra-app' });
    await expect(service.login('google', { idToken: badAud })).rejects.toMatchObject({
      status: 401,
    });
    const expired = await issuer.sign('google', ana, {
      expiresInSeconds: -3600,
      issuedAgoSeconds: 7200,
    });
    await expect(service.login('google', { idToken: expired })).rejects.toMatchObject({
      status: 401,
    });
    expect(users).toHaveLength(0);
  });

  it('cuenta dada de baja: 401, también por correo', async () => {
    const byEmail = build({ users: [{ email: 'ana@example.com', active: false }] });
    const t1 = await issuer.sign('google', ana, { subject: 'g-7' });
    await expect(byEmail.service.login('google', { idToken: t1 })).rejects.toMatchObject({
      status: 401,
      response: { code: 'ACCOUNT_INACTIVE' },
    });

    const byIdentity = build({
      users: [{ email: 'ana@example.com', active: false }],
      identities: [{ provider: 'google', subject: 'g-8', userId: 'u1', email: null }],
    });
    const t2 = await issuer.sign('google', ana, { subject: 'g-8' });
    await expect(byIdentity.service.login('google', { idToken: t2 })).rejects.toMatchObject({
      status: 401,
    });
  });

  it('una invitación viva sigue siendo la única forma de subir de rol', async () => {
    const { service, invitations, users } = build();
    invitations.applyPendingInvitation.mockImplementation(async (u: any) => ({
      ...u,
      role: 'SCANNER',
      organizationId: 'org-9',
    }));
    const idToken = await issuer.sign('google', ana);
    const res = await service.login('google', { idToken });
    expect(users[0].role).toBe('CUSTOMER');
    expect(res.user).toMatchObject({ role: 'SCANNER', organizationId: 'org-9' });
  });

  describe('nonce del servidor y token de un solo uso', () => {
    it('el mismo ID token no inicia sesión dos veces (aunque no lleve nonce)', async () => {
      const { service, users } = build();
      const idToken = await issuer.sign('google', ana, { subject: 'g-rep' });
      await service.login('google', { idToken });
      await expect(service.login('google', { idToken })).rejects.toMatchObject({
        status: 401,
        response: { code: 'ID_TOKEN_REUSED' },
      });
      expect(users).toHaveLength(1);
    });

    it('con SOCIAL_NONCE_REQUIRED por omisión (true): sin nonce 400; con el emitido, entra una vez', async () => {
      delete process.env.SOCIAL_NONCE_REQUIRED;
      const { service, proof, users } = build();

      const sinNonce = await issuer.sign('google', ana, { subject: 'g-n1' });
      await expect(service.login('google', { idToken: sinNonce })).rejects.toMatchObject({
        status: 400,
        response: { code: 'NONCE_REQUIRED' },
      });
      expect(users).toHaveLength(0);

      const { nonce } = await proof.issueNonce();
      const conNonce = await issuer.sign('google', { ...ana, nonce }, { subject: 'g-n1' });
      await expect(service.login('google', { idToken: conNonce, nonce })).resolves.toMatchObject({
        isNewAccount: true,
      });
      // El mismo nonce no se puede volver a usar con otro token.
      const otro = await issuer.sign('google', { ...ana, nonce }, { subject: 'g-n2' });
      await expect(service.login('google', { idToken: otro, nonce })).rejects.toMatchObject({
        status: 401,
        response: { code: 'NONCE_INVALID' },
      });
    });

    it('un nonce que no emitió el servidor se rechaza aunque el token lo traiga firmado', async () => {
      delete process.env.SOCIAL_NONCE_REQUIRED;
      const { service, users } = build();
      const idToken = await issuer.sign('google', { ...ana, nonce: 'abc' });
      await expect(service.login('google', { idToken, nonce: 'abc' })).rejects.toMatchObject({
        status: 401,
        response: { code: 'NONCE_INVALID' },
      });
      expect(users).toHaveLength(0);
    });

    it('un nonce distinto al que firmó el proveedor: NONCE_MISMATCH', async () => {
      const { service } = build();
      const idToken = await issuer.sign('google', { ...ana, nonce: 'abc' });
      await expect(service.login('google', { idToken, nonce: 'distinto' })).rejects.toMatchObject({
        response: { code: 'NONCE_MISMATCH' },
      });
    });
  });

  describe('POST /auth/identities · ligar desde el perfil con la contraseña', () => {
    async function withPassword(extra: Partial<FakeUser> = {}) {
      const password = await bcrypt.hash('la-contrasena', 4);
      return build({
        users: [
          {
            email: 'staff@example.com',
            role: 'ADMIN',
            organizationId: 'org-1',
            password,
            ...extra,
          },
        ],
      });
    }
    const claims = { email: 'otro-correo@example.com', email_verified: true };

    it('una cuenta de personal liga su Google con su contraseña (el correo puede ser otro)', async () => {
      const { service, identities, audit } = await withPassword();
      const idToken = await issuer.sign('google', claims, { subject: 'g-link' });

      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken, password: 'la-contrasena' })
      ).resolves.toEqual({ ok: true, provider: 'google', linked: true });

      expect(identities).toEqual([
        { provider: 'google', subject: 'g-link', userId: 'u1', email: 'otro-correo@example.com' },
      ]);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.social.link',
          metadata: { provider: 'google', via: 'profile' },
        })
      );
      // A partir de ahí el inicio normal con ese Google entra a la cuenta de personal.
      const again = await issuer.sign(
        'google',
        { ...claims, jti: 'segundo-inicio' },
        { subject: 'g-link' }
      );
      await expect(service.login('google', { idToken: again })).resolves.toMatchObject({
        user: { id: 'u1', role: 'ADMIN' },
      });
    });

    it('contraseña incorrecta: 403 REAUTH_FAILED y el token NO se gasta', async () => {
      const { service, identities, proofs } = await withPassword();
      const idToken = await issuer.sign('google', claims, { subject: 'g-link' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken, password: 'mala' })
      ).rejects.toMatchObject({ status: 403, response: { code: 'REAUTH_FAILED' } });
      expect(identities).toHaveLength(0);
      expect(proofs.rows).toHaveLength(0);
    });

    it('sin contraseña en el cuerpo: 400 REAUTH_REQUIRED; cuenta sin contraseña: 403 NO_REAUTH_METHOD', async () => {
      const { service } = await withPassword();
      const idToken = await issuer.sign('google', claims, { subject: 'g-link' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken })
      ).rejects.toMatchObject({ status: 400, response: { code: 'REAUTH_REQUIRED' } });

      const sinPassword = build({ users: [{ email: 's@example.com', password: null }] });
      await expect(
        sinPassword.service.linkIdentity('u1', { provider: 'google', idToken, password: 'x' })
      ).rejects.toMatchObject({ status: 403, response: { code: 'NO_REAUTH_METHOD' } });
    });

    it('un token inválido o reusado también se responde 403 (la app no lo toma por sesión vencida)', async () => {
      const { service } = await withPassword();
      const bad = await issuer.sign('google', claims, { audience: 'otra-app' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken: bad, password: 'la-contrasena' })
      ).rejects.toMatchObject({ status: 403, response: { code: 'INVALID_ID_TOKEN' } });

      const ok = await issuer.sign('google', claims, { subject: 'g-link' });
      await service.linkIdentity('u1', {
        provider: 'google',
        idToken: ok,
        password: 'la-contrasena',
      });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken: ok, password: 'la-contrasena' })
      ).rejects.toMatchObject({ status: 403, response: { code: 'ID_TOKEN_REUSED' } });
    });

    it('esa identidad ya es de OTRA cuenta: 409 IDENTITY_TAKEN', async () => {
      const password = await bcrypt.hash('la-contrasena', 4);
      const { service, identities } = build({
        users: [
          { email: 'staff@example.com', role: 'ADMIN', password },
          { email: 'otra@example.com' },
        ],
        identities: [{ provider: 'google', subject: 'g-ajeno', userId: 'u2', email: null }],
      });
      const idToken = await issuer.sign('google', claims, { subject: 'g-ajeno' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken, password: 'la-contrasena' })
      ).rejects.toMatchObject({ status: 409, response: { code: 'IDENTITY_TAKEN' } });
      expect(identities).toHaveLength(1);
    });

    it('la cuenta ya tiene OTRO Google: 409 IDENTITY_CONFLICT; la misma identidad es idempotente', async () => {
      const password = await bcrypt.hash('la-contrasena', 4);
      const { service, identities } = build({
        users: [{ email: 'staff@example.com', role: 'ADMIN', password }],
        identities: [{ provider: 'google', subject: 'g-uno', userId: 'u1', email: null }],
      });
      const otro = await issuer.sign('google', claims, { subject: 'g-dos' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken: otro, password: 'la-contrasena' })
      ).rejects.toMatchObject({ status: 409, response: { code: 'IDENTITY_CONFLICT' } });

      const igual = await issuer.sign('google', claims, { subject: 'g-uno' });
      await expect(
        service.linkIdentity('u1', {
          provider: 'google',
          idToken: igual,
          password: 'la-contrasena',
        })
      ).resolves.toEqual({ ok: true, provider: 'google', linked: false });
      expect(identities).toHaveLength(1);
    });

    it('proveedor desconocido: 400; cuenta inexistente o dada de baja: 404', async () => {
      const { service } = await withPassword();
      await expect(
        service.linkIdentity('u1', { provider: 'facebook', idToken: 'x', password: 'x' })
      ).rejects.toMatchObject({ status: 400, response: { code: 'INVALID_PROVIDER' } });
      await expect(
        service.linkIdentity('nadie', { provider: 'google', idToken: 'x', password: 'x' })
      ).rejects.toMatchObject({ status: 404 });
      const baja = await withPassword({ active: false });
      await expect(
        baja.service.linkIdentity('u1', { provider: 'google', idToken: 'x', password: 'x' })
      ).rejects.toMatchObject({ status: 404 });
    });

    it('con el nonce obligatorio exige el nonce del servidor también aquí', async () => {
      delete process.env.SOCIAL_NONCE_REQUIRED;
      const { service, proof } = await withPassword();
      const sin = await issuer.sign('google', claims, { subject: 'g-n' });
      await expect(
        service.linkIdentity('u1', { provider: 'google', idToken: sin, password: 'la-contrasena' })
      ).rejects.toMatchObject({ status: 400, response: { code: 'NONCE_REQUIRED' } });

      const { nonce } = await proof.issueNonce();
      const con = await issuer.sign('google', { ...claims, nonce }, { subject: 'g-n' });
      await expect(
        service.linkIdentity('u1', {
          provider: 'google',
          idToken: con,
          nonce,
          password: 'la-contrasena',
        })
      ).resolves.toMatchObject({ linked: true });
    });
  });
});
