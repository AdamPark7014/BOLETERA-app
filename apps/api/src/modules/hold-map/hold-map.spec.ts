import { INestApplication, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { HoldMapController } from './hold-map.controller';
import { HoldMapService, sinContacto } from './hold-map.service';

/** Puertas de `GET /hold-map/events/:eventId` con los guardias reales de rol y de organización. */
describe('Plano de apartados · quién puede leerlo', () => {
  let app: INestApplication;

  const hold = (id: string, cashierId: string | null, extra: object = {}) => ({
    id,
    seatId: `s-${id}`,
    quantity: 1,
    channel: cashierId ? 'TAQUILLA' : 'WEB',
    cashierId,
    sessionId: 'turno',
    orderId: null,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    ...extra,
  });

  const prisma = {
    event: {
      findUnique: jest.fn(async () => ({ organizationId: 'org-1' })),
      findFirst: jest.fn(async () => ({ holdExpiration: 900 })),
    },
    ticket: {
      findMany: jest.fn(async () => [
        { seatId: 's-a', status: 'HELD' },
        { seatId: 's-b', status: 'AVAILABLE' },
        { seatId: 's-c', status: 'USED' },
        { seatId: 's-d', status: 'BLOCKED' },
      ]),
    },
    seatHold: {
      findMany: jest.fn(async () => [
        hold('a', 'caja-1'),
        hold('e', null),
        hold('f', 'jefa', { sessionId: 'admin-jefa' }),
      ]),
    },
    inventoryBlock: {
      findMany: jest.fn(async () => [
        {
          id: 'b1',
          seatId: 's-d',
          category: 'CORTESIA',
          label: 'Patrocinador',
          reason: 'Avisar a ana@correo.mx o al 222 123 4567',
          blockedBy: 'jefa',
          createdAt: new Date(),
        },
      ]),
    },
    offer: {
      findMany: jest.fn(async () => [{ id: 'o', name: 'VIP', zone: 'VIP', basePrice: 100 }]),
    },
    user: {
      findMany: jest.fn(async () => [
        { id: 'caja-1', firstName: 'Rosa', lastName: 'Martínez' },
        { id: 'jefa', firstName: 'Laura', lastName: 'Mora' },
      ]),
    },
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [HoldMapController],
      providers: [HoldMapService, { provide: PrismaService, useValue: prisma }],
    })
      // El de sesión se sustituye: sin cabecera responde 401. Rol y organización son los reales.
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest();
          const raw = req.headers['x-usuario'];
          if (!raw) throw new UnauthorizedException();
          req.user = JSON.parse(String(raw));
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(() => app?.close());

  const get = (user?: { sub: string; role: string; organizationId: string | null }) => {
    const call = request(app.getHttpServer()).get('/hold-map/events/ev-1');
    return user ? call.set('x-usuario', JSON.stringify(user)) : call;
  };
  const de = (role: string, sub = 'u', organizationId: string | null = 'org-1') => ({
    sub,
    role,
    organizationId,
  });

  it('sin sesión: 401', async () => {
    await get().expect(401);
  });

  it.each(['PROMOTER', 'CUSTOMER', 'SCANNER', 'FINANCE', 'AFFILIATE'])('%s: 403', async (role) => {
    await get(de(role)).expect(403);
  });

  it.each(['ADMIN', 'VENUE_MANAGER', 'TAQUILLA', 'ARTIST'])(
    '%s de otra organización: 403, sin leer nada',
    async (role) => {
      prisma.seatHold.findMany.mockClear();
      await get(de(role, 'u', 'org-2')).expect(403);
      await get(de(role, 'u', null)).expect(403);
      expect(prisma.seatHold.findMany).not.toHaveBeenCalled();
    }
  );

  it('administración: todo, con nombres del personal y sin caché', async () => {
    const res = await get(de('ADMIN', 'jefa')).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body.access).toBe('manage');
    expect(res.body.seats).toEqual({
      free: ['s-b'],
      sold: ['s-c'],
      held: ['s-a'],
      blocked: ['s-d'],
    });
    expect(
      res.body.holds.map((h: Record<string, unknown>) => [h.kind, h.who, h.canRelease])
    ).toEqual([
      ['box', 'Rosa M.', true],
      ['online', null, true],
      ['admin', 'Laura M.', true],
    ]);
    expect(res.body.blocks[0]).toMatchObject({ reason: expect.stringContaining('ana@correo.mx') });
  });

  it('taquilla: ve todo, suelta solo lo suyo y el motivo llega sin correo ni teléfono', async () => {
    const res = await get(de('TAQUILLA', 'caja-1')).expect(200);
    expect(res.body.access).toBe('box');
    expect(res.body.holds.map((h: { canRelease: boolean }) => h.canRelease)).toEqual([
      true,
      false,
      false,
    ]);
    expect(res.body.blocks[0].reason).toBe('Avisar a … o al …');
  });

  it('artista: solo mira, sin nombres ni motivos', async () => {
    prisma.user.findMany.mockClear();
    const res = await get(de('ARTIST')).expect(200);
    expect(res.body.access).toBe('read');
    expect(res.body.holds.every((h: { canRelease: boolean }) => !h.canRelease)).toBe(true);
    expect(res.body.holds.map((h: { who: string | null }) => h.who)).toEqual([null, null, null]);
    expect(res.body.blocks[0]).toMatchObject({ reason: null, label: null, by: null });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('quita correos y teléfonos, no los números de fila', () => {
    expect(sinContacto('Fila 12, asientos 3 a 8 para x@y.com')).toBe(
      'Fila 12, asientos 3 a 8 para …'
    );
  });
});
