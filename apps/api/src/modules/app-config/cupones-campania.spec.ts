import { gateCode, campaignPromotionCode } from '../campaign-execution/campaign-execution.service';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';

/** Cupones de campaña (20-12-2026): el estado de la campaña manda sobre su código. */
describe('Cupones de campaña', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const base = {
    id: 'camp_1234567890abcdef',
    eventId: 'e1',
    name: 'Preventa',
    type: 'early_bird',
    status: 'ACTIVE' as const,
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2026-12-31T00:00:00Z',
    allocation: 10,
    quantityPerUser: 2,
    discountType: 'percentage' as const,
    discountValue: 20,
    redeemed: 0,
  };
  const camp = campaignPromotionCode(base)!;

  it('CAMP- vale con la campaña activa y se apaga en pausa, terminada o sin publicar', () => {
    expect(gateCode([base], camp, now).blocked).toBe(false);
    for (const status of ['PAUSED', 'ENDED', 'DRAFT'] as const) {
      expect(gateCode([{ ...base, status }], camp, now).blocked).toBe(true);
    }
  });

  it('CAMP- de otra campaña u otro evento no vale', () => {
    expect(gateCode([base], 'CAMP-OTRA123456', now).blocked).toBe(true);
  });

  it('PS… descuenta con la campaña activa, una sola vez y hasta el cupo', () => {
    const ps = { ...base, type: 'presale', codes: ['PSAAA', 'PSBBB'] };
    const ok = gateCode([ps], 'psaaa', now);
    expect(ok.blocked).toBe(false);
    expect(ok.presale).toEqual({
      campaignId: base.id,
      discountType: 'percentage',
      discountValue: 20,
    });
    expect(gateCode([{ ...ps, usedCodes: ['PSAAA'] }], 'PSAAA', now).blocked).toBe(true);
    expect(gateCode([{ ...ps, redeemed: 10 }], 'PSBBB', now).blocked).toBe(true);
    expect(gateCode([{ ...ps, status: 'PAUSED' }], 'PSBBB', now).blocked).toBe(true);
  });

  it('un código suelto (no de campaña) pasa al resto de las reglas', () => {
    expect(gateCode([base], 'VERANO10', now).blocked).toBe(false);
  });

  const svcWith = (campaigns: unknown[], promo: Record<string, unknown> | null = null) => {
    const prisma = {
      event: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'e1', metadata: { campaigns: structuredClone(campaigns) } }),
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'e1', metadata: { campaigns: structuredClone(campaigns) } }]),
        update: jest.fn(),
      },
      promotion: {
        findUnique: jest.fn().mockResolvedValue(promo),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
    };
    const svc = Object.create(CampaignExecutionService.prototype) as CampaignExecutionService;
    Object.assign(svc, { prisma, logger: { log: jest.fn() } });
    return { svc, prisma };
  };

  it('usageLimit 0 es cero usos, no ilimitado', async () => {
    const { svc } = svcWith([], {
      id: 'p1',
      code: 'VERANO10',
      organizationId: undefined,
      startDate: new Date('2026-01-01'),
      endDate: new Date('2027-01-01'),
      usageLimit: 0,
      usageCount: 0,
      value: 10,
      type: 'PERCENTAGE',
    });
    const r = await svc.validatePresaleCode('VERANO10', 'e1', 'u1');
    expect(r).toEqual({ valid: false, reason: 'Código agotado' });
  });

  it('usar el CAMP- sube redeemed de la campaña y un PS… queda marcado', async () => {
    const ps = { ...base, id: 'camp_ps000000000', type: 'presale', codes: ['PSAAA'] };
    const { svc, prisma } = svcWith([base, ps]);
    await svc.recordPromotionUse('e1', camp);
    await svc.recordPromotionUse('e1', 'PSAAA');
    const saved = prisma.event.update.mock.calls.map((c) => c[0].data.metadata.campaigns);
    expect(saved[0][0].redeemed).toBe(1);
    expect(saved[1][1].usedCodes).toEqual(['PSAAA']);
  });

  it('PATCH valida y sincroniza la promoción; DELETE solo sin usos', async () => {
    const { svc, prisma } = svcWith([base]);
    const r = await svc.updateCampaign(base.id, null, { discountValue: 30, allocation: 5 });
    expect(r.discountValue).toBe(30);
    expect(prisma.promotion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: camp } })
    );
    await expect(svc.updateCampaign(base.id, null, { discountValue: 150 })).rejects.toThrow('100');

    const used = svcWith([{ ...base, redeemed: 1 }]);
    await expect(used.svc.deleteCampaign(base.id, null)).rejects.toThrow('termínala');
    const free = svcWith([base], { id: 'p1', usageCount: 0, _count: { orders: 0 } });
    await expect(free.svc.deleteCampaign(base.id, null)).resolves.toEqual({
      id: base.id,
      deleted: true,
    });
    expect(free.prisma.promotion.delete).toHaveBeenCalled();
  });
});
