/**
 * Importa el historial de otra boletera (recintos, planos y eventos pasados) a una organización.
 *
 * Es solo el motor: los datos van en un JSON fuera del repo, se pasan por ruta y nunca se versionan.
 * Se puede correr varias veces: lo que ya entró se reconoce por su identificador de origen y se salta,
 * nunca se borra ni se sobrescribe nada que ya exista.
 *
 *   DATABASE_URL=… node --import tsx scripts/importar-historial.ts --archivo carga.json --org black-ticket --simular
 *
 * Qué deja:
 * - Un recinto por recinto de origen, con su plano activo (butacas en tablas) si tenía alguno.
 * - Cada plano como predeterminado: `VenueLayout` inactivo con `metadata.plantilla`, que nadie edita.
 * - Una serie archivada por cartel y un evento terminado por fecha, con sus zonas, precios y vendidos.
 *   Los eventos llevan `metadata.visibility = 'hidden'`: se ven en el panel, nunca en la cartelera.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Prisma, PrismaClient, type EventCategory } from '@prisma/client';
import { zonedTimeToUtc, type SeatMapData } from '@boletera/shared';

type Plano = {
  externo: string;
  nombre: string;
  aforo: number;
  activa: boolean;
  enUso: boolean;
  mapa: SeatMapData;
};
type Recinto = {
  externo: string;
  nombre: string;
  direccion: string;
  ciudad: string;
  estado: string;
  pais: string;
  cp: string;
  lat: number | null;
  lng: number | null;
  zona: string;
  aforo: number;
  prueba: boolean;
  planos: Plano[];
};
type Zona = {
  zona: string;
  aforo: number;
  vendidos: number;
  reservados: number;
  importe: number;
  precio: number;
  cargo: number;
};
type Evento = {
  externo: string;
  recinto: string;
  titulo: string;
  cartel: string;
  tipo: string;
  categoria: EventCategory;
  artistas: string[];
  /** Hora local del recinto, `2024-05-31T21:00`. */
  fecha: string;
  inicioVenta: string | null;
  poster: string;
  portada: string;
  aforo: number;
  cartelReal: boolean;
  ventas: Array<{ vendidos: number; importe: number } & Record<string, unknown>>;
  zonas: Zona[];
};
type Carga = { origen: string; recintos: Recinto[]; eventos: Evento[] };

const { values: args } = parseArgs({
  options: {
    archivo: { type: 'string' },
    org: { type: 'string' },
    medios: { type: 'string', default: '/media/posters' },
    simular: { type: 'boolean', default: false },
  },
});
if (!args.archivo || !args.org) throw new Error('Faltan --archivo y --org');

const prisma = new PrismaClient();
const LOTE = 2000;

const slugify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '') || 'sin-nombre';

const corto = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 6);

function aUtc(local: string, zona: string): Date {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(local);
  if (!m) throw new Error(`Fecha ilegible: ${local}`);
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return zonedTimeToUtc({ year, month, day, hour, minute, second: 0 }, zona);
}

/** El slug pedido si está libre; si no, con una terminación fija para que otra corrida dé el mismo. */
function apartaSlug(usados: Set<string>, base: string, llave: string) {
  const slug = usados.has(base) ? `${base}-${corto(llave)}` : base;
  if (usados.has(slug)) throw new Error(`Slug repetido: ${slug}`);
  usados.add(slug);
  return slug;
}

/** Copia del mapa con otros identificadores: `Section.id` y `Seat.id` son únicos en toda la base. */
function conPrefijo(mapa: SeatMapData, prefijo: string): SeatMapData {
  return {
    ...mapa,
    sections: mapa.sections.map((section) => ({
      ...section,
      id: `${prefijo}${section.id}`,
      seats: section.seats.map((seat) => ({ ...seat, id: `${prefijo}${seat.id}` })),
    })),
  };
}

/** Miniatura para la lista de planos: una muestra pareja de butacas en una caja de 100 de lado. */
function miniatura(mapa: SeatMapData) {
  const colores = [...new Set(mapa.sections.map((s) => s.color))];
  const lugares = mapa.sections.flatMap((s) =>
    s.seats.map((seat) => [seat.x, seat.y, colores.indexOf(s.color)] as const)
  );
  if (!lugares.length) return null;
  const xs = lugares.map((l) => l[0]);
  const ys = lugares.map((l) => l[1]);
  const [x0, y0] = [xs.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.min(a, b))];
  const ancho = xs.reduce((a, b) => Math.max(a, b)) - x0;
  const alto = ys.reduce((a, b) => Math.max(a, b)) - y0;
  const k = 100 / Math.max(ancho, alto, 1);
  const paso = Math.max(1, lugares.length / 260);
  const puntos: [number, number, number][] = [];
  for (let i = 0; i < lugares.length; i += paso) {
    const [x, y, color] = lugares[Math.floor(i)]!;
    puntos.push([Math.round((x - x0) * k), Math.round((y - y0) * k), color]);
  }
  return { w: Math.round(ancho * k), h: Math.round(alto * k), colores, puntos };
}

/** El plano con el que abre el recinto: de los vigentes y usados, el de más lugares. */
function planoPrincipal(planos: Plano[]): Plano | undefined {
  return [...planos].sort(
    (a, b) =>
      Number(b.activa) - Number(a.activa) ||
      Number(b.enUso) - Number(a.enUso) ||
      b.aforo - a.aforo ||
      a.externo.localeCompare(b.externo)
  )[0];
}

async function guardaButacas(tx: Prisma.TransactionClient, layoutId: string, mapa: SeatMapData) {
  for (const [i, sec] of mapa.sections.entries()) {
    const metadata = {
      ...(sec.shape ? { shape: sec.shape } : {}),
      ...(sec.blocks ? { blocks: sec.blocks } : {}),
      ...(sec.levelId ? { levelId: sec.levelId } : {}),
      ...(sec.capacity ? { capacity: sec.capacity } : {}),
    };
    await tx.section.create({
      data: {
        id: sec.id,
        layoutId,
        name: sec.name,
        slug: sec.slug,
        color: sec.color,
        sortOrder: i,
        metadata: metadata as object,
      },
    });
    if (!sec.seats.length) continue;
    const filas = [...new Set(sec.seats.map((s) => s.row ?? 'A'))];
    const rows = await tx.seatRow.createManyAndReturn({
      data: filas.map((label, n) => ({ sectionId: sec.id, label, sortOrder: n })),
      select: { id: true, label: true },
    });
    const rowId = new Map(rows.map((r) => [r.label, r.id]));
    for (let n = 0; n < sec.seats.length; n += LOTE) {
      await tx.seat.createMany({
        data: sec.seats.slice(n, n + LOTE).map((seat) => ({
          id: seat.id,
          sectionId: sec.id,
          rowId: rowId.get(seat.row ?? 'A'),
          label: seat.label,
          x: seat.x,
          y: seat.y,
          rotation: seat.rotation ?? 0,
          tier: seat.tier ?? 'standard',
          coord3d: {
            x: seat.x,
            y: seat.elevation ?? 0,
            z: seat.y,
            ...((seat.levelId ?? sec.levelId) ? { levelId: seat.levelId ?? sec.levelId } : {}),
          },
        })),
      });
    }
  }
}

async function importaRecintos(orgId: string, origen: string, recintos: Recinto[]) {
  const existentes = await prisma.venue.findMany({
    where: { organizationId: orgId },
    select: { id: true, externalId: true, slug: true },
  });
  const usados = new Set(
    (await prisma.venue.findMany({ select: { slug: true } })).map((v) => v.slug)
  );
  const ids = new Map<string, string>();
  const cuenta = { recintos: 0, ligados: 0, yaEstaban: 0, planos: 0, activos: 0 };

  for (const r of recintos) {
    const base = slugify(r.nombre);
    const previo =
      existentes.find((v) => v.externalId === r.externo) ??
      existentes.find((v) => !v.externalId && v.slug === base);
    await prisma.$transaction(
      async (tx) => {
        let venueId: string;
        if (previo) {
          venueId = previo.id;
          if (previo.externalId) cuenta.yaEstaban += 1;
          else {
            // Un recinto que ya se había dado de alta aquí: se liga al de origen y conserva sus datos.
            await tx.venue.update({ where: { id: venueId }, data: { externalId: r.externo } });
            cuenta.ligados += 1;
          }
        } else {
          const venue = await tx.venue.create({
            data: {
              externalId: r.externo,
              organizationId: orgId,
              name: r.nombre,
              slug: apartaSlug(usados, base, r.externo),
              address: r.direccion,
              city: r.ciudad,
              state: r.estado,
              country: r.pais,
              postalCode: r.cp || null,
              latitude: r.lat,
              longitude: r.lng,
              timezone: r.zona,
              totalCapacity: r.aforo,
            },
          });
          venueId = venue.id;
          cuenta.recintos += 1;
        }
        ids.set(r.externo, venueId);

        const guardados = await tx.venueLayout.findMany({
          where: { venueId },
          select: { isActive: true, metadata: true },
        });
        const externos = new Set(
          guardados.map((l) => (l.metadata as { externo?: string } | null)?.externo)
        );
        for (const p of r.planos) {
          if (externos.has(p.externo)) continue;
          await tx.venueLayout.create({
            data: {
              venueId,
              name: p.nombre,
              isActive: false,
              publishStatus: 'PUBLISHED',
              publishedAt: new Date(),
              mapData: p.mapa as object,
              metadata: {
                plantilla: true,
                origen,
                externo: p.externo,
                aforo: p.aforo,
                vista: miniatura(p.mapa),
              },
            },
          });
          cuenta.planos += 1;
        }
        const principal = planoPrincipal(r.planos);
        if (principal && !guardados.some((l) => l.isActive)) {
          const mapa = conPrefijo(principal.mapa, 'v-');
          const layout = await tx.venueLayout.create({
            data: { venueId, name: principal.nombre, mapData: mapa as object },
          });
          await guardaButacas(tx, layout.id, mapa);
          cuenta.activos += 1;
        }
      },
      { timeout: 300_000, maxWait: 30_000 }
    );
  }
  return { ids, cuenta };
}

async function importaEventos(
  orgId: string,
  origen: string,
  eventos: Evento[],
  recintos: Map<string, { id: string; zona: string }>
) {
  const cuenta = { series: 0, artistas: 0, eventos: 0, yaEstaban: 0, zonas: 0 };
  const hechos = new Set(
    (
      await prisma.event.findMany({
        where: { externalId: { in: eventos.map((e) => e.externo) } },
        select: { externalId: true },
      })
    ).map((e) => e.externalId)
  );
  const slugsEvento = new Set(
    (await prisma.event.findMany({ select: { slug: true } })).map((e) => e.slug)
  );
  const slugsArtista = new Set(
    (await prisma.artist.findMany({ select: { slug: true } })).map((a) => a.slug)
  );
  const artistas = new Map(
    (
      await prisma.artist.findMany({
        where: { organizationId: orgId },
        select: { id: true, name: true },
      })
    ).map((a) => [a.name.toLowerCase(), a.id])
  );

  const carteles = new Map<string, Evento[]>();
  for (const e of eventos) carteles.set(e.cartel, [...(carteles.get(e.cartel) ?? []), e]);

  for (const [cartel, fechas] of carteles) {
    fechas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.externo.localeCompare(b.externo));
    const slugSerie = `${slugify(origen)}-${slugify(cartel)}`;
    await prisma.$transaction(
      async (tx) => {
        let serie = await tx.eventSeries.findUnique({
          where: { slug: slugSerie },
          select: { id: true, organizationId: true },
        });
        if (serie && serie.organizationId !== orgId) throw new Error(`Serie ajena: ${slugSerie}`);
        if (!serie) {
          const sedes = new Set(fechas.map((f) => f.recinto));
          serie = await tx.eventSeries.create({
            data: {
              organizationId: orgId,
              venueId: sedes.size === 1 ? recintos.get(fechas[0]!.recinto)!.id : null,
              name: cartel,
              slug: slugSerie,
              kind: 'SERIES',
              status: 'ARCHIVED',
              category: fechas[0]!.categoria,
              timezone: recintos.get(fechas[0]!.recinto)!.zona,
            },
            select: { id: true, organizationId: true },
          });
          cuenta.series += 1;
        }
        for (const [orden, e] of fechas.entries()) {
          if (hechos.has(e.externo)) {
            cuenta.yaEstaban += 1;
            continue;
          }
          const sede = recintos.get(e.recinto);
          if (!sede) throw new Error(`Recinto sin cargar: ${e.recinto}`);
          const startsAt = aUtc(e.fecha, sede.zona);
          const salesStartAt = e.inicioVenta ? aUtc(e.inicioVenta, sede.zona) : null;
          const inicio = salesStartAt && salesStartAt < startsAt ? salesStartAt : startsAt;
          const precios = e.zonas.map((z) => z.precio).filter((p) => p > 0);

          const ligas: { artistId: string; sortOrder: number }[] = [];
          for (const nombre of e.artistas) {
            let id = artistas.get(nombre.toLowerCase());
            if (!id) {
              const slug = apartaSlug(slugsArtista, slugify(nombre), `${orgId}:${nombre}`);
              id = (await tx.artist.create({ data: { organizationId: orgId, name: nombre, slug } }))
                .id;
              artistas.set(nombre.toLowerCase(), id);
              cuenta.artistas += 1;
            }
            if (!ligas.some((l) => l.artistId === id))
              ligas.push({ artistId: id, sortOrder: ligas.length });
          }

          await tx.event.create({
            data: {
              externalId: e.externo,
              slug: apartaSlug(
                slugsEvento,
                `${slugify(e.titulo).slice(0, 60).replace(/-+$/, '')}-${e.fecha.slice(0, 10)}`,
                e.externo
              ),
              organizationId: orgId,
              venueId: sede.id,
              title: e.titulo,
              image: `${args.medios}/${e.poster}`,
              bannerImage: `${args.medios}/${e.portada}`,
              category: e.categoria,
              startsAt,
              timezone: sede.zona,
              status: 'COMPLETED',
              publishedAt: inicio,
              salesStartAt: inicio,
              salesEndAt: startsAt,
              seriesId: serie.id,
              seriesOrder: orden,
              minPrice: precios.length ? Math.min(...precios) : 0,
              maxPrice: precios.length ? Math.max(...precios) : 0,
              totalCapacity: e.aforo,
              allowResale: false,
              transferAllowed: false,
              refundable: false,
              metadata: {
                visibility: 'hidden',
                posterAspect: '3/4',
                historial: {
                  origen,
                  tipo: e.tipo,
                  cartelReal: e.cartelReal,
                  vendidos: e.ventas.reduce((n, v) => n + v.vendidos, 0),
                  importe: Math.round(e.ventas.reduce((n, v) => n + v.importe, 0) * 100) / 100,
                  ventas: e.ventas,
                  zonas: e.zonas,
                },
              } as object,
              artists: { create: ligas },
              offers: {
                create: e.zonas.map((z) => ({
                  name: z.zona,
                  zone: z.zona,
                  basePrice: z.precio,
                  fees: z.cargo,
                  // El origen dejó vender de más en algunas zonas (palcos por lugar); el dato exacto queda
                  // en `metadata.historial`, aquí el cupo nunca puede ser menor que lo vendido.
                  totalQuantity: Math.max(z.aforo, z.vendidos),
                  remainingQuantity: Math.max(0, z.aforo - z.vendidos),
                  soldQuantity: z.vendidos,
                  startDate: inicio,
                  endDate: startsAt,
                  isAvailable: false,
                })),
              },
            },
          });
          cuenta.eventos += 1;
          cuenta.zonas += e.zonas.length;
        }
      },
      { timeout: 300_000, maxWait: 30_000 }
    );
  }
  return cuenta;
}

/** Compara lo que quedó en la base con el archivo; devuelve las diferencias. */
async function compara(carga: Carga) {
  const prefijo = `${carga.origen}:`;
  const filas = await prisma.offer.aggregate({
    where: { event: { externalId: { startsWith: prefijo } } },
    _sum: { soldQuantity: true },
    _count: true,
  });
  const enBase = {
    recintos: await prisma.venue.count({ where: { externalId: { startsWith: prefijo } } }),
    planos: await prisma.venueLayout.count({
      where: { metadata: { path: ['origen'], equals: carga.origen } },
    }),
    eventos: await prisma.event.count({ where: { externalId: { startsWith: prefijo } } }),
    zonas: filas._count,
    vendidos: filas._sum.soldQuantity ?? 0,
  };
  const enArchivo = {
    recintos: carga.recintos.length,
    planos: carga.recintos.reduce((n, r) => n + r.planos.length, 0),
    eventos: carga.eventos.length,
    zonas: carga.eventos.reduce((n, e) => n + e.zonas.length, 0),
    vendidos: carga.eventos.reduce((n, e) => n + e.zonas.reduce((m, z) => m + z.vendidos, 0), 0),
  };
  return { enArchivo, enBase, iguales: JSON.stringify(enArchivo) === JSON.stringify(enBase) };
}

async function main() {
  const carga = JSON.parse(readFileSync(args.archivo!, 'utf8')) as Carga;
  const org = await prisma.organization.findUnique({
    where: { slug: args.org! },
    select: { id: true, name: true },
  });
  if (!org) throw new Error(`No existe la organización ${args.org}`);
  if (args.simular) {
    console.log('Simulación, no se escribió nada:', org.name, await compara(carga));
    return;
  }
  const zonas = new Map(carga.recintos.map((r) => [r.externo, r.zona]));
  const { ids, cuenta } = await importaRecintos(org.id, carga.origen, carga.recintos);
  console.log('Recintos:', cuenta);
  const sedes = new Map([...ids].map(([ext, id]) => [ext, { id, zona: zonas.get(ext)! }]));
  console.log('Eventos:', await importaEventos(org.id, carga.origen, carga.eventos, sedes));
  const resultado = await compara(carga);
  console.log('Comparación:', resultado);
  if (!resultado.iguales) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
