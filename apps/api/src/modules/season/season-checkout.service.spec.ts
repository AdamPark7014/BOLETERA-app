import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { ExternalChargeBlockedError } from '../payment/payment.service';
import { SeasonCheckoutService } from './season-checkout.service';

const NOW = new Date('2027-01-10T18:00:00Z');
const pass = {
  id: 'sp1',
  organizationId: 'org1',
  name: 'Abono Temporada 2027',
  active: true,
  price: new Prisma.Decimal(1500),
  currency: 'MXN',
  maxQuantity: 10,
  soldQuantity: 8,
  endsAt: new Date('2027-06-01T00:00:00Z'),
};

function build(over: Record<string, unknown> = {}) {
  const prisma = {
    seasonPass: { findUnique: jest.fn().mockResolvedValue(pass) },
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'u1', email: 'ana@ej.mx', firstName: 'Ana', lastName: 'Ruiz' }),
    },
    seasonPassCheckout: {
      findFirst: jest.fn().mockResolvedValue(null),
      aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 0 } }),
      create: jest.fn().mockImplementation(({ data }) => ({
        id: 'ck1',
        status: OrderStatus.PENDING,
        ...data,
      })),
      update: jest.fn(),
    },
    ...over,
  };
  const payments = {
    registerExternalCharge: jest.fn(),
    createExternalPaymentIntent: jest.fn().mockResolvedValue({ reference: 'REF1', metadata: {} }),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const svc = new SeasonCheckoutService(prisma as never, audit as never, payments as never);
  return { svc, prisma, payments };
}

describe('SeasonCheckoutService · compra de abono en línea', () => {
  it('sin sesión, sin abono o con cantidad inválida no arranca', async () => {
    const { svc } = build();
    await expect(svc.start(undefined, { seasonPassId: 'sp1' }, NOW)).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(svc.start('u1', { seasonPassId: 'sp1', quantity: 0 }, NOW)).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(
      svc.start('u1', { seasonPassId: 'sp1', quantity: 2.5 }, NOW)
    ).rejects.toBeInstanceOf(BadRequestException);
    const inactive = build({
      seasonPass: { findUnique: jest.fn().mockResolvedValue({ ...pass, active: false }) },
    });
    await expect(inactive.svc.start('u1', { seasonPassId: 'sp1' }, NOW)).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('cobra precio × cantidad desde la base y pide el intent por el camino de las órdenes', async () => {
    const { svc, prisma, payments } = build();
    const res = await svc.start(
      'u1',
      { seasonPassId: 'sp1', quantity: 2, paymentMethod: 'oxxo' },
      NOW
    );
    const data = prisma.seasonPassCheckout.create.mock.calls[0][0].data;
    expect(data.amount.toString()).toBe('3000');
    expect(data.paymentMethod).toBe('OXXO');
    expect(data.publicId).toMatch(/^ABO-/);
    expect(payments.createExternalPaymentIntent).toHaveBeenCalledTimes(1);
    expect(res.payment.reference).toBe('REF1');
  });

  it('el cupo cuenta lo vendido y las compras ajenas en curso', async () => {
    const { svc } = build({
      seasonPassCheckout: {
        findFirst: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 1 } }),
        create: jest.fn(),
      },
    });
    // 8 vendidos + 1 en curso + 2 pedidos > 10
    await expect(svc.start('u1', { seasonPassId: 'sp1', quantity: 2 }, NOW)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('al pagarse ocupa el cupo y crea la compra; sin cupo el cobro queda para devolución', async () => {
    const { svc } = build();
    const checkout = {
      id: 'ck1',
      publicId: 'ABO-X',
      userId: 'u1',
      buyerEmail: 'ana@ej.mx',
      buyerName: 'Ana Ruiz',
      quantity: 2,
      amount: new Prisma.Decimal(3000),
      seasonPass: pass,
    };
    const tx = {
      seasonPassCheckout: { findUnique: jest.fn().mockResolvedValue(checkout), update: jest.fn() },
      seasonPass: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      seasonPassPurchase: { create: jest.fn().mockResolvedValue({ id: 'pu1' }) },
      auditEvent: { create: jest.fn() },
    };
    await svc.activate(tx as never, { id: 'ck1' } as never, 'pay1');
    expect(tx.seasonPass.updateMany.mock.calls[0][0].where.soldQuantity).toEqual({ lte: 8 });
    expect(tx.seasonPassPurchase.create.mock.calls[0][0].data.status).toBe('COMPLETED');
    expect(tx.seasonPassCheckout.update.mock.calls[0][0].data).toEqual({
      paymentId: 'pay1',
      purchaseId: 'pu1',
    });

    tx.seasonPass.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.activate(tx as never, { id: 'ck1' } as never, 'pay2')).rejects.toBeInstanceOf(
      ExternalChargeBlockedError
    );
  });

  it('el estado de una compra ajena da 404', async () => {
    const { svc } = build({
      seasonPassCheckout: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ck1', userId: 'otro', seasonPass: pass }),
      },
    });
    await expect(svc.status('u1', 'ABO-X')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('SeasonCheckoutService · abonos a la venta', () => {
  it('no ofrece abonos sin funciones ni con todas sus funciones pasadas, y solo lista las que vienen', async () => {
    const ev = (id: string, iso: string) => ({
      event: { id, slug: id, title: id, startsAt: new Date(iso), image: null },
    });
    const base = {
      description: null,
      seasonLabel: null,
      startsAt: new Date('2026-12-01T00:00:00Z'),
      endsAt: new Date('2027-06-01T00:00:00Z'),
      price: new Prisma.Decimal(1500),
      currency: 'MXN',
      benefits: [],
      venue: null,
      soldQuantity: 0,
      maxQuantity: 10,
    };
    const { svc } = build({
      organization: { findUnique: jest.fn().mockResolvedValue({ id: 'org1', name: 'Org' }) },
      seasonPass: {
        findMany: jest.fn().mockResolvedValue([
          { ...base, id: 'vacio', slug: 'vacio', name: 'Vacío', events: [] },
          {
            ...base,
            id: 'pasado',
            slug: 'pasado',
            name: 'Pasado',
            events: [ev('a', '2027-01-01T20:00:00Z')],
          },
          {
            ...base,
            id: 'vigente',
            slug: 'vigente',
            name: 'Vigente',
            events: [ev('b', '2027-01-05T20:00:00Z'), ev('c', '2027-02-01T20:00:00Z')],
          },
        ]),
      },
    });
    const out = await svc.publicPasses('org', NOW);
    expect(out.passes.map((p) => p.id)).toEqual(['vigente']);
    expect(out.passes[0].eventCount).toBe(1);
    expect(out.passes[0].events.map((e) => e.slug)).toEqual(['c']);
  });

  it('cada función lleva la zona de su evento y, si falta, la del recinto del abono', async () => {
    const ev = (id: string, iso: string, timezone: string | null) => ({
      event: { id, slug: id, title: id, startsAt: new Date(iso), timezone, image: null },
    });
    const { svc } = build({
      organization: { findUnique: jest.fn().mockResolvedValue({ id: 'org1', name: 'Org' }) },
      seasonPass: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p',
            slug: 'p',
            name: 'P',
            description: null,
            seasonLabel: null,
            startsAt: new Date('2026-12-01T00:00:00Z'),
            endsAt: new Date('2027-06-01T00:00:00Z'),
            price: new Prisma.Decimal(1500),
            currency: 'MXN',
            benefits: [],
            venue: { name: 'Gran Teatro', city: 'Cancún', timezone: 'America/Cancun' },
            soldQuantity: 0,
            maxQuantity: 10,
            events: [
              ev('a', '2027-03-05T20:00:00Z', 'America/Tijuana'),
              ev('b', '2027-04-01T20:00:00Z', null),
            ],
          },
        ]),
      },
    });
    const out = await svc.publicPasses('org', NOW);
    expect(out.passes[0].venue?.timezone).toBe('America/Cancun');
    expect(out.passes[0].events.map((e) => [e.slug, e.timezone])).toEqual([
      ['a', 'America/Tijuana'],
      ['b', 'America/Cancun'],
    ]);
  });
});
