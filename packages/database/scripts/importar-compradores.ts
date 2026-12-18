/**
 * Importa los compradores y promotores de otra boletera a una organización.
 *
 * Es solo el motor: los datos van en archivos fuera del repo. Se puede correr varias veces: lo que ya entró se
 * salta. Nadie queda con cuenta ni recibe correo; la lista de mailing guarda solo la dirección.
 *
 *   DATABASE_URL=… node --import tsx scripts/importar-compradores.ts --org black-ticket --origen palco4 \
 *     --compradores fichas.jsonl --promotores promotores.json --simular
 */
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { PrismaClient, type Prisma } from '@prisma/client';

const { values: args } = parseArgs({
  options: {
    org: { type: 'string' },
    origen: { type: 'string' },
    compradores: { type: 'string' },
    promotores: { type: 'string' },
    simular: { type: 'boolean', default: false },
  },
});
if (!args.org || !args.origen) throw new Error('Faltan --org y --origen');

const prisma = new PrismaClient();
const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
type Ficha = Record<string, unknown> & { idComprador: number | string };
type Promotor = { externo: string; nombre: string; recintos: string[]; eventos: string[] };

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const fecha = (v: unknown) => {
  const d = typeof v === 'string' ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d : null;
};
/** Minúsculas, y solo si tiene forma de correo. */
const correo = (v: unknown) => {
  const limpio = texto(v)?.toLowerCase();
  return limpio && /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/.test(limpio) ? limpio : null;
};

async function compradores(organizationId: string, archivo: string) {
  const cuenta = { leidos: 0, nuevos: 0, correosUnicos: 0, correosNuevos: 0, noQuieren: 0 };
  // Una persona puede tener varias fichas con el mismo correo: vale lo último que contestó.
  const lista = new Map<string, { cuando: number; acepta: boolean }>();
  let lote: Prisma.PastBuyerCreateManyInput[] = [];
  const guardar = async () => {
    if (!args.simular && lote.length) {
      const { count } = await prisma.pastBuyer.createMany({ data: lote, skipDuplicates: true });
      cuenta.nuevos += count;
    }
    lote = [];
  };

  for await (const linea of createInterface({ input: createReadStream(archivo, 'utf8') })) {
    if (!linea.trim()) continue;
    const f = JSON.parse(linea) as Ficha;
    cuenta.leidos += 1;
    const acceptsOffers = typeof f.aceptaOfertas === 'boolean' ? f.aceptaOfertas : null;
    const registeredAt = fecha(f.fechaAltaStr);
    const lastAccessAt = fecha(f.ultimoAccesoStr);
    const email = correo(f.email);
    lote.push({
      organizationId,
      source: args.origen!,
      externalId: String(f.idComprador),
      email: email ?? texto(f.email),
      firstName: texto(f.nombre),
      lastName: texto(f.apellidos),
      phone: texto(f.telefono),
      postalCode: texto(f.cp),
      registeredAt,
      lastAccessAt,
      acceptsOffers,
      data: f as Prisma.InputJsonObject,
    });
    if (lote.length === 1000) await guardar();
    if (email) {
      const cuando = (lastAccessAt ?? registeredAt)?.getTime() ?? 0;
      const previo = lista.get(email);
      if (!previo || cuando >= previo.cuando)
        lista.set(email, { cuando, acepta: acceptsOffers !== false });
    }
  }
  await guardar();

  const correos = [...lista].map(([email, v]) => ({
    organizationId,
    email,
    optedOut: !v.acepta,
  }));
  cuenta.correosUnicos = correos.length;
  cuenta.noQuieren = correos.filter((c) => c.optedOut).length;
  for (let i = 0; !args.simular && i < correos.length; i += 2000) {
    const { count } = await prisma.mailingContact.createMany({
      data: correos.slice(i, i + 2000),
      skipDuplicates: true,
    });
    cuenta.correosNuevos += count;
  }
  console.log('compradores', cuenta);
}

async function promotores(organizationId: string, archivo: string) {
  const { promotores: lista } = JSON.parse(readFileSync(archivo, 'utf8')) as {
    promotores: Promotor[];
  };
  const cuenta = { promotores: 0, eventos: 0, recintos: 0, sinEncontrar: 0 };
  for (const p of lista) {
    const [eventos, recintos] = await Promise.all([
      prisma.event.findMany({
        where: { organizationId, externalId: { in: p.eventos } },
        select: { id: true },
      }),
      prisma.venue.findMany({
        where: { organizationId, externalId: { in: p.recintos } },
        select: { id: true },
      }),
    ]);
    cuenta.promotores += 1;
    cuenta.eventos += eventos.length;
    cuenta.recintos += recintos.length;
    cuenta.sinEncontrar +=
      new Set(p.eventos).size + new Set(p.recintos).size - eventos.length - recintos.length;
    if (args.simular) continue;
    await prisma.pastPromoter.upsert({
      where: {
        organizationId_source_externalId: {
          organizationId,
          source: args.origen!,
          externalId: p.externo,
        },
      },
      // El nombre no se pisa: en el panel se corrige el de las claves anónimas.
      update: { events: { connect: eventos }, venues: { connect: recintos } },
      create: {
        organizationId,
        source: args.origen!,
        externalId: p.externo,
        name: p.nombre,
        events: { connect: eventos },
        venues: { connect: recintos },
      },
    });
  }
  console.log('promotores', cuenta);
}

/** Agrega a eventos ya importados los artistas que faltaban; los que ya están se quedan como están. */
async function artistas(organizationId: string, archivo: string) {
  const { artistas: porEvento = {} } = JSON.parse(readFileSync(archivo, 'utf8')) as {
    artistas?: Record<string, string[]>;
  };
  const cuenta = { eventos: 0, artistasNuevos: 0, ligas: 0 };
  for (const [externalId, nombres] of Object.entries(porEvento)) {
    const evento = await prisma.event.findFirst({
      where: { organizationId, externalId },
      select: { id: true, artists: { select: { artistId: true } } },
    });
    if (!evento) throw new Error(`No está el evento ${externalId}`);
    cuenta.eventos += 1;
    for (const [sortOrder, name] of nombres.entries()) {
      let artista = await prisma.artist.findFirst({
        where: { organizationId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!artista) {
        cuenta.artistasNuevos += 1;
        if (args.simular) continue;
        const slug = slugify(name);
        const ocupado = await prisma.artist.findUnique({ where: { slug }, select: { id: true } });
        artista = await prisma.artist.create({
          data: {
            organizationId,
            name,
            slug: ocupado ? `${slug}-${organizationId.slice(-6)}` : slug,
          },
          select: { id: true },
        });
      }
      if (evento.artists.some((a) => a.artistId === artista.id)) continue;
      cuenta.ligas += 1;
      if (!args.simular)
        await prisma.eventArtist.create({
          data: { eventId: evento.id, artistId: artista.id, sortOrder },
        });
    }
  }
  console.log('artistas', cuenta);
}

async function main() {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { slug: args.org },
    select: { id: true },
  });
  if (args.promotores) {
    await promotores(org.id, args.promotores);
    await artistas(org.id, args.promotores);
  }
  if (args.compradores) await compradores(org.id, args.compradores);
  if (args.simular) console.log('Simulación: no se guardó nada.');
}

main().finally(() => prisma.$disconnect());
