import { BadRequestException } from '@nestjs/common';
import { CLAIM_TTL_MS, WaitlistService } from './waitlist.service';

describe('WaitlistService (lista de espera DICE)', () => {
  const now = new Date('2026-11-17T15:00:00.000Z');

  function setup() {
    const prisma = {
      event: {
        findUnique: jest.fn(),
      },
      waitlistEntry: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
        groupBy: jest.fn(),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const notifications = { enqueueEmail: jest.fn().mockResolvedValue(undefined) };
    const service = new WaitlistService(prisma as never, audit as never, notifications as never);
    return { prisma, audit, notifications, service };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('offerNext notifica al PENDING con más prioridad y abre claim de 60 min', async () => {
    const { prisma, notifications, service } = setup();
    prisma.waitlistEntry.findFirst
      .mockResolvedValueOnce(null) // sin claim vigente
      .mockResolvedValueOnce({
        id: 'w1',
        eventId: 'e1',
        email: 'fan@ejemplo.com',
        quantity: 1,
        offerId: null,
        priority: 1,
      });
    prisma.event.findUnique.mockResolvedValue({
      id: 'e1',
      title: 'Concierto',
      slug: 'concierto',
      organizationId: 'org1',
    });
    prisma.waitlistEntry.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'w1',
        eventId: 'e1',
        email: 'fan@ejemplo.com',
        quantity: 1,
        ...data,
      })
    );

    const entry = await service.offerNext('e1', { facePrice: 500, source: 'test' });

    expect(entry).toMatchObject({
      status: 'NOTIFIED',
      claimToken: expect.any(String),
    });
    expect(entry!.claimExpiresAt!.getTime() - now.getTime()).toBe(CLAIM_TTL_MS);
    expect(notifications.enqueueEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'fan@ejemplo.com',
        data: expect.objectContaining({
          claimUrl: expect.stringContaining('/espera/'),
        }),
      })
    );
  });

  it('offerNext no abre otro claim si ya hay uno vigente', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findFirst.mockResolvedValueOnce({ id: 'active' });

    await expect(service.offerNext('e1')).resolves.toBeNull();
    expect(prisma.waitlistEntry.update).not.toHaveBeenCalled();
  });

  it('getByClaimToken con turno vigente dice cuánto dura el turno de compra', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findUnique.mockResolvedValueOnce({
      id: 'w1',
      eventId: 'e1',
      status: 'NOTIFIED',
      claimExpiresAt: new Date(now.getTime() + 47 * 60 * 1000),
      email: 'fan@ejemplo.com',
      quantity: 2,
      offerId: 'o1',
      reservedTicketId: null,
      facePrice: 502.2,
      event: {
        id: 'e1',
        title: 'Concierto',
        slug: 'concierto',
        startsAt: now,
        organizationId: 'org1',
        image: null,
      },
    });

    const claim = await service.getByClaimToken('tok');

    expect(claim.claimWindowSeconds).toBe(CLAIM_TTL_MS / 1000);
    expect(claim.claimExpiresAt).toBe(new Date(now.getTime() + 47 * 60 * 1000).toISOString());
    expect(claim.facePrice).toBe(502.2);
  });

  it('getByClaimToken vence el enlace y lanza BadRequestException', async () => {
    const { prisma, service } = setup();
    const expiredAt = new Date(now.getTime() - 1000);
    prisma.waitlistEntry.findUnique
      .mockResolvedValueOnce({
        id: 'w1',
        eventId: 'e1',
        status: 'NOTIFIED',
        claimExpiresAt: expiredAt,
        email: 'fan@ejemplo.com',
        quantity: 1,
        offerId: null,
        reservedTicketId: null,
        facePrice: null,
        event: {
          id: 'e1',
          title: 'Concierto',
          slug: 'concierto',
          startsAt: now,
          organizationId: 'org1',
          image: null,
        },
      })
      .mockResolvedValueOnce({ id: 'w1', eventId: 'e1', status: 'NOTIFIED' });
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
    prisma.waitlistEntry.findFirst.mockResolvedValue(null);
    prisma.event.findUnique.mockResolvedValue({
      id: 'e1',
      title: 'Concierto',
      slug: 'concierto',
      organizationId: 'org1',
    });

    await expect(service.getByClaimToken('tok')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'w1', status: 'NOTIFIED' },
        data: expect.objectContaining({ status: 'EXPIRED' }),
      })
    );
  });

  it('expireClaim marca EXPIRED y ofrece al siguiente', async () => {
    const { prisma, service } = setup();
    const offerSpy = jest.spyOn(service, 'offerNext').mockResolvedValue(null);
    prisma.waitlistEntry.findUnique.mockResolvedValue({
      id: 'w1',
      eventId: 'e1',
      status: 'NOTIFIED',
    });
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });

    await service.expireClaim('w1');

    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'w1', status: 'NOTIFIED' },
        data: expect.objectContaining({ status: 'EXPIRED', claimToken: null }),
      })
    );
    expect(offerSpy).toHaveBeenCalledWith('e1', { source: 'expireClaim' });
  });

  it('expireClaim: si otro proceso ya venció el turno, no ofrece al siguiente (no duplica el aviso)', async () => {
    const { prisma, service } = setup();
    const offerSpy = jest.spyOn(service, 'offerNext').mockResolvedValue(null);
    prisma.waitlistEntry.findUnique.mockResolvedValue({
      id: 'w1',
      eventId: 'e1',
      status: 'NOTIFIED',
    });
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 0 });

    const result = await service.expireClaim('w1');

    expect(result).toEqual({ expired: false, offered: false });
    expect(offerSpy).not.toHaveBeenCalled();
  });

  it('expireClaim reporta si realmente se ofreció el turno al siguiente', async () => {
    const { prisma, service } = setup();
    jest.spyOn(service, 'offerNext').mockResolvedValue({ id: 'w2' } as never);
    prisma.waitlistEntry.findUnique.mockResolvedValue({
      id: 'w1',
      eventId: 'e1',
      status: 'NOTIFIED',
    });
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.expireClaim('w1')).resolves.toEqual({ expired: true, offered: true });
  });
});

describe('WaitlistService.expireOverdueClaims (barrido del worker)', () => {
  const now = new Date('2026-12-16T15:00:00.000Z');

  function setup() {
    const prisma = {
      waitlistEntry: { findMany: jest.fn() },
    };
    const service = new WaitlistService(prisma as never, {} as never, {} as never);
    return { prisma, service };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('busca solo turnos NOTIFIED con el claim ya vencido, los más viejos primero', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findMany.mockResolvedValue([]);

    await service.expireOverdueClaims(25);

    expect(prisma.waitlistEntry.findMany).toHaveBeenCalledWith({
      where: { status: 'NOTIFIED', claimExpiresAt: { lt: now } },
      select: { id: true },
      orderBy: { claimExpiresAt: 'asc' },
      take: 25,
    });
  });

  it('vence cada turno con la lógica de siempre y cuenta lo que ofreció', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const expire = jest
      .spyOn(service, 'expireClaim')
      .mockResolvedValueOnce({ expired: true, offered: true })
      .mockResolvedValueOnce({ expired: true, offered: false })
      .mockResolvedValueOnce({ expired: false, offered: false });

    const result = await service.expireOverdueClaims();

    expect(expire.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c']);
    expect(result).toEqual({ expired: 2, offered: 1, errors: 0 });
  });

  it('un turno que falla no frena a los demás y se cuenta como error', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    jest
      .spyOn(service, 'expireClaim')
      .mockRejectedValueOnce(new Error('correo caído'))
      .mockResolvedValueOnce({ expired: true, offered: true });

    const result = await service.expireOverdueClaims();

    expect(result).toEqual({ expired: 1, offered: 1, errors: 1 });
  });

  it('sin turnos vencidos no hace nada', async () => {
    const { prisma, service } = setup();
    prisma.waitlistEntry.findMany.mockResolvedValue([]);
    const expire = jest.spyOn(service, 'expireClaim');

    await expect(service.expireOverdueClaims()).resolves.toEqual({
      expired: 0,
      offered: 0,
      errors: 0,
    });
    expect(expire).not.toHaveBeenCalled();
  });
});
