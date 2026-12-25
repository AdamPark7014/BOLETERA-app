import { ChargeRulesService } from './charge-rules.service';

const row = (id: string, scope: string, organizationId: string | null, eventId: string | null) => ({
  id,
  concept: 'SERVICE_FEE',
  scope,
  organizationId,
  eventId,
  offerId: null,
  channel: null,
  paymentMethod: null,
  minInstallments: null,
  label: null,
  percent: 0.1,
  fixedAmount: 0,
  minAmount: null,
  maxAmount: null,
  priority: 0,
  enabled: true,
});

describe('ChargeRulesService.prime · una consulta para toda la cartelera', () => {
  it('deja a cada evento solo sus reglas, sin volver a la base', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([
        row('p', 'PLATFORM', null, null),
        row('o1', 'ORGANIZATION', 'org-1', null),
        row('o2', 'ORGANIZATION', 'org-2', null),
        row('e2', 'EVENT', 'org-1', 'evt-2'),
      ]);
    const service = new ChargeRulesService({ chargeRule: { findMany } } as never);
    await service.prime([
      { id: 'evt-1', organizationId: 'org-1' },
      { id: 'evt-2', organizationId: 'org-1' },
    ]);
    const ids = async (event: string) => (await service.rulesFor('org-1', event)).map((r) => r.id);
    expect(await ids('evt-1')).toEqual(['p', 'o1']);
    expect(await ids('evt-2')).toEqual(['p', 'o1', 'e2']);
    expect(findMany).toHaveBeenCalledTimes(1);
  });
});
