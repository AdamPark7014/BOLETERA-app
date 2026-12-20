import { BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import {
  DEVICE_REQUIRED_CODE,
  hashDeviceCode,
  issueDeviceToken,
  verifyDeviceToken,
} from './order-device';
import { OrderDeviceService } from './order-device.service';
import { OrdersService } from './orders.service';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);

/** Redis en memoria con las operaciones que usa el servicio. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    isReady: true,
    acquireLock: jest.fn(async (key: string) => {
      if (store.has(key)) return 'TAKEN';
      store.set(key, '1');
      return 'ACQUIRED';
    }),
    incrementWithTtl: jest.fn(async (key: string, n: number) => {
      const v = Number(store.get(key) ?? 0) + n;
      store.set(key, String(v));
      return v;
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

function setup() {
  const redis = fakeRedis();
  const mail = { send: jest.fn(async () => undefined) };
  const orders = {
    authorizeBuyerAction: jest.fn(async () => ({
      id: 'ord-1',
      publicId: 'ORD-1',
      status: 'COMPLETED',
      buyerEmail: 'ana@example.com',
      buyerName: 'Ana López',
    })),
  };
  const prisma = { order: { findUnique: jest.fn(async () => ({ event: { title: 'Show' } })) } };
  const service = new OrderDeviceService(
    orders as never,
    prisma as never,
    redis as never,
    mail as never
  );
  return { service, redis, mail };
}

function codeFromMail(mail: { send: jest.Mock }): string {
  const msg = (mail.send.mock.calls.at(-1) as [{ subject: string; text: string }])[0];
  expect(msg.subject).not.toMatch(/\d{6}/);
  return msg.text.match(/(\d{6})/)![1];
}

describe('pase del teléfono', () => {
  it('firma y verifica solo para su orden y antes de vencer', () => {
    const { deviceToken } = issueDeviceToken('ord-1');
    expect(verifyDeviceToken(deviceToken, 'ord-1')).toBe(true);
    expect(verifyDeviceToken(deviceToken, 'ord-2')).toBe(false);
    expect(verifyDeviceToken(deviceToken.slice(0, -2) + 'xx', 'ord-1')).toBe(false);
    expect(verifyDeviceToken(deviceToken, 'ord-1', Date.now() + 31 * 86400_000)).toBe(false);
    expect(verifyDeviceToken(undefined, 'ord-1')).toBe(false);
  });
});

describe('OrderDeviceService', () => {
  it('manda el código al correo del comprador y lo cambia por un pase', async () => {
    const { service, mail, redis } = setup();
    const res = await service.sendDeviceCode('ORD-1', { accessToken: 't' });
    expect(res.sentTo).not.toContain('ana@');
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@example.com' }));
    // En Redis solo queda el hash, nunca el código.
    const code = codeFromMail(mail);
    expect([...redis.store.values()].join()).not.toContain(code);

    const pase = await service.verifyDeviceCode('ORD-1', { accessToken: 't' }, code);
    expect(verifyDeviceToken(pase.deviceToken, 'ord-1')).toBe(true);
    // Uso único.
    await expect(service.verifyDeviceCode('ORD-1', { accessToken: 't' }, code)).rejects.toThrow(
      BadRequestException
    );
  });

  it('no deja pedir otro código antes de la espera', async () => {
    const { service } = setup();
    await service.sendDeviceCode('ORD-1', {});
    await expect(service.sendDeviceCode('ORD-1', {})).rejects.toBeInstanceOf(HttpException);
  });

  it('corta tras 5 intentos fallidos aunque después llegue el bueno', async () => {
    const { service, mail } = setup();
    await service.sendDeviceCode('ORD-1', {});
    const code = codeFromMail(mail);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await expect(service.verifyDeviceCode('ORD-1', {}, wrong)).rejects.toThrow(
        BadRequestException
      );
    }
    await expect(service.verifyDeviceCode('ORD-1', {}, code)).rejects.toThrow(/Pide/);
  });

  it('el hash del código depende de la orden', () => {
    expect(hashDeviceCode('a', '123456')).not.toBe(hashDeviceCode('b', '123456'));
  });
});

describe('OrdersService.assertTicketAccess', () => {
  const order = {
    id: 'ord-1',
    userId: null,
    buyerEmail: 'ana@example.com',
    accessTokenHash: 'h',
    accessTokenAt: new Date(),
  };

  function svc(via: 'account' | 'link') {
    const s = Object.create(OrdersService.prototype) as OrdersService;
    (s as unknown as { assertOrderAccess: () => Promise<string> }).assertOrderAccess = async () =>
      via;
    return s;
  }

  it('con cuenta basta la sesión', async () => {
    await expect(svc('account').assertTicketAccess(order, {})).resolves.toBeUndefined();
  });

  it('con solo el enlace pide el teléfono confirmado', async () => {
    const err = await svc('link')
      .assertTicketAccess(order, { accessToken: 't' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).getResponse()).toMatchObject({ code: DEVICE_REQUIRED_CODE });
  });

  it('con el enlace y el pase de esta orden entra', async () => {
    const { deviceToken } = issueDeviceToken('ord-1');
    await expect(
      svc('link').assertTicketAccess(order, { accessToken: 't', deviceToken })
    ).resolves.toBeUndefined();
  });
});
