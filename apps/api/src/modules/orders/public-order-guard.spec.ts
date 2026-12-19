import { ForbiddenException } from '@nestjs/common';
import { SalesChannel } from '@prisma/client';
import { OrdersService } from './orders.service';

/**
 * Auditoría de seguridad 19-12-2026: `POST /orders` (ruta pública) nunca deja una
 * orden pagada sin pasarela. Casos que antes daban boletos gratis:
 *  - un TAQUILLA/ADMIN de OTRA organización con `x-channel: TAQUILLA` + CASH;
 *  - una cortesía pedida por la ruta pública;
 *  - `affiliateRef` (canal AFFILIATE) caía en la captura síncrona de Banorte demo;
 *  - SPEI/OXXO/tarjeta con Banorte en demo en el servidor (NODE_ENV=staging) se
 *    «confirmaban» con `demo-confirm`.
 */
const OPENED = new Error('ORDEN_ABIERTA');

function makeService(opts: { centumAccount?: object | null } = {}) {
  const event = {
    id: 'e1',
    organizationId: 'org-b',
    currency: 'MXN',
    title: 'Concierto',
    metadata: null,
    offers: [{ id: 'off1', isAvailable: true }],
    organization: { id: 'org-b', commissionRate: 0, settings: {} },
  };
  const users: Record<string, object> = {
    staff: {
      id: 'staff',
      email: 's@x.mx',
      role: 'TAQUILLA',
      active: true,
      organizationId: 'org-a',
    },
  };
  const prisma = {
    event: { findUnique: jest.fn(async () => event) },
    seatHold: {
      findMany: jest.fn(async () => [
        { id: 'h1', seatId: null, offerId: 'off1', eventId: 'e1', quantity: 1 },
      ]),
    },
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        where.id ? (users[where.id] ?? null) : { id: 'buyer', email: where.email }
      ),
      findFirst: jest.fn(async () => ({ id: 'buyer', email: 'buyer@x.mx' })),
      create: jest.fn(),
    },
    promotion: { findUnique: jest.fn(async () => null) },
    paymentIntent: { findUnique: jest.fn(async () => null) },
    $transaction: jest.fn(async () => {
      throw OPENED;
    }),
  };
  const gateways = { accountForSale: jest.fn(async () => opts.centumAccount ?? null) };
  const service = new OrdersService(
    prisma as never,
    {
      calculatePrice: jest.fn(async () => ({
        subtotal: 100,
        fees: 10,
        taxes: 0,
        total: 110,
        discount: 0,
        lines: [],
        breakdown: { appliedRules: [] },
      })),
    } as never,
    {
      analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
    } as never,
    {} as never,
    { log: jest.fn() } as never,
    { loyaltyChargeCode: jest.fn(async () => null) } as never,
    { assertAvailable: jest.fn(async () => undefined), consume: jest.fn() } as never,
    {} as never,
    {} as never,
    { assertCanBuy: jest.fn(async () => undefined) } as never,
    { holdsHaveQueuePass: jest.fn(async () => true) } as never,
    { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never,
    gateways as never
  );
  return { service, prisma, gateways };
}

const base = {
  eventId: 'e1',
  offerId: 'off1',
  holdIds: ['h1'],
  buyerName: 'Ana Pérez',
  buyerEmail: 'ana@x.mx',
  untrustedRequest: true,
};

describe('POST /orders — candados de la ruta pública', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.NODE_ENV = 'staging'; // así corre blackticketapp.com
    delete process.env.BANORTE_MERCHANT_ID; // Banorte en demo
    delete process.env.PAYMENTS_DEMO;
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('personal de taquilla de otra organización con x-channel TAQUILLA + CASH → 403, sin orden', async () => {
    const { service, prisma } = makeService();
    await expect(
      service.createOrder({
        ...base,
        paymentMethod: 'CASH',
        channel: SalesChannel.TAQUILLA,
        actorUserId: 'staff',
        userId: 'staff',
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('cortesía por la ruta pública, aunque la pida personal → 403', async () => {
    const { service, prisma } = makeService();
    await expect(
      service.createOrder({ ...base, isComp: true, actorUserId: 'staff', userId: 'staff' })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('afiliado con Banorte en demo en el servidor → 403 (antes se pagaba solo)', async () => {
    const { service, prisma } = makeService();
    await expect(
      service.createOrder({ ...base, paymentMethod: 'CARD', affiliateRef: 'radio-fm' })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('afiliado con CentumPay → abre la orden con la pasarela (no captura síncrona)', async () => {
    const { service, gateways } = makeService({ centumAccount: { id: 'servidor' } });
    await expect(
      service.createOrder({ ...base, paymentMethod: 'CARD', affiliateRef: 'radio-fm' })
    ).rejects.toBe(OPENED);
    expect(gateways.accountForSale).toHaveBeenCalledWith('org-b');
  });

  it('SPEI con Banorte en demo en el servidor → 403 antes de abrir la orden', async () => {
    const { service, prisma } = makeService();
    await expect(service.createOrder({ ...base, paymentMethod: 'SPEI' })).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('en la laptop (development) la demo de Banorte sigue abriendo la orden', async () => {
    process.env.NODE_ENV = 'development';
    const { service } = makeService();
    await expect(service.createOrder({ ...base, paymentMethod: 'CARD' })).rejects.toBe(OPENED);
  });
});
