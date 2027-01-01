'use client';

// «Plano del recinto» (maqueta recinto.html): el plano 2D, el recinto para girarlo y la vista
// desde cada zona. El mapa pesa (miles de butacas): se baja solo cuando hace falta, y el plano 2D se dibuja como
// imagen.

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { Seat3D, Venue3DViewerProps } from '@boletera/venue-3d';
import type { SeatMapData } from '@boletera/shared';
import { API_BASE } from '@/lib/api';
import { SOBRIOS } from '@/lib/tienda/plano';
import { tonosEvento } from '@/lib/tienda/tonos';
import { esAireLibre } from '@/lib/tienda/aire-libre';
import { AL_ACERCARSE, precargarAlVer } from '@/lib/tienda/precarga-3d';
import { lugaresPorZona } from '@/components/seatmap/lugares-zona';
import { dibujoPlano } from '@/lib/tienda/plano-dibujo';
import { zonasDeRecinto } from '@/lib/tienda/zonas-recinto';
import { detectarEntornoVisor, esTelefonoTactil, visorRealistaActivo } from '@/lib/tienda/visor';
import { Ico } from '../iconos';
import type { ZonaVista } from '../ficha/VistaPorZona';

const VistaPorZona = dynamic(() => import('../ficha/VistaPorZona').then((m) => m.VistaPorZona), {
  ssr: false,
});

type Plano = {
  mapa: SeatMapData;
  dibujo: string;
  zonas: ZonaVista[];
  asientos: Seat3D[];
  zonaDe: (nombre: string) => string;
};
type Modo = '2d' | 'girar';

export function PlanoRecinto({
  nombre,
  rutaMapa,
  sobrio = false,
}: {
  nombre: string;
  /** De dónde sale el mapa: el de una función o el que el recinto tiene en uso. */
  rutaMapa: string;
  /** Tienda en grande: sus tonos apagados. En la de siempre, los mismos colores con que se vende la función. */
  sobrio?: boolean;
}) {
  const [modo, setModo] = useState<Modo>('2d');
  const [Visor, setVisor] = useState<ComponentType<Venue3DViewerProps> | null>(null);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [cargando, setCargando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setFallo(false);
    try {
      // Petición simple (sin encabezados propios): el mapa es público y así no depende del permiso de CORS.
      const res = await fetch(`${API_BASE}${rutaMapa}`);
      if (!res.ok) throw new Error(`mapa ${res.status}`);
      const mapa: unknown = await res.json();
      const motor = await import('@boletera/venue-engine');
      const { asientosVisor } = await import('../ficha/asientos-visor');
      const normal = motor.normalizeSeatMap(mapa as Parameters<typeof motor.normalizeSeatMap>[0]);
      // Los colores de la tienda, no los que traiga el mapa.
      // Del lugar más caro al más barato, como en la ficha y al comprar: la misma zona lleva el mismo color en todos lados.
      const rangos = [...new Set(normal.sections.flatMap((s) => s.priceRank ?? []))].sort(
        (a, b) => a - b
      );
      const zonaDe = zonasDeRecinto(normal.sections.map((s) => s.name));
      const zonas = new Map<string, ZonaVista>();
      const puestos = new Map<string, number>();
      const porPrecio = [...normal.sections].sort(
        (a, b) => (a.priceRank ?? Infinity) - (b.priceRank ?? Infinity) || 0
      );
      for (const s of porPrecio) {
        const zona = zonaDe(s.name);
        if (puestos.has(zona)) continue;
        const puesto = rangos.indexOf(s.priceRank ?? -1);
        puestos.set(zona, puesto >= 0 ? puesto : puestos.size);
      }
      const ultimo = Math.max(0, ...puestos.values());
      const rampa = tonosEvento(
        Array.from({ length: ultimo + 1 }, (_, i) => ({ id: `${i}`, basePrice: ultimo + 1 - i }))
      );
      for (const [zona, puesto] of puestos) {
        const color = sobrio ? SOBRIOS[puesto % SOBRIOS.length]! : rampa.get(`${puesto}`)!;
        zonas.set(zona, { clave: zona, nombre: zona, color });
      }
      const pintado = {
        ...normal,
        sections: normal.sections.map((s) => ({
          ...s,
          color: zonas.get(zonaDe(s.name))!.color,
        })),
      };
      const svg = dibujoPlano(
        pintado.sections,
        pintado.venue?.stage,
        lugaresPorZona(pintado, true)
      );
      const colores = new Map(pintado.sections.map((s) => [s.id, s.color]));
      setPlano({
        mapa: pintado,
        asientos: asientosVisor(pintado, (id) => colores.get(id)),
        dibujo: svg,
        zonas: [...zonas.values()],
        zonaDe,
      });
    } catch {
      setFallo(true);
    } finally {
      setCargando(false);
    }
  }, [rutaMapa, sobrio]);

  // El mapa se baja solo al llegar a la sección (con sus zonas); con el ahorro de datos encendido, se pide.
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nodo = caja.current;
    if (!nodo) return;
    const red = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (red?.saveData) return;
    const vigia = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        vigia.disconnect();
        void cargar();
      },
      { rootMargin: '600px' }
    );
    vigia.observe(nodo);
    return () => vigia.disconnect();
  }, [cargar]);

  // El visor 3D se va bajando cuando el plano entra en vista.
  useEffect(() => precargarAlVer(caja.current), []);

  const ver = (m: Modo) => {
    setModo(m);
    setFallo(false);
    if (!plano && !cargando) void cargar();
    if (m === 'girar' && !Visor) {
      import('@boletera/venue-3d')
        .then((x) => setVisor(() => x.Venue3DViewer))
        .catch(() => setFallo(true));
    }
  };
  const porZona = useCallback(
    (_slug: string, nombreSeccion: string) => plano?.zonaDe(nombreSeccion) ?? nombreSeccion,
    [plano]
  );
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
      <div className="l-modos" role="group" aria-label="Vista del plano">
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

      <figure className="l-lienzo">
        {modo === 'girar' && plano && Visor ? (
          <div style={{ width: '100%' }}>
            <Visor
              mode="orbit"
              realista={visorRealistaActivo(detectarEntornoVisor())}
              zonasDeColor
              pantalla={pantalla}
              aireLibre={sede?.openAir || esAireLibre(nombre)}
              aspecto={sede?.look}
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
          // Solo números, colores validados y dos letreros fijos: lo arma `dibujoPlano`.
          <div
            className="l-plano-dibujo"
            role="img"
            aria-label={`Plano 2D de ${nombre}, visto desde arriba`}
            dangerouslySetInnerHTML={{ __html: plano.dibujo }}
          />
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
        <VistaPorZona mapData={plano.mapa} zonas={plano.zonas} zonaDe={porZona} recinto={nombre} />
      ) : fallo ? null : (
        // Lugar de las zonas mientras llega el plano: sin él, «Próximos eventos» brincaba hacia abajo.
        <div style={{ minHeight: 92 }} />
      )}
      <p className="l-nota">La distribución cambia en cada evento.</p>
    </div>
  );
}
