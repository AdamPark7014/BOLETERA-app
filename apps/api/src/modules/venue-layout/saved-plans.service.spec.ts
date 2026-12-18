import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { SavedPlansService } from './saved-plans.service';

const mapData = {
  version: 3,
  viewport: { width: 10, height: 10 },
  sections: [{ id: 'a', name: 'A', slug: 'a', color: '#fff', seats: [{ id: 'a-1', label: '1' }] }],
};

function build(plan: unknown) {
  const venueLayout = {
    findFirst: jest.fn().mockResolvedValue(plan),
    findMany: jest.fn().mockResolvedValue([
      {
        id: 'p1',
        name: 'Teatro',
        metadata: { plantilla: true, aforo: 820 },
        venue: { id: 'v1', name: 'Teatro Principal', city: 'Puebla' },
      },
      {
        id: 'p0',
        name: 'Teatro viejo',
        metadata: { plantilla: true, catalogo: false, aforo: 800 },
        venue: { id: 'v1', name: 'Teatro Principal', city: 'Puebla' },
      },
    ]),
  };
  const service = new SavedPlansService({ venueLayout } as unknown as PrismaService);
  return { service, venueLayout };
}

describe('SavedPlansService', () => {
  it('lista solo los planos de la organización y nunca pide el mapa', async () => {
    const { service, venueLayout } = build(null);
    const rows = await service.list('org-1');
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toEqual({
      id: 'p1',
      name: 'Teatro',
      capacity: 820,
      preview: null,
      venue: { id: 'v1', name: 'Teatro Principal', city: 'Puebla' },
    });
    const query = venueLayout.findMany.mock.calls[0][0];
    expect(query.where.venue).toEqual({ organizationId: 'org-1' });
    expect(query.select.mapData).toBeUndefined();
  });

  it('cada copia lleva identificadores distintos', async () => {
    const { service } = build({ mapData });
    const one = await service.copy('org-1', 'p1');
    const two = await service.copy('org-1', 'p1');
    const ids = [one, two].flatMap(({ mapData: m }) => [
      m.sections[0].id,
      m.sections[0].seats[0].id,
    ]);
    expect(new Set([...ids, 'a', 'a-1']).size).toBe(6);
    expect(one.mapData.sections[0].slug).toBe('a');
  });

  it('un plano de otra organización no existe', async () => {
    const { service, venueLayout } = build(null);
    await expect(service.copy('org-2', 'p1')).rejects.toBeInstanceOf(NotFoundException);
    expect(venueLayout.findFirst.mock.calls[0][0].where.venue).toEqual({ organizationId: 'org-2' });
  });
});
