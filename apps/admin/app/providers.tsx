'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider as UiToastProvider } from '@boletera/ui';
import { SessionProvider } from '@/lib/use-session';
import { SessionProvider as PanelSessionProvider } from '@/components/Session/SessionProvider';
import { isRetryableError } from '@/lib/http';
import { queryKeys } from '@/lib/query-keys';
import { ErrorBoundary } from '@/components/ErrorBoundary';

function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 2 * 60_000,
        gcTime: 30 * 60_000,
        retry: (failureCount, error) => failureCount < 3 && isRetryableError(error),
        retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 30_000),
        refetchOnWindowFocus: false,
      },
      mutations: {
        // Un reembolso o un corte que se quedó sin respuesta pudo haber pasado: repetirlo lo decide la persona.
        retry: false,
      },
    },
  });

  client.setQueryDefaults(queryKeys.events.all, { staleTime: 60_000 });
  client.setQueryDefaults(queryKeys.orders.all, {
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  client.setQueryDefaults(queryKeys.analytics.all, {
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
  client.setQueryDefaults(queryKeys.venues.all, { staleTime: 10 * 60_000 });
  client.setQueryDefaults(queryKeys.organization.all, { staleTime: 10 * 60_000 });
  client.setQueryDefaults(queryKeys.branding.all, { staleTime: 30 * 60_000 });
  return client;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <ErrorBoundary>
      <SessionProvider>
        <QueryClientProvider client={queryClient}>
          {/*
            Dos proveedores de sesión conviven tras la integración de ramas:
            `lib/use-session` alimenta el shell y las consultas, y
            `components/Session` aporta las capacidades por rol que usan el
            panel, la bitácora y la pantalla de equipo. Ambos derivan del mismo
            token, así que no pueden discrepar; montar solo uno dejaba a las
            pantallas del otro reventando contra su propio ErrorBoundary.
          */}
          <PanelSessionProvider>
            <UiToastProvider>{children}</UiToastProvider>
          </PanelSessionProvider>
        </QueryClientProvider>
      </SessionProvider>
    </ErrorBoundary>
  );
}
