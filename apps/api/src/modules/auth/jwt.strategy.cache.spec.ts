import {
  AUTH_CACHE_CHANNEL,
  JwtStrategy,
  clearAuthCache,
  invalidateUserAuthCache,
  setAuthCacheBroadcaster,
} from './jwt.strategy';

/**
 * Caché de rol/organización/estado entre instancias del API: una baja o un cambio de rol
 * en una instancia debe tirar la entrada en TODAS (Redis Pub/Sub), no esperar al TTL.
 */
describe('JwtStrategy · invalidación de la caché entre instancias', () => {
  const savedSecret = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = 'prueba-secreto-jwt-largo-0123456789-abcdefghijklmnop';
  });
  afterAll(() => {
    if (savedSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = savedSecret;
  });
  beforeEach(() => clearAuthCache());
  afterEach(() => setAuthCacheBroadcaster(null));

  function build(redis?: unknown) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: 'CUSTOMER',
          organizationId: null,
          active: true,
          updatedAt: new Date('2026-12-01T00:00:00Z'),
        }),
      },
    };
    const strategy = new JwtStrategy(prisma as never, redis as never);
    return { strategy, prisma };
  }

  const payload = { sub: 'u1', email: 'a@example.com', iat: Math.floor(Date.now() / 1000) };

  function fakeRedis() {
    const handlers = new Map<string, (message: string) => void>();
    return {
      handlers,
      publish: jest.fn().mockResolvedValue(true),
      subscribe: jest.fn(async (channel: string, handler: (m: string) => void) => {
        handlers.set(channel, handler);
        return true;
      }),
    };
  }

  it('invalidar publica el id del usuario por Redis y borra la entrada local', async () => {
    const redis = fakeRedis();
    const { strategy, prisma } = build(redis);
    strategy.onModuleInit();

    await strategy.resolveUser(payload);
    await strategy.resolveUser(payload);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1); // la segunda salió de la caché

    invalidateUserAuthCache('u1');
    expect(redis.publish).toHaveBeenCalledWith(AUTH_CACHE_CHANNEL, 'u1');
    await strategy.resolveUser(payload);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
  });

  it('el aviso que llega de OTRA instancia borra la entrada de esta', async () => {
    const redis = fakeRedis();
    const { strategy, prisma } = build(redis);
    strategy.onModuleInit();
    expect(redis.subscribe).toHaveBeenCalledWith(AUTH_CACHE_CHANNEL, expect.any(Function));

    await strategy.resolveUser(payload);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);

    // Otra instancia dio de baja a u1 y publicó el aviso.
    redis.handlers.get(AUTH_CACHE_CHANNEL)!('u1');
    prisma.user.findUnique.mockResolvedValueOnce({
      role: 'CUSTOMER',
      organizationId: null,
      active: false,
      updatedAt: new Date(),
    });
    await expect(strategy.resolveUser(payload)).rejects.toMatchObject({ status: 401 });
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
  });

  it('el aviso de un usuario no tira la entrada de otro', async () => {
    const redis = fakeRedis();
    const { strategy, prisma } = build(redis);
    strategy.onModuleInit();
    await strategy.resolveUser(payload);
    redis.handlers.get(AUTH_CACHE_CHANNEL)!('otro-usuario');
    await strategy.resolveUser(payload);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
  });

  it('sin Redis (o si Redis falla al publicar) la invalidación local sigue funcionando', async () => {
    const { strategy, prisma } = build(undefined);
    strategy.onModuleInit();
    await strategy.resolveUser(payload);
    invalidateUserAuthCache('u1');
    await strategy.resolveUser(payload);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);

    setAuthCacheBroadcaster(() => {
      throw new Error('Redis caído');
    });
    expect(() => invalidateUserAuthCache('u1')).not.toThrow();
  });
});
