import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { validatePasswordlessRegistration } from './auth.service';
import { EmailCodeLoginService, LOGIN_CODE_SENT, hashLoginCode } from './email-code-login.service';

/** Redis en memoria con la misma semántica que usa el servicio. */
function fakeRedis(ready = true) {
  const store = new Map<string, string>();
  return {
    store,
    isReady: ready,
    acquireLock: jest.fn(async (key: string) => {
      if (store.has(key)) return 'TAKEN';
      store.set(key, '1');
      return 'ACQUIRED';
    }),
    incrementWithTtl: jest.fn(async (key: string, amount: number) => {
      const next = Number(store.get(key) ?? 0) + amount;
      store.set(key, String(next));
      return next;
    }),
    setJson: jest.fn(async (key: string, value: unknown) => {
      store.set(key, JSON.stringify(value));
      return true;
    }),
    getJson: jest.fn(async (key: string) => {
      const raw = store.get(key);
      return raw ? JSON.parse(raw) : null;
    }),
    del: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
}

const user = {
  id: 'u1',
  email: 'ana@mail.com',
  firstName: 'Ana',
  lastName: 'Ruiz',
  role: 'CUSTOMER',
  organizationId: null,
  active: true,
  emailVerified: false,
  updatedAt: new Date('2026-12-01T00:00:00Z'),
};

function setup(opts: { exists?: boolean; ready?: boolean } = {}) {
  const redis = fakeRedis(opts.ready ?? true);
  const prisma = {
    user: {
      findFirst: jest.fn().mockResolvedValue(opts.exists === false ? null : user),
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue(user),
    },
    // Probar el correo recupera las compras de invitado apartadas y los abonos de caja.
    order: { findMany: jest.fn().mockResolvedValue([]) },
    seasonPassPurchase: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const mail = { send: jest.fn().mockResolvedValue(undefined) };
  const auth = { issueSession: jest.fn().mockResolvedValue({ accessToken: 'jwt', user: {} }) };
  const service = new EmailCodeLoginService(
    prisma as never,
    redis as never,
    mail as never,
    auth as never
  );
  /** El código que se mandó por correo, sacado del texto del mensaje. */
  const sentCode = () => {
    const text = String(mail.send.mock.calls.at(-1)?.[0]?.text ?? '');
    return text.match(/\b\d{6}\b/)?.[0] ?? '';
  };
  return { service, redis, prisma, mail, auth, sentCode };
}

describe('Entrar con código al correo', () => {
  it('manda un código de 6 dígitos y lo cambia por la misma sesión que login', async () => {
    const { service, mail, auth, prisma, sentCode } = setup();
    await expect(service.requestCode(' Ana@Mail.com ')).resolves.toEqual(LOGIN_CODE_SENT);
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][0].subject).not.toMatch(/\d{6}/);
    const code = sentCode();
    expect(code).toHaveLength(6);

    await expect(service.verifyCode('ana@mail.com', code)).resolves.toEqual({
      accessToken: 'jwt',
      user: {},
    });
    expect(auth.issueSession).toHaveBeenCalledWith(user);
    // Entrar no cierra otras sesiones: conserva updatedAt y marca el correo como verificado.
    expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({
      emailVerified: true,
      updatedAt: user.updatedAt,
    });
    // Uso único.
    await expect(service.verifyCode('ana@mail.com', code)).rejects.toThrow(/venció o ya se usó/);
  });

  it('un correo sin cuenta recibe la misma respuesta y no se manda nada', async () => {
    const { service, mail } = setup({ exists: false });
    await expect(service.requestCode('nadie@mail.com')).resolves.toEqual(LOGIN_CODE_SENT);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('verificar responde igual con un correo sin cuenta que con uno que sí la tiene', async () => {
    const answers: string[][] = [];
    for (const exists of [true, false]) {
      const { service, sentCode } = setup({ exists });
      await service.requestCode('ana@mail.com');
      const bad = sentCode() === '000000' ? '111111' : '000000';
      const seen: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        seen.push(await service.verifyCode('ana@mail.com', bad).then(String, (e) => e.message));
      }
      answers.push(seen);
    }
    expect(answers[0][0]).toMatch(/no coincide/);
    expect(answers[1]).toEqual(answers[0]);
  });

  it('5 intentos fallidos queman el código', async () => {
    const { service, sentCode } = setup();
    await service.requestCode('ana@mail.com');
    const good = sentCode();
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) {
      await expect(service.verifyCode('ana@mail.com', bad)).rejects.toThrow(/no coincide/);
    }
    await expect(service.verifyCode('ana@mail.com', bad)).rejects.toThrow(/Demasiados intentos/);
    await expect(service.verifyCode('ana@mail.com', good)).rejects.toThrow(/venció o ya se usó/);
  });

  it('no manda otro código antes de 45 s ni más de 5 por hora', async () => {
    const { service, redis, mail } = setup();
    await service.requestCode('ana@mail.com');
    await service.requestCode('ana@mail.com');
    expect(mail.send).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 6; i += 1) {
      // Simula que pasó la espera de 45 s.
      for (const key of [...redis.store.keys()])
        if (key.includes(':wait:')) redis.store.delete(key);
      await service.requestCode('ana@mail.com');
    }
    expect(mail.send).toHaveBeenCalledTimes(5);
  });

  it('el código se guarda con hash, no en claro, y las llaves no llevan el correo', async () => {
    const { service, redis, sentCode } = setup();
    await service.requestCode('ana@mail.com');
    const code = sentCode();
    const dump = JSON.stringify([...redis.store.entries()]);
    expect(dump).not.toContain(code);
    expect(dump).not.toContain('ana@mail.com');
    expect(dump).toContain(hashLoginCode('ana@mail.com', code));
  });

  it('sin Redis responde 503 en vez de fingir que mandó el código', async () => {
    const { service } = setup({ ready: false });
    await expect(service.requestCode('ana@mail.com')).rejects.toBeInstanceOf(
      ServiceUnavailableException
    );
  });

  it('un código que no son 6 dígitos se rechaza sin gastar intentos', async () => {
    const { service, redis } = setup();
    await expect(service.verifyCode('ana@mail.com', '12')).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(redis.incrementWithTtl).not.toHaveBeenCalled();
  });
});

describe('Alta sin contraseña', () => {
  it('nombre completo y correo bastan; el celular es opcional', () => {
    expect(
      validatePasswordlessRegistration({ email: ' Ana@Mail.com', fullName: 'Ana  Ruiz López' })
    ).toEqual({ email: 'ana@mail.com', firstName: 'Ana', lastName: 'Ruiz López', phone: null });
    expect(
      validatePasswordlessRegistration({ email: 'a@b.mx', fullName: 'Ana', phone: '222 123 4567' })
        .phone
    ).toBe('+522221234567');
  });

  it('sin nombre o con correo inválido se rechaza', () => {
    expect(() => validatePasswordlessRegistration({ email: 'a@b.mx', fullName: ' ' })).toThrow(
      /nombre completo/
    );
    expect(() => validatePasswordlessRegistration({ email: 'nada', fullName: 'Ana' })).toThrow(
      /correo válido/
    );
  });
});
