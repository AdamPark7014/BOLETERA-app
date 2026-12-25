'use client';

import { useQuery } from '@tanstack/react-query';
import { http } from '../http';
import { queryKeys } from '../query-keys';

export type SalesReportRow = {
  channel: string;
  _sum: { totalAmount: string | null };
  _count: number;
};

export type ZReport = {
  sessionId: string;
  terminalName?: string;
  cashierId: string;
  /** Quién cerró el turno. */
  cashierName?: string | null;
  startedAt?: string;
  endedAt?: string;
  report?: unknown;
  /** Ventas sin red de ese turno que subieron después de cerrado. */
  registradasDespues?: { cuantas: number; efectivo: number };
  /** Ventas sin red de ese turno que se devolvieron o anularon en la caja. */
  resueltas?: { cuantas: number; total: number };
};

/** Caja abierta ahora (GET /taquilla/sessions/open). */
export type CajaAbierta = {
  sessionId: string;
  terminalName: string | null;
  cashierName: string | null;
  startedAt: string;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
};

export function useCajasAbiertas(organizationId: string | null) {
  return useQuery({
    queryKey: ['taquilla', 'cajas-abiertas', organizationId ?? ''],
    queryFn: ({ signal }) =>
      http<CajaAbierta[]>(`/taquilla/sessions/open?organizationId=${organizationId}`, { signal }),
    enabled: Boolean(organizationId),
    refetchInterval: 60_000,
  });
}

export function useSalesReport() {
  return useQuery({
    queryKey: queryKeys.reports.sales(),
    queryFn: ({ signal }) => http<SalesReportRow[]>('/admin/reports/sales', { signal }),
  });
}

export function useZReports(organizationId: string | null) {
  return useQuery({
    queryKey: queryKeys.reports.zReports(organizationId ?? ''),
    queryFn: ({ signal }) =>
      http<ZReport[]>(`/taquilla/z-reports?organizationId=${organizationId}`, { signal }),
    enabled: Boolean(organizationId),
  });
}

export function exportSalesReport(organizationId: string, signal?: AbortSignal) {
  return http<string>(`/reports/export/sales/${organizationId}`, {
    responseType: 'text',
    signal,
  });
}
