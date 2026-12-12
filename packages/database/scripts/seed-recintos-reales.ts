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
  'arena-cdmx-concierto': [2850, 1950, 1450, 1050, 780, 590],
  'arena-monterrey-deportes': [3200, 1650, 1150, 780, 520, 420],
  'arena-monterrey-concierto': [3400, 2600, 1900, 1350, 890, 650],
  'teatro-metropolitan': [1950, 1650, 1250, 950, 750],
  'teatro-degollado': [1200, 950, 750, 550, 380],
  'auditorio-citibanamex': [2600, 2100, 1600, 1150, 790],
  'auditorio-citibanamex-pista': [2100, 1900, 1600, 1150, 790],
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
  plan: Pick<Plan, 'venueId' | 'layoutName' | 'active'>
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
        ...(sec.capacity
          ? { metadata: { capacity: sec.capacity, shape: sec.shape } as object }
          : {}),
      },
    });
    if (!sec.seats.length) continue;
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
  if (process.env.BT_SOLO_PUEBLA !== '1') await migrarEventosDemo();
}

/* ------------------------------------------------------------------------------------------ */
/* Los eventos de la demo de `seed.ts` pasan a recintos reales                                 */
/* ------------------------------------------------------------------------------------------ */

/**
 * Los recintos de juguete de `seed.ts` (120 a 280 lugares) se vuelven recintos reales del mismo
 * estado: el registro del recinto (y su slug, que usan las pruebas) se conserva y cambia su
 * nombre, dirección y aforo. Por evento se respeta lo que ya existe: boletos con orden,
 * transferencias, bloqueos o vendidos se quedan (se sientan en el plano nuevo, en el bloque de su
 * zona); las ofertas viejas conservan su id (preventas, tipos de comprador y órdenes) y pasan a
 * ser la oferta de una zona real; un evento agotado sigue agotado.
 */
type Migracion = {
  legacySlug: string;
  /** Configuración del recinto real según el evento. */
  config: (ev: { slug: string; category: string; ga: boolean }) => RealVenueId;
};

const MIGRACIONES: Migracion[] = [
  { legacySlug: 'arena-cdmx', config: () => 'arena-cdmx-concierto' },
  {
    legacySlug: 'arena-monterrey',
    config: (ev) =>
      ev.category === 'SPORTS' ? 'arena-monterrey-deportes' : 'arena-monterrey-concierto',
  },
  { legacySlug: 'teatro-degollado', config: () => 'teatro-degollado' },
  { legacySlug: 'teatro-capital-cdmx', config: () => 'teatro-metropolitan' },
  {
    legacySlug: 'arena-norte-mty',
    config: (ev) => (ev.ga ? 'auditorio-citibanamex-pista' : 'auditorio-citibanamex'),
  },
];

/**
 * Portada renderizada en Blender del recinto real (`tools/render-blender/portadas.sh`). Va en un
 * evento por recinto, el que corresponde a la escena (concierto o teatro), para que el listado no
 * repita la misma imagen; los demás conservan su foto.
 */
const PORTADA_EVENTO: Record<string, string> = {
  'concierto-demo-2026': 'arena-cdmx',
  'festival-verano-mty': 'arena-monterrey',
  'rock-sold-out-mty': 'citibanamex',
  'musical-temporada-capital': 'teatro-metropolitan',
  'obra-clasica-gdl': 'teatro-degollado',
};

const LAYOUT_NAME: Record<string, string> = {
  'arena-cdmx-concierto': 'Concierto con pista general (22,300)',
  'arena-monterrey-deportes': 'Deportes (17,599)',
  'arena-monterrey-concierto': 'Concierto (17,599)',
  'teatro-metropolitan': 'Teatro (3,165)',
  'teatro-degollado': 'Teatro a la italiana (1,027)',
  'auditorio-citibanamex': 'Auditorio (8,000)',
  'auditorio-citibanamex-pista': 'Con pista general (8,000)',
};

/** Marca de las ofertas que crea este script (se rehacen en cada corrida). */
const OFERTA_PLANO = 'Zona del plano real';

function hashUnit(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** Butacas de la mejor a la peor dentro de una sección: frente y centro primero. */
function bestFirst(sec: SeatMapData['sections'][number]) {
  const xs = sec.seats.map((s) => s.x);
  const mid = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const rowOrder = new Map<string, number>();
  for (const s of sec.seats)
    if (!rowOrder.has(s.row ?? 'A')) rowOrder.set(s.row ?? 'A', rowOrder.size);
  return [...sec.seats].sort(
    (a, b) =>
      rowOrder.get(a.row ?? 'A')! - rowOrder.get(b.row ?? 'A')! ||
      Math.abs(a.x - mid) - Math.abs(b.x - mid)
  );
}

async function migrarEvento(
  event: { id: string; slug: string; metadata: unknown; startsAt: Date },
  realId: RealVenueId,
  layoutId: string,
  snapshot: SeatMapData
) {
  const prices = PRICE_BY_RANK[realId]!;
  const priceOf = (rank?: number) =>
    prices[Math.min(prices.length, Math.max(1, rank ?? prices.length)) - 1]!;

  await prisma.seatHold.deleteMany({ where: { eventId: event.id } }).catch(() => undefined);
  // Lo que este script sembró antes se rehace; lo demás (órdenes, transferencias, bloqueos,
  // vendidos de seed.ts) se conserva.
  await prisma.ticket.deleteMany({
    where: {
      eventId: event.id,
      orderItemId: null,
      transfers: { none: {} },
      fraudFlags: { none: {} },
      resaleListing: null,
      inventoryBlocks: { none: {} },
      OR: [{ code: { startsWith: 'RV-' } }, { status: TicketStatus.AVAILABLE }],
    },
  });
  const kept = await prisma.ticket.findMany({
    where: { eventId: event.id },
    select: { id: true, offerId: true, status: true },
    orderBy: { createdAt: 'asc' },
  });
  const offers = await prisma.offer.findMany({ where: { eventId: event.id } });
  const buyerTypes = await prisma.eventBuyerType
    .findMany({ where: { eventId: event.id }, select: { offerIds: true } })
    .catch(() => [] as { offerIds: string[] }[]);
  const referenced = new Set([
    ...kept.map((t) => t.offerId),
    ...buyerTypes.flatMap((b) => b.offerIds),
  ]);
  const withOrders = await prisma.orderItem
    .findMany({ where: { offer: { eventId: event.id } }, select: { offerId: true } })
    .catch(() => [] as { offerId: string }[]);
  for (const o of withOrders) referenced.add(o.offerId);
  // Ofertas sembradas por una corrida anterior que nadie usa: se borran.
  const stale = offers.filter((o) => o.description === OFERTA_PLANO && !referenced.has(o.id));
  if (stale.length)
    await prisma.offer.deleteMany({ where: { id: { in: stale.map((o) => o.id) } } });
  const legacy = offers
    .filter((o) => !stale.includes(o))
    .sort((a, b) => Number(b.basePrice) - Number(a.basePrice));

  // Zona real de cada oferta vieja: la que ya tenía (re-corrida), la pista si era general, o la
  // del escalón de precio equivalente.
  const sections = snapshot.sections;
  const gaSection = sections.find((s) => !s.seats.length && (s.capacity ?? 0) > 0);
  const maxRank = Math.max(...sections.map((s) => s.priceRank ?? 1));
  const taken = new Set<string>();
  const offerSection = new Map<string, (typeof sections)[number]>();
  const nonGa: typeof legacy = [];
  for (const o of legacy) {
    const same = sections.find((s) => s.slug === o.zone && !taken.has(s.slug));
    const isGa = /\bga\b|general|pista/i.test(`${o.zone} ${o.name}`);
    if (same) {
      offerSection.set(o.id, same);
      taken.add(same.slug);
    } else if (gaSection && isGa && !taken.has(gaSection.slug)) {
      offerSection.set(o.id, gaSection);
      taken.add(gaSection.slug);
    } else nonGa.push(o);
  }
  nonGa.forEach((o, i) => {
    const want = 1 + Math.round((i * (maxRank - 1)) / Math.max(1, nonGa.length - 1));
    const pick =
      [...sections]
        .filter((s) => s.seats.length && !taken.has(s.slug))
        .sort(
          (a, b) =>
            Math.abs((a.priceRank ?? 1) - want) - Math.abs((b.priceRank ?? 1) - want) ||
            b.seats.length - a.seats.length
        )[0] ?? null;
    if (pick) {
      offerSection.set(o.id, pick);
      taken.add(pick.slug);
    }
  });

  // Oferta de cada sección: la vieja que le tocó o una nueva.
  const sectionOffer = new Map<string, string>();
  for (const o of legacy) {
    const sec = offerSection.get(o.id);
    if (!sec) {
      await prisma.offer.update({ where: { id: o.id }, data: { isAvailable: false } });
      continue;
    }
    sectionOffer.set(sec.slug, o.id);
  }
  for (const sec of sections) {
    if (sectionOffer.has(sec.slug)) continue;
    const qty = sec.seats.length || sec.capacity || 0;
    const created = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: sec.name,
        zone: sec.slug,
        description: OFERTA_PLANO,
        basePrice: priceOf(sec.priceRank),
        totalQuantity: qty,
        remainingQuantity: qty,
        startDate: new Date(),
        endDate: event.startsAt,
        isAvailable: true,
      },
    });
    sectionOffer.set(sec.slug, created.id);
  }

  // Ocupación de la demo: los agotados siguen agotados; en los demás el frente se vende más.
  const legacyTotal = legacy.reduce((n, o) => n + o.totalQuantity, 0);
  const legacyLeft = legacy.reduce((n, o) => n + o.remainingQuantity, 0);
  const soldOut = legacyTotal > 0 && legacyLeft === 0;
  const base = 0.28 + hashUnit(event.slug) * 0.34;

  // Boletos que se quedan: se sientan en bloque en la zona de su oferta (y las siguientes del
  // mismo escalón si no caben).
  const free = new Map(sections.map((s) => [s.slug, bestFirst(s)]));
  const gaKept = new Map<string, number>();
  const byOffer = new Map<string, typeof kept>();
  for (const t of kept) byOffer.set(t.offerId, [...(byOffer.get(t.offerId) ?? []), t]);
  for (const [offerId, list] of byOffer) {
    const home = offerSection.get(offerId) ?? gaSection ?? sections.find((s) => s.seats.length)!;
    if (!home.seats.length) {
      gaKept.set(home.slug, (gaKept.get(home.slug) ?? 0) + list.length);
      await prisma.ticket.updateMany({
        where: { id: { in: list.map((t) => t.id) } },
        data: { seatId: null, seatNumber: null, row: null, section: home.name },
      });
      continue;
    }
    const order = [
      home,
      ...sections
        .filter((s) => s !== home && s.seats.length)
        .sort(
          (a, b) =>
            Math.abs((a.priceRank ?? 1) - (home.priceRank ?? 1)) -
            Math.abs((b.priceRank ?? 1) - (home.priceRank ?? 1))
        ),
    ];
    let i = 0;
    for (const sec of order) {
      const pool = free.get(sec.slug)!;
      while (pool.length && i < list.length) {
        const seat = pool.shift()!;
        const t = list[i++]!;
        await prisma.ticket.update({
          where: { id: t.id },
          data: {
            seatId: seat.id,
            seatNumber: seat.label.includes('-') ? seat.label.split('-').pop() : seat.label,
            row: seat.row ?? 'A',
            section: sec.name,
          },
        });
      }
      if (i >= list.length) break;
    }
  }

  let n = 0;
  const prefix = event.id.slice(-8).toUpperCase();
  let totalSeats = 0;
  for (const sec of sections) {
    const offerId = sectionOffer.get(sec.slug)!;
    const rank = sec.priceRank ?? maxRank;
    const ratio = soldOut ? 1 : Math.min(0.95, Math.max(0.05, base * (1.35 - 0.12 * (rank - 1))));
    const isGa = !sec.seats.length;
    const pool = isGa ? [] : free.get(sec.slug)!;
    const newCount = isGa
      ? Math.max(0, (sec.capacity ?? 0) - (gaKept.get(sec.slug) ?? 0))
      : pool.length;
    totalSeats += isGa ? (sec.capacity ?? 0) : sec.seats.length;
    const sold = soldPattern(newCount, ratio, `${event.slug}:${sec.slug}`);
    const rows = Array.from({ length: newCount }, (_, k) => {
      const seat = isGa ? null : pool[k]!;
      return {
        code: `RV-${prefix}-${String(++n).padStart(5, '0')}`,
        eventId: event.id,
        offerId,
        status: sold[k] ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
        seatId: seat?.id ?? null,
        seatNumber: seat
          ? seat.label.includes('-')
            ? seat.label.split('-').pop()
            : seat.label
          : null,
        row: seat ? (seat.row ?? 'A') : null,
        section: sec.name,
      };
    });
    await chunks(rows, (part) => prisma.ticket.createMany({ data: part }));
  }

  // Inventario de cada oferta igual a sus boletos.
  const counts = await prisma.ticket.groupBy({
    by: ['offerId', 'status'],
    where: { eventId: event.id },
    _count: { _all: true },
  });
  const tally = new Map<string, { total: number; free: number; sold: number }>();
  for (const c of counts) {
    const t = tally.get(c.offerId) ?? { total: 0, free: 0, sold: 0 };
    t.total += c._count._all;
    if (c.status === TicketStatus.AVAILABLE) t.free += c._count._all;
    if (c.status === TicketStatus.SOLD || c.status === TicketStatus.USED) t.sold += c._count._all;
    tally.set(c.offerId, t);
  }
  for (const sec of sections) {
    const offerId = sectionOffer.get(sec.slug)!;
    const t = tally.get(offerId) ?? { total: 0, free: 0, sold: 0 };
    await prisma.offer.update({
      where: { id: offerId },
      data: {
        name: sec.name,
        zone: sec.slug,
        basePrice: priceOf(sec.priceRank),
        totalQuantity: t.total,
        remainingQuantity: t.free,
        soldQuantity: t.sold,
        isAvailable: true,
      },
    });
  }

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
  const meta = (
    event.metadata && typeof event.metadata === 'object' ? event.metadata : {}
  ) as Record<string, unknown>;
  await prisma.event.update({
    where: { id: event.id },
    data: {
      totalCapacity: totalSeats,
      minPrice: Math.min(...sections.map((s) => priceOf(s.priceRank))),
      maxPrice: Math.max(...sections.map((s) => priceOf(s.priceRank))),
      metadata: { ...meta, realVenue: realId },
    },
  });
  return { kept: kept.length, total: totalSeats, soldOut };
}

async function migrarEventosDemo() {
  for (const mig of MIGRACIONES) {
    const venue = await prisma.venue.findUnique({ where: { slug: mig.legacySlug } });
    if (!venue) continue;
    const events = await prisma.event.findMany({
      where: { venueId: venue.id },
      select: { id: true, slug: true, category: true, metadata: true, startsAt: true },
      orderBy: { startsAt: 'asc' },
    });
    const withGa = await Promise.all(
      events.map(async (ev) => {
        const seated = await prisma.ticket.count({
          where: { eventId: ev.id, seatId: { not: null } },
        });
        const ga =
          /-ga-|\bga\b/.test(ev.slug) ||
          (seated === 0 && (await prisma.ticket.count({ where: { eventId: ev.id } })) > 0);
        return { ev, realId: mig.config({ slug: ev.slug, category: ev.category, ga }) };
      })
    );
    const configs = Array.from(new Set(withGa.map((x) => x.realId)));
    const info = REAL_VENUES.find((v) => v.id === configs[0])!;
    await prisma.venue.update({
      where: { id: venue.id },
      data: {
        name: info.name,
        address: info.address,
        city: info.city,
        state: info.state,
        totalCapacity: info.officialCapacity,
        generalSeats: info.officialCapacity,
      },
    });
    // Los planos de juguete quedan inactivos (no se borran: pueden tener historia).
    await prisma.venueLayout.updateMany({
      where: { venueId: venue.id, name: { notIn: Object.values(LAYOUT_NAME) } },
      data: { isActive: false },
    });
    for (const realId of configs) {
      const t0 = Date.now();
      const { layoutId, snapshot } = await persistLayout(venue.id, {
        venueId: realId,
        layoutName: LAYOUT_NAME[realId]!,
        active: realId === configs[0],
      });
      for (const { ev } of withGa.filter((x) => x.realId === realId)) {
        const r = await migrarEvento(ev, realId, layoutId, snapshot);
        const cover = PORTADA_EVENTO[ev.slug];
        if (cover) {
          await prisma.event.update({
            where: { id: ev.id },
            data: { image: portada(cover), bannerImage: portada(cover) },
          });
        }
        console.log(
          `${info.name} · ${LAYOUT_NAME[realId]} · /events/${ev.slug} · ${r.total} lugares, ${r.kept} boletos conservados${r.soldOut ? ' · agotado' : ''} (${Date.now() - t0} ms)`
        );
      }
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
