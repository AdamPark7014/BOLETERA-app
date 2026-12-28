/**
 * Pone pisos, alturas y orientación a los planos reales de taquilla que ya están en la base.
 *
 * Trabaja sobre el mismo plano: ninguna butaca se agrega, se borra ni cambia de identificador. Antes de tocarlo guarda
 * una copia (`VenueLayoutSnapshot`) y siempre parte de ella, así que se puede correr varias veces. Un plano ligado a un
 * evento no se toca. Las recetas van en un JSON fuera del repo: `{ "palco4:plano:955": { niveles, nombres } }`.
 *
 *   DATABASE_URL=… node --import tsx scripts/levantar-recintos.ts --archivo recetas.json --org black-ticket --simular
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Prisma, PrismaClient } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';
import { aplicarReceta, type RecetaRecinto } from '@boletera/venue-engine';

const COPIA = 'Plano de taquilla sin alturas';
const LOTE = 5000;

const { values: args } = parseArgs({
  options: {
    archivo: { type: 'string' },
    org: { type: 'string' },
    simular: { type: 'boolean', default: false },
  },
});
if (!args.archivo || !args.org) throw new Error('Faltan --archivo y --org');

const prisma = new PrismaClient();

async function levanta(layoutId: string, receta: RecetaRecinto): Promise<number | 'en venta'> {
  return prisma.$transaction(
    async (tx) => {
      // Candado: si alguien liga el plano a un evento a la vez, espera o ya se ve aquí.
      await tx.$queryRaw`SELECT id FROM "VenueLayout" WHERE id = ${layoutId} FOR UPDATE`;
      const plano = await tx.venueLayout.findUniqueOrThrow({
        where: { id: layoutId },
        include: {
          _count: { select: { eventMaps: true } },
          snapshots: { where: { label: COPIA }, take: 1 },
        },
      });
      if (plano._count.eventMaps > 0) return 'en venta';
      const copia = plano.snapshots[0];
      const mapa = aplicarReceta((copia ?? plano).mapData as unknown as SeatMapData, receta);
      const butacas = mapa.sections.flatMap((sec) => sec.seats);
      if (args.simular) return butacas.length;

      if (!copia) {
        await tx.venueLayoutSnapshot.create({
          data: {
            layoutId,
            version: plano.version,
            mapData: plano.mapData as object,
            metadata: (plano.metadata as object | null) ?? undefined,
            publishStatus: plano.publishStatus,
            label: COPIA,
          },
        });
      }
      await tx.venueLayout.update({
        where: { id: layoutId },
        data: { mapData: mapa as object, version: { increment: 1 } },
      });

      const filas = await tx.section.findMany({
        where: { layoutId },
        select: { id: true, metadata: true },
      });
      // Las versiones guardadas del catálogo solo traen el dibujo, sin renglones de butacas.
      if (!filas.length) return butacas.length;
      for (const fila of filas) {
        const sec = mapa.sections.find((s) => s.id === fila.id);
        if (!sec) throw new Error(`La sección ${fila.id} no está en el dibujo`);
        await tx.section.update({
          where: { id: fila.id },
          data: {
            name: sec.name,
            metadata: {
              ...((fila.metadata as object | null) ?? {}),
              ...(sec.shape ? { shape: sec.shape } : {}),
              levelId: sec.levelId,
            } as object,
          },
        });
      }
      let tocadas = 0;
      for (let i = 0; i < butacas.length; i += LOTE) {
        const parte = butacas.slice(i, i + LOTE);
        tocadas += await tx.$executeRaw(Prisma.sql`
          UPDATE "Seat" s SET x = d.x, y = d.y, rotation = d.r,
            coord3d = jsonb_build_object('x', d.x, 'y', d.e, 'z', d.y, 'levelId', d.nivel)
          FROM unnest(
            ${parte.map((s) => s.id)}::text[], ${parte.map((s) => s.x)}::float8[],
            ${parte.map((s) => s.y)}::float8[], ${parte.map((s) => s.rotation ?? 0)}::float8[],
            ${parte.map((s) => s.elevation ?? 0)}::float8[], ${parte.map((s) => s.levelId ?? '')}::text[]
          ) AS d(id, x, y, r, e, nivel)
          WHERE s.id = d.id AND s."sectionId" IN (SELECT id FROM "Section" WHERE "layoutId" = ${layoutId})`);
      }
      if (tocadas !== butacas.length) {
        throw new Error(
          `${layoutId}: ${tocadas} butacas en la base y ${butacas.length} en el dibujo`
        );
      }
      return butacas.length;
    },
    { timeout: 300_000, maxWait: 30_000 }
  );
}

async function main() {
  const recetas = JSON.parse(readFileSync(args.archivo!, 'utf8')) as Record<string, RecetaRecinto>;
  const org = await prisma.organization.findUniqueOrThrow({
    where: { slug: args.org },
    select: { id: true },
  });
  const planos = await prisma.venueLayout.findMany({
    where: { venue: { organizationId: org.id } },
    select: { id: true, name: true, venueId: true, isActive: true, metadata: true },
  });
  const cuenta = { planos: 0, enVenta: 0, butacas: 0 };
  for (const [externo, receta] of Object.entries(recetas)) {
    const guardado = planos.find(
      (p) => (p.metadata as { externo?: string } | null)?.externo === externo
    );
    if (!guardado) throw new Error(`Plano sin cargar: ${externo}`);
    // El que abre el recinto es una copia del guardado, con el mismo nombre.
    const activo = planos.find(
      (p) =>
        p.id !== guardado.id &&
        p.venueId === guardado.venueId &&
        p.isActive &&
        p.name === guardado.name
    );
    for (const plano of [guardado, ...(activo ? [activo] : [])]) {
      const n = await levanta(plano.id, receta);
      if (n === 'en venta') cuenta.enVenta += 1;
      else {
        cuenta.planos += 1;
        cuenta.butacas += n;
      }
      console.log(`${externo} ${plano.name} (${plano === activo ? 'activo' : 'guardado'}): ${n}`);
    }
  }
  console.log(JSON.stringify({ simular: args.simular, ...cuenta }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
