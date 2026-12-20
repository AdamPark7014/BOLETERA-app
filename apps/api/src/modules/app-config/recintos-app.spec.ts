import { AdminService } from '../admin/admin.service';
import { readLayoutView, seatHull, shapeLayout, summarizeMap } from '../venue-layout/layout-view';
import { VenueLayoutService } from '../venue-layout/venue-layout.service';

/** Recintos y mapas desde la app (20-12-2026). */
describe('Recintos y mapas desde la app', () => {
  const map = {
    version: 3 as const,
    viewport: { width: 800, height: 500 },
    sections: [
      {
        id: 's1',
        name: 'VIP',
        slug: 'vip',
        color: '#f00',
        priceRank: 1,
        seats: [
          { id: 'a', label: 'A1', x: 10, y: 20 },
          { id: 'b', label: 'A2', x: 30, y: 5 },
        ],
      },
      { id: 's2', name: 'General', slug: 'general', color: '#0f0', seats: [], capacity: 500 },
    ],
  };

  it('resume el mapa sin butacas', () => {
    const s = summarizeMap(map as never);
    expect(s.seatCount).toBe(2);
    expect(s.capacity).toBe(502);
    expect(s.sections[0].box).toEqual({ minX: 10, minY: 5, maxX: 30, maxY: 20 });
    expect(s.sections[1]).toEqual(
      expect.objectContaining({ generalAdmission: true, capacity: 500 })
    );
    expect(JSON.stringify(s)).not.toContain('A1');
  });

  it('las zonas con butacas traen su contorno calculado', () => {
    const hull = seatHull([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(hull?.points).toHaveLength(4);
    expect(seatHull([{ x: 1, y: 1 }])).toBeNull();
    const s = summarizeMap(map as never);
    expect(s.sections[0].shapeSource).toBeNull();
  });

  it('light quita las filas duplicadas y summary también el mapa; sin view no cambia', () => {
    const result = {
      venue: { id: 'v' },
      layout: { id: 'l', mapData: map, sections: [{ big: true }] },
    };
    expect(shapeLayout(result, readLayoutView(undefined))).toBe(result);
    const light = shapeLayout(result, 'light') as { layout: Record<string, unknown> };
    expect(light.layout.sections).toBeUndefined();
    expect(light.layout.mapData).toBe(map);
    const summary = shapeLayout(result, 'summary') as { layout: Record<string, unknown> };
    expect(summary.layout.mapData).toBeUndefined();
    expect(summary.layout.summary).toEqual(expect.objectContaining({ sectionCount: 2 }));
  });

  it('la plantilla en vista previa no guarda', async () => {
    const prisma = {
      venue: {
        findFirst: jest.fn().mockResolvedValue({ id: 'venue123456', name: 'Sala', slug: 'sala' }),
      },
    };
    const svc = Object.create(VenueLayoutService.prototype) as VenueLayoutService;
    const saveMap = jest.fn();
    Object.assign(svc, { prisma, saveMap });
    const r = (await svc.applyTemplate('venue123456', 'org', 'theater', {
      capacity: 300,
      dryRun: true,
    })) as { dryRun: boolean; summary: { capacity: number } };
    expect(r.dryRun).toBe(true);
    expect(r.summary.capacity).toBeGreaterThan(0);
    expect(saveMap).not.toHaveBeenCalled();
  });

  describe('alta de recinto', () => {
    const build = () => {
      const prisma = {
        venue: {
          create: jest.fn().mockResolvedValue({ id: 'v1' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'v1', name: 'Foro Sol', blackouts: [] }),
          delete: jest.fn(),
        },
      };
      const audit = { log: jest.fn() };
      const svc = new AdminService(
        prisma as never,
        {} as never,
        {} as never,
        audit as never,
        {} as never
      );
      return { svc, prisma, audit };
    };

    it('crea con México por omisión y lo audita', async () => {
      const { svc, prisma, audit } = build();
      await svc.createVenue(
        'org',
        {
          name: 'Foro Ñandú',
          address: 'Av. 1',
          city: 'Puebla',
          state: 'Puebla',
          totalCapacity: 800,
        },
        'u1'
      );
      const data = prisma.venue.create.mock.calls[0][0].data;
      expect(data).toEqual(
        expect.objectContaining({
          organizationId: 'org',
          country: 'MX',
          timezone: 'America/Mexico_City',
        })
      );
      expect(data.slug).toMatch(/^foro-nandu-/);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'VENUE_CREATED' }));
    });

    it('sin nombre o sin aforo no crea nada', async () => {
      const { svc, prisma } = build();
      await expect(
        svc.createVenue('org', { address: 'x', city: 'y', state: 'z' } as never)
      ).rejects.toThrow('Nombre');
      await expect(
        svc.createVenue('org', { name: 'Sala', address: 'x', city: 'y', state: 'z' })
      ).rejects.toThrow('Aforo');
      expect(prisma.venue.create).not.toHaveBeenCalled();
    });
  });
});
