'use client';

import { useEffect, useState } from 'react';
import { normalizeSeatMap } from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';
import { adminApi } from '@/lib/api';
import type { EventHub } from '@/lib/platform-api';
import { CONSUMED_STATUSES, type AvailabilitySnapshot } from '../events/_shared/inventory-api';
import { readLayoutId } from '../events/_ticket/holds';
import { readOffers } from '../events/_ticket/read';

export type ZonaVivo = {
  id: string;
  nombre: string;
  precio: number;
  total: number;
  vendidos: number;
  libres: number;
  /** Porcentaje vendido, 0 a 100. */
  pct: number;
};

export type EventoVivo = {
  estado: 'cargando' | 'listo' | 'error';
  hub: EventHub | null;
  zonas: ZonaVivo[];
  total: number;
  vendidos: number;
  libres: number;
  pct: number;
  /** Suma de lo cobrado por canal (la misma cuenta de la ficha del evento); `null` si el API no la trae. */
  ingresos: number | null;
  mapa: SeatMapData | null;
  /** `true` cuando ya se sabe si el recinto tiene plano (el plano grande tarda unos segundos en llegar). */
  mapaListo: boolean;
  /** Estado de cada butaca por `seatId` en MAYÚSCULAS (`SOLD`, `AVAILABLE`…); `null` mientras se lee. */
  estados: Record<string, string> | null;
  /** Zona (oferta) de cada butaca: para resaltar una zona en el plano. */
  ofertaDe: Record<string, string> | null;
};

const VACIO: EventoVivo = {
  estado: 'cargando',
  hub: null,
  zonas: [],
  total: 0,
  vendidos: 0,
  libres: 0,
  pct: 0,
  ingresos: null,
  mapa: null,
  mapaListo: false,
  estados: null,
  ofertaDe: null,
};

type PaginaButacas = {
  items?: { seatId?: string | null; status?: string; offerId?: string | null }[];
  nextCursor?: string | null;
};

/**
 * Todo lo que una portada de evento necesita para decir «cuánto va»: ficha, zonas con su venta, plano real y el
 * estado de cada butaca. Lecturas silenciosas: un recinto sin plano (entrada general) simplemente no trae mapa.
 */
export function useEventoVivo(token: string | null, eventId: string | null): EventoVivo {
  const [datos, setDatos] = useState<EventoVivo>(VACIO);

  useEffect(() => {
    if (!token || !eventId) return;
    let vivo = true;
    setDatos(VACIO);

    (async () => {
      const [hub, snap] = await Promise.all([
        adminApi<EventHub>(`/events/manage/${eventId}/hub`, token, { silent: true }),
        adminApi<AvailabilitySnapshot>(`/inventory/${eventId}/availability`, token, {
          silent: true,
        }).catch(() => null),
      ]);
      const entradas = new Map((snap?.byOffer ?? []).map((o) => [o.offerId, o]));
      const zonas: ZonaVivo[] = readOffers(hub.event).map((o) => {
        const e = entradas.get(o.id);
        const total = e && e.total > 0 ? e.total : (o.totalQuantity ?? 0);
        const vendidos = e ? CONSUMED_STATUSES.reduce((s, k) => s + (e.counts[k] ?? 0), 0) : 0;
        return {
          id: o.id,
          nombre: o.name || o.zone,
          precio: o.basePrice,
          total,
          vendidos,
          libres: Math.max(0, total - vendidos),
          pct: total > 0 ? Math.min(100, (vendidos / total) * 100) : 0,
        };
      });
      const total = snap?.totalTickets ?? hub.inventory.total;
      const vendidos = snap
        ? CONSUMED_STATUSES.reduce((s, k) => s + (snap.totals?.[k] ?? 0), 0)
        : hub.inventory.sold;
      const ingresos = hub.channels.length
        ? hub.channels.reduce((s, c) => s + Number(c._sum?.totalAmount ?? 0), 0)
        : null;
      if (!vivo) return;
      setDatos({
        estado: 'listo',
        hub,
        zonas,
        total,
        vendidos,
        libres: Math.max(0, total - vendidos),
        pct: total > 0 ? Math.min(100, (vendidos / total) * 100) : 0,
        ingresos,
        mapa: null,
        mapaListo: false,
        estados: null,
        ofertaDe: null,
      });

      // Entrada general (sin plano en el evento): no se pide el plano ni el estado de butacas, así no hay 404 de ruido.
      if (!readLayoutId(hub.event)) {
        setDatos((d) => ({ ...d, mapaListo: true }));
        return;
      }

      const ofertaDe: Record<string, string> = {};
      const cargarEstados = async (): Promise<Record<string, string>> => {
        const estados: Record<string, string> = {};
        let cursor: string | null = null;
        for (let pagina = 0; pagina < 40 && vivo; pagina += 1) {
          const qs = new URLSearchParams({ limit: '5000' });
          if (cursor) qs.set('cursor', cursor);
          const res: PaginaButacas = await adminApi<PaginaButacas>(
            `/inventory/${eventId}/seats?${qs.toString()}`,
            token,
            { silent: true }
          );
          for (const it of res.items ?? []) {
            if (it.seatId && it.status) estados[it.seatId] = it.status.toUpperCase();
            if (it.seatId && it.offerId) ofertaDe[it.seatId] = it.offerId;
          }
          cursor = res.nextCursor ?? null;
          if (!cursor) break;
        }
        return estados;
      };
      // El plano (varios MB) y el estado de cada butaca se piden a la vez: tardan lo del más lento, no la suma.
      const pEstados = cargarEstados().catch(() => null);
      const crudo = await adminApi<unknown>(`/inventory/${eventId}/map`, token, {
        silent: true,
      }).catch(() => null);
      if (!vivo) return;
      const mapa = crudo ? normalizeSeatMap(crudo) : null;
      if (!mapa || !mapa.sections.some((sec) => sec.seats.length > 0)) {
        setDatos((d) => ({ ...d, mapaListo: true }));
        return;
      }
      setDatos((d) => ({ ...d, mapa, mapaListo: true }));
      const estados = await pEstados;
      if (vivo && estados) setDatos((d) => ({ ...d, estados, ofertaDe }));
    })().catch(() => {
      if (vivo) setDatos({ ...VACIO, estado: 'error' });
    });

    return () => {
      vivo = false;
    };
  }, [token, eventId]);

  return datos;
}
