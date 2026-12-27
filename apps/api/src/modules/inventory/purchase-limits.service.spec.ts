import { PurchaseLimitsService } from './purchase-limits.service';

/** Un evento donde cualquier cuenta, correo o tarjeta ya compró `vendidos` boletos. */
function conVendidos(vendidos: number, purchaseLimits?: Record<string, number>) {
  const aggregate = jest.fn(async (_consulta: unknown) => ({ _sum: { quantity: vendidos } }));
  const prisma = {
    event: { findUnique: jest.fn(async () => ({ metadata: { purchaseLimits } })) },
    orderItem: { aggregate },
  };
  return { limites: new PurchaseLimitsService(prisma as never), aggregate };
}

describe('Tope de boletos por comprador', () => {
  const RELLENO = 'taquilla+caja-1@pos.boletera.local';

  it('la caja sin correo del comprador sigue vendiendo después de 50 boletos', async () => {
    const { limites, aggregate } = conVendidos(50);
    await expect(
      limites.assertCanBuy({ eventId: 'e1', quantity: 1, email: RELLENO })
    ).resolves.toBeUndefined();
    expect(aggregate).not.toHaveBeenCalled();
  });

  it('tampoco la frena el tope propio del evento', async () => {
    const { limites } = conVendidos(400, { maxPerEmail: 4 });
    await expect(
      limites.assertCanBuy({ eventId: 'e1', quantity: 6, email: RELLENO.toUpperCase() })
    ).resolves.toBeUndefined();
  });

  it('un correo de verdad conserva su tope, también en la taquilla', async () => {
    const { limites } = conVendidos(4, { maxPerEmail: 4 });
    await expect(
      limites.assertCanBuy({ eventId: 'e1', quantity: 1, email: 'ana@correo.mx' })
    ).rejects.toThrow('máximo de 4 boletos por correo');
  });

  it('la cuenta conserva su tope aunque el correo sea de relleno', async () => {
    const { limites } = conVendidos(50);
    await expect(
      limites.assertCanBuy({ eventId: 'e1', quantity: 1, userId: 'u1', email: RELLENO })
    ).rejects.toThrow('máximo de 50 boletos por cuenta');
  });
});
