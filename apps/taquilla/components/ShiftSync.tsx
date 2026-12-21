'use client';

import { useCallback, useEffect } from 'react';
import { flushQueue } from '@/lib/offline-queue';
import { syncScans, listConflicts } from '@/lib/scan-queue';
import { getFailedSync, syncQueuedSale, type OfflinePosPayload } from '@/lib/pos';

/** La cola local se vacía en cualquier pantalla del turno, no solo en el inicio. */
export function ShiftSync() {
  const syncAll = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void flushQueue(async (payload) => {
      // Solo regresa si el servidor registró la venta; si la rechazó lanza y la venta se queda en la cola.
      if ((payload as OfflinePosPayload).type === 'pos') {
        await syncQueuedSale(payload as OfflinePosPayload);
      }
    }).then(() => {
      const failed = getFailedSync();
      if (!failed.length) return;
      // Las que rechazó el servidor van con su consejo; las que solo fallaron por la red se reintentan solas.
      const review = failed.filter((f) => f.review);
      const message = review.length
        ? review.length === 1
          ? `1 venta sin red quedó por revisar. ${review[0]!.error}`
          : `${review.length} ventas sin red quedaron por revisar. ${review[0]!.error}`
        : `${failed.length} venta(s) no se pudieron subir. Revisa el aviso de conflictos.`;
      window.dispatchEvent(new CustomEvent('bt-sync-conflict', { detail: { message } }));
    });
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
  }, []);

  useEffect(() => {
    syncAll();
    window.addEventListener('online', syncAll);
    return () => window.removeEventListener('online', syncAll);
  }, [syncAll]);

  return null;
}
