import { CampaignExecutionService } from './campaign-execution.service';

/** Un cupón vencido dice que venció; uno de otra organización no da pistas. */
describe('motivo de un cupón que no aplica', () => {
  const day = 86_400_000;
  const build = (startIn: number, endIn: number, organizationId = 'org') => {
    const service = Object.create(CampaignExecutionService.prototype) as CampaignExecutionService;
    Object.assign(service, {
      prisma: {
        campaign: { findMany: jest.fn(async () => []) },
        event: { findUnique: jest.fn(async () => ({ organizationId: 'org' })) },
        promotion: {
          findUnique: jest.fn(async () => ({
            id: 'p',
            name: 'QA',
            organizationId,
            startDate: new Date(Date.now() + startIn * day),
            endDate: new Date(Date.now() + endIn * day),
            usageLimit: null,
            usageCount: 0,
            value: 10,
            type: 'PERCENTAGE',
          })),
        },
      },
    });
    return service.validatePresaleCode('QA10', 'e1', 'u1');
  };

  it.each([
    ['vencido', -10, -1, 'org', 'Código vencido'],
    ['futuro', 1, 10, 'org', 'Código aún no vigente'],
    ['de otra organización', -10, -1, 'otra', 'Código inválido'],
  ])('%s', async (_caso, inicio, fin, org, reason) => {
    await expect(build(inicio, fin, org)).resolves.toEqual({ valid: false, reason });
  });

  it('vigente sí aplica', async () => {
    await expect(build(-1, 1)).resolves.toMatchObject({ valid: true, discount: 10 });
  });
});
