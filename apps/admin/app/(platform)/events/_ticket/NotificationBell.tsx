'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatCurrency } from '@boletera/ui';
import { formatRelative } from '../../dashboard/format';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { DECIDE_PENDIENTES } from '../../taquilla/PendientesSinRed';
import styles from './frame.module.scss';

type Alert = {
  key: string;
  label: string;
  /** Segunda línea en «Por atender»: hoy, desde cuándo espera. */
  detalle?: string;
  count: number;
  href: string;
  tone: 'danger' | 'warn';
};

const REFRESH_MS = 60_000;

/** «Por devolver $X»: cobrado sin boleto que nadie ha confirmado como devuelto, y desde cuándo el más viejo. */
async function porDevolver(token: string): Promise<Alert[]> {
  const r = await adminApi<{
    count: number;
    amounts: { currency: string; amount: number }[];
    since: string | null;
  }>('/admin/orders/por-devolver', token);
  if (!r.count) return [];
  // Una cifra por moneda: pesos y dólares no se suman.
  const cifras = r.amounts.map((a) =>
    a.currency === 'MXN'
      ? formatCurrency(a.amount)
      : new Intl.NumberFormat('es-MX', { style: 'currency', currency: a.currency }).format(a.amount)
  );
  return [
    {
      key: 'reembolsos',
      label: cifras.length ? `Por devolver ${cifras.join(' y ')}` : 'Órdenes por devolver',
      detalle: r.since ? `el más viejo ${formatRelative(r.since)}` : undefined,
      count: r.count,
      // Ahí están los de reventa, abonos y membresías, y la liga a las ventas de boletos.
      href: '/orders/refunds',
      tone: 'danger',
    },
  ];
}

async function automationAlerts(token: string): Promise<Alert[]> {
  const data = await adminApi<{
    summary?: { failing?: number; late?: number };
    notifications?: { outbox?: { failed?: number } };
  }>('/admin/automations', token);
  const out: Alert[] = [];
  const failing = data.summary?.failing ?? 0;
  const late = data.summary?.late ?? 0;
  const failed = data.notifications?.outbox?.failed ?? 0;
  if (failing > 0)
    out.push({
      key: 'fallas',
      label: 'Procesos con falla',
      count: failing,
      href: '/automations',
      tone: 'danger',
    });
  if (late > 0)
    out.push({
      key: 'atrasados',
      label: 'Procesos atrasados',
      count: late,
      href: '/automations',
      tone: 'warn',
    });
  if (failed > 0)
    out.push({
      key: 'avisos',
      label: 'Avisos a compradores sin entregar',
      count: failed,
      href: '/automations',
      tone: 'warn',
    });
  return out;
}

/** Alertas críticas de venta: las mismas que el Tablero cuenta como «críticas» (revisión r11: campana 2, tablero 8). */
async function criticalSalesAlerts(token: string): Promise<Alert[]> {
  const data = await adminApi<{ alerts?: { severity?: string }[] }>('/metrics/alerts', token);
  const critical = (data.alerts ?? []).filter((a) => a.severity === 'critical').length;
  return critical > 0
    ? [
        {
          key: 'ventas',
          label: critical === 1 ? 'Alerta crítica de venta' : 'Alertas críticas de venta',
          count: critical,
          href: '/dashboard#alertas',
          tone: 'danger',
        },
      ]
    : [];
}

/** Ventas sin red que una caja cobró y el servidor no tiene (cortes cerrados con gerente). */
async function salesWithoutNetwork(token: string): Promise<Alert[]> {
  const ventas = await adminApi<unknown[]>('/taquilla/pendientes', token);
  return Array.isArray(ventas) && ventas.length
    ? [
        {
          key: 'sin_red',
          label: 'Ventas sin red por revisar',
          count: ventas.length,
          href: '/taquilla#sin-red',
          tone: 'danger',
        },
      ]
    : [];
}

export type AvisoCampana = Alert;

async function cargarAvisos(
  token: string,
  canOrders: boolean,
  canAutomations: boolean,
  canPending: boolean
): Promise<Alert[]> {
  const next: Alert[] = [];
  const tasks: Promise<void>[] = [];
  if (canOrders) {
    tasks.push(porDevolver(token).then((list) => void next.push(...list)));
  }
  if (canAutomations) tasks.push(automationAlerts(token).then((list) => void next.push(...list)));
  if (canOrders) tasks.push(criticalSalesAlerts(token).then((list) => void next.push(...list)));
  if (canPending) tasks.push(salesWithoutNetwork(token).then((list) => void next.push(...list)));
  const results = await Promise.allSettled(tasks);
  // Todo falló (sin red): se lanza para que React Query conserve lo último que se supo.
  if (results.every((r) => r.status === 'rejected')) throw new Error('Avisos no disponibles');
  next.sort((a, b) => (a.tone === b.tone ? b.count - a.count : a.tone === 'danger' ? -1 : 1));
  return next;
}

/**
 * Avisos que piden acción, listos para pintar en cualquier campana del panel (la de siempre y la del marco v5).
 * Se consultan al abrir el panel y cada minuto; un fallo de red no borra lo último que se supo.
 * Es UNA consulta compartida (React Query): la campana del marco y «Por atender» del Tablero leen la misma, en vez de
 * pedir los tres endpoints dos veces al abrir y dos veces por minuto.
 */
export function useAvisos(token: string | null, role: string | null) {
  const canOrders = hasCapability(role, 'orders.view');
  const canAutomations = hasCapability(role, 'marketing.manage');
  const canPending = DECIDE_PENDIENTES.has(role ?? '');
  const enabled = Boolean(token) && (canOrders || canAutomations || canPending);
  const { data: alerts = null } = useQuery({
    queryKey: ['avisos-campana', role, canOrders, canAutomations, Boolean(token)],
    queryFn: () => cargarAvisos(token as string, canOrders, canAutomations, canPending),
    enabled,
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS / 2,
    retry: false,
  });
  const total = alerts?.reduce((sum, a) => sum + a.count, 0) ?? 0;
  const urgent = alerts?.some((a) => a.tone === 'danger') ?? false;
  return { alerts, enabled, total, urgent };
}

/**
 * Campana de avisos: solo lo que pide una acción, cada uno con su pantalla.
 */
export function NotificationBell({ token, role }: { token: string | null; role: string | null }) {
  const pathname = usePathname();
  const { alerts, enabled, total, urgent } = useAvisos(token, role);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!enabled) return null;

  return (
    <div className={styles.bellBox} ref={boxRef}>
      <button
        type="button"
        className={styles.bell}
        aria-label={total > 0 ? `Avisos: ${total} piden acción` : 'Avisos: nada pendiente'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {total > 0 ? (
          <span className={urgent ? styles.bellBadgeDanger : styles.bellBadge} aria-hidden="true">
            {total > 99 ? '99+' : total}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className={styles.bellPanel} role="dialog" aria-label="Avisos">
          <p className={styles.searchGroupLabel}>Piden acción</p>
          {alerts && alerts.length > 0 ? (
            <ul>
              {alerts.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className={styles.searchHit}>
                    <span className={styles.bellItem}>
                      <span
                        className={a.tone === 'danger' ? styles.bellDotDanger : styles.bellDotWarn}
                        aria-hidden="true"
                      />
                      <span className={styles.searchLabel}>{a.label}</span>
                    </span>
                    <span className={styles.searchSection}>{a.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.bellEmpty}>
              {alerts ? 'Todo en orden. Nada pide acción.' : 'Revisando…'}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
