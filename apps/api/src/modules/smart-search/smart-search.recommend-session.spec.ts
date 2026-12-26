import type { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtStrategy } from '../auth/jwt.strategy';
import { TenantService } from '../tenant/tenant.service';
import { SmartSearchController } from './smart-search.controller';
import { SmartSearchService } from './smart-search.service';

/** Con el `userId` del cuerpo cualquiera podía deducir los gustos de otra persona. */
describe('POST /smart-search/recommend: de quién son las recomendaciones', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const recommend = jest.fn().mockResolvedValue({ items: [], reason: 'cartelera' });
  const resolveUser = jest.fn(async (p: { sub: string }) => {
    if (p.sub === 'baja') throw new Error('cuenta desactivada');
    return { sub: p.sub, email: 'a@prueba.test' };
  });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'solo-para-esta-prueba' })],
      controllers: [SmartSearchController],
      providers: [
        { provide: SmartSearchService, useValue: { recommend } },
        { provide: TenantService, useValue: { resolveByHost: async () => ({ id: 'org-1' }) } },
        { provide: JwtStrategy, useValue: { resolveUser } },
      ],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    jwt = mod.get(JwtService);
  });
  afterAll(() => app.close());
  beforeEach(() => recommend.mockClear());

  const pedir = (token?: string) => {
    const r = request(app.getHttpServer()).post('/smart-search/recommend');
    if (token) r.set('Authorization', `Bearer ${token}`);
    return r.send({ userId: 'otra-persona', viewedEventIds: ['ev-1'], limit: 4 }).expect(201);
  };
  const usado = () => recommend.mock.calls[0][0];

  it('sin sesión ignora el userId del cuerpo y sigue respondiendo', async () => {
    await pedir();
    expect(usado()).toEqual({
      orgId: 'org-1',
      userId: undefined,
      viewedEventIds: ['ev-1'],
      limit: 4,
    });
  });

  it('con sesión usa la cuenta de la sesión, no la del cuerpo', async () => {
    await pedir(jwt.sign({ sub: 'yo' }));
    expect(usado().userId).toBe('yo');
  });

  it.each([
    ['token inválido', () => 'no-es-un-token'],
    ['cuenta desactivada', () => jwt.sign({ sub: 'baja' })],
    ['ticket de transmisión', () => jwt.sign({ sub: 'yo', purpose: 'stream' })],
  ])('con %s responde como invitado', async (_n, token) => {
    await pedir(token());
    expect(usado().userId).toBeUndefined();
  });
});
