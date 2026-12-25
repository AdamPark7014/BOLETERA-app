import { BadRequestException } from '@nestjs/common';
import { AdminService } from './admin.service';

/**
 * Filtros de `GET admin/orders` que usa la app móvil del equipo (estado, canal, evento, zona, fechas).
 * Se prueba el `where` que llega a Prisma y el eco de filtros que la app lee para saber qué aplicó el servidor.
 */
describe('AdminService.listOrders: filtros de la app', () => {
  const findMany = jest.fn();
  const count = jest.fn();
  const queryRaw = jest.fn();
  const servicio = new AdminService(
    { order: { findMany, count }, $queryRaw: queryRaw } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  );

  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    count.mockReset();
    count.mockResolvedValue(0);
    queryRaw.mockReset();
    queryRaw.mockResolvedValue([{ id: 'o-nombre' }]);
  });

  const whereUsado = () => (findMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;

  it('sin filtros solo acota por organización (las 50 más recientes)', async () => {
    const r = await servicio.listOrders('org1');
    expect(whereUsado()).toEqual({ organizationId: 'org1' });
    expect(r.filters.channel).toBeNull();
    expect(r.filters.offerId).toBeNull();
    expect(r.limit).toBe(50);
  });

  it('devuelve el total de órdenes que cumplen los filtros, no el de la página', async () => {
    count.mockResolvedValue(1918);
    const r = await servicio.listOrders('org1', {
      status: 'COMPLETED',
      channel: 'WEB',
      limit: 50,
      cursor: 'o9',
    });
    expect(r.total).toBe(1918);
    // Cuenta con el mismo where (organización + filtros), sin cursor ni límite.
    expect(count).toHaveBeenCalledTimes(1);
    expect(count.mock.calls[0]![0]).toEqual({ where: whereUsado() });
    expect(whereUsado()).toMatchObject({
      organizationId: 'org1',
      status: 'COMPLETED',
      channel: 'WEB',
    });
  });

  it('el total respeta la búsqueda de texto y la organización', async () => {
    count.mockResolvedValue(3);
    const r = await servicio.listOrders('org-otra', { search: 'demo' });
    expect(r.total).toBe(3);
    const where = (count.mock.calls[0]![0] as { where: { organizationId: string; OR?: unknown[] } })
      .where;
    expect(where.organizationId).toBe('org-otra');
    expect(where.OR?.length).toBeGreaterThan(0);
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

  describe('búsqueda de texto', () => {
    const ors = () => whereUsado().OR as Array<Record<string, unknown>>;
    const clausulaNombre = () =>
      ors().find((c) => 'id' in c && typeof c.id === 'object' && c.id !== null && 'in' in c.id) as
        | Record<string, unknown>
        | undefined;
    /** Valores que recibió la consulta SQL del nombre (orgId, desde, hasta, patrón). */
    const sqlNombre = () => queryRaw.mock.calls[0]!.slice(1) as unknown[];

    it('B1: una sola palabra de 4+ letras ("demo") busca en el nombre ADEMÁS del folio', async () => {
      const r = await servicio.listOrders('org1', { search: 'demo' });
      expect(clausulaNombre()).toEqual({ id: { in: ['o-nombre'] } });
      expect(sqlNombre()).toContain('%demo%');
      // Y el folio sigue funcionando.
      expect(ors()).toContainEqual({ publicId: { equals: 'DEMO' } });
      expect(ors()).toContainEqual({ publicId: { startsWith: 'DEMO' } });
      expect(r.filters.search).toBe('demo');
    });

    it('B1: una sola palabra corta ("ana") busca en el nombre y en el principio del correo', async () => {
      await servicio.listOrders('org1', { search: 'ana' });
      expect(clausulaNombre()).toBeDefined();
      expect(ors()).toContainEqual({ buyerEmail: { startsWith: 'ana', mode: 'insensitive' } });
      // 3 letras no son folio.
      expect(ors().some((c) => 'publicId' in c)).toBe(false);
    });

    it('dos palabras ("Comprador Demo") buscan solo por nombre', async () => {
      await servicio.listOrders('org1', { search: 'Comprador Demo' });
      expect(ors()).toHaveLength(1);
      expect(clausulaNombre()).toBeDefined();
      expect(sqlNombre()).toContain('%comprador demo%');
    });

    it('un folio completo sigue encontrándose por igualdad', async () => {
      await servicio.listOrders('org1', { search: 'ord-ab12cd34' });
      expect(ors()).toContainEqual({ publicId: { equals: 'ord-ab12cd34' } });
      expect(ors()).toContainEqual({ publicId: { equals: 'ORD-AB12CD34' } });
      expect(ors()).toContainEqual({ id: { equals: 'ord-ab12cd34' } });
    });

    it('un correo parcial o completo busca por el campo indexado, sin tocar el nombre', async () => {
      await servicio.listOrders('org1', { search: 'demo@' });
      expect(whereUsado().buyerEmail).toEqual({ startsWith: 'demo@', mode: 'insensitive' });
      expect(whereUsado().OR).toBeUndefined();

      findMany.mockClear();
      await servicio.listOrders('org1', { search: 'Comprador@Demo.com' });
      expect(whereUsado().buyerEmail).toEqual({
        equals: 'comprador@demo.com',
        mode: 'insensitive',
      });
    });

    it('en el correo, «%» y «_» son letras y no comodines', async () => {
      await servicio.listOrders('org1', { search: 'a%@' });
      expect(whereUsado().buyerEmail).toEqual({ startsWith: 'a\\%@', mode: 'insensitive' });
      findMany.mockClear();
      await servicio.listOrders('org1', { search: 'ana_lopez' });
      expect(ors()).toContainEqual({
        buyerEmail: { startsWith: 'ana\\_lopez', mode: 'insensitive' },
      });
    });

    it('la ventana de 90 días vive solo en la rama del nombre (no recorta el folio)', async () => {
      const r = await servicio.listOrders('org1', { search: 'demo' });
      const ventana = sqlNombre()[1] as Date;
      const dias = (Date.now() - ventana.getTime()) / 86_400_000;
      expect(dias).toBeGreaterThan(89.9);
      expect(dias).toBeLessThan(90.1);
      expect(whereUsado().createdAt).toBeUndefined();
      expect(r.warnings).toHaveLength(1);
    });

    it('con ?from= no pone ventana propia ni avisa', async () => {
      const r = await servicio.listOrders('org1', {
        search: 'demo',
        from: '2026-01-01T00:00:00.000Z',
      });
      expect((sqlNombre()[1] as Date).toISOString()).toBe('2026-01-01T00:00:00.000Z');
      expect((whereUsado().createdAt as { gte: Date }).gte.toISOString()).toBe(
        '2026-01-01T00:00:00.000Z'
      );
      expect(r.warnings).toHaveLength(0);
    });

    it('sin distinguir acentos: «García» y «Garcia» buscan lo mismo', async () => {
      await servicio.listOrders('org1', { search: 'García' });
      expect(sqlNombre()).toContain('%garcia%');
      queryRaw.mockClear();
      findMany.mockClear();
      await servicio.listOrders('org1', { search: 'garcia' });
      expect(sqlNombre()).toContain('%garcia%');
    });

    it('texto vacío o de espacios no agrega condiciones', async () => {
      await servicio.listOrders('org1', { search: '   ' });
      expect(whereUsado()).toEqual({ organizationId: 'org1' });
    });
  });
});
