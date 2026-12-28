'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { eventoInicial } from '@/lib/evento-inicial';
import { logoutSession } from '@/lib/http';
import {
  downloadSalesCsv,
  getEventNumbers,
  listPortalEvents,
  type EventNumbers as Numbers,
  type PortalEvent,
} from '@/lib/promoter-api';
import { useSession } from '@/lib/use-session';

/**
 * Los datos del portal del promotor, los mismos para la pantalla de siempre y la del sistema único: sus eventos, el
 * que está viendo (`?e=`) y sus números, que se piden de nuevo cada minuto con la pestaña a la vista.
 */
export function usePortal() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const token = session.token;
  const [events, setEvents] = useState<PortalEvent[] | null>(null);
  const [numbers, setNumbers] = useState<Numbers | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const eventId = params.get('e') ?? eventoInicial(events ?? [])?.id ?? null;

  useEffect(() => {
    if (session.status === 'unauthenticated') router.replace('/login');
  }, [session.status, router]);

  useEffect(() => {
    if (!token) return;
    listPortalEvents(token)
      .then(setEvents)
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar tus eventos.')
      );
  }, [token]);

  const load = useCallback(() => {
    if (!token || !eventId) return;
    getEventNumbers(token, eventId)
      .then((n) => {
        setNumbers(n);
        setError('');
      })
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar las ventas.')
      );
  }, [token, eventId]);

  useEffect(() => {
    setNumbers(null);
    load();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  const go = (next: { m?: string; e?: string }) => {
    const q = new URLSearchParams(params.toString());
    if (next.m) q.set('m', next.m);
    if (next.e) q.set('e', next.e);
    router.replace(`/promotor?${q.toString()}`);
  };

  const download = async () => {
    if (!token || !eventId) return;
    setDownloading(true);
    try {
      await downloadSalesCsv(token, eventId);
    } finally {
      setDownloading(false);
    }
  };

  const salir = async () => {
    await logoutSession();
    window.location.replace('/login');
  };

  return {
    session,
    token,
    modulo: params.get('m'),
    events,
    eventId,
    current: events?.find((e) => e.id === eventId) ?? null,
    numbers,
    error,
    load,
    go,
    download,
    downloading,
    salir,
  };
}
