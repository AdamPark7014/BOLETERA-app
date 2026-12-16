import type { Job, JobOutcome, Logger, PayoutsDb } from '../ports';

/**
 * Liquidaciones a promotores pendientes.
 *
 * Este job SÓLO avisa. No marca nada como pagado y no debe hacerlo mientras no
 * exista un carril bancario real: dar por completada una transferencia que
 * nunca salió del banco es dinero que el promotor cree tener y no tiene.
 *
 * `WORKER_AUTO_PAYOUT` existe desde antes y se sigue leyendo para que el log
 * diga en voz alta que se está ignorando. Borrar la variable en silencio haría
 * creer a quien la puso que la liquidación automática está corriendo.
 */
const PENDING = 'PENDING';

/** Tope por tick: el aviso no necesita paginar toda la cola. */
export const PAYOUT_SCAN_LIMIT = 20;

export type PendingPayoutsDeps = {
  db: PayoutsDb;
  logger: Logger;
  autoPayout: boolean;
};

/** Devuelve cuántas liquidaciones pendientes encontró (0 = no hay nada que avisar). */
export async function reportPendingPayouts(deps: PendingPayoutsDeps): Promise<number> {
  const pending = await deps.db.promoterPayout.findMany({
    where: { status: PENDING },
    take: PAYOUT_SCAN_LIMIT,
  });
  if (!pending.length) return 0;

  deps.logger.info(
    `Payouts pending (manual settlement required): ${pending.length}` +
      (deps.autoPayout ? ' — WORKER_AUTO_PAYOUT ignored until bank rail exists' : '')
  );
  return pending.length;
}

/** Cada cuánto se toma la foto de las liquidaciones pendientes. */
export const PENDING_PAYOUTS_INTERVAL_SECONDS = 15 * 60;

/** Importe de un `Decimal` de Prisma (o número/cadena) como número finito. */
function toNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** «$12,345.00 MXN»: sin símbolos raros, listo para una línea de pantalla. */
function money(amount: number, currency: string): string {
  const text = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${text} ${currency}`;
}

/**
 * Foto de lo que espera liquidación: cuántas y cuánto, POR MONEDA (sumar pesos y
 * dólares en una sola cifra sería un error mudo). No marca ni mueve nada.
 */
export async function summarizePendingPayouts(db: PayoutsDb): Promise<JobOutcome | null> {
  if (!db.promoterPayout.groupBy) return null;
  const groups = await db.promoterPayout.groupBy({
    by: ['currency'],
    where: { status: PENDING },
    _count: true,
    _sum: { netAmount: true },
  });

  const byCurrency = groups.map((group) => ({
    currency: String(group.currency),
    count: group._count,
    amount: toNumber(group._sum.netAmount),
  }));
  const count = byCurrency.reduce((sum, group) => sum + group.count, 0);
  if (count === 0) return { processed: 0 };

  const amounts = byCurrency.map((group) => money(group.amount, group.currency)).join(' + ');
  return {
    processed: count,
    message: `${count} ${count === 1 ? 'liquidación pendiente' : 'liquidaciones pendientes'} · ${amounts}`,
    detail: { byCurrency },
    // Cada 15 min queda una foto mientras haya pendientes: es el historial de cuánto tardan.
    record: true,
  };
}

export function createPendingPayoutsJob(deps: PendingPayoutsDeps): Job {
  return {
    name: 'processPendingPayouts',
    spec: {
      key: 'pending-payouts',
      description: 'Cuenta las liquidaciones a promotores que esperan pago manual y cuánto suman.',
      intervalSeconds: PENDING_PAYOUTS_INTERVAL_SECONDS,
    },
    async run() {
      await reportPendingPayouts(deps);
      const summary = await summarizePendingPayouts(deps.db);
      return summary ?? undefined;
    },
  };
}
