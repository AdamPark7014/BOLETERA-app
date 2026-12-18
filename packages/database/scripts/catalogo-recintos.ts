/**
 * Deja una sola versión vigente por recinto en el catálogo de planos.
 *
 * No borra nada: las versiones anteriores siguen guardadas con `metadata.catalogo = false` y cada evento
 * pasado cuyo plano se conoce queda ligado al suyo (`Event.metadata.planoId`). Se puede correr varias veces.
 * Los datos van en un JSON fuera del repo: `{ recintos: { externo: planoExterno }, eventos: { … } }`.
 *
 *   DATABASE_URL=… node --import tsx scripts/catalogo-recintos.ts --archivo catalogo.json --org black-ticket --simular
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';
import { conPrefijo, guardaButacas } from './lib/planos';

const { values: args } = parseArgs({
  options: {
    archivo: { type: 'string' },
    org: { type: 'string' },
    simular: { type: 'boolean', default: false },
  },
});
if (!args.archivo || !args.org) throw new Error('Faltan --archivo y --org');

const prisma = new PrismaClient();
type Meta = { plantilla?: boolean; externo?: string; catalogo?: boolean } & Record<string, unknown>;

async function main() {
  const carga = JSON.parse(readFileSync(args.archivo!, 'utf8')) as {
    recintos: Record<string, string>;
    eventos: Record<string, string>;
  };
  const org = await prisma.organization.findUniqueOrThrow({
    where: { slug: args.org },
    select: { id: true },
  });
  const planos = await prisma.venueLayout.findMany({
    where: {
      venue: { organizationId: org.id },
      metadata: { path: ['plantilla'], equals: true },
    },
    select: {
      id: true,
      name: true,
      metadata: true,
      venueId: true,
      venue: { select: { externalId: true } },
    },
  });
  const porExterno = new Map(planos.map((p) => [(p.metadata as Meta).externo, p]));
  const cuenta = {
    vigentes: 0,
    anteriores: 0,
    activosCambiados: 0,
    activosIntactos: 0,
    eventos: 0,
  };

  for (const [recinto, externo] of Object.entries(carga.recintos)) {
    const vigente = porExterno.get(externo);
    if (!vigente) throw new Error(`Plano sin cargar: ${externo}`);
    if (vigente.venue.externalId && vigente.venue.externalId !== recinto) {
      throw new Error(`${externo} no es de ${recinto}`);
    }
    const suyos = planos.filter((p) => p.venueId === vigente.venueId);
    const activo = await prisma.venueLayout.findFirst({
      where: { venueId: vigente.venueId, isActive: true },
      select: { id: true, name: true, _count: { select: { eventMaps: true } } },
    });
    // El plano en venta no se toca, ni el que alguien ya haya renombrado o editado a mano.
    const ajeno =
      activo && (activo._count.eventMaps > 0 || !suyos.some((p) => p.name === activo.name));
    const cambia = !ajeno && activo?.name !== vigente.name;
    cuenta.vigentes += 1;
    cuenta.anteriores += suyos.length - 1;
    cuenta[cambia ? 'activosCambiados' : 'activosIntactos'] += 1;
    console.log(
      `${recinto} → ${vigente.name}${cambia ? ` (abría con «${activo?.name}»)` : ''}${ajeno ? ' (plano en venta: se deja)' : ''}`
    );
    if (args.simular) continue;

    await prisma.$transaction(
      async (tx) => {
        for (const p of suyos) {
          await tx.venueLayout.update({
            where: { id: p.id },
            data: {
              metadata: { ...(p.metadata as Meta), catalogo: p.id === vigente.id } as object,
            },
          });
        }
        if (!cambia) return;
        if (activo) {
          await tx.venueLayout.update({ where: { id: activo.id }, data: { isActive: false } });
        }
        const { mapData } = await tx.venueLayout.findUniqueOrThrow({
          where: { id: vigente.id },
          select: { mapData: true },
        });
        const mapa = conPrefijo(mapData as unknown as SeatMapData, 'v-');
        const nuevo = await tx.venueLayout.create({
          data: { venueId: vigente.venueId, name: vigente.name, mapData: mapa as object },
        });
        await guardaButacas(tx, nuevo.id, mapa);
      },
      { timeout: 300_000, maxWait: 30_000 }
    );
  }

  for (const [externo, plano] of Object.entries(carga.eventos)) {
    const id = porExterno.get(plano)?.id;
    if (!id) throw new Error(`Plano sin cargar: ${plano}`);
    const evento = await prisma.event.findUnique({
      where: { externalId: externo },
      select: { id: true, metadata: true, organizationId: true },
    });
    if (!evento || evento.organizationId !== org.id)
      throw new Error(`Evento sin cargar: ${externo}`);
    cuenta.eventos += 1;
    if (args.simular) continue;
    await prisma.event.update({
      where: { id: evento.id },
      data: { metadata: { ...((evento.metadata as object) ?? {}), planoId: id } },
    });
  }
  console.log(JSON.stringify({ simular: args.simular, ...cuenta }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
