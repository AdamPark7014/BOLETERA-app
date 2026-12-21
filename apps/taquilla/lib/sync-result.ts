/**
 * Lo que contesta `POST /taquilla/offline/sync/:terminalId` y cuándo una venta sin señal SÍ quedó subida.
 *
 * El API responde `{ synced, failed, errors[], failures[] }`: `errors` es solo texto y `failures` (aditivo, puede faltar en
 * un API anterior) trae el `code` y las cifras del 409 de cada venta que no subió. Una venta se borra de la cola local
 * únicamente cuando `ok` es verdadero: nunca se descarta una venta ya cobrada al cliente porque el servidor la rechazó.
 * Sin imports de ejecución: se prueba con `node --test --experimental-strip-types`.
 */

export interface SyncFailure {
  clientSaleId?: string;
  /** `SETTLEMENT_REFUND_REQUIRED`, `ORDER_FAILED`, `ORDER_PENDING`, `ORDER_TOTAL_CHANGED`… si el servidor lo mandó. */
  code?: string;
  message: string;
  /** La entrada completa (con `refundAmount`, `expectedTotal`, `total`…), lista para `checkoutConflictFromBody`. */
  body: Record<string, unknown>;
}

export interface SyncOutcome {
  ok: boolean;
  synced: number;
  failures: SyncFailure[];
}

export const SYNC_FALLBACK_MESSAGE =
  'La venta no se pudo subir. Se queda guardada en esta caja y se vuelve a intentar.';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function count(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : (value as number);
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}

/** `sent`: cuántas ventas se mandaron en esa llamada. */
export function readSyncResult(raw: unknown, sent: number): SyncOutcome {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const synced = count(r.synced);
  const failedCount = count(r.failed);

  const failures: SyncFailure[] = [];
  if (Array.isArray(r.failures)) {
    for (const entry of r.failures) {
      if (!entry || typeof entry !== 'object') continue;
      const body = entry as Record<string, unknown>;
      failures.push({
        clientSaleId: text(body.clientSaleId),
        code: text(body.code),
        message: text(body.message) ?? SYNC_FALLBACK_MESSAGE,
        body,
      });
    }
  }
  // API anterior: solo `errors` (texto). Cada texto es una venta que no subió.
  if (!failures.length && Array.isArray(r.errors)) {
    for (const entry of r.errors) {
      const message = text(entry);
      if (message) failures.push({ message, body: { message } });
    }
  }
  if (!failures.length && failedCount > 0) {
    failures.push({ message: SYNC_FALLBACK_MESSAGE, body: {} });
  }

  const ok = failures.length === 0 && failedCount === 0 && synced >= sent;
  // Sin fallo explícito pero sin subir (p. ej. la caja aún no tiene terminal): sigue en la cola, no se descarta.
  if (!ok && !failures.length) failures.push({ message: SYNC_FALLBACK_MESSAGE, body: {} });
  return { ok, synced, failures };
}
