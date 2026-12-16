import { Prisma } from '@prisma/client';
import {
  NotificationOutboxService,
  OUTBOX_LEASE_MS,
  OUTBOX_MAX_ATTEMPTS,
  outboxBackoffMs,
  shortError,
  withoutSecrets,
} from './notification-outbox.service';

type OutboxRow = {
  id: string;
  kind: string;
  dedupeKey: string | null;
  orderId: string | null;
  organizationId: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  status: 'PENDING' | 'SENT' | 'FAILED';
  nextAttemptAt: Date;
  lastError: string | null;
  sentAt: Date | null;
};

/** Tabla `NotificationOutbox` en memoria, con la semántica de transición condicionada de Prisma. */
function memoryOutbox() {
  const rows: OutboxRow[] = [];
  let seq = 0;

  const matches = (r: OutboxRow, where: any): boolean => {
    if (where.id && r.id !== where.id) return false;
    if (where.status && r.status !== where.status) return false;
    if (where.organizationId && r.organizationId !== where.organizationId) return false;
    if (
      where.nextAttemptAt instanceof Date &&
      r.nextAttemptAt.getTime() !== where.nextAttemptAt.getTime()
    )
      return false;
    if (where.nextAttemptAt?.lte && r.nextAttemptAt > where.nextAttemptAt.lte) return false;
    if (where.sentAt?.gte && !(r.sentAt && r.sentAt >= where.sentAt.gte)) return false;
    if (where.sentAt?.lt && !(r.sentAt && r.sentAt < where.sentAt.lt)) return false;
    return true;
  };

  const notificationOutbox = {
    create: jest.fn(async ({ data }: any) => {
      if (data.dedupeKey && rows.some((r) => r.dedupeKey === data.dedupeKey)) {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      const row: OutboxRow = {
        id: `n${++seq}`,
        status: 'PENDING',
        sentAt: null,
        lastError: null,
        attempts: 0,
        nextAttemptAt: new Date(),
        ...data,
      };
      rows.push(row);
      return { id: row.id };
    }),
    findFirst: jest.fn(async ({ where }: any) => {
      const found = rows
        .filter((r) => matches(r, where))
        .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime());
      return found[0] ? { ...found[0] } : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const r of rows) {
        if (!matches(r, where)) continue;
        for (const [key, value] of Object.entries(data)) {
          if (value && typeof value === 'object' && 'increment' in (value as object)) {
            (r as any)[key] += (value as any).increment;
          } else {
            (r as any)[key] = value;
          }
        }
        count++;
      }
      return { count };
    }),
    count: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
    deleteMany: jest.fn(async ({ where }: any) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) rows.splice(i, 1);
      return { count: before - rows.length };
    }),
  };
  return { prisma: { notificationOutbox } as never, rows, notificationOutbox };
}

const NOW = new Date('2026-12-16T12:00:00.000Z');

describe('notification outbox: utilidades', () => {
  it('el retroceso crece al doble y topa en 30 minutos', () => {
    expect(outboxBackoffMs(1)).toBe(30_000);
    expect(outboxBackoffMs(2)).toBe(60_000);
    expect(outboxBackoffMs(3)).toBe(120_000);
    expect(outboxBackoffMs(20)).toBe(30 * 60_000);
  });

  it('shortError limpia correos y cifras largas y recorta', () => {
    expect(shortError(new Error('rechazó a ana@ejemplo.com en la tarjeta 4111111111111111'))).toBe(
      'rechazó a [correo] en la tarjeta [n]'
    );
    expect(shortError('x'.repeat(500))).toHaveLength(200);
    expect(shortError(undefined)).toBe('Error desconocido');
  });

  it('withoutSecrets quita accessToken y conserva el resto', () => {
    expect(withoutSecrets({ orderId: 'o1', accessToken: 'secreto', email: 'a@b.com' })).toEqual({
      orderId: 'o1',
      email: 'a@b.com',
    });
  });
});

describe('NotificationOutboxService', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick'] });
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  function build() {
    const mem = memoryOutbox();
    return { ...mem, service: new NotificationOutboxService(mem.prisma) };
  }

  describe('save', () => {
    it('guarda el aviso sin credenciales y con el error limpio', async () => {
      const { service, rows } = build();

      const result = await service.save({
        kind: 'order.confirmation',
        orderId: 'o1',
        organizationId: 'org1',
        payload: {
          type: 'order.confirmation',
          orderId: 'o1',
          email: 'a@b.com',
          accessToken: 'SECRETO',
        },
        error: new Error('connect ECONNREFUSED 10.0.0.5:6379 para ana@ejemplo.com'),
      });

      expect(result.created).toBe(true);
      expect(rows[0].payload).toEqual({
        type: 'order.confirmation',
        orderId: 'o1',
        email: 'a@b.com',
      });
      expect(JSON.stringify(rows[0])).not.toContain('SECRETO');
      expect(rows[0].lastError).toBe('connect ECONNREFUSED 10.0.0.5:6379 para [correo]');
    });

    it('si se guarda por un fallo de la cola, ese fue el intento 1 y espera el primer retroceso', async () => {
      const { service, rows } = build();

      await service.save({ kind: 'x', payload: {}, error: new Error('Redis') });

      expect(rows[0].attempts).toBe(1);
      expect(rows[0].nextAttemptAt.getTime()).toBe(NOW.getTime() + 30_000);
    });

    it('sin error nace en intento 0 y listo para reenviarse ya', async () => {
      const { service, rows } = build();

      await service.save({ kind: 'x', payload: {} });

      expect(rows[0].attempts).toBe(0);
      expect(rows[0].nextAttemptAt.getTime()).toBe(NOW.getTime());
    });

    it('una llave repetida no crea otra fila y avisa que ya existía', async () => {
      const { service, rows } = build();

      const first = await service.save({
        kind: 'event.reminder',
        dedupeKey: 'reminder:o1',
        payload: {},
      });
      const second = await service.save({
        kind: 'event.reminder',
        dedupeKey: 'reminder:o1',
        payload: {},
      });

      expect(first.created).toBe(true);
      expect(second).toEqual({ id: null, created: false });
      expect(rows).toHaveLength(1);
    });

    it('un error distinto de la llave repetida sí se propaga', async () => {
      const { service, notificationOutbox } = build();
      notificationOutbox.create.mockRejectedValueOnce(new Error('base caída'));

      await expect(service.save({ kind: 'x', payload: {} })).rejects.toThrow('base caída');
    });
  });

  describe('claimNext', () => {
    it('reclama el vencido más antiguo, suma un intento y le pone un arriendo', async () => {
      const { service, rows } = build();
      await service.save({ kind: 'a', payload: {}, nextAttemptAt: new Date(NOW.getTime() - 5000) });
      await service.save({ kind: 'b', payload: {}, nextAttemptAt: new Date(NOW.getTime() - 9000) });

      const claimed = await service.claimNext(NOW);

      expect(claimed?.kind).toBe('b');
      expect(claimed?.attempts).toBe(1);
      const row = rows.find((r) => r.kind === 'b')!;
      expect(row.nextAttemptAt.getTime()).toBe(NOW.getTime() + OUTBOX_LEASE_MS);
    });

    it('no toca avisos que aún no vencen ni los ya enviados o fallidos', async () => {
      const { service, rows } = build();
      await service.save({
        kind: 'futuro',
        payload: {},
        nextAttemptAt: new Date(NOW.getTime() + 60_000),
      });
      await service.save({ kind: 'enviado', payload: {} });
      await service.save({ kind: 'fallido', payload: {} });
      rows[1].status = 'SENT';
      rows[2].status = 'FAILED';

      expect(await service.claimNext(NOW)).toBeNull();
    });

    it('dos réplicas a la vez no reclaman el mismo aviso', async () => {
      const { service } = build();
      await service.save({ kind: 'unico', payload: {} });

      const [a, b] = await Promise.all([service.claimNext(NOW), service.claimNext(NOW)]);

      expect([a, b].filter(Boolean)).toHaveLength(1);
    });

    it('mientras está arrendado nadie más lo toma; si el worker muere, se libera solo', async () => {
      const { service } = build();
      await service.save({ kind: 'unico', payload: {} });
      await service.claimNext(NOW);

      expect(await service.claimNext(NOW)).toBeNull();
      const later = new Date(NOW.getTime() + OUTBOX_LEASE_MS + 1000);
      expect((await service.claimNext(later))?.attempts).toBe(2);
    });
  });

  describe('markSent / markAttemptFailed', () => {
    it('markSent cierra el aviso y limpia el error', async () => {
      const { service, rows } = build();
      const { id } = await service.save({ kind: 'x', payload: {}, error: new Error('Redis') });

      await service.markSent(id!, NOW);

      expect(rows[0]).toMatchObject({ status: 'SENT', lastError: null, sentAt: NOW });
    });

    it('un fallo reprograma con retroceso y guarda el error', async () => {
      const { service, rows } = build();
      const { id } = await service.save({ kind: 'x', payload: {} });

      const exhausted = await service.markAttemptFailed(id!, 3, new Error('timeout'), NOW);

      expect(exhausted).toBe(false);
      expect(rows[0].status).toBe('PENDING');
      expect(rows[0].nextAttemptAt.getTime()).toBe(NOW.getTime() + 120_000);
      expect(rows[0].lastError).toBe('timeout');
    });

    it('al agotar los intentos pasa a FAILED y ya no se reclama', async () => {
      const { service, rows } = build();
      const { id } = await service.save({ kind: 'x', payload: {} });

      const exhausted = await service.markAttemptFailed(
        id!,
        OUTBOX_MAX_ATTEMPTS,
        new Error('x'),
        NOW
      );

      expect(exhausted).toBe(true);
      expect(rows[0].status).toBe('FAILED');
      expect(await service.claimNext(new Date(NOW.getTime() + 10 * 60_000 * 60))).toBeNull();
    });

    it('no revive un aviso que otro proceso ya marcó como enviado', async () => {
      const { service, rows } = build();
      const { id } = await service.save({ kind: 'x', payload: {} });
      await service.markSent(id!, NOW);

      await service.markAttemptFailed(id!, 1, new Error('tarde'), NOW);

      expect(rows[0].status).toBe('SENT');
    });
  });

  describe('requeueFailed', () => {
    it('regresa los FAILED a PENDING con intentos en cero', async () => {
      const { service, rows } = build();
      await service.save({ kind: 'a', payload: {}, organizationId: 'org1' });
      await service.save({ kind: 'b', payload: {}, organizationId: 'org2' });
      rows.forEach((r) => {
        r.status = 'FAILED';
        r.attempts = 8;
      });

      const count = await service.requeueFailed({}, NOW);

      expect(count).toBe(2);
      expect(rows.every((r) => r.status === 'PENDING' && r.attempts === 0)).toBe(true);
    });

    it('con organización solo mueve los de esa organización', async () => {
      const { service, rows } = build();
      await service.save({ kind: 'a', payload: {}, organizationId: 'org1' });
      await service.save({ kind: 'b', payload: {}, organizationId: 'org2' });
      rows.forEach((r) => (r.status = 'FAILED'));

      const count = await service.requeueFailed({ organizationId: 'org1' }, NOW);

      expect(count).toBe(1);
      expect(rows.find((r) => r.organizationId === 'org1')!.status).toBe('PENDING');
      expect(rows.find((r) => r.organizationId === 'org2')!.status).toBe('FAILED');
    });
  });

  describe('stats / purgeSent', () => {
    it('cuenta por estado y por organización', async () => {
      const { service, rows } = build();
      await service.save({ kind: 'a', payload: {}, organizationId: 'org1' });
      await service.save({ kind: 'b', payload: {}, organizationId: 'org1' });
      await service.save({ kind: 'c', payload: {}, organizationId: 'org2' });
      rows[1].status = 'FAILED';
      rows[2].status = 'SENT';
      rows[2].sentAt = new Date(NOW.getTime() - 3600_000);

      expect(await service.stats({}, NOW)).toEqual({ pending: 1, failed: 1, sent24h: 1 });
      expect(await service.stats({ organizationId: 'org1' }, NOW)).toEqual({
        pending: 1,
        failed: 1,
        sent24h: 0,
      });
    });

    it('purgeSent solo borra enviados con más de 30 días', async () => {
      const { service, rows } = build();
      await service.save({ kind: 'viejo', payload: {} });
      await service.save({ kind: 'reciente', payload: {} });
      await service.save({ kind: 'pendiente', payload: {} });
      rows[0].status = 'SENT';
      rows[0].sentAt = new Date(NOW.getTime() - 31 * 24 * 3600_000);
      rows[1].status = 'SENT';
      rows[1].sentAt = new Date(NOW.getTime() - 2 * 24 * 3600_000);

      const deleted = await service.purgeSent(30, NOW);

      expect(deleted).toBe(1);
      expect(rows.map((r) => r.kind).sort()).toEqual(['pendiente', 'reciente']);
    });
  });
});
