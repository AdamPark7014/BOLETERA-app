'use client';

import { useMemo, useState, type ComponentType } from 'react';
import type { Seat3D, Venue3DViewerProps } from '@boletera/venue-3d';
import { flatSeats, normalizeSeatMap } from '@boletera/venue-engine';
import { detectarEntornoVisor, esTelefonoTactil, visorRealistaActivo } from '@/lib/tienda/visor';
import { esAireLibre } from '@/lib/tienda/aire-libre';
import { asientoTipico } from '@/lib/tienda/asiento-tipico';
import { sinPartir } from '@/lib/tienda/separadores';
import { asientosVisor } from './asientos-visor';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';
import { AL_ACERCARSE } from '@/lib/tienda/precarga-3d';

type Mapa = Parameters<typeof normalizeSeatMap>[0];

export type ZonaVista = { clave: string; nombre: string; color: string };

type Vista = { clave: string; asiento: string; asientos: Seat3D[]; token: number };

/**
 * «Mira desde cada zona»: la vista real del visor 3D desde una butaca típica de la zona. El visor se baja hasta que
 * alguien lo pide; no elige lugares ni toca la compra.
 */
export function VistaPorZona({
  mapData,
  zonas,
  zonaDe,
  categoria,
  recinto,
}: {
  mapData: unknown;
  zonas: ZonaVista[];
  /** La zona (su clave) a la que pertenece una sección del plano. */
  zonaDe: (slug: string, nombre: string) => string | undefined;
  categoria?: string | null;
  /** Nombre del recinto: de él sale si se dibuja a cielo abierto. */
  recinto?: string | null;
}) {
  const [vista, setVista] = useState<Vista | null>(null);
  const [Visor, setVisor] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [fallo, setFallo] = useState(false);
  const mapa = useMemo(() => normalizeSeatMap(mapData as Mapa), [mapData]);

  // Solo las zonas con butacas: una pista de pie no tiene «desde dónde» mirar.
  const conButacas = new Set(
    mapa.sections.filter((s) => s.seats.length > 0).map((s) => zonaDe(s.slug ?? '', s.name))
  );
  const conVista = zonas.filter((z) => conButacas.has(z.clave));
  if (conVista.length === 0) return null;

  const ver = (clave: string) => {
    const claveDe = new Map(mapa.sections.map((s) => [s.id, zonaDe(s.slug ?? '', s.name)]));
    const colorDe = new Map(zonas.map((z) => [z.clave, z.color]));
    const planos = flatSeats(mapa);
    const asiento = asientoTipico(
      planos.filter((s) => claveDe.get(s.sectionId) === clave),
      mapa.venue?.stage
    );
    if (!asiento) return;
    const asientos = asientosVisor(mapa, (id) => colorDe.get(claveDe.get(id) ?? ''));
    setVista((v) => ({ clave, asiento, asientos, token: (v?.token ?? 0) + 1 }));
    if (Visor) return;
    setFallo(false);
    import('@boletera/venue-3d')
      .then((m) => setVisor(() => m.Venue3DViewer))
      .catch(() => setFallo(true));
  };

  const zona = conVista.find((z) => z.clave === vista?.clave);

  return (
    <div className={g.porZona}>
      <p>Mira el escenario desde cada zona</p>
      <div className={g.porZonaChips} role="group" aria-label="Zonas" {...AL_ACERCARSE}>
        {conVista.map((z) => (
          <button
            key={z.clave}
            type="button"
            aria-pressed={z.clave === vista?.clave}
            onClick={() => ver(z.clave)}
          >
            <i style={{ background: z.color }} aria-hidden="true" />
            {sinPartir(z.nombre)}
          </button>
        ))}
      </div>
      {vista && zona ? (
        <figure className={g.porZonaVista}>
          {Visor ? (
            <Visor
              key={vista.clave}
              mode="seat"
              realista={visorRealistaActivo(detectarEntornoVisor())}
              ligero={esTelefonoTactil()}
              aireLibre={mapa.venue?.openAir || esAireLibre(recinto)}
              aspecto={mapa.venue?.look}
              categoria={categoria ?? undefined}
              chrome={false}
              height={esTelefonoTactil() ? 240 : 360}
              seats={vista.asientos}
              selectedIds={[]}
              cameraCommand={{ token: vista.token, kind: 'seatView', seatId: vista.asiento }}
              stage={mapa.venue?.stage}
              aisles={mapa.venue?.aisles}
              obstacles={mapa.venue?.obstacles}
              stairs={mapa.venue?.stairs}
              exits={mapa.venue?.exits}
              furniture={mapa.venue?.furniture}
              focusPoints={mapa.venue?.focusPoints}
              levels={mapa.venue?.levels}
              mapData={mapa}
            />
          ) : (
            <p role="status">{fallo ? 'No pudimos cargar la vista 3D.' : 'Cargando la vista…'}</p>
          )}
          <figcaption>Vista desde {zona.nombre}, tomada en nuestro visor 3D.</figcaption>
        </figure>
      ) : null}
    </div>
  );
}
