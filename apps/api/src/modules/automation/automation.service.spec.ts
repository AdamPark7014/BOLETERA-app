import {
  AutomationService,
  LATE_FLOOR_SECONDS,
  RECENT_RUNS,
  evaluateJobStatus,
  summarizeJobs,
} from './automation.service';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

type JobInput = Partial<{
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
}>;

function job(overrides: JobInput = {}) {
  return {
    id: 'j1',
    name: 'release-expired-holds',
    description: 'Libera apartados vencidos',
    intervalSeconds: 30,
    enabled: true,
    lastRunAt: ago(10),
    lastOkAt: ago(10),
    lastErrorAt: null,
    lastError: null,
    lastProcessed: 4,
    runs: 100,
    failures: 0,
    ...overrides,
  };
}

describe('evaluateJobStatus', () => {
  it('ok: corrió hace poco y el último resultado fue bueno', () => {
    expect(evaluateJobStatus(job(), NOW)).toBe('ok');
  });

  it('never: nunca ha corrido', () => {
    expect(evaluateJobStatus(job({ lastRunAt: null, lastOkAt: null }), NOW)).toBe('never');
  });

  it('paused: un proceso apagado no se marca atrasado', () => {
    expect(evaluateJobStatus(job({ enabled: false, lastRunAt: ago(99999) }), NOW)).toBe('paused');
  });

  it('late: sin correr por más de 3 intervalos (con piso de 90 s)', () => {
    // 30 s × 3 = 90 s, igual al piso.
    expect(evaluateJobStatus(job({ lastRunAt: ago(LATE_FLOOR_SECONDS - 1) }), NOW)).toBe('ok');
    expect(evaluateJobStatus(job({ lastRunAt: ago(LATE_FLOOR_SECONDS + 5) }), NOW)).toBe('late');
  });

  it('el piso protege a los procesos muy frecuentes de un falso atraso', () => {
    // Intervalo de 10 s: 3 × 10 = 30 s < piso de 90 s.
    expect(evaluateJobStatus(job({ intervalSeconds: 10, lastRunAt: ago(60) }), NOW)).toBe('ok');
  });

  it('un proceso lento usa 3 veces su intervalo (15 min -> 45 min)', () => {
    expect(evaluateJobStatus(job({ intervalSeconds: 900, lastRunAt: ago(40 * 60) }), NOW)).toBe(
      'ok'
    );
    expect(evaluateJobStatus(job({ intervalSeconds: 900, lastRunAt: ago(50 * 60) }), NOW)).toBe(
      'late'
    );
  });

  it('error: el último resultado fue una falla', () => {
    expect(evaluateJobStatus(job({ lastErrorAt: ago(5), lastOkAt: ago(40) }), NOW)).toBe('error');
  });

  it('se recupera: una falla vieja seguida de una corrida buena ya no cuenta', () => {
    expect(evaluateJobStatus(job({ lastErrorAt: ago(300), lastOkAt: ago(10) }), NOW)).toBe('ok');
  });

  it('un proceso que solo ha fallado es error', () => {
    expect(evaluateJobStatus(job({ lastOkAt: null, lastErrorAt: ago(5) }), NOW)).toBe('error');
  });

  it('atrasado gana sobre error: si el worker se detuvo, la falla vieja es lo de menos', () => {
    expect(
      evaluateJobStatus(
        job({ lastRunAt: ago(3600), lastErrorAt: ago(3600), lastOkAt: ago(4000) }),
        NOW
      )
    ).toBe('late');
  });
});

describe('summarizeJobs', () => {
  it('cuenta por estado y suma «requieren atención» = atrasados + con error', () => {
    const summary = summarizeJobs([
      { status: 'ok' },
      { status: 'ok' },
      { status: 'late' },
      { status: 'error' },
      { status: 'never' },
      { status: 'paused' },
    ]);

    expect(summary).toEqual({
      total: 6,
      upToDate: 2,
      late: 1,
      failing: 1,
      never: 1,
      paused: 1,
      attention: 2,
    });
  });

  it('sin procesos todo es cero', () => {
    expect(summarizeJobs([]).attention).toBe(0);
  });
});

function build(overrides: { jobs?: ReturnType<typeof job>[] } = {}) {
  const jobs = overrides.jobs ?? [
    job({ id: 'j1', name: 'release-expired-holds' }),
    job({
      id: 'j2',
      name: 'pending-payouts',
      intervalSeconds: 900,
      lastProcessed: 3,
      lastError: 'saldo $12,345.50 MXN',
    }),
  ];
  const runsFor = (jobId: string) =>
    Array.from({ length: 3 }, (_, i) => ({
      id: `${jobId}-r${i}`,
      startedAt: ago(60 * (i + 1)),
      status: 'OK' as const,
      processed: i,
      message: `3 liquidaciones pendientes · $12,345.50 MXN`,
    }));

  const prisma = {
    automationJob: { findMany: jest.fn(async () => jobs) },
    automationRun: {
      groupBy: jest.fn(async () => [{ jobId: 'j2', _count: { _all: 2 } }]),
      findMany: jest.fn(async ({ where }: any) => runsFor(where.jobId)),
      findFirst: jest.fn(async () => ({
        startedAt: ago(120),
        detail: {
          ok: 10,
          warn: 1,
          error: 0,
          checks: [{ id: 'orphan_tickets', status: 'warn', count: 3 }],
        },
      })),
    },
  };
  const notifications = {
    getQueueSnapshot: jest.fn(async () => ({
      available: true as const,
      waiting: 1,
      active: 0,
      completed: 50,
      failed: 2,
      delayed: 0,
    })),
    retryFailedJobs: jest.fn(async () => ({ retried: 2 })),
    drainOutbox: jest.fn(async () => ({ claimed: 1, sent: 1, retry: 0, failed: 0 })),
  };
  const outbox = {
    stats: jest.fn(async () => ({ pending: 3, failed: 1, sent24h: 9 })),
    requeueFailed: jest.fn(async () => 1),
    purgeSent: jest.fn(async () => 0),
  };
  const waitlist = {
    expireOverdueClaims: jest.fn(async () => ({ expired: 1, offered: 1, errors: 0 })),
  };
  const reconciliation = {
    runHealthChecks: jest.fn(async () => ({
      generatedAt: NOW.toISOString(),
      scope: 'organization' as const,
      organizationId: 'org1',
      summary: { ok: 10, warn: 1, error: 0 },
      checks: [
        {
          id: 'orphan_tickets',
          label: 'Boletos huérfanos',
          description: 'x',
          status: 'warn' as const,
          count: 1,
          samples: [{ publicId: 'BT-1', email: 'ana@ejemplo.com' }],
        },
      ],
    })),
  };
  const reminders = { run: jest.fn(async () => ({ events: 1, orders: 4, queued: 3, pending: 0 })) };

  const service = new AutomationService(
    prisma as never,
    notifications as never,
    outbox as never,
    waitlist as never,
    reconciliation as never,
    reminders as never
  );
  return { service, prisma, notifications, outbox, waitlist, reconciliation, reminders };
}

describe('AutomationService.overview', () => {
  describe('SUPER_ADMIN (plataforma)', () => {
    const superAdmin = { role: 'SUPER_ADMIN', organizationId: null };

    it('devuelve estado, cifras y las últimas corridas de cada proceso', async () => {
      const { service, prisma } = build();

      const result = await service.overview(superAdmin, NOW);

      expect(result.scope).toBe('platform');
      expect(result.detailVisible).toBe(true);
      expect(result.jobs).toHaveLength(2);
      const payouts = result.jobs.find((j) => j.name === 'pending-payouts')!;
      expect(payouts).toMatchObject({
        status: 'ok',
        lastProcessed: 3,
        lastError: 'saldo $12,345.50 MXN',
        failures24h: 2,
      });
      expect(payouts.recentRuns).toHaveLength(3);
      expect(prisma.automationRun.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: RECENT_RUNS, orderBy: { startedAt: 'desc' } })
      );
    });

    it('incluye la cola de avisos y el buzón sin acotar por organización', async () => {
      const { service, outbox } = build();

      const result = await service.overview(superAdmin, NOW);

      expect(result.notifications.scope).toBe('platform');
      expect(result.notifications.queue).toMatchObject({ available: true, failed: 2 });
      expect(result.notifications.outbox).toEqual({ pending: 3, failed: 1, sent24h: 9 });
      expect(outbox.stats).toHaveBeenCalledWith({ organizationId: null }, NOW);
    });

    it('con Redis caído la pantalla sigue y la cola dice «no disponible»', async () => {
      const { service, notifications } = build();
      notifications.getQueueSnapshot.mockResolvedValue({
        available: false,
        reason: 'Redis no respondió a tiempo',
      } as never);

      const result = await service.overview(superAdmin, NOW);

      expect(result.notifications.queue).toEqual({
        available: false,
        reason: 'Redis no respondió a tiempo',
      });
    });

    it('la conciliación sale del último resultado del worker (no corre chequeos pesados en la petición)', async () => {
      const { service, reconciliation } = build();

      const result = await service.overview(superAdmin, NOW);

      expect(result.reconciliation).toEqual({
        source: 'worker',
        generatedAt: ago(120).toISOString(),
        summary: { ok: 10, warn: 1, error: 0 },
        checks: [{ id: 'orphan_tickets', status: 'warn', count: 3 }],
      });
      expect(reconciliation.runHealthChecks).not.toHaveBeenCalled();
    });

    it('sin corridas de conciliación todavía, la sección viene vacía', async () => {
      const { service, prisma } = build();
      prisma.automationRun.findFirst.mockResolvedValue(null as never);

      expect((await service.overview(superAdmin, NOW)).reconciliation).toBeNull();
    });

    it('el resumen marca qué requiere atención', async () => {
      const { service } = build({
        jobs: [
          job({ id: 'a' }),
          job({ id: 'b', lastRunAt: ago(3600) }),
          job({ id: 'c', lastErrorAt: ago(2), lastOkAt: ago(50) }),
        ],
      });

      const { summary } = await service.overview(superAdmin, NOW);

      expect(summary).toMatchObject({ total: 3, upToDate: 1, late: 1, failing: 1, attention: 2 });
    });
  });

  describe('ADMIN (una organización)', () => {
    const admin = { role: 'ADMIN', organizationId: 'org1' };

    it('ve el estado de los procesos pero NO sus cifras ni mensajes (son de toda la plataforma)', async () => {
      const { service, prisma } = build();

      const result = await service.overview(admin, NOW);

      expect(result.scope).toBe('organization');
      expect(result.detailVisible).toBe(false);
      for (const j of result.jobs) {
        expect(j.lastProcessed).toBeNull();
        expect(j.lastError).toBeNull();
        expect(j.recentRuns).toEqual([]);
      }
      // Ni siquiera se consultan las corridas de un ADMIN.
      expect(prisma.automationRun.findMany).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain('12,345.50');
    });

    it('el buzón de avisos se acota a SU organización y no ve la cola global', async () => {
      const { service, outbox, notifications } = build();

      const result = await service.overview(admin, NOW);

      expect(outbox.stats).toHaveBeenCalledWith({ organizationId: 'org1' }, NOW);
      expect(notifications.getQueueSnapshot).not.toHaveBeenCalled();
      expect(result.notifications).toMatchObject({ scope: 'organization', queue: null });
    });

    it('la conciliación son los chequeos de SU organización, sin las muestras (folios y correos)', async () => {
      const { service, reconciliation } = build();

      const result = await service.overview(admin, NOW);

      expect(reconciliation.runHealthChecks).toHaveBeenCalledWith({ organizationId: 'org1' });
      expect(result.reconciliation?.source).toBe('live');
      expect(result.reconciliation?.checks).toEqual([
        { id: 'orphan_tickets', label: 'Boletos huérfanos', status: 'warn', count: 1 },
      ]);
      expect(JSON.stringify(result)).not.toContain('ana@ejemplo.com');
    });

    it('los chequeos en vivo se guardan un minuto (la pantalla refresca seguido)', async () => {
      const { service, reconciliation } = build();

      await service.overview(admin, NOW);
      await service.overview(admin, new Date(NOW.getTime() + 20_000));
      await service.overview(admin, new Date(NOW.getTime() + 61_000));

      expect(reconciliation.runHealthChecks).toHaveBeenCalledTimes(2);
    });

    it('el caché es por organización: no mezcla lo de una con lo de otra', async () => {
      const { service, reconciliation } = build();

      await service.overview(admin, NOW);
      await service.overview({ role: 'ADMIN', organizationId: 'org2' }, NOW);

      expect(reconciliation.runHealthChecks).toHaveBeenCalledTimes(2);
      expect(reconciliation.runHealthChecks).toHaveBeenLastCalledWith({ organizationId: 'org2' });
    });

    it('si los chequeos fallan, la pantalla sigue sin esa sección', async () => {
      const { service, reconciliation } = build();
      reconciliation.runHealthChecks.mockRejectedValue(new Error('timeout'));

      const result = await service.overview(admin, NOW);

      expect(result.reconciliation).toBeNull();
      expect(result.jobs).toHaveLength(2);
    });
  });
});

describe('AutomationService.retryNotifications', () => {
  it('SUPER_ADMIN reintenta todo: buzón y cola, sin acotar', async () => {
    const { service, outbox, notifications } = build();

    const result = await service.retryNotifications({ role: 'SUPER_ADMIN', organizationId: null });

    expect(outbox.requeueFailed).toHaveBeenCalledWith({});
    expect(notifications.retryFailedJobs).toHaveBeenCalledWith({});
    expect(result).toEqual({
      scope: 'platform',
      requeuedOutbox: 1,
      retriedJobs: 2,
      queueAvailable: true,
    });
  });

  it('ADMIN solo mueve los avisos de su organización', async () => {
    const { service, outbox, notifications } = build();

    const result = await service.retryNotifications({ role: 'ADMIN', organizationId: 'org1' });

    expect(outbox.requeueFailed).toHaveBeenCalledWith({ organizationId: 'org1' });
    expect(notifications.retryFailedJobs).toHaveBeenCalledWith({ organizationId: 'org1' });
    expect(result.scope).toBe('organization');
  });

  it('un ADMIN sin organización no mueve nada (nunca cae en el alcance global)', async () => {
    const { service, outbox, notifications } = build();

    const result = await service.retryNotifications({ role: 'ADMIN', organizationId: null });

    expect(outbox.requeueFailed).not.toHaveBeenCalled();
    expect(notifications.retryFailedJobs).not.toHaveBeenCalled();
    expect(result).toMatchObject({ requeuedOutbox: 0, retriedJobs: 0 });
  });

  it('con Redis caído igual reencola el buzón y lo dice', async () => {
    const { service, outbox, notifications } = build();
    notifications.retryFailedJobs.mockRejectedValue(new Error('Connection is closed.'));

    const result = await service.retryNotifications({ role: 'SUPER_ADMIN', organizationId: null });

    expect(outbox.requeueFailed).toHaveBeenCalled();
    expect(result).toEqual({
      scope: 'platform',
      requeuedOutbox: 1,
      retriedJobs: 0,
      queueAvailable: false,
    });
  });
});

describe('AutomationService: rutas internas del worker', () => {
  it('drainOutbox delega y depura enviados viejos como máximo una vez por hora', async () => {
    const { service, notifications, outbox } = build();

    await service.drainOutbox();
    await service.drainOutbox();

    expect(notifications.drainOutbox).toHaveBeenCalledTimes(2);
    expect(outbox.purgeSent).toHaveBeenCalledTimes(1);
    expect(outbox.purgeSent).toHaveBeenCalledWith(30);
  });

  it('si depurar falla, el reenvío de avisos no se ve afectado', async () => {
    const { service, outbox } = build();
    outbox.purgeSent.mockRejectedValue(new Error('base ocupada'));

    await expect(service.drainOutbox()).resolves.toMatchObject({ sent: 1 });
  });

  it('expireWaitlistClaims y eventReminders delegan', async () => {
    const { service, waitlist, reminders } = build();

    await expect(service.expireWaitlistClaims()).resolves.toEqual({
      expired: 1,
      offered: 1,
      errors: 0,
    });
    await expect(service.eventReminders()).resolves.toMatchObject({ queued: 3 });
    expect(waitlist.expireOverdueClaims).toHaveBeenCalledTimes(1);
    expect(reminders.run).toHaveBeenCalledTimes(1);
  });

  it('reconciliationChecks corre a nivel plataforma y NO devuelve las muestras', async () => {
    const { service, reconciliation } = build();

    const result = await service.reconciliationChecks();

    expect(reconciliation.runHealthChecks).toHaveBeenCalledWith();
    expect(result.checks).toEqual([
      { id: 'orphan_tickets', label: 'Boletos huérfanos', status: 'warn', count: 1 },
    ]);
    expect(JSON.stringify(result)).not.toContain('ana@ejemplo.com');
    expect(result.summary).toEqual({ ok: 10, warn: 1, error: 0 });
  });
});
