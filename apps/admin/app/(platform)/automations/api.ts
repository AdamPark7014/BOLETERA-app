import { adminApi } from '@/lib/api';

/**
 * Cliente de la pantalla Automatizaciones. Vive aquí (y no en `lib/platform-api`)
 * porque solo esta pantalla lo usa y sus tipos reflejan una sola respuesta del API:
 * `GET /admin/automations` y `POST /admin/automations/notifications/retry`.
 */

export type JobStatus = 'ok' | 'late' | 'error' | 'never' | 'paused';
export type RunStatus = 'OK' | 'WARN' | 'ERROR';

export type RunView = {
  id: string;
  startedAt: string;
  status: RunStatus;
  processed: number;
  message: string | null;
};

export type JobView = {
  name: string;
  description: string;
  intervalSeconds: number;
  enabled: boolean;
  status: JobStatus;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  /** Solo la plataforma ve estos tres (traen cifras de todas las organizaciones). */
  lastError: string | null;
  lastProcessed: number | null;
  runs: number;
  failures: number;
  failures24h: number;
  recentRuns: RunView[];
};

export type QueueSnapshot =
  | {
      available: true;
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    }
  | { available: false; reason: string };

export type OutboxStats = { pending: number; failed: number; sent24h: number };

export type ReconciliationCheck = {
  id: string;
  label?: string;
  status: string;
  count: number;
};

export type ReconciliationView = {
  source: 'worker' | 'live';
  generatedAt: string;
  summary: { ok: number; warn: number; error: number };
  checks: ReconciliationCheck[];
};

export type AutomationsOverview = {
  generatedAt: string;
  scope: 'platform' | 'organization';
  detailVisible: boolean;
  summary: {
    total: number;
    upToDate: number;
    late: number;
    failing: number;
    never: number;
    paused: number;
    attention: number;
  };
  jobs: JobView[];
  notifications: {
    scope: 'platform' | 'organization';
    queue: QueueSnapshot | null;
    outbox: OutboxStats;
  };
  reconciliation: ReconciliationView | null;
};

export type RetryResult = {
  scope: 'platform' | 'organization';
  requeuedOutbox: number;
  retriedJobs: number;
  queueAvailable: boolean;
};

export function fetchAutomations(
  token: string,
  signal?: AbortSignal
): Promise<AutomationsOverview> {
  return adminApi<AutomationsOverview>('/admin/automations', token, { signal });
}

export function retryFailedNotifications(token: string): Promise<RetryResult> {
  return adminApi<RetryResult>('/admin/automations/notifications/retry', token, {
    method: 'POST',
  });
}
