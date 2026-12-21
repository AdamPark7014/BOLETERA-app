import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryService } from './inventory.service';

/**
 * Soltar un apartado de admisión general cuyo boleto anotado ya lo tomó OTRA orden (21-12-2026).
 *
 * Los boletos de admisión general son intercambiables: la liquidación toma «cualquier boleto HELD de la oferta». Si h2 se
 * pagó y se llevó el boleto T1 que h1 tenía anotado, al soltar h1 el UPDATE por id no encontraba nada y su verdadero
 * boleto (T2) quedaba atorado en HELD sin apartado, perdido para la venta.
 */
describe('InventoryService · soltar admisión general cuyo boleto ya se llevó otra orden', () => {
  function build(freedByIds: number) {
    const prisma = {
      ticket: { updateMany: jest.fn(async () => ({ count: freedByIds })) },
      $executeRaw: jest.fn(async (..._args: unknown[]) => 1),
    };
    const service = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(service, { prisma });
    const release = (
      hold: { eventId: string; offerId: string | null; quantity: number },
      meta: { ticketIds?: string[] } | null
    ) =>
      (
        service as unknown as {
          releaseGeneralAdmissionTickets: (h: unknown, m: unknown) => Promise<void>;
        }
      ).releaseGeneralAdmissionTickets(hold, meta);
    return { prisma, release };
  }

  const hold = { eventId: 'e1', offerId: 'of1', quantity: 1 };

  it('si el boleto anotado ya no está HELD (otra orden se lo llevó), suelta por conteo otro HELD de la oferta', async () => {
    const { prisma, release } = build(0);
    await release(hold, { ticketIds: ['T1'] });
    expect(prisma.ticket.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    // El último valor de la plantilla es la cantidad a soltar: 1 (el faltante).
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(1);
  });

  it('si el boleto anotado sí se soltó por id, no suelta nada más', async () => {
    const { prisma, release } = build(1);
    await release(hold, { ticketIds: ['T1'] });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('suelta solo el FALTANTE: de 3 boletos anotados, 2 siguen HELD y 1 se lo llevaron -> suelta 1 más', async () => {
    const { prisma, release } = build(2);
    await release({ ...hold, quantity: 3 }, { ticketIds: ['T1', 'T2', 'T3'] });
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(1);
  });

  it('el reparto por conteo solo toca boletos SIN asiento: nunca suelta el asiento que otro comprador eligió', async () => {
    const { prisma, release } = build(0);
    await release(hold, { ticketIds: ['T1'] });
    const strings = prisma.$executeRaw.mock.calls[0][0] as unknown as readonly string[];
    expect(strings.join('?')).toContain('"seatId" IS NULL');
  });

  it('sin ficha en Redis suelta por conteo la cantidad del apartado (como antes)', async () => {
    const { prisma, release } = build(0);
    await release({ ...hold, quantity: 2 }, null);
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(2);
  });
});

describe('InventoryService · apartar por cantidad en una zona con asientos numerados', () => {
  type Opts = { seatlessFree: number; seatedFree: boolean };
  function build(opts: Opts) {
    const findMany = jest.fn(async (args: { take?: number }) =>
      Array.from({ length: Math.min(opts.seatlessFree, args.take ?? 99) }, (_, i) => ({
        id: `s${i}`,
      }))
    );
    const findFirst = jest.fn(async () => (opts.seatedFree ? { id: 'seated' } : null));
    const count = jest.fn(async () => 1);
    const prisma = { ticket: { findMany, findFirst, count } };
    const redis = {
      getJson: jest.fn(async () => null),
      setJson: jest.fn(async (_key: string, _value: unknown, _ttl: number) => undefined),
    };
    const saleWindow = {
      assertSaleWindowOpenAndReserve: jest.fn(async () => {
        throw new Error('seguiría por el apartado general');
      }),
    };
    const service = Object.create(InventoryService.prototype) as unknown as Record<string, unknown>;
    Object.assign(service, {
      prisma,
      redis,
      saleWindow,
      holdIdempotencyInflight: new Map(),
    });
    const bestAvailable = jest.fn(async (dto: { quantity: number }) => ({
      holds: Array.from({ length: dto.quantity }, (_, i) => ({ id: `h${i}` })),
      expiresAt: new Date(Date.now() + 300_000),
      seats: [{ seatId: 'A1' }],
      mode: 'RESERVED' as const,
    }));
    service.createBestAvailableHold = bestAvailable;
    const hold = (
      extra: {
        quantity?: number;
        channel?: string;
        idempotencyKey?: string;
        seatIds?: string[];
      } = {}
    ) =>
      (service as unknown as InventoryService).createHold({
        eventId: 'e1',
        offerId: 'of1',
        quantity: extra.quantity ?? 2,
        sessionId: 'sess',
        channel: (extra.channel ?? 'TAQUILLA') as never,
        idempotencyKey: extra.idempotencyKey,
        seatIds: extra.seatIds,
      });
    return { prisma, redis, saleWindow, bestAvailable, hold };
  }

  it('zona numerada (solo asientos): se reparte en asientos, no se rechaza ni se toma un boleto cualquiera', async () => {
    const { bestAvailable, saleWindow, hold } = build({ seatlessFree: 0, seatedFree: true });
    const result = await hold({ quantity: 3 });
    expect(result.holds).toHaveLength(3);
    expect(bestAvailable).toHaveBeenCalledTimes(1);
    // Lo pedido viaja completo, con el tope del canal (staff 100) para que no se recorte a 12.
    expect(bestAvailable.mock.calls[0][0]).toMatchObject({
      eventId: 'e1',
      offerId: 'of1',
      quantity: 3,
      maxQuantity: 100,
      sessionId: 'sess',
    });
    // El apartado por asientos reserva su propio cupo: aquí no se reserva dos veces.
    expect(saleWindow.assertSaleWindowOpenAndReserve).not.toHaveBeenCalled();
  });

  it('admisión general, pista de pie o evento sin plano (boletos sin asiento libres): se vende por cantidad como siempre', async () => {
    const { bestAvailable, saleWindow, hold } = build({ seatlessFree: 5, seatedFree: false });
    await expect(hold({ quantity: 2 })).rejects.toThrow('seguiría por el apartado general');
    expect(saleWindow.assertSaleWindowOpenAndReserve).toHaveBeenCalledTimes(1);
    expect(bestAvailable).not.toHaveBeenCalled();
  });

  it('zona mixta con boletos sin asiento de sobra: sigue siendo apartado general', async () => {
    const { bestAvailable, prisma, hold } = build({ seatlessFree: 4, seatedFree: true });
    await expect(hold({ quantity: 4 })).rejects.toThrow('seguiría por el apartado general');
    expect(bestAvailable).not.toHaveBeenCalled();
    expect(prisma.ticket.findFirst).not.toHaveBeenCalled();
  });

  it('zona mixta que ya no tiene suficientes boletos sin asiento pero sí asientos libres: se reparte en asientos', async () => {
    const { bestAvailable, hold } = build({ seatlessFree: 1, seatedFree: true });
    await hold({ quantity: 3 });
    expect(bestAvailable).toHaveBeenCalledTimes(1);
  });

  it('sin boletos libres de ningún tipo no se inventa nada: sigue al apartado general, que dice cuántos quedan', async () => {
    const { bestAvailable, hold } = build({ seatlessFree: 0, seatedFree: false });
    await expect(hold({ quantity: 2 })).rejects.toThrow('seguiría por el apartado general');
    expect(bestAvailable).not.toHaveBeenCalled();
  });

  it('pidiendo asientos concretos no se cambia nada: ni se consulta si la zona es numerada', async () => {
    const { prisma, hold } = build({ seatlessFree: 0, seatedFree: true });
    await expect(hold({ seatIds: ['a', 'b'], quantity: undefined })).rejects.toThrow(
      'seguiría por el apartado general'
    );
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });

  it('con llave de idempotencia guarda la huella de lo PEDIDO (cantidad) y no pasa la llave al apartado por asientos', async () => {
    const { bestAvailable, redis, hold } = build({ seatlessFree: 0, seatedFree: true });
    await hold({ quantity: 2, idempotencyKey: 'k-1' });
    expect(bestAvailable.mock.calls[0][0]).not.toHaveProperty('idempotencyKey');
    expect(redis.setJson).toHaveBeenCalledTimes(1);
    // Lo guardado trae los ids de los apartados, para que repetir la misma llave devuelva los mismos.
    expect(redis.setJson.mock.calls[0][1]).toMatchObject({ holdIds: ['h0', 'h1'] });
  });

  it('si en la zona numerada no alcanzan los asientos libres, el error sigue siendo el de siempre: 409 «Only N of M»', async () => {
    const { bestAvailable, prisma, hold } = build({ seatlessFree: 0, seatedFree: true });
    bestAvailable.mockRejectedValueOnce(new BadRequestException('Not enough tickets available'));
    const error = (await hold({ quantity: 3 }).catch((e) => e)) as ConflictException;
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getStatus()).toBe(409);
    expect(error.message).toBe('Only 1 of 3 tickets available for this offer');
    expect(prisma.ticket.count).toHaveBeenCalledTimes(1);
  });

  it('otros errores del reparto (asiento ocupado, ventana cerrada) pasan tal cual', async () => {
    const { bestAvailable, hold } = build({ seatlessFree: 0, seatedFree: true });
    const taken = new ConflictException('Seat X held by another user');
    bestAvailable.mockRejectedValueOnce(taken);
    await expect(hold({ quantity: 2 })).rejects.toBe(taken);
  });

  it('la cantidad llega sin validar: «2» como texto no rompe la consulta de boletos libres', async () => {
    const { prisma, hold } = build({ seatlessFree: 0, seatedFree: true });
    await hold({ quantity: '2' as unknown as number });
    const args = prisma.ticket.findMany.mock.calls[0][0] as { take: number };
    expect(args.take).toBe(2);
  });

  it('un tope por canal: la web nunca pasa de 20', async () => {
    const { bestAvailable, hold } = build({ seatlessFree: 0, seatedFree: true });
    await hold({ quantity: 6, channel: 'WEB' });
    expect(bestAvailable.mock.calls[0][0]).toMatchObject({ maxQuantity: 20 });
    await expect(hold({ quantity: 21, channel: 'WEB' })).rejects.toThrow(/between 1 and 20/);
  });
});
