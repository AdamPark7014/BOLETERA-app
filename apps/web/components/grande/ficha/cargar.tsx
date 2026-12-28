import { Suspense, type ReactNode } from 'react';
import { api } from '@/lib/api';
import type { EventDateOption } from '@/lib/event-dates';
import { vigentes } from '@/lib/inicio/datos';
import type { EventoInicio } from '@/lib/inicio/tipos';
import { otrasParadas } from '@/lib/tienda/ficha-grande';
import { clasesComunes as enFicha } from '@/lib/tienda/hojas-grande';
import { Fechas } from './Fechas';
import { Gira } from './Gira';
import { TeGusta } from './TeGusta';
import type { FichaGrande } from './tipos';

/** Solo servidor: lo que la ficha «en grande» pide además del evento. Si el API falla, sale sin esas secciones. */
export async function cargarFichaGrande(event: {
  id: string;
  title: string;
  category?: string | null;
  genre?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  durationMinutes?: number | null;
  holdExpiration?: number | null;
  isSample?: boolean;
  venue?: { image?: string | null };
  dates?: EventDateOption[];
  artists?: { name: string; slug: string; role: 'HEADLINER' | 'SUPPORT' }[];
}): Promise<{ fechas: ReactNode; ficha: FichaGrande }> {
  // Las otras paradas salen del artista principal.
  const principal = event.artists?.find((a) => a.role === 'HEADLINER') ?? event.artists?.[0];
  const artista = principal
    ? await api<{ events?: EventoInicio[]; truncated?: boolean }>(
        `/discovery/artists/${encodeURIComponent(principal.slug)}`
      ).catch(() => null)
    : null;
  const fechas = event.dates ?? [];
  const yaEnFicha = [event.id, ...fechas.map((d) => d.id)];
  const ahora = new Date();
  const delArtista = vigentes(artista?.events ?? [], ahora);
  const paradas = otrasParadas(delArtista, new Set(yaEnFicha), ahora);
  // Con la lista cortada no se cuenta: saldrían menos ciudades de las que hay.
  const ciudades = artista?.truncated
    ? 0
    : new Set(delArtista.map((e) => e.venue?.city).filter(Boolean)).size;
  const mismaCiudad = new Set(fechas.map((d) => d.venue.city)).size === 1;

  return {
    fechas:
      fechas.length > 1 ? (
        <div className={enFicha.enFicha}>
          <Fechas dates={fechas} currentId={event.id} />
        </div>
      ) : null,
    ficha: {
      fechas: fechas.length,
      funciones: fechas.map((d) => d.startsAt),
      muestra: Boolean(event.isSample),
      insignias: [
        ...(fechas.length > 1
          ? [`${fechas.length} fechas${mismaCiudad ? ` en ${fechas[0]!.venue.city}` : ''}`]
          : []),
        ...(ciudades > 1 ? [`Fechas en ${ciudades} ciudades`] : []),
      ],
      fotoRecinto: event.venue?.image,
      durationMinutes: event.durationMinutes,
      holdSeconds: event.holdExpiration,
      conGira: paradas.length > 0,
      // Cada parte en su contenedor y con llave: así ninguna queda suelta si React la manda aparte.
      despues: (
        <>
          <div key="gira">
            <Gira artista={principal?.name ?? ''} paradas={paradas} />
          </div>
          <div key="parecidos">
            <Suspense fallback={null}>
              <TeGusta
                category={event.category}
                genre={event.genre}
                titulo={event.title}
                ocultar={yaEnFicha}
                fotoDeEsta={event.bannerImage || event.image}
              />
            </Suspense>
          </div>
        </>
      ),
    },
  };
}
