import { BuyerOutreachModule } from './modules/buyer-outreach/buyer-outreach.module';
import { FavoritesModule } from './modules/favorites/favorites.module';
import { FollowsModule } from './modules/follows/follows.module';
import { SaleAlertsModule } from './modules/sale-alerts/sale-alerts.module';
import { PushDevicesModule } from './modules/push-devices/push-devices.module';
import { AppConfigModule } from './modules/app-config/app-config.module';
import { Logger, Module } from '@nestjs/common';
import { clientIp } from './common/client-ip';
import { rateLimit } from './rate-limit';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bull';
import {
  ThrottlerGuard,
  ThrottlerModule,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import {
  PrismaModule,
  CommonModule,
  TenantModule,
  AuthModule,
  DiscoveryModule,
  InventoryModule,
  PricingModule,
  OrdersModule,
  PaymentModule,
  ResaleModule,
  FraudModule,
  AnalyticsModule,
  AdminModule,
  NotificationModule,
  AccessModule,
  SeatMapping3DModule,
  EventManagementModule,
  ChannelManagementModule,
  TaquillaPosModule,
  ImpresionModule,
  LayoutManagementModule,
  SearchModule,
  ReportingModule,
  CampaignExecutionModule,
  VenueLayoutModule,
  OrganizationModule,
  PlatformSuperModule,
  WaitlistModule,
  SalesHistoryModule,
  TicketTransferModule,
  PartnersModule,
  BillingModule,
  SeasonModule,
  MetricsModule,
  MembershipsModule,
} from './modules';
import { TrackingLinksModule } from './modules/tracking-links/tracking-links.module';
import { SmartSearchModule } from './modules/smart-search/smart-search.module';
import { AutomationModule } from './modules/automation/automation.module';
import { ClientHubModule } from './modules/client-hub/client-hub.module';
import { EventAiModule } from './modules/event-ai/event-ai.module';
import { HoldMapModule } from './modules/hold-map/hold-map.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

const throttlerLogger = new Logger('ThrottlerStorage');

/** Entero positivo desde el entorno, con default si falta o es basura. */
function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Evita inundar el log cuando Redis falla en cada petición del onsale. */
function makeThrottledWarn(intervalMs = 30_000) {
  let lastAt = 0;
  return (message: string) => {
    const now = Date.now();
    if (now - lastAt < intervalMs) return false;
    lastAt = now;
    throttlerLogger.warn(message);
    return true;
  };
}

/**
 * Almacén de rate limiting que sobrevive a una caída de Redis.
 *
 * Sin este envoltorio, cualquier error de Redis se propaga desde ThrottlerGuard
 * y convierte TODAS las peticiones en 500. En un onsale eso es peor que perder
 * temporalmente el límite: se abre (fail-open) y se deja constancia ruidosa.
 */
class ResilientThrottlerStorage implements ThrottlerStorage {
  private degraded = false;
  private readonly warnDegraded = makeThrottledWarn();

  constructor(private readonly delegate: ThrottlerStorage) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string
  ) {
    try {
      const record = await this.delegate.increment(key, ttl, limit, blockDuration, throttlerName);
      if (this.degraded) {
        this.degraded = false;
        throttlerLogger.log(
          'Redis recuperado: el rate limiting vuelve a ser global entre réplicas.'
        );
      }
      return record;
    } catch (error) {
      this.degraded = true;
      this.warnDegraded(
        `Redis no responde al contar peticiones (${(error as Error).message}). ` +
          'El rate limiting queda ABIERTO mientras dure el fallo.'
      );
      return {
        totalHits: 1,
        timeToExpire: Math.ceil(ttl / 1000),
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }
}

/**
 * Almacenamiento compartido del rate limiting (F1-19 / F2-21).
 *
 * El almacén por defecto de @nestjs/throttler vive en la memoria del proceso:
 * con N réplicas el límite efectivo se multiplica por N y se reinicia en cada
 * despliegue. Eso vacía de contenido el límite de login (@Throttle en
 * auth.controller), que es la única defensa contra fuerza bruta.
 *
 * Si Redis no está disponible al arrancar se degrada a memoria, pero NUNCA en
 * silencio: se deja un warning explícito en el log.
 */
async function createThrottlerStorage(): Promise<ThrottlerStorage | undefined> {
  const url = process.env.REDIS_URL;
  if (!url) {
    throttlerLogger.warn(
      'REDIS_URL no está definido — rate limiting DEGRADADO a memoria del proceso. ' +
        'Con varias réplicas el límite real es N veces el configurado.'
    );
    return undefined;
  }

  try {
    // `require` diferido a propósito: si el paquete no está instalado o Redis no
    // responde, el API arranca igualmente en modo degradado en vez de entrar en
    // crash-loop justo antes de un onsale.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ioredis = require('ioredis');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { ThrottlerStorageRedisService } = require('@nest-lab/throttler-storage-redis');
    const RedisClient = ioredis.Redis ?? ioredis.default ?? ioredis;

    const client = new RedisClient(url, {
      lazyConnect: true,
      connectTimeout: envInt('THROTTLE_REDIS_CONNECT_TIMEOUT_MS', 5_000),
      // Falla rápido en vez de dejar la petición colgada esperando a Redis.
      maxRetriesPerRequest: 2,
      retryStrategy: (attempt: number) => Math.min(attempt * 200, 3_000),
    });

    // Sin listener de 'error', un fallo de ioredis tumba el proceso entero.
    const warnClient = makeThrottledWarn();
    client.on('error', (error: Error) => {
      warnClient(`Redis (rate limiting): ${error.message}`);
    });

    await client.connect();
    await client.ping();

    throttlerLogger.log('Rate limiting sobre Redis: límite global y compartido entre réplicas.');
    return new ResilientThrottlerStorage(new ThrottlerStorageRedisService(client));
  } catch (error) {
    throttlerLogger.warn(
      `Redis no disponible para el rate limiting (${(error as Error).message}) — ` +
        'DEGRADANDO a memoria del proceso. El límite deja de ser global entre réplicas ' +
        'y el límite de login pierde eficacia como defensa de fuerza bruta.'
    );
    return undefined;
  }
}

async function createThrottlerOptions(): Promise<ThrottlerModuleOptions> {
  const storage = await createThrottlerStorage();

  return {
    throttlers: [
      {
        // Ráfaga: amortigua el pico del minuto 1 (bots y refrescos compulsivos)
        // sin castigar la navegación normal.
        name: 'burst',
        ttl: envInt('THROTTLE_BURST_TTL_MS', 1_000),
        limit: rateLimit(
          envInt('THROTTLE_BURST_LIMIT', 10),
          envInt('THROTTLE_READ_BURST_LIMIT', 100)
        ),
      },
      {
        // El nombre 'default' es obligatorio: los @Throttle({ default: … }) de
        // login y del PIN de taquilla sobrescriben precisamente este nivel.
        name: 'default',
        ttl: envInt('THROTTLE_TTL_MS', 60_000),
        limit: rateLimit(envInt('THROTTLE_LIMIT', 120), envInt('THROTTLE_READ_LIMIT', 1_200)),
      },
    ],
    // Las sondas de salud nunca se limitan: un 429 al balanceador saca la
    // réplica de rotación en mitad del onsale.
    skipIf: (context) => {
      const request = context.switchToHttp().getRequest();
      const path: string = request?.originalUrl ?? request?.url ?? '';
      return (
        path.startsWith('/api/v1/health') ||
        path.startsWith('/api/v1/ready') ||
        path.startsWith('/api/v1/metrics/prometheus')
      );
    },
    // Por comprador, no por la IP del servidor de la tienda (ver `clientIp`).
    getTracker: (req: Record<string, unknown>) => clientIp(req as Parameters<typeof clientIp>[0]),
    ...(storage ? { storage } : {}),
  };
}

/** Descompone REDIS_URL en host/puerto/credenciales para poder añadir opciones. */
function parseRedisUrl(raw?: string): {
  host: string;
  port: number;
  password?: string;
  db?: number;
} {
  const fallback = { host: '127.0.0.1', port: 6379 };
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    const db = url.pathname.replace('/', '');
    return {
      host: url.hostname || fallback.host,
      port: Number(url.port) || fallback.port,
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      ...(db ? { db: Number(db) } : {}),
    };
  } catch {
    return fallback;
  }
}
import { PromoterPortalModule } from './modules/promoter-portal/promoter-portal.module';

@Module({
  imports: [
    // Config
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env', '../../.env'],
    }),
    // forRootAsync porque el almacén de Redis se resuelve en el arranque y
    // puede degradar a memoria. Dos niveles: sostenido (120/min) y de ráfaga
    // (10/s); las lecturas públicas de la tienda tienen un techo más amplio
    // (`rate-limit.ts`). Las rutas sensibles a fuerza bruta (login, PIN de
    // taquilla) siguen fijando su propio @Throttle({ default: … }) más estricto.
    ThrottlerModule.forRootAsync({
      useFactory: createThrottlerOptions,
    }),

    CommonModule,
    TenantModule,
    PrismaModule,
    /**
     * Cola de trabajos.
     *
     * `maxRetriesPerRequest: 1` y `enableOfflineQueue: false` a propósito: con
     * los valores por defecto de ioredis (20 reintentos con espera creciente y
     * cola en memoria), encolar un correo con Redis caído tarda decenas de
     * segundos ANTES de fallar, y durante ese tiempo la petición de compra se
     * queda bloqueada aunque el cobro ya esté hecho y los boletos emitidos.
     *
     * Una cola caída debe rechazar de inmediato para que quien la llama decida:
     * en el camino de venta, registrar y seguir (ver `OrdersService.afterSale`).
     * El trabajo se pierde, sí — pero ya se perdía; lo que se gana es no
     * arrastrar la venta con él.
     */
    BullModule.forRoot({
      redis: {
        ...parseRedisUrl(process.env.REDIS_URL),
        // Lo que causaba el cuelgue eran los 20 reintentos con espera creciente
        // del valor por defecto: encolar con Redis caído tardaba decenas de
        // segundos ANTES de fallar, y la compra se quedaba esperando aunque el
        // cobro ya estuviera hecho. Con 1 reintento falla rápido y
        // `OrdersService.afterSale` lo registra y sigue.
        //
        // `enableOfflineQueue` se queda en true: ponerlo en false rompe el
        // ARRANQUE, porque BullMQ emite comandos mientras la conexión todavía se
        // está estableciendo y no hay dónde almacenarlos.
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
      },
    }),

    // Core Modules
    AuthModule,
    AppConfigModule,
    FavoritesModule,
    FollowsModule,
    SaleAlertsModule,
    PushDevicesModule,
    BuyerOutreachModule,
    DiscoveryModule,
    InventoryModule,
    PricingModule,
    OrdersModule,
    PaymentModule,
    ResaleModule,
    FraudModule,
    AnalyticsModule,
    AdminModule,
    NotificationModule,
    AccessModule,
    SeatMapping3DModule,
    EventManagementModule,
    PromoterPortalModule,
    ChannelManagementModule,
    TaquillaPosModule,
    ImpresionModule,
    LayoutManagementModule,
    HoldMapModule,
    SearchModule,
    ReportingModule,
    CampaignExecutionModule,
    VenueLayoutModule,
    OrganizationModule,
    PlatformSuperModule,
    WaitlistModule,
    SalesHistoryModule,
    TicketTransferModule,
    PartnersModule,
    BillingModule,
    SeasonModule,
    MetricsModule,
    MembershipsModule,
    TrackingLinksModule,
    SmartSearchModule,
    AutomationModule,
    ClientHubModule,
    // «Crear evento con IA»: cartel o texto → borrador completo (Palco4 16-12).
    EventAiModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
  exports: [AppService],
})
export class AppModule {}
