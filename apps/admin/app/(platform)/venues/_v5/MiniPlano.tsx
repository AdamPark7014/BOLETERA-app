'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, adminApi } from '@/lib/api';

type Punto = [number, number];
type Caja = { minX: number; minY: number; maxX: number; maxY: number };
export type ResumenMapa = {
  stage: { x: number; y: number; width: number; depth?: number } | null;
  sections: {
    id: string;
    color?: string;
    box: Caja | null;
    shape: { points: Punto[] } | null;
  }[];
};

// Una sola lectura por recinto y por sesión de pantalla: volver a la lista no vuelve a pedirlo.
const memoria = new Map<string, Promise<ResumenMapa | null>>();

// Los planos se piden de a uno y con pausa: recorrer la lista rápido pasaba el tope del API (429) y esos recintos se
// quedaban sin dibujo, y con el tope lleno fallaba también lo demás del panel.
const PAUSA_MS = 220;
const ESPERA_429_MS = 6_000;
const pausa = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms));
let fila: Promise<unknown> = Promise.resolve();

function enFila<T>(pedir: () => Promise<T>): Promise<T> {
  const turno = fila.then(async () => {
    try {
      return await pedir();
    } catch (causa) {
      if (!(causa instanceof ApiError) || causa.status !== 429) throw causa;
      await pausa(ESPERA_429_MS);
      return pedir();
    }
  });
  fila = turno.catch(() => null).then(() => pausa(PAUSA_MS));
  return turno;
}

function leer(token: string, venueId: string): Promise<ResumenMapa | null> {
  const hecho = memoria.get(venueId);
  if (hecho) return hecho;
  // `view=summary`: sin butacas; por zona solo su contorno (casco de las butacas) y su color. Pesa unos KB, no los
  // ~7 MB del plano completo.
  const pedido = enFila(() =>
    adminApi<{ layout?: { summary?: ResumenMapa } }>(
      `/venues/${venueId}/layout?view=summary`,
      token
    )
  )
    .then((data) => data?.layout?.summary ?? null)
    .catch(() => {
      memoria.delete(venueId);
      return null;
    });
  memoria.set(venueId, pedido);
  return pedido;
}

function limites(mapa: ResumenMapa): Caja | null {
  let c: Caja | null = null;
  const sumar = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    c = c
      ? {
          minX: Math.min(c.minX, x),
          minY: Math.min(c.minY, y),
          maxX: Math.max(c.maxX, x),
          maxY: Math.max(c.maxY, y),
        }
      : { minX: x, minY: y, maxX: x, maxY: y };
  };
  for (const sec of mapa.sections) {
    for (const [x, y] of sec.shape?.points ?? []) sumar(x, y);
    if (!sec.shape && sec.box) {
      sumar(sec.box.minX, sec.box.minY);
      sumar(sec.box.maxX, sec.box.maxY);
    }
  }
  if (mapa.stage) {
    sumar(mapa.stage.x, mapa.stage.y);
    sumar(mapa.stage.x + mapa.stage.width, mapa.stage.y + (mapa.stage.depth ?? 20));
  }
  return c;
}

/**
 * Plano real del recinto en pequeño: los contornos de sus zonas con su color y el escenario, tal como los lee el
 * plano. Sin datos o sin red deja el relleno que se le pase (nada se inventa).
 */
export function MiniPlano({
  token,
  venueId,
  relleno,
}: {
  token: string;
  venueId: string;
  relleno: ReactNode;
}) {
  const caja = useRef<HTMLSpanElement>(null);
  const [mapa, setMapa] = useState<ResumenMapa | null>(null);
  const [visible, setVisible] = useState(false);
  const [leido, setLeido] = useState(false);

  // Solo se pide cuando la fila entra a la pantalla.
  useEffect(() => {
    // El `span` no tiene caja propia (`display: contents`): se observa el recuadro que lo contiene.
    const el = caja.current?.parentElement;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let vivo = true;
    void leer(token, venueId).then((m) => {
      if (!vivo) return;
      setMapa(m);
      setLeido(true);
    });
    return () => {
      vivo = false;
    };
  }, [visible, token, venueId]);

  const c = mapa ? limites(mapa) : null;
  const dibujable = Boolean(mapa && c && mapa.sections.some((s) => s.shape || s.box));
  if (!mapa || !c || !dibujable) {
    return (
      <span ref={caja} style={{ display: 'contents' }}>
        {/* Mientras llega, el recuadro va liso: con las secciones escritas la lista parecía de dos estilos. */}
        {leido ? relleno : null}
      </span>
    );
  }
  const margen = Math.max(c.maxX - c.minX, c.maxY - c.minY) * 0.06;
  const x0 = c.minX - margen;
  const y0 = c.minY - margen;
  const ancho = Math.max(1, c.maxX - c.minX + margen * 2);
  const alto = Math.max(1, c.maxY - c.minY + margen * 2);
  const trazo = Math.max(ancho, alto) / 220;
  return (
    <span ref={caja} style={{ display: 'contents' }}>
      <svg
        viewBox={`${x0} ${y0} ${ancho} ${alto}`}
        preserveAspectRatio="xMidYMid meet"
        width="100%"
        height="100%"
        aria-hidden="true"
        focusable="false"
        style={{ position: 'absolute', inset: 0, padding: 6, boxSizing: 'border-box' }}
      >
        {mapa.stage ? (
          <rect
            x={mapa.stage.x}
            y={mapa.stage.y}
            width={mapa.stage.width}
            height={mapa.stage.depth ?? 20}
            rx={trazo * 3}
            fill="rgba(255,255,255,0.28)"
          />
        ) : null}
        {mapa.sections.map((sec) => {
          const color = sec.color || '#8fb3ff';
          if (sec.shape && sec.shape.points.length >= 3) {
            return (
              <polygon
                key={sec.id}
                points={sec.shape.points.map(([x, y]) => `${x},${y}`).join(' ')}
                fill={color}
                fillOpacity={0.9}
                stroke="#0b1424"
                strokeWidth={trazo * 1.4}
                strokeLinejoin="round"
              />
            );
          }
          if (sec.box) {
            return (
              <rect
                key={sec.id}
                x={sec.box.minX}
                y={sec.box.minY}
                width={Math.max(trazo * 2, sec.box.maxX - sec.box.minX)}
                height={Math.max(trazo * 2, sec.box.maxY - sec.box.minY)}
                rx={trazo * 2}
                fill={color}
                fillOpacity={0.9}
                stroke="#0b1424"
                strokeWidth={trazo * 1.4}
              />
            );
          }
          return null;
        })}
      </svg>
    </span>
  );
}
