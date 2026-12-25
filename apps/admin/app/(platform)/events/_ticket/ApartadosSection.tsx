'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import {
  geometriaDesde,
  PlanoApartados,
  V4Icon,
  type AccionesPlano,
  type DatosPlano,
} from '@boletera/ui';
import { eventTimeZone } from '@boletera/shared';
import { normalizeSeatMap, projectTo2D, resolveGeometry } from '@boletera/venue-engine';
import { adminApi, ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { PestanasEvento } from '../_v5/PestanasEvento';
import { readLayoutId } from './holds';
import { asRecord, formatWhen, readString } from './read';
import s from './apartados.module.scss';

const enviar = <T,>(ruta: string, token: string, cuerpo: unknown, method = 'POST') =>
  adminApi<T>(ruta, token, { method, body: JSON.stringify(cuerpo) });

/** «Se apartó 1 lugar», «Se apartaron 3 lugares». */
const se = (uno: string, varios: string, n: number) =>
  n === 1 ? `Se ${uno} 1 lugar` : `Se ${varios} ${n} lugares`;

/** Plano del evento: quién tiene cada butaca apartada, y apartar, soltar o bloquear con motivo. */
export function ApartadosSection({
  eventId,
  event,
  token,
  role,
  canOperate,
}: {
  eventId: string;
  event: unknown;
  token: string;
  role: string | null | undefined;
  canOperate: boolean;
}) {
  const row = asRecord(event);
  const titulo = readString(row.title) ?? 'Evento';
  const zona = eventTimeZone({
    timezone: readString(row.timezone),
    venue: asRecord(row.venue),
  });
  const layoutId = readLayoutId(event);
  const layout = encodeURIComponent(layoutId ?? 'plano');
  const id = encodeURIComponent(eventId);

  const acciones = useMemo<AccionesPlano>(() => {
    const base = `/layouts/${layout}/seats`;
    return {
      // Por apartado y no por butaca: si el que se veía venció y otra persona tomó el lugar, a esa no se le quita.
      soltar: async ({ holdIds }, motivo) => {
        const r = await enviar<{ released: number }>('/inventory/staff/holds/release', token, {
          holdIds,
          ...motivo,
        });
        return r.released === holdIds.length
          ? `${se('soltó', 'soltaron', r.released)}.`
          : `Se soltaron ${r.released} de ${holdIds.length}; los demás ya no estaban apartados.`;
      },
      apartar: async (seatIds, durationMinutes, motivo) => {
        await enviar(`${base}/hold`, token, { eventId, seatIds, durationMinutes, ...motivo });
        return `${se('apartó', 'apartaron', seatIds.length)}.`;
      },
      // Bloquear exige el plano del recinto: sin él no se ofrece.
      bloquear: layoutId
        ? async (seatIds, motivo) => {
            await enviar(`${base}/block`, token, { eventId, seatIds, ...motivo });
            return `${se('bloqueó', 'bloquearon', seatIds.length)}.`;
          }
        : undefined,
      desbloquear: async (seatIds, motivo) => {
        await enviar(`${base}/unblock`, token, { eventId, seatIds, ...motivo });
        return `${se('desbloqueó', 'desbloquearon', seatIds.length)}: a la venta otra vez.`;
      },
      guardarDuracion: canOperate
        ? async (minutes) => {
            await enviar(`/events/manage/${id}/hold-expiration`, token, { minutes }, 'PATCH');
            return `Duración del apartado: ${minutes} min.`;
          }
        : undefined,
    };
  }, [layout, layoutId, token, eventId, id, canOperate]);

  return (
    <div className={s.pagina}>
      <nav className={s.ruta} aria-label="Ruta">
        <Link href="/events">Eventos</Link>
        <V4Icon name="caret-right" size={13} />
        <Link href={`/events/${id}`}>{titulo}</Link>
        <V4Icon name="caret-right" size={13} />
        <span>Plano</span>
      </nav>
      <header className={s.cabeza}>
        <h1>Plano del evento</h1>
        <p>
          {titulo} · {formatWhen(row.startsAt, zona)}
        </p>
      </header>
      <PestanasEvento eventId={eventId} role={role} activa="apartados" />
      <PlanoApartados
        clave={`${eventId}|${token}`}
        cargarGeometria={async () => {
          const crudo = await adminApi<unknown>(`/inventory/${id}/map`, token, {
            silent: true,
          }).catch((error: unknown) => {
            // Evento sin plano: se dice así, no como falla.
            if (error instanceof ApiError && error.status === 404) return { sections: [] };
            throw error;
          });
          const mapa = normalizeSeatMap(crudo);
          return geometriaDesde(mapa, projectTo2D(resolveGeometry(mapa)));
        }}
        cargarDatos={async () => {
          const datos = await adminApi<DatosPlano>(`/hold-map/events/${id}`, token, {
            silent: true,
          });
          if (canOperate) return datos;
          return {
            ...datos,
            access: 'read',
            holds: datos.holds.map((h) => ({ ...h, canRelease: false })),
          };
        }}
        acciones={acciones}
        enVivoAfuera
        hrefBitacora={hasCapability(role, 'audit.view') ? '/audit' : undefined}
      />
    </div>
  );
}
