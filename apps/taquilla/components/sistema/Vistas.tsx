'use client';

import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Glifo, type Tema } from '@boletera/ui/src/sistema';
import { V4Root } from '@boletera/ui';
import type { Venue3DViewerProps } from '@boletera/venue-3d';
import { normalizeSeatMap } from '@boletera/venue-engine';
import { PosSeatMap } from '@/components/PosSeatMap';
import { seVende } from './estados';
import type { ModeloVenta } from './modelo';

/**
 * El plano completo de hoy (niveles, calor de precio y de vista, salidas) y la vista 3D, encima de la venta.
 * Nada de eso se reescribió: el plano es `PosSeatMap` y el visor es el de `@boletera/venue-3d`.
 */
export function Vistas({
  modo,
  m,
  estados,
  tema,
  onCerrar,
}: {
  modo: 'plano' | '3d';
  m: ModeloVenta;
  estados: Record<string, string>;
  tema: Tema;
  onCerrar: () => void;
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCerrar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [onCerrar]);

  const ofertas = useMemo(
    () =>
      m.ofertas.map((o) => ({
        id: o.id,
        zone: o.zone || '',
        name: o.name,
        basePrice: o.basePrice,
      })),
    [m.ofertas]
  );

  return (
    <div className="velo vistas">
      <section
        className="card hoja-vistas"
        role="dialog"
        aria-modal="true"
        aria-label={modo === '3d' ? 'Vista 3D' : 'Plano completo'}
      >
        <div className="enc">
          <h2>{modo === '3d' ? 'Vista 3D' : 'Plano completo'}</h2>
          <button type="button" className="circ" aria-label="Cerrar" onClick={onCerrar} autoFocus>
            <Glifo nombre="x" peso="bold" tam={20} />
          </button>
        </div>
        <V4Root theme={tema === 'oscuro' ? 'dark' : 'light'} eventHue={null} className="vistas-v4">
          {modo === '3d' ? (
            <Vista3D m={m} estados={estados} />
          ) : (
            <PosSeatMap
              eventId={m.evento?.id ?? ''}
              mapData={m.mapData}
              selected={[...m.elegidas]}
              offers={ofertas}
              globo={false}
              onToggle={m.onButaca}
            />
          )}
        </V4Root>
      </section>
    </div>
  );
}

function Vista3D({ m, estados }: { m: ModeloVenta; estados: Record<string, string> }) {
  const [Visor, setVisor] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [falla, setFalla] = useState(false);
  const [alto, setAlto] = useState(480);
  const mapa = useMemo(() => normalizeSeatMap(m.mapData ?? { sections: [] }), [m.mapData]);

  useEffect(() => {
    let vivo = true;
    import('@boletera/venue-3d')
      .then((mod) => {
        if (vivo) setVisor(() => mod.Venue3DViewer);
      })
      .catch(() => {
        if (vivo) setFalla(true);
      });
    const medir = () => setAlto(Math.max(320, window.innerHeight - 200));
    medir();
    window.addEventListener('resize', medir);
    return () => {
      vivo = false;
      window.removeEventListener('resize', medir);
    };
  }, []);

  // Precio y sección de venta de cada butaca, igual que en el plano.
  const porSeccion = useMemo(() => {
    const out = new Map<string, { id?: string; precio?: number }>();
    for (const sec of mapa.sections) {
      const o = m.ofertas.find(
        (x) =>
          (x.zone ?? '').toLowerCase() === (sec.slug ?? '').toLowerCase() ||
          (x.zone ?? '').toLowerCase() === (sec.name ?? '').toLowerCase()
      );
      out.set(sec.id, { id: o?.id, precio: o ? Number(o.basePrice) : undefined });
    }
    return out;
  }, [mapa, m.ofertas]);

  const butacas = useMemo(
    () =>
      mapa.sections.flatMap((sec) =>
        sec.seats.map((seat) => {
          const st = estados[seat.id];
          return {
            id: seat.id,
            label: seat.label,
            x: seat.x,
            y: seat.y,
            z: seat.position?.y ?? seat.elevation ?? 0,
            rotation: seat.rotation ?? 0,
            row: seat.row,
            elevation: seat.elevation,
            position: seat.position,
            rotation3d: seat.rotation3d,
            coord3d: seat.coord3d,
            visibility: seat.visibility,
            metadata: seat.metadata,
            section: sec.name,
            color: sec.color ?? '#73ABE3',
            price: porSeccion.get(sec.id)?.precio,
            levelId: seat.levelId ?? sec.levelId,
            status: seat.visibility?.blocked
              ? ('blocked' as const)
              : st === 'held'
                ? ('held' as const)
                : seVende(st)
                  ? ('available' as const)
                  : ('sold' as const),
          };
        })
      ),
    [mapa, estados, porSeccion]
  );

  if (falla) return <p className="sub">La vista 3D no se pudo abrir en este equipo.</p>;
  if (!Visor) return <p className="sub">Cargando la vista 3D…</p>;
  return (
    <Visor
      mode="orbit"
      height={alto}
      currency="MXN"
      seats={butacas}
      selectedIds={[...m.elegidas]}
      onToggleSeat={(id) => {
        const b = butacas.find((x) => x.id === id);
        if (!b || b.status !== 'available') return;
        const sec = mapa.sections.find((s) => s.seats.some((x) => x.id === id));
        m.onButaca(id, sec ? porSeccion.get(sec.id)?.id : undefined);
      }}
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
  );
}
