'use client';

import { useMemo } from 'react';
import { dineroCorto } from './dinero';
import {
  geometriaPlano,
  type EscenarioMapa,
  type GeometriaPlanoSistema,
  type PuntoButaca,
} from './plano-geometria';

export type EstadoButaca = 'libre' | 'vendida' | 'apartada' | 'elegida' | 'bloqueada';

export type ButacaPlanoSistema = PuntoButaca & { id: string; estado?: EstadoButaca };

export type SeccionPlanoSistema = {
  id: string;
  /** Zona de venta (precio) a la que pertenece. Sin zona se pinta apagada. */
  zonaId: string | null;
  butacas: readonly ButacaPlanoSistema[];
};

export type ZonaPlanoSistema = {
  id: string;
  nombre: string;
  precio: number;
  /** Escalón de color 0–7 (ver `tonosPorPrecio`). */
  tono: number;
};

/** `zonas`: precio sobre cada zona · `sel`: butacas como puntos y la zona marcada · `mini`: miniatura. */
export type ModoPlano = 'zonas' | 'sel' | 'mini';

const MAX_ROTULOS = 6;

/** Rótulos de precio sin encimarse: el que choca baja. Calculado para un plano de ~360 px de ancho. */
function colocarRotulos(
  geo: GeometriaPlanoSistema,
  secciones: readonly SeccionPlanoSistema[],
  zonas: readonly ZonaPlanoSistema[]
) {
  if (zonas.length > MAX_ROTULOS) return [];
  const centro = geo.vista.x + geo.vista.ancho / 2;
  const unidad = geo.vista.ancho / 360;
  const puestos: { id: string; texto: string; x: number; y: number; medio: number }[] = [];
  const candidatos = zonas.flatMap((z) => {
    const suyas = geo.secciones.filter(
      (s) => secciones.find((x) => x.id === s.id)?.zonaId === z.id
    );
    if (!suyas.length) return [];
    const s = suyas.reduce((a, b) => (Math.abs(b.cx - centro) < Math.abs(a.cx - centro) ? b : a));
    const texto = `${z.nombre} · ${dineroCorto(z.precio)}`;
    return [{ id: z.id, texto, x: s.cx, y: s.cy, medio: (texto.length * 4.2 + 12) * unidad }];
  });
  for (const c of candidatos.sort((a, b) => a.y - b.y)) {
    let y = c.y;
    for (const p of puestos) {
      if (Math.abs(p.x - c.x) < p.medio + c.medio && Math.abs(p.y - y) < 30 * unidad) {
        y = p.y + 30 * unidad;
      }
    }
    puestos.push({ ...c, y });
  }
  return puestos;
}

/** El plano del sistema: escenario curvo arriba y las zonas con las butacas reales del recinto. */
export function Plano({
  secciones,
  zonas,
  modo,
  zonaElegida = null,
  escenario = null,
  apartados = false,
  etiqueta,
  onZona,
}: {
  secciones: readonly SeccionPlanoSistema[];
  zonas: readonly ZonaPlanoSistema[];
  modo: ModoPlano;
  zonaElegida?: string | null;
  /** `venue.stage` del mapa. */
  escenario?: EscenarioMapa;
  /** Marca en ámbar las butacas apartadas (Lugares del panel). */
  apartados?: boolean;
  etiqueta: string;
  onZona?: (zonaId: string) => void;
}) {
  // La geometría no depende de los estados: solo de qué butacas hay y dónde.
  const geo = useMemo(() => geometriaPlano(secciones, escenario), [secciones, escenario]);
  const porZona = useMemo(() => new Map(zonas.map((z) => [z.id, z])), [zonas]);
  const porSeccion = useMemo(() => new Map(secciones.map((s) => [s.id, s])), [secciones]);
  const mini = modo === 'mini';
  const { vista } = geo;
  const pct = (x: number, y: number) => ({
    left: `${(((x - vista.x) / vista.ancho) * 100).toFixed(2)}%`,
    top: `${(((y - vista.y) / vista.alto) * 100).toFixed(2)}%`,
  });
  const elegida = modo !== 'zonas' ? zonaElegida : null;

  return (
    <div
      className={mini ? 'plano mini' : 'plano'}
      style={{ aspectRatio: `${vista.ancho} / ${vista.alto}` }}
      role={onZona ? 'group' : 'img'}
      aria-label={etiqueta}
    >
      <svg viewBox={`${vista.x} ${vista.y} ${vista.ancho} ${vista.alto}`} aria-hidden="true">
        {geo.escenario ? (
          <>
            <path d={geo.escenario.forma} className="esc" />
            <path
              d={geo.escenario.labio}
              fill="none"
              stroke="var(--gold-300)"
              strokeWidth={vista.ancho / 140}
            />
          </>
        ) : null}
        {/* El aro dorado va detrás de las zonas: solo asoma su orilla. */}
        {elegida
          ? geo.secciones
              .filter((s) => porSeccion.get(s.id)?.zonaId === elegida)
              .map((s) => (
                <path
                  key={s.id}
                  d={s.trazo}
                  fill="none"
                  stroke="var(--gold-500)"
                  strokeWidth={s.grosor + vista.ancho / (mini ? 24 : 56)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))
          : null}
        {geo.secciones.map((s) => {
          const zonaId = porSeccion.get(s.id)?.zonaId ?? null;
          const zona = zonaId ? porZona.get(zonaId) : undefined;
          return (
            <path
              key={s.id}
              d={s.trazo}
              fill="none"
              stroke={zona ? `var(--z-${zona.tono})` : 'var(--seat-off)'}
              strokeWidth={s.grosor}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={!elegida || zonaId === elegida ? 1 : mini ? 0.45 : 0.6}
              style={onZona && zonaId ? { cursor: 'pointer' } : undefined}
              onClick={onZona && zonaId ? () => onZona(zonaId) : undefined}
            />
          );
        })}
        {mini ? null : (
          <g pointerEvents="none">
            {geo.secciones.map((s) =>
              porSeccion.get(s.id)?.butacas.map((b) => {
                const elegidaB = b.estado === 'elegida' && modo === 'sel';
                const apartada = apartados && b.estado === 'apartada';
                return (
                  <circle
                    key={b.id}
                    cx={b.x}
                    cy={b.y}
                    r={s.paso * (elegidaB ? 0.42 : 0.21)}
                    fill={elegidaB ? '#0b0b0d' : apartada ? '#ffb020' : '#fff'}
                    stroke={elegidaB ? '#e0cfb8' : undefined}
                    strokeWidth={elegidaB ? s.paso * 0.16 : undefined}
                    opacity={elegidaB || apartada || !b.estado || b.estado === 'libre' ? 0.96 : 0.2}
                  />
                );
              })
            )}
          </g>
        )}
      </svg>
      {mini || !geo.escenario ? null : (
        <span className="esc-t" style={pct(geo.escenario.rotuloX, geo.escenario.rotuloY)}>
          ESCENARIO
        </span>
      )}
      {modo !== 'zonas'
        ? null
        : colocarRotulos(geo, secciones, zonas).map((r) =>
            onZona ? (
              <button
                key={r.id}
                type="button"
                className="pz"
                style={pct(r.x, r.y)}
                tabIndex={-1}
                onClick={() => onZona(r.id)}
              >
                {r.texto}
              </button>
            ) : (
              <span key={r.id} className="pz" style={pct(r.x, r.y)}>
                {r.texto}
              </span>
            )
          )}
    </div>
  );
}
