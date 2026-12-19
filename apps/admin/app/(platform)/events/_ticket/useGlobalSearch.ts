'use client';

import { useEffect, useRef, useState } from 'react';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { readOrderRows } from '../../orders/_bt/read';
import { formatMoney } from '../../orders/_ui/format';

/** Un resultado del buscador de arriba: pantalla, evento u orden, con su destino. */
export type SearchHit = {
  key: string;
  href: string;
  label: string;
  meta: string;
  group: 'Pantallas' | 'Eventos' | 'Órdenes';
};

type EventLite = { id: string; title: string; startsAt: string | null; venue: string | null };

const DAY = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function readEvents(payload: unknown): EventLite[] {
  const list = Array.isArray(payload) ? payload : [];
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id : null;
    const title = typeof row.title === 'string' ? row.title : null;
    if (!id || !title) return [];
    const venue =
      row.venue && typeof row.venue === 'object' ? (row.venue as { name?: unknown }) : {};
    return [
      {
        id,
        title,
        startsAt: typeof row.startsAt === 'string' ? row.startsAt : null,
        venue: typeof venue.name === 'string' ? venue.name : null,
      },
    ];
  });
}

/**
 * Datos para el buscador de arriba (Ctrl+K): además de pantallas, busca eventos por nombre o
 * recinto y órdenes por folio, correo o comprador. Los eventos se piden una vez al abrir el
 * buscador; las órdenes, al dejar de escribir (desde 3 letras), en el servidor.
 */
export function useGlobalSearch(
  query: string,
  open: boolean,
  token: string | null,
  role: string | null
): { events: SearchHit[]; orders: SearchHit[]; searching: boolean } {
  const eventsRef = useRef<EventLite[] | null>(null);
  const [eventsReady, setEventsReady] = useState(0);
  const [orders, setOrders] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const canEvents = hasCapability(role, 'events.view');
  const canOrders = hasCapability(role, 'orders.view');

  useEffect(() => {
    if (!open || !token || !canEvents || eventsRef.current) return;
    let alive = true;
    adminApi<unknown>('/admin/events', token)
      .then((payload) => {
        if (!alive) return;
        eventsRef.current = readEvents(payload);
        setEventsReady((n) => n + 1);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, token, canEvents]);

  const needle = query.trim();

  useEffect(() => {
    if (!token || !canOrders || needle.length < 3) {
      setOrders([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const id = window.setTimeout(() => {
      const params = new URLSearchParams({ search: needle, limit: '5' });
      adminApi<unknown>(`/admin/orders?${params.toString()}`, token)
        .then((payload) => {
          if (!alive) return;
          setOrders(
            readOrderRows(payload).rows.map((o) => ({
              key: `o-${o.id}`,
              href: `/orders/${o.id}`,
              label: `${o.publicId} · ${o.buyerName || o.buyerEmail || 'Sin nombre'}`,
              meta: formatMoney(o.amount, o.currency),
              group: 'Órdenes' as const,
            }))
          );
        })
        .catch(() => {
          if (alive) setOrders([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [needle, token, canOrders]);

  const folded = fold(needle);
  const events: SearchHit[] =
    folded.length < 2 || !eventsRef.current || eventsReady < 0
      ? []
      : eventsRef.current
          .filter((e) => fold(e.title).includes(folded) || fold(e.venue ?? '').includes(folded))
          .slice(0, 5)
          .map((e) => ({
            key: `e-${e.id}`,
            href: `/events/${e.id}`,
            label: e.title,
            meta: [e.startsAt ? DAY.format(new Date(e.startsAt)) : null, e.venue]
              .filter(Boolean)
              .join(' · '),
            group: 'Eventos' as const,
          }));

  return { events, orders, searching };
}
