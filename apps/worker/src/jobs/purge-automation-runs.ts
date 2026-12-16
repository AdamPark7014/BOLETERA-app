import type { Job, JobOutcome, Logger } from '../ports';

/**
 * Purga del historial de corridas.
 *
 * Solo borra `AutomationRun` (el rastro de este mismo registro) con más de 30
 * días. NO toca datos de negocio: órdenes, pagos, avisos ni auditoría. El latido
 * (`AutomationJob`) se queda: es una fila por proceso.
 */

export const RUN_RETENTION_DAYS = 30;
export const PURGE_INTERVAL_SECONDS = 6 * 60 * 60;

export type PurgeRunsDb = {
  automationRun: {
    deleteMany(args: { where: { startedAt: { lt: Date } } }): Promise<{ count: number }>;
  };
};

export type PurgeRunsDeps = {
  db: PurgeRunsDb;
  logger: Logger;
  retentionDays?: number;
  now?: () => Date;
};

/** Devuelve cuántas corridas borró. */
export async function purgeAutomationRuns(deps: PurgeRunsDeps): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const days = deps.retentionDays ?? RUN_RETENTION_DAYS;
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const { count } = await deps.db.automationRun.deleteMany({
    where: { startedAt: { lt: cutoff } },
  });
  if (count) deps.logger.info(`Purged ${count} automation runs older than ${days} days`);
  return count;
}

export function createPurgeAutomationRunsJob(deps: PurgeRunsDeps): Job {
  return {
    name: 'purgeAutomationRuns',
    spec: {
      key: 'purge-automation-runs',
      description: `Borra el historial de corridas de más de ${deps.retentionDays ?? RUN_RETENTION_DAYS} días.`,
      intervalSeconds: PURGE_INTERVAL_SECONDS,
    },
    async run(): Promise<JobOutcome> {
      const count = await purgeAutomationRuns(deps);
      return {
        processed: count,
        ...(count ? { message: `${count} corridas antiguas borradas` } : {}),
      };
    },
  };
}
