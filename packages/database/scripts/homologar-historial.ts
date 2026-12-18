/**
 * Homologa los eventos ya importados del historial (Palco4) con la regla de `lib/historial-zonas.ts`:
 * cupo = zonas físicas que sí se vendieron, sin contar dos veces la venta de suites; una oferta por zona física.
 *
 * Por omisión solo simula y escribe el antes y después en `--informe`. Con `--aplicar` cambia la base, evento
 * por evento en su propia transacción, y guarda el cupo y las zonas de antes en `metadata.historial.antes`.
 * No toca boletos ni órdenes: si una oferta del evento ya tiene boletos, órdenes o precios dinámicos, el
 * evento se salta y se reporta.
 *
 * `--bloqueados archivo.json` ({ externalId: { zona: butacas } }, sacado del informe de Palco4) resta las butacas
 * que el origen dejó bloqueadas y las guarda en `metadata.historial.zonas[].bloqueados`.
 *
 *   node --env-file=.env --import tsx scripts/homologar-historial.ts --informe salida.json [--bloqueados b.json] [--aplicar]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  marcasHistorial,
  unificaZonas,
  zonasEvento,
  type ZonaHistorial,
} from './lib/historial-zonas';

const { values: args } = parseArgs({
  options: {
    informe: { type: 'string' },
    bloqueados: { type: 'string' },
    aplicar: { type: 'boolean', default: false },
  },
});
if (!args.informe) throw new Error('Falta --informe <archivo.json>');

const prisma = new PrismaClient();
const bloqueados: Record<string, Record<string, number>> = args.bloqueados
  ? JSON.parse(readFileSync(args.bloqueados, 'utf8'))
  : {};

type Fila = {
  id: string;
  externalId: string | null;
  titulo: string;
  fecha: string;
  tipo: string;
  cupoAntes: number;
  cupoDespues: number;
  zonasAntes: number;
  zonasDespues: number;
  vendidosAntes: number;
  vendidosDespues: number;
  soloSuites?: boolean;
  cupoAbierto?: boolean;
  cambia?: boolean;
  saltado?: string;
};

async function main() {
  const eventos = await prisma.event.findMany({
    select: {
      id: true,
      externalId: true,
      title: true,
      startsAt: true,
      totalCapacity: true,
      metadata: true,
      offers: {
        select: {
          id: true,
          name: true,
          totalQuantity: true,
          soldQuantity: true,
          startDate: true,
          endDate: true,
          _count: {
            select: {
              tickets: true,
              orderItems: true,
              dynamicPrices: true,
              pricingRecommendations: true,
            },
          },
        },
      },
    },
    orderBy: { startsAt: 'asc' },
  });

  const filas: Fila[] = [];
  for (const ev of eventos) {
    const meta = (ev.metadata ?? {}) as Record<string, unknown>;
    const historial = (meta.historial ?? {}) as Record<string, unknown>;
    const extra = bloqueados[ev.externalId ?? ''] ?? {};
    const zonas = ((historial.zonas ?? []) as ZonaHistorial[]).map((z) =>
      extra[z.zona] ? { ...z, bloqueados: extra[z.zona] } : z
    );
    if (!zonas.length) continue;
    const { zonas: unificadas, cupo } = unificaZonas(zonas);
    const fila: Fila = {
      id: ev.id,
      externalId: ev.externalId,
      titulo: ev.title,
      fecha: ev.startsAt.toISOString(),
      tipo: String(historial.tipo ?? ''),
      cupoAntes: ev.totalCapacity,
      cupoDespues: cupo,
      zonasAntes: ev.offers.length,
      zonasDespues: unificadas.length,
      vendidosAntes: ev.offers.reduce((n, o) => n + o.soldQuantity, 0),
      vendidosDespues: unificadas.reduce((n, z) => n + z.vendidos, 0),
    };
    const ocupadas = ev.offers.filter(
      (o) =>
        o._count.tickets ||
        o._count.orderItems ||
        o._count.dynamicPrices ||
        o._count.pricingRecommendations
    );
    if (ocupadas.length) fila.saltado = 'tiene boletos, órdenes o precios dinámicos';
    else if (fila.vendidosAntes !== fila.vendidosDespues) fila.saltado = 'lo vendido no cuadra';
    filas.push(fila);

    const marcas = marcasHistorial(fila.tipo, cupo, fila.vendidosDespues);
    fila.soloSuites = marcas.soloSuites;
    fila.cupoAbierto = marcas.cupoAbierto;
    const ofertasIguales =
      fila.cupoAntes === fila.cupoDespues && fila.zonasAntes === fila.zonasDespues;
    const marcasIguales =
      Boolean(meta.soloSuites) === marcas.soloSuites &&
      Boolean(meta.cupoAbierto) === marcas.cupoAbierto &&
      Array.isArray(historial.zonasEvento);
    fila.cambia = !ofertasIguales || !marcasIguales;
    if (!args.aplicar || fila.saltado || !fila.cambia) continue;

    const inicio = ev.offers[0]?.startDate ?? ev.startsAt;
    const fin = ev.offers[0]?.endDate ?? ev.startsAt;
    const antes = {
      cupo: ev.totalCapacity,
      ofertas: ev.offers.map((o) => ({
        nombre: o.name,
        cupo: o.totalQuantity,
        vendidos: o.soldQuantity,
      })),
      homologado: new Date().toISOString(),
    };
    const { soloSuites: _s, cupoAbierto: _c, ...resto } = meta;
    const metadata = {
      ...resto,
      ...(marcas.soloSuites ? { soloSuites: true } : {}),
      ...(marcas.cupoAbierto ? { cupoAbierto: true } : {}),
      // `antes` se queda con el primer estado: una segunda corrida no lo pisa.
      historial: {
        ...historial,
        zonas,
        zonasEvento: zonasEvento(unificadas),
        antes: historial.antes ?? antes,
      },
    };
    await prisma.$transaction(async (tx) => {
      if (ofertasIguales) {
        await tx.event.update({
          where: { id: ev.id },
          data: { metadata: metadata as Prisma.InputJsonValue },
        });
        return;
      }
      await tx.offer.deleteMany({ where: { eventId: ev.id } });
      await tx.event.update({
        where: { id: ev.id },
        data: {
          totalCapacity: cupo,
          metadata: metadata as Prisma.InputJsonValue,
          offers: {
            create: unificadas.map((z) => ({
              name: z.zona,
              zone: z.zona,
              basePrice: z.precio,
              fees: z.cargo,
              totalQuantity: z.aforo,
              remainingQuantity: Math.max(0, z.aforo - z.vendidos),
              soldQuantity: z.vendidos,
              startDate: inicio,
              endDate: fin,
              isAvailable: false,
            })),
          },
        },
      });
    });
  }

  const cambian = filas.filter(
    (f) => !f.saltado && (f.cupoAntes !== f.cupoDespues || f.zonasAntes !== f.zonasDespues)
  );
  const resumen = {
    modo: args.aplicar ? 'aplicado' : 'simulado',
    eventos: filas.length,
    cambian: cambian.length,
    tocados: filas.filter((f) => !f.saltado && f.cambia).length,
    soloSuites: filas.filter((f) => f.soloSuites).length,
    cupoAbierto: filas.filter((f) => f.cupoAbierto).length,
    saltados: filas.filter((f) => f.saltado).length,
    cupoAntes: filas.reduce((n, f) => n + f.cupoAntes, 0),
    cupoDespues: filas.reduce((n, f) => n + (f.saltado ? f.cupoAntes : f.cupoDespues), 0),
    vendidosAntes: filas.reduce((n, f) => n + f.vendidosAntes, 0),
    vendidosDespues: filas.reduce((n, f) => n + f.vendidosDespues, 0),
  };
  writeFileSync(args.informe!, JSON.stringify({ resumen, filas }, null, 2));
  console.log(JSON.stringify(resumen));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
