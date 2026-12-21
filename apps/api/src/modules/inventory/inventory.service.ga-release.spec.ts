import { InventoryService } from './inventory.service';

/**
 * Soltar un apartado de admisión general cuyo boleto anotado ya lo tomó OTRA orden (21-12-2026).
 *
 * Los boletos de admisión general son intercambiables: la liquidación toma «cualquier boleto HELD de la oferta». Si h2 se
 * pagó y se llevó el boleto T1 que h1 tenía anotado, al soltar h1 el UPDATE por id no encontraba nada y su verdadero
 * boleto (T2) quedaba atorado en HELD sin apartado, perdido para la venta.
 */
describe('InventoryService · soltar admisión general cuyo boleto ya se llevó otra orden', () => {
  function build(freedByIds: number) {
    const prisma = {
      ticket: { updateMany: jest.fn(async () => ({ count: freedByIds })) },
      $executeRaw: jest.fn(async (..._args: unknown[]) => 1),
    };
    const service = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(service, { prisma });
    const release = (
      hold: { eventId: string; offerId: string | null; quantity: number },
      meta: { ticketIds?: string[] } | null
    ) =>
      (
        service as unknown as {
          releaseGeneralAdmissionTickets: (h: unknown, m: unknown) => Promise<void>;
        }
      ).releaseGeneralAdmissionTickets(hold, meta);
    return { prisma, release };
  }

  const hold = { eventId: 'e1', offerId: 'of1', quantity: 1 };

  it('si el boleto anotado ya no está HELD (otra orden se lo llevó), suelta por conteo otro HELD de la oferta', async () => {
    const { prisma, release } = build(0);
    await release(hold, { ticketIds: ['T1'] });
    expect(prisma.ticket.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    // El último valor de la plantilla es la cantidad a soltar: 1 (el faltante).
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(1);
  });

  it('si el boleto anotado sí se soltó por id, no suelta nada más', async () => {
    const { prisma, release } = build(1);
    await release(hold, { ticketIds: ['T1'] });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('suelta solo el FALTANTE: de 3 boletos anotados, 2 siguen HELD y 1 se lo llevaron -> suelta 1 más', async () => {
    const { prisma, release } = build(2);
    await release({ ...hold, quantity: 3 }, { ticketIds: ['T1', 'T2', 'T3'] });
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(1);
  });

  it('sin ficha en Redis suelta por conteo la cantidad del apartado (como antes)', async () => {
    const { prisma, release } = build(0);
    await release({ ...hold, quantity: 2 }, null);
    expect(prisma.ticket.updateMany).not.toHaveBeenCalled();
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values[values.length - 1]).toBe(2);
  });
});
