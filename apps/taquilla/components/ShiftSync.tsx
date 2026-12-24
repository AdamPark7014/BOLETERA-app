'use client';

import { useCallback, useEffect } from 'react';
import { flushQueue } from '@/lib/offline-queue';
import { consejoDeFila } from '@/lib/queue-advice';
import { syncScans, listConflicts } from '@/lib/scan-queue';

/** Cada cuánto se revisa qué ventas de la cola ya les toca reenviarse (su calendario: 15 s, 30 s, 1 min, 2 min, 5 min). */
const TICK_MS = 5000;

/** La cola local se vacía en cualquier pantalla del turno, no solo en el inicio. */
export function ShiftSync() {
  const syncSales = useCallback((force: boolean) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void flushQueue({ force })
      .then(({ newlyReview }) => {
        if (!newlyReview.length) return;
        // Solo las que el servidor acaba de rechazar: cada una queda «por revisar» con su consejo, según cómo pagó el cliente.
        const first = consejoDeFila(newlyReview[0]!);
        const message =
          newlyReview.length === 1
            ? `1 venta sin red quedó por revisar. ${first}`
            : `${newlyReview.length} ventas sin red quedaron por revisar. ${first}`;
        window.dispatchEvent(new CustomEvent('bt-sync-conflict', { detail: { message } }));
      })
      .catch(() => undefined);
  }, []);

  const syncAll = useCallback(() => {
    syncSales(true);
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void syncScans()
      .then(async () => {
        const conflicts = await listConflicts().catch(() => []);
        if (conflicts.length) {
          window.dispatchEvent(
            new CustomEvent('bt-sync-conflict', {
              detail: {
                message: `${conflicts.length} escaneo(s) en conflicto al sincronizar.`,
              },
            })
          );
        }
      })
      .catch(() => undefined);
  }, [syncSales]);

  useEffect(() => {
    syncAll();
    const tick = setInterval(() => syncSales(false), TICK_MS);
    window.addEventListener('online', syncAll);
    return () => {
      clearInterval(tick);
      window.removeEventListener('online', syncAll);
    };
  }, [syncAll, syncSales]);

  return null;
}
