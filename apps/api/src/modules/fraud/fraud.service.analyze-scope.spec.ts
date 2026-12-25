import { FraudService } from './fraud.service';

/** `POST fraud/analyze` (25-12-2026): con un evento propio no se consulta a compradores de otra organización. */
describe('FraudService.analyzeForOrg · solo sujetos de la organización del evento', () => {
  const USERS = [
    { id: 'staff', email: 'staff@a.test', organizationId: 'org-a' },
    { id: 'cliente', email: 'cliente@a.test', organizationId: null },
    { id: 'ajeno', email: 'ajeno@b.test', organizationId: null },
  ];
  const PURCHASES: Record<string, string> = { cliente: 'org-a', ajeno: 'org-b' };

  function build() {
    const prisma = {
      user: {
        findFirst: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
          return USERS.find((u) => u.id === where.id || u.email === where.email) ?? null;
        }),
      },
      order: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
          where.id === 'ord-a' ? { organizationId: 'org-a' } : { organizationId: 'org-b' }
        ),
        count: jest.fn(async ({ where }: { where: { userId: string; organizationId: string } }) =>
          PURCHASES[where.userId] === where.organizationId ? 1 : 0
        ),
      },
    };
    const service = new FraudService(prisma as never);
    const analyze = jest.spyOn(service, 'analyzeFraud').mockResolvedValue({} as never);
    return { service, analyze };
  }

  it.each([
    ['un pedido ajeno', { orderId: 'ord-b' }],
    ['un comprador ajeno', { userId: 'ajeno' }],
    ['un usuario que no existe', { userId: 'nadie' }],
  ])('%s: 403 y no se analiza', async (_caso, subject) => {
    const { service, analyze } = build();
    await expect(
      service.analyzeForOrg('org-a', { eventId: 'e', ...subject })
    ).rejects.toMatchObject({ status: 403 });
    expect(analyze).not.toHaveBeenCalled();
  });

  it('su pedido, su equipo y sus compradores sí se analizan', async () => {
    for (const userId of ['staff', 'cliente']) {
      const { service, analyze } = build();
      await service.analyzeForOrg('org-a', { eventId: 'e', orderId: 'ord-a', userId });
      expect(analyze).toHaveBeenCalledWith(expect.objectContaining({ userId }));
    }
  });

  it('un correo ajeno se ignora (no delata si la cuenta existe); el de su comprador se usa', async () => {
    const { service, analyze } = build();
    await service.analyzeForOrg('org-a', { eventId: 'e', buyerEmail: 'ajeno@b.test' });
    await service.analyzeForOrg('org-a', { eventId: 'e', buyerEmail: 'cliente@a.test' });
    expect(analyze.mock.calls.map((c) => c[0].buyerEmail)).toEqual([undefined, 'cliente@a.test']);
  });
});
