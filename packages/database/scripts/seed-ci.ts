/**
 * Siembra de PRUEBA para CI (capturas del simulador de iOS): una base DESECHABLE del runner, nunca producción.
 *
 * Por qué existe: el seed con las cuentas demo de verdad vive fuera de GitHub (regla de seeders, 13-12-2026:
 * `packages/database/scripts/seed.ts` está en .gitignore y en `C:\dev\secrets\seeders\boletera`). Este archivo es solo
 * el MOTOR con datos obviamente falsos (correos @ci.example.com, nombres genéricos, eventos de prueba), sin
 * ninguna credencial: la contraseña de las cinco cuentas la inventa el flujo al correr (`openssl rand`) y llega por
 * `CI_SEED_PASSWORD`; si falta, el seed aborta (no hay valor por omisión).
 *
 * Seguridad: se niega a correr si `DATABASE_URL` no apunta a esta misma máquina (localhost / 127.0.0.1 / ::1).
 *
 * Qué crea (lo mínimo para que cada perfil de la app tenga algo real que mostrar):
 *   - Organización `demo-boletera` (el API la elige sola cuando el Host es localhost) y su tema.
 *   - Cinco cuentas: comprador, admin, promotor, taquilla y scanner, con los permisos por rol del repo.
 *   - «Rodeo de Prueba»: recinto al aire libre sin butacas numeradas (ruedo de tierra, gradas en anillo y explanada).
 *   - Tres recintos, nueve eventos publicados (uno hoy, uno agotado) con zonas, boletos y fotos de stock. Uno solo,
 *     «Gala en el Foro», tiene mapa de asientos (VIP, Platea, Balcón agotado, Pista y Mezanine con lugares libres
 *     salteados y tres accesibles, con asientos vendidos y apartados); los otros ocho no tienen mapa.
 *   - Órdenes completadas (web y taquilla) con boletos vendidos: la cartera del comprador, las listas y métricas del
 *     admin, la búsqueda de la puerta y la entrega en taquilla tienen datos.
 *   - Gente de la función de hoy para la puerta y «Entregar» (todos «… Pruebas»: uno ya entró, uno con nota de la
 *     puerta y una orden ya entregada en taquilla).
 *   - Dos eventos asignados al promotor.
 *
 * Uso (desde packages/database): CI_SEED_PASSWORD=... node --import tsx scripts/seed-ci.ts
 */
import {
  PrismaClient,
  EventStatus,
  TicketStatus,
  UserRole,
  OrgType,
  Currency,
  SalesChannel,
  OrderStatus,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { EVENT_STOCK_IMAGES, defaultSiteContent } from '@boletera/shared';
import { seedPermissions } from './seed-permissions';

const prisma = new PrismaClient();

const DOMINIO = process.env.CI_SEED_DOMINIO?.trim() || 'ci.example.com';

function exigirBaseLocal() {
  const url = process.env.DATABASE_URL ?? '';
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* url inválida: se rechaza abajo */
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(
      `seed-ci se niega a correr: DATABASE_URL apunta a "${host || '(vacío)'}", no a esta máquina.`
    );
  }
}

// Las apps y el panel muestran todo en hora de México (America/Mexico_City). El seed corre en un runner en UTC: con
// `setHours` local, «las 9:00 de hoy» eran las 3:00 a. m. de México (en el futuro, o en otro día que el encabezado).
// México Centro no tiene horario de verano desde 2022: UTC−6 todo el año.
const MX_UTC = 6;
/** La fecha de hoy + `n` días, a las `hora` (hora de México). */
const dias = (n: number, hora = 20) => {
  const mx = new Date(Date.now() - MX_UTC * 3_600_000); // reloj de pared de México, leído con getUTC*
  return new Date(
    Date.UTC(mx.getUTCFullYear(), mx.getUTCMonth(), mx.getUTCDate() + n, hora + MX_UTC, 0, 0, 0)
  );
};
const enHoras = (n: number) => new Date(Date.now() + n * 3_600_000);
const haceDias = (n: number, hora = 12) => dias(-n, hora);

type Zona = { slug: string; nombre: string; precio: number; cantidad: number };

const CANALES = {
  web: { enabled: true, allocation: 60 },
  mobile: { enabled: true, allocation: 15 },
  taquilla: { enabled: true, allocation: 20 },
  promoter: { enabled: true, allocation: 5, commissionRate: 0.08 },
};

/** Lo que lee el comprador en «Reembolsos». */
const CONDICIONES =
  'Devolvemos tu boleto completo hasta 48 horas antes de la función, sin el cargo por servicio. ' +
  'Si el evento se cancela o cambia de fecha, te devolvemos todo lo que pagaste, con cargos incluidos, a la misma tarjeta.';

async function crearEvento(o: {
  organizationId: string;
  venueId: string;
  slug: string;
  titulo: string;
  descripcion: string;
  categoria: 'MUSIC' | 'SPORTS' | 'THEATER' | 'COMEDY' | 'FESTIVAL';
  inicia: Date;
  imagen: string;
  zonas: Zona[];
  agotado?: boolean;
  artista?: { name: string; slug: string; genre: string };
}) {
  const clave = o.slug
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);
  const capacidad = o.zonas.reduce((n, z) => n + z.cantidad, 0);
  const evento = await prisma.event.create({
    data: {
      organizationId: o.organizationId,
      venueId: o.venueId,
      title: o.titulo,
      description: o.descripcion,
      slug: o.slug,
      category: o.categoria,
      startsAt: o.inicia,
      timezone: 'America/Mexico_City',
      status: EventStatus.SCHEDULED,
      publishedAt: new Date(),
      totalCapacity: capacidad,
      minPrice: Math.min(...o.zonas.map((z) => z.precio)),
      maxPrice: Math.max(...o.zonas.map((z) => z.precio)),
      currency: Currency.MXN,
      image: o.imagen,
      bannerImage: o.imagen,
      metadata: {
        posterAspect: '3/4',
        channels: CANALES,
        channelConfiguredAt: new Date().toISOString(),
        cancellationPolicy: CONDICIONES,
      },
      ...(o.artista
        ? {
            artists: {
              create: {
                artist: {
                  connectOrCreate: {
                    where: { slug: o.artista.slug },
                    create: { organizationId: o.organizationId, ...o.artista },
                  },
                },
              },
            },
          }
        : {}),
    },
  });

  const ofertas: Record<string, { id: string; nombre: string }> = {};
  for (const z of o.zonas) {
    const oferta = await prisma.offer.create({
      data: {
        eventId: evento.id,
        name: z.nombre,
        zone: z.slug,
        basePrice: z.precio,
        totalQuantity: z.cantidad,
        remainingQuantity: o.agotado ? 0 : z.cantidad,
        soldQuantity: o.agotado ? z.cantidad : 0,
        startDate: new Date(),
        endDate: o.inicia,
        isAvailable: !o.agotado,
      },
    });
    ofertas[z.slug] = { id: oferta.id, nombre: z.nombre };
    await prisma.ticket.createMany({
      data: Array.from({ length: z.cantidad }, (_, i) => ({
        code: `CI-${clave}-${z.slug.toUpperCase()}-${String(i + 1).padStart(3, '0')}`,
        eventId: evento.id,
        offerId: oferta.id,
        status: o.agotado ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
        seatNumber: String(i + 1),
        row: z.slug.toUpperCase(),
        section: z.nombre,
      })),
    });
  }
  return { evento, ofertas };
}

type Compra = {
  publicId: string;
  organizationId: string;
  eventId: string;
  ofertaId: string;
  precio: number;
  cantidad: number;
  userId: string;
  nombre: string;
  correo: string;
  canal: SalesChannel;
  hace: number;
  hora?: number;
  cobro?: PaymentMethod;
  /** Tipo de comprador de la partida («Adulto mayor» + la nota que la puerta debe revisar). */
  tipo?: { nombre: string; nota: string };
};

/** Una orden completada con sus boletos vendidos a nombre del comprador (así los ve su cartera). */
async function vender(c: Compra) {
  const deseada = c.hora === undefined ? haceDias(c.hace) : haceDias(c.hace, c.hora);
  // Una orden no puede ser del futuro: con «hoy a las 9:00» y el seed corrido a las 8:00 se queda en «hace un minuto».
  const creada = deseada.getTime() > Date.now() - 60_000 ? new Date(Date.now() - 60_000) : deseada;
  const subtotal = c.precio * c.cantidad;
  // Sin el cobro, «Cancelar evento» decía «6 órdenes · $0.00 que se devuelven».
  const enEfectivo = c.cobro === PaymentMethod.CASH;
  const cobro = await prisma.payment.create({
    data: {
      gateway: enEfectivo ? PaymentGateway.CASH : PaymentGateway.BANORTE,
      externalId: `ci-${c.publicId}`,
      status: PaymentStatus.COMPLETED,
      amount: subtotal,
      currency: Currency.MXN,
      method: c.cobro ?? PaymentMethod.CARD,
      processedAt: creada,
      createdAt: creada,
    },
  });
  const orden = await prisma.order.create({
    data: {
      publicId: c.publicId,
      organizationId: c.organizationId,
      eventId: c.eventId,
      userId: c.userId,
      status: OrderStatus.COMPLETED,
      channel: c.canal,
      paymentMethod: c.cobro ?? PaymentMethod.CARD,
      buyerName: c.nombre,
      buyerEmail: c.correo,
      subtotal,
      fees: 0,
      taxAmount: 0,
      totalAmount: subtotal,
      commissionAmount: Math.round(subtotal * 0.15 * 100) / 100,
      currency: Currency.MXN,
      completedAt: creada,
      createdAt: creada,
      expiresAt: new Date(creada.getTime() + 24 * 3_600_000),
      paymentId: cobro.id,
      items: {
        create: [
          {
            offerId: c.ofertaId,
            quantity: c.cantidad,
            unitPrice: c.precio,
            unitFees: 0,
            subtotal,
            buyerTypeName: c.tipo?.nombre,
            buyerTypeDoorNote: c.tipo?.nota,
          },
        ],
      },
    },
    include: { items: true },
  });
  const libres = await prisma.ticket.findMany({
    where: { offerId: c.ofertaId, status: TicketStatus.AVAILABLE },
    orderBy: { code: 'asc' },
    take: c.cantidad,
    select: { id: true },
  });
  if (libres.length < c.cantidad) throw new Error(`Faltan boletos libres para ${c.publicId}`);
  await prisma.ticket.updateMany({
    where: { id: { in: libres.map((t) => t.id) } },
    data: {
      status: TicketStatus.SOLD,
      orderItemId: orden.items[0].id,
      buyerName: c.nombre,
      buyerEmail: c.correo,
    },
  });
  await prisma.offer.update({
    where: { id: c.ofertaId },
    data: {
      remainingQuantity: { decrement: c.cantidad },
      soldQuantity: { increment: c.cantidad },
    },
  });
  return { orden, boletos: libres.map((t) => t.id) };
}

// ---------------------------------------------------------------------------------------------------------------
// Recinto con mapa de asientos: lo que el comprador ve como «mapa del recinto» en la ficha de un evento.
// El mapa se escribe a mano (3 zonas con 138 asientos y una pista de pie) con el mismo contrato que publica el API
// (`venue-layout.service.ts publishToEvent`): `EventSeatMap.snapshotData` con `venue.stage`, `venue.levels` y
// `sections[]` (slug = `Offer.zone`, asientos con `id` = `Ticket.seatId`). Los demás eventos NO tienen mapa.
// ---------------------------------------------------------------------------------------------------------------
const PASO_MAPA = 22;
const CENTRO_MAPA = 260;

type ZonaDeMapa = {
  slug: string;
  nombre: string;
  color: string;
  nivel: string;
  precio: number;
  /** Con asientos numerados: letras de fila, asientos por fila, y de la primera fila y separación entre filas. */
  filas?: { letras: string[]; asientos: number; y0: number; dy: number };
  /** Sin asientos (pista de pie): rectángulo [x0, y0, x1, y1] y aforo. */
  pista?: { caja: [number, number, number, number]; aforo: number };
  /** Vende los números pares de cada fila: quedan lugares libres salteados, nunca dos juntos («Mejor lugar» con 2 responde together:false). */
  salteados?: boolean;
  /** Etiquetas (`A-1`) de los asientos accesibles (silla de ruedas): libres, para la lista «Necesito un lugar accesible». */
  accesibles?: string[];
};

const ZONAS_DE_MAPA: ZonaDeMapa[] = [
  {
    slug: 'vip',
    nombre: 'VIP',
    color: '#C9A227',
    nivel: 'planta-baja',
    precio: 1800,
    filas: { letras: ['A', 'B'], asientos: 10, y0: 100, dy: 26 },
  },
  {
    slug: 'platea',
    nombre: 'Platea',
    color: '#3B82F6',
    nivel: 'planta-baja',
    precio: 1100,
    filas: { letras: ['A', 'B', 'C', 'D', 'E'], asientos: 14, y0: 180, dy: 26 },
  },
  {
    // Agotada a propósito: todas sus órdenes están completadas (se ve rayada y sin precio en el mapa).
    slug: 'balcon',
    nombre: 'Balcón',
    color: '#10B981',
    nivel: 'balcon',
    precio: 650,
    filas: { letras: ['A', 'B', 'C'], asientos: 16, y0: 340, dy: 26 },
  },
  {
    slug: 'pista',
    nombre: 'Pista general',
    color: '#A855F7',
    nivel: 'planta-baja',
    precio: 500,
    pista: { caja: [110, 440, 410, 530], aforo: 40 },
  },
  {
    // Lugares libres salteados a propósito (solo datos ficticios de CI): con 2 boletos «Mejor lugar» no halla dos juntos y el API
    // responde `together: false`; tres de sus lugares libres son accesibles.
    slug: 'mezanine',
    nombre: 'Mezanine',
    color: '#F97316',
    nivel: 'planta-baja',
    precio: 900,
    filas: { letras: ['A', 'B'], asientos: 8, y0: 580, dy: 26 },
    salteados: true,
    accesibles: ['A-1', 'A-3', 'B-1'],
  },
];

function asientosDeZona(z: ZonaDeMapa) {
  const f = z.filas;
  if (!f) return [];
  const salida: Array<{
    id: string;
    fila: string;
    numero: number;
    etiqueta: string;
    x: number;
    y: number;
    codigo: string;
    /** Ya vendido (lugares salteados de la zona de prueba). */
    ocupado: boolean;
    accesible: boolean;
  }> = [];
  const x0 = CENTRO_MAPA - ((f.asientos - 1) * PASO_MAPA) / 2;
  f.letras.forEach((letra, r) => {
    for (let n = 1; n <= f.asientos; n++) {
      const nn = String(n).padStart(2, '0');
      salida.push({
        id: `ci-mapa-${z.slug}-${letra}${nn}`,
        fila: letra,
        numero: n,
        etiqueta: `${letra}-${n}`,
        x: x0 + (n - 1) * PASO_MAPA,
        y: f.y0 + r * f.dy,
        codigo: `CI-MAPA-${z.slug.toUpperCase()}-${letra}${nn}`,
        ocupado: z.salteados === true && n % 2 === 0,
        accesible: z.accesibles?.includes(`${letra}-${n}`) === true,
      });
    }
  });
  return salida;
}

/** Recinto + plano + evento publicado con mapa, ofertas por zona y un boleto por asiento (todos libres). */
async function crearEventoConMapa(organizationId: string) {
  const escenario = { x: 120, y: 0, width: 280, depth: 48, kind: 'stage' };
  const niveles = [
    { id: 'planta-baja', name: 'Planta baja', elevation: 0, zIndex: 0 },
    { id: 'balcon', name: 'Balcón', elevation: 4, zIndex: 1 },
  ];
  const secciones = ZONAS_DE_MAPA.map((z) => {
    const asientos = asientosDeZona(z);
    return {
      id: `ci-sec-${z.slug}`,
      slug: z.slug,
      name: z.nombre,
      color: z.color,
      levelId: z.nivel,
      seatPitch: PASO_MAPA,
      capacity: z.pista ? z.pista.aforo : asientos.length,
      ...(z.pista
        ? {
            shape: {
              points: [
                [z.pista.caja[0], z.pista.caja[1]],
                [z.pista.caja[2], z.pista.caja[1]],
                [z.pista.caja[2], z.pista.caja[3]],
                [z.pista.caja[0], z.pista.caja[3]],
              ],
            },
          }
        : {}),
      seats: asientos.map((a) => ({
        id: a.id,
        row: a.fila,
        label: a.etiqueta,
        x: a.x,
        y: a.y,
        ...(a.accesible
          ? { accessible: true, metadata: { accessible: true, accessibleKind: 'wheelchair' } }
          : {}),
      })),
    };
  });
  const snapshot = {
    version: 2,
    venue: { stage: escenario, levels: niveles },
    sections: secciones,
  };

  const total = ZONAS_DE_MAPA.reduce(
    (n, z) => n + (z.pista ? z.pista.aforo : asientosDeZona(z).length),
    0
  );
  const foro = await prisma.venue.create({
    data: {
      organizationId,
      name: 'Foro Central',
      slug: 'foro-central-ci',
      description: 'Recinto de prueba con mapa de asientos para las capturas.',
      address: 'Av. del Foro 45',
      city: 'Ciudad de México',
      state: 'CDMX',
      country: 'MX',
      postalCode: '06700',
      latitude: 19.4194,
      longitude: -99.1627,
      timezone: 'America/Mexico_City',
      totalCapacity: total,
      boxOfficeHours: 'Lun a sáb 10:00–19:00',
    },
  });
  const plano = await prisma.venueLayout.create({
    data: {
      venueId: foro.id,
      name: 'Foro principal',
      version: 1,
      mapData: snapshot as object,
      metadata: { stage: escenario, levels: niveles } as object,
      isActive: true,
      publishStatus: 'PUBLISHED',
      publishedAt: new Date(),
    },
  });
  for (const [orden, z] of ZONAS_DE_MAPA.entries()) {
    const seccionId = `ci-sec-${z.slug}`;
    await prisma.section.create({
      data: {
        id: seccionId,
        layoutId: plano.id,
        name: z.nombre,
        slug: z.slug,
        color: z.color,
        sortOrder: orden,
        // La pista de pie guarda su aforo y su contorno en la fila, como al guardar el mapa desde la app o el panel.
        metadata: {
          levelId: z.nivel,
          seatPitch: PASO_MAPA,
          ...(z.pista
            ? {
                capacity: z.pista.aforo,
                shape: {
                  points: [
                    [z.pista.caja[0], z.pista.caja[1]],
                    [z.pista.caja[2], z.pista.caja[1]],
                    [z.pista.caja[2], z.pista.caja[3]],
                    [z.pista.caja[0], z.pista.caja[3]],
                  ],
                },
              }
            : {}),
        } as object,
      },
    });
    const asientos = asientosDeZona(z);
    if (asientos.length > 0 && z.filas) {
      await prisma.seatRow.createMany({
        data: z.filas.letras.map((letra, r) => ({
          id: `ci-fila-${z.slug}-${letra}`,
          sectionId: seccionId,
          label: letra,
          sortOrder: r,
        })),
      });
      await prisma.seat.createMany({
        data: asientos.map((a) => ({
          id: a.id,
          sectionId: seccionId,
          rowId: `ci-fila-${z.slug}-${a.fila}`,
          label: a.etiqueta,
          x: a.x,
          y: a.y,
          accessible: a.accesible,
        })),
      });
    }
  }

  const inicia = dias(20);
  const evento = await prisma.event.create({
    data: {
      organizationId,
      venueId: foro.id,
      title: 'Gala en el Foro',
      description:
        'Una noche de gala con orquesta en vivo. Elige tu zona en el mapa del recinto y, si quieres, tus asientos.',
      slug: 'gala-en-el-foro-de-prueba',
      category: 'MUSIC',
      startsAt: inicia,
      timezone: 'America/Mexico_City',
      status: EventStatus.SCHEDULED,
      publishedAt: new Date(),
      totalCapacity: total,
      minPrice: Math.min(...ZONAS_DE_MAPA.map((z) => z.precio)),
      maxPrice: Math.max(...ZONAS_DE_MAPA.map((z) => z.precio)),
      currency: Currency.MXN,
      image: EVENT_STOCK_IMAGES.MUSIC,
      bannerImage: EVENT_STOCK_IMAGES.MUSIC,
      metadata: {
        posterAspect: '3/4',
        channels: CANALES,
        channelConfiguredAt: new Date().toISOString(),
      },
    },
  });
  await prisma.eventSeatMap.create({
    data: { eventId: evento.id, layoutId: plano.id, snapshotData: snapshot as object },
  });

  const ofertas: Record<string, { id: string; nombre: string }> = {};
  for (const z of ZONAS_DE_MAPA) {
    const asientos = asientosDeZona(z);
    const cantidad = z.pista ? z.pista.aforo : asientos.length;
    const vendidosDeEntrada = asientos.filter((a) => a.ocupado).length;
    const oferta = await prisma.offer.create({
      data: {
        eventId: evento.id,
        name: z.nombre,
        zone: z.slug,
        basePrice: z.precio,
        totalQuantity: cantidad,
        remainingQuantity: cantidad - vendidosDeEntrada,
        soldQuantity: vendidosDeEntrada,
        startDate: new Date(),
        endDate: inicia,
        isAvailable: true,
      },
    });
    ofertas[z.slug] = { id: oferta.id, nombre: z.nombre };
    if (z.pista) {
      await prisma.ticket.createMany({
        data: Array.from({ length: cantidad }, (_, i) => ({
          code: `CI-MAPA-${z.slug.toUpperCase()}-${String(i + 1).padStart(3, '0')}`,
          eventId: evento.id,
          offerId: oferta.id,
          status: TicketStatus.AVAILABLE,
          seatNumber: String(i + 1),
          row: z.slug.toUpperCase(),
          section: z.nombre,
        })),
      });
    } else {
      await prisma.ticket.createMany({
        data: asientos.map((a) => ({
          code: a.codigo,
          eventId: evento.id,
          offerId: oferta.id,
          status: a.ocupado ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
          seatId: a.id,
          seatNumber: String(a.numero),
          row: a.fila,
          section: z.nombre,
        })),
      });
    }
  }
  return { evento, ofertas };
}

/**
 * «Rodeo de Prueba»: recinto al aire libre SIN butacas numeradas. Un ruedo de tierra, dos gradas en anillo y una explanada de pie; el
 * plano dibuja un cuadrito por lugar del cupo. Recinto y medidas inventados.
 */
async function crearRodeo(organizationId: string) {
  const anillo = (r0: number, r1: number): [number, number][] => {
    const angulos = Array.from({ length: 73 }, (_, i) => 0.01 + ((Math.PI * 2 - 0.02) * i) / 72);
    const punto = (r: number, a: number): [number, number] => [
      Math.round(r * Math.cos(a)),
      Math.round(r * Math.sin(a)),
    ];
    return [
      ...angulos.map((a) => punto(r1, a)),
      ...[...angulos].reverse().map((a) => punto(r0, a)),
    ];
  };
  const zonas = [
    {
      slug: 'barrera',
      nombre: 'Barrera',
      color: '#D2741D',
      nivel: 'baja',
      precio: 900,
      cupo: 500,
      vendidos: 120,
      puntos: anillo(330, 480),
    },
    {
      slug: 'tendido',
      nombre: 'Tendido',
      color: '#6F8FE0',
      nivel: 'alta',
      precio: 450,
      cupo: 1100,
      vendidos: 300,
      puntos: anillo(500, 720),
    },
    {
      slug: 'explanada',
      nombre: 'Explanada',
      color: '#8680D2',
      nivel: 'piso',
      precio: 250,
      cupo: 400,
      vendidos: 0,
      puntos: [
        [-600, 780],
        [600, 780],
        [600, 1060],
        [-600, 1060],
      ] as [number, number][],
    },
  ];
  const stage = { x: -230, y: -230, width: 460, depth: 460, kind: 'field', surface: 'dirt' };
  const levels = [
    { id: 'piso', name: 'Piso', elevation: 0, zIndex: 0 },
    { id: 'baja', name: 'Grada baja', elevation: 30, zIndex: 1 },
    { id: 'alta', name: 'Grada alta', elevation: 90, zIndex: 2 },
  ];
  const plano = {
    version: 2,
    venue: { units: 'map', scale: 22, stage, levels, openAir: true },
    sections: zonas.map((z) => ({
      id: `ci-rodeo-${z.slug}`,
      slug: z.slug,
      name: z.nombre,
      color: z.color,
      levelId: z.nivel,
      capacity: z.cupo,
      shape: { points: z.puntos },
      seats: [],
    })),
  };
  const total = zonas.reduce((n, z) => n + z.cupo, 0);
  const recinto = await prisma.venue.create({
    data: {
      organizationId,
      name: 'Lienzo de Prueba',
      slug: 'lienzo-de-prueba-ci',
      description: 'Recinto de prueba por zonas para las capturas.',
      address: 'Camino de Prueba 300',
      city: 'Guadalajara',
      state: 'Jalisco',
      country: 'MX',
      timezone: 'America/Mexico_City',
      totalCapacity: total,
    },
  });
  const layout = await prisma.venueLayout.create({
    data: {
      venueId: recinto.id,
      name: 'Lienzo por zonas',
      version: 1,
      mapData: plano as object,
      metadata: { stage, levels } as object,
      isActive: true,
      publishStatus: 'PUBLISHED',
      publishedAt: new Date(),
    },
  });
  await prisma.section.createMany({
    data: zonas.map((z, i) => ({
      id: `ci-rodeo-${z.slug}`,
      layoutId: layout.id,
      name: z.nombre,
      slug: z.slug,
      color: z.color,
      sortOrder: i,
      metadata: { levelId: z.nivel, capacity: z.cupo, shape: { points: z.puntos } } as object,
    })),
  });
  const inicia = dias(75);
  const evento = await prisma.event.create({
    data: {
      organizationId,
      venueId: recinto.id,
      title: 'Rodeo de Prueba',
      description: 'Una tarde de rodeo en un lienzo al aire libre. Elige tu zona en el plano.',
      slug: 'rodeo-de-prueba',
      category: 'SPORTS',
      startsAt: inicia,
      timezone: 'America/Mexico_City',
      status: EventStatus.SCHEDULED,
      publishedAt: new Date(),
      totalCapacity: total,
      minPrice: Math.min(...zonas.map((z) => z.precio)),
      maxPrice: Math.max(...zonas.map((z) => z.precio)),
      currency: Currency.MXN,
      image: EVENT_STOCK_IMAGES.SPORTS,
      bannerImage: EVENT_STOCK_IMAGES.SPORTS,
      metadata: {
        posterAspect: '3/4',
        channels: CANALES,
        channelConfiguredAt: new Date().toISOString(),
      },
    },
  });
  await prisma.eventSeatMap.create({
    data: { eventId: evento.id, layoutId: layout.id, snapshotData: plano as object },
  });
  for (const z of zonas) {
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
        endDate: inicia,
        isAvailable: true,
      },
    });
    await prisma.ticket.createMany({
      data: Array.from({ length: z.cupo }, (_, i) => ({
        code: `CI-RODEO-${z.slug.toUpperCase()}-${String(i + 1).padStart(4, '0')}`,
        eventId: evento.id,
        offerId: oferta.id,
        status: i < z.vendidos ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
        seatNumber: String(i + 1),
        row: 'GENERAL',
        section: z.nombre,
      })),
    });
  }
}

async function main() {
  exigirBaseLocal();
  const clave = process.env.CI_SEED_PASSWORD;
  if (!clave || clave.length < 12) {
    throw new Error(
      'seed-ci: falta CI_SEED_PASSWORD (mínimo 12 caracteres). No hay valor por omisión.'
    );
  }
  const hash = await bcrypt.hash(clave, 10);

  await seedPermissions(prisma);

  const org = await prisma.organization.create({
    data: {
      name: 'Demo Boletera',
      slug: 'demo-boletera',
      email: `contacto@${DOMINIO}`,
      country: 'MX',
      timezone: 'America/Mexico_City',
      currency: Currency.MXN,
      type: OrgType.BOLETERA,
      verified: true,
      tenantTheme: {
        create: {
          primaryColor: '#171717',
          secondaryColor: '#737373',
          subdomain: 'demo',
          siteContent: defaultSiteContent() as object,
        },
      },
    },
  });

  const cuenta = (rol: string, nombre: string, apellido: string, role: UserRole) =>
    prisma.user.create({
      data: {
        email: `${rol}@${DOMINIO}`,
        firstName: nombre,
        lastName: apellido,
        password: hash,
        role,
        organizationId: org.id,
        emailVerified: true,
      },
    });
  const comprador = await cuenta('comprador', 'Comprador', 'de Prueba', UserRole.CUSTOMER);
  const admin = await cuenta('admin', 'Admin', 'de Prueba', UserRole.SUPER_ADMIN);
  const promotor = await cuenta('promotor', 'Promotora', 'de Prueba', UserRole.PROMOTER);
  const cajero = await cuenta('taquilla', 'Cajero', 'de Prueba', UserRole.TAQUILLA);
  const scanner = await cuenta('scanner', 'Accesos', 'de Prueba', UserRole.SCANNER);
  await cuenta('gerente', 'Gerente', 'de Prueba', UserRole.VENUE_MANAGER);
  await cuenta('finanzas', 'Finanzas', 'de Prueba', UserRole.FINANCE);
  // 10.0.2.2 es la máquina del runner vista desde el emulador de Android, donde escucha una impresora de mentira.
  await prisma.posImpresora.create({
    data: {
      organizationId: org.id,
      nombre: 'Caja 1',
      ubicacion: 'Entrada principal',
      host: '10.0.2.2',
      perfil: 'generica-80',
      predeterminada: true,
    },
  });

  const arena = await prisma.venue.create({
    data: {
      organizationId: org.id,
      name: 'Arena Ciudad',
      slug: 'arena-ciudad-ci',
      description: 'Recinto de prueba para las capturas.',
      address: 'Av. de Prueba 100',
      city: 'Ciudad de México',
      state: 'CDMX',
      country: 'MX',
      postalCode: '06600',
      latitude: 19.4326,
      longitude: -99.1332,
      timezone: 'America/Mexico_City',
      totalCapacity: 500,
      boxOfficeHours: 'Lun a sáb 10:00–19:00',
    },
  });
  const teatro = await prisma.venue.create({
    data: {
      organizationId: org.id,
      name: 'Teatro Central',
      slug: 'teatro-central-ci',
      description: 'Recinto de prueba para las capturas.',
      address: 'Calle de Prueba 20',
      city: 'Guadalajara',
      state: 'Jalisco',
      country: 'MX',
      postalCode: '44100',
      latitude: 20.6597,
      longitude: -103.3496,
      timezone: 'America/Mexico_City',
      totalCapacity: 300,
      boxOfficeHours: 'Mar a dom 11:00–18:00',
    },
  });

  const base = { organizationId: org.id };
  const general = (precio: number, cantidad = 60): Zona => ({
    slug: 'general',
    nombre: 'General',
    precio,
    cantidad,
  });
  const vip = (precio: number, cantidad = 20): Zona => ({
    slug: 'vip',
    nombre: 'VIP',
    precio,
    cantidad,
  });

  const concierto = await crearEvento({
    ...base,
    venueId: arena.id,
    slug: 'concierto-de-prueba',
    titulo: 'Concierto de Prueba 2026',
    artista: { name: 'Banda de Prueba', slug: 'banda-de-prueba', genre: 'Rock' },
    descripcion:
      'Una noche de escenario grande: luces, banda en vivo y sonido de primer nivel. Abren puertas una hora antes.',
    categoria: 'MUSIC',
    inicia: dias(28),
    imagen: EVENT_STOCK_IMAGES.MUSIC,
    zonas: [vip(1600), general(800)],
  });
  const indie = await crearEvento({
    ...base,
    venueId: arena.id,
    slug: 'noche-indie-de-prueba',
    titulo: 'Noche Indie',
    artista: { name: 'Los Ejemplos', slug: 'los-ejemplos', genre: 'Indie' },
    descripcion: 'Tres bandas emergentes en una noche íntima. Puertas 19:00, show 20:00.',
    categoria: 'MUSIC',
    inicia: dias(3),
    imagen: EVENT_STOCK_IMAGES.MUSIC_INDIE,
    zonas: [general(450, 80)],
  });
  const hoy = await crearEvento({
    ...base,
    venueId: arena.id,
    slug: 'funcion-de-hoy',
    titulo: 'Función de hoy',
    descripcion: 'Función de prueba que ocurre hoy, para ver la puerta en operación.',
    categoria: 'THEATER',
    inicia: enHoras(3),
    imagen: EVENT_STOCK_IMAGES.THEATER,
    zonas: [vip(900, 15), general(500, 45)],
  });
  const standup = await crearEvento({
    ...base,
    venueId: teatro.id,
    slug: 'stand-up-de-prueba',
    titulo: 'Stand-up en Guadalajara',
    descripcion: 'Rutina completa con invitados locales. Edad sugerida 16 años o más.',
    categoria: 'COMEDY',
    inicia: dias(5),
    imagen: EVENT_STOCK_IMAGES.COMEDY,
    zonas: [general(320, 70)],
  });
  await crearEvento({
    ...base,
    venueId: teatro.id,
    slug: 'obra-de-prueba',
    titulo: 'Obra clásica de temporada',
    descripcion: 'Montaje de temporada. Código de vestimenta semiformal.',
    categoria: 'THEATER',
    inicia: dias(12),
    imagen: EVENT_STOCK_IMAGES.THEATER,
    zonas: [vip(700), general(380)],
  });
  await crearEvento({
    ...base,
    venueId: arena.id,
    slug: 'clasico-de-prueba',
    titulo: 'Clásico de prueba',
    descripcion: 'El partido más esperado de la temporada. Boletos agotados.',
    categoria: 'SPORTS',
    inicia: dias(9),
    imagen: EVENT_STOCK_IMAGES.SPORTS,
    zonas: [general(650, 40)],
    agotado: true,
  });
  await crearEvento({
    ...base,
    venueId: arena.id,
    slug: 'festival-de-verano-de-prueba',
    titulo: 'Festival de Verano',
    descripcion: 'Dos escenarios, comida local y música todo el día.',
    categoria: 'FESTIVAL',
    inicia: dias(45, 14),
    imagen: EVENT_STOCK_IMAGES.FESTIVAL,
    zonas: [general(950, 80), vip(2400)],
  });
  // Un evento con varias fechas («Jazz en vivo» tres veces, dos recintos): la cartelera junta una tarjeta «3 fechas» y la ficha
  // trae «Elige tu fecha». La tercera va marcada como «Última fecha».
  const jazz = [
    await crearEvento({
      ...base,
      venueId: teatro.id,
      slug: 'jazz-en-vivo-de-prueba',
      titulo: 'Jazz en vivo',
      descripcion: 'Cuarteto de jazz en formato de club. Cupo limitado.',
      categoria: 'MUSIC',
      inicia: dias(16),
      imagen: EVENT_STOCK_IMAGES.JAZZ,
      zonas: [general(420, 50)],
    }),
    await crearEvento({
      ...base,
      venueId: teatro.id,
      slug: 'jazz-segunda-de-prueba',
      titulo: 'Jazz en vivo',
      descripcion: 'Cuarteto de jazz en formato de club. Cupo limitado.',
      categoria: 'MUSIC',
      inicia: dias(23),
      imagen: EVENT_STOCK_IMAGES.JAZZ,
      zonas: [general(420, 50)],
    }),
    await crearEvento({
      ...base,
      venueId: arena.id,
      slug: 'jazz-tercera-de-prueba',
      titulo: 'Jazz en vivo',
      descripcion: 'Cuarteto de jazz en formato de club. Cupo limitado.',
      categoria: 'MUSIC',
      inicia: dias(30),
      imagen: EVENT_STOCK_IMAGES.JAZZ,
      zonas: [general(480, 120)],
    }),
  ];
  const serieJazz = await prisma.eventSeries.create({
    data: {
      organizationId: org.id,
      name: 'Jazz en vivo',
      slug: 'jazz-en-vivo-de-prueba',
      kind: 'SERIES',
      status: 'ACTIVE',
      timezone: 'America/Mexico_City',
    },
  });
  for (const [orden, fecha] of jazz.entries()) {
    await prisma.event.update({
      where: { id: fecha.evento.id },
      data: {
        seriesId: serieJazz.id,
        seriesOrder: orden,
        ...(orden === jazz.length - 1
          ? { metadata: { ...(fecha.evento.metadata as object), dateMark: 'ULTIMA' } }
          : {}),
      },
    });
  }

  // Compras de la cuenta del comprador: su cartera («Boletos») sale de los boletos vendidos a su correo.
  const correoComprador = `comprador@${DOMINIO}`;
  await vender({
    publicId: 'CI-ORD-0001',
    organizationId: org.id,
    eventId: concierto.evento.id,
    ofertaId: concierto.ofertas.general.id,
    precio: 800,
    cantidad: 2,
    userId: comprador.id,
    nombre: 'Comprador de Prueba',
    correo: correoComprador,
    canal: SalesChannel.WEB,
    hace: 4,
  });
  await vender({
    publicId: 'CI-ORD-0002',
    organizationId: org.id,
    eventId: indie.evento.id,
    ofertaId: indie.ofertas.general.id,
    precio: 450,
    cantidad: 1,
    userId: comprador.id,
    nombre: 'Comprador de Prueba',
    correo: correoComprador,
    canal: SalesChannel.WEB,
    hace: 2,
  });

  // Movimiento del negocio (admin, promotor, taquilla): nombres y correos genéricos.
  const clientes = [
    ['Andrea Muestra', 'andrea'],
    ['Bruno Muestra', 'bruno'],
    ['Carla Muestra', 'carla'],
    ['Diego Muestra', 'diego'],
    ['Elena Muestra', 'elena'],
    ['María Fernanda de los Ángeles Muestra Hernández-Ejemplo', 'mariafernanda'],
  ] as const;
  const ventas: Array<{
    e: { evento: { id: string }; ofertas: Record<string, { id: string }> };
    zona: string;
    precio: number;
    n: number;
    canal: SalesChannel;
    hace: number;
    hora?: number;
    cobro?: PaymentMethod;
    /** Tipo de comprador de la partida (alimenta «Por tipo de comprador» del promotor). */
    tipo?: { nombre: string; nota: string };
  }> = [
    { e: concierto, zona: 'vip', precio: 1600, n: 2, canal: SalesChannel.WEB, hace: 9 },
    { e: concierto, zona: 'general', precio: 800, n: 3, canal: SalesChannel.WEB, hace: 6 },
    {
      e: indie,
      zona: 'general',
      precio: 450,
      n: 2,
      canal: SalesChannel.TAQUILLA,
      hace: 3,
      cobro: PaymentMethod.CASH,
    },
    { e: standup, zona: 'general', precio: 320, n: 4, canal: SalesChannel.WEB, hace: 2 },
    {
      e: concierto,
      zona: 'general',
      precio: 800,
      n: 1,
      canal: SalesChannel.TAQUILLA,
      hace: 1,
      cobro: PaymentMethod.CARD,
    },
    { e: hoy, zona: 'general', precio: 500, n: 3, canal: SalesChannel.WEB, hace: 0, hora: 9 },
    {
      e: hoy,
      zona: 'vip',
      precio: 900,
      n: 2,
      canal: SalesChannel.TAQUILLA,
      hace: 0,
      hora: 10,
      cobro: PaymentMethod.CASH,
    },
    { e: hoy, zona: 'general', precio: 500, n: 2, canal: SalesChannel.WEB, hace: 0, hora: 11 },
    { e: indie, zona: 'general', precio: 450, n: 2, canal: SalesChannel.WEB, hace: 0, hora: 8 },
    {
      e: concierto,
      zona: 'vip',
      precio: 1600,
      n: 1,
      canal: SalesChannel.WEB,
      hace: 12,
      tipo: { nombre: 'Adulto mayor', nota: 'Pedir credencial INAPAM vigente' },
    },
    {
      e: standup,
      zona: 'general',
      precio: 320,
      n: 2,
      canal: SalesChannel.TAQUILLA,
      hace: 5,
      cobro: PaymentMethod.CASH,
    },
    {
      e: indie,
      zona: 'general',
      precio: 450,
      n: 3,
      canal: SalesChannel.WEB,
      hace: 7,
      tipo: { nombre: 'Niño', nota: 'Menor de 12 años: entra con un adulto' },
    },
  ];
  const boletosDeHoy: string[] = [];
  let i = 0;
  for (const v of ventas) {
    const [nombre, alias] = clientes[i % clientes.length];
    const r = await vender({
      publicId: `CI-ORD-${String(i + 3).padStart(4, '0')}`,
      organizationId: org.id,
      eventId: v.e.evento.id,
      ofertaId: v.e.ofertas[v.zona].id,
      precio: v.precio,
      cantidad: v.n,
      userId: v.canal === SalesChannel.TAQUILLA ? cajero.id : admin.id,
      nombre,
      correo: `${alias}@${DOMINIO}`,
      canal: v.canal,
      hace: v.hace,
      hora: v.hora,
      cobro: v.cobro,
      tipo: v.tipo,
    });
    if (v.e === hoy) boletosDeHoy.push(...r.boletos);
    i++;
  }

  // Puerta en operación: unos boletos de la función de hoy ya entraron.
  if (boletosDeHoy.length >= 3) {
    await prisma.ticket.updateMany({
      where: { id: { in: boletosDeHoy.slice(0, 3) } },
      data: { status: TicketStatus.USED, usedAt: enHoras(-0.2), checkedInAt: enHoras(-0.2) },
    });
  }

  // Evento con mapa de asientos (el comprador ve el plano del recinto) y sus ventas: platea con asientos vendidos y
  // apartados, VIP con dos vendidos, balcón AGOTADO y pista libre. Los demás eventos no tienen mapa.
  const mapa = await crearEventoConMapa(org.id);
  const ventasDelMapa: Array<{
    zona: string;
    n: number;
    nombre: string;
    alias: string;
    canal: SalesChannel;
    hace: number;
    cobro?: PaymentMethod;
  }> = [
    {
      zona: 'platea',
      n: 2,
      nombre: 'Renata Pruebas',
      alias: 'renata.pruebas',
      canal: SalesChannel.TAQUILLA,
      hace: 1,
      cobro: PaymentMethod.CASH,
    },
    {
      zona: 'platea',
      n: 4,
      nombre: 'Hugo Pruebas',
      alias: 'hugo.pruebas',
      canal: SalesChannel.WEB,
      hace: 1,
    },
    {
      zona: 'vip',
      n: 2,
      nombre: 'Iván Pruebas',
      alias: 'ivan.pruebas',
      canal: SalesChannel.WEB,
      hace: 2,
    },
    // Tres grupos se llevan el balcón completo (16 + 16 + 16 = 48): la zona queda agotada.
    {
      zona: 'balcon',
      n: 16,
      nombre: 'Grupo Muestra Uno',
      alias: 'grupo1',
      canal: SalesChannel.WEB,
      hace: 6,
    },
    {
      zona: 'balcon',
      n: 16,
      nombre: 'Grupo Muestra Dos',
      alias: 'grupo2',
      canal: SalesChannel.WEB,
      hace: 5,
    },
    {
      zona: 'balcon',
      n: 16,
      nombre: 'Grupo Muestra Tres',
      alias: 'grupo3',
      canal: SalesChannel.WEB,
      hace: 4,
    },
  ];
  let n = i + 3;
  for (const v of ventasDelMapa) {
    const zona = ZONAS_DE_MAPA.find((z) => z.slug === v.zona);
    if (!zona) throw new Error(`Zona de mapa desconocida: ${v.zona}`);
    await vender({
      publicId: `CI-ORD-${String(n++).padStart(4, '0')}`,
      organizationId: org.id,
      eventId: mapa.evento.id,
      ofertaId: mapa.ofertas[v.zona].id,
      precio: zona.precio,
      cantidad: v.n,
      userId: v.canal === SalesChannel.TAQUILLA ? cajero.id : admin.id,
      nombre: v.nombre,
      correo: `${v.alias}@${DOMINIO}`,
      canal: v.canal,
      hace: v.hace,
      cobro: v.cobro,
    });
  }
  // El balcón queda con 0 disponibles pero la oferta SIGUE `isAvailable` (como en producción: el API no la apaga al
  // agotarse, y la ficha pública solo manda ofertas disponibles). Así la app lo pinta «Agotada».
  // Dos asientos de la platea apartados por alguien que está pagando (el mapa los pinta como «apartado»).
  const apartados = await prisma.ticket.findMany({
    where: { offerId: mapa.ofertas.platea.id, status: TicketStatus.AVAILABLE, row: 'C' },
    orderBy: { code: 'asc' },
    take: 2,
    select: { id: true },
  });
  await prisma.ticket.updateMany({
    where: { id: { in: apartados.map((t) => t.id) } },
    data: { status: TicketStatus.HELD },
  });
  await prisma.offer.update({
    where: { id: mapa.ofertas.platea.id },
    data: {
      holdQuantity: { increment: apartados.length },
      remainingQuantity: { decrement: apartados.length },
    },
  });

  // Gente de la puerta y de «Entregar» en la función de hoy: todos con el apellido «Pruebas», así una sola búsqueda
  // («pruebas») los trae. Uno ya entró, uno trae nota de la puerta (credencial) y uno ya se entregó en taquilla.
  const gentePuerta: Array<{
    zona: string;
    precio: number;
    nombre: string;
    alias: string;
    n: number;
    hora: number;
    tipo?: { nombre: string; nota: string };
  }> = [
    {
      zona: 'general',
      precio: 500,
      nombre: 'Valentina Pruebas',
      alias: 'valentina.pruebas',
      n: 2,
      hora: 12,
    },
    {
      zona: 'vip',
      precio: 900,
      nombre: 'Mauricio Pruebas',
      alias: 'mauricio.pruebas',
      n: 1,
      hora: 13,
    },
    {
      zona: 'general',
      precio: 500,
      nombre: 'Sofía Pruebas',
      alias: 'sofia.pruebas',
      n: 1,
      hora: 14,
      tipo: { nombre: 'Adulto mayor', nota: 'Pedir credencial INAPAM vigente' },
    },
    {
      zona: 'general',
      precio: 500,
      nombre: 'Tomás Pruebas',
      alias: 'tomas.pruebas',
      n: 1,
      hora: 15,
    },
  ];
  const ordenesPuerta: Record<string, { ordenId: string; boletos: string[] }> = {};
  for (const g of gentePuerta) {
    const r = await vender({
      publicId: `CI-ORD-${String(n++).padStart(4, '0')}`,
      organizationId: org.id,
      eventId: hoy.evento.id,
      ofertaId: hoy.ofertas[g.zona].id,
      precio: g.precio,
      cantidad: g.n,
      userId: admin.id,
      nombre: g.nombre,
      correo: `${g.alias}@${DOMINIO}`,
      canal: SalesChannel.WEB,
      hace: 0,
      hora: g.hora,
      tipo: g.tipo,
    });
    ordenesPuerta[g.alias] = { ordenId: r.orden.id, boletos: r.boletos };
  }
  // Mauricio ya pasó por la puerta (el boleto sale «ya entró»).
  await prisma.ticket.updateMany({
    where: { id: { in: ordenesPuerta['mauricio.pruebas'].boletos } },
    data: { status: TicketStatus.USED, usedAt: enHoras(-0.1), checkedInAt: enHoras(-0.1) },
  });
  // La orden de Tomás ya se entregó en la taquilla («Entregada»): así «Entregar» enseña los dos estados.
  await prisma.order.update({
    where: { id: ordenesPuerta['tomas.pruebas'].ordenId },
    data: { posOps: { pickedUpAt: enHoras(-0.5).toISOString(), pickedUpBy: cajero.id } },
  });

  // El promotor ve tres eventos suyos (acceso de «promoter/events»): la función de hoy (con puerta en marcha), el
  // concierto y la noche indie. `skipDuplicates` deja el bloque repetible sin romper lo ya sembrado.
  await prisma.eventPromoterAccess.createMany({
    data: [hoy, concierto, indie].map((e) => ({
      eventId: e.evento.id,
      userId: promotor.id,
      createdById: admin.id,
    })),
    skipDuplicates: true,
  });

  // «Puerta por día» del promotor: lecturas válidas de hoy (cuatro entradas y una salida de la función de hoy). Solo si
  // todavía no hay lecturas de ese evento. Datos falsos: la cuenta `scanner` de prueba firma las lecturas.
  const lecturasDeHoy = await prisma.ticketScan.count({
    where: { ticket: { eventId: hoy.evento.id } },
  });
  if (lecturasDeHoy === 0) {
    const yaEntraron = [...boletosDeHoy.slice(0, 3), ...ordenesPuerta['mauricio.pruebas'].boletos];
    await prisma.ticketScan.createMany({
      data: yaEntraron.map((ticketId, i) => ({
        ticketId,
        scannedBy: scanner.id,
        channel: SalesChannel.MOBILE,
        success: true,
        scannedAt: enHoras(-0.3 + i * 0.05),
      })),
    });
    // Una persona salió a la calle (lectura de salida) y es la que aún no vuelve a entrar.
    await prisma.ticketScan.create({
      data: {
        ticketId: yaEntraron[0],
        scannedBy: scanner.id,
        channel: SalesChannel.MOBILE,
        success: true,
        reason: 'EXIT',
        scannedAt: enHoras(-0.05),
      },
    });
  }

  // Abonos de temporada (pantalla «Abonos de temporada» del comprador): uno a la venta con cupo, otro agotado y, en
  // «Mis abonos», uno ya pagado por el comprador de prueba. Todo con `upsert` o comprobación previa.
  const abonoEnVenta = await prisma.seasonPass.upsert({
    where: { organizationId_slug: { organizationId: org.id, slug: 'abono-arena-ciudad-ci' } },
    update: {},
    create: {
      organizationId: org.id,
      venueId: arena.id,
      name: 'Abono Temporada Arena Ciudad',
      slug: 'abono-arena-ciudad-ci',
      description:
        'Tres funciones de la temporada en Arena Ciudad, con tu lugar fijo y entrada preferente.',
      seasonLabel: '2026-2027',
      startsAt: dias(3),
      endsAt: dias(120),
      price: 3200,
      currency: Currency.MXN,
      maxQuantity: 200,
      soldQuantity: 1,
      benefits: ['Lugar fijo en cada función', 'Entrada preferente', 'Cambio de fecha sin costo'],
      active: true,
    },
  });
  await prisma.seasonPass.upsert({
    where: { organizationId_slug: { organizationId: org.id, slug: 'abono-teatro-central-ci' } },
    update: {},
    create: {
      organizationId: org.id,
      venueId: teatro.id,
      name: 'Abono Teatro Central',
      slug: 'abono-teatro-central-ci',
      description: 'La temporada completa de teatro y comedia. Cupo agotado.',
      seasonLabel: '2026-2027',
      startsAt: dias(5),
      endsAt: dias(150),
      price: 1900,
      currency: Currency.MXN,
      maxQuantity: 40,
      soldQuantity: 40,
      benefits: ['Butaca fija', 'Preventa de funciones extra'],
      active: true,
    },
  });
  await prisma.seasonPassEvent.createMany({
    data: [hoy, concierto, indie].map((e) => ({
      seasonPassId: abonoEnVenta.id,
      eventId: e.evento.id,
    })),
    skipDuplicates: true,
  });
  const abonoYaPagado = await prisma.seasonPassPurchase.findFirst({
    where: { seasonPassId: abonoEnVenta.id, userId: comprador.id },
    select: { id: true },
  });
  if (!abonoYaPagado) {
    await prisma.seasonPassPurchase.create({
      data: {
        seasonPassId: abonoEnVenta.id,
        userId: comprador.id,
        buyerEmail: correoComprador,
        buyerName: 'Comprador de Prueba',
        quantity: 1,
        totalAmount: 3200,
        status: 'COMPLETED',
        createdAt: haceDias(2),
      },
    });
  }

  // Membresía del comprador: un plan al año y uno al mes a la venta, y uno de temporada sin cupo.
  const planes = [
    {
      slug: 'black-anual-ci',
      name: 'Black',
      price: 1499,
      billingPeriod: 'ANNUAL',
      maxMembers: null,
    },
    {
      slug: 'black-mensual-ci',
      name: 'Black mensual',
      price: 149,
      billingPeriod: 'MONTHLY',
      maxMembers: null,
    },
    {
      slug: 'black-temporada-ci',
      name: 'Black temporada',
      price: 999,
      billingPeriod: 'SEASON',
      maxMembers: 0,
    },
  ] as const;
  for (const plan of planes) {
    const yaEsta = await prisma.membershipPlan.findUnique({
      where: { organizationId_slug: { organizationId: org.id, slug: plan.slug } },
      select: { id: true },
    });
    if (yaEsta) continue;
    await prisma.membershipPlan.create({
      data: {
        ...plan,
        organizationId: org.id,
        tier: 'BLACK',
        description: 'Entra antes, entra más rápido y paga menos en cada evento.',
        benefits: {
          create: [
            {
              name: 'Preventa',
              type: 'PREVENTA',
              description: 'Compras 24 horas antes que el público',
            },
            { name: 'Fila rápida', type: 'ACCESO', description: 'En los recintos que participan' },
            {
              name: '10 % de descuento',
              type: 'DESCUENTO',
              description: 'En boletos del mes',
              redemptionLimit: 4,
            },
          ].map((b) => ({ ...b, organizationId: org.id })),
        },
      },
    });
  }

  // Aviso de la lista de espera («Se liberó un lugar para ti», liga `boletera://espera/<token>`). El token es un texto de
  // prueba fijo y solo existe en esta base desechable: la prueba de interfaz lo abre desde `capturas-ios.sh`, que antes
  // renueva el plazo con `api-ci.sh rearmar-espera` para que el reloj no llegue vencido. La oferta es la VIP del concierto.
  await prisma.waitlistEntry.upsert({
    where: { eventId_email: { eventId: concierto.evento.id, email: `espera.pruebas@${DOMINIO}` } },
    update: {},
    create: {
      eventId: concierto.evento.id,
      email: `espera.pruebas@${DOMINIO}`,
      firstName: 'Lorena',
      lastName: 'Pruebas',
      quantity: 2,
      offerId: concierto.ofertas.vip.id,
      status: 'NOTIFIED',
      notifiedAt: new Date(),
      claimToken: 'ci-espera-prueba-0001',
      claimExpiresAt: enHoras(4),
      facePrice: 1600,
    },
  });
  // Un segundo aviso, ya vencido (pantalla «Tu tiempo terminó», liga `boletera://espera/ci-espera-vencida-0002`): mismo evento y
  // otro correo de prueba, para que la captura de Android lo vea sin esperar a que se acabe el reloj del primero.
  await prisma.waitlistEntry.upsert({
    where: { eventId_email: { eventId: concierto.evento.id, email: `espera.vencida@${DOMINIO}` } },
    update: {},
    create: {
      eventId: concierto.evento.id,
      email: `espera.vencida@${DOMINIO}`,
      firstName: 'Mateo',
      lastName: 'Pruebas',
      quantity: 1,
      offerId: concierto.ofertas.vip.id,
      status: 'NOTIFIED',
      notifiedAt: enHoras(-3),
      claimToken: 'ci-espera-vencida-0002',
      claimExpiresAt: enHoras(-2),
      facePrice: 1600,
    },
  });

  // Cajas («Cajas» de Más): dos turnos abiertos, dos cortes ya cerrados y dos ventas sin red por revisar. Van con cajeros y mostradores
  // propios para no estorbar al turno que abre la cuenta `taquilla` en su recorrido.
  const cajas: Array<
    [terminal: string, rol: string, nombre: string, apellido: string, horas: number, fondo: number]
  > = [
    ['Taquilla norte', 'caja.norte', 'Luis', 'Cervantes', 6.5, 1500],
    ['Taquilla sur', 'caja.sur', 'Mariana', 'Ortega', 3, 1000],
  ];
  for (const [n, [terminal, rol, nombre, apellido, horas, fondo]] of cajas.entries()) {
    const quien = await cuenta(rol, nombre, apellido, UserRole.TAQUILLA);
    const mostrador = await prisma.posTerminal.create({
      data: { organizationId: org.id, name: terminal, locationName: terminal, status: 'READY' },
    });
    await prisma.posCashierSession.create({
      data: {
        terminalId: mostrador.id,
        cashierId: quien.id,
        status: 'ACTIVE',
        startedAt: enHoras(-horas),
        metadata: { openingCash: fondo, transactionCount: 0 },
      },
    });
    await vender({
      publicId: `CI-CAJA-${n + 1}`,
      organizationId: org.id,
      eventId: indie.evento.id,
      ofertaId: indie.ofertas.general.id,
      precio: 450,
      cantidad: n + 1,
      userId: quien.id,
      nombre: 'Venta en taquilla',
      correo: `mostrador@${DOMINIO}`,
      canal: SalesChannel.TAQUILLA,
      hace: 0,
      cobro: PaymentMethod.CASH,
    });
    await prisma.order.update({
      where: { publicId: `CI-CAJA-${n + 1}` },
      data: { cashierId: quien.id, createdAt: enHoras(-1), completedAt: enHoras(-1) },
    });
    // El corte del día anterior: el del norte cuadró y al del sur le faltaron 50 pesos.
    const cerrada = await prisma.posCashierSession.create({
      data: {
        terminalId: mostrador.id,
        cashierId: quien.id,
        status: 'CLOSED',
        startedAt: enHoras(-32),
        endedAt: enHoras(-24 + n),
        metadata: {
          openingCash: fondo,
          totalTransactions: 12,
          totalRevenue: 7650,
          byMethod: { CASH: 3150, CARD: 4500 },
          cashSales: 3150,
          cardSales: 4500,
          compCount: 0,
          dropsTotal: 2000,
          expectedCash: fondo + 1150,
          closingCashCounted: fondo + 1150 - n * 50,
          variance: n === 0 ? 0 : -50,
        },
      },
    });
    if (n === 0) {
      await prisma.auditEvent.create({
        data: {
          organizationId: org.id,
          userId: quien.id,
          action: 'POS_SHIFT_CLOSED_WITH_PENDING',
          entityType: 'PosCashierSession',
          entityId: cerrada.id,
          metadata: {
            caja: terminal,
            motivo: 'Se fue el internet al cerrar',
            ventas: [
              {
                clientSaleId: 'ci-sin-red-1',
                total: 900,
                forma: 'CASH',
                creada: enHoras(-25).toISOString(),
                detalle: '2 boletos, General',
                razon: 'Los lugares ya estaban vendidos',
              },
              {
                clientSaleId: 'ci-sin-red-2',
                total: 450,
                forma: 'CARD',
                creada: enHoras(-25).toISOString(),
                detalle: '1 boleto, General',
              },
            ],
          },
        },
      });
    }
  }

  // La cuenta real arrastra cientos de eventos ya terminados: con ocho de prueba, una lista que se traba con 500 parecía rápida.
  const giras = [
    ['Noche de Boleros de Prueba', 'MUSIC'],
    ['Final Regional de Prueba', 'SPORTS'],
    ['Comedia de Prueba', 'COMEDY'],
    ['Obra de Temporada de Prueba', 'THEATER'],
  ] as const;
  await prisma.event.createMany({
    data: Array.from({ length: 240 }, (_, i) => {
      const [titulo, categoria] = giras[i % giras.length];
      const imagen = EVENT_STOCK_IMAGES[categoria];
      return {
        organizationId: org.id,
        venueId: i % 2 ? teatro.id : arena.id,
        title: `${titulo} ${i + 1}`,
        slug: `pasado-ci-${i + 1}`,
        category: categoria,
        startsAt: haceDias(20 + i * 3, 20),
        timezone: 'America/Mexico_City',
        status: EventStatus.COMPLETED,
        publishedAt: haceDias(60 + i * 3),
        totalCapacity: 200,
        minPrice: 200,
        maxPrice: 900,
        currency: Currency.MXN,
        image: imagen,
        bannerImage: imagen,
      };
    }),
    skipDuplicates: true,
  });

  // «Pagos» del panel y de las apps: uno por pagar, uno en proceso y uno pagado a organizadores, y dos boletos revendidos (uno por
  // depositar y uno ya depositado). Los boletos salen del evento agotado: son vendidos y no son de ninguna cuenta de prueba.
  await prisma.promoterPayout.createMany({
    data: (
      [
        ['PENDING', 14, 7, 18_400, null],
        ['PROCESSING', 21, 14, 9_600, 'SPEI-PRUEBA-0021'],
        ['COMPLETED', 28, 21, 12_300, 'SPEI-PRUEBA-0014'],
      ] as const
    ).map(([status, desde, hasta, bruto, referenceId]) => ({
      organizationId: org.id,
      periodStart: haceDias(desde),
      periodEnd: haceDias(hasta),
      grossRevenue: bruto,
      commission: bruto * 0.15,
      netAmount: bruto * 0.85,
      status,
      referenceId,
      createdAt: haceDias(hasta - 1),
      processedAt: status === 'COMPLETED' ? haceDias(hasta - 3) : null,
    })),
  });
  const revendidos = await prisma.ticket.findMany({
    where: { event: { slug: 'clasico-de-prueba' }, status: TicketStatus.SOLD },
    orderBy: { code: 'asc' },
    take: 2,
    select: { id: true },
  });
  for (const [i, boleto] of revendidos.entries()) {
    const pagado = i === 1;
    await prisma.resaleListing.create({
      data: {
        ticketId: boleto.id,
        sellerId: `ci-vendedor-${i + 1}`,
        sellerName: 'Vendedor de Prueba',
        askingPrice: 700,
        fee: 70,
        status: 'SOLD',
        soldAt: haceDias(2 + i),
        checkouts: {
          create: {
            publicId: `CI-REV-${i + 1}`,
            organizationId: org.id,
            buyerId: `ci-comprador-reventa-${i + 1}`,
            buyerEmail: `reventa.${i + 1}@${DOMINIO}`,
            buyerName: 'Comprador de Prueba',
            status: OrderStatus.COMPLETED,
            amount: 770,
            fee: 70,
            sellerPayout: 700,
            payoutStatus: pagado ? 'PAID' : 'PENDING',
            sellerClabe: '000000000000000000',
            payoutReference: pagado ? 'SPEI-PRUEBA-0002' : null,
            payoutPaidAt: pagado ? haceDias(1) : null,
            expiresAt: haceDias(2 + i),
            completedAt: haceDias(2 + i),
          },
        },
      },
    });
  }

  // «Mensajes» del panel y de la app: dos conversaciones que la promotora abrió, una con respuesta y una nota interna del equipo.
  const sala = await prisma.eventRoom.create({
    data: { eventId: hoy.evento.id, organizationId: org.id, createdById: promotor.id },
  });
  await prisma.roomMember.create({
    data: { roomId: sala.id, userId: promotor.id, circle: 'CLIENTE' },
  });
  for (const hilo of [
    {
      title: '¿A qué hora abrimos puertas?',
      topic: 'PREGUNTA',
      priority: 'URGENTE',
      mensajes: [
        [
          'CLIENTE',
          'Hola, ¿a qué hora abrimos puertas el sábado? Me preguntan los proveedores.',
          false,
        ],
        [
          'DIRECCION',
          'Dos horas antes del partido. Hoy te confirmo la puerta de proveedores.',
          false,
        ],
        ['DIRECCION', 'Falta que el recinto confirme la puerta 3.', true],
        ['CLIENTE', 'Gracias. ¿Ya tienes la puerta de proveedores?', false],
      ],
    },
    {
      title: 'Más lugares para prensa',
      topic: 'ACCESO',
      priority: 'NORMAL',
      mensajes: [['CLIENTE', '¿Podemos apartar 10 lugares más para prensa?', false]],
    },
  ] as const) {
    await prisma.roomThread.create({
      data: {
        roomId: sala.id,
        createdById: promotor.id,
        creatorCircle: 'CLIENTE',
        title: hilo.title,
        topic: hilo.topic,
        priority: hilo.priority,
        circles: ['CLIENTE', 'CUENTA'],
        lastAuthorCircle: 'CLIENTE',
        messages: {
          create: hilo.mensajes.map(([circulo, body, internal], i) => ({
            authorId: circulo === 'CLIENTE' ? promotor.id : admin.id,
            authorCircle: circulo,
            body,
            internal,
            createdAt: new Date(Date.now() - (hilo.mensajes.length - i) * 9 * 60_000),
          })),
        },
      },
    });
  }

  const eventos = await prisma.event.count();
  const ordenes = await prisma.order.count();
  const boletos = await prisma.ticket.count({ where: { status: TicketStatus.SOLD } });
  const conMapa = await prisma.eventSeatMap.count();
  const asientos = await prisma.seat.count();
  await crearRodeo(org.id);

  console.log(
    `seed-ci listo: ${eventos} eventos (${conMapa} con mapa, ${asientos} asientos), ${ordenes} órdenes, ${boletos} boletos vendidos.`
  );
}

main()
  .catch((err) => {
    console.error('seed-ci falló:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
