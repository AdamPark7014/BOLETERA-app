import {
  checkoutConflictFromBody,
  retryAfterTotalConfirmed,
  type TotalChangedConflict,
} from '@boletera/shared';
import type { OfflinePosPayload } from './pos';
import {
  dropFailedSync,
  getCashierId,
  keepFailedSync,
  pushFailedSync,
  sendQueuedSale,
} from './pos';
import { STORE_SALES, idbAvailable, idbCount, idbDelete, idbGet, idbGetAll, idbPut } from './idb';
import {
  aplicarEnvio,
  esDeOtroCajero,
  estadoDeVenta,
  payloadConTotalConfirmado,
  puedeReintentarAhora,
  snapshotDePayload,
  tocaReenviar,
  type VentaEnCola,
} from './queue-review';
import type { EnvioDeCola } from './sync-result';

/**
 * Cola de ventas hechas sin red.
 *
 * Ahora usa el helper compartido de IndexedDB: antes abría la base con su
 * propia versión y cualquier almacén nuevo (manifiestos, escaneos) la habría
 * dejado inservible con un VersionError.
 *
 * Cada fila lleva su seguimiento (ver `queue-review.ts`): intentos, el motivo ESTRUCTURADO si el servidor la rechazó
 * («Por revisar») o desde cuándo está «en proceso». Una venta ya está cobrada al cliente: solo sale de la cola cuando el
 * servidor la acepta o cuando el cajero la resuelve a mano; nunca se reenvía con otra clave.
 */

export interface QueuedSale extends VentaEnCola {
  id: string;
  payload: OfflinePosPayload | Record<string, unknown>;
  createdAt: string;
}

/** La cola cambió (venta nueva, enviada, marcada o resuelta): las pantallas que la muestran vuelven a leerla. */
export const QUEUE_EVENT = 'bt-queue-changed';

function announce() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(QUEUE_EVENT));
}

/** Se lanza cuando la venta NO quedó guardada en esta caja: la pantalla no puede decir «guardada» ni dar boletos. */
export const SALE_NOT_SAVED = 'No se pudo guardar la venta en esta caja.';

export async function enqueueSale(
  payload: OfflinePosPayload | Record<string, unknown>
): Promise<void> {
  if (!idbAvailable()) throw new Error(SALE_NOT_SAVED);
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
  try {
    // La misma clave ya guardada es la misma venta: se conserva la fila (con su seguimiento) y no se duplica.
    const existing = await idbGet<QueuedSale>(STORE_SALES, id);
    if (!existing) {
      await idbPut<QueuedSale>(STORE_SALES, {
        id,
        payload: stamped,
        createdAt: new Date().toISOString(),
      });
    }
  } catch {
    throw new Error(SALE_NOT_SAVED);
  }
  announce();
}

export async function getQueueSize(): Promise<number> {
  if (!idbAvailable()) return 0;
  return idbCount(STORE_SALES).catch(() => 0);
}

/** Toda la cola, la más vieja primero. Lanza si no se pudo leer: «no sé» no es «vacía». */
export async function listQueue(): Promise<QueuedSale[]> {
  if (!idbAvailable()) return [];
  const all = await idbGetAll<QueuedSale>(STORE_SALES);
  return all.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Envío: una venta a la vez, y ninguna dos veces a la vez
// ---------------------------------------------------------------------------

/** Ventas que están en vuelo ahora mismo: un doble toque o el temporizador no mandan la misma dos veces. */
const inFlight = new Set<string>();
let flushing = false;

/**
 * Manda UNA venta y guarda su nuevo estado. `payload` solo se pasa al confirmar un total nuevo: entonces la fila queda con
 * ese payload (misma clave), suba o no. Devuelve `null` si esa venta ya iba en camino.
 */
async function sendRow(
  row: QueuedSale,
  payload?: QueuedSale['payload']
): Promise<EnvioDeCola | null> {
  if (inFlight.has(row.id)) return null;
  inFlight.add(row.id);
  try {
    const next = payload ?? row.payload;
    // Un tipo de cola que no es de ventas no tiene nada que subir: se vacía como antes.
    const sale = (next as { type?: string }).type === 'pos';
    const envio: EnvioDeCola = sale
      ? await sendQueuedSale(next as OfflinePosPayload)
      : { kind: 'SUBIDA' };
    const updated = aplicarEnvio({ ...row, payload: next }, envio, new Date().toISOString());
    if (!updated) {
      await idbDelete(STORE_SALES, row.id);
      dropFailedSync(row.id);
    } else {
      await idbPut<QueuedSale>(STORE_SALES, updated as QueuedSale);
      if (envio.kind === 'RECHAZADA') {
        pushFailedSync({ clientSaleId: row.id, error: envio.message, review: true });
      }
    }
    return envio;
  } finally {
    inFlight.delete(row.id);
    announce();
  }
}

export interface FlushSummary {
  /** Ventas que subieron de verdad en esta pasada. */
  sent: number;
  /** Las que el servidor rechazó en esta pasada: ya están «por revisar», con su motivo. */
  newlyReview: QueuedSale[];
}

/**
 * Manda las ventas de la cola a las que les toca (ver `tocaReenviar`). `force`: arranque o vuelve la red; adelanta las que
 * solo esperaban red, no las que están en proceso. Un fallo NO detiene el resto. Una venta rechazada se queda en
 * IndexedDB «por revisar» y no se reenvía sola; una en proceso espera su calendario.
 */
export async function flushQueue(opts: { force?: boolean } = {}): Promise<FlushSummary> {
  const summary: FlushSummary = { sent: 0, newlyReview: [] };
  if (!idbAvailable() || flushing) return summary;
  flushing = true;
  try {
    let all: QueuedSale[];
    try {
      all = await listQueue();
    } catch {
      // Sin poder leer la cola no se sabe qué sigue en ella: no se toca nada.
      return summary;
    }
    const queued = new Set(all.map((s) => s.id));
    for (const listed of all) {
      // La fila pudo cambiar mientras tanto (la resolvió el cajero, la reenvió a mano): se vuelve a leer.
      const row = await idbGet<QueuedSale>(STORE_SALES, listed.id).catch(() => undefined);
      if (!row) {
        queued.delete(listed.id);
        continue;
      }
      if (!tocaReenviar(row, Date.now(), Boolean(opts.force))) continue;
      // La de otra persona espera a que entre ella; la caja no la pierde ni la manda a «Por revisar».
      if (esDeOtroCajero(row.payload, getCashierId())) continue;
      const envio = await sendRow(row);
      if (!envio) continue;
      if (envio.kind === 'SUBIDA') {
        summary.sent += 1;
        queued.delete(row.id);
      } else if (envio.kind === 'RECHAZADA') {
        const after = await idbGet<QueuedSale>(STORE_SALES, row.id).catch(() => undefined);
        if (after) summary.newlyReview.push(after);
      }
      // Sin red no tiene sentido seguir intentando el resto del lote.
      if (envio.kind === 'SIN_RESPUESTA' && typeof navigator !== 'undefined' && !navigator.onLine)
        break;
    }
    // Lo apuntado de ventas que ya no están en la cola (subieron o se resolvieron) deja de contar.
    keepFailedSync([...queued]);
    return summary;
  } finally {
    flushing = false;
    announce();
  }
}

export type ManualResult = EnvioDeCola['kind'] | 'BUSY' | 'WAIT' | 'MISSING' | 'NOT_APPLICABLE';

/**
 * «Reintentar ahora»: reenvía esa venta con su misma clave, sin esperar el calendario. No antes de 5 s desde su último
 * envío y nunca dos a la vez (un doble toque manda uno).
 */
export async function retryNow(id: string): Promise<ManualResult> {
  if (inFlight.has(id)) return 'BUSY';
  const row = await idbGet<QueuedSale>(STORE_SALES, id).catch(() => undefined);
  if (!row) return 'MISSING';
  if (!puedeReintentarAhora(row, Date.now())) return 'WAIT';
  const envio = await sendRow(row);
  return envio ? envio.kind : 'BUSY';
}

/**
 * «Confirmar $B y enviar»: la venta cuyo total cambió, ya confirmado el total nuevo con el cliente. Se reenvía la MISMA
 * `clientSaleId` con `expectedTotal` = el total nuevo (en mixto el efectivo sube y la tarjeta queda; si la venta guardaba
 * el efectivo recibido, este sube y el cambio se recalcula). Solo si sube de verdad sale de la cola; si falla queda con el
 * motivo nuevo (o con el aviso de red) y el total ya confirmado.
 */
export async function confirmAndSend(id: string): Promise<ManualResult> {
  if (inFlight.has(id)) return 'BUSY';
  const row = await idbGet<QueuedSale>(STORE_SALES, id).catch(() => undefined);
  if (!row) return 'MISSING';
  const conflict = row.revision ? checkoutConflictFromBody(row.revision) : null;
  if (conflict?.kind !== 'TOTAL_CHANGED') return 'NOT_APPLICABLE';
  const confirmed = retryAfterTotalConfirmed(
    snapshotDePayload(row.payload),
    conflict as TotalChangedConflict
  );
  const envio = await sendRow(row, payloadConTotalConfirmado(row.payload, confirmed));
  return envio ? envio.kind : 'BUSY';
}

/** «Ya devolví» / «Ya la resolví»: el cajero la resolvió con el cliente; sale de la cola y del aviso. */
export async function resolveQueued(id: string): Promise<void> {
  const row = await idbGet<QueuedSale>(STORE_SALES, id).catch(() => undefined);
  // Una venta en proceso no se resuelve a mano: el servidor todavía puede completarla.
  if (!row || estadoDeVenta(row) === 'EN_PROCESO') return;
  await idbDelete(STORE_SALES, id);
  dropFailedSync(id);
  announce();
}

/**
 * Un supervisor cerró el turno de `cajeroId` con estas ventas sin registrar: se quedan en la lista. Las suyas dejan de
 * bloquear; las que vendió otra persona dejan de detenerlo a él, pero todavía salen en el corte de quien las vendió.
 */
export async function markSupervisorClosed(ids: string[], cajeroId: string): Promise<void> {
  const at = new Date().toISOString();
  for (const id of ids) {
    const row = await idbGet<QueuedSale>(STORE_SALES, id).catch(() => undefined);
    if (!row) continue;
    const marca = esDeOtroCajero(row.payload, cajeroId)
      ? { avisadaEn: [...new Set([...(row.avisadaEn ?? []), cajeroId])] }
      : { supervisorClosedAt: at };
    await idbPut<QueuedSale>(STORE_SALES, { ...row, ...marca });
  }
  announce();
}
