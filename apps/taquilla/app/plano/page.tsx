'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { geometriaDesde, PlanoApartados, type AccionesPlano, type DatosPlano } from '@boletera/ui';
import { normalizeSeatMap, projectTo2D, resolveGeometry } from '@boletera/venue-engine';
import { EventPicker, type EventPickerRow } from '@/components/EventPicker';
import { PosShell } from '@/components/PosShell';
import { PaginaV5 } from '@/components/v5/PaginaV5';
import { ApiError, apiJson, getTaquillaToken } from '@/lib/auth';
import s from './plano.module.scss';

/** La caja suelta solo lo suyo y no aparta ni bloquea desde aquí (permisos aprobados el 25-12). */
const acciones: AccionesPlano = {
  soltar: async ({ holdIds }, { reason }) => {
    const r = await apiJson<{ released: number }>('/taquilla/holds/release', {
      method: 'POST',
      body: JSON.stringify({ holdIds, reason }),
    });
    return r.released === 1 ? 'Se soltó 1 lugar.' : `Se soltaron ${r.released} lugares.`;
  },
};

function Plano() {
  const router = useRouter();
  const eventId = useSearchParams().get('eventId') ?? '';
  const [events, setEvents] = useState<EventPickerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (!getTaquillaToken()) router.replace('/login');
  }, [router]);

  useEffect(() => {
    apiJson<EventPickerRow[]>('/taquilla/events')
      .then((data) => setEvents(Array.isArray(data) ? data : []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, []);

  const elegido = events.find((e) => e.id === eventId);
  const id = encodeURIComponent(eventId);

  return (
    <PosShell title="Plano de apartados" backHref="/venta" size="wide" variant="v5">
      <PaginaV5
        titulo={eventId ? 'Plano de apartados' : 'Plano: elige función'}
        ancha
        aparte={
          eventId ? (
            <button type="button" className={s.cambiar} onClick={() => router.push('/plano')}>
              {elegido?.title ?? 'Función'} · Cambiar
            </button>
          ) : null
        }
      >
        {eventId ? (
          <div className={s.quiosco}>
            <PlanoApartados
              key={eventId}
              clave={eventId}
              cargarGeometria={async () => {
                const crudo = await apiJson<unknown>(`/inventory/${id}/map`).catch(
                  (error: unknown) => {
                    if (error instanceof ApiError && error.status === 404) return { sections: [] };
                    throw error;
                  }
                );
                const mapa = normalizeSeatMap(crudo);
                return geometriaDesde(mapa, projectTo2D(resolveGeometry(mapa)));
              }}
              cargarDatos={async () => {
                const datos = await apiJson<DatosPlano>(`/hold-map/events/${id}`);
                // En la caja manda la regla de caja aunque entre un administrador: aquí se suelta solo lo propio.
                return {
                  ...datos,
                  access: datos.access === 'read' ? 'read' : 'box',
                  holds: datos.holds.map((h) => ({ ...h, canRelease: h.canRelease && h.mine })),
                };
              }}
              acciones={acciones}
              butacaMin={48}
            />
          </div>
        ) : (
          <EventPicker
            bare
            events={events}
            loading={loading}
            filter={filter}
            onFilterChange={setFilter}
            onSelect={(row) => router.push(`/plano?eventId=${encodeURIComponent(row.id)}`)}
          />
        )}
      </PaginaV5>
    </PosShell>
  );
}

export default function PlanoTaquillaPage() {
  return (
    <Suspense>
      <Plano />
    </Suspense>
  );
}
