import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { SaleWindowService } from '../event-management/sale-window.service';
import { HoldStatus, OrderStatus, Prisma, SalesChannel, TicketStatus } from '@prisma/client';
import { isWebLikeChannel } from '../../common/sales-channel';
import {
  apartadosPagando,
  asientoPagando,
  bloquearApartados,
  puedeSoltarEste,
} from '../../common/seat-paying';
import {
  apartadoNoEsTuyo,
  apartadoPropio,
  HOLD_RENEW_LIMIT_CODE,
  idsDeApartados,
  nuevoVencimiento,
  topeDeRenovacion,
  type QuienPide,
} from './renew-holds';
import {
  MINIMO_PARA_TERMINAL_MS,
  PAGO_EN_CAJA_MS,
  TOPE_APARTADO_MS,
  vencimientoParaCobro,
} from '../../common/hold-payment-window';
import { randomUUID } from 'crypto';
import { Observable, concatMap, filter, finalize, interval, map, shareReplay } from 'rxjs';
import { RedisService } from '../../common/redis.service';
import { AVAILABILITY_TTL_SECONDS, ReadCacheService } from '../../common/read-cache.service';
import { CatalogVersionService } from '../../common/catalog-version.service';
import { ChannelQuotaService } from '../channel-management/channel-quota.service';
import { PrismaService } from '../prisma/prisma.service';
import { WaitlistService } from '../waitlist/waitlist.service';
import { priceBreakdown, ratesFromSettings } from '../../common/pricing-rates';
import { holdQuote, ratesForOffer } from '../../common/charges/held-quote';
import { dynamicPrice } from '../../common/dynamic-price';
import { methodPriceRules } from '../../common/method-price';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { pickBestSeats, stageFocalPoint, type StageFocus } from './best-seats';
import { hayApartadosVencidos, reclaimExpiredHoldsForEvent } from './reclaim-expired-holds';

const SOLO_LO_SUYO =
  'Ese apartado lo hizo otra persona: solo administración puede soltarlo. Espera a que venza.';

/** Por qué no se suelta un lugar de un lote. */
export type Impedimento = {
  /** Vacío cuando lo que impide es una butaca ya vendida sin apartado vivo. */
  holdId: string;
  seatId: string | null;
  lugar: string;
  motivo: 'pagando' | 'fuera_de_su_venta' | 'de_otro' | 'vendido' | 'no_existe';
  venceEn?: string;
};
const PORQUE_NO: Record<Impedimento['motivo'], string> = {
  pagando: 'se está pagando',
  fuera_de_su_venta: 'no es de tu venta en curso',
  de_otro: 'lo apartó otra persona (solo administración puede soltarlo)',
  vendido: 'ya se vendió',
  no_existe: 'no se encontró',
};

/** Lo que hace falta de un apartado ya marcado RELEASED para devolver sus boletos. */
type ApartadoSoltado = {
  id: string;
  eventId: string;
  seatId: string | null;
  offerId: string | null;
  sessionId: string | null;
  channel: SalesChannel;
  quantity: number;
};

/** Personal que suelta desde panel o taquilla. `userId` es quien lo pide: decide qué apartados son suyos. */
type StaffRequester = {
  staff?: boolean;
  staffRole?: string;
  staffOrganizationId?: string | null;
  userId?: string;
};

const HOLD_TTL_WEB_SECONDS = 900;
const HOLD_TTL_TAQUILLA_SECONDS = 300;

/** La ficha lateral del hold en Redis sobrevive al hold para poder liberarlo tarde. */
const HOLD_META_TTL_MARGIN_SECONDS = 3600;

/** Cota dura de boletos por hold: el canal público es el que muerde. */
const MAX_TICKETS_PER_HOLD_WEB = 20;
const MAX_TICKETS_PER_HOLD_STAFF = 100;

/**
 * F1-13b: tope de boletos simultáneos en hold por sesión.
 * Se lleva en Redis, no en BD: `SeatHold.sessionId` no está indexado y una
 * agregación por sesión en el camino caliente del onsale sería un seq scan
 * por cada intento de reserva (30k/min). Es un límite anti-abuso, no un
 * invariante: si Redis no está, el CAS en BD sigue impidiendo la sobreventa.
 */
const MAX_ACTIVE_TICKETS_PER_SESSION = Number(
  process.env.INVENTORY_MAX_ACTIVE_TICKETS_PER_SESSION ?? 10
);

/** Transacciones interactivas: con contención de asientos 5s por defecto se queda corto. */
const TX_TIMEOUT_MS = Number(process.env.INVENTORY_TX_TIMEOUT_MS ?? 15_000);
const TX_MAX_WAIT_MS = Number(process.env.INVENTORY_TX_MAX_WAIT_MS ?? 5_000);

/** SSE (F1-08). */
const STREAM_TICK_MS = Number(process.env.INVENTORY_STREAM_TICK_MS ?? 3_000);
const STREAM_HEARTBEAT_MS = Number(process.env.INVENTORY_STREAM_HEARTBEAT_MS ?? 25_000);
const STREAM_MAX_CHANGES = 2_000;
const STREAM_MAX_BOUNDARY_IDS = 5_000;
/**
 * `updatedAt` se sella al INICIO de la transacción (Prisma lo fija al construir
 * la query; `now()` en SQL es el instante de arranque de la tx), no al commit.
 * Sin este margen una transacción lenta publicaría su cambio "en el pasado",
 * con el cursor ya por delante, y ese cambio no se emitiría nunca.
 */
const STREAM_SAFETY_LAG_MS = Number(process.env.INVENTORY_STREAM_LAG_MS ?? 1_000);

/** Disponibilidad: copia en proceso de un segundo, para no ir a Redis en cada petición. Suma a `AVAILABILITY_TTL_SECONDS`. */
const AVAILABILITY_CACHE_MS = 1_000;
const AVAILABILITY_CACHE_MAX_ENTRIES = 512;
/** Cada cuánto, como mucho, una lectura barre los apartados vencidos del evento (al apartar se barre siempre). */
const READ_RECLAIM_MS = 2_000;
/** Cuánto vale en memoria el plazo de apartado de un evento: evita una consulta por cada apartado en plena ola. */
const HOLD_TTL_CACHE_MS = 5_000;
const SEAT_PAGE_DEFAULT = 500;
// 5,000 por página: un recinto de 22,000 butacas carga en 5 vueltas en lugar de 11 (cada fila es id + estado).
const SEAT_PAGE_MAX = 5_000;

type HoldMeta = {
  /** Candado Redis del asiento numerado, con su token de propiedad. */
  lockKey?: string;
  lockToken?: string;
  /** F1-11: boletos concretos que reclamó este hold de admisión general. */
  ticketIds?: string[];
  /** Apartado hecho con pase de sala válido (sesión atada). */
  queuePassOk?: boolean;
};

type TicketChange = {
  id: string;
  seatId: string | null;
  offerId: string;
  status: TicketStatus;
};

type StreamPayload =
  | {
      type: 'delta';
      eventId: string;
      since: string;
      until: string;
      truncated: boolean;
      changes: TicketChange[];
    }
  | { type: 'heartbeat'; eventId: string; at: string };

type StreamCursor = {
  since: Date;
  /** Ids ya emitidos con `updatedAt` exactamente igual al cursor (desempate). */
  boundaryIds: Set<string>;
  lastEmitAt: number;
};

type AvailabilitySnapshot = {
  eventId: string;
  generatedAt: string;
  /** Cursor sugerido para arrancar el SSE sin agujero entre snapshot y deltas. */
  since: string;
  totalTickets: number;
  totals: Record<string, number>;
  byOffer: Array<{ offerId: string; total: number; counts: Record<string, number> }>;
  activeHolds: number;
};

/** El asiento lo tiene alguien más: «Mejores lugares» puede probar con otro; quien lo eligió a mano, no. */
class SeatTakenException extends ConflictException {}
/** Veces que «Mejores lugares» prueba con otros asientos cuando alguien se adelanta. */
const BEST_SEATS_ATTEMPTS = 10;

const seatLockKey = (eventId: string, seatId: string) => `hold:${eventId}:${seatId}`;
const holdMetaKey = (holdId: string) => `hold:meta:${holdId}`;
const sessionBudgetKey = (eventId: string, sessionId: string) =>
  `hold:budget:${eventId}:${sessionId}`;
const holdIdempotencyKey = (eventId: string, key: string) => `hold:idemp:${eventId}:${key}`;

type HoldCreateResult = {
  holds: Awaited<ReturnType<PrismaService['seatHold']['create']>>[];
  expiresAt: Date;
};

type StoredHoldIdempotency = {
  fingerprint: string;
  holdIds: string[];
  expiresAt: string;
};

/** Lo que la bitácora dice de un soltar, además de qué apartados fueron y quién lo hizo. */
type BitacoraDeSoltar = {
  action: string;
  reason: string;
  category?: string;
  datos?: Record<string, string | number | string[]>;
};

@Injectable()
export class InventoryService {
  async markHoldsQueuePass(holdIds: string[], ttlSeconds: number): Promise<void> {
    await Promise.all(
      holdIds.map(async (id) => {
        const key = holdMetaKey(id);
        const meta = (await this.redis.getJson<HoldMeta>(key)) ?? {};
        meta.queuePassOk = true;
        await this.redis.setJson(key, meta, ttlSeconds + 60);
      })
    );
  }

  async holdsHaveQueuePass(holdIds: string[]): Promise<boolean> {
    if (!holdIds.length) return false;
    const metas = await Promise.all(
      holdIds.map((id) => this.redis.getJson<HoldMeta>(holdMetaKey(id)))
    );
    return metas.every((m) => m?.queuePassOk === true);
  }

  private readonly logger = new Logger(InventoryService.name);

  /**
   * F1-08: UN productor por evento, compartido por todos los suscriptores.
   * Antes cada suscripción abría su propio `interval` con un snapshot completo:
   * 30.000 visores × 45.000 boletos / 3 s ≈ 450M filas/s. Ahora N suscriptores
   * generan 1 consulta incremental cada tick.
   */
  private readonly streams = new Map<string, Observable<MessageEvent>>();
  private readonly streamCursors = new Map<string, StreamCursor>();

  /** Cache de snapshots agregados; guarda la promesa para colapsar la estampida. */
  private readonly availabilityCache = new Map<
    string,
    { at: number; value: Promise<AvailabilitySnapshot> }
  >();

  /** Dedupe concurrente de reintentos con la misma Idempotency-Key (por proceso). */
  private readonly holdIdempotencyInflight = new Map<string, Promise<HoldCreateResult>>();

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private readCache: ReadCacheService,
    private quotas: ChannelQuotaService,
    private waitlist: WaitlistService,
    private saleWindow: SaleWindowService,
    @Optional() private chargeRules?: ChargeRulesService,
    @Optional() private catalogVersion?: CatalogVersionService
  ) {}

  /** De qué tienda es cada evento (no cambia), para ponerle su versión a la llave de disponibilidad. */
  private eventOrgs?: Map<string, string>;

  /**
   * Llave de la disponibilidad en Redis, con la versión de la tienda: un cambio del organizador (bloquear lugares, cambiar
   * cupos o zonas) la deja sin efecto, igual que a la cartelera.
   */
  private async availabilityCacheKey(eventId: string): Promise<string> {
    const key = this.readCache.availabilityKey(eventId);
    if (!this.catalogVersion) return key;
    const orgs = (this.eventOrgs ??= new Map());
    let orgId = orgs.get(eventId);
    if (!orgId) {
      const event = await this.prisma.event.findUnique({
        where: { id: eventId },
        select: { organizationId: true },
      });
      if (!event) return key;
      orgId = event.organizationId;
      if (orgs.size >= AVAILABILITY_CACHE_MAX_ENTRIES) orgs.clear();
      orgs.set(eventId, orgId);
    }
    return `${key}:${await this.catalogVersion.stamp(orgId)}`;
  }

  /** Plazo del canal cuando `holdExpiration` está vacío. */
  private channelHoldTtl(channel: SalesChannel) {
    return isWebLikeChannel(channel) ? HOLD_TTL_WEB_SECONDS : HOLD_TTL_TAQUILLA_SECONDS;
  }

  /**
   * Segundos que escriben `SeatHold.expiresAt`.
   * Con duración guardada, compra y taquilla usan esos minutos.
   * Vacío, cero o inválido: 15 min en web y 5 min en taquilla.
   */
  resolveHoldTtl(holdExpiration: number | null | undefined, channel: SalesChannel): number {
    if (holdExpiration == null || !Number.isFinite(holdExpiration) || holdExpiration < 1) {
      return this.channelHoldTtl(channel);
    }
    // Un apartado de compra o de caja no nace con más de 45 min, aunque el evento tenga guardado un plazo mayor. La
    // reserva administrativa de planos sí puede durar hasta 24 h: `layout-management` la alarga después de crearla.
    return Math.min(Math.round(holdExpiration), TOPE_APARTADO_MS / 1000);
  }

  /**
   * Desde cuándo tiene esta caja los lugares que va a volver a apartar: el apartado más viejo de los que reemplaza (mismo
   * evento, turno y cajera, sin vender). Así soltar y pedir otra vez no reinicia el tope de 45 min.
   */
  private async apartadoDesde(dto: {
    eventId: string;
    sessionId?: string;
    cashierId?: string;
    heredaDe?: string[];
  }): Promise<number | null> {
    if (!dto.heredaDe?.length || !dto.sessionId || !dto.cashierId) return null;
    const previos = await this.prisma.seatHold.findMany({
      where: {
        id: { in: dto.heredaDe },
        eventId: dto.eventId,
        channel: SalesChannel.TAQUILLA,
        sessionId: dto.sessionId,
        cashierId: dto.cashierId,
        status: { not: HoldStatus.CONVERTED },
      },
      select: { createdAt: true },
    });
    return previos.length ? Math.min(...previos.map((h) => h.createdAt.getTime())) : null;
  }

  /** Plazo de apartado guardado de cada evento, por unos segundos (ver `HOLD_TTL_CACHE_MS`). */
  private plazosDeEvento?: Map<string, { valor: number | null; hasta: number }>;

  private async holdTtlForEvent(eventId: string, channel: SalesChannel): Promise<number> {
    const plazos = (this.plazosDeEvento ??= new Map());
    const ahora = Date.now();
    const guardado = plazos.get(eventId);
    if (guardado && guardado.hasta > ahora) return this.resolveHoldTtl(guardado.valor, channel);

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { holdExpiration: true },
    });
    if (plazos.size >= AVAILABILITY_CACHE_MAX_ENTRIES) plazos.clear();
    // Un evento que no existe no se guarda: el apartado fallará más adelante por su cuenta.
    if (event) {
      plazos.set(eventId, { valor: event.holdExpiration, hasta: ahora + HOLD_TTL_CACHE_MS });
    }
    return this.resolveHoldTtl(event?.holdExpiration, channel);
  }

  /** Defaults del canal. La ficha los muestra cuando no hay duración guardada. */
  effectiveHoldTtl(): { webSeconds: number; taquillaSeconds: number } {
    return {
      webSeconds: HOLD_TTL_WEB_SECONDS,
      taquillaSeconds: HOLD_TTL_TAQUILLA_SECONDS,
    };
  }

  /**
   * F1-15: comportamiento explícito cuando Redis no responde.
   * `INVENTORY_REQUIRE_REDIS=true` (implícito en producción) hace fallar la
   * reserva en vez de seguir sin candado. Redis es sólo la PRIMERA línea: la
   * garantía real es el CAS en BD más el índice único parcial
   * `SeatHold_active_seat_unique`.
   */
  private requireRedis(): boolean {
    const raw = process.env.INVENTORY_REQUIRE_REDIS;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return process.env.NODE_ENV === 'production';
  }

  /** Última vez que una lectura de este proceso barrió los apartados vencidos de cada evento. */
  private lastReclaimAt?: Map<string, number>;

  /**
   * Devuelve a la venta los apartados vencidos del evento (ver `reclaim-expired-holds.ts`): la disponibilidad no
   * depende de que el worker esté vivo. Al apartar se llama siempre; en lecturas, como mucho cada `READ_RECLAIM_MS`
   * por evento. Un fallo aquí no tumba la lectura ni el apartado: el worker sigue de respaldo.
   */
  async reclaimExpiredHolds(eventId: string, opts: { force?: boolean } = {}): Promise<number> {
    // Perezoso: algunas pruebas arman el servicio con `Object.create` (sin inicializadores de campo).
    const last = (this.lastReclaimAt ??= new Map());
    const now = Date.now();
    if (!opts.force && now - (last.get(eventId) ?? 0) < READ_RECLAIM_MS) return 0;
    last.set(eventId, now);
    if (last.size > AVAILABILITY_CACHE_MAX_ENTRIES) {
      for (const [key, at] of last) if (now - at > READ_RECLAIM_MS) last.delete(key);
    }
    // En plena ola miles de apartados piden el mismo barrido a la vez: los que llegan mientras uno corre lo comparten
    // en vez de abrir cada quien su transacción (cada una ocupaba una conexión del pool).
    const enCurso = (this.reclaimsEnCurso ??= new Map());
    const yaCorre = enCurso.get(eventId);
    if (yaCorre) return yaCorre;
    const barrido = this.barrerVencidos(eventId).finally(() => enCurso.delete(eventId));
    enCurso.set(eventId, barrido);
    return barrido;
  }

  /** Barridos de apartados vencidos que están corriendo ahora, por evento. */
  private reclaimsEnCurso?: Map<string, Promise<number>>;

  private async barrerVencidos(eventId: string): Promise<number> {
    try {
      // Casi nunca hay nada vencido: una lectura por índice lo dice sin abrir transacción. Solo si hay, se barre.
      if (!(await hayApartadosVencidos(this.prisma, eventId))) return 0;
      const released = await reclaimExpiredHoldsForEvent(this.prisma, eventId);
      if (released > 0) {
        this.availabilityCache.delete(eventId);
        await this.readCache.invalidate(await this.availabilityCacheKey(eventId));
      }
      return released;
    } catch (error) {
      this.logger?.warn(
        `Barrido de apartados vencidos falló (${eventId}): ${(error as Error).message}`
      );
      return 0;
    }
  }

  async getMap(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        seatMap: { include: { layout: { include: { sections: { include: { seats: true } } } } } },
      },
    });
    if (!event?.seatMap) throw new NotFoundException('Seat map not found');
    return event.seatMap.snapshotData;
  }

  // ---------------------------------------------------------------------------
  // Disponibilidad (F1-08)
  // ---------------------------------------------------------------------------

  /**
   * Snapshot AGREGADO. Ya no devuelve la lista completa de boletos: con 45.000
   * butacas eso eran ~45.000 filas por petición y por visor.
   * El detalle por asiento vive en `getSeatPage`, paginado.
   */
  async getAvailability(eventId: string): Promise<AvailabilitySnapshot> {
    const cached = this.availabilityCache.get(eventId);
    if (cached && Date.now() - cached.at < AVAILABILITY_CACHE_MS) return cached.value;

    const value = this.availabilityCacheKey(eventId)
      .then((key) =>
        this.readCache.getOrSet(key, AVAILABILITY_TTL_SECONDS, () => this.loadAvailability(eventId))
      )
      .catch((error: unknown) => {
        this.availabilityCache.delete(eventId);
        throw error;
      });
    this.availabilityCache.set(eventId, { at: Date.now(), value });
    this.pruneAvailabilityCache();
    return value;
  }

  /** Invalida disponibilidad tras vender o liberar. */
  async invalidateAvailabilityCache(eventId: string): Promise<void> {
    this.availabilityCache.delete(eventId);
    await this.readCache.invalidate(await this.availabilityCacheKey(eventId));
  }

  /** Un evento visitado una vez no debe quedarse en memoria para siempre. */
  private pruneAvailabilityCache() {
    if (this.availabilityCache.size <= AVAILABILITY_CACHE_MAX_ENTRIES) return;
    const cutoff = Date.now() - AVAILABILITY_CACHE_MS;
    for (const [key, entry] of this.availabilityCache) {
      if (entry.at < cutoff) this.availabilityCache.delete(key);
    }
  }

  private async loadAvailability(eventId: string): Promise<AvailabilitySnapshot> {
    await this.reclaimExpiredHolds(eventId);
    const [grouped, activeHolds] = await Promise.all([
      // Un solo groupBy por (offerId, status): los totales se derivan en memoria.
      this.prisma.ticket.groupBy({
        by: ['offerId', 'status'],
        where: { eventId },
        _count: { _all: true },
      }),
      this.prisma.seatHold.count({
        where: { eventId, status: HoldStatus.ACTIVE, expiresAt: { gt: new Date() } },
      }),
    ]);

    const totals: Record<string, number> = {};
    const byOfferMap = new Map<string, { total: number; counts: Record<string, number> }>();
    let totalTickets = 0;

    for (const row of grouped) {
      const count = row._count._all;
      totalTickets += count;
      totals[row.status] = (totals[row.status] ?? 0) + count;
      const entry = byOfferMap.get(row.offerId) ?? { total: 0, counts: {} };
      entry.total += count;
      entry.counts[row.status] = (entry.counts[row.status] ?? 0) + count;
      byOfferMap.set(row.offerId, entry);
    }
    // Estados sin filas se emiten en 0 para que el cliente no tenga que adivinar.
    for (const status of Object.values(TicketStatus)) totals[status] ??= 0;

    const now = new Date();
    return {
      eventId,
      generatedAt: now.toISOString(),
      since: new Date(now.getTime() - STREAM_SAFETY_LAG_MS).toISOString(),
      totalTickets,
      totals,
      byOffer: [...byOfferMap.entries()].map(([offerId, v]) => ({ offerId, ...v })),
      activeHolds,
    };
  }

  /**
   * Detalle por asiento, paginado por keyset sobre la PK. Quien necesite pintar
   * el mapa completo debe recorrer las páginas, no pedir 45.000 filas de golpe.
   */
  async getSeatPage(
    eventId: string,
    opts: { cursor?: string; limit?: number; status?: TicketStatus } = {}
  ) {
    const limit = Math.min(Math.max(opts.limit ?? SEAT_PAGE_DEFAULT, 1), SEAT_PAGE_MAX);
    // Solo la primera página: barrer a media paginación movería asientos entre páginas ya leídas.
    if (!opts.cursor) await this.reclaimExpiredHolds(eventId);
    const rows = await this.prisma.ticket.findMany({
      where: {
        eventId,
        ...(opts.status ? { status: opts.status } : {}),
        ...(opts.cursor ? { id: { gt: opts.cursor } } : {}),
      },
      select: {
        id: true,
        seatId: true,
        offerId: true,
        status: true,
        section: true,
        row: true,
        seatNumber: true,
        // La app filtra «lugares accesibles» en el mapa con este dato.
        seat: { select: { accessible: true } },
      },
      orderBy: { id: 'asc' },
      take: limit + 1, // el extra sólo sirve para saber si hay más
    });
    const hasMore = rows.length > limit;
    const items = (hasMore ? rows.slice(0, limit) : rows).map(({ seat, ...t }) => ({
      ...t,
      accessible: !!seat?.accessible,
    }));
    return {
      eventId,
      items,
      limit,
      nextCursor: hasMore ? items[items.length - 1].id : null,
    };
  }

  /**
   * SSE de deltas, un productor por evento compartido con `shareReplay`.
   * Emite sólo lo que cambió desde la última marca (índice `Ticket(eventId, updatedAt)`).
   */
  streamAvailability(eventId: string): Observable<MessageEvent> {
    const existing = this.streams.get(eventId);
    if (existing) return existing;

    // Se declara antes para que `finalize` pueda comprobar que sigue siendo
    // ESTE stream el publicado, y no borrar por error uno recién creado.
    // El cursor lo crea `pollAvailabilityDelta` de forma perezosa: si el último
    // suscriptor se va justo antes de que otro se suscriba a la misma
    // referencia, shareReplay revive la fuente y el cursor debe re-sembrarse.
    // `finalize` lee `stream` cuando la fuente se desmonta, ya asignada.
    const stream: Observable<MessageEvent> = interval(STREAM_TICK_MS).pipe(
      concatMap(() => this.pollAvailabilityDelta(eventId)), // concatMap: nunca solapa consultas
      filter((payload): payload is StreamPayload => payload !== null),
      map((payload) => ({ data: JSON.stringify(payload) }) as MessageEvent),
      finalize(() => {
        // F1-08(4): al llegar refCount a cero se desmonta el productor y se
        // limpia el Map; si no, cada evento visitado fugaría un interval.
        if (this.streams.get(eventId) === stream) this.streams.delete(eventId);
        this.streamCursors.delete(eventId);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.streams.set(eventId, stream);
    return stream;
  }

  private async pollAvailabilityDelta(eventId: string): Promise<StreamPayload | null> {
    let state = this.streamCursors.get(eventId);
    if (!state) {
      // Arranca en el pasado inmediato: el cliente ya trae su snapshot.
      state = {
        since: new Date(Date.now() - STREAM_SAFETY_LAG_MS),
        boundaryIds: new Set(),
        lastEmitAt: Date.now(),
      };
      this.streamCursors.set(eventId, state);
    }

    try {
      const until = new Date(Date.now() - STREAM_SAFETY_LAG_MS);
      if (until <= state.since) return this.heartbeatIfDue(eventId, state);

      const sinceBefore = state.since;
      const rows = await this.prisma.ticket.findMany({
        where: { eventId, updatedAt: { gte: state.since, lte: until } },
        select: { id: true, seatId: true, offerId: true, status: true, updatedAt: true },
        orderBy: { updatedAt: 'asc' },
        take: STREAM_MAX_CHANGES,
      });
      const truncated = rows.length === STREAM_MAX_CHANGES;
      // `gte` reemite el borde; los ids ya vistos en ese milisegundo se filtran.
      const fresh = rows.filter((row) => !state.boundaryIds.has(row.id));

      if (rows.length) {
        const newest = rows[rows.length - 1].updatedAt;
        state.since = newest;
        state.boundaryIds = new Set(
          rows.filter((row) => row.updatedAt.getTime() === newest.getTime()).map((row) => row.id)
        );
        if (state.boundaryIds.size > STREAM_MAX_BOUNDARY_IDS) {
          // Carga masiva en el mismo milisegundo: preferimos avanzar (y quizá
          // duplicar un cambio, que es idempotente) antes que crecer sin tope.
          state.boundaryIds = new Set();
          state.since = new Date(newest.getTime() + 1);
        }
      } else {
        state.since = until;
        state.boundaryIds = new Set();
      }

      if (!fresh.length) return this.heartbeatIfDue(eventId, state);

      state.lastEmitAt = Date.now();
      return {
        type: 'delta',
        eventId,
        since: sinceBefore.toISOString(),
        until: state.since.toISOString(),
        truncated,
        changes: fresh.map((row) => ({
          id: row.id,
          seatId: row.seatId,
          offerId: row.offerId,
          status: row.status,
        })),
      };
    } catch (error) {
      // Nunca propagamos: un error corta el stream COMPARTIDO y provoca una
      // reconexión simultánea de todos los suscriptores del evento.
      this.logger.warn(`Delta poll failed for ${eventId}: ${(error as Error).message}`);
      return null;
    }
  }

  /** Latido periódico: sin él un evento tranquilo deja morir la conexión en los proxies. */
  private heartbeatIfDue(eventId: string, state: StreamCursor): StreamPayload | null {
    if (Date.now() - state.lastEmitAt < STREAM_HEARTBEAT_MS) return null;
    state.lastEmitAt = Date.now();
    return { type: 'heartbeat', eventId, at: new Date().toISOString() };
  }

  // ---------------------------------------------------------------------------
  // Reservas
  // ---------------------------------------------------------------------------

  async createHold(dto: {
    eventId: string;
    seatIds?: string[];
    offerId?: string;
    quantity?: number;
    userId?: string;
    sessionId?: string;
    channel?: SalesChannel;
    cashierId?: string;
    idempotencyKey?: string;
    /** Llamadas internas ya autorizadas (POS, layout) pueden saltar el tope por sesión. */
    skipSessionLimit?: boolean;
    /** Código de preventa o de socios; lo valida la ventana de venta. */
    accessCode?: string;
    /** La caja que vuelve a apartar sola con el cobro abierto: los apartados que reemplaza (conservan su reloj). */
    heredaDe?: string[];
  }): Promise<HoldCreateResult> {
    const idempotencyKey = dto.idempotencyKey?.trim() || undefined;
    const idempInflightKey = idempotencyKey ? `${dto.eventId}:${idempotencyKey}` : undefined;

    if (idempInflightKey) {
      const inflight = this.holdIdempotencyInflight.get(idempInflightKey);
      if (inflight) return inflight;

      const replay = await this.replayIdempotentHold(dto, idempotencyKey);
      if (replay) return replay;

      const promise = this.createHoldCore(dto, idempotencyKey).finally(() => {
        this.holdIdempotencyInflight.delete(idempInflightKey);
      });
      this.holdIdempotencyInflight.set(idempInflightKey, promise);
      return promise;
    }

    return this.createHoldCore(dto, undefined);
  }

  private async createHoldCore(
    dto: {
      eventId: string;
      seatIds?: string[];
      offerId?: string;
      quantity?: number;
      userId?: string;
      sessionId?: string;
      channel?: SalesChannel;
      cashierId?: string;
      skipSessionLimit?: boolean;
      accessCode?: string;
      heredaDe?: string[];
    },
    idempotencyKey: string | undefined
  ): Promise<HoldCreateResult> {
    const channel = dto.channel ?? SalesChannel.WEB;
    // Duplicar un asiento en la petición se auto-bloquearía contra el índice único.
    const seatIds = dto.seatIds?.length ? [...new Set(dto.seatIds)] : undefined;
    const quantity = seatIds?.length ?? dto.quantity ?? 0;

    if (!seatIds?.length && !(dto.offerId && dto.quantity)) {
      throw new BadRequestException('seatIds or offerId+quantity required');
    }
    const maxPerHold = isWebLikeChannel(channel)
      ? MAX_TICKETS_PER_HOLD_WEB
      : MAX_TICKETS_PER_HOLD_STAFF;
    if (quantity < 1 || quantity > maxPerHold) {
      throw new BadRequestException(`quantity must be between 1 and ${maxPerHold}`);
    }
    const desde = channel === SalesChannel.TAQUILLA ? await this.apartadoDesde(dto) : null;
    if (desde !== null && desde + TOPE_APARTADO_MS - Date.now() < MINIMO_PARA_TERMINAL_MS) {
      throw new ConflictException({
        statusCode: 409,
        code: HOLD_RENEW_LIMIT_CODE,
        message: 'Estos lugares ya llevan 45 minutos apartados. Cierra el cobro y ábrelo otra vez.',
      });
    }
    // Un asiento con apartado vencido es libre: se devuelve antes de intentar tomarlo (no depende del worker).
    await this.reclaimExpiredHolds(dto.eventId, { force: true });

    // Apartar por CANTIDAD en una zona con asientos numerados (tiendas y apps ya publicadas, taquilla, cortesías): el
    // apartado general solo toca boletos SIN asiento (otro comprador pudo elegir ese asiento), así que aquí se reparte
    // con el mismo «mejor lugar» del mapa, que solo toma asientos libres. No se rechaza: la venta sigue funcionando y
    // la respuesta lleva `seats`. Va ANTES de reservar cupo: el apartado por asientos ya lo reserva él.
    if (!seatIds?.length && dto.offerId && (await this.shouldDistributeBySeats(dto, quantity))) {
      const result = await this.createBestAvailableHold({
        eventId: dto.eventId,
        offerId: dto.offerId,
        quantity,
        maxQuantity: maxPerHold,
        sessionId: dto.sessionId,
        userId: dto.userId,
        channel,
        cashierId: dto.cashierId,
        skipSessionLimit: dto.skipSessionLimit,
        accessCode: dto.accessCode,
        heredaDe: dto.heredaDe,
        // Sin llave: esta llamada ya corre dentro de la protección de `createHold`, que la guarda abajo con la huella
        // de lo que se pidió (cantidad), no con los asientos que salieron.
      }).catch(async (error: unknown) => {
        // Mismo error que daba el apartado por cantidad cuando no alcanza (409 «Only N of M»): la web saca de ahí el
        // «Solo quedan N» y la taquilla (Android/iOS) solo reconoce «ocupado» con 409. No se cambia el contrato.
        if (
          error instanceof BadRequestException &&
          /Not enough tickets available/.test(error.message)
        ) {
          const free = await this.prisma.ticket.count({
            where: {
              eventId: dto.eventId,
              offerId: dto.offerId,
              seatId: { not: null },
              status: TicketStatus.AVAILABLE,
            },
          });
          throw new ConflictException(
            `Only ${free} of ${quantity} tickets available for this offer`
          );
        }
        throw error;
      });
      if (idempotencyKey) {
        const left = Math.max(1, Math.ceil((result.expiresAt.getTime() - Date.now()) / 1000));
        await this.persistIdempotentHold(dto, idempotencyKey, result, left);
      }
      return result;
    }

    // Se reserva cupo de sesión ANTES de tocar la BD; todo lo que venga después
    // va dentro del try para devolverlo si la reserva no llega a cuajar.
    // La ventana de venta se comprueba ANTES de tocar inventario: apartar fuera
    // de horario y descubrirlo al cobrar deja butacas retenidas por una compra
    // que nunca podrá completarse.
    // Además de la ventana, se aparta cupo de la fase activa: sin esto,
    // `allocationPercent` era una promesa que el producto hacía y no cumplía —
    // se podía vender el 100% en preventa y dejar la venta general sin nada.
    // El apartado es atómico en Redis, así que dos compras simultáneas obtienen
    // valores distintos y solo una puede cruzar el límite.
    const window = await this.saleWindow.assertSaleWindowOpenAndReserve(dto.eventId, {
      channel,
      quantity,
      code: dto.accessCode,
    });

    const plazo = await this.holdTtlForEvent(dto.eventId, channel);
    const ttl =
      desde === null
        ? plazo
        : Math.min(plazo, Math.floor((desde + TOPE_APARTADO_MS - Date.now()) / 1000));

    try {
      await this.assertSessionBudget(dto, channel, quantity, ttl);
    } catch (error) {
      await this.saleWindow.releasePhaseQuota(window.quota);
      throw error;
    }

    const expiresAt = new Date(Date.now() + ttl * 1000);
    const enCaja = channel === SalesChannel.TAQUILLA;
    let created = false;

    try {
      await this.quotas.assertAvailable(dto.eventId, channel, quantity);
      // El reloj heredado se escribe en la misma transacción que crea el apartado.
      const createdAt = desde === null ? undefined : new Date(desde);
      const result = seatIds?.length
        ? await this.createReservedSeatHold(dto, seatIds, channel, ttl, expiresAt, createdAt)
        : await this.createGeneralAdmissionHold(
            dto,
            dto.offerId!,
            quantity,
            channel,
            ttl,
            expiresAt,
            createdAt
          );
      created = true;
      // ENCARGO08_ATTACH_QUOTES: congela el total anunciado al apartar (PROFECO). En línea, sin precio guardado no hay
      // apartado. La caja lo conserva, con su idempotencia ya guardada: el reintento devuelve el mismo lugar.
      if (!enCaja) await this.attachQuotesOrRelease(result.holds);
      if (idempotencyKey) {
        await this.persistIdempotentHold(dto, idempotencyKey, result, ttl);
      }
      if (enCaja) await this.attachHoldQuotes(result.holds);
      return result;
    } catch (error) {
      // Cupo apartado que nunca llegó a ser hold: la reconciliación no lo vería
      // en la base, así que aquí sí hay que compensar a mano.
      await this.saleWindow.releasePhaseQuota(window.quota);
      // Si ya había apartado, soltarlo devolvió ese cupo de la sesión: no se devuelve dos veces.
      if (!created || enCaja) await this.refundSessionBudget(dto, channel, quantity);
      throw error;
    }
  }

  /**
   * Asiento numerado. El CAS `updateMany ... WHERE status = AVAILABLE` ya era
   * correcto; lo que faltaba (F1-12) es que TODA la reserva multiasiento fuera
   * atómica: antes, si fallaba el asiento k+1, los k anteriores quedaban HELD
   * con `SeatHold` huérfanos hasta expirar.
   */

  /** Un apartado sin su precio guardado no sirve: si falla, se suelta y el boleto vuelve a la venta. */
  private async attachQuotesOrRelease(holds: ApartadoSoltado[]) {
    try {
      await this.attachHoldQuotes(holds);
    } catch (error) {
      const { soltados } = await this.releaseLocked(holds.map((h) => h.id));
      for (const hold of holds) if (soltados.includes(hold.id)) await this.finishRelease(hold);
      throw error;
    }
  }

  /**
   * Precio final por hold al apartar: tope PROFECO si el dinámico sube después. `quote` es la foto completa con la que
   * `heldCeiling` calcula el tope; `quoted*` se queda como estaba para las cajas que no cotizan con el ensayo.
   */
  private async attachHoldQuotes(
    holds: Array<{ id: string; eventId: string; offerId: string | null }>
  ) {
    if (!holds.length) return;
    const eventId = holds[0].eventId;
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { organization: { select: { settings: true, commissionRate: true } } },
    });
    if (!event) return;
    let rates = ratesFromSettings(event.organization?.settings);
    if (this.chargeRules) rates = await this.chargeRules.enrich(rates, event);
    const offerIds = [...new Set(holds.map((h) => h.offerId).filter(Boolean))] as string[];
    const offers = await this.prisma.offer.findMany({
      where: { id: { in: offerIds } },
      select: {
        id: true,
        basePrice: true,
        totalQuantity: true,
        transferPrice: true,
        cashPrice: true,
      },
    });
    const byOffer = new Map(offers.map((o) => [o.id, Number(o.basePrice)]));
    const now = new Date();
    // Con la comisión del promotor: no cambia lo que paga el comprador, pero sí el desglose que congela la orden.
    const quoteRates = {
      ...rates,
      promoterCommissionRate: Number(event.organization?.commissionRate ?? 0),
    };
    const quotes = new Map(
      await Promise.all(
        offers.map(async (offer) => {
          const { multiplier } = event.enableDynamic
            ? await dynamicPrice(this.prisma, event, offer, now)
            : { multiplier: 1 };
          const rules = methodPriceRules(event, offer);
          return [
            offer.id,
            holdQuote(
              Number(offer.basePrice),
              multiplier,
              rules,
              ratesForOffer(quoteRates, offer.id)
            ),
          ] as const;
        })
      )
    );
    // Los apartados de una misma oferta llevan el mismo precio congelado: una escritura por oferta, no una por boleto.
    const porOferta = new Map<string, string[]>();
    for (const hold of holds) {
      if (!hold.offerId) continue;
      porOferta.set(hold.offerId, [...(porOferta.get(hold.offerId) ?? []), hold.id]);
    }
    await Promise.all(
      [...porOferta].map(async ([offerId, holdIds]) => {
        const base = byOffer.get(offerId);
        if (base == null) return;
        const b = priceBreakdown(base, rates, { offerId });
        await this.prisma.seatHold.updateMany({
          where: { id: { in: holdIds } },
          data: {
            quotedSubtotal: b.base,
            quotedFees: b.fees,
            quotedTaxes: b.taxes,
            quotedTotal: b.total,
            quote: quotes.get(offerId) as unknown as Prisma.InputJsonValue,
          },
        });
      })
    );
  }

  private async createReservedSeatHold(
    dto: {
      eventId: string;
      offerId?: string;
      userId?: string;
      sessionId?: string;
      cashierId?: string;
    },
    seatIds: string[],
    channel: SalesChannel,
    ttl: number,
    expiresAt: Date,
    createdAt?: Date
  ) {
    // Indexado por seatId, no por posición: si Redis está caído y degradamos,
    // el array quedaría desalineado respecto a los holds creados.
    const locks = new Map<string, { key: string; token: string }>();
    try {
      for (const seatId of seatIds) {
        const key = seatLockKey(dto.eventId, seatId);
        const token = randomUUID();
        const outcome = await this.redis.acquireLock(key, token, ttl);
        if (outcome === 'ACQUIRED') {
          locks.set(seatId, { key, token });
          continue;
        }
        if (outcome === 'TAKEN') {
          throw new SeatTakenException(`Seat ${seatId} held by another user`);
        }
        // UNAVAILABLE — decisión explícita, ya no un `if` silencioso.
        if (this.requireRedis()) {
          throw new ServiceUnavailableException(
            'Seat locking unavailable (Redis down). Retry in a few seconds.'
          );
        }
      }

      const holds = await this.prisma.$transaction(
        async (tx) => {
          const created = [];
          for (const seatId of seatIds) {
            // CAS en un solo viaje. El `findFirst` + `updateMany` anterior ya era
            // correcto, pero eran dos idas y vueltas por asiento DENTRO de la
            // transacción, alargando el tiempo con los row locks tomados justo
            // cuando 30.000 personas pelean por el mismo mapa.
            // La subconsulta acota a una fila; el `AND status = AVAILABLE` de
            // fuera es el CAS: bajo READ COMMITTED, si otra transacción tenía la
            // fila, Postgres reevalúa al desbloquear y devuelve 0 filas.
            const claimed = await tx.$queryRaw<Array<{ id: string; offerId: string }>>`
              UPDATE "Ticket"
                 SET status = 'HELD'::"TicketStatus", "updatedAt" = now()
               WHERE id = (
                 SELECT id FROM "Ticket"
                  WHERE "eventId" = ${dto.eventId}
                    AND "seatId" = ${seatId}
                    AND status = 'AVAILABLE'::"TicketStatus"
                  ORDER BY id
                    FOR UPDATE SKIP LOCKED
                  LIMIT 1
               )
                 AND status = 'AVAILABLE'::"TicketStatus"
              RETURNING id, "offerId"`;
            if (!claimed.length) throw new SeatTakenException(`Seat ${seatId} not available`);
            // La zona la decide el asiento, no el request: con un offerId ajeno
            // se cobraba un asiento caro al precio de una zona barata.
            if (dto.offerId && dto.offerId !== claimed[0].offerId) {
              throw new BadRequestException(
                `El asiento ${seatId} pertenece a otra zona; elige la zona de ese asiento`
              );
            }

            created.push(
              await tx.seatHold.create({
                data: {
                  eventId: dto.eventId,
                  seatId,
                  offerId: claimed[0].offerId,
                  userId: dto.userId,
                  sessionId: dto.sessionId,
                  channel,
                  cashierId: dto.cashierId,
                  quantity: 1,
                  expiresAt,
                  createdAt,
                },
              })
            );
          }
          return created;
        },
        { timeout: TX_TIMEOUT_MS, maxWait: TX_MAX_WAIT_MS }
      );

      // Ficha lateral: guarda el token para poder liberar el candado siendo su
      // dueño. Vive más que el hold para cubrir liberaciones tardías.
      await Promise.all(
        holds.map((hold) => {
          const lock = locks.get(hold.seatId);
          if (!lock) return Promise.resolve(false); // degradado sin Redis
          const meta: HoldMeta = { lockKey: lock.key, lockToken: lock.token };
          return this.redis.setJson(holdMetaKey(hold.id), meta, ttl + HOLD_META_TTL_MARGIN_SECONDS);
        })
      );

      return { holds, expiresAt };
    } catch (error) {
      // F1-12: sin esto los candados ya tomados quedaban retenidos hasta su TTL
      // aunque la transacción hubiera revertido.
      await this.releaseLocks(locks);
      throw this.translateUniqueViolation(error);
    }
  }

  /**
   * F1-02(a): admisión general con CAS real.
   *
   * Antes: `findMany` de N disponibles + `update` uno a uno por id, sin
   * revalidar el estado → dos peticiones simultáneas leían el mismo conjunto y
   * ambas "ganaban". Ahora un único UPDATE sobre los ids que elige un CTE con
   * FOR UPDATE SKIP LOCKED LIMIT n: las transacciones concurrentes se reparten
   * filas distintas sin bloquearse entre sí.
   *
   * El CTE va MATERIALIZED, y así en toda toma o soltura por cantidad: con
   * `WHERE id IN (SELECT … LIMIT n)` Postgres puede repetir la subconsulta por
   * cada fila y tomar más de n (inventory.ga-limit.db.spec.ts).
   */
  /**
   * ¿Esta petición por cantidad debe repartirse en asientos? Solo cuando la oferta NO tiene boletos sin asiento libres
   * suficientes y SÍ tiene asientos libres. Decide con el dato del boleto (`seatId`), no con el nombre ni el tipo de
   * zona: una oferta de admisión general, una pista, un evento sin plano o un recinto importado sin nivel ni tipo en sus
   * secciones tienen boletos sin asiento y se venden por cantidad como siempre. Si no hay asientos libres, tampoco se
   * reparte (el apartado general dirá cuántos quedan).
   */
  private async shouldDistributeBySeats(
    dto: { eventId: string; offerId?: string },
    quantity: number
  ): Promise<boolean> {
    const seatless = await this.prisma.ticket.findMany({
      where: {
        eventId: dto.eventId,
        offerId: dto.offerId,
        seatId: null,
        status: TicketStatus.AVAILABLE,
      },
      select: { id: true },
      // El cuerpo llega sin validar: «2» como texto no puede romper la consulta.
      take: Math.max(1, Math.trunc(Number(quantity)) || 1),
    });
    if (seatless.length >= quantity) return false;
    const seated = await this.prisma.ticket.findFirst({
      where: {
        eventId: dto.eventId,
        offerId: dto.offerId,
        seatId: { not: null },
        status: TicketStatus.AVAILABLE,
      },
      select: { id: true },
    });
    return !!seated;
  }

  private async createGeneralAdmissionHold(
    dto: { eventId: string; userId?: string; sessionId?: string; cashierId?: string },
    offerId: string,
    quantity: number,
    channel: SalesChannel,
    ttl: number,
    expiresAt: Date,
    createdAt?: Date
  ) {
    const { holds, ticketsByHold } = await this.prisma.$transaction(
      async (tx) => {
        const claimed = await tx.$queryRaw<Array<{ id: string }>>`
          WITH elegidos AS MATERIALIZED (
            SELECT id FROM "Ticket"
             WHERE "eventId" = ${dto.eventId}
               AND "offerId" = ${offerId}
               AND "seatId" IS NULL
               AND status = 'AVAILABLE'::"TicketStatus"
             ORDER BY id
               FOR UPDATE SKIP LOCKED
             LIMIT ${quantity}::int
          )
          UPDATE "Ticket" AS t
             SET status = 'HELD'::"TicketStatus", "updatedAt" = now()
            FROM elegidos
           WHERE t.id = elegidos.id
          RETURNING t.id`;

        if (claimed.length < quantity) {
          // Lanzar aborta la transacción: los boletos reclamados vuelven solos a
          // AVAILABLE por rollback, sin UPDATE compensatorio que pueda fallar.
          throw new ConflictException(
            `Only ${claimed.length} of ${quantity} tickets available for this offer`
          );
        }

        // Una fila de SeatHold por boleto (quantity: 1). El módulo de órdenes
        // deriva la cantidad del NÚMERO de holds, no de `hold.quantity`:
        // agruparlos en una sola fila facturaría un boleto en vez de N.
        // Todas las filas en una sola escritura: con la transacción abierta, cada ida y vuelta de más es tiempo que
        // los boletos pasan bloqueados y una conexión del pool ocupada.
        const created = await tx.seatHold.createManyAndReturn({
          data: claimed.map(() => ({
            eventId: dto.eventId,
            offerId,
            userId: dto.userId,
            sessionId: dto.sessionId,
            channel,
            cashierId: dto.cashierId,
            quantity: 1,
            expiresAt,
            createdAt,
          })),
        });
        if (created.length !== claimed.length) {
          // No debe pasar; si pasa, se aborta todo y los boletos vuelven solos por rollback.
          throw new Error(
            `Se tomaron ${claimed.length} boletos y se crearon ${created.length} apartados`
          );
        }
        const ticketsByHold = created.map((hold, i) => ({
          holdId: hold.id,
          ticketId: claimed[i].id,
        }));
        return { holds: created, ticketsByHold };
      },
      { timeout: TX_TIMEOUT_MS, maxWait: TX_MAX_WAIT_MS }
    );

    // F1-11: correlación hold → boleto concreto. `SeatHold` no tiene columna
    // para esto y el esquema es intocable en esta ola, así que la ficha va a
    // Redis. Si no está, `releaseHold` cae al modo por conteo (ver allí).
    await Promise.all(
      ticketsByHold.map((entry) =>
        this.redis.setJson(
          holdMetaKey(entry.holdId),
          { ticketIds: [entry.ticketId] } satisfies HoldMeta,
          ttl + HOLD_META_TTL_MARGIN_SECONDS
        )
      )
    );

    return { holds, expiresAt };
  }

  /**
   * «Mejor lugar» como PROPUESTA, sin apartar (Adam, 20-12-2026): la app enseña hasta 3 opciones en el mapa
   * («Fila F, 12–13, vista 92») y el comprador aparta la que quiera con `holds` y sus `seatIds`. Con
   * `accessible` solo propone butacas marcadas como accesibles. Solo lectura: no toca inventario.
   */
  async proposeBestSeats(dto: {
    eventId: string;
    offerId: string;
    quantity: number;
    accessible?: boolean;
    contiguous?: boolean;
    options?: number;
  }) {
    const quantity = Math.min(Math.max(Math.floor(Number(dto.quantity) || 1), 1), 12);
    const howMany = Math.min(Math.max(Math.floor(Number(dto.options) || 3), 1), 3);
    await this.reclaimExpiredHolds(dto.eventId);
    const offer = await this.prisma.offer.findFirst({
      where: {
        id: dto.offerId,
        eventId: dto.eventId,
        isAvailable: true,
        event: { status: { not: 'DRAFT' } },
      },
      select: { id: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');

    const seated = await this.prisma.ticket.findMany({
      where: { eventId: dto.eventId, offerId: dto.offerId, seatId: { not: null } },
      select: {
        id: true,
        seatId: true,
        section: true,
        row: true,
        seatNumber: true,
        status: true,
        seat: { select: { x: true, y: true, viewQuality: true, accessible: true } },
      },
    });
    if (!seated.length) {
      return { mode: 'GENERAL' as const, quantity, accessible: !!dto.accessible, options: [] };
    }
    const accessibleOf = new Map(seated.map((t) => [t.seatId!, !!t.seat?.accessible]));
    const candidates = seated.map((t) => ({
      ticketId: t.id,
      seatId: t.seatId!,
      section: t.section,
      row: t.row,
      seatNumber: t.seatNumber,
      x: t.seat?.x ?? null,
      y: t.seat?.y ?? null,
      viewQuality: t.seat?.viewQuality ?? null,
      available: t.status === TicketStatus.AVAILABLE && (!dto.accessible || !!t.seat?.accessible),
    }));
    const focal = stageFocalPoint(await this.stageOf(dto.eventId));
    const taken = await this.lockedSeats(
      dto.eventId,
      candidates.filter((c) => c.available).map((c) => c.seatId)
    );
    const options: Array<{
      seatIds: string[];
      seats: Array<{
        seatId: string;
        section: string | null;
        row: string | null;
        seatNumber: string | null;
        label: string;
        accessible: boolean;
      }>;
      viewScore: number;
      together: boolean;
      label: string;
    }> = [];
    for (let i = 0; i < howMany; i++) {
      const pool = candidates.map((c) => (taken.has(c.seatId) ? { ...c, available: false } : c));
      const pick = pickBestSeats(pool, quantity, focal, { contiguous: dto.contiguous });
      if (!pick) break;
      pick.seats.forEach((s) => taken.add(s.seatId));
      const first = pick.seats[0];
      const numbers = pick.seats.map((s) => s.seatNumber).filter(Boolean);
      options.push({
        seatIds: pick.seats.map((s) => s.seatId),
        seats: pick.seats.map((s) => ({
          seatId: s.seatId,
          section: s.section,
          row: s.row,
          seatNumber: s.seatNumber,
          label: [s.section, s.row, s.seatNumber].filter(Boolean).join(' · '),
          accessible: accessibleOf.get(s.seatId) ?? false,
        })),
        viewScore: Math.round(Math.max(0, pick.score) * 100),
        together: pick.contiguous,
        label: [
          first.section,
          first.row ? `Fila ${first.row}` : null,
          pick.contiguous && numbers.length > 1
            ? `${numbers[0]}–${numbers[numbers.length - 1]}`
            : numbers.join(', '),
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
    return { mode: 'RESERVED' as const, quantity, accessible: !!dto.accessible, options };
  }

  /**
   * Pick N best-available seats for an offer (contiguous same-row when possible),
   * or GA quantity holds when tickets have no seat.
   */
  async createBestAvailableHold(dto: {
    eventId: string;
    offerId: string;
    quantity: number;
    sessionId?: string;
    userId?: string;
    channel?: SalesChannel;
    cashierId?: string;
    contiguous?: boolean;
    /** Solo butacas marcadas como accesibles (igual que `proposeBestSeats`). En admisión general no aplica. */
    accessible?: boolean;
    skipSessionLimit?: boolean;
    idempotencyKey?: string;
    accessCode?: string;
    /** Tope de cantidad; 12 por omisión (el «mejor lugar» de la web). El apartado por cantidad en zona numerada manda el suyo. */
    maxQuantity?: number;
    heredaDe?: string[];
  }) {
    const quantity = Math.min(Math.max(dto.quantity || 1, 1), dto.maxQuantity ?? 12);
    await this.reclaimExpiredHolds(dto.eventId, { force: true });
    const offer = await this.prisma.offer.findFirst({
      where: { id: dto.offerId, eventId: dto.eventId, isAvailable: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');

    // Todas las butacas de la oferta (libres y ocupadas): las ocupadas cuentan para no dejar huecos sueltos.
    const seated = await this.prisma.ticket.findMany({
      where: { eventId: dto.eventId, offerId: dto.offerId, seatId: { not: null } },
      select: {
        id: true,
        seatId: true,
        section: true,
        row: true,
        seatNumber: true,
        status: true,
        seat: { select: { x: true, y: true, viewQuality: true, accessible: true } },
      },
    });
    // Con `accessible`, solo cuentan (y solo se eligen) las butacas accesibles; sin él, todas, como siempre.
    const eligible = (t: (typeof seated)[number]) => !dto.accessible || !!t.seat?.accessible;
    const freeSeated = seated.filter(
      (t) => t.status === TicketStatus.AVAILABLE && eligible(t)
    ).length;
    if (seated.length > 0 && freeSeated < quantity) {
      throw new BadRequestException('Not enough tickets available');
    }

    if (freeSeated >= quantity) {
      const focal = stageFocalPoint(await this.stageOf(dto.eventId));
      // Un asiento puede seguir AVAILABLE en la base y tener ya candado de otra persona: elegirlo daba 409 una y
      // otra vez con el mismo asiento hasta que vencía el candado.
      const taken = await this.lockedSeats(
        dto.eventId,
        seated
          .filter((t) => t.status === TicketStatus.AVAILABLE && eligible(t))
          .map((t) => t.seatId!)
      );
      const choose = (jitter = 0) =>
        pickBestSeats(
          seated.map((t) => ({
            ticketId: t.id,
            seatId: t.seatId!,
            section: t.section,
            row: t.row,
            seatNumber: t.seatNumber,
            x: t.seat?.x ?? null,
            y: t.seat?.y ?? null,
            viewQuality: t.seat?.viewQuality ?? null,
            available: t.status === TicketStatus.AVAILABLE && eligible(t) && !taken.has(t.seatId!),
          })),
          quantity,
          focal,
          { contiguous: dto.contiguous, jitter }
        );
      let pick = choose();
      if (!pick) throw new BadRequestException('Not enough tickets available');
      let result: HoldCreateResult;
      for (let attempt = 1; ; attempt++) {
        try {
          result = await this.createHold({
            eventId: dto.eventId,
            seatIds: pick.seats.map((t) => t.seatId),
            offerId: dto.offerId,
            sessionId: dto.sessionId,
            userId: dto.userId,
            channel: dto.channel,
            cashierId: dto.cashierId,
            skipSessionLimit: dto.skipSessionLimit,
            idempotencyKey: dto.idempotencyKey,
            accessCode: dto.accessCode,
            heredaDe: dto.heredaDe,
          });
          break;
        } catch (error) {
          if (!(error instanceof SeatTakenException) || attempt >= BEST_SEATS_ATTEMPTS) throw error;
          // Alguien se adelantó: se descartan esos lugares, se vuelven a mirar TODOS los candados (los de quienes ganaron
          // en este mismo instante) y se prueba con los siguientes mejores. Con varios compradores a la vez todos
          // calculan el mismo mejor bloque y solo uno gana por ronda: desde el segundo intento se añade ruido a la
          // puntuación para que cada quien pruebe un bloque distinto (hasta ser casi al azar), sin tocar el primero.
          pick.seats.forEach((t) => taken.add(t.seatId));
          const candidates = seated
            .filter((t) => t.status === TicketStatus.AVAILABLE && eligible(t))
            .map((t) => t.seatId!);
          (await this.lockedSeats(dto.eventId, candidates)).forEach((id) => taken.add(id));
          const next = choose(Math.min(1.5, 0.35 * attempt));
          if (!next) throw error;
          pick = next;
        }
      }
      const picked = pick.seats;
      return {
        ...result,
        seats: picked.map((t) => ({
          seatId: t.seatId,
          section: t.section,
          row: t.row,
          seatNumber: t.seatNumber,
          label: [t.section, t.row, t.seatNumber].filter(Boolean).join(' · '),
          accessible: !!seated.find((s) => s.seatId === t.seatId)?.seat?.accessible,
        })),
        mode: 'RESERVED' as const,
        /** Lo que se pidió: la app sabe que el filtro se aplicó. */
        accessible: !!dto.accessible,
        /** 0–100 dentro de la zona: 100 es el mejor lugar que tiene esta oferta. */
        viewScore: Math.round(Math.max(0, pick.score) * 100),
        together: pick.contiguous,
      };
    }

    const gaAvailable = await this.prisma.ticket.count({
      where: { eventId: dto.eventId, offerId: dto.offerId, status: TicketStatus.AVAILABLE },
    });
    if (gaAvailable < quantity) {
      throw new BadRequestException('Not enough tickets available');
    }

    const result = await this.createHold({
      eventId: dto.eventId,
      offerId: dto.offerId,
      quantity,
      sessionId: dto.sessionId,
      userId: dto.userId,
      channel: dto.channel,
      cashierId: dto.cashierId,
      skipSessionLimit: dto.skipSessionLimit,
      idempotencyKey: dto.idempotencyKey,
      accessCode: dto.accessCode,
      heredaDe: dto.heredaDe,
    });
    return {
      ...result,
      seats: [],
      mode: 'GA' as const,
      /** En admisión general no hay butacas que filtrar; se devuelve lo pedido para que la app no dude. */
      accessible: !!dto.accessible,
    };
  }

  /** Asientos con candado vigente de otra compra, aunque la base todavía los dé por libres. */
  private async lockedSeats(eventId: string, seatIds: string[]): Promise<Set<string>> {
    const locked = await this.redis.existingKeys(seatIds.map((id) => seatLockKey(eventId, id)));
    return new Set(seatIds.filter((id) => locked.has(seatLockKey(eventId, id))));
  }

  /** Escenario del plano publicado del evento (para el punto focal del «mejor lugar»). */
  private async stageOf(eventId: string): Promise<StageFocus | null> {
    const map = await this.prisma.eventSeatMap.findUnique({
      where: { eventId },
      select: { snapshotData: true },
    });
    const stage = (map?.snapshotData as { venue?: { stage?: Record<string, unknown> } } | null)
      ?.venue?.stage;
    if (!stage || typeof stage.x !== 'number' || typeof stage.y !== 'number') return null;
    return {
      x: stage.x,
      y: stage.y,
      width: typeof stage.width === 'number' ? stage.width : 0,
      depth:
        typeof stage.depth === 'number'
          ? stage.depth
          : typeof stage.height === 'number'
            ? stage.height
            : 0,
    };
  }

  // ---------------------------------------------------------------------------
  // Liberación
  // ---------------------------------------------------------------------------

  /**
   * @param requester cuando viene (llamadas desde HTTP) se exige propiedad.
   *   Las llamadas internas ya autorizadas (POS, cancelar orden) lo omiten.
   */
  /** Consulta del apartado propio, sin alargarlo: la app lo pregunta al reabrir el cobro. */
  async holdStatus(holdIds: unknown, quien: QuienPide) {
    const ids = idsDeApartados(holdIds);
    await this.assertTurnoAbierto(quien);
    return this.prisma.$transaction(async (tx) => {
      const holds = await apartadoPropio(tx, ids, quien);
      const pagando = await apartadosPagando(tx, ids);
      const { vence, tope } = await this.plazoDeApartados(tx, holds);
      return { ...this.apartadoVivo(ids, vence, tope), paying: pagando.length > 0 };
    });
  }

  /**
   * Alarga el MISMO apartado sin soltarlo (ver `renew-holds.ts`). Con las filas bloqueadas, como soltar y pagar: no se
   * cruzan. El CAS en el boleto (HELD) no cambia.
   */
  async renewHolds(holdIds: unknown, quien: QuienPide, opciones: { paraCobrar?: boolean } = {}) {
    const ids = idsDeApartados(holdIds);
    // Solo la caja, con la terminal a punto de abrirse: es un cobro real (un comprador no puede pedirlo).
    const paraCobrar = !!opciones.paraCobrar && 'caja' in quien;
    await this.assertTurnoAbierto(quien);
    const { holds, nuevo, tope } = await this.prisma.$transaction(
      async (tx) => {
        await bloquearApartados(tx, ids);
        const holds = await apartadoPropio(tx, ids, quien);
        const pagando = await apartadosPagando(tx, ids);
        if (pagando.length) throw asientoPagando(pagando);
        const { vence, tope, plazoMs, apartadoEn } = await this.plazoDeApartados(tx, holds);
        const ahora = Date.now();
        const nuevo = paraCobrar
          ? vencimientoParaCobro({ ahora, vence, apartadoEn, ventanaMs: PAGO_EN_CAJA_MS() })
          : nuevoVencimiento({ ahora, vence, apartadoEn, plazoMs });
        // Un cobro lo alargó más allá del tope de renovar y sigue vivo: se contesta tal cual, sin «ya no se puede alargar».
        if (nuevo === null && !paraCobrar && vence > tope) return { holds, nuevo: vence, tope };
        if (nuevo === null || (paraCobrar && nuevo - ahora < MINIMO_PARA_TERMINAL_MS)) {
          throw new ConflictException({
            statusCode: 409,
            code: HOLD_RENEW_LIMIT_CODE,
            message: paraCobrar
              ? 'Ya no queda tiempo para cobrar con terminal: quita los lugares y vuelve a apartarlos.'
              : 'Este apartado ya no se puede alargar. Termina la compra antes de que venza.',
            expiresAt: new Date(vence).toISOString(),
          });
        }
        await tx.seatHold.updateMany({
          // Solo alarga: un lugar de la misma venta con más tiempo se queda con el suyo.
          where: {
            id: { in: ids },
            status: HoldStatus.ACTIVE,
            expiresAt: { lt: new Date(nuevo) },
          },
          data: { expiresAt: new Date(nuevo) },
        });
        return { holds, nuevo, tope };
      },
      { timeout: TX_TIMEOUT_MS, maxWait: TX_MAX_WAIT_MS }
    );
    const vivo = this.apartadoVivo(ids, nuevo, tope);
    await this.alargarEnRedis(holds, Math.max(1, vivo.ttlSeconds));
    return vivo;
  }

  /** La caja solo pregunta por lo de un turno que sigue abierto. */
  private async assertTurnoAbierto(quien: QuienPide) {
    if (!('caja' in quien)) return;
    const turno = quien.caja.sessionId
      ? await this.prisma.posCashierSession.findFirst({
          where: { id: quien.caja.sessionId, cashierId: quien.caja.cashierId, status: 'ACTIVE' },
          select: { id: true },
        })
      : null;
    if (!turno) throw apartadoNoEsTuyo('Tu turno de caja ya no está abierto.');
  }

  private async plazoDeApartados(
    db: Prisma.TransactionClient,
    holds: Array<{ eventId: string; channel: SalesChannel; expiresAt: Date; createdAt: Date }>
  ) {
    const event = await db.event.findUnique({
      where: { id: holds[0]!.eventId },
      select: { holdExpiration: true },
    });
    const plazoMs = this.resolveHoldTtl(event?.holdExpiration, holds[0]!.channel) * 1000;
    const vence = Math.min(...holds.map((h) => h.expiresAt.getTime()));
    const apartadoEn = Math.min(...holds.map((h) => h.createdAt.getTime()));
    return { plazoMs, vence, apartadoEn, tope: topeDeRenovacion(apartadoEn, plazoMs) };
  }

  private apartadoVivo(holdIds: string[], vence: number, tope: number) {
    return {
      holdIds,
      expiresAt: new Date(vence),
      ttlSeconds: Math.max(0, Math.floor((vence - Date.now()) / 1000)),
      renewableUntil: new Date(Math.max(vence, tope)),
    };
  }

  /** El candado, la ficha y el cupo de la sesión duran lo mismo que el apartado alargado. Sin Redis no pasa nada. */
  private async alargarEnRedis(
    holds: Array<{ id: string; eventId: string; sessionId: string | null; channel: SalesChannel }>,
    segundos: number
  ) {
    await Promise.all(
      holds.map(async (hold) => {
        const meta = await this.fichaDe(hold.id);
        if (!meta) return;
        await this.redis
          .setJson(holdMetaKey(hold.id), meta, segundos + HOLD_META_TTL_MARGIN_SECONDS)
          .catch(this.sinRedis(hold.id));
        if (meta.lockKey && meta.lockToken) {
          await this.redis
            .refreshLock(meta.lockKey, meta.lockToken, segundos)
            .catch(this.sinRedis(hold.id));
        }
      })
    );
    const [primero] = holds;
    if (primero?.sessionId && isWebLikeChannel(primero.channel)) {
      await this.redis
        .expire(sessionBudgetKey(primero.eventId, primero.sessionId), segundos)
        .catch(this.sinRedis(primero.id));
    }
  }

  async releaseHold(
    holdId: string,
    requester?: {
      sessionId?: string;
      userId?: string;
      staff?: boolean;
      staffRole?: string;
      staffOrganizationId?: string | null;
    }
  ) {
    const hold = await this.prisma.seatHold.findUnique({ where: { id: holdId } });
    if (!hold) throw new NotFoundException('Hold not found');
    if (requester?.staff) {
      await this.assertStaffOwnsEvent(hold.eventId, requester);
      this.assertPuedeSoltar(requester, hold);
    } else if (requester) {
      this.assertHoldOwnership(hold, requester);
      if (hold.cashierId) {
        throw new ForbiddenException(
          'Este apartado lo hizo el personal: suéltalo desde el panel o la caja, con su motivo.'
        );
      }
    }
    // Lugares que ya están en una compra EN CURSO (orden PENDING con pago abierto o referencia entregada) no los suelta
    // quien los apartó ni una llamada interna sin solicitante (cancelar una orden FAILED desde el panel, taquilla que
    // pierde señal): se revenderían mientras esa orden sigue pagable. La orden los libera sola al vencer o al fallar.
    if (!requester?.staff && hold.orderId) {
      const inOrder = await this.prisma.order.findFirst({
        where: { id: hold.orderId, status: OrderStatus.PENDING },
        select: { id: true },
      });
      if (inOrder) return { released: false, reason: 'in_order' as const };
    }

    // CAS primero: si el hold ya fue CONVERTED (pagado) o RELEASED, no debemos
    // tocar sus boletos. El `update` incondicional anterior podía degradar un
    // hold ya convertido y devolver a la venta boletos de una orden viva.
    if (requester?.staff || hold.orderId) {
      // «Está pagando» (common/seat-paying.ts): el personal nunca se lo salta, y un apartado reclamado por una orden
      // se decide con la fila bloqueada para que soltar y pagar no se crucen.
      const { pagando, soltados } = await this.releaseLocked([holdId]);
      if (pagando.length) {
        if (requester?.staff) throw asientoPagando(pagando);
        return { released: false, reason: 'in_order' as const };
      }
      if (!soltados.includes(holdId)) return { released: false, reason: 'not_active' as const };
    } else {
      // `orderId: null` en el CAS: si entre la lectura de arriba y esta línea una orden reclamó el lugar, no se suelta.
      const claimed = await this.prisma.seatHold.updateMany({
        where: { id: holdId, status: HoldStatus.ACTIVE, orderId: null },
        data: { status: HoldStatus.RELEASED, releasedAt: new Date() },
      });
      if (claimed.count === 0) return { released: false, reason: 'not_active' as const };
    }

    await this.finishRelease(hold);
    return { released: true };
  }

  /**
   * Soltar varios desde panel o taquilla: todos o ninguno, en una sola transacción (apartados y boletos). Basta uno que
   * se esté pagando, que ya se haya vendido, que no exista o que no sea de quien lo pide (quien no administra) para que
   * no se toque nada; la respuesta dice cuáles lo impidieron. Lo ya soltado o vencido no estorba.
   */
  async releaseHoldsAsStaff(
    holdIds: string[],
    requester: StaffRequester,
    extra: {
      /** Los apartados de otra organización cuentan como inexistentes, aunque quien pida pueda verlos. */
      organizationId?: string;
      /** Queda en la bitácora dentro de la misma transacción, en la organización del evento. */
      bitacora?: BitacoraDeSoltar;
      /** Soltar sin motivo escrito: solo lo que este cajero apartó en alguno de sus turnos abiertos. */
      soloDeLaVenta?: { cashierId: string; sessionIds: string[] };
      /** La ruta por butacas: si una de estas ya se vendió, no se suelta ninguna. */
      asientos?: { eventId: string; seatIds: string[] };
    } = {}
  ) {
    const ids = [...new Set(holdIds)];
    const holds = await this.prisma.seatHold.findMany({
      where: {
        id: { in: ids },
        ...(extra.organizationId ? { event: { organizationId: extra.organizationId } } : {}),
      },
    });
    const alcance = holds.map((h) => h.id);
    for (const eventId of new Set(holds.map((h) => h.eventId))) {
      await this.assertStaffOwnsEvent(eventId, requester);
    }
    // Las fichas de Redis se leen antes: con las filas bloqueadas no se espera a nadie de fuera.
    const fichas = new Map(
      await Promise.all(holds.map(async (h) => [h.id, await this.fichaDe(h.id)] as const))
    );
    const quien = { role: requester.staffRole, userId: requester.userId };

    const resultado = await this.prisma.$transaction(
      async (tx) => {
        await bloquearApartados(tx, alcance);
        const actuales = await tx.seatHold.findMany({ where: { id: { in: alcance } } });
        const vivos = actuales.filter((h) => h.status === HoldStatus.ACTIVE);
        const pagando = await apartadosPagando(
          tx,
          vivos.map((h) => h.id)
        );
        const conPago = new Map(pagando.map((h) => [h.id, h.expiresAt]));
        const impiden: Array<Omit<Impedimento, 'lugar'>> = ids
          .filter((id) => !actuales.some((h) => h.id === id))
          .map((holdId) => ({ holdId, seatId: null, motivo: 'no_existe' as const }));
        for (const h of actuales) {
          const base = { holdId: h.id, seatId: h.seatId };
          if (h.status === HoldStatus.CONVERTED) impiden.push({ ...base, motivo: 'vendido' });
          if (h.status !== HoldStatus.ACTIVE) continue;
          const venta = extra.soloDeLaVenta;
          if (
            venta &&
            (h.cashierId !== venta.cashierId || !venta.sessionIds.includes(h.sessionId ?? ''))
          ) {
            impiden.push({ ...base, motivo: 'fuera_de_su_venta' });
          } else if (!puedeSoltarEste(quien, h)) impiden.push({ ...base, motivo: 'de_otro' });
          else if (conPago.has(h.id)) {
            impiden.push({ ...base, motivo: 'pagando', venceEn: conPago.get(h.id)!.toISOString() });
          }
        }
        if (extra.asientos?.seatIds.length) {
          // Dentro de la transacción: con el apartado bloqueado, un cobro no puede venderlo a media operación.
          const vendidas = await tx.ticket.findMany({
            where: {
              eventId: extra.asientos.eventId,
              seatId: { in: extra.asientos.seatIds },
              status: { in: ['SOLD', 'USED', 'TRANSFERRED', 'RESOLD'] },
            },
            select: { seatId: true },
          });
          for (const { seatId } of vendidas) {
            if (!impiden.some((i) => i.seatId === seatId)) {
              impiden.push({ holdId: '', seatId, motivo: 'vendido' });
            }
          }
        }
        if (impiden.length) return { impiden, soltados: [] as typeof vivos };

        if (vivos.length) {
          await tx.seatHold.updateMany({
            where: { id: { in: vivos.map((h) => h.id) }, status: HoldStatus.ACTIVE },
            data: { status: HoldStatus.RELEASED, releasedAt: new Date() },
          });
        }
        // Uno por uno: en admisión general dos a la vez elegirían los mismos boletos.
        for (const hold of vivos) {
          await this.devolverBoletos(hold, fichas.get(hold.id) ?? null, tx);
        }
        if (extra.bitacora && vivos.length) {
          await this.anotarSoltados(tx, vivos, requester, extra.bitacora);
        }
        return { impiden, soltados: vivos };
      },
      { timeout: 20_000 }
    );
    if (resultado.impiden.length) throw await this.noSeSuelta(resultado.impiden);

    for (const hold of resultado.soltados) {
      await this.limpiarApartado(hold, fichas.get(hold.id) ?? null);
    }
    return { released: resultado.soltados.length, holdIds: resultado.soltados.map((h) => h.id) };
  }

  /** Quién soltó qué y por qué: se escribe o se suelta las dos cosas, nunca una sola. */
  private async anotarSoltados(
    tx: Prisma.TransactionClient,
    soltados: Array<{ id: string; eventId: string }>,
    requester: StaffRequester,
    bitacora: BitacoraDeSoltar
  ) {
    const eventos = await tx.event.findMany({
      where: { id: { in: soltados.map((h) => h.eventId) } },
      select: { id: true, organizationId: true },
    });
    for (const organizationId of new Set(eventos.map((e) => e.organizationId))) {
      const holdIds = soltados
        .filter((h) =>
          eventos.some((e) => e.id === h.eventId && e.organizationId === organizationId)
        )
        .map((h) => h.id);
      await tx.auditEvent.create({
        data: {
          organizationId,
          userId: requester.userId,
          action: bitacora.action,
          entityType: 'SeatHold',
          entityId: holdIds[0],
          metadata: {
            holdIds,
            role: requester.staffRole ?? null,
            reason: bitacora.reason,
            ...(bitacora.category ? { category: bitacora.category } : {}),
            ...bitacora.datos,
          },
        },
      });
    }
  }

  /** El «no» de un lote, diciendo cada lugar que lo impidió. Con uno pagando, la forma de «Está pagando». */
  private async noSeSuelta(impiden: Array<Omit<Impedimento, 'lugar'>>) {
    const seatIds = impiden.map((i) => i.seatId).filter((id): id is string => !!id);
    const butacas = seatIds.length
      ? await this.prisma.seat.findMany({
          where: { id: { in: seatIds } },
          select: { id: true, label: true, section: { select: { name: true } } },
        })
      : [];
    const nombres = new Map(butacas.map((s) => [s.id, `${s.section.name} ${s.label}`]));
    const impedimentos: Impedimento[] = impiden.map((i) => ({
      ...i,
      lugar:
        i.motivo === 'no_existe'
          ? 'un apartado que ya no existe'
          : i.seatId
            ? (nombres.get(i.seatId) ?? 'un lugar')
            : 'un apartado de admisión general',
    }));
    const frases = impedimentos.slice(0, 6).map((i) => `${i.lugar} ${PORQUE_NO[i.motivo]}`);
    if (impedimentos.length > 6) frases.push(`y ${impedimentos.length - 6} más`);
    const message = `No se soltó nada: ${frases.join('; ')}.`;

    const pagando = impedimentos.filter((i) => i.motivo === 'pagando');
    if (pagando.length) {
      const error = asientoPagando(
        pagando.map((i) => ({ id: i.holdId, expiresAt: new Date(i.venceEn!) }))
      );
      return new ConflictException({
        ...(error.getResponse() as object),
        message,
        impedimentos,
      });
    }
    if (impedimentos.some((i) => i.motivo === 'fuera_de_su_venta')) {
      return new BadRequestException({
        statusCode: 400,
        code: 'RELEASE_REASON_REQUIRED',
        message,
        impedimentos,
      });
    }
    if (impedimentos.some((i) => i.motivo === 'vendido')) {
      return new ConflictException({
        statusCode: 409,
        code: 'SEAT_SOLD',
        message,
        impedimentos,
      });
    }
    const Tipo = impedimentos.some((i) => i.motivo === 'de_otro')
      ? ForbiddenException
      : NotFoundException;
    return new Tipo({ message, impedimentos });
  }

  private assertPuedeSoltar(requester: StaffRequester, hold: { cashierId: string | null }) {
    if (!puedeSoltarEste({ role: requester.staffRole, userId: requester.userId }, hold)) {
      throw new ForbiddenException(SOLO_LO_SUYO);
    }
  }

  /** Marca RELEASED todos o ninguno, con las filas bloqueadas: si alguno está pagando no se toca nada. */
  private releaseLocked(holdIds: string[]) {
    return this.prisma.$transaction(async (tx) => {
      await bloquearApartados(tx, holdIds);
      const pagando = await apartadosPagando(tx, holdIds);
      if (pagando.length) return { pagando, soltados: [] as string[] };
      const vivos = await tx.seatHold.findMany({
        where: { id: { in: holdIds }, status: HoldStatus.ACTIVE },
        select: { id: true },
      });
      const soltados = vivos.map((h) => h.id);
      if (soltados.length) {
        await tx.seatHold.updateMany({
          where: { id: { in: soltados }, status: HoldStatus.ACTIVE },
          data: { status: HoldStatus.RELEASED, releasedAt: new Date() },
        });
      }
      return { pagando, soltados };
    });
  }

  /**
   * Si los boletos no logran volver a la venta, el apartado regresa a ACTIVE ya vencido para que el barrido lo termine:
   * un RELEASED con su boleto en HELD no lo recoge nadie.
   */
  private async finishRelease(hold: Parameters<InventoryService['afterRelease']>[0]) {
    try {
      await this.afterRelease(hold);
    } catch (error) {
      await this.prisma.seatHold.updateMany({
        where: { id: hold.id, status: HoldStatus.RELEASED },
        data: { status: HoldStatus.ACTIVE, releasedAt: null, expiresAt: new Date() },
      });
      throw error;
    }
  }

  /** Lo que sigue a marcar RELEASED: candado y ficha en Redis, boletos de vuelta a la venta y lista de espera. */
  private async afterRelease(hold: ApartadoSoltado) {
    const meta = await this.fichaDe(hold.id);
    await this.devolverBoletos(hold, meta);
    await this.limpiarApartado(hold, meta);
  }

  /** Redis caído no puede dejar el boleto retenido: la ficha y el candado expiran solos. */
  private sinRedis(holdId: string) {
    return (error: unknown) => {
      this.logger.warn(
        `Soltar ${holdId}: Redis no respondió: ${error instanceof Error ? error.message : error}`
      );
      return null;
    };
  }

  private fichaDe(holdId: string) {
    return this.redis.getJson<HoldMeta>(holdMetaKey(holdId)).catch(this.sinRedis(holdId));
  }

  /** Los boletos retenidos por el apartado vuelven a la venta. */
  private async devolverBoletos(
    hold: ApartadoSoltado,
    meta: HoldMeta | null,
    db: Prisma.TransactionClient = this.prisma
  ) {
    if (hold.seatId) {
      await db.ticket.updateMany({
        where: { eventId: hold.eventId, seatId: hold.seatId, status: TicketStatus.HELD },
        data: { status: TicketStatus.AVAILABLE },
      });
    } else if (hold.offerId) {
      await this.releaseGeneralAdmissionTickets(hold, meta, db);
    }
  }

  private async limpiarApartado(hold: ApartadoSoltado, meta: HoldMeta | null) {
    const sinRedis = this.sinRedis(hold.id);
    // Sin ficha no borramos el candado a ciegas (F1-15): borraríamos el de otro. Vive en el mismo Redis que la ficha,
    // así que si la ficha no está el candado tampoco; en el peor caso expira solo por TTL.
    if (hold.seatId && meta?.lockKey && meta.lockToken) {
      await this.redis.releaseLock(meta.lockKey, meta.lockToken).catch(sinRedis);
    }
    await this.redis.del(holdMetaKey(hold.id)).catch(sinRedis);
    if (hold.sessionId && isWebLikeChannel(hold.channel)) {
      await this.redis
        .decrement(sessionBudgetKey(hold.eventId, hold.sessionId), hold.quantity)
        .catch(sinRedis);
    }

    void this.waitlist.notifyBatch(hold.eventId, 5).catch(() => undefined);
  }

  /**
   * F1-11: antes se liberaba *cualquier* boleto HELD del offer, que podía ser
   * el de otro comprador a mitad de pago.
   *
   * Camino preferente: la ficha en Redis dice EXACTAMENTE qué boleto reclamó
   * este hold, así que la liberación es precisa.
   *
   * LIMITACIÓN: si la ficha no está (Redis caído o purgado) no hay forma de
   * reconstruir la correlación — `SeatHold` no tiene columna de boletos y el
   * esquema está fuera de alcance en esta ola. El respaldo libera exactamente
   * `hold.quantity` boletos HELD del offer con LIMIT vía subconsulta, eligiendo
   * los de `updatedAt` más antiguo (los retenidos hace más tiempo, es decir los
   * que con mayor probabilidad ya venían de un hold vencido). Garantiza el
   * CONTEO correcto, no la identidad. La solución definitiva es una columna
   * `SeatHold.ticketIds` o una tabla puente hold↔ticket.
   */
  private async releaseGeneralAdmissionTickets(
    hold: { eventId: string; offerId: string | null; quantity: number },
    meta: HoldMeta | null,
    db: Prisma.TransactionClient = this.prisma
  ) {
    let remaining = hold.quantity;
    if (meta?.ticketIds?.length) {
      const freed = await db.ticket.updateMany({
        where: { id: { in: meta.ticketIds }, eventId: hold.eventId, status: TicketStatus.HELD },
        data: { status: TicketStatus.AVAILABLE },
      });
      // Los boletos de admisión general son intercambiables: la liquidación de otra orden pudo tomar el que este apartado
      // tenía anotado (cualquier HELD de la oferta sirve) y dejar SU boleto atorado en HELD sin apartado. Lo que no se
      // pudo soltar por id se suelta por conteo, o ese inventario se perdía para siempre.
      remaining = Math.max(meta.ticketIds.length - freed.count, 0);
      if (remaining === 0) return;
    }

    await db.$executeRaw`
      WITH elegidos AS MATERIALIZED (
        SELECT id FROM "Ticket"
         WHERE "eventId" = ${hold.eventId}
           AND "offerId" = ${hold.offerId}
           AND "seatId" IS NULL
           AND status = 'HELD'::"TicketStatus"
         ORDER BY "updatedAt" ASC
           FOR UPDATE SKIP LOCKED
         LIMIT ${remaining}::int
      )
      UPDATE "Ticket" AS t
         SET status = 'AVAILABLE'::"TicketStatus", "updatedAt" = now()
        FROM elegidos
       WHERE t.id = elegidos.id`;
  }

  /**
   * Liberación administrativa acotada a la propia organización.
   *
   * `assertHoldOwnership` salía con `return` en cuanto el solicitante era
   * personal, así que cualquier cuenta con rol de taquilla podía liberar holds
   * de eventos de OTRO promotor — devolviendo a la venta butacas ajenas en
   * pleno onsale. Sólo SUPER_ADMIN atraviesa organizaciones (F2-08).
   */
  private async assertStaffOwnsEvent(
    eventId: string,
    requester: { staffRole?: string; staffOrganizationId?: string | null }
  ) {
    if (requester.staffRole === 'SUPER_ADMIN') return;

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true },
    });
    if (!event) throw new NotFoundException('Event not found');

    if (!requester.staffOrganizationId || requester.staffOrganizationId !== event.organizationId) {
      throw new ForbiddenException('El hold pertenece a otra organización');
    }
  }

  private assertHoldOwnership(
    hold: { sessionId: string | null; userId: string | null },
    requester: { sessionId?: string; userId?: string; staff?: boolean }
  ) {
    if (requester.staff) return;
    if (requester.userId && hold.userId && hold.userId === requester.userId) return;
    if (requester.sessionId && hold.sessionId && hold.sessionId === requester.sessionId) return;
    // F1-13b: sin esto `DELETE /inventory/holds/:id` liberaba el hold de cualquiera.
    throw new ForbiddenException(
      'Este apartado es de otra persona: solo lo suelta quien lo apartó o administración, con su motivo.'
    );
  }

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------

  private async releaseLocks(locks: Map<string, { key: string; token: string }>) {
    await Promise.all(
      [...locks.values()].map((lock) => this.redis.releaseLock(lock.key, lock.token))
    );
  }

  /**
   * El índice único parcial `SeatHold_active_seat_unique` rechaza en BD un
   * segundo hold ACTIVE sobre la misma butaca. Sin traducir, Prisma P2002
   * saldría como 500; es un conflicto de negocio, no un fallo del servidor.
   */
  private translateUniqueViolation(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return new ConflictException('Seat already held by another user');
    }
    return error;
  }

  private async assertSessionBudget(
    dto: { eventId: string; sessionId?: string; skipSessionLimit?: boolean },
    channel: SalesChannel,
    quantity: number,
    ttl: number
  ) {
    if (dto.skipSessionLimit || !isWebLikeChannel(channel) || !dto.sessionId) return;
    const key = sessionBudgetKey(dto.eventId, dto.sessionId);
    const total = await this.redis.incrementWithTtl(key, quantity, ttl);
    if (total === null) return; // Redis caído: el límite es anti-abuso, no invariante
    if (total > MAX_ACTIVE_TICKETS_PER_SESSION) {
      await this.redis.decrement(key, quantity);
      throw new ConflictException(
        `Session hold limit reached: máximo ${MAX_ACTIVE_TICKETS_PER_SESSION} boletos ` +
          'apartados a la vez. Completa o libera los actuales antes de apartar más.'
      );
    }
  }

  private async refundSessionBudget(
    dto: { eventId: string; sessionId?: string; skipSessionLimit?: boolean },
    channel: SalesChannel,
    quantity: number
  ) {
    if (dto.skipSessionLimit || !isWebLikeChannel(channel) || !dto.sessionId) return;
    await this.redis.decrement(sessionBudgetKey(dto.eventId, dto.sessionId), quantity);
  }

  /** Huella estable del cuerpo de la reserva para detectar reutilización indebida de la clave. */
  private holdRequestFingerprint(dto: { seatIds?: string[]; offerId?: string; quantity?: number }) {
    const seatIds = dto.seatIds?.length ? [...new Set(dto.seatIds)].sort() : [];
    return JSON.stringify({
      seatIds,
      offerId: dto.offerId ?? null,
      quantity: dto.quantity ?? null,
    });
  }

  /** Reintento con la misma Idempotency-Key: devuelve los holds vivos ya creados. */
  private async replayIdempotentHold(
    dto: {
      eventId: string;
      seatIds?: string[];
      offerId?: string;
      quantity?: number;
    },
    idempotencyKey: string
  ): Promise<HoldCreateResult | null> {
    const cached = await this.redis.getJson<StoredHoldIdempotency>(
      holdIdempotencyKey(dto.eventId, idempotencyKey)
    );
    if (!cached) return null;

    const fingerprint = this.holdRequestFingerprint(dto);
    if (cached.fingerprint !== fingerprint) {
      throw new ConflictException('Idempotency-Key reused with a different hold request');
    }

    const now = new Date();
    const holds = await this.prisma.seatHold.findMany({
      where: {
        id: { in: cached.holdIds },
        eventId: dto.eventId,
        status: HoldStatus.ACTIVE,
        expiresAt: { gt: now },
      },
    });
    if (holds.length !== cached.holdIds.length) return null;

    // El vencimiento es el de la base: renovar alarga el mismo apartado y la copia guardada se quedaría vieja.
    const vence = holds.map((h) => h.expiresAt?.getTime()).filter((t): t is number => !!t);
    const expiresAt = vence.length ? new Date(Math.min(...vence)) : new Date(cached.expiresAt);
    return { holds, expiresAt };
  }

  private async persistIdempotentHold(
    dto: { eventId: string; seatIds?: string[]; offerId?: string; quantity?: number },
    idempotencyKey: string,
    result: HoldCreateResult,
    ttlSeconds: number
  ) {
    const payload: StoredHoldIdempotency = {
      fingerprint: this.holdRequestFingerprint(dto),
      holdIds: result.holds.map((h) => h.id),
      expiresAt: result.expiresAt.toISOString(),
    };
    await this.redis.setJson(
      holdIdempotencyKey(dto.eventId, idempotencyKey),
      payload,
      ttlSeconds + HOLD_META_TTL_MARGIN_SECONDS
    );
  }
}
