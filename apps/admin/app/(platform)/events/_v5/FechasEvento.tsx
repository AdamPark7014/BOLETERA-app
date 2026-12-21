'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { V4Icon } from '@boletera/ui';
import { listEvents, type EventRow } from '@/lib/platform-api';
import { datesFromEvent } from '@/lib/scheduling-api';
import { formatInZone } from '../_ticket/read';
import s from './resumen.module.scss';

/** Otras fechas de la misma serie (si el evento tiene varias funciones), de la más próxima a la más lejana. */
export function FechasPildoras({
  token,
  eventId,
  seriesId,
  zona,
}: {
  token: string;
  eventId: string;
  seriesId: string | null;
  zona: string;
}) {
  const [hermanas, setHermanas] = useState<EventRow[]>([]);
  useEffect(() => {
    if (!seriesId) return;
    let vivo = true;
    listEvents(token)
      .then((rows) => {
        if (!vivo) return;
        setHermanas(
          rows
            .filter((r) => (r as EventRow & { seriesId?: string | null }).seriesId === seriesId)
            .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)))
        );
      })
      .catch(() => setHermanas([]));
    return () => {
      vivo = false;
    };
  }, [token, seriesId]);

  if (hermanas.length <= 1) return null;
  return (
    <nav className={s.fechas} aria-label="Fechas del evento">
      {hermanas.map((r) => {
        const d = new Date(String(r.startsAt));
        const etiqueta = Number.isNaN(d.getTime()) ? '—' : formatInZone(d, zona, 'daymonth');
        return (
          <Link
            key={r.id}
            href={`/events/${r.id}`}
            className={r.id === eventId ? s.fechaOn : s.fecha}
            aria-current={r.id === eventId ? 'page' : undefined}
          >
            {etiqueta}
          </Link>
        );
      })}
    </nav>
  );
}

type Item = { key: string; label: string; href?: string; accion?: () => void };

/** Botón «…» de la portada: fechas, órdenes e inventario del evento, según el permiso del rol. */
export function MenuEvento({
  eventId,
  seriesId,
  puedeGestionar,
  puedeOrdenes,
  puedeInventario,
}: {
  eventId: string;
  seriesId: string | null;
  puedeGestionar: boolean;
  puedeOrdenes: boolean;
  puedeInventario: boolean;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  const items: Item[] = [];
  if (puedeGestionar) {
    if (seriesId) {
      items.push({
        key: 'fechas',
        label: 'Administrar fechas',
        href: `/events/series/${seriesId}`,
      });
    } else {
      items.push({
        key: 'agregar',
        label: ocupado ? 'Abriendo…' : 'Agregar otra fecha',
        accion: () => {
          setOcupado(true);
          setError(null);
          datesFromEvent(eventId)
            .then((r) => router.push(`/events/series/${r.seriesId}?agregar=1`))
            .catch((cause: unknown) => {
              setError(cause instanceof Error ? cause.message : 'No se pudo abrir.');
              setOcupado(false);
            });
        },
      });
    }
  }
  if (puedeGestionar) {
    items.push({
      key: 'arte',
      label: 'Arte del evento',
      href: `/events/${eventId}/arte`,
    });
  }
  if (puedeOrdenes) {
    items.push({
      key: 'ordenes',
      label: 'Ver órdenes',
      href: `/orders?evento=${encodeURIComponent(eventId)}`,
    });
  }
  if (puedeInventario) {
    items.push({
      key: 'inv',
      label: 'Abrir inventario',
      href: `/events/${eventId}?seccion=apartados`,
    });
  }
  if (items.length === 0) return null;

  return (
    <div className={s.menuCaja} ref={caja}>
      <button
        type="button"
        className={s.botonIcono}
        aria-label="Más acciones del evento"
        aria-haspopup="menu"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
      >
        <V4Icon name="dots-three" size={20} />
      </button>
      {abierto ? (
        <div className={s.menu} role="menu">
          {items.map((it) =>
            it.href ? (
              <Link
                key={it.key}
                href={it.href}
                role="menuitem"
                className={s.menuItem}
                onClick={() => setAbierto(false)}
              >
                {it.label}
              </Link>
            ) : (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className={s.menuItem}
                disabled={ocupado}
                onClick={it.accion}
              >
                {it.label}
              </button>
            )
          )}
          {error ? (
            <p className={s.menuError} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
