import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryService } from './inventory.service';

/**
 * «Mejores lugares» con más gente comprando. Antes elegía por el estado en la base e ignoraba el candado: devolvía 409
 * con el mismo asiento hasta que vencía, aunque hubiera otros libres.
 */
describe('InventoryService · mejores lugares con asientos en disputa', () => {
  function build(options: {
    locked?: string[];
    takenOnClaim?: string[];
    quotaError?: Error;
    accessible?: string[];
  }) {
    const seats = [1, 2, 3, 4].map((n) => ({
      id: `t${n}`,
      seatId: `s${n}`,
      section: 'Platea',
      row: 'A',
      seatNumber: String(n),
      status: 'AVAILABLE',
      seat: {
        x: n * 10,
        y: 10,
        viewQuality: null,
        accessible: (options.accessible ?? []).includes(`s${n}`),
      },
    }));
    const locked = new Set((options.locked ?? []).map((id) => `hold:e1:${id}`));
    const raced = new Set((options.takenOnClaim ?? []).map((id) => `hold:e1:${id}`));
    const redis = {
      existingKeys: jest.fn(async (keys: string[]) => new Set(keys.filter((k) => locked.has(k)))),
      acquireLock: jest.fn(async (key: string) =>
        locked.has(key) || raced.has(key) ? 'TAKEN' : 'ACQUIRED'
      ),
      releaseLock: jest.fn().mockResolvedValue(true),
      setJson: jest.fn().mockResolvedValue(true),
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 't', offerId: 'o1' }]),
      seatHold: {
        create: jest.fn(async ({ data }: { data: object }) => ({ id: 'h', ...data })),
      },
    };
    const prisma = {
      offer: { findFirst: jest.fn().mockResolvedValue({ id: 'o1' }) },
      ticket: { findMany: jest.fn().mockResolvedValue(seats) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const releasePhaseQuota = jest.fn().mockResolvedValue(undefined);
    const service = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(service, {
      prisma,
      redis,
      holdIdempotencyInflight: new Map(),
      saleWindow: {
        assertSaleWindowOpenAndReserve: jest.fn().mockResolvedValue({ quota: null }),
        releasePhaseQuota,
      },
      quotas: {
        assertAvailable: options.quotaError
          ? jest.fn().mockRejectedValue(options.quotaError)
          : jest.fn().mockResolvedValue(undefined),
      },
      stageOf: async () => null,
      holdTtlForEvent: async () => 300,
      attachHoldQuotes: async () => undefined,
      refundSessionBudget: async () => undefined,
      assertSessionBudget: async () => undefined,
      requireRedis: () => true,
    });
    const best = (quantity = 1, accessible?: boolean) =>
      service.createBestAvailableHold({
        eventId: 'e1',
        offerId: 'o1',
        quantity,
        sessionId: 'x',
        accessible,
      });
    return { best, redis, releasePhaseQuota, tx };
  }

  it('salta los asientos con candado de otra compra', async () => {
    const { best, redis } = build({ locked: ['s1', 's2', 's3'] });
    expect((await best()).seats.map((s) => s.seatId)).toEqual(['s4']);
    expect(redis.acquireLock).toHaveBeenCalledTimes(1);
  });

  it('si alguien se adelanta justo al apartar, prueba con el siguiente y devuelve el cupo', async () => {
    const { best, releasePhaseQuota } = build({ takenOnClaim: ['s1', 's2', 's3'] });
    expect((await best()).seats.map((s) => s.seatId)).toEqual(['s4']);
    expect(releasePhaseQuota).toHaveBeenCalled();
  });

  it('sin suficientes asientos fuera de candado, lo dice en vez de repetir el 409', async () => {
    const { best } = build({ locked: ['s1', 's2', 's3'] });
    await expect(best(2)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accessible: solo aparta butacas accesibles y lo dice en la respuesta', async () => {
    const { best, tx } = build({ accessible: ['s3'] });
    const hold = await best(1, true);
    expect(hold.seats.map((s) => s.seatId)).toEqual(['s3']);
    expect(hold.seats[0].accessible).toBe(true);
    expect(hold.accessible).toBe(true);
    expect(tx.seatHold.create).toHaveBeenCalledTimes(1);
    expect(
      (tx.seatHold.create.mock.calls[0] as unknown as [{ data: { seatId: string } }])[0].data.seatId
    ).toBe('s3');
  });

  it('accessible: si no alcanzan las accesibles, lo dice (no aparta una butaca común)', async () => {
    const { best, tx } = build({ accessible: ['s3'] });
    await expect(best(2, true)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.seatHold.create).not.toHaveBeenCalled();
  });

  it('accessible: una accesible con candado de otra compra se salta, y sin otra libre no aparta nada', async () => {
    const { best, tx } = build({ accessible: ['s3'], locked: ['s3'] });
    await expect(best(1, true)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.seatHold.create).not.toHaveBeenCalled();
  });

  it('sin accessible todo sigue igual: elige entre todas las butacas', async () => {
    const { best } = build({ accessible: ['s3'] });
    const hold = await best(1);
    expect(hold.accessible).toBe(false);
    expect(hold.seats).toHaveLength(1);
  });

  it('un 409 que no es de asiento (cupo del canal) no se reintenta', async () => {
    const { best, releasePhaseQuota } = build({
      quotaError: new ConflictException('Cupo agotado'),
    });
    await expect(best()).rejects.toThrow('Cupo agotado');
    expect(releasePhaseQuota).toHaveBeenCalledTimes(1);
  });
});
