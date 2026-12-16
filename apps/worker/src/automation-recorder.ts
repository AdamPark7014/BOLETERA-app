import type { RunRecord, RunRecorder } from './ports';

/**
 * Registro de procesos del worker (`AutomationJob` / `AutomationRun`).
 *
 * Dos niveles a propósito:
 *  - el LATIDO (`AutomationJob`) se actualiza en cada corrida: dice si el
 *    proceso sigue vivo y qué pasó la última vez;
 *  - la HISTORIA (`AutomationRun`) solo guarda las corridas que procesaron algo
 *    o fallaron. Un job de 30 s que casi nunca tiene trabajo llenaría la tabla
 *    de filas vacías.
 */

/** Cliente de base que necesita el registro. `index.ts` pasa el `prisma` real. */
export type AutomationRegistryDb = {
  automationJob: {
    upsert(args: {
      where: { name: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
      select: { id: true };
    }): Promise<{ id: string }>;
    findMany(args: {
      where: { enabled: false };
      select: { name: true };
    }): Promise<Array<{ name: string }>>;
  };
  automationRun: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    deleteMany(args: { where: { startedAt: { lt: Date } } }): Promise<{ count: number }>;
  };
};

const MAX_ERROR_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 300;

/**
 * Deja un texto apto para guardarse y mostrarse: sin correos, sin secuencias
 * largas de dígitos (teléfonos, tarjetas, folios bancarios), una sola línea y
 * con tope. Los errores de librerías a veces traen el dato que falló.
 */
export function sanitizeText(text: string, max = MAX_ERROR_LENGTH): string {
  const clean = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[correo]')
    .replace(/\d{7,}/g, '[n]')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export type PrismaRecorderOptions = {
  /**
   * Un mismo error repetido no vuelve a crear fila hasta que pase este tiempo:
   * con la API caída, un job de 30 s escribiría 2,880 filas iguales al día. El
   * latido y el contador de fallas sí se actualizan siempre.
   */
  errorRepeatMs?: number;
};

export const DEFAULT_ERROR_REPEAT_MS = 10 * 60 * 1000;

export function createPrismaRecorder(
  db: AutomationRegistryDb,
  options: PrismaRecorderOptions = {}
): RunRecorder {
  const errorRepeatMs = options.errorRepeatMs ?? DEFAULT_ERROR_REPEAT_MS;
  const lastErrorRow = new Map<string, { message: string; at: number }>();

  /** ¿Esta falla ya quedó escrita hace poco con el mismo texto? */
  function isRepeatedError(run: RunRecord, message: string | null): boolean {
    if (run.status !== 'ERROR') {
      lastErrorRow.delete(run.key);
      return false;
    }
    const previous = lastErrorRow.get(run.key);
    const at = run.finishedAt.getTime();
    if (previous && previous.message === (message ?? '') && at - previous.at < errorRepeatMs) {
      return true;
    }
    lastErrorRow.set(run.key, { message: message ?? '', at });
    return false;
  }

  return {
    async record(run: RunRecord): Promise<void> {
      const failed = run.status === 'ERROR';
      const message = run.message === null ? null : sanitizeText(run.message, MAX_MESSAGE_LENGTH);
      const shortError = failed ? sanitizeText(run.message ?? 'Error sin mensaje') : null;

      const job = await db.automationJob.upsert({
        where: { name: run.key },
        create: {
          name: run.key,
          description: run.description,
          intervalSeconds: run.intervalSeconds,
          lastRunAt: run.finishedAt,
          lastOkAt: failed ? null : run.finishedAt,
          lastErrorAt: failed ? run.finishedAt : null,
          lastError: shortError,
          lastProcessed: failed ? 0 : run.processed,
          runs: 1,
          failures: failed ? 1 : 0,
        },
        update: {
          // La descripción y el intervalo los manda el código: si cambian en un
          // despliegue, la pantalla los refleja sin tocar la base a mano.
          description: run.description,
          intervalSeconds: run.intervalSeconds,
          lastRunAt: run.finishedAt,
          runs: { increment: 1 },
          ...(failed
            ? { lastErrorAt: run.finishedAt, lastError: shortError, failures: { increment: 1 } }
            : { lastOkAt: run.finishedAt, lastProcessed: run.processed }),
        },
        select: { id: true },
      });

      const worthKeeping = run.processed > 0 || failed || run.status === 'WARN' || run.forceRecord;
      if (!worthKeeping) return;
      if (isRepeatedError(run, message)) return;

      await db.automationRun.create({
        data: {
          jobId: job.id,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          status: run.status,
          processed: run.processed,
          message,
          ...(run.detail ? { detail: run.detail } : {}),
        },
      });
    },

    async disabledKeys(): Promise<ReadonlySet<string>> {
      const rows = await db.automationJob.findMany({
        where: { enabled: false },
        select: { name: true },
      });
      return new Set(rows.map((row) => row.name));
    },
  };
}
