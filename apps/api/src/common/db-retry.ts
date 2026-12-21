import { Prisma } from '@prisma/client';

/**
 * Reintento ACOTADO de una transacción de base de datos que Postgres abortó por un interbloqueo (40P01) o por un fallo de
 * serialización (40001), o que Prisma cerró por tiempo o por falta de conexión (P2028, P2024). Es seguro porque la transacción hizo rollback completo: no quedó nada a medias.
 *
 * SOLO se envuelve la transacción de la base, NUNCA la llamada a la pasarela: repetir un cobro es lo único peor que un
 * boleto sin emitir. La liquidación de una orden ya cobrada (`completeOrder`, el «paso 3» de la venta síncrona de
 * taquilla) usa esto para que un interbloqueo no deje dinero capturado sin boleto.
 */
export const DB_RETRY_ATTEMPTS = 3;

const RETRYABLE_SQLSTATE = new Set(['40P01', '40001']);

/** ¿Postgres abortó esta transacción por interbloqueo o serialización (y se puede repetir entera)? */
export function isRetryableDbConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return true; // «write conflict or a deadlock» del motor de consultas
    // Transacción que Prisma cerró por tiempo (P2028) o sin conexión libre del pool (P2024): hizo rollback completo, igual
    // que un interbloqueo; sin esto una venta completable de taquilla acababa «por devolver» por un pico de carga.
    if (error.code === 'P2028' || error.code === 'P2024') return true;
    const sqlstate = (error.meta as { code?: unknown } | undefined)?.code;
    if (typeof sqlstate === 'string' && RETRYABLE_SQLSTATE.has(sqlstate)) return true; // P2010 de $queryRaw
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /deadlock detected|could not serialize access|\b40P01\b|\b40001\b/i.test(message);
}

/**
 * Corre `fn` (que abre su PROPIA transacción) hasta `attempts` veces mientras falle por interbloqueo/serialización, con
 * una espera corta y desfasada entre intentos para que los dos lados no choquen otra vez en el mismo instante. Cualquier
 * otro error, o agotar los intentos, se relanza tal cual.
 */
export async function withDbRetry<T>(
  fn: () => Promise<T>,
  opts: {
    attempts?: number;
    /** Aviso por cada reintento (para el registro y las pruebas). */
    onRetry?: (attempt: number, error: unknown) => void;
    /** Espera base en ms; las pruebas la ponen en 0. */
    baseDelayMs?: number;
  } = {}
): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? DB_RETRY_ATTEMPTS);
  const base = opts.baseDelayMs ?? 40;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= attempts || !isRetryableDbConflict(error)) throw error;
      opts.onRetry?.(attempt, error);
      const wait = base * attempt + Math.floor(Math.random() * base);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
