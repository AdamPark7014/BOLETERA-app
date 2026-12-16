import 'dotenv/config';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Load .env from project root for development (from apps/worker/src, go up 3 levels to root)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { prisma } from '@boletera/database';

import { createPrismaRecorder } from './automation-recorder';
import type { AutomationRegistryDb } from './automation-recorder';
import { loadConfig } from './config';
import { consoleLogger } from './ports';
import type { HoldsDb, PayoutsDb } from './ports';
import { createExpireHoldsJob } from './jobs/expire-holds';
import { createExpirePendingOrdersJob } from './jobs/expire-pending-orders';
import type { ExpirePendingDb } from './jobs/expire-pending-orders';
import {
  createDrainOutboxJob,
  createEventRemindersJob,
  createExpireWaitlistClaimsJob,
  createReconciliationChecksJob,
} from './jobs/internal-api-jobs';
import { createPendingPayoutsJob } from './jobs/pending-payouts';
import { createPurgeAutomationRunsJob } from './jobs/purge-automation-runs';
import { createReconcileSpeiJob } from './jobs/reconcile-spei';
import { startScheduler } from './runner';

/**
 * Arranque del worker: aquí y sólo aquí se conoce el `prisma` real, el reloj
 * del sistema y `process.env`. Los jobs reciben todo eso por parámetro, que es
 * lo que permite probarlos sin base de datos ni esperas reales.
 *
 * Cada job vive en su archivo con su test. Los que tienen `spec` dejan su latido
 * en `AutomationJob` y, si procesan algo o fallan, una fila en `AutomationRun`
 * (la pantalla Automatizaciones del admin lee de ahí).
 */
const config = loadConfig(process.env);
const logger = consoleLogger;

// `prisma` encaja de forma estructural en los puertos: se acota a lo que cada
// job usa en vez de pasar el cliente entero.
const db = prisma as unknown as HoldsDb & PayoutsDb & ExpirePendingDb & AutomationRegistryDb;

const expireHolds = createExpireHoldsJob({
  db,
  logger,
  batchSize: config.sweepBatch,
  maxRounds: config.sweepMaxRounds,
});

const pendingPayouts = createPendingPayoutsJob({
  db,
  logger,
  autoPayout: config.autoPayout,
});

const internalApi = {
  apiInternalUrl: config.apiInternalUrl,
  internalSecret: config.internalSecret,
  logger,
};

const reconcileSpei = createReconcileSpeiJob(internalApi);
const drainOutbox = createDrainOutboxJob(internalApi);
const expireWaitlistClaims = createExpireWaitlistClaimsJob(internalApi);
const eventReminders = createEventRemindersJob(internalApi);
const reconciliationChecks = createReconciliationChecksJob(internalApi);

const expirePendingOrders = createExpirePendingOrdersJob({ db, logger });
const purgeRuns = createPurgeAutomationRunsJob({ db, logger });

logger.info(`Boletera worker started (auto-payout=${config.autoPayout})`);

const scheduler = startScheduler({
  // Cada job con `spec` corre cuando le toca por su propio intervalo; el reloj
  // del worker (30 s) es la resolución mínima.
  jobs: [
    expireHolds,
    reconcileSpei,
    drainOutbox,
    expireWaitlistClaims,
    expirePendingOrders,
    eventReminders,
    reconciliationChecks,
    pendingPayouts,
    purgeRuns,
  ],
  // Al arrancar sólo urge soltar holds vencidos; lo demás espera al primer tick.
  immediate: [expireHolds],
  logger,
  intervalMs: config.intervalMs,
  recorder: createPrismaRecorder(db),
});

/**
 * Apagado ordenado: sin esto, `docker compose down` mata el proceso en mitad de
 * una transacción de barrido y deja la conexión colgando hasta que Postgres la
 * expira.
 */
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    logger.info(`Boletera worker stopping (${signal})`);
    scheduler.stop();
    void prisma.$disconnect().finally(() => process.exit(0));
  });
}
