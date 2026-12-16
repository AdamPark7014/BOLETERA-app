import type { Job, JobOutcome, Logger, RunRecorder, RunStatus } from './ports';

/**
 * El reloj del worker y su aislamiento de fallos.
 *
 * Regla única: **ninguna tarea puede tumbar el tick de las demás**. Un fallo de
 * la conciliación SPEI no puede dejar de liberar holds, porque holds sin
 * liberar es inventario que no se vende.
 *
 * Además cada job con `spec` deja su latido en el registro de procesos
 * (`AutomationJob`) y, si procesó algo o falló, una fila en `AutomationRun`.
 * Registrar es un efecto secundario: si la base de registro falla, el job ya
 * hizo su trabajo y el error solo queda en el log.
 */

/** Mensaje de un error desconocido, sin reventar con valores raros. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isOutcome(value: unknown): value is JobOutcome {
  return typeof value === 'object' && value !== null;
}

/** Ejecuta un job tragándose su error y dejándolo en el log. */
export async function runSafely(
  job: Job,
  logger: Logger,
  recorder?: RunRecorder,
  now: () => Date = () => new Date()
): Promise<void> {
  const startedAt = now();
  let outcome: JobOutcome | undefined;
  let failure: string | null = null;

  try {
    const result = await job.run();
    if (isOutcome(result)) outcome = result;
  } catch (error) {
    failure = errorMessage(error);
    logger.error(`Worker task ${job.name} failed: ${failure}`);
  }

  if (!recorder || !job.spec) return;

  const status: RunStatus = failure !== null ? 'ERROR' : (outcome?.status ?? 'OK');
  try {
    await recorder.record({
      key: job.spec.key,
      description: job.spec.description,
      intervalSeconds: job.spec.intervalSeconds,
      startedAt,
      finishedAt: now(),
      status,
      processed: outcome?.processed ?? 0,
      message: failure ?? outcome?.message ?? null,
      detail: outcome?.detail ?? null,
      forceRecord: outcome?.record === true,
    });
  } catch (error) {
    logger.error(`No se pudo registrar la corrida de ${job.name}: ${errorMessage(error)}`);
  }
}

/** Un tick: todos los jobs, cada uno aislado del resto. */
export async function runTick(
  jobs: readonly Job[],
  logger: Logger,
  recorder?: RunRecorder,
  now?: () => Date
): Promise<void> {
  for (const job of jobs) {
    await runSafely(job, logger, recorder, now);
  }
}

export type Scheduler = {
  /** Para el reloj. Los jobs en vuelo terminan solos. */
  stop(): void;
};

export type StartOptions = {
  jobs: readonly Job[];
  logger: Logger;
  intervalMs: number;
  /**
   * Jobs que se ejecutan de inmediato, sin esperar al primer tick. Al arrancar
   * puede haber holds vencidos desde hace rato — típico tras un despliegue— y
   * esperar 30 s a soltarlos es inventario retenido sin razón.
   */
  immediate?: readonly Job[];
  /** Registro de latidos y corridas. Sin él el worker se comporta como antes. */
  recorder?: RunRecorder;
  /** Reloj inyectable para probar los intervalos sin esperar. */
  now?: () => Date;
  /** Inyectables para poder probar el reloj sin esperar de verdad. */
  timers?: {
    setInterval: (fn: () => void, ms: number) => unknown;
    clearInterval: (handle: never) => void;
  };
};

/**
 * Margen para que un job de 30 s corra en cada tick de 30 s aunque el
 * `setInterval` llegue unos milisegundos antes de lo calculado.
 */
function toleranceMs(intervalMs: number): number {
  return Math.min(2_000, Math.floor(intervalMs / 10));
}

export function startScheduler(options: StartOptions): Scheduler {
  const timers = options.timers ?? {
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => clearInterval(handle),
  };
  const now = options.now ?? (() => new Date());

  /** Última vez que arrancó cada job con `spec`; decide si ya le toca. */
  const lastStart = new Map<string, number>();
  /** Jobs en vuelo: un tick nuevo no los arranca otra vez en este proceso. */
  const inFlight = new Set<Job>();

  const launch = async (job: Job): Promise<void> => {
    // Sin `spec` el job conserva el comportamiento de siempre (cada tick, sin
    // guarda): sus propios cerrojos —como el de los holds— ya lo protegen.
    if (!job.spec) {
      await runSafely(job, options.logger, options.recorder, now);
      return;
    }
    if (inFlight.has(job)) return;
    inFlight.add(job);
    lastStart.set(job.spec.key, now().getTime());
    try {
      await runSafely(job, options.logger, options.recorder, now);
    } finally {
      inFlight.delete(job);
    }
  };

  const isDue = (job: Job): boolean => {
    if (!job.spec) return true;
    const last = lastStart.get(job.spec.key);
    if (last === undefined) return true;
    const intervalMs = job.spec.intervalSeconds * 1000;
    return now().getTime() - last + toleranceMs(intervalMs) >= intervalMs;
  };

  const tick = async (): Promise<void> => {
    let disabled: ReadonlySet<string> = new Set();
    if (options.recorder?.disabledKeys) {
      try {
        disabled = await options.recorder.disabledKeys();
      } catch {
        // Sin poder leer el interruptor se sigue corriendo: apagar por un fallo
        // del registro sería peor que no respetar el interruptor un tick.
      }
    }
    for (const job of options.jobs) {
      if (job.spec && disabled.has(job.spec.key)) continue;
      if (!isDue(job)) continue;
      await launch(job);
    }
  };

  for (const job of options.immediate ?? []) {
    void launch(job);
  }

  const handle = timers.setInterval(() => {
    void tick();
  }, options.intervalMs);

  return {
    stop() {
      timers.clearInterval(handle as never);
    },
  };
}
