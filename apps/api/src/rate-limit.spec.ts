/**
 * Límite de peticiones con el guard real: las lecturas públicas tienen el techo amplio, lo sensible el
 * estricto, y cada visitante de la tienda cuenta por separado solo si la petición trae el secreto.
 */
import { Controller, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { clientIp } from './common/client-ip';
import { ReadCacheService } from './common/read-cache.service';
import { DiscoveryController } from './modules/discovery/discovery.controller';
import { DiscoveryService } from './modules/discovery/discovery.service';
import { TenantService } from './modules/tenant/tenant.service';
import { rateLimit } from './rate-limit';

@Controller('sensible')
class SensitiveController {
  @Post('apartar')
  hold() {
    return { ok: true };
  }

  @Post('login')
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  login() {
    return { ok: true };
  }
}

const STRICT = 3;
const PUBLIC = 8;
const SECRET = 's'.repeat(32);

async function statuses(count: number, call: () => request.Test) {
  const list: number[] = [];
  for (let i = 0; i < count; i++) list.push((await call()).status);
  return list;
}

const limited = (list: number[]) => list.filter((s) => s === 429).length;

describe('límite de peticiones · lecturas públicas frente a lo sensible', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: rateLimit(STRICT, PUBLIC) }],
          getTracker: (req) => clientIp(req as Parameters<typeof clientIp>[0], SECRET),
        }),
      ],
      controllers: [DiscoveryController, SensitiveController],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: DiscoveryService, useValue: {} },
        { provide: TenantService, useValue: { resolveByHost: async () => null } },
        { provide: ReadCacheService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('la cartelera aguanta el techo amplio', async () => {
    const list = await statuses(PUBLIC + 2, () => http().get('/discovery/facets'));
    expect(list.slice(0, PUBLIC).every((s) => s === 200)).toBe(true);
    expect(limited(list)).toBe(2);
  });

  it('apartar conserva el límite estricto', async () => {
    const list = await statuses(STRICT + 2, () => http().post('/sensible/apartar'));
    expect(limited(list)).toBe(2);
  });

  it('el @Throttle de una ruta sensible sigue mandando', async () => {
    const list = await statuses(3, () => http().post('/sensible/login'));
    expect(limited(list)).toBe(2);
  });

  it('con el secreto, cada visitante cuenta por separado', async () => {
    const hold = (ip: string) =>
      http().post('/sensible/apartar').set('x-bt-client-ip', ip).set('x-bt-ssr-key', SECRET);
    expect(limited(await statuses(STRICT, () => hold('189.203.1.7')))).toBe(0);
    expect(limited(await statuses(STRICT, () => hold('189.203.1.8')))).toBe(0);
    expect(limited(await statuses(1, () => hold('189.203.1.7')))).toBe(1);
  });

  it('sin el secreto, cambiar de IP inventada no evita el límite', async () => {
    let i = 0;
    const list = await statuses(STRICT + 2, () => {
      i += 1;
      return http()
        .post('/sensible/apartar')
        .set('x-bt-client-ip', `9.9.9.${i}`)
        .set('x-forwarded-for', `8.8.8.${i}`)
        .set('x-bt-ssr-key', 'adivina');
    });
    expect(limited(list)).toBe(2);
  });
});
