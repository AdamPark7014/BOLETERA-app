'use client';

import { useQuery } from '@tanstack/react-query';
import { http } from '../http';
import { queryKeys } from '../query-keys';
import { useSession } from '../use-session';
import type { PlatformOverview, RealtimeDashboard } from '../platform-api';

export type AnalyticsPeriod = 'WEEK' | 'MONTH' | 'YEAR';
export type PromoterDashboard = {
  metrics?: {
    totalRevenue?: number;
    totalOrders?: number;
    totalTicketsSold?: number;
    netRevenue?: number;
    currency?: string;
  };
  topEvents?: {
    eventId: string;
    eventTitle: string;
    revenue: number;
    orders: number;
  }[];
};

/**
 * Roles a los que el API (`GET /admin/platform/overview`) les abre este resumen. Los demás recibían un 403 en cada
 * carga del tablero (Finanzas lo abre para las métricas, no para esto). Solo evita la petición: no cambia
 * quién ve qué; el API sigue siendo quien decide.
 */
const OVERVIEW_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'PROMOTER', 'VENUE_MANAGER']);

export function usePlatformOverview() {
  const { role } = useSession();
  const allowed = role != null && OVERVIEW_ROLES.has(role.toUpperCase());
  const query = useQuery({
    queryKey: [...queryKeys.overview.platform(), allowed],
    queryFn: ({ signal }) => http<PlatformOverview>('/admin/platform/overview', { signal }),
    enabled: allowed,
  });
  // Una consulta apagada queda «pendiente» para siempre y el tablero se vería cargando sin fin: sin permiso se
  // entrega ya resuelta y sin datos, que es como el tablero pinta «sin resumen».
  // Mientras la sesión no trae el rol (`role == null`) se queda pendiente, como siempre.
  return (
    allowed || role == null ? query : { ...query, isPending: false, isLoading: false }
  ) as typeof query;
}

export function usePromoterAnalytics(organizationId: string | null, period: AnalyticsPeriod) {
  return useQuery({
    queryKey: queryKeys.analytics.promoter(organizationId ?? '', period),
    queryFn: ({ signal }) =>
      http<PromoterDashboard>(`/analytics/promoters/${organizationId}/dashboard?period=${period}`, {
        signal,
      }),
    enabled: Boolean(organizationId),
  });
}

export function useRealtimeDashboard(organizationId: string | null, eventId?: string) {
  return useQuery({
    queryKey: queryKeys.analytics.realtime(organizationId ?? '', eventId),
    queryFn: ({ signal }) => {
      const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
      return http<RealtimeDashboard>(`/reports/dashboard/realtime/${organizationId}${query}`, {
        signal,
      });
    },
    enabled: Boolean(organizationId),
    staleTime: 10_000,
  });
}
