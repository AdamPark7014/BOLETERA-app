'use client';

// «Plano del recinto» (maqueta recinto.html): la captura del visor, el plano 2D, el recinto para girarlo y la vista
// desde cada zona. El mapa pesa (miles de butacas): se baja solo cuando hace falta, y el plano 2D se dibuja como
// imagen.

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { Seat3D, Venue3DViewerProps } from '@boletera/venue-3d';
import type { SeatMapData } from '@boletera/shared';
import { API_BASE } from '@/lib/api';
import { SOBRIOS } from '@/lib/tienda/plano';
import { esAireLibre } from '@/lib/tienda/aire-libre';
import { AL_ACERCARSE, precargarAlVer } from '@/lib/tienda/precarga-3d';
import { dibujoPlano } from '@/lib/tienda/plano-dibujo';
import { detectarEntornoVisor, esTelefonoTactil, visorRealistaActivo } from '@/lib/tienda/visor';
import { Ico } from '../iconos';
import type { ZonaVista } from '../ficha/VistaPorZona';

const VistaPorZona = dynamic(() => import('../ficha/VistaPorZona').then((m) => m.VistaPorZona), {
  ssr: false,
});

type Plano = { mapa: SeatMapData; dibujo: string; zonas: ZonaVista[]; asientos: Seat3D[] };
type Modo = '3d' | '2d' | 'girar';

/** «Nivel 300 · 301», «Platea 103»… las secciones de un mismo nivel son una sola zona: un color y un botón, no cuarenta. */
const zonaDeNombre = (nombre: string) => {
  const [zona = nombre, seccion = ''] = nombre.split(' · ');
  return /^\d/.test(seccion) ? zona : zona.replace(/\s+\d{2,4}$/, '');
};
const porSeccion = (_slug: string, nombre: string) => zonaDeNombre(nombre);

export function PlanoRecinto({
  nombre,
  imagen,
  eventoId,
}: {
  nombre: string;
  /** Captura propia del visor 3D, si el recinto ya la tiene. */
  imagen: string | null;
  /** Un evento con plano: de él sale el mapa. */
  eventoId: string | null;
}) {
  const [modo, setModo] = useState<Modo>(imagen ? '3d' : '2d');
  const [Visor, setVisor] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [cargando, setCargando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const cargar = useCallback(async () => {
    if (!eventoId) return;
    setCargando(true);
    setFallo(false);
    try {
      // Petición simple (sin encabezados propios): el mapa es público y así no depende del permiso de CORS.
      const res = await fetch(`${API_BASE}/inventory/${eventoId}/map`);
      if (!res.ok) throw new Error(`mapa ${res.status}`);
      const mapa: unknown = await res.json();
      const motor = await import('@boletera/venue-engine');
      const { asientosVisor } = await import('../ficha/asientos-visor');
      const normal = motor.normalizeSeatMap(mapa as Parameters<typeof motor.normalizeSeatMap>[0]);
      // Los colores de la tienda en grande (negro y dorado), no los que traiga el mapa.
      // Del lugar más caro al más barato, como en la ficha y al comprar: la misma zona lleva el mismo color en todos lados.
      const rangos = [...new Set(normal.sections.flatMap((s) => s.priceRank ?? []))].sort(
        (a, b) => a - b
      );
      const zonas = new Map<string, ZonaVista>();
      for (const s of normal.sections) {
        const zona = zonaDeNombre(s.name);
        if (!zonas.has(zona)) {
          const puesto = rangos.indexOf(s.priceRank ?? -1);
          const color = SOBRIOS[(puesto >= 0 ? puesto : zonas.size) % SOBRIOS.length]!;
          zonas.set(zona, { clave: zona, nombre: zona, color });
        }
      }
      const pintado = {
        ...normal,
        sections: normal.sections.map((s) => ({
          ...s,
          color: zonas.get(zonaDeNombre(s.name))!.color,
        })),
      };
      const svg = dibujoPlano(pintado.sections, pintado.venue?.stage);
      const colores = new Map(pintado.sections.map((s) => [s.id, s.color]));
      setPlano({
        mapa: pintado,
        asientos: asientosVisor(pintado, (id) => colores.get(id)),
        dibujo: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })),
        zonas: [...zonas.values()],
      });
    } catch {
      setFallo(true);
    } finally {
      setCargando(false);
    }
  }, [eventoId]);

  // En una computadora el mapa se baja solo al llegar a la sección (con sus zonas); en el teléfono se pide: pesa.
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nodo = caja.current;
    if (!eventoId || !nodo) return;
    if (!window.matchMedia('(min-width: 1100px) and (pointer: fine)').matches) return;
    const vigia = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        vigia.disconnect();
        void cargar();
      },
      { rootMargin: '200px' }
    );
    vigia.observe(nodo);
    return () => vigia.disconnect();
  }, [eventoId, cargar]);

  const dibujo = plano?.dibujo;
  useEffect(() => {
    if (!dibujo) return;
    return () => URL.revokeObjectURL(dibujo);
  }, [dibujo]);

  // El visor 3D se va bajando cuando el plano entra en vista.
  useEffect(() => precargarAlVer(caja.current), []);

  const ver = (m: Modo) => {
    setModo(m);
    setFallo(false);
    if (m !== '3d' && !plano && !cargando) void cargar();
    if (m === 'girar' && !Visor) {
      import('@boletera/venue-3d')
        .then((x) => setVisor(() => x.Venue3DViewer))
        .catch(() => setFallo(true));
    }
  };
  const sede = plano?.mapa.venue;
  // Sin evento de por medio, la pantalla del escenario lleva el nombre del recinto.
  const pantalla = useMemo(() => ({ titulo: nombre, color: '#16305f' }), [nombre]);
  // Las zonas de pie (pista, explanada) también se dibujan: sin ellas el piso queda vacío y sin color.
  const pistas = useMemo(
    () =>
      (plano?.mapa.sections ?? [])
        .filter(
          (s) => !s.seats.length && (s.capacity ?? 0) > 0 && (s.shape?.points?.length ?? 0) >= 3
        )
        .map((s) => ({
          id: s.id,
          name: s.name,
          points: s.shape!.points,
          capacity: s.capacity ?? 0,
          sold: 0,
          color: s.color,
          levelId: s.levelId,
        })),
    [plano]
  );

  return (
    <div className="l-plano-caja" ref={caja}>
      {eventoId ? (
        <div className="l-modos" role="group" aria-label="Vista del plano">
          {imagen ? (
            <button type="button" aria-pressed={modo === '3d'} onClick={() => ver('3d')}>
              <Ico id="cubo" />
              Frente
            </button>
          ) : null}
          <button type="button" aria-pressed={modo === '2d'} onClick={() => ver('2d')}>
            <Ico id="cuadros" />
            Plano 2D
          </button>
          <button
            type="button"
            aria-pressed={modo === 'girar'}
            onClick={() => ver('girar')}
            {...AL_ACERCARSE}
          >
            <Ico id="cubo" />
            Girar 3D
          </button>
        </div>
      ) : null}

      <figure className="l-lienzo">
        {modo === '3d' && imagen ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- captura propia del visor */}
            <img src={imagen} alt={`Vista en 3D de ${nombre}`} loading="lazy" decoding="async" />
            <figcaption>
              <b>3D de frente</b>
            </figcaption>
          </>
        ) : modo === 'girar' && plano && Visor ? (
          <div style={{ width: '100%' }}>
            <Visor
              mode="orbit"
              realista={visorRealistaActivo(detectarEntornoVisor())}
              zonasDeColor
              pantalla={pantalla}
              aireLibre={esAireLibre(nombre)}
              ligero={esTelefonoTactil()}
              height={esTelefonoTactil() ? 320 : 520}
              seats={plano.asientos}
              selectedIds={[]}
              chrome={false}
              stage={sede?.stage}
              aisles={sede?.aisles}
              obstacles={sede?.obstacles}
              stairs={sede?.stairs}
              exits={sede?.exits}
              furniture={sede?.furniture}
              focusPoints={sede?.focusPoints}
              levels={sede?.levels}
              mapData={plano.mapa}
              gaZones={pistas}
            />
          </div>
        ) : modo === '2d' && plano ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- plano dibujado en el navegador */}
            <img src={plano.dibujo} alt={`Plano 2D de ${nombre}, visto desde arriba`} />
            <figcaption>
              <b>Plano 2D</b>
            </figcaption>
          </>
        ) : (
          <figcaption role="status">
            {fallo ? (
              <button type="button" className="btn btn-linea btn-ch" onClick={() => ver(modo)}>
                No pudimos cargar el plano. Reintentar
              </button>
            ) : cargando || plano ? (
              'Cargando el plano…'
            ) : (
              <button type="button" className="btn btn-linea btn-ch" onClick={() => ver(modo)}>
                Ver el plano
              </button>
            )}
          </figcaption>
        )}
      </figure>

      {plano ? (
        <VistaPorZona
          mapData={plano.mapa}
          zonas={plano.zonas}
          zonaDe={porSeccion}
          recinto={nombre}
        />
      ) : eventoId && modo === '3d' ? (
        <div className="l-acciones">
          <button
            type="button"
            className="btn btn-linea btn-gr"
            disabled={cargando}
            onClick={() => void cargar()}
          >
            {cargando ? 'Cargando…' : 'Ver desde cada zona'}
          </button>
        </div>
      ) : null}
      <p className="l-nota">La distribución cambia en cada evento.</p>
    </div>
  );
}
