import { OrganizationController } from './organization.controller';
import { OrganizationService } from './organization.service';

/** Quién recibe qué de `GET organization/:orgId`: los ajustes internos y la cuenta completa, solo administración. */
describe('GET organization/:orgId · la ficha según el perfil', () => {
  const fila: Record<string, unknown> = {
    id: 'org-1',
    name: 'Arena',
    slug: 'arena',
    email: 'hola@example.test',
    taxId: 'XAXX010101000',
    bankAccountName: 'Arena SA',
    bankCode: 'BANORTE',
    bankRoutingNumber: '072',
    bankAccountNumber: '000000000000001234',
    paypalEmail: 'pagos@example.test',
    stripeAccountId: 'acct_x',
    settings: { managerPinHash: 'x' },
    commissionRate: 0.1,
    resaleCommission: 0.08,
  };
  /** Como Prisma: con `select` solo salen esos campos. */
  const findUnique = jest.fn(async ({ select }: { select?: Record<string, unknown> }) =>
    select ? Object.fromEntries(Object.entries(fila).filter(([k]) => select[k])) : { ...fila }
  );
  const pide = (role: string) =>
    new OrganizationController(
      new OrganizationService({ organization: { findUnique } } as never, {} as never)
    ).get({ user: { role } }, 'org-1') as Promise<Record<string, unknown>>;
  const INTERNOS = ['settings', 'bankRoutingNumber', 'paypalEmail', 'stripeAccountId'];

  it('el gerente ve la ficha, sin ajustes internos, y de la cuenta solo los últimos cuatro', async () => {
    const ficha = await pide('VENUE_MANAGER');
    expect(ficha).toMatchObject({ name: 'Arena', taxId: 'XAXX010101000', bankCode: 'BANORTE' });
    expect(ficha.bankAccountNumber).toBe('····1234');
    for (const campo of [...INTERNOS, 'commissionRate', 'resaleCommission'])
      expect(ficha).not.toHaveProperty(campo);
  });

  it('sin cuenta guardada no inventa una', async () => {
    findUnique.mockResolvedValueOnce({ ...fila, bankAccountNumber: null });
    expect((await pide('VENUE_MANAGER')).bankAccountNumber).toBeNull();
  });

  it('una cuenta muy corta no se enseña entera', async () => {
    findUnique.mockResolvedValueOnce({ ...fila, bankAccountNumber: '1234' });
    expect((await pide('VENUE_MANAGER')).bankAccountNumber).toBe('····');
  });

  it('Finanzas no recibe datos del banco ni ajustes; cualquier otro perfil, la ficha recortada', async () => {
    const finanzas = await pide('FINANCE');
    expect(Object.keys(finanzas).filter((k) => k.startsWith('bank'))).toEqual([]);
    for (const rol of ['FINANCE', 'PROMOTER', 'ROL_NUEVO'])
      for (const campo of INTERNOS) expect(await pide(rol)).not.toHaveProperty(campo);
  });

  it('administración sigue recibiendo la ficha completa', async () => {
    for (const rol of ['ADMIN', 'SUPER_ADMIN']) expect(await pide(rol)).toEqual(fila);
  });
});
