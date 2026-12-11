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
