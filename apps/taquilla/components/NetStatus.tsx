'use client';

import { useCallback, useEffect, useState } from 'react';
import { TOKEN_WARN_MINUTES, tokenTimeLeftMs } from '@/lib/auth';
import { QUEUE_EVENT, listQueue } from '@/lib/offline-queue';
import { estadoDeVenta } from '@/lib/queue-review';
import { listConflicts, pendingScanCount } from '@/lib/scan-queue';
import styles from './NetStatus.module.scss';

export type OpsStatus = {
  online: boolean;
  /** Ventas sin red que esperan subir o siguen en proceso (las «por revisar» van aparte). */
  pendingSales: number;
  /** Ventas sin red que el servidor rechazó: el cajero las resuelve en el Corte. */
  reviewSales: number;
  pendingScans: number;
  conflicts: number;
  tokenMinutesLeft: number | null;
  refresh: () => void;
};

/**
 * Estado de red y de operaciones pendientes. Se refresca cada 5 s y ante los
 * eventos online/offline: el operador tiene que saber SIEMPRE si está vendiendo
 * contra el servidor o contra la cola local, y cuánto lleva sin sincronizar.
 */
export function useOpsStatus(): OpsStatus {
  const [online, setOnline] = useState(true);
  const [pendingSales, setPendingSales] = useState(0);
  const [reviewSales, setReviewSales] = useState(0);
  const [pendingScans, setPendingScans] = useState(0);
  const [conflicts, setConflicts] = useState(0);
  const [tokenMinutesLeft, setTokenMinutesLeft] = useState<number | null>(null);

  const refresh = useCallback(() => {
    if (typeof navigator !== 'undefined') setOnline(navigator.onLine);
    void listQueue()
      .then((rows) => {
        const review = rows.filter((r) => estadoDeVenta(r) === 'POR_REVISAR').length;
        setReviewSales(review);
        setPendingSales(rows.length - review);
      })
      .catch(() => undefined);
    void pendingScanCount().then(setPendingScans);
    void listConflicts().then((list) => setConflicts(list.length));
    const left = tokenTimeLeftMs();
    setTokenMinutesLeft(left == null ? null : Math.floor(left / 60000));
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 5000);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener(QUEUE_EVENT, refresh);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener(QUEUE_EVENT, refresh);
    };
  }, [refresh]);

  return { online, pendingSales, reviewSales, pendingScans, conflicts, tokenMinutesLeft, refresh };
}

export function NetStatus({ status }: { status: OpsStatus }) {
  const pending = status.pendingSales + status.pendingScans;
  const warnToken =
    status.tokenMinutesLeft != null && status.tokenMinutesLeft <= TOKEN_WARN_MINUTES;

  return (
    <div className={styles.wrap}>
      <span className={status.online ? styles.chip : styles.chipOff}>
        <span className={status.online ? styles.dotOn : styles.dotOff} aria-hidden="true" />
        {status.online
          ? pending > 0
            ? `En línea · ${pending} por subir`
            : 'En línea'
          : `Sin red${pending > 0 ? ` · ${pending} por subir` : ''}`}
      </span>
      {status.reviewSales > 0 ? (
        <span className={styles.meta}>{status.reviewSales} por revisar</span>
      ) : null}
      {status.conflicts > 0 ? (
        <span className={styles.meta}>{status.conflicts} conflictos</span>
      ) : null}
      {warnToken && status.tokenMinutesLeft != null ? (
        <span className={styles.meta}>Sesión {status.tokenMinutesLeft} min</span>
      ) : null}
    </div>
  );
}
