import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SeasonService, validateSale, MAX_SEASON_PASSES_PER_SALE } from './season.service';

function pass(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp1',
    organizationId: 'org-a',
    active: true,
    price: new Prisma.Decimal('1999.50'),
    maxQuantity: 10,
    soldQuantity: 9,
    ...overrides,
  };
}

function setup(row: ReturnType<typeof pass> | null, updated = 1) {
  const tx = {
    seasonPass: { updateMany: jest.fn().mockResolvedValue({ count: updated }) },
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'buyer-1' }) },
    seasonPassPurchase: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pur-1', ...data })),
    },
  };
  const prisma = {
    seasonPass: { findUnique: jest.fn().mockResolvedValue(row) },
    $transaction: jest.fn().mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { log: jest.fn().mockResolvedValue({}) };
  return { service: new SeasonService(prisma as never, audit as never), prisma, tx, audit };
}

const sale = { buyerEmail: ' Ana@Correo.MX ', buyerName: ' Ana ', quantity: 1 };

describe('SeasonService.sellAtCounter', () => {
  it('registra la venta pagada en mostrador con el cupo tomado de forma atómica', async () => {
    const { service, tx, audit } = setup(pass());
    const result = await service.sellAtCounter('org-a', 'sp1', sale, 'cajero-1');

    expect(tx.seasonPass.updateMany).toHaveBeenCalledWith({
      where: { id: 'sp1', active: true, soldQuantity: { lte: 9 } },
      data: { soldQuantity: { increment: 1 } },
    });
    expect(result).toMatchObject({
      buyerEmail: 'ana@correo.mx',
      buyerName: 'Ana',
      userId: 'buyer-1',
      status: 'COMPLETED',
    });
    expect(String(result.totalAmount)).toBe('1999.5');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SEASON_PASS_SOLD_AT_COUNTER', organizationId: 'org-a' })
    );
  });

  it('rechaza cuando otra venta ganó el último lugar', async () => {
    const { service, tx } = setup(pass(), 0);
    await expect(service.sellAtCounter('org-a', 'sp1', sale)).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(tx.seasonPassPurchase.create).not.toHaveBeenCalled();
  });

  it('no deja vender abonos de otra organización ni inactivos', async () => {
    await expect(
      setup(pass({ organizationId: 'org-b' })).service.sellAtCounter('org-a', 'sp1', sale)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      setup(pass({ active: false })).service.sellAtCounter('org-a', 'sp1', sale)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup(null).service.sellAtCounter('org-a', 'sp1', sale)).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});

describe('validateSale', () => {
  it.each([
    [{ ...sale, buyerEmail: 'no-es-correo' }],
    [{ ...sale, buyerName: '   ' }],
    [{ ...sale, quantity: 0 }],
    [{ ...sale, quantity: 1.5 }],
    [{ ...sale, quantity: '2' }],
    [{ ...sale, quantity: MAX_SEASON_PASSES_PER_SALE + 1 }],
  ])('rechaza datos inválidos %#', (data) => {
    expect(() => validateSale(data)).toThrow(BadRequestException);
  });

  it('usa 1 por omisión', () => {
    expect(validateSale({ buyerEmail: 'a@b.mx', buyerName: 'A' }).quantity).toBe(1);
  });
});

describe('SeasonService: funciones dentro de la vigencia del abono', () => {
  const vigencia = { startsAt: '2026-12-31T06:00:00.000Z', endsAt: '2027-06-29T05:59:00.000Z' };
  const base = { name: 'Temporada', slug: 'temporada', seasonLabel: '2027', price: 1000 };

  function armar(
    eventos: { id: string; title: string; startsAt: Date }[],
    vinculadas: string[] = []
  ) {
    const prisma = {
      event: { findMany: jest.fn().mockResolvedValue(eventos) },
      venue: { findFirst: jest.fn() },
      seasonPass: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'sp1', ...data })),
        findFirst: jest.fn().mockResolvedValue({
          id: 'sp1',
          organizationId: 'org-a',
          soldQuantity: 0,
          startsAt: new Date(vigencia.startsAt),
          endsAt: new Date(vigencia.endsAt),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      seasonPassEvent: {
        findMany: jest.fn().mockResolvedValue(vinculadas.map((eventId) => ({ eventId }))),
        deleteMany: jest.fn().mockResolvedValue({}),
        createMany: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(prisma)),
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    return { service: new SeasonService(prisma as never, audit as never), prisma };
  }

  const dentro = { id: 'e-dentro', title: 'Gala', startsAt: new Date('2027-02-01T20:00:00Z') };
  const fuera = { id: 'e-fuera', title: 'Apertura', startsAt: new Date('2026-12-22T20:00:00Z') };

  it('create rechaza una función fuera de la vigencia y dice cuál', async () => {
    const { service, prisma } = armar([dentro, fuera]);
    await expect(
      service.create('org-a', { ...base, ...vigencia, eventIds: ['e-dentro', 'e-fuera'] })
    ).rejects.toThrow(/fuera de la vigencia.*Apertura/);
    expect(prisma.seasonPass.create).not.toHaveBeenCalled();
  });

  it('create acepta funciones dentro de la vigencia y guarda las fechas como instantes', async () => {
    const { service, prisma } = armar([dentro]);
    await service.create('org-a', { ...base, ...vigencia, eventIds: ['e-dentro'] });
    const data = prisma.seasonPass.create.mock.calls[0][0].data;
    expect(data.startsAt).toEqual(new Date(vigencia.startsAt));
    expect(data.endsAt).toEqual(new Date(vigencia.endsAt));
  });

  it('create rechaza fechas que no lo son o una vigencia al revés', async () => {
    const { service } = armar([]);
    await expect(
      service.create('org-a', { ...base, ...vigencia, startsAt: 'mañana' })
    ).rejects.toThrow(/no es una fecha/);
    await expect(
      service.create('org-a', { ...base, startsAt: vigencia.endsAt, endsAt: vigencia.startsAt })
    ).rejects.toThrow(/termina antes de empezar/);
  });

  it('update con funciones nuevas fuera de la vigencia no guarda nada', async () => {
    const { service, prisma } = armar([fuera]);
    await expect(service.update('org-a', 'sp1', { eventIds: ['e-fuera'] })).rejects.toThrow(
      /fuera de la vigencia/
    );
    expect(prisma.seasonPass.update).not.toHaveBeenCalled();
  });

  it('update que acorta la vigencia revisa las funciones que el abono ya tiene', async () => {
    const { service, prisma } = armar([dentro], ['e-dentro']);
    await expect(
      service.update('org-a', 'sp1', { endsAt: '2027-01-15T00:00:00.000Z' })
    ).rejects.toThrow(/fuera de la vigencia/);
    expect(prisma.seasonPass.update).not.toHaveBeenCalled();
  });

  it('update de otra cosa (nombre) no revisa funciones ni se frena por datos viejos', async () => {
    const { service, prisma } = armar([fuera], ['e-fuera']);
    await service.update('org-a', 'sp1', { name: 'Nuevo nombre' });
    expect(prisma.event.findMany).not.toHaveBeenCalled();
    expect(prisma.seasonPass.update).toHaveBeenCalled();
  });
});
