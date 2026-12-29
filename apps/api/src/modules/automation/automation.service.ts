import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  NotificationOutboxService,
  type OutboxStats,
} from '../notification/notification-outbox.service';
import {
  NotificationService,
  type OutboxDrainResult,
  type QueueSnapshot,
} from '../notification/notification.service';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import type { ReconciliationReport } from '../reconciliation/reconciliation.types';
import { withTimeout } from '../notification/with-timeout';
import { VigiaService } from '../vigia/vigia.service';
import { WaitlistService } from '../waitlist/waitlist.service';
import { EventRemindersService, type EventRemindersResult } from './event-reminders.service';

/** Una corrida con más de 3 intervalos de retraso se considera atrasada (con piso de 90 s). */
export const LATE_FACTOR = 3;
export const LATE_FLOOR_SECONDS = 90;
/** Corridas que se muestran por proceso. */
export const RECENT_RUNS = 20;
/** Los chequeos de conciliación de una organización se guardan un minuto: son 11 conteos. */
const RECONCILIATION_CACHE_MS = 60_000;
/** Borrar avisos ya enviados del buzón: se intenta como máximo una vez por hora. */
const OUTBOX_PURGE_EVERY_MS = 60 * 60 * 1000;
const RETRY_QUEUE_TIMEOUT_MS = 8_000;

export type AutomationActor = { role?: string | null; organizationId?: string | null };

export type AutomationJobStatus = 'ok' | 'late' | 'error' | 'never' | 'paused';

type JobRow = {
  id: string;
  name: string;
  description: string;
  intervalSeconds: number;
  enabled: boolean;
  lastRunAt: Date | null;
  lastOkAt: Date | null;
  lastErrorAt: Date | null;
  lastError: string | null;
  lastProcessed: number;
  runs: number;
  failures: number;
};

type RunRow = {
  id: string;
  startedAt: Date;
  status: 'OK' | 'WARN' | 'ERROR';
  processed: number;
  message: string | null;
};

export type AutomationRunView = {
  id: string;
  startedAt: string;
  status: 'OK' | 'WARN' | 'ERROR';
  processed: number;
  message: string | null;
};

export type AutomationJobView = {
  name: string;
  description: string;
  intervalSeconds: number;
  enabled: boolean;
  status: AutomationJobStatus;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  /** Solo para la plataforma: puede traer cifras de todas las organizaciones. */
  lastError: string | null;
  lastProcessed: number | null;
  runs: number;
  failures: number;
  failures24h: number;
  recentRuns: AutomationRunView[];
};

export type AutomationReconciliationView = {
  source: 'worker' | 'live';
  generatedAt: string;
  summary: { ok: number; warn: number; error: number };
  checks: Array<{ id: string; label?: string; status: string; count: number }>;
};

export type AutomationOverview = {
  generatedAt: string;
  /** `platform` = SUPER_ADMIN (todo); `organization` = ADMIN (solo lo de su organización). */
  scope: 'platform' | 'organization';
  /** Si el detalle de cada corrida (mensajes, errores) se muestra. Solo en plataforma. */
  detailVisible: boolean;
  summary: {
    total: number;
    upToDate: number;
    late: number;
    failing: number;
    never: number;
    paused: number;
    /** Procesos que requieren atención: atrasados + con error. */
    attention: number;
  };
  jobs: AutomationJobView[];
  notifications: {
    scope: 'platform' | 'organization';
    /** `null` si el actor no ve la cola global (ADMIN). */
    queue: QueueSnapshot | null;
    outbox: OutboxStats;
  };
  reconciliation: AutomationReconciliationView | null;
};

/** Estado de un proceso a partir de su último latido. Pura: se prueba sin base de datos. */
export function evaluateJobStatus(
  job: Pick<JobRow, 'enabled' | 'intervalSeconds' | 'lastRunAt' | 'lastOkAt' | 'lastErrorAt'>,
  now: Date
): AutomationJobStatus {
  if (!job.enabled) return 'paused';
  if (!job.lastRunAt) return 'never';

  const lateAfterMs = Math.max(job.intervalSeconds * LATE_FACTOR, LATE_FLOOR_SECONDS) * 1000;
  if (now.getTime() - job.lastRunAt.getTime() > lateAfterMs) return 'late';

  const lastFailed =
    job.lastErrorAt !== null && (job.lastOkAt === null || job.lastErrorAt > job.lastOkAt);
  return lastFailed ? 'error' : 'ok';
}

export function summarizeJobs(jobs: Array<{ status: AutomationJobStatus }>) {
  const count = (status: AutomationJobStatus) => jobs.filter((j) => j.status === status).length;
  const late = count('late');
  const failing = count('error');
  return {
    total: jobs.length,
    upToDate: count('ok'),
    late,
    failing,
    never: count('never'),
    paused: count('paused'),
    attention: late + failing,
  };
}

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);
  private lastOutboxPurgeAt = 0;
  private readonly reconciliationCache = new Map<
    string,
    { at: number; value: AutomationReconciliationView }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly outbox: NotificationOutboxService,
    private readonly waitlist: WaitlistService,
    private readonly reconciliation: ReconciliationService,
    private readonly reminders: EventRemindersService,
    @Optional() private readonly vigia?: VigiaService
  ) {}

  // ==================== PANTALLA ====================

  async overview(actor: AutomationActor, now: Date = new Date()): Promise<AutomationOverview> {
    const platform = actor.role === 'SUPER_ADMIN';
    const organizationId = platform ? null : (actor.organizationId ?? null);

    const [jobs, failures24h] = await Promise.all([
      this.prisma.automationJob.findMany({ orderBy: { name: 'asc' } }) as Promise<JobRow[]>,
      this.prisma.automationRun.groupBy({
        by: ['jobId'],
        where: {
          status: 'ERROR',
          startedAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
        },
        _count: { _all: true },
      }),
    ]);
    const failuresByJob = new Map(failures24h.map((row) => [row.jobId, row._count._all]));

    const recentByJob = platform
      ? await this.recentRunsByJob(jobs.map((j) => j.id))
      : new Map<string, AutomationRunView[]>();

    const views: AutomationJobView[] = jobs.map((job) => ({
      name: job.name,
      description: job.description,
      intervalSeconds: job.intervalSeconds,
      enabled: job.enabled,
      status: evaluateJobStatus(job, now),
      lastRunAt: job.lastRunAt?.toISOString() ?? null,
      lastOkAt: job.lastOkAt?.toISOString() ?? null,
      lastErrorAt: job.lastErrorAt?.toISOString() ?? null,
      // Los mensajes y cifras de una corrida son de TODA la plataforma (órdenes
      // canceladas, liquidaciones pendientes…): un ADMIN de organización no las ve.
      lastError: platform ? job.lastError : null,
      lastProcessed: platform ? job.lastProcessed : null,
      runs: job.runs,
      failures: job.failures,
      failures24h: failuresByJob.get(job.id) ?? 0,
      recentRuns: recentByJob.get(job.id) ?? [],
    }));

    const [outbox, queue, reconciliation] = await Promise.all([
      this.outbox.stats({ organizationId }, now),
      platform ? this.notifications.getQueueSnapshot() : Promise.resolve(null),
      this.reconciliationView(platform, organizationId, now),
    ]);

    return {
      generatedAt: now.toISOString(),
      scope: platform ? 'platform' : 'organization',
      detailVisible: platform,
      summary: summarizeJobs(views),
      jobs: views,
      notifications: { scope: platform ? 'platform' : 'organization', queue, outbox },
      reconciliation,
    };
  }

  private async recentRunsByJob(jobIds: string[]): Promise<Map<string, AutomationRunView[]>> {
    const lists = await Promise.all(
      jobIds.map(async (jobId) => {
        const rows = (await this.prisma.automationRun.findMany({
          where: { jobId },
          orderBy: { startedAt: 'desc' },
          take: RECENT_RUNS,
          select: { id: true, startedAt: true, status: true, processed: true, message: true },
        })) as RunRow[];
        return [
          jobId,
          rows.map((r) => ({
            id: r.id,
            startedAt: r.startedAt.toISOString(),
            status: r.status,
            processed: r.processed,
            message: r.message,
          })),
        ] as const;
      })
    );
    return new Map(lists);
  }

  /** SUPER_ADMIN: el último resultado del worker. ADMIN: chequeos en vivo de su organización. */
  private async reconciliationView(
    platform: boolean,
    organizationId: string | null,
    now: Date
  ): Promise<AutomationReconciliationView | null> {
    try {
      if (platform) return await this.latestWorkerReconciliation();
      if (!organizationId) return null;

      const cached = this.reconciliationCache.get(organizationId);
      if (cached && now.getTime() - cached.at < RECONCILIATION_CACHE_MS) return cached.value;

      const report = await this.reconciliation.runHealthChecks({ organizationId });
      const value = liveReconciliationView(report);
      this.reconciliationCache.set(organizationId, { at: now.getTime(), value });
      return value;
    } catch (error) {
      this.logger.warn(
        `No se pudo leer la conciliación para la pantalla: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return null;
    }
  }

  private async latestWorkerReconciliation(): Promise<AutomationReconciliationView | null> {
    const run = await this.prisma.automationRun.findFirst({
      where: { job: { name: 'reconciliation-checks' }, detail: { not: Prisma.DbNull } },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true, detail: true },
    });
    const detail = run?.detail as {
      ok?: number;
      warn?: number;
      error?: number;
      checks?: Array<{ id?: string; status?: string; count?: number }>;
    } | null;
    if (!run || !detail) return null;

    return {
      source: 'worker',
      generatedAt: run.startedAt.toISOString(),
      summary: { ok: detail.ok ?? 0, warn: detail.warn ?? 0, error: detail.error ?? 0 },
      checks: (detail.checks ?? []).map((c) => ({
        id: String(c.id ?? ''),
        status: String(c.status ?? 'ok'),
        count: Number(c.count ?? 0),
      })),
    };
  }

  // ==================== ACCIÓN: REINTENTAR AVISOS ====================

  /**
   * Reintenta los avisos fallidos: los del buzón (FAILED -> PENDING) y los de la
   * cola de Bull. SUPER_ADMIN mueve todos; ADMIN solo los de su organización.
   * Nunca vacía la cola (`clearQueue` no se expone).
   */
  async retryNotifications(actor: AutomationActor) {
    const platform = actor.role === 'SUPER_ADMIN';
    const scope = platform ? {} : { organizationId: actor.organizationId ?? null };
    if (!platform && !actor.organizationId) {
      return {
        scope: 'organization' as const,
        requeuedOutbox: 0,
        retriedJobs: 0,
        queueAvailable: false,
      };
    }

    const requeuedOutbox = await this.outbox.requeueFailed(scope);

    let retriedJobs = 0;
    let queueAvailable = true;
    try {
      const retried = await withTimeout(
        this.notifications.retryFailedJobs(scope),
        RETRY_QUEUE_TIMEOUT_MS
      );
      retriedJobs = retried.retried;
    } catch (error) {
      queueAvailable = false;
      this.logger.warn(
        `No se pudo reintentar la cola de avisos: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    this.logger.log(
      `Reintento de avisos (${platform ? 'plataforma' : actor.organizationId}): ` +
        `${requeuedOutbox} del buzón, ${retriedJobs} de la cola`
    );
    return {
      scope: platform ? ('platform' as const) : ('organization' as const),
      requeuedOutbox,
      retriedJobs,
      queueAvailable,
    };
  }

  // ==================== ENDPOINTS INTERNOS (los llama el worker) ====================

  async drainOutbox(limit = 50): Promise<OutboxDrainResult> {
    const result = await this.notifications.drainOutbox(limit);
    await this.purgeSentOutboxIfDue();
    return result;
  }

  async expireWaitlistClaims() {
    return this.waitlist.expireOverdueClaims();
  }

  async eventReminders(): Promise<EventRemindersResult> {
    return this.reminders.run();
  }

  /** Devuelve solo id, etiqueta, estado y conteo: las muestras traen folios y correos. */
  async reconciliationChecks() {
    const report = await this.reconciliation.runHealthChecks();
    const checks = report.checks.map((c) => ({
      id: c.id,
      label: c.label,
      status: c.status,
      count: c.count,
    }));
    // El vigía avisa si algo quedó en error o si hubo errores del servidor seguidos. Nunca lanza.
    await this.vigia?.revisar(checks);
    return { generatedAt: report.generatedAt, summary: report.summary, checks };
  }

  private async purgeSentOutboxIfDue(now: number = Date.now()) {
    if (now - this.lastOutboxPurgeAt < OUTBOX_PURGE_EVERY_MS) return;
    this.lastOutboxPurgeAt = now;
    try {
      await this.outbox.purgeSent(30);
    } catch (error) {
      this.logger.warn(
        `No se pudo depurar el buzón: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}

function liveReconciliationView(report: ReconciliationReport): AutomationReconciliationView {
  return {
    source: 'live',
    generatedAt: report.generatedAt,
    summary: report.summary,
    checks: report.checks.map((c) => ({
      id: c.id,
      label: c.label,
      status: c.status,
      count: c.count,
    })),
  };
}
