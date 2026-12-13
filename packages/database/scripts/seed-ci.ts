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
 *   - Dos recintos, ocho eventos publicados (uno hoy, uno agotado) con zonas, boletos y fotos de stock.
 *   - Órdenes completadas (web y taquilla) con boletos vendidos: la cartera del comprador, las listas y métricas del
 *     admin, la búsqueda de la puerta y la entrega en taquilla tienen datos.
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
  PaymentMethod,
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

const dias = (n: number, hora = 20) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hora, 0, 0, 0);
  return d;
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
      },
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
};

/** Una orden completada con sus boletos vendidos a nombre del comprador (así los ve su cartera). */
async function vender(c: Compra) {
  const creada = c.hora === undefined ? haceDias(c.hace) : haceDias(c.hace, c.hora);
  const subtotal = c.precio * c.cantidad;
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
      items: {
        create: [
          {
            offerId: c.ofertaId,
            quantity: c.cantidad,
            unitPrice: c.precio,
            unitFees: 0,
            subtotal,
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
  await cuenta('scanner', 'Accesos', 'de Prueba', UserRole.SCANNER);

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
  });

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
    { e: concierto, zona: 'vip', precio: 1600, n: 1, canal: SalesChannel.WEB, hace: 12 },
    {
      e: standup,
      zona: 'general',
      precio: 320,
      n: 2,
      canal: SalesChannel.TAQUILLA,
      hace: 5,
      cobro: PaymentMethod.CASH,
    },
    { e: indie, zona: 'general', precio: 450, n: 3, canal: SalesChannel.WEB, hace: 7 },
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

  // El promotor ve dos eventos suyos (acceso de «promoter/events»).
  for (const e of [concierto, indie]) {
    await prisma.eventPromoterAccess.create({
      data: { eventId: e.evento.id, userId: promotor.id, createdById: admin.id },
    });
  }

  const eventos = await prisma.event.count();
  const ordenes = await prisma.order.count();
  const boletos = await prisma.ticket.count({ where: { status: TicketStatus.SOLD } });
  console.log(
    `seed-ci listo: ${eventos} eventos, ${ordenes} órdenes, ${boletos} boletos vendidos.`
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
