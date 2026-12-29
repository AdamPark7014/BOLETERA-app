import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  type Currency,
  type RefundReason,
  type SalesChannel,
} from '@prisma/client';
import { InventoryService } from '../inventory/inventory.service';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { escapeLike } from '../../common/email-match';
import {
  apartadosPagando,
  asientoPagando,
  bloquearApartados,
  puedeSoltarEste,
} from '../../common/seat-paying';
import {
  Injectable,
  Logger,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../common/audit.service';
import { mexicoBound, mexicoDayStart } from '../../common/mexico-time';
import { SOLD_ORDERS, SOLD_ORDER_STATUS_SQL, soldAtWhere } from '../../common/sales';
import {
  assembleSalesDaily,
  resolveSalesDailyWindow,
  type SalesDailyDbRow,
  type SalesDailyQuery,
} from '../../common/sales-by-day';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import { paymentSplit } from '../../common/payment-parts';
import {
  claveDeCaja,
  cuentaDe,
  leerVentas,
  marcarCobrosSinAsiento,
} from '../../common/venta-de-caja';
import { cuentaDeVenta } from '../../common/dinero-de-venta';
import { devolucionDe } from '../../common/devolucion';
import { cobrosDuplicadosPendientes } from '../../common/cobros-duplicados';
import { cerrarCobroExterno, cobrosExternosPorDevolver } from '../../common/cobros-externos';
import { NotificationService } from '../notification/notification.service';
import {
  PaymentService,
  SETTLEMENT_TOLERANCE,
  type PasoCobroDuplicado,
} from '../payment/payment.service';
import { REAL_EVENT, REAL_ORDER_SQL } from '../../common/sample-event';

/** Subdominios que nunca puede tomar una organización (son de la plataforma). */
const RESERVED_SUBDOMAINS = new Set([
  'www',
  'admin',
  'api',
  'app',
  'apps',
  'taquilla',
  'boletos',
  'tienda',
  'panel',
  'portero',
  'acceso',
  'puerta',
  'auth',
  'login',
  'cuenta',
  'cuentas',
  'mail',
  'correo',
  'smtp',
  'static',
  'cdn',
  'assets',
  'media',
  'docs',
  'status',
  'monitor',
  'soporte',
  'ayuda',
  'help',
  'blog',
  'pagos',
  'pago',
  'checkout',
  'staging',
  'dev',
  'test',
  'demo',
  'ia',
  'blackticket',
  'black-ticket',
  'root',
  'administrador',
  'superadmin',
  'webhook',
  'webhooks',
]);

/** Ventana por omisión de la búsqueda por nombre (no tiene índice). */
const VENTANA_NOMBRE_MS = 90 * 24 * 60 * 60 * 1000;
/** Tope de órdenes «por devolver» que se suman en el aviso: la cuenta sale aparte y siempre es la completa. */
const TANDA_POR_DEVOLVER = 500;

/** Vocales con acento, diéresis y eñe, y su letra sin marca (misma longitud, para `translate`). */
const ACCENTED = 'áàâäãéèêëíìîïóòôöõúùûüñç';
const UNACCENTED = 'aaaaaeeeeiiiiooooouuuunc';

/** «García Núñez» → «garcia nunez». */
export function foldAccents(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Filtros del buscador de órdenes del panel de soporte. */
export interface AdminOrderListParams {
  /** Folio (`publicId`), id interno, correo del comprador o nombre. */
  search?: string;
  status?: OrderStatus;
  /** Canal de venta (WEB, TAQUILLA, MOBILE…). */
  channel?: SalesChannel;
  eventId?: string;
  /** Solo órdenes con al menos una partida de esta oferta (zona). */
  offerId?: string;
  /** ISO 8601. Acota `createdAt`; es lo que hace eficiente la búsqueda por nombre. */
  from?: string;
  to?: string;
  /** `id` de la última orden de la página anterior. */
  cursor?: string;
  limit?: number;
}

/** El detalle de ventas de los eventos importados (`metadata.historial`) no viaja en la lista. */
function withoutHistory(metadata: Prisma.JsonValue): Prisma.JsonValue {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return metadata;
  const { historial: _historial, ...rest } = metadata;
  return rest;
}

@Injectable()
export class AdminService {
  private logger = new Logger(AdminService.name);

  constructor(
    private prisma: PrismaService,
    private payments: PaymentService,
    private notifications: NotificationService,
    private audit: AuditService,
    private inventory: InventoryService
  ) {}

  // ==================== ADMIN DASHBOARD ====================

  async dashboard(orgId: string) {
    // «Hoy» es el día de México (el servidor corre en UTC) y la venta cae el día de su pago (`common/sales.ts`).
    const today = mexicoDayStart(new Date());
    const soldToday = soldAtWhere({ gte: today });

    const [ordersToday, activeEvents, activeHolds, dailyRevenue, fraudFlags, totalUsers] =
      await Promise.all([
        this.prisma.order.count({
          where: { organizationId: orgId, ...soldToday, status: SOLD_ORDERS, event: REAL_EVENT },
        }),
        this.prisma.event.count({ where: { organizationId: orgId, status: 'SCHEDULED' } }),
        this.prisma.ticket.count({
          where: { event: { organizationId: orgId, esMuestra: false }, status: 'HELD' },
        }),
        this.prisma.order.aggregate({
          where: { organizationId: orgId, status: SOLD_ORDERS, ...soldToday, event: REAL_EVENT },
          _sum: { totalAmount: true },
        }),
        this.prisma.fraudFlag.count({
          where: { order: { organizationId: orgId }, status: 'FLAGGED' },
        }),
        this.prisma.user.count(),
      ]);

    const channelBreakdown = await this.prisma.order.groupBy({
      by: ['channel'],
      where: { organizationId: orgId, status: SOLD_ORDERS, ...soldToday, event: REAL_EVENT },
      _sum: { totalAmount: true },
      _count: true,
    });

    let taquillaTerminals = 0;
    try {
      taquillaTerminals = await this.prisma.posTerminal.count({
        where: { organizationId: orgId },
      });
    } catch {
      taquillaTerminals = 0;
    }

    return {
      ordersToday,
      activeEvents,
      activeHolds,
      revenueToday: Number(dailyRevenue._sum.totalAmount ?? 0),
      fraudFlags,
      totalUsers,
      taquillaTerminals,
      channelBreakdown: channelBreakdown.map((c) => ({
        channel: c.channel,
        orders: c._count,
        revenue: Number(c._sum.totalAmount ?? 0),
      })),
      timestamp: new Date(),
    };
  }

  async platformOverview(orgId: string) {
    const [dashboard, events, venues, salesByChannel, recentOrders] = await Promise.all([
      this.dashboard(orgId),
      this.prisma.event.count({ where: { organizationId: orgId } }),
      this.prisma.venue.count({ where: { organizationId: orgId } }),
      this.salesReport(orgId),
      this.prisma.order.findMany({
        where: { organizationId: orgId, event: REAL_EVENT },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          publicId: true,
          status: true,
          channel: true,
          totalAmount: true,
          currency: true,
          createdAt: true,
          event: { select: { title: true } },
          payment: { select: { currency: true } },
          refunds: {
            where: { status: 'COMPLETED' },
            select: {
              amount: true,
              status: true,
              processedAt: true,
              requestedAt: true,
              processedBy: true,
              requestedBy: true,
            },
          },
        },
      }),
    ]);

    return {
      ...dashboard,
      totalEvents: events,
      totalVenues: venues,
      salesByChannel,
      recentOrders: recentOrders.map((o) => ({
        publicId: o.publicId,
        status: o.status,
        channel: o.channel,
        totalAmount: String(o.totalAmount),
        eventTitle: o.event.title,
        createdAt: o.createdAt,
        devolucion: devolucionDe(o, { conQuien: true }),
      })),
    };
  }

  // ==================== EVENT MANAGEMENT ====================

  async listEvents(orgId: string) {
    const events = await this.prisma.event.findMany({
      where: { organizationId: orgId },
      orderBy: { startsAt: 'desc' },
      include: {
        venue: true,
        offers: { select: { soldQuantity: true } },
        _count: { select: { orders: true } },
      },
    });
    // `soldQuantity` = boletos vendidos: el contador de ventas de las ofertas (sube al completar la orden y baja al
    // reembolsar). Es la misma cifra que el ritmo de venta del tablero; la lista leía `_count.tickets`, que aquí
    // nunca se pedía, y pintaba «0 de N» en todos los eventos.
    return events.map(({ offers, ...event }) => ({
      ...event,
      metadata: withoutHistory(event.metadata),
      soldQuantity: offers.reduce((sum, offer) => sum + Math.max(0, offer.soldQuantity), 0),
    }));
  }

  async listVenues(orgId: string) {
    return await this.prisma.venue.findMany({
      where: { organizationId: orgId },
      include: {
        // Sin `mapData`: con todos los recintos, la lista pesaba decenas de MB y nadie lee el mapa aquí.
        layouts: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            version: true,
            publishStatus: true,
            updatedAt: true,
            _count: { select: { sections: true } },
          },
        },
        blackouts: { orderBy: { startsAt: 'asc' } },
        _count: { select: { events: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Alta de un recinto (20-12-2026: no había ruta y la web y las apps respondían 404). Mismo
   * contrato que `PATCH admin/venues/:id`; nombre, dirección, ciudad, estado y aforo son
   * obligatorios; país y zona horaria toman México por omisión. El mapa se arma después con
   * `venues/:id/layout`.
   */
  async createVenue(orgId: string, body: VenueWrite, actorId?: string) {
    if (!orgId) {
      throw new BadRequestException('Elige la organización del recinto (?organizationId=).');
    }
    const name = requiredText(body?.name, 'Nombre del recinto');
    const slugBase = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 60);
    const venue = await this.prisma.venue.create({
      data: {
        organizationId: orgId,
        name,
        slug: `${slugBase || 'recinto'}-${Date.now().toString(36)}`,
        address: requiredText(body?.address, 'Dirección'),
        city: requiredText(body?.city, 'Ciudad del recinto'),
        state: requiredText(body?.state, 'Estado del recinto'),
        country:
          body?.country === undefined ? 'MX' : requiredText(body.country, 'País del recinto'),
        timezone:
          body?.timezone === undefined
            ? 'America/Mexico_City'
            : requiredText(body.timezone, 'Zona horaria del recinto'),
        totalCapacity: requiredInt(body?.totalCapacity, 'Aforo total', 0),
      },
      select: { id: true },
    });
    await this.audit.log({
      action: 'VENUE_CREATED',
      entityType: 'Venue',
      entityId: venue.id,
      organizationId: orgId,
      userId: actorId,
    });
    // Lo opcional (contacto, coordenadas, butacas, blackouts) pasa por las mismas validaciones.
    const {
      name: _n,
      address: _a,
      city: _c,
      state: _s,
      country: _p,
      timezone: _t,
      totalCapacity: _cap,
      ...rest
    } = body;
    if (Object.keys(rest).length === 0) {
      return this.prisma.venue.findFirst({
        where: { id: venue.id },
        include: { blackouts: { orderBy: { startsAt: 'asc' } } },
      });
    }
    try {
      return await this.updateVenue(orgId, venue.id, rest, actorId);
    } catch (error) {
      // Un dato opcional inválido no deja un recinto a medias.
      await this.prisma.venue.delete({ where: { id: venue.id } }).catch(() => undefined);
      throw error;
    }
  }

  /** Identidad de la sala y sus blackouts. El slug queda como se creó. */
  async updateVenue(orgId: string, venueId: string, body: VenueWrite, actorId?: string) {
    const venue = await this.prisma.venue.findFirst({
      where: { id: venueId, organizationId: orgId },
      select: { id: true },
    });
    if (!venue) throw new NotFoundException('Recinto no encontrado');

    const data: Prisma.VenueUpdateInput = {};
    if (body.name !== undefined) data.name = requiredText(body.name, 'Nombre del recinto');
    if (body.description !== undefined)
      data.description = optionalText(body.description, 'Descripción del recinto');
    if (body.address !== undefined) data.address = requiredText(body.address, 'Dirección');
    if (body.city !== undefined) data.city = requiredText(body.city, 'Ciudad del recinto');
    if (body.state !== undefined) data.state = requiredText(body.state, 'Estado del recinto');
    if (body.country !== undefined) data.country = requiredText(body.country, 'País del recinto');
    if (body.postalCode !== undefined)
      data.postalCode = optionalText(body.postalCode, 'Código postal del recinto');
    if (body.latitude !== undefined)
      data.latitude = optionalCoord(body.latitude, 'Latitud', -90, 90);
    if (body.longitude !== undefined)
      data.longitude = optionalCoord(body.longitude, 'Longitud', -180, 180);
    if (body.timezone !== undefined)
      data.timezone = requiredText(body.timezone, 'Zona horaria del recinto');
    if (body.totalCapacity !== undefined)
      data.totalCapacity = requiredInt(body.totalCapacity, 'Aforo total', 0);
    if (body.accessibilitySeats !== undefined) {
      data.accessibilitySeats = requiredInt(body.accessibilitySeats, 'Butacas accesibles', 0);
    }
    if (body.premiumSeats !== undefined)
      data.premiumSeats = requiredInt(body.premiumSeats, 'Butacas premium', 0);
    if (body.generalSeats !== undefined)
      data.generalSeats = requiredInt(body.generalSeats, 'Butacas generales', 0);
    if (body.phone !== undefined) data.phone = optionalText(body.phone, 'Teléfono del recinto');
    if (body.email !== undefined) data.email = optionalEmail(body.email);
    if (body.website !== undefined) data.website = optionalText(body.website, 'Sitio del recinto');
    if (body.image !== undefined) data.image = optionalText(body.image, 'Imagen del recinto');
    if (body.boxOfficeHours !== undefined) {
      const hours = optionalText(body.boxOfficeHours, 'Horario de taquilla');
      if (hours && hours.length > 160) {
        throw new BadRequestException('El horario de taquilla cabe en 160 caracteres');
      }
      data.boxOfficeHours = hours;
    }

    const blackouts = body.blackouts === undefined ? undefined : readBlackouts(body.blackouts);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) {
        await tx.venue.update({ where: { id: venueId }, data });
      }
      if (blackouts) {
        for (const blackout of blackouts) {
          if (blackout.id) {
            const owned = await tx.venueBlackout.findFirst({
              where: { id: blackout.id, venueId },
              select: { id: true },
            });
            if (!owned) throw new NotFoundException('Blackout no encontrado');
            await tx.venueBlackout.update({
              where: { id: blackout.id },
              data: {
                reason: blackout.reason,
                startsAt: blackout.startsAt,
                endsAt: blackout.endsAt,
                blocking: blackout.blocking,
              },
            });
          } else {
            await tx.venueBlackout.create({
              data: {
                venueId,
                reason: blackout.reason,
                startsAt: blackout.startsAt,
                endsAt: blackout.endsAt,
                blocking: blackout.blocking,
                createdBy: actorId,
              },
            });
          }
        }
      }
      return tx.venue.findFirst({
        where: { id: venueId },
        include: { blackouts: { orderBy: { startsAt: 'asc' } } },
      });
    });

    await this.audit.log({
      action: 'VENUE_UPDATED',
      entityType: 'Venue',
      entityId: venueId,
      organizationId: orgId,
      userId: actorId,
    });

    return updated;
  }

  async getTheme(orgId: string) {
    const theme = (await this.prisma.tenantTheme.findUnique({
      where: { organizationId: orgId },
    })) ?? {
      primaryColor: '#171717',
      subdomain: 'demo',
    };
    return theme;
  }

  async getSiteContent(orgId: string) {
    const theme = await this.prisma.tenantTheme.findUnique({
      where: { organizationId: orgId },
      select: { siteContent: true },
    });
    const { mergeSiteContent } = await import('@boletera/shared');
    return mergeSiteContent(theme?.siteContent);
  }

  async updateSiteContent(orgId: string, siteContent: unknown) {
    const { normalizeWhatsapp, parseSiteContent } = await import('@boletera/shared');
    const rawWhatsapp =
      siteContent && typeof siteContent === 'object'
        ? (siteContent as { supportWhatsapp?: unknown }).supportWhatsapp
        : undefined;
    // Sin esto, un número mal escrito se descartaba en silencio y el admin creía haberlo guardado.
    if (
      typeof rawWhatsapp === 'string' &&
      rawWhatsapp.trim() !== '' &&
      !normalizeWhatsapp(rawWhatsapp)
    ) {
      throw new BadRequestException(
        'El WhatsApp de atención no parece un teléfono: escribe 10 dígitos o el número con lada de país'
      );
    }
    const parsed = parseSiteContent(siteContent);
    if (!parsed) {
      throw new BadRequestException(
        'siteContent inválido: se requiere al menos una diapositiva del hero con url, label y alt'
      );
    }
    return await this.prisma.tenantTheme.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, siteContent: parsed as object },
      update: { siteContent: parsed as object },
    });
  }

  async updateTheme(
    orgId: string,
    data: { primaryColor?: string; logoUrl?: string; subdomain?: string }
  ) {
    // Auditoría 19-12-2026: el cuerpo iba crudo al upsert. Un ADMIN podía fijarse un
    // `customDomain` o un subdominio como `admin`/`api` y quedarse con esa tienda
    // (el tenant se resuelve por el tema antes que por el slug). Solo pasan tres campos
    // validados; el dominio propio lo configura Black Ticket.
    const raw = (data ?? {}) as Record<string, unknown>;
    const clean: { primaryColor?: string; logoUrl?: string | null; subdomain?: string | null } = {};
    if (raw.primaryColor !== undefined) {
      const color = typeof raw.primaryColor === 'string' ? raw.primaryColor.trim() : '';
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
        throw new BadRequestException('El color va como #RRGGBB.');
      }
      clean.primaryColor = color;
    }
    if (raw.logoUrl !== undefined) {
      const logo = typeof raw.logoUrl === 'string' ? raw.logoUrl.trim() : '';
      if (logo === '') clean.logoUrl = null;
      else if (
        logo.length <= 1000 &&
        (/^https:\/\/[^\s"'<>]+$/.test(logo) || /^\/[^/\s"'<>][^\s"'<>]*$/.test(logo))
      ) {
        clean.logoUrl = logo;
      } else {
        throw new BadRequestException('El logo va como enlace https.');
      }
    }
    if (raw.subdomain !== undefined) {
      const sub = typeof raw.subdomain === 'string' ? raw.subdomain.trim().toLowerCase() : '';
      if (sub === '') clean.subdomain = null;
      else if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(sub) || RESERVED_SUBDOMAINS.has(sub)) {
        throw new BadRequestException('Ese subdominio no está disponible.');
      } else {
        clean.subdomain = sub;
      }
    }
    try {
      return await this.prisma.tenantTheme.upsert({
        where: { organizationId: orgId },
        create: { organizationId: orgId, ...clean },
        update: clean,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ese subdominio ya lo usa otra organización.');
      }
      throw error;
    }
  }

  // ==================== ORDER MANAGEMENT ====================

  /**
   * Buscador de órdenes de soporte.
   *
   * Antes era un `take: 50` fijo sin filtros: no había forma de encontrar una
   * orden de hace un mes. Ahora acepta búsqueda, filtros y paginación por
   * cursor.
   *
   * DISEÑADO CONTRA LOS ÍNDICES QUE HAY (el esquema está congelado). `Order`
   * tiene `@@index` sobre `organizationId`, `status`, `createdAt`, `publicId`,
   * `buyerEmail` y `eventId`. Por eso:
   *  - folio y correo se buscan por IGUALDAD (o prefijo), nunca con `contains`;
   *  - el nombre del comprador SÍ necesita `contains` y no tiene índice: esa
   *    búsqueda se acota siempre a una ventana temporal (90 días por defecto)
   *    para que el escaneo lo delimite `@@index([createdAt])` y no la tabla
   *    entera. Se avisa en `warnings` para que la interfaz lo diga.
   *  - un texto sin «@» se busca como folio, como principio de correo Y como
   *    nombre a la vez (OR): "demo", "demo gar", "ORD-1234" y "maria" funcionan.
   */
  /**
   * «Por devolver»: cobros sin boleto que siguen esperando que alguien devuelva el dinero. Cuánto se debe lo dice
   * `common/dinero-de-venta.ts`, igual que en la caja: órdenes por devolver (o deshechas con su cobro) y ventas de caja
   * cerradas o sin orden. Las que no cobraron o ya se devolvieron enteras no cuentan. También reventa, abonos y
   * membresías cobrados sin entregar (`common/cobros-externos.ts`).
   */
  async porDevolver(orgId: string) {
    const where = {
      organizationId: orgId,
      OR: [
        { status: OrderStatus.PENDING_REFUND },
        // Deshechas o fallidas, solo las de caja cobradas desde esta versión: las demás no se reabren solas.
        {
          status: { in: [OrderStatus.CANCELLED, OrderStatus.FAILED] },
          payment: { isNot: null },
          posOps: { path: ['cobroDeCaja'], equals: true },
        },
      ],
    };
    // En centavos y por moneda: pesos y dólares no se suman.
    const centavos = new Map<Currency, number>();
    let count = 0;
    let desde: Date | null = null;
    // `null` = se debe y nadie sabe cuánto: se cuenta sin sumar.
    const anotar = (moneda: Currency, debe: number | null, entro: Date) => {
      if (debe === 0) return;
      count += 1;
      if (debe != null) centavos.set(moneda, (centavos.get(moneda) ?? 0) + debe);
      if (!desde || entro < desde) desde = entro;
    };
    // Las ventas ya contadas por su orden: su fila no se vuelve a contar.
    const contadas = new Set<string>();
    // Por tandas hasta la última y con cursor por id: nada se salta ni se repite aunque cambien mientras se lee.
    let ultima: string | undefined;
    for (;;) {
      const desdeAqui: { cursor?: { id: string }; skip: number } = ultima
        ? { cursor: { id: ultima }, skip: 1 }
        : { skip: 0 };
      const ordenes = await this.prisma.order.findMany({
        where,
        orderBy: { id: 'asc' },
        ...desdeAqui,
        take: TANDA_POR_DEVOLVER,
        select: {
          id: true,
          clientSaleId: true,
          channel: true,
          status: true,
          totalAmount: true,
          currency: true,
          posOps: true,
          updatedAt: true,
          payment: { select: { amount: true, currency: true, processedAt: true, status: true } },
          refunds: { select: { amount: true, status: true, notes: true } },
        },
      });
      await marcarCobrosSinAsiento(this.prisma, ordenes);
      const leidas = await leerVentas(
        this.prisma,
        orgId,
        ordenes.flatMap((o) => claveDeCaja(o) ?? [])
      );
      for (const o of ordenes) {
        const clave = claveDeCaja(o);
        const suya = clave ? leidas.get(clave) : undefined;
        if (clave) contadas.add(clave);
        const cuenta = cuentaDeVenta({
          orden: o,
          venta: suya?.venta,
          devoluciones: suya?.devoluciones,
        });
        anotar(
          o.payment?.currency ?? o.currency,
          cuenta.porDevolver,
          o.payment?.processedAt ?? o.updatedAt
        );
      }
      if (ordenes.length < TANDA_POR_DEVOLVER) break;
      ultima = ordenes[ordenes.length - 1].id;
    }
    // Ventas de caja que pueden deber sin que su orden lo diga: cerradas, o anotadas y sin orden ligada. También por
    // tandas, sobre el índice de la organización.
    let fila: string | undefined;
    for (;;) {
      const desdeFila: { cursor?: { id: string }; skip: number } = fila
        ? { cursor: { id: fila }, skip: 1 }
        : { skip: 0 };
      const filas = await this.prisma.posVenta.findMany({
        where: { organizationId: orgId, OR: [{ cerradaEn: { not: null } }, { orderId: null }] },
        orderBy: { id: 'asc' },
        ...desdeFila,
        take: TANDA_POR_DEVOLVER,
        select: { id: true, clientSaleId: true },
      });
      const sueltas = await leerVentas(
        this.prisma,
        orgId,
        filas.map((v) => v.clientSaleId).filter((c) => !contadas.has(c))
      );
      for (const leida of sueltas.values()) {
        const { venta } = leida;
        if (venta) anotar(venta.moneda, cuentaDe(leida).porDevolver, venta.createdAt);
      }
      if (filas.length < TANDA_POR_DEVOLVER) break;
      fila = filas[filas.length - 1].id;
    }
    for (const c of await cobrosExternosPorDevolver(this.prisma, orgId)) {
      anotar(c.moneda, Math.round(c.monto * 100), c.desde);
    }
    return {
      count,
      amounts: [...centavos].map(([currency, c]) => ({ currency, amount: c / 100 })),
      since: (desde as Date | null)?.toISOString() ?? null,
    };
  }

  cobrosExternos(orgId: string) {
    return cobrosExternosPorDevolver(this.prisma, orgId);
  }

  cerrarCobroExterno(
    orgId: string,
    data: { tipo: string; id: string; referencia?: string; por: string; userId?: string }
  ) {
    return this.prisma.$transaction((tx) =>
      cerrarCobroExterno(tx, { ...data, organizationId: orgId })
    );
  }

  async listOrders(orgId: string, params: AdminOrderListParams = {}) {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const warnings: string[] = [];

    const where: Prisma.OrderWhereInput = { organizationId: orgId };
    if (params.status) where.status = params.status;
    if (params.channel) where.channel = params.channel;
    if (params.eventId) where.eventId = params.eventId;
    if (params.offerId) where.items = { some: { offerId: params.offerId } };

    const createdAt: Prisma.DateTimeFilter = {};
    if (params.from) {
      const from = new Date(params.from);
      if (Number.isNaN(from.getTime())) throw new BadRequestException('from inválido (ISO 8601)');
      createdAt.gte = from;
    }
    if (params.to) {
      const to = new Date(params.to);
      if (Number.isNaN(to.getTime())) throw new BadRequestException('to inválido (ISO 8601)');
      createdAt.lte = to;
    }

    const search = params.search?.trim();
    if (search) {
      const term = search;
      if (term.includes('@')) {
        // `buyerEmail` está indexado: igualdad si es un correo completo,
        // prefijo si el operador escribió solo el principio.
        const looksComplete = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(term);
        where.buyerEmail = looksComplete
          ? { equals: escapeLike(term.toLowerCase()), mode: 'insensitive' }
          : { startsWith: escapeLike(term.toLowerCase()), mode: 'insensitive' };
      } else {
        // Texto sin «@»: el operador no dice si es folio, nombre o el principio
        // de un correo, así que se prueban TODAS las lecturas a la vez (OR).
        // Antes una sola palabra de 4+ letras ("demo", "maria") se trataba solo
        // como folio y nunca llegaba a buscar en el nombre (bloqueo B1, ronda 2).
        const ors: Prisma.OrderWhereInput[] = [];
        if (!/\s/.test(term) && /^[A-Za-z0-9_-]{4,}$/.test(term)) {
          // Folio o id interno. `publicId` es único y está indexado.
          ors.push(
            { publicId: { equals: term } },
            { publicId: { equals: term.toUpperCase() } },
            { id: { equals: term } },
            { publicId: { startsWith: term.toUpperCase() } }
          );
        }
        if (!/\s/.test(term)) {
          // Principio de un correo ("demo", "juan.perez"): indexado.
          ors.push({
            buyerEmail: { startsWith: escapeLike(term.toLowerCase()), mode: 'insensitive' },
          });
        }
        // El nombre no tiene índice: sin `?from=` se acota a 90 días, y la
        // ventana vive DENTRO de esta rama para que no recorte la búsqueda por folio.
        // 19-12-2026: sin distinguir acentos («Garcia» encuentra «García»). Prisma no
        // tiene `unaccent`; se buscan los ids con `translate` en SQL y se filtran aquí.
        const since = createdAt.gte ?? new Date(Date.now() - VENTANA_NOMBRE_MS);
        const until = createdAt.lte ?? new Date('9999-12-31T00:00:00Z');
        const plain = `%${foldAccents(term).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const nameHits = await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Order"
          WHERE "organizationId" = ${orgId}
            AND "createdAt" >= ${since} AND "createdAt" <= ${until}
            AND translate(lower("buyerName"), ${ACCENTED}, ${UNACCENTED}) LIKE ${plain}
          LIMIT 1000`;
        const porNombre: Prisma.OrderWhereInput = {
          id: { in: nameHits.map((r) => r.id) },
        };
        if (!createdAt.gte) {
          warnings.push(
            'La búsqueda por nombre no tiene índice: se limitó a los últimos 90 días. ' +
              'Usa ?from= para ampliar el periodo, o busca por folio/correo para una consulta exacta.'
          );
        }
        ors.push(porNombre);
        where.OR = ors;
      }
    }
    if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;

    // `total` cuenta con el MISMO `where` (organización y todos los filtros) y sin cursor ni límite: es el
    // «N de total» de la pantalla de órdenes, no el tamaño de la página.
    const [total, rows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        // `id` desempata: dos órdenes pueden compartir `createdAt` al milisegundo
        // y sin orden total el cursor se salta o repite filas entre páginas.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
        select: {
          id: true,
          publicId: true,
          status: true,
          channel: true,
          currency: true,
          totalAmount: true,
          buyerEmail: true,
          buyerName: true,
          createdAt: true,
          completedAt: true,
          refundedAt: true,
          event: { select: { id: true, title: true, slug: true } },
          // `payment.amount`/`currency` son imprescindibles: sin ellos la tabla no
          // puede mostrar COBRADO vs. ESPERADO y el descuadre pasa inadvertido.
          payment: {
            select: {
              status: true,
              gateway: true,
              amount: true,
              currency: true,
              processedAt: true,
            },
          },
          // Zona y lugares (pocos: basta para la fila «VIP · Fila H · 13 y 14» del panel).
          items: {
            select: {
              id: true,
              quantity: true,
              offer: { select: { name: true } },
              tickets: {
                select: { section: true, row: true, seatNumber: true },
                orderBy: { createdAt: 'asc' },
                take: 8,
              },
            },
          },
          _count: { select: { refunds: true } },
          refunds: {
            where: { status: 'COMPLETED' },
            select: {
              amount: true,
              status: true,
              processedAt: true,
              requestedAt: true,
              processedBy: true,
              requestedBy: true,
            },
          },
        },
      }),
    ]);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      data: page.map((o) => {
        const charged = o.payment ? new Decimal(o.payment.amount) : null;
        return {
          id: o.id,
          publicId: o.publicId,
          status: o.status,
          channel: o.channel,
          buyerEmail: o.buyerEmail,
          buyerName: o.buyerName,
          /** Correo de relleno de taquilla (`…@pos.boletera.local`): no hay a quién escribirle. */
          syntheticEmail: !isRealBuyerEmail(o.buyerEmail),
          createdAt: o.createdAt,
          completedAt: o.completedAt,
          refundedAt: o.refundedAt,
          event: o.event,
          ticketCount: o.items.reduce((sum, i) => sum + i.quantity, 0),
          /** «VIP · Fila H · 13 y 14», «General · 2 boletos» o null. */
          seatSummary: resumenLugares(o.items),
          refundCount: o._count.refunds,
          devolucion: devolucionDe(o, { conQuien: true }),
          /** Lo facturado. */
          expectedAmount: o.totalAmount.toString(),
          expectedCurrency: o.currency,
          /** Lo realmente liquidado por el banco (`Payment.amount`). */
          chargedAmount: charged ? charged.toString() : null,
          chargedCurrency: o.payment?.currency ?? null,
          /** liquidado − esperado. Negativo = se cobró de menos. */
          settlementDelta: charged ? charged.minus(o.totalAmount).toString() : null,
          settlementMismatch: charged
            ? !charged.minus(o.totalAmount).abs().lessThanOrEqualTo(SETTLEMENT_TOLERANCE) ||
              o.payment!.currency !== o.currency
            : false,
          payment: o.payment
            ? {
                status: o.payment.status,
                gateway: o.payment.gateway,
                processedAt: o.payment.processedAt,
              }
            : null,
        };
      }),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
      hasMore,
      limit,
      /** Órdenes que cumplen los filtros en total (no solo las de esta página). */
      total,
      filters: {
        search: search ?? null,
        status: params.status ?? null,
        channel: params.channel ?? null,
        eventId: params.eventId ?? null,
        offerId: params.offerId ?? null,
        from: createdAt.gte ?? null,
        to: createdAt.lte ?? null,
      },
      warnings,
    };
  }

  async getOrder(orgId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { organizationId: orgId, OR: [{ id: orderId }, { publicId: orderId }] },
      include: {
        event: { select: { id: true, title: true, slug: true } },
        payment: true,
        refunds: { orderBy: { requestedAt: 'desc' } },
        items: {
          include: {
            tickets: {
              select: {
                id: true,
                code: true,
                status: true,
                section: true,
                row: true,
                seatNumber: true,
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    // El hash del enlace del comprador no sale del API: con él y fuerza bruta
    // offline se podría reconstruir el acceso a la orden.
    const {
      accessTokenHash: _hash,
      accessTokenAt: _at,
      accessTokenPrevHash: _prev,
      ...safe
    } = order;
    void _hash;
    void _at;
    void _prev;
    // Cómo se pagó (aditivo): la venta mixta de taquilla tiene `paymentMethod`/`payment.method` CASH por el total y
    // sus partes solo en `posOps`; el panel lee `paymentParts` para decir «Mixto · $50 efectivo + $450 tarjeta».
    return {
      ...safe,
      paymentParts: paymentSplit(safe),
      devolucion: devolucionDe(safe, { conQuien: true }),
    };
  }

  /** La ficha del panel: la orden y los cobros de más que faltan por devolver. */
  async getOrderDetail(orgId: string, orderId: string, quien?: string) {
    const order = await this.getOrder(orgId, orderId);
    const cobros = await cobrosDuplicadosPendientes(this.prisma, {
      organizationId: orgId,
      orderId: order.id,
    });
    return {
      ...order,
      cobrosDuplicados: cobros.map((c) => ({
        ...c,
        // Apartada por quien mira la ficha: solo a esa persona se le pide hacerla en el banco.
        autorizado: c.autorizado ? { ...c.autorizado, esMia: c.autorizado.por === quien } : null,
      })),
    };
  }

  /** El dinero de un segundo cobro se devuelve en el portal del banco; aquí una persona deja constancia. */
  async resolveDuplicateCharge(
    orgId: string,
    orderId: string,
    data: {
      externalId: string;
      paso: PasoCobroDuplicado;
      reference?: string;
      processedBy: string;
      userId?: string;
      esAdministrador?: boolean;
    }
  ) {
    const order = await this.getOrder(orgId, orderId);
    return this.payments.resolveDuplicateCharge({
      ...data,
      orderId: order.id,
      organizationId: orgId,
    });
  }

  async requestRefund(
    orgId: string,
    orderId: string,
    data: {
      reason?: string;
      amount?: number;
      notes?: string;
      requestedBy: string;
      idempotencyKey?: string;
    }
  ) {
    const order = await this.getOrder(orgId, orderId);
    return this.payments.createRefund({
      orderId: order.id,
      reason: data.reason || 'CUSTOMER_REQUEST',
      amount: data.amount,
      notes: data.notes,
      requestedBy: data.requestedBy,
      organizationId: orgId,
      idempotencyKey: data.idempotencyKey,
    });
  }

  async resendOrderEmail(orgId: string, orderId: string) {
    const order = await this.getOrder(orgId, orderId);
    await this.notifications.enqueueOrderConfirmation(order.id, order.buyerEmail, order.buyerName);
    await this.notifications.enqueueTicketPDF(order.id, order.buyerEmail);
    return { ok: true, email: order.buyerEmail };
  }

  /**
   * Cancela una orden sin cobrar (PENDING o FAILED) y devuelve a la venta lo que tenía
   * apartado (Adam, 20-12-2026: antes solo cambiaba el estado y las butacas quedaban
   * retenidas hasta que venciera el apartado). Las reservas están en la metadata del intento
   * de pago; `releaseHold` es CAS y no toca un apartado ya convertido.
   *
   * Desde el 25-12-2026, con lugares apartados y un pago que aún puede entrar responde 409
   * «Está pagando» y no cancela nada (common/seat-paying.ts). Cancelar suelta lugares, así que
   * sigue la regla de soltar: quien no administra solo cancela si los apartó él. Solo se suelta
   * lo que la orden retiene hoy, nunca lo que otra orden ya reclamó.
   */
  async cancelOrderForOrg(
    orgId: string,
    orderId: string,
    reason: string,
    actorId?: string,
    actorRole?: string
  ) {
    const order = await this.getOrder(orgId, orderId);
    if (order.status !== 'PENDING' && order.status !== 'FAILED') {
      throw new BadRequestException(
        order.status === 'COMPLETED' || order.status === 'PARTIALLY_REFUNDED'
          ? 'Use refund for completed orders'
          : `La orden ya está ${order.status}`
      );
    }
    // La orden y sus apartados van bloqueados, en el mismo orden que `completeOrder`, para no cruzarse con el cobro.
    const { suyos, previousStatus } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      const current = await tx.order.findUnique({
        where: { id: order.id },
        select: { status: true },
      });
      const intents = await tx.paymentIntent.findMany({
        where: { orderId: order.id },
        select: { metadata: true },
      });
      const ids = [
        ...new Set(
          intents.flatMap((i) => {
            const list = (i.metadata as { holdIds?: unknown } | null)?.holdIds;
            return Array.isArray(list)
              ? list.filter((x): x is string => typeof x === 'string')
              : [];
          })
        ),
      ];
      await bloquearApartados(tx, ids);
      // Los que esta orden retiene hoy (si otra los reclamó, ya no son suyos y no se sueltan).
      const vivos = await tx.seatHold.findMany({
        where: {
          status: 'ACTIVE',
          OR: [{ orderId: order.id }, { id: { in: ids }, orderId: null }],
        },
        select: { id: true, cashierId: true },
      });
      const quien = { role: actorRole, userId: actorId };
      if (vivos.some((h) => !puedeSoltarEste(quien, h))) {
        throw new ForbiddenException(
          'La orden tiene lugares que no apartaste tú: la cancela administración, o espera a que el apartado venza.'
        );
      }
      // El mismo criterio que soltar: cuenta esta orden y cualquier otra que aún pueda cobrar esos lugares.
      const pagando = await apartadosPagando(
        tx,
        vivos.map((h) => h.id)
      );
      if (pagando.length) throw asientoPagando(pagando);
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: { in: ['PENDING', 'FAILED'] } },
        data: { status: 'CANCELLED' },
      });
      if (!claimed.count)
        throw new BadRequestException('La orden cambió de estado; vuelve a cargarla.');
      return { suyos: vivos.map((h) => h.id), previousStatus: current?.status ?? order.status };
    });
    let released = 0;
    for (const holdId of suyos) {
      try {
        const r = await this.inventory.releaseHold(holdId);
        if (r.released) released += 1;
      } catch (error) {
        this.logger.warn(
          `Cancelar ${order.id}: no se liberó el apartado ${holdId}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    await this.audit.log({
      action: 'order.cancelled',
      entityType: 'Order',
      entityId: order.id,
      organizationId: orgId,
      userId: actorId,
      metadata: { reason, previousStatus, holdsReleased: released },
    });
    this.logger.log(`Cancel order ${order.id}: ${reason} (apartados liberados: ${released})`);
    return { id: order.id, publicId: order.publicId, status: 'CANCELLED', holdsReleased: released };
  }

  /**
   * Asienta un reembolso ya liquidado fuera del gateway.
   *
   * ANTES (P0, dinero + aforo): creaba el `Refund`, marcaba la orden REFUNDED y
   * ahí acababa. Los boletos se quedaban SOLD para siempre y esas butacas no se
   * volvían a vender NUNCA. Además comparaba contra `Order.totalAmount` (lo
   * facturado) en lugar de `Payment.amount` (lo realmente liquidado), de modo
   * que sobre un cobro parcial devolvía de más.
   *
   * Ahora delega en `PaymentService.recordSettledRefund`, que es la única ruta
   * que valida el importe reembolsable, libera inventario cuando la devolución
   * cubre lo cobrado y avisa al comprador. La liberación es idempotente: un
   * reembolso parcial no libera nada y dos pasadas no descuadran los contadores.
   */
  async manualRefund(
    orgId: string,
    orderId: string,
    options: {
      amount?: number;
      reason?: string;
      notes?: string;
      requestedBy?: string;
    } = {}
  ) {
    // Se resuelve por id o folio y con el tenant cotejado antes de tocar dinero.
    const order = await this.getOrder(orgId, orderId);
    const result = await this.payments.recordSettledRefund({
      orderId: order.id,
      amount: options.amount,
      reason: options.reason as RefundReason | undefined,
      notes: options.notes,
      requestedBy: options.requestedBy ?? 'admin',
      organizationId: orgId,
    });
    this.logger.log(
      `Reembolso manual en ${result.orderPublicId}: ${result.refund.amount} ${result.currency} ` +
        `(inventario liberado: ${result.inventoryReleased})`
    );
    return result;
  }

  async cancelOrder(orderId: string, reason: string) {
    return await this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'CANCELLED' },
    });
  }

  // ==================== FRAUD MANAGEMENT ====================

  /**
   * Liquidaciones de la organización. Cada una trae su moneda guardada (`PromoterPayout.currency`). Si la organización
   * vende en varias, el importe pudo sumar monedas distintas: se marca `currencyAmbiguous` y la pantalla lo avisa.
   */
  async listPayouts(orgId: string) {
    const [byChannel, payouts] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['channel', 'currency'],
        where: { organizationId: orgId, status: SOLD_ORDERS, event: REAL_EVENT },
        _sum: { totalAmount: true, commissionAmount: true },
        _count: true,
      }),
      this.prisma.promoterPayout.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const currencies = [...new Set(byChannel.map((c) => c.currency))];
    const mixed = currencies.length > 1;

    return {
      byChannel,
      payouts: payouts.map((p) => ({ ...p, currencyAmbiguous: mixed })),
      currencies,
    };
  }

  /**
   * Liquidación PENDING -> PROCESSING.
   *
   * La transición es condicionada (`updateMany where status = PENDING`): dos
   * clics, o dos administradores, no pueden mover dos veces la misma
   * liquidación, y una ya completada no regresa a «en proceso» (antes se podía
   * reescribir el estado desde cualquiera).
   */
  async markPayoutProcessing(orgId: string, payoutId: string, referenceId?: string) {
    const payout = await this.prisma.promoterPayout.findFirst({
      where: { id: payoutId, organizationId: orgId },
    });
    if (!payout) throw new NotFoundException('Payout not found');
    // Un saldo en contra (o en cero) no se paga ni se pierde: la siguiente liquidación lo arrastra y lo resta.
    if (Number(payout.netAmount) <= 0) {
      throw new ConflictException(
        'Esta liquidación no tiene saldo a favor: no se paga. Su saldo en contra se descuenta en la siguiente liquidación.'
      );
    }

    const moved = await this.prisma.promoterPayout.updateMany({
      where: { id: payoutId, organizationId: orgId, status: 'PENDING' },
      data: {
        status: 'PROCESSING',
        referenceId: referenceId ?? payout.referenceId,
        processedAt: new Date(),
      },
    });
    if (moved.count === 0) await this.rejectPayoutTransition(orgId, payoutId, 'PENDING');

    return this.prisma.promoterPayout.findUniqueOrThrow({ where: { id: payoutId } });
  }

  /**
   * Liquidación PROCESSING -> COMPLETED, y aviso a la organización.
   *
   * Solo se completa lo que ya estaba en proceso (el dinero salió y hay
   * referencia). El aviso `payout.ready` no se perdía por diseño sino por
   * omisión: nadie lo llamaba. Si el aviso falla la liquidación sigue
   * completada: el estado del dinero no depende de un correo.
   */
  async markPayoutCompleted(orgId: string, payoutId: string, referenceId: string) {
    const payout = await this.prisma.promoterPayout.findFirst({
      where: { id: payoutId, organizationId: orgId },
    });
    if (!payout) throw new NotFoundException('Payout not found');

    const moved = await this.prisma.promoterPayout.updateMany({
      where: { id: payoutId, organizationId: orgId, status: 'PROCESSING' },
      data: {
        status: 'COMPLETED',
        referenceId,
        processedAt: new Date(),
      },
    });
    if (moved.count === 0) await this.rejectPayoutTransition(orgId, payoutId, 'PROCESSING');

    const completed = await this.prisma.promoterPayout.findUniqueOrThrow({
      where: { id: payoutId },
    });
    await this.notifyPayoutCompleted(orgId, completed);
    return completed;
  }

  /** 404 si ya no existe, 409 con el estado actual si no estaba donde se esperaba. */
  private async rejectPayoutTransition(
    orgId: string,
    payoutId: string,
    expected: 'PENDING' | 'PROCESSING'
  ): Promise<never> {
    const current = await this.prisma.promoterPayout.findFirst({
      where: { id: payoutId, organizationId: orgId },
      select: { status: true },
    });
    if (!current) throw new NotFoundException('Payout not found');
    const wanted = expected === 'PENDING' ? 'PROCESSING' : 'COMPLETED';
    throw new ConflictException(
      `La liquidación está en estado ${current.status}: solo una ${expected} puede pasar a ${wanted}.`
    );
  }

  private async notifyPayoutCompleted(
    orgId: string,
    payout: { netAmount: unknown; currency?: string | null }
  ) {
    try {
      const org = await this.prisma.organization.findUnique({
        where: { id: orgId },
        select: { email: true },
      });
      if (!org?.email) return;
      await this.notifications.enqueuePayoutReady(orgId, Number(payout.netAmount), org.email, {
        currency: payout.currency ?? undefined,
      });
    } catch (error) {
      this.logger.error(
        `Liquidación completada para la organización ${orgId}, pero no se pudo avisar: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
  // ==================== SALES REPORTS ====================

  async salesReport(orgId: string, from?: string, to?: string) {
    // «AAAA-MM-DD» son días completos de México; sin fechas, los últimos 30 días hasta ahora.
    const start = from
      ? mexicoBound(from, 'start')
      : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = to ? mexicoBound(to, 'end') : new Date();
    return await this.prisma.order.groupBy({
      by: ['channel'],
      where: {
        organizationId: orgId,
        status: SOLD_ORDERS,
        event: REAL_EVENT,
        ...soldAtWhere({ gte: start, lte: end }),
      },
      _sum: { totalAmount: true },
      _count: true,
    });
  }

  /**
   * Venta del periodo por evento, recinto y forma de pago (`GET admin/reports/sales-breakdown`). Misma cuenta y mismo
   * rango que `salesReport`: cada reparto suma ese total. Importes en centavos enteros.
   */
  async salesBreakdown(orgId: string, from?: string, to?: string) {
    if (!orgId) {
      throw new BadRequestException('Elige una organización para ver su venta.');
    }
    const start = from
      ? mexicoBound(from, 'start')
      : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = to ? mexicoBound(to, 'end') : new Date();
    const where = {
      organizationId: orgId,
      status: SOLD_ORDERS,
      event: REAL_EVENT,
      ...soldAtWhere({ gte: start, lte: end }),
    };
    const [porEvento, porMetodo] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['eventId'],
        where,
        _sum: { totalAmount: true },
        _count: true,
      }),
      this.prisma.order.groupBy({
        by: ['paymentMethod'],
        where,
        _sum: { totalAmount: true },
        _count: true,
      }),
    ]);
    const eventos = porEvento.length
      ? await this.prisma.event.findMany({
          where: { id: { in: porEvento.map((f) => f.eventId) }, organizationId: orgId },
          select: {
            id: true,
            title: true,
            startsAt: true,
            venue: { select: { id: true, name: true } },
          },
        })
      : [];
    const ficha = new Map(eventos.map((e) => [e.id, e]));
    const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
    const mayorPrimero = (a: { totalCents: number }, b: { totalCents: number }) =>
      b.totalCents - a.totalCents;

    const events = porEvento
      .map((f) => {
        const e = ficha.get(f.eventId);
        return {
          id: f.eventId,
          name: e?.title ?? 'Evento sin nombre',
          startsAt: e?.startsAt ?? null,
          venueId: e?.venue?.id ?? null,
          venueName: e?.venue?.name ?? null,
          orders: f._count,
          totalCents: cents(f._sum.totalAmount),
        };
      })
      .sort(mayorPrimero);

    const recintos = new Map<
      string,
      { id: string | null; name: string; orders: number; totalCents: number }
    >();
    for (const e of events) {
      const clave = e.venueId ?? '';
      const fila = recintos.get(clave) ?? {
        id: e.venueId,
        name: e.venueName ?? 'Sin recinto',
        orders: 0,
        totalCents: 0,
      };
      fila.orders += e.orders;
      fila.totalCents += e.totalCents;
      recintos.set(clave, fila);
    }

    return {
      events,
      venues: [...recintos.values()].sort(mayorPrimero),
      methods: porMetodo
        .map((f) => ({
          method: f.paymentMethod,
          orders: f._count,
          totalCents: cents(f._sum.totalAmount),
        }))
        .sort(mayorPrimero),
    };
  }

  /**
   * Venta por día de México para las barras de Reportes (`GET admin/reports/sales-daily`).
   *
   * Misma cuenta que `salesReport`: órdenes COMPLETED o PARTIALLY_REFUNDED por la fecha del pago (la de creación solo si
   * no hay pago), de UNA organización. La suma de `amount` de los días es el total del corte por canal de la misma
   * ventana. Se agrupa en Postgres (una fila por día, no una por orden), con los índices
   * `(organizationId, status, completedAt|createdAt)`, y la ventana no pasa de 92 días. El día de México es el instante
   * menos 6 h (México no tiene horario de verano; igual que `mexicoDayStart`). Las columnas son `timestamp` en UTC y
   * Prisma manda las fechas como `timestamptz`: se convierten a UTC «sin zona» para comparar sin depender de la zona
   * de la sesión de Postgres (en una base en hora de México, o en cualquier otra, el corte de venta se corría horas).
   */
  async salesByDay(orgId: string, query: SalesDailyQuery = {}, now = new Date()) {
    // SUPER_ADMIN sin organización (y sin `?organizationId=`) llega aquí con `undefined`: no se adivina de quién es
    // la venta, se pide (con NULL la consulta devolvía ceros sin avisar).
    if (!orgId) {
      throw new BadRequestException('Elige una organización para ver su venta por día.');
    }
    const window = resolveSalesDailyWindow(query, now);
    const rows = await this.prisma.$queryRaw<SalesDailyDbRow[]>`
      SELECT to_char(date_trunc('day', COALESCE(o."completedAt", o."createdAt") - interval '6 hours'), 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS orders,
             COALESCE(SUM(ROUND(o."totalAmount" * 100)), 0)::bigint AS gross_cents,
             COALESCE(SUM(ROUND(o."commissionAmount" * 100)), 0)::bigint AS commission_cents,
             COALESCE(SUM(refunded.cents), 0)::bigint AS refund_cents
      FROM "Order" o
      LEFT JOIN LATERAL (
        SELECT SUM(ROUND(rf."amount" * 100)) AS cents
        FROM "Refund" rf
        WHERE rf."orderId" = o.id AND rf."status" = 'COMPLETED'
      ) refunded ON true
      WHERE o."organizationId" = ${orgId}
        AND o."status" IN (${SOLD_ORDER_STATUS_SQL})
        AND ${REAL_ORDER_SQL}
        AND (
          (o."completedAt" >= ${window.start}::timestamptz AT TIME ZONE 'UTC'
            AND o."completedAt" <= ${window.end}::timestamptz AT TIME ZONE 'UTC')
          OR (o."completedAt" IS NULL
            AND o."createdAt" >= ${window.start}::timestamptz AT TIME ZONE 'UTC'
            AND o."createdAt" <= ${window.end}::timestamptz AT TIME ZONE 'UTC')
        )
      GROUP BY 1
      ORDER BY 1`;
    return assembleSalesDaily(rows, window);
  }

  // ==================== AI LAYOUT SUGGESTION ====================

  suggestLayoutFromPlan(_venueId: string, planDescription: string) {
    return {
      suggested: true,
      sections: [
        {
          id: 'suggested-a',
          name: 'Sección A (sugerida)',
          slug: 'a',
          color: 'var(--bl-gray-700)',
          seats: Array.from({ length: 10 }, (_, i) => ({
            id: `sug-${i}`,
            label: `A-${i + 1}`,
            x: 50 + (i % 5) * 40,
            y: 100 + Math.floor(i / 5) * 40,
            tier: 'standard',
          })),
        },
      ],
      note: `Sugerencia basada en: ${planDescription.slice(0, 200)}. Revisar en editor antes de publicar.`,
    };
  }
}

export type VenueBlackoutWrite = {
  id?: string;
  reason?: string;
  startsAt?: string;
  endsAt?: string;
  blocking?: boolean;
};

export type VenueWrite = {
  name?: string;
  description?: string | null;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string;
  totalCapacity?: number;
  accessibilitySeats?: number;
  premiumSeats?: number;
  generalSeats?: number;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  image?: string | null;
  /** Horario de taquilla; vacío = el recinto no vende en taquilla. */
  boxOfficeHours?: string | null;
  blackouts?: VenueBlackoutWrite[];
};

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestException(`${field} no puede quedar vacío`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(`${field} no es texto`);
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function optionalEmail(value: unknown): string | null {
  const text = optionalText(value, 'Correo del recinto');
  if (text && (!text.includes('@') || /\s/.test(text))) {
    throw new BadRequestException('Correo del recinto no es válido');
  }
  return text;
}

function optionalCoord(value: unknown, field: string, min: number, max: number): number | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new BadRequestException(`${field} está fuera de rango`);
  }
  return value;
}

function requiredInt(value: unknown, field: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new BadRequestException(`${field} tiene que ser un entero desde ${min}`);
  }
  return value;
}

function readInstant(value: unknown, field: string): Date {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new BadRequestException(`${field} no es una fecha`);
  }
  return new Date(value);
}

function readBlackouts(value: unknown): {
  id?: string;
  reason: string;
  startsAt: Date;
  endsAt: Date;
  blocking: boolean;
}[] {
  if (!Array.isArray(value)) throw new BadRequestException('Blackout no es una lista');
  if (value.length > 50) throw new BadRequestException('Hay demasiados blackouts');
  return value.map((item) => {
    if (typeof item !== 'object' || item === null) {
      throw new BadRequestException('Blackout no es válido');
    }
    const row = item as Record<string, unknown>;
    const reason = requiredText(row.reason, 'Motivo del blackout');
    const startsAt = readInstant(row.startsAt, 'Blackout desde');
    const endsAt = readInstant(row.endsAt, 'Blackout hasta');
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('El blackout termina antes de empezar');
    }
    const blocking = row.blocking === undefined ? true : row.blocking;
    if (typeof blocking !== 'boolean') {
      throw new BadRequestException('Blackout bloquea no es un interruptor');
    }
    let id: string | undefined;
    if (row.id === undefined || row.id === null || row.id === '') {
      id = undefined;
    } else if (typeof row.id !== 'string') {
      throw new BadRequestException('Blackout no encontrado');
    } else {
      id = row.id;
    }
    return { id, reason, startsAt, endsAt, blocking };
  });
}

type ItemConLugares = {
  quantity: number;
  offer?: { name: string | null } | null;
  tickets?: { section: string | null; row: string | null; seatNumber: string | null }[];
};

/**
 * Lugares de una orden en una línea corta para las listas del panel: «VIP · Fila H · 13 y 14» cuando todo cae en
 * una fila, «VIP · H-13, J-2 +1» cuando no, y solo la zona cuando no hay butacas numeradas.
 */
export function resumenLugares(items: ItemConLugares[]): string | null {
  if (!items.length) return null;
  const zonas = [...new Set(items.map((i) => i.offer?.name?.trim()).filter(Boolean))] as string[];
  const zona = zonas.length === 1 ? zonas[0]! : zonas.length > 1 ? `${zonas.length} zonas` : null;
  // En orden de fila y número: «1 y 2», no «2 y 1» como se fueron apartando.
  const enOrden = (a?: string | null, b?: string | null) =>
    (a ?? '').localeCompare(b ?? '', 'es', { numeric: true });
  const lugares = items
    .flatMap((i) => i.tickets ?? [])
    .filter((t) => t.seatNumber)
    .sort((a, b) => enOrden(a.row, b.row) || enOrden(a.seatNumber, b.seatNumber));
  const total = items.reduce((a, i) => a + i.quantity, 0);
  if (!lugares.length) return zona;
  const filas = new Set(lugares.map((t) => t.row ?? ''));
  let texto: string;
  if (filas.size === 1 && [...filas][0] && lugares.length <= 4) {
    const nums = lugares.map((t) => t.seatNumber!);
    const lista =
      nums.length === 1 ? nums[0]! : `${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}`;
    texto = `Fila ${[...filas][0]} · ${lista}`;
  } else {
    const muestra = lugares
      .slice(0, 3)
      .map((t) => (t.row ? `${t.row}-${t.seatNumber}` : t.seatNumber!));
    const resto = total - muestra.length;
    texto = `${muestra.join(', ')}${resto > 0 ? ` +${resto}` : ''}`;
  }
  return zona ? `${zona} · ${texto}` : texto;
}
