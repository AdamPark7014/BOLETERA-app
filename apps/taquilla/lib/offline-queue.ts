import type { OfflinePosPayload } from './pos';
import { OfflineSyncError, dropFailedSync, keepFailedSync, pushFailedSync } from './pos';
import { STORE_SALES, idbAvailable, idbCount, idbDelete, idbGetAll, idbPut } from './idb';

/**
 * Cola de ventas hechas sin red.
 *
 * Ahora usa el helper compartido de IndexedDB: antes abría la base con su
 * propia versión y cualquier almacén nuevo (manifiestos, escaneos) la habría
 * dejado inservible con un VersionError.
 */

export interface QueuedSale {
  id: string;
  payload: OfflinePosPayload | Record<string, unknown>;
  createdAt: string;
}

export async function enqueueSale(
  payload: OfflinePosPayload | Record<string, unknown>
): Promise<void> {
  if (!idbAvailable()) return;
  const id =
    (payload as OfflinePosPayload).clientSaleId ||
    (typeof crypto !== 'undefined' ? crypto.randomUUID() : String(Date.now()));
  // Always stamp a stable id so sync can hit Order.(organizationId, clientSaleId).
  const stamped: OfflinePosPayload | Record<string, unknown> = {
    ...payload,
    clientSaleId: id,
    checkoutData: {
      ...((payload as OfflinePosPayload).checkoutData || {}),
      clientSaleId: id,
    },
  };
  await idbPut<QueuedSale>(STORE_SALES, {
    id,
    payload: stamped,
    createdAt: new Date().toISOString(),
  });
}

export async function getQueueSize(): Promise<number> {
  if (!idbAvailable()) return 0;
  return idbCount(STORE_SALES).catch(() => 0);
}

/**
 * Envía la cola una a una. Un fallo NO detiene el resto: antes bastaba una
 * venta rechazada por el API para dejar bloqueadas todas las demás del turno.
 *
 * `send` debe LANZAR si el servidor no registró la venta (ver `syncQueuedSale`): solo si regresa se borra de la cola.
 * Una venta rechazada se queda en IndexedDB (ya está cobrada al cliente), queda apuntada en `failedSync` con su motivo
 * (`review` si el rechazo fue del servidor, no de la red) y se reintenta en la siguiente vuelta. Lo apuntado de las
 * ventas que ya subieron se quita una por una; el resto sigue apuntado.
 */
export async function flushQueue(
  send: (payload: QueuedSale['payload']) => Promise<void>
): Promise<number> {
  if (!idbAvailable()) return 0;
  let all: QueuedSale[];
  try {
    all = await idbGetAll<QueuedSale>(STORE_SALES);
  } catch {
    // Sin poder leer la cola no se sabe qué sigue en ella: no se toca lo apuntado.
    return 0;
  }
  let count = 0;
  const stillQueued: string[] = [];
  for (const sale of all) {
    try {
      await send(sale.payload);
      await idbDelete(STORE_SALES, sale.id);
      dropFailedSync(sale.id);
      count += 1;
    } catch (e) {
      stillQueued.push(sale.id);
      pushFailedSync({
        clientSaleId: sale.id,
        error: e instanceof Error ? e.message : 'sync failed',
        review: e instanceof OfflineSyncError,
      });
      // Sin red no tiene sentido seguir intentando el resto del lote.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        stillQueued.push(...all.slice(all.indexOf(sale) + 1).map((s) => s.id));
        break;
      }
    }
  }
  // Lo apuntado de ventas que ya no están en la cola (subieron antes o se resolvieron) deja de contar.
  keepFailedSync(stillQueued);
  return count;
}
