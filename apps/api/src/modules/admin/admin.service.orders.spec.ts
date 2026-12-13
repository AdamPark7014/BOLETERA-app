import { BadRequestException } from '@nestjs/common';
import { AdminService } from './admin.service';

/**
 * Filtros de `GET admin/orders` que usa la app móvil del equipo (estado, canal, evento, zona, fechas).
 * Se prueba el `where` que llega a Prisma y el eco de filtros que la app lee para saber qué aplicó el servidor.
 */
describe('AdminService.listOrders: filtros de la app', () => {
  const findMany = jest.fn();
  const servicio = new AdminService(
    { order: { findMany } } as never,
    {} as never,
    {} as never,
    {} as never
  );

  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([]);
  });

  const whereUsado = () => (findMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;

  it('sin filtros solo acota por organización (las 50 más recientes)', async () => {
    const r = await servicio.listOrders('org1');
    expect(whereUsado()).toEqual({ organizationId: 'org1' });
    expect(r.filters.channel).toBeNull();
    expect(r.filters.offerId).toBeNull();
    expect(r.limit).toBe(50);
  });

  it('filtra por canal y lo devuelve en el eco', async () => {
    const r = await servicio.listOrders('org1', { channel: 'TAQUILLA' });
    expect(whereUsado()).toMatchObject({ organizationId: 'org1', channel: 'TAQUILLA' });
    expect(r.filters.channel).toBe('TAQUILLA');
  });

  it('filtra por zona: órdenes con al menos una partida de esa oferta', async () => {
    const r = await servicio.listOrders('org1', { eventId: 'e1', offerId: 'z9' });
    expect(whereUsado()).toMatchObject({
      eventId: 'e1',
      items: { some: { offerId: 'z9' } },
    });
    expect(r.filters.offerId).toBe('z9');
    expect(r.filters.eventId).toBe('e1');
  });

  it('combina estado, fechas y canal', async () => {
    const r = await servicio.listOrders('org1', {
      status: 'COMPLETED',
      channel: 'WEB',
      from: '2026-12-12T06:00:00.000Z',
    });
    const where = whereUsado();
    expect(where).toMatchObject({ status: 'COMPLETED', channel: 'WEB' });
    expect((where.createdAt as { gte: Date }).gte.toISOString()).toBe('2026-12-12T06:00:00.000Z');
    expect(r.filters.from).toEqual(new Date('2026-12-12T06:00:00.000Z'));
  });

  it('rechaza una fecha que no es ISO', async () => {
    await expect(servicio.listOrders('org1', { from: 'ayer' })).rejects.toBeInstanceOf(
      BadRequestException
    );
  });
});
