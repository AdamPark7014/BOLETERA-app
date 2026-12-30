import type { SeatMapData } from '@boletera/shared';
import { standingCapacity } from '../../common/aforo-del-plano';
import { VenueLayoutService } from './venue-layout.service';

/**
 * Plano guardado de ida y vuelta (21-12-2026): el aforo de una zona de pie («Pista general») se guardaba en el `mapData` que
 * mandaba el cliente pero no en la fila de la zona, y la lectura reconstruye las zonas desde esas filas: el aforo se perdía al
 * guardar y el plano salía con 0 lugares en esa zona. Aquí un Prisma en memoria deja guardar, leer y volver a guardar de verdad.
 */

type Fila = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function prismaEnMemoria(inicial: { mapData?: unknown; secciones?: Fila[] } = {}) {
  let siguiente = 1;
  const layout: Fila = {
    id: 'lay-1',
    venueId: 'ven-1',
    isActive: true,
    publishStatus: 'DRAFT',
    metadata: null,
    mapData: inicial.mapData ?? { version: 3, sections: [], viewport: { width: 800, height: 500 } },
    version: 1,
    updatedAt: new Date(),
  };
  const secciones: Fila[] = inicial.secciones ?? [];
  const filas: Fila[] = [];
  const butacas: Fila[] = [];

  const conSecciones = () => ({
    ...layout,
    sections: secciones
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({
        ...s,
        seats: butacas
          .filter((b) => b.sectionId === s.id)
          .map((b) => ({ ...b, row: filas.find((f) => f.id === b.rowId) ?? null })),
      })),
  });

  const nadie = { findMany: jest.fn(async () => []) };
  const tx = {
    // Nadie tiene butacas aquí: el cuidado de los lugares en uso se prueba en `republish.db.spec.ts`.
    $queryRaw: jest.fn(async () => []),
    seatHold: nadie,
    ticket: { ...nadie, groupBy: jest.fn(async () => []) },
    inventoryBlock: nadie,
    offer: nadie,
    venueLayout: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn(async () => conSecciones()),
      update: jest.fn(async ({ data }: { data: Fila }) => {
        for (const [k, v] of Object.entries(data)) {
          if (k === 'version') layout.version += (v as { increment: number }).increment;
          else if (v !== undefined) layout[k] = v;
        }
        return layout;
      }),
    },
    section: {
      findMany: jest.fn(async () =>
        secciones.map((s) => ({
          ...s,
          seats: butacas.filter((b) => b.sectionId === s.id).map((b) => ({ ...b })),
          rows: [],
        }))
      ),
      deleteMany: jest.fn(async ({ where }: { where: Fila }) => {
        const ids: string[] = where.id.in;
        for (const id of ids)
          secciones.splice(
            secciones.findIndex((s) => s.id === id),
            1
          );
        return { count: ids.length };
      }),
      findFirst: jest.fn(
        async ({ where }: { where: Fila }) =>
          secciones.find((s) =>
            s.layoutId === where.layoutId || s.layoutId === layout.id
              ? (where.id ? s.id === where.id : true) && (where.slug ? s.slug === where.slug : true)
              : false
          ) ?? null
      ),
      update: jest.fn(async ({ where, data }: { where: Fila; data: Fila }) => {
        const s = secciones.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
      create: jest.fn(async ({ data }: { data: Fila }) => {
        const s = { ...data, id: data.id ?? `sec-${siguiente++}` };
        secciones.push(s);
        return s;
      }),
    },
    seatRow: {
      deleteMany: jest.fn(),
      findFirst: jest.fn(
        async ({ where }: { where: Fila }) =>
          filas.find((f) => f.sectionId === where.sectionId && f.label === where.label) ?? null
      ),
      create: jest.fn(async ({ data }: { data: Fila }) => {
        const f = { ...data, id: `fila-${siguiente++}` };
        filas.push(f);
        return f;
      }),
    },
    seat: {
      findMany: jest.fn(async ({ where }: { where: Fila }) =>
        butacas.filter((b) => where.id.in.includes(b.id))
      ),
      deleteMany: jest.fn(async ({ where }: { where: Fila }) => {
        const quedan = butacas.filter((b) => !where.id.in.includes(b.id));
        butacas.length = 0;
        butacas.push(...quedan);
      }),
      findFirst: jest.fn(
        async ({ where }: { where: Fila }) => butacas.find((b) => b.id === where.id) ?? null
      ),
      update: jest.fn(async ({ where, data }: { where: Fila; data: Fila }) => {
        Object.assign(butacas.find((b) => b.id === where.id)!, data);
      }),
      create: jest.fn(async ({ data }: { data: Fila }) => {
        butacas.push({ ...data, id: data.id ?? `but-${siguiente++}` });
      }),
    },
  };

  const prisma = {
    venue: {
      findFirst: jest.fn(async () => ({
        id: 'ven-1',
        name: 'Foro',
        slug: 'foro',
        layouts: [conSecciones()],
      })),
    },
    venueLayout: { create: jest.fn() },
    eventSeatMap: { findMany: jest.fn().mockResolvedValue([]) },
    ticket: { count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { prisma, layout, secciones, butacas };
}

function servicio(prisma: unknown) {
  return new VenueLayoutService(
    prisma as never,
    {} as never,
    { log: jest.fn() } as never,
    {} as never
  );
}

const butaca = (id: string, x: number) => ({
  id,
  label: `A-${x}`,
  row: 'A',
  x,
  y: 10,
  tier: 'standard',
});
const zonaConButacas = (id: string, n: number) => ({
  id,
  name: 'VIP',
  slug: 'vip',
  color: '#d4af37',
  seats: Array.from({ length: n }, (_, i) => butaca(`${id}-b${i + 1}`, i * 10)),
});
const zonaDePie = (extra: Record<string, unknown> = {}) => ({
  id: 'pista',
  name: 'Pista general',
  slug: 'pista',
  color: '#a855f7',
  seats: [] as never[],
  shape: {
    points: [
      [110, 440],
      [410, 440],
      [410, 530],
      [110, 530],
    ] as [number, number][],
  },
  ...extra,
});
const mapa = (...sections: object[]) =>
  ({ version: 3, viewport: { width: 800, height: 500 }, sections }) as unknown as SeatMapData;

async function leer(svc: VenueLayoutService) {
  const { layout } = await svc.getActiveLayout('ven-1', 'org-1');
  return layout.mapData as SeatMapData;
}
const zona = (m: SeatMapData, id: string) => m.sections.find((s) => s.id === id)!;

describe('standingCapacity', () => {
  it('acepta enteros mayores que 0 y descarta lo demás', () => {
    expect(standingCapacity(40)).toBe(40);
    expect(standingCapacity('40')).toBe(40);
    expect(standingCapacity(12.7)).toBe(12);
    for (const malo of [0, -5, 0.4, NaN, Infinity, '', 'abc', null, undefined, {}, [] as unknown]) {
      expect(standingCapacity(malo)).toBeUndefined();
    }
  });
});

describe('VenueLayoutService · aforo de zonas de pie', () => {
  it('guardar, leer y volver a guardar conserva el aforo sin perder ni duplicar zonas', async () => {
    const { prisma, secciones, butacas, layout } = prismaEnMemoria();
    const svc = servicio(prisma);

    await svc.saveMap(
      'ven-1',
      'org-1',
      mapa(zonaConButacas('vip', 3), zonaDePie({ capacity: 40 }))
    );
    const leido = await leer(svc);
    expect(zona(leido, 'pista').capacity).toBe(40);
    expect(zona(leido, 'vip').capacity).toBeUndefined();
    expect(leido.sections.map((s) => s.id)).toEqual(['vip', 'pista']);
    expect(secciones.find((s) => s.id === 'pista')!.metadata).toMatchObject({ capacity: 40 });
    expect(secciones.find((s) => s.id === 'vip')!.metadata ?? {}).not.toHaveProperty('capacity');
    expect((layout.mapData as SeatMapData).sections.find((s) => s.id === 'pista')!.capacity).toBe(
      40
    );

    // El mapa leído vuelve tal cual al servidor.
    await svc.saveMap('ven-1', 'org-1', leido);
    const otraVez = await leer(svc);
    expect(otraVez.sections).toHaveLength(2);
    expect(zona(otraVez, 'pista').capacity).toBe(40);
    expect(zona(otraVez, 'vip').seats).toHaveLength(3);
    expect(secciones).toHaveLength(2);
    expect(butacas).toHaveLength(3);
    expect(layout.version).toBe(3);
  });

  it('un plano guardado antes del arreglo recupera el aforo del mapData, por id o por slug', async () => {
    const guardado = mapa(zonaConButacas('vip', 1), zonaDePie({ capacity: 40 }));
    const { prisma } = prismaEnMemoria({
      mapData: guardado,
      secciones: [
        {
          id: 'vip',
          layoutId: 'lay-1',
          name: 'VIP',
          slug: 'vip',
          color: '#d4af37',
          sortOrder: 0,
          metadata: null,
        },
        // Sin `capacity` en la fila, como los planos viejos; el id de la fila no coincide con el del mapa: se une por slug.
        {
          id: 'fila-pista',
          layoutId: 'lay-1',
          name: 'Pista general',
          slug: 'pista',
          color: '#a855f7',
          sortOrder: 1,
          metadata: { levelId: 'pb' },
        },
      ],
    });
    const leido = await leer(servicio(prisma));
    expect(zona(leido, 'fila-pista').capacity).toBe(40);
  });

  it('una zona con butacas no guarda ni devuelve aforo aunque lo traiga el cliente', async () => {
    const { prisma, secciones } = prismaEnMemoria();
    const svc = servicio(prisma);
    await svc.saveMap('ven-1', 'org-1', mapa({ ...zonaConButacas('vip', 2), capacity: 99 }));
    expect(zona(await leer(svc), 'vip').capacity).toBeUndefined();
    expect(secciones[0].metadata ?? {}).not.toHaveProperty('capacity');
  });

  it('un aforo cero, negativo o no entero no se guarda como pie vendible', async () => {
    for (const malo of [0, -10, 'mucho', null]) {
      const { prisma, secciones } = prismaEnMemoria();
      const svc = servicio(prisma);
      await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie({ capacity: malo })));
      expect(zona(await leer(svc), 'pista').capacity).toBeUndefined();
      expect(secciones[0].metadata ?? {}).not.toHaveProperty('capacity');
    }
  });

  it('una zona que pasa de pie a butacas y de vuelta a pie no arrastra el cupo viejo', async () => {
    const { prisma, secciones } = prismaEnMemoria();
    const svc = servicio(prisma);
    await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie({ capacity: 40 })));
    expect(zona(await leer(svc), 'pista').capacity).toBe(40);

    // Pie -> butacas (el cliente a veces deja el cupo viejo en el JSON).
    await svc.saveMap(
      'ven-1',
      'org-1',
      mapa({ ...zonaConButacas('pista', 5), name: 'Pista general', slug: 'pista', capacity: 40 })
    );
    const conButacas = await leer(svc);
    expect(zona(conButacas, 'pista').seats).toHaveLength(5);
    expect(zona(conButacas, 'pista').capacity).toBeUndefined();
    expect(secciones[0].metadata ?? {}).not.toHaveProperty('capacity');

    // Butacas -> pie sin decir cuántos: queda sin dato, no con el 40 de antes.
    await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie()));
    expect(zona(await leer(svc), 'pista').capacity).toBeUndefined();

    // Y con un cupo nuevo, el nuevo.
    await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie({ capacity: 25 })));
    expect(zona(await leer(svc), 'pista').capacity).toBe(25);
  });

  it('una zona de pie que se guarda sin aforo no recupera el del mapa viejo', async () => {
    const { prisma } = prismaEnMemoria();
    const svc = servicio(prisma);
    await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie({ capacity: 40 })));
    await svc.saveMap('ven-1', 'org-1', mapa(zonaDePie()));
    expect(zona(await leer(svc), 'pista').capacity).toBeUndefined();
  });
});
