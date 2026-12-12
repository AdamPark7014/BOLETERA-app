/**
 * Siembra los recintos reales de Puebla (Auditorio Metropolitano y Auditorio GNP Seguros) con
 * su plano a escala, butaca por butaca, y un evento a la venta en cada configuración.
 *
 * No lleva cuentas ni contraseñas: usa la organización que ya sembró `seed.ts` (la dueña de
 * Arena CDMX) o la que se indique con BT_ORG_SLUG. Se puede correr varias veces: rehace los
 * planos y los boletos de sus propios eventos y no toca nada más.
 *
 *   pnpm --filter @boletera/database exec node --env-file=.env --import tsx scripts/seed-recintos-reales.ts
 */
import { PrismaClient, EventStatus, TicketStatus, Currency } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';
import { generateRealVenue, REAL_VENUES, type RealVenueId } from '@boletera/venue-engine';

const prisma = new PrismaClient();
const CHUNK = 2000;

/** Precio de referencia por escalón (1 = la zona más cara), en pesos. */
const PRICE_BY_RANK: Record<string, number[]> = {
  'auditorio-metropolitano': [2450, 1850, 1350, 950, 690],
  'auditorio-gnp-concierto': [3350, 2775, 1790, 1390, 980, 690],
  'auditorio-gnp-360': [2900, 1900, 1450, 1100, 790, 590],
};

type Plan = {
  venueId: RealVenueId;
  venueSlug: string;
  layoutName: string;
  active: boolean;
  events: {
    slug: string;
    title: string;
    description: string;
    category: 'MUSIC' | 'THEATER' | 'COMEDY';
    days: number;
    image: string;
  }[];
};

const PLANS: Plan[] = [
  {
    venueId: 'auditorio-metropolitano',
    venueSlug: 'auditorio-metropolitano-puebla',
    layoutName: 'Teatro (5,634)',
    active: true,
    events: [
      {
        slug: 'gran-gala-sinfonica-puebla-2027',
        title: 'Gran Gala Sinfónica',
        description:
          'Orquesta y coro en el Auditorio Metropolitano: 5,634 butacas numeradas entre planta baja y dos balcones. Elige tu lugar en el plano o míralo en 3D antes de pagar.',
        category: 'MUSIC',
        days: 21,
        image: portada('metropolitano-gala'),
      },
      {
        slug: 'noche-de-comedia-metropolitano-2027',
        title: 'Noche de Comedia en el Metropolitano',
        description:
          'Stand-up con cuatro comediantes. Recinto completo con VIP, preferentes, lunetas y balcones.',
        category: 'COMEDY',
        days: 35,
        image: portada('metropolitano-comedia'),
      },
    ],
  },
  {
    venueId: 'auditorio-gnp-concierto',
    venueSlug: 'auditorio-gnp-seguros-puebla',
    layoutName: 'Concierto (7,500)',
    active: true,
    events: [
      {
        slug: 'gira-estelar-auditorio-gnp-2027',
        title: 'Gira Estelar 2027',
        description:
          'Concierto con escenario al fondo del ruedo. 7,500 lugares: Vivir es Increíble y Ruedo VIP en el piso, y gradería de tres niveles alrededor.',
        category: 'MUSIC',
        days: 28,
        image: portada('gnp-concierto'),
      },
    ],
  },
  {
    venueId: 'auditorio-gnp-360',
    venueSlug: 'auditorio-gnp-seguros-puebla',
    layoutName: '360° (10,500)',
    active: false,
    events: [
      {
        slug: 'show-360-auditorio-gnp-2027',
        title: 'Show 360°',
        description:
          'Escenario al centro y público alrededor: 10,500 lugares en el Auditorio GNP Seguros, el recinto más grande de Puebla.',
        category: 'MUSIC',
        days: 49,
        image: portada('gnp-360'),
      },
    ],
  },
];

function inDays(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(21, 0, 0, 0);
  return d;
}

async function chunks<T>(items: T[], fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += CHUNK) await fn(items.slice(i, i + CHUNK));
}

async function persistLayout(
  venueDbId: string,
  plan: Plan
): Promise<{ layoutId: string; snapshot: SeatMapData }> {
  const prefix = `${venueDbId.slice(-6)}-${plan.venueId.replace('auditorio-', '')}`;
  const map = generateRealVenue(plan.venueId, { idPrefix: prefix });

  // Se busca por el tipo («Teatro», «Concierto», «360°») para que un cambio de aforo en el nombre
  // reuse la misma distribución en vez de crear otra con los mismos ids de sección.
  const kind = plan.layoutName.split(' (')[0]!;
  let layout = await prisma.venueLayout.findFirst({
    where: { venueId: venueDbId, name: { startsWith: `${kind} (` } },
  });
  if (layout && layout.name !== plan.layoutName) {
    layout = await prisma.venueLayout.update({
      where: { id: layout.id },
      data: { name: plan.layoutName },
    });
  }
  if (!layout) {
    layout = await prisma.venueLayout.create({
      data: {
        venueId: venueDbId,
        name: plan.layoutName,
        isActive: plan.active,
        mapData: map as object,
      },
    });
  }
  // Boletos de cualquier evento que apunte a estas butacas se quitan antes de rehacerlas.
  await prisma.ticket.updateMany({
    where: { seat: { section: { layoutId: layout.id } } },
    data: { seatId: null },
  });
  await prisma.seat.deleteMany({ where: { section: { layoutId: layout.id } } });
  await prisma.seatRow.deleteMany({ where: { section: { layoutId: layout.id } } });
  await prisma.section.deleteMany({ where: { layoutId: layout.id } });

  for (let i = 0; i < map.sections.length; i++) {
    const sec = map.sections[i]!;
    await prisma.section.create({
      data: {
        id: sec.id,
        layoutId: layout.id,
        name: sec.name,
        slug: sec.slug,
        color: sec.color,
        sortOrder: i,
      },
    });
    const rowLabels = Array.from(new Set(sec.seats.map((s) => s.row ?? 'A')));
    await prisma.seatRow.createMany({
      data: rowLabels.map((label, ri) => ({ sectionId: sec.id, label, sortOrder: ri })),
    });
    const rows = await prisma.seatRow.findMany({ where: { sectionId: sec.id } });
    const rowIds = new Map(rows.map((r) => [r.label, r.id]));
    await chunks(sec.seats, (part) =>
      prisma.seat.createMany({
        data: part.map((seat) => ({
          id: seat.id,
          sectionId: sec.id,
          rowId: rowIds.get(seat.row ?? 'A'),
          label: seat.label,
          x: seat.x,
          y: seat.y,
          rotation: seat.rotation ?? 0,
          tier: seat.tier ?? 'standard',
          // Altura y nivel de cada butaca: sin esto el 3D sale plano.
          coord3d: {
            x: seat.x,
            y: seat.elevation ?? 0,
            z: seat.y,
            ...(seat.levelId ? { levelId: seat.levelId } : {}),
            ...(seat.visibility ? { visibility: seat.visibility } : {}),
          },
          viewQuality: seat.visibility?.restrictedView ? 0.45 : null,
        })),
      })
    );
  }
  await prisma.venueLayout.update({
    where: { id: layout.id },
    data: { mapData: map as object, isActive: plan.active },
  });
  return { layoutId: layout.id, snapshot: map };
}

async function ensureEvent(
  orgId: string,
  venueDbId: string,
  plan: Plan,
  ev: Plan['events'][number],
  layoutId: string,
  snapshot: SeatMapData
) {
  const prices = PRICE_BY_RANK[plan.venueId]!;
  const priceOf = (rank?: number) =>
    prices[Math.min(prices.length, Math.max(1, rank ?? prices.length)) - 1]!;
  const total = snapshot.sections.reduce((n, s) => n + s.seats.length, 0);
  const startsAt = inDays(ev.days);
  const data = {
    organizationId: orgId,
    venueId: venueDbId,
    title: ev.title,
    description: ev.description,
    category: ev.category,
    startsAt,
    status: EventStatus.SCHEDULED,
    publishedAt: new Date(),
    totalCapacity: total,
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
    image: ev.image,
    bannerImage: ev.image,
    metadata: { posterAspect: '3/4', realVenue: plan.venueId },
  };
  const event = await prisma.event.upsert({
    where: { slug: ev.slug },
    update: data,
    create: { ...data, slug: ev.slug, timezone: 'America/Mexico_City', currency: Currency.MXN },
  });
  await prisma.eventSeatMap.upsert({
    where: { eventId: event.id },
    create: {
      eventId: event.id,
      layoutId,
      snapshotData: snapshot as object,
      publishedAt: new Date(),
    },
    update: { layoutId, snapshotData: snapshot as object, publishedAt: new Date() },
  });
  await prisma.seatHold.deleteMany({ where: { eventId: event.id } }).catch(() => undefined);
  await prisma.ticket.deleteMany({ where: { eventId: event.id } });
  await prisma.offer.deleteMany({ where: { eventId: event.id } }).catch(() => undefined);

  let n = 0;
  for (const sec of snapshot.sections) {
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: sec.name,
        zone: sec.slug,
        basePrice: priceOf(sec.priceRank),
        totalQuantity: sec.seats.length,
        remainingQuantity: sec.seats.length,
        startDate: new Date(),
        endDate: startsAt,
        isAvailable: true,
      },
    });
    const sold = soldPattern(sec.seats.length, SOLD_RATIO, `${ev.slug}:${sec.slug}`);
    const soldCount = sold.filter(Boolean).length;
    if (soldCount > 0) {
      await prisma.offer.update({
        where: { id: offer.id },
        data: { remainingQuantity: sec.seats.length - soldCount },
      });
    }
    let idx = 0;
    await chunks(sec.seats, (part) =>
      prisma.ticket.createMany({
        data: part.map((seat) => ({
          code: `RV-${event.id.slice(-8).toUpperCase()}-${String(++n).padStart(5, '0')}`,
          eventId: event.id,
          offerId: offer.id,
          status: sold[idx++] ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
          seatId: seat.id,
          seatNumber: seat.label.includes('-') ? seat.label.split('-').pop() : seat.label,
          row: seat.row ?? 'A',
          section: sec.name,
        })),
      })
    );
  }
  return { slug: ev.slug, seats: n };
}

/**
 * Portadas renderizadas con el visor 3D del propio recinto (4K, en `apps/web/public/demo/portadas`),
 * en vez de fotos de banco. `BT_DEMO_PORTADAS_URL` antepone el dominio cuando otra app las pide.
 */
function portada(nombre: string) {
  return `${process.env.BT_DEMO_PORTADAS_URL ?? ''}/demo/portadas/${nombre}.jpg`;
}

/**
 * Solo demo: `BT_DEMO_VENDIDO=0.4` deja vendido ~40 % en grupos de 2 a 4 butacas seguidas, como
 * un evento real en venta (el 3D sienta público en esos lugares). Sin la variable, todo libre.
 */
const SOLD_RATIO = Math.min(0.9, Math.max(0, Number(process.env.BT_DEMO_VENDIDO ?? 0) || 0));

function soldPattern(count: number, ratio: number, seedKey: string): boolean[] {
  const out = new Array<boolean>(count).fill(false);
  if (ratio <= 0) return out;
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) h = Math.imul(h ^ seedKey.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  let i = 0;
  while (i < count) {
    if (rnd() < ratio) {
      const run = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < run && i < count; j++) out[i++] = true;
    } else {
      const run = 1 + Math.floor(rnd() * 4);
      i += run;
    }
  }
  return out;
}

async function main() {
  const orgSlug = process.env.BT_ORG_SLUG;
  const org = orgSlug
    ? await prisma.organization.findUniqueOrThrow({ where: { slug: orgSlug } })
    : (
        await prisma.venue.findUniqueOrThrow({
          where: { slug: 'arena-cdmx' },
          include: { organization: true },
        })
      ).organization;

  for (const plan of PLANS) {
    const info = REAL_VENUES.find((v) => v.id === plan.venueId)!;
    const capacity = Math.max(
      ...REAL_VENUES.filter((v) => v.name === info.name).map((v) => v.officialCapacity)
    );
    const venue = await prisma.venue.upsert({
      where: { slug: plan.venueSlug },
      update: { name: info.name, totalCapacity: capacity, generalSeats: capacity, city: info.city },
      create: {
        organizationId: org.id,
        name: info.name,
        slug: plan.venueSlug,
        address: info.address,
        city: info.city,
        state: info.state,
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: capacity,
        generalSeats: capacity,
      },
    });
    const t0 = Date.now();
    const { layoutId, snapshot } = await persistLayout(venue.id, plan);
    for (const ev of plan.events) {
      const r = await ensureEvent(org.id, venue.id, plan, ev, layoutId, snapshot);
      console.log(
        `${info.name} · ${plan.layoutName} · /events/${r.slug} · ${r.seats} butacas (${Date.now() - t0} ms)`
      );
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
