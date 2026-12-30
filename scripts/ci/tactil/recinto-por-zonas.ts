/**
 * Dato de PRUEBA para las fotos «hoy» (`tactil.yml`): un recinto al aire libre sin butacas numeradas (pista de tierra y
 * gradas por zona), con parte del cupo vendido. Va después de `fixture.ts`, sobre la misma base DESECHABLE. Recinto y
 * medidas inventados.
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const raiz = resolve(dirname(process.argv[1]!), '../../..');
const deBase = createRequire(join(raiz, 'packages/database/package.json'));
const { PrismaClient } = deBase('@prisma/client') as typeof import('@prisma/client');

const M = 44;
const caja = (x: number, y: number, w: number, h: number): [number, number][] => [
  [x * M, y * M],
  [(x + w) * M, y * M],
  [(x + w) * M, (y + h) * M],
  [x * M, (y + h) * M],
];
const ZONAS = [
  {
    slug: 'general-a',
    nombre: 'General A',
    color: '#6f8fe0',
    nivel: 'baja',
    precio: 300,
    cupo: 700,
    vendidos: 180,
    puntos: caja(0, 0, 28, 10),
  },
  {
    slug: 'vip-a',
    nombre: 'VIP A',
    color: '#d2741d',
    nivel: 'alta',
    precio: 900,
    cupo: 260,
    vendidos: 120,
    puntos: caja(29, -2, 22, 6),
  },
  {
    slug: 'gran-vip-a',
    nombre: 'Gran VIP A',
    color: '#8680d2',
    nivel: 'baja',
    precio: 1500,
    cupo: 220,
    vendidos: 220,
    puntos: caja(29, 5, 22, 5),
  },
  {
    slug: 'general-b',
    nombre: 'General B',
    color: '#6f8fe0',
    nivel: 'baja',
    precio: 300,
    cupo: 700,
    vendidos: 0,
    puntos: caja(52, 0, 28, 10),
  },
  {
    slug: 'general-c',
    nombre: 'General C',
    color: '#6f8fe0',
    nivel: 'baja',
    precio: 250,
    cupo: 900,
    vendidos: 300,
    puntos: caja(0, 34, 80, 9),
  },
];

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? 'http://vacio').hostname;
  if (!['localhost', '127.0.0.1'].includes(host))
    throw new Error('solo contra la base de esta máquina');
  const prisma = new PrismaClient();
  try {
    const org = await prisma.organization.findUniqueOrThrow({ where: { slug: 'prueba-tactil' } });
    const base = await prisma.event.findFirstOrThrow({
      where: { slug: 'evento-de-prueba-tactil' },
    });
    const total = ZONAS.reduce((n, z) => n + z.cupo, 0);
    const stage = { x: 0, y: 12 * M, width: 80 * M, depth: 20 * M, kind: 'field', surface: 'dirt' };
    const levels = [
      { id: 'baja', name: 'Grada baja', elevation: M, zIndex: 0 },
      { id: 'alta', name: 'Grada alta', elevation: 3 * M, zIndex: 1 },
    ];
    const mapa = {
      version: 2,
      venue: { units: 'map', scale: M, stage, levels, openAir: true },
      sections: ZONAS.map((z) => ({
        id: `tactil-zonas-${z.slug}`,
        slug: z.slug,
        name: z.nombre,
        color: z.color,
        levelId: z.nivel,
        capacity: z.cupo,
        shape: { points: z.puntos },
        seats: [],
      })),
    };
    const recinto = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: 'Explanada de prueba táctil',
        slug: 'explanada-de-prueba-tactil',
        description: 'Recinto de prueba táctil.',
        address: 'Calle de Prueba 200',
        city: 'Ciudad de México',
        state: 'CDMX',
        country: 'MX',
        timezone: base.timezone,
        totalCapacity: total,
      },
    });
    const plano = await prisma.venueLayout.create({
      data: {
        venueId: recinto.id,
        name: 'Plano por zonas de prueba táctil',
        version: 1,
        mapData: mapa,
        metadata: { stage, levels },
        isActive: true,
        publishStatus: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
    await prisma.section.createMany({
      data: ZONAS.map((z, i) => ({
        id: `tactil-zonas-${z.slug}`,
        layoutId: plano.id,
        name: z.nombre,
        slug: z.slug,
        color: z.color,
        sortOrder: i,
        metadata: { levelId: z.nivel, capacity: z.cupo, shape: { points: z.puntos } },
      })),
    });
    // Otro recinto con el mismo plano y ninguna función: su página también debe enseñarlo.
    const solo = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: 'Lienzo de prueba táctil',
        slug: 'lienzo-de-prueba-tactil',
        description: 'Recinto de prueba táctil.',
        address: 'Calle de Prueba 300',
        city: 'Ciudad de México',
        state: 'CDMX',
        country: 'MX',
        timezone: base.timezone,
        totalCapacity: total,
      },
    });
    await prisma.venueLayout.create({
      data: {
        venueId: solo.id,
        name: 'Plano sin función de prueba táctil',
        version: 1,
        mapData: mapa,
        metadata: { stage, levels },
        isActive: true,
        publishStatus: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
    const evento = await prisma.event.create({
      data: {
        organizationId: org.id,
        venueId: recinto.id,
        slug: 'recinto-por-zonas-de-prueba-tactil',
        title: 'Recinto por zonas de prueba táctil',
        description: base.description,
        category: 'SPORTS',
        startsAt: new Date(base.startsAt.getTime() + 50 * 86_400_000),
        timezone: base.timezone,
        status: 'SCHEDULED',
        publishedAt: new Date(),
        totalCapacity: total,
        minPrice: Math.min(...ZONAS.map((z) => z.precio)),
        maxPrice: Math.max(...ZONAS.map((z) => z.precio)),
        currency: 'MXN',
        metadata: base.metadata ?? {},
      },
    });
    await prisma.eventSeatMap.create({
      data: { eventId: evento.id, layoutId: plano.id, snapshotData: mapa },
    });
    for (const z of ZONAS) {
      const oferta = await prisma.offer.create({
        data: {
          eventId: evento.id,
          name: z.nombre,
          zone: z.slug,
          basePrice: z.precio,
          totalQuantity: z.cupo,
          remainingQuantity: z.cupo - z.vendidos,
          soldQuantity: z.vendidos,
          startDate: new Date(),
          endDate: evento.startsAt,
          isAvailable: true,
        },
      });
      await prisma.ticket.createMany({
        data: Array.from({ length: z.cupo }, (_, i) => ({
          code: `TACTIL-ZONAS-${z.slug}-${i + 1}`.toUpperCase(),
          eventId: evento.id,
          offerId: oferta.id,
          status: i < z.vendidos ? ('SOLD' as const) : ('AVAILABLE' as const),
          seatNumber: String(i + 1),
          row: 'GENERAL',
          section: z.nombre,
        })),
      });
    }
    console.log(`recinto por zonas: listo (${total} lugares).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
