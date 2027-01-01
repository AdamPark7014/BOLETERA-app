/**
 * Datos de PRUEBA para las pruebas táctiles (`.github/workflows/tactil.yml`): una base DESECHABLE, nunca producción.
 *
 * No trae credenciales: la cuenta del panel sale de TACTIL_EMAIL y TACTIL_PASSWORD, que el job inventa al correr. Se
 * niega a trabajar si DATABASE_URL no apunta a esta máquina. Todo lleva «prueba táctil» en el nombre, salvo lo que la
 * tienda usa como llave para su ficha con vista 3D (nombre del recinto y principio del slug, ver `recintos.ts`).
 *
 * Crea: una organización, el usuario SUPER_ADMIN, una caja (`caja.` + TACTIL_EMAIL, rol TAQUILLA), otra con un turno que
 * quedó abierto hace tres días (`turno-viejo.` + TACTIL_EMAIL), tres recintos con el mismo plano (3 zonas, 200 butacas),
 * dos eventos con plano (el principal trae arte para la portada), una gira con dos fechas sobre el tercero (la usa la
 * tienda «en grande») y diez eventos sin plano para que las listas sean largas.
 *
 * Uso (desde packages/database, con las migraciones aplicadas):
 *   DATABASE_URL=… TACTIL_EMAIL=… TACTIL_PASSWORD=… ART_DIR=… node --import tsx ../../scripts/ci/tactil/fixture.ts
 */
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const raiz = resolve(dirname(process.argv[1]!), '../../..');
// Las dependencias viven en cada paquete, no en la raíz del monorepo.
const deBase = createRequire(join(raiz, 'packages/database/package.json'));
const deApi = createRequire(join(raiz, 'apps/api/package.json'));
const { PrismaClient } = deBase('@prisma/client') as typeof import('@prisma/client');
const bcrypt = deBase('bcrypt') as typeof import('bcrypt');

function exigir(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) throw new Error(`fixture táctil: falta ${nombre} (no hay valor por omisión).`);
  return v;
}

function exigirBaseLocal(): void {
  let host = '';
  try {
    host = new URL(process.env.DATABASE_URL ?? '').hostname;
  } catch {
    /* url inválida: se rechaza abajo */
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(
      `fixture táctil: DATABASE_URL apunta a "${host || '(vacío)'}", no a esta máquina.`
    );
  }
}

const ZONA_HORARIA = 'America/Mexico_City';
const PASO = 22;
const CENTRO = 260;
const ESCENARIO = { x: 120, y: 0, width: 280, depth: 48, kind: 'stage' };
const NIVELES = [
  { id: 'planta-baja', name: 'Planta baja', elevation: 0, zIndex: 0 },
  { id: 'balcon', name: 'Balcón', elevation: 4, zIndex: 1 },
];
// 36 + 96 + 68 = 200 butacas.
const ZONAS = [
  {
    slug: 'vip',
    nombre: 'VIP',
    color: '#C9A227',
    nivel: 'planta-baja',
    precio: 1200,
    filas: 'ABC',
    porFila: 12,
    y0: 100,
  },
  {
    slug: 'platea',
    nombre: 'Platea',
    color: '#3B82F6',
    nivel: 'planta-baja',
    precio: 800,
    filas: 'ABCDEF',
    porFila: 16,
    y0: 200,
  },
  {
    slug: 'balcon',
    nombre: 'Balcón',
    color: '#10B981',
    nivel: 'balcon',
    precio: 450,
    filas: 'ABCD',
    porFila: 17,
    y0: 400,
  },
];
const TOTAL = ZONAS.reduce((n, z) => n + z.filas.length * z.porFila, 0);

/** Las ocho de la noche (México, UTC−6) dentro de `dias` días. */
function enDias(dias: number): Date {
  const hoy = new Date(Date.now() - 6 * 3_600_000);
  return new Date(
    Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate() + dias, 26, 0, 0, 0)
  );
}

const butacas = (z: (typeof ZONAS)[number]) =>
  [...z.filas].flatMap((fila, r) =>
    Array.from({ length: z.porFila }, (_, i) => ({
      fila,
      numero: i + 1,
      clave: `${fila}${String(i + 1).padStart(2, '0')}`,
      etiqueta: `${fila}-${i + 1}`,
      x: CENTRO - ((z.porFila - 1) * PASO) / 2 + i * PASO,
      y: z.y0 + r * 26,
    }))
  );

/** Las siete variantes del arte. El foco del teléfono va muy arriba: es la cara que el buscador no debe tapar. */
const VARIANTES = [
  { nombre: 'icon', razon: '1:1', ancho: 512, alto: 512, focoY: 0.5 },
  { nombre: 'card', razon: '4:5', ancho: 800, alto: 1000, focoY: 0.2 },
  { nombre: 'poster', razon: '3:4', ancho: 1200, alto: 1600, focoY: 0.2 },
  { nombre: 'phone', razon: '9:19.5', ancho: 780, alto: 1690, focoY: 0.07 },
  { nombre: 'tablet', razon: '3:4', ancho: 1536, alto: 2048, focoY: 0.2 },
  { nombre: 'web', razon: '16:9', ancho: 3200, alto: 1800, focoY: 0.3 },
  { nombre: 'banner', razon: '21:9', ancho: 2100, alto: 900, focoY: 0.35 },
];

/** Imágenes dibujadas (una «cara» en el punto focal), con el mismo contrato `artwork` que guarda el API. */
async function crearArte(artDir: string) {
  const sharp = deApi('sharp') as (input: Buffer) => {
    jpeg: (o: { quality: number }) => { toFile: (ruta: string) => Promise<unknown> };
  };
  const id = 'tactilprueba-arte1';
  await mkdir(join(artDir, id), { recursive: true });
  const variantes: Record<string, unknown> = {};
  for (const v of VARIANTES) {
    const radio = Math.round(Math.min(v.ancho, v.alto) * 0.07);
    const cx = v.ancho / 2;
    const cy = Math.round(v.alto * v.focoY);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${v.ancho}" height="${v.alto}">
<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2a55"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>
<rect width="${v.ancho}" height="${v.alto}" fill="url(#f)"/>
<ellipse cx="${cx}" cy="${cy + radio * 3}" rx="${radio * 2.4}" ry="${radio * 2}" fill="#7a5c99"/>
<circle cx="${cx}" cy="${cy}" r="${radio}" fill="#f2c9a0"/>
<circle cx="${cx - radio / 3}" cy="${cy}" r="${radio / 9}" fill="#222"/>
<circle cx="${cx + radio / 3}" cy="${cy}" r="${radio / 9}" fill="#222"/>
</svg>`;
    const archivo = `${v.nombre}-clean`;
    await sharp(Buffer.from(svg))
      .jpeg({ quality: 82 })
      .toFile(join(artDir, id, `${archivo}.jpg`));
    variantes[v.nombre] = {
      ratio: v.razon,
      mode: 'recorte',
      clean: {
        name: archivo,
        width: v.ancho,
        height: v.alto,
        focal: { x: 0.5, y: v.focoY },
        jpg: `/media/art/${id}/${archivo}.jpg`,
        webp: `/media/art/${id}/${archivo}.webp`,
        avif: `/media/art/${id}/${archivo}.avif`,
        widths: [390, 480, 780, 1280, 1920, 2560].filter((w) => w < v.ancho),
      },
    };
  }
  return {
    version: 1,
    id,
    updatedAt: new Date().toISOString(),
    source: {
      kind: 'promotor',
      label: 'Imagen dibujada para pruebas',
      confidence: 'subida',
      permission: 'propia',
      attributionRequired: false,
      credit: '',
      width: 2100,
      height: 2048,
      at: new Date().toISOString(),
    },
    focal: { x: 0.5, y: 0.07, face: null, subject: null, by: 'centro' },
    palette: {
      dominant: '#3a2a55',
      accent: '#a68a6b',
      hue: 38,
      dark: '#0b0b0d',
      light: '#f5f1e8',
      text: '#ffffff',
      colors: ['#3a2a55', '#a68a6b'],
    },
    analysis: {
      subject: 'persona',
      people: 1,
      hasText: false,
      textBox: null,
      freeZone: 'bottom',
      icon: 'ticket',
      eventKind: 'concert',
      usable: true,
      by: 'reglas',
    },
    variants: variantes,
    urlTemplate: '/media/art/{id}/{name}.{ext}?w={w}',
  };
}

async function main() {
  exigirBaseLocal();
  const correo = exigir('TACTIL_EMAIL').toLowerCase();
  const clave = exigir('TACTIL_PASSWORD');
  if (clave.length < 12) throw new Error('fixture táctil: TACTIL_PASSWORD de 12 caracteres o más.');
  const artDir = resolve(exigir('ART_DIR'));

  const prisma = new PrismaClient();
  try {
    // El API, en localhost, atiende a `demo-boletera` o, si no existe, a la primera organización: esta.
    const org = await prisma.organization.create({
      data: {
        name: 'Organización de prueba táctil',
        slug: 'prueba-tactil',
        email: 'contacto@prueba-tactil.invalid',
        country: 'MX',
        timezone: ZONA_HORARIA,
        currency: 'MXN',
        type: 'BOLETERA',
        verified: true,
        tenantTheme: {
          create: {
            primaryColor: '#171717',
            secondaryColor: '#737373',
            subdomain: 'prueba-tactil',
          },
        },
      },
    });

    await prisma.user.create({
      data: {
        email: correo,
        firstName: 'Cuenta',
        lastName: 'de prueba táctil',
        password: await bcrypt.hash(clave, 10),
        role: 'SUPER_ADMIN',
        organizationId: org.id,
        emailVerified: true,
      },
    });
    // La caja de las pruebas del plano de apartados: suelta solo lo suyo.
    await prisma.user.create({
      data: {
        email: `caja.${correo}`,
        firstName: 'Caja',
        lastName: 'de prueba táctil',
        password: await bcrypt.hash(clave, 10),
        role: 'TAQUILLA',
        organizationId: org.id,
        emailVerified: true,
      },
    });

    // Caja aparte con un turno que quedó abierto hace tres días: la cabecera debe avisarlo sin encimarse. Se siembra
    // porque el API abre todo turno con la fecha de hoy, y en cuenta propia para que ninguna otra prueba la cambie.
    const cajaAtrasada = await prisma.user.create({
      data: {
        email: `turno-viejo.${correo}`,
        firstName: 'Caja',
        lastName: 'con turno atrasado',
        password: await bcrypt.hash(clave, 10),
        role: 'TAQUILLA',
        organizationId: org.id,
        emailVerified: true,
      },
    });
    // El mostrador que la taquilla elige al entrar (`ensurePosSession`): el turno sembrado tiene que colgar de él.
    const mostrador = await prisma.posTerminal.create({
      data: {
        organizationId: org.id,
        name: 'Caja 1',
        locationName: 'Mostrador principal',
        status: 'READY',
      },
    });
    const hace3dias = new Date(Date.now() - 3 * 86_400_000);
    const turno = await prisma.posCashierSession.create({
      data: {
        terminalId: mostrador.id,
        cashierId: cajaAtrasada.id,
        status: 'ACTIVE',
        startedAt: hace3dias,
        metadata: { openingCash: 500, transactionCount: 0 },
      },
    });
    await prisma.cashierShift.create({
      data: {
        userId: cajaAtrasada.id,
        organizationId: org.id,
        openedAt: hace3dias,
        openingCash: 500,
        metadata: { posSessionId: turno.id, terminalId: mostrador.id },
      },
    });

    const crearRecinto = (name: string, slug: string, totalCapacity: number) =>
      prisma.venue.create({
        data: {
          organizationId: org.id,
          name,
          slug,
          description: 'Recinto de prueba táctil.',
          address: 'Calle de Prueba 100',
          city: 'Ciudad de México',
          state: 'CDMX',
          country: 'MX',
          timezone: ZONA_HORARIA,
          totalCapacity,
        },
      });

    const datosDeEvento = (o: {
      venueId: string;
      slug: string;
      title: string;
      dias: number;
      capacidad: number;
      precios: number[];
    }) => ({
      organizationId: org.id,
      venueId: o.venueId,
      slug: o.slug,
      title: o.title,
      description:
        'Evento de prueba táctil. No se vende: solo sirve para las pruebas automáticas del teléfono.',
      category: 'MUSIC' as const,
      startsAt: enDias(o.dias),
      timezone: ZONA_HORARIA,
      status: 'SCHEDULED' as const,
      publishedAt: new Date(),
      totalCapacity: o.capacidad,
      minPrice: Math.min(...o.precios),
      maxPrice: Math.max(...o.precios),
      currency: 'MXN' as const,
      metadata: {
        channels: {
          web: { enabled: true, allocation: 70 },
          mobile: { enabled: true, allocation: 10 },
          taquilla: { enabled: true, allocation: 20 },
          promoter: { enabled: false, allocation: 0 },
        },
        channelConfiguredAt: new Date().toISOString(),
      },
    });

    const crearOferta = (
      eventId: string,
      z: { slug: string; nombre: string; precio: number },
      cantidad: number,
      termina: Date
    ) =>
      prisma.offer.create({
        data: {
          eventId,
          name: z.nombre,
          zone: z.slug,
          basePrice: z.precio,
          totalQuantity: cantidad,
          remainingQuantity: cantidad,
          soldQuantity: 0,
          startDate: new Date(),
          endDate: termina,
          isAvailable: true,
        },
      });

    /** Recinto con su plano publicado: secciones, filas y butacas. */
    async function crearPlano(o: { clave: string; recinto: string; recintoSlug: string }) {
      const recinto = await crearRecinto(o.recinto, o.recintoSlug, TOTAL);
      const id = `tactil-${o.clave}`;
      const snapshot = {
        version: 2,
        venue: { stage: ESCENARIO, levels: NIVELES },
        sections: ZONAS.map((z) => ({
          id: `${id}-sec-${z.slug}`,
          slug: z.slug,
          name: z.nombre,
          color: z.color,
          levelId: z.nivel,
          seatPitch: PASO,
          capacity: z.filas.length * z.porFila,
          seats: butacas(z).map((b) => ({
            id: `${id}-${z.slug}-${b.clave}`,
            row: b.fila,
            label: b.etiqueta,
            x: b.x,
            y: b.y,
          })),
        })),
      };
      const plano = await prisma.venueLayout.create({
        data: {
          venueId: recinto.id,
          name: 'Plano de prueba táctil',
          version: 1,
          mapData: snapshot,
          metadata: { stage: ESCENARIO, levels: NIVELES },
          isActive: true,
          publishStatus: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
      for (const [orden, z] of ZONAS.entries()) {
        const sectionId = `${id}-sec-${z.slug}`;
        await prisma.section.create({
          data: {
            id: sectionId,
            layoutId: plano.id,
            name: z.nombre,
            slug: z.slug,
            color: z.color,
            sortOrder: orden,
            metadata: { levelId: z.nivel, seatPitch: PASO },
          },
        });
        await prisma.seatRow.createMany({
          data: [...z.filas].map((fila, r) => ({
            id: `${id}-fila-${z.slug}-${fila}`,
            sectionId,
            label: fila,
            sortOrder: r,
          })),
        });
        await prisma.seat.createMany({
          data: butacas(z).map((b) => ({
            id: `${id}-${z.slug}-${b.clave}`,
            sectionId,
            rowId: `${id}-fila-${z.slug}-${b.fila}`,
            label: b.etiqueta,
            x: b.x,
            y: b.y,
          })),
        });
      }

      return { recintoId: recinto.id, planoId: plano.id, id, snapshot };
    }

    type Funcion = {
      clave: string;
      slug: string;
      titulo: string;
      dias: number;
      artwork?: object;
      serie?: { seriesId: string; seriesOrder: number };
    };

    /** Evento sobre un plano ya creado: ofertas por zona y un boleto libre por butaca. */
    async function crearFuncion(p: Awaited<ReturnType<typeof crearPlano>>, o: Funcion) {
      const datos = datosDeEvento({
        venueId: p.recintoId,
        slug: o.slug,
        title: o.titulo,
        dias: o.dias,
        capacidad: TOTAL,
        precios: ZONAS.map((z) => z.precio),
      });
      const evento = await prisma.event.create({
        data: { ...datos, artwork: o.artwork, ...o.serie },
      });
      await prisma.eventSeatMap.create({
        data: { eventId: evento.id, layoutId: p.planoId, snapshotData: p.snapshot },
      });
      for (const z of ZONAS) {
        const oferta = await crearOferta(evento.id, z, z.filas.length * z.porFila, datos.startsAt);
        await prisma.ticket.createMany({
          data: butacas(z).map((b) => ({
            code: `TACTIL-${o.clave}-${z.slug}-${b.clave}`.toUpperCase(),
            eventId: evento.id,
            offerId: oferta.id,
            status: 'AVAILABLE' as const,
            seatId: `${p.id}-${z.slug}-${b.clave}`,
            seatNumber: String(b.numero),
            row: b.fila,
            section: z.nombre,
          })),
        });
      }
    }

    async function crearEventoConPlano(
      o: Funcion & { recinto: string; recintoSlug: string }
    ): Promise<void> {
      await crearFuncion(await crearPlano(o), o);
    }

    const arte = await crearArte(artDir);
    // El primero en fecha: es el de la portada de la tienda y el «próximo» del inicio del panel.
    await crearEventoConPlano({
      clave: 'uno',
      recinto: 'Foro de prueba táctil',
      recintoSlug: 'foro-de-prueba-tactil',
      slug: 'evento-de-prueba-tactil',
      titulo: 'Evento de prueba táctil',
      dias: 30,
      artwork: arte,
    });
    // La tienda reconoce este nombre de recinto y este principio de slug y muestra la ficha con vista 3D armada.
    await crearEventoConPlano({
      clave: 'render',
      recinto: 'Auditorio Metropolitano',
      recintoSlug: 'recinto-3d-de-prueba-tactil',
      slug: 'daniel-boaventura-funcion-de-prueba',
      titulo: 'Evento de prueba táctil (vista 3D)',
      dias: 40,
    });

    // Una gira con dos fechas: en la tienda «en grande» se cambia de fecha antes de elegir asiento. Va después de todos
    // los demás en el calendario para no mover la portada de siempre ni el «próximo» del panel.
    const teatro = await crearPlano({
      clave: 'gira',
      recinto: 'Teatro de prueba táctil',
      recintoSlug: 'teatro-de-prueba-tactil',
    });
    const gira = await prisma.eventSeries.create({
      data: {
        organizationId: org.id,
        venueId: teatro.recintoId,
        name: 'Gira de prueba táctil',
        slug: 'gira-de-prueba-tactil',
        status: 'ACTIVE',
      },
    });
    for (const [i, dias] of [60, 61].entries()) {
      await crearFuncion(teatro, {
        clave: `gira${i + 1}`,
        slug: `gira-de-prueba-tactil-${i + 1}`,
        titulo: 'Gira de prueba táctil',
        dias,
        artwork: arte,
        serie: { seriesId: gira.id, seriesOrder: i + 1 },
      });
    }

    // Sin plano: hacen que la lista de eventos del panel sea más alta que el teléfono.
    const salon = await crearRecinto('Salón de prueba táctil', 'salon-de-prueba-tactil', 100);
    const general = { slug: 'general', nombre: 'General', precio: 300 };
    for (let n = 2; n <= 11; n++) {
      const datos = datosDeEvento({
        venueId: salon.id,
        slug: `evento-de-prueba-tactil-${n}`,
        title: `Evento de prueba táctil ${n}`,
        dias: 40 + n,
        capacidad: 20,
        precios: [general.precio],
      });
      const evento = await prisma.event.create({ data: datos });
      const oferta = await crearOferta(evento.id, general, 20, datos.startsAt);
      await prisma.ticket.createMany({
        data: Array.from({ length: 20 }, (_, i) => ({
          code: `TACTIL-GENERAL-${n}-${i + 1}`,
          eventId: evento.id,
          offerId: oferta.id,
          status: 'AVAILABLE' as const,
          seatNumber: String(i + 1),
          row: 'GENERAL',
          section: general.nombre,
        })),
      });
    }

    // Compras de la web pagadas y sin entregar, para la pantalla «Entregar» de la caja nueva. Van en la función con vista
    // 3D, que esa corrida no vende, y solo si se piden: a las demás pruebas les ocuparían butacas.
    if (process.env.TACTIL_COMPRAS === '1') {
      const evento = await prisma.event.findFirstOrThrow({
        where: { slug: 'daniel-boaventura-funcion-de-prueba' },
      });
      const comprador = await prisma.user.findFirstOrThrow({ where: { email: correo } });
      const platea = ZONAS[1]!;
      const oferta = await prisma.offer.findFirstOrThrow({
        where: { eventId: evento.id, zone: platea.slug },
      });
      for (let n = 1; n <= 12; n++) {
        const cuantos = (n % 3) + 1;
        const fila = platea.filas[(n - 1) % platea.filas.length]!;
        const desde = n <= platea.filas.length ? 1 : 9;
        const total = platea.precio * cuantos;
        const orden = await prisma.order.create({
          data: {
            publicId: `ORD-TACTIL-${String(n).padStart(2, '0')}`,
            organizationId: org.id,
            eventId: evento.id,
            userId: comprador.id,
            status: 'COMPLETED',
            channel: n % 2 ? 'WEB' : 'MOBILE',
            buyerEmail: `compra-${n}@example.com`,
            buyerName: `Persona de prueba ${n}`,
            subtotal: total,
            fees: 0,
            taxAmount: 0,
            totalAmount: total,
            commissionAmount: 0,
            expiresAt: new Date(Date.now() + 3_600_000),
            completedAt: new Date(),
            items: {
              create: {
                offerId: oferta.id,
                quantity: cuantos,
                unitPrice: platea.precio,
                unitFees: 0,
                subtotal: total,
              },
            },
          },
          include: { items: true },
        });
        const dados = await prisma.ticket.updateMany({
          where: {
            eventId: evento.id,
            section: platea.nombre,
            row: fila,
            seatNumber: { in: Array.from({ length: cuantos }, (_, i) => String(desde + i)) },
            status: 'AVAILABLE',
          },
          data: { status: 'SOLD', orderItemId: orden.items[0]!.id },
        });
        if (dados.count !== cuantos) throw new Error(`fixture táctil: compra ${n} sin butacas.`);
      }
    }

    console.log(`fixture táctil: listo (${TOTAL} butacas por plano).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
