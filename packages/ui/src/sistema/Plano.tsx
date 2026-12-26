'use client';

import { useMemo, type CSSProperties } from 'react';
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

/**
 * Rótulos de precio sin encimarse, sin tapar butacas de otra zona (palcos) ni el escenario, y sin salirse del
 * plano (calculado para un plano de ~360 px de ancho). Cada zona prueba sus secciones, de la más centrada a la
 * menos, y unos pasos arriba y abajo; si no cabe en ninguna, se queda sin rótulo (el precio ya está en la lista).
 */
function colocarRotulos(
  geo: GeometriaPlanoSistema,
  secciones: readonly SeccionPlanoSistema[],
  zonas: readonly ZonaPlanoSistema[]
) {
  if (zonas.length > MAX_ROTULOS) return [];
  const { vista } = geo;
  const centro = vista.x + vista.ancho / 2;
  const unidad = vista.ancho / 360;
  const alto = 30 * unidad;
  const zonaDe = new Map(secciones.map((s) => [s.id, s.zonaId]));
  const puestos: { id: string; texto: string; x: number; y: number; medio: number }[] = [];
  const escenario = geo.escenario
    ? { x: geo.escenario.rotuloX, y: geo.escenario.rotuloY, medio: 50 * unidad }
    : null;
  // Butacas con su zona, para no poner un rótulo encima de las de otra.
  const butacas = secciones.flatMap((s) => s.butacas.map((b) => ({ x: b.x, y: b.y, z: s.zonaId })));
  const tapa = (zona: string, x: number, y: number, medio: number) =>
    butacas.some(
      (b) => b.z !== zona && Math.abs(b.x - x) < medio && Math.abs(b.y - y) < alto * 0.45
    );
  const candidatos = zonas
    .flatMap((z) => {
      const suyas = geo.secciones
        .filter((s) => zonaDe.get(s.id) === z.id)
        .sort((a, b) => Math.abs(a.cx - centro) - Math.abs(b.cx - centro));
      if (!suyas.length) return [];
      const texto = `${z.nombre} · ${dineroCorto(z.precio)}`;
      return [{ id: z.id, texto, suyas, medio: (texto.length * 4.2 + 12) * unidad }];
    })
    .sort((a, b) => a.suyas[0]!.cy - b.suyas[0]!.cy);
  const dentro = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
  for (const c of candidatos) {
    buscar: for (const paso of [0, 1, -1, 2, -2]) {
      for (const s of c.suyas) {
        const x = dentro(s.cx, vista.x + c.medio, vista.x + vista.ancho - c.medio);
        const y = dentro(s.cy + paso * alto, vista.y + alto / 2, vista.y + vista.alto - alto / 2);
        const choca = [...puestos, ...(escenario ? [escenario] : [])].some(
          (p) => Math.abs(p.x - x) < p.medio + c.medio && Math.abs(p.y - y) < alto
        );
        if (choca || tapa(c.id, x, y, c.medio)) continue;
        puestos.push({ id: c.id, texto: c.texto, x, y, medio: c.medio });
        break buscar;
      }
    }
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
  const esElegida = (id: string) => Boolean(elegida) && porSeccion.get(id)?.zonaId === elegida;
  const zonaDibujada = (s: (typeof geo.secciones)[number]) => {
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
        opacity={!elegida || zonaId === elegida ? 1 : mini ? 0.3 : 0.35}
        style={onZona && zonaId ? { cursor: 'pointer' } : undefined}
        onClick={onZona && zonaId ? () => onZona(zonaId) : undefined}
      />
    );
  };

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
        {/* Primero lo atenuado, luego el aro dorado y encima la zona elegida: así se separa de otra del mismo precio. */}
        {geo.secciones.filter((s) => !esElegida(s.id)).map(zonaDibujada)}
        {geo.secciones
          .filter((s) => esElegida(s.id))
          .map((s) => (
            <path
              key={`aro-${s.id}`}
              d={s.trazo}
              fill="none"
              stroke="var(--gold-500)"
              strokeWidth={s.grosor + vista.ancho / (mini ? 20 : 40)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        {geo.secciones.filter((s) => esElegida(s.id)).map(zonaDibujada)}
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
        <span
          className="esc-t"
          style={
            {
              ...pct(geo.escenario.rotuloX, geo.escenario.rotuloY),
              '--esc-w': (geo.escenario.ancho / vista.ancho).toFixed(3),
            } as CSSProperties
          }
        >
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
