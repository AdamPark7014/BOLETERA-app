import { ForbiddenException } from '@nestjs/common';
import { createHash } from 'crypto';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { AuthService } from './auth.service';

/**
 * Auditoría 19-12-2026: blackticketapp.com corre con NODE_ENV=staging y varias
 * defensas solo se encendían con `=== 'production'`.
 */
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe('olvidé mi contraseña en el servidor', () => {
  function build() {
    const prisma = {
      user: {
        findUnique: jest.fn(async () => ({
          id: 'admin',
          email: 'admin@x.mx',
          password: 'hash',
          firstName: 'A',
        })),
        findFirst: jest.fn(async () => ({
          id: 'admin',
          email: 'admin@x.mx',
          password: 'hash',
          firstName: 'A',
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const notifications = { enqueueEmail: jest.fn(async () => undefined) };
    const service = new AuthService(
      prisma as never,
      {} as never,
      notifications as never,
      {} as never,
      {} as never
    );
    return { service, notifications };
  }

  it('con NODE_ENV=staging la respuesta NO trae el enlace (solo va por correo)', async () => {
    process.env.NODE_ENV = 'staging';
    const { service, notifications } = build();
    const res = await service.forgotPassword('admin@x.mx');
    expect(res).not.toHaveProperty('devResetUrl');
    expect(notifications.enqueueEmail).toHaveBeenCalledTimes(1);
  });

  it('en la laptop sigue el atajo de desarrollo', async () => {
    process.env.NODE_ENV = 'development';
    const { service } = build();
    await expect(service.forgotPassword('admin@x.mx')).resolves.toHaveProperty('devResetUrl');
  });
});

describe('PIN de gerente', () => {
  const hash = (pin: string) => createHash('sha256').update(`boletera-mgr:${pin}`).digest('hex');
  function build(managerPinHash?: string) {
    const prisma = {
      organization: {
        findUnique: jest.fn(async () => ({
          id: 'org',
          settings: managerPinHash ? { managerPinHash } : {},
        })),
      },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    const check = (pin?: string) =>
      (
        service as unknown as { assertManagerPin(o: string, p?: string): Promise<void> }
      ).assertManagerPin('org', pin);
    return { check };
  }

  it('en el servidor no existe el PIN por omisión 2468', async () => {
    process.env.NODE_ENV = 'staging';
    await expect(build().check('2468')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('5 fallos seguidos bloquean hasta el PIN correcto', async () => {
    process.env.NODE_ENV = 'staging';
    const { check } = build(hash('9137'));
    for (let i = 0; i < 5; i++) {
      await expect(check(String(1000 + i))).rejects.toThrow('PIN de gerente inválido');
    }
    await expect(check('9137')).rejects.toThrow(/Demasiados intentos/);
  });

  it('el PIN correcto pasa y limpia los fallos', async () => {
    process.env.NODE_ENV = 'staging';
    const { check } = build(hash('9137'));
    await expect(check('0000')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(check('9137')).resolves.toBeUndefined();
  });
});
