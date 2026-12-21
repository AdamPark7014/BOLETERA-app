'use client';

import { useEffect, useMemo, useRef } from 'react';
import { computeMapBounds } from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';
import { CONSUMED_STATUSES } from '../events/_shared/inventory-api';

type Props = {
  mapa: SeatMapData;
  estados: Record<string, string> | null;
  /** Matiz del evento (0 a 359). */
  matiz: number;
  /** Texto que lee un lector de pantalla en lugar del dibujo. */
  descripcion: string;
  /** Alto máximo del dibujo en px; el plano se encoge para caber y queda centrado. */
  altoMax?: number;
  className?: string;
};

type Punto = {
  x: number;
  y: number;
  zona: number;
  estado: 'vendida' | 'libre' | 'apartada' | 'otra';
};

const CONSUMIDOS = new Set<string>(CONSUMED_STATUSES);

function hslARgb(h: number, s: number, l: number): [number, number, number] {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Rampa de una sola tinta: «poco vendido» es la tinta del evento oscura y «muy vendido» el champaña claro. */
export function rampaOcupacion(matiz: number, t: number): string {
  const [r0, g0, b0] = hslARgb(matiz, 46, 30);
  const [r1, g1, b1] = [0xf3, 0xe2, 0xbf];
  const u = Math.max(0, Math.min(1, t));
  const m = (a: number, b: number) => Math.round(a + (b - a) * u);
  return `rgb(${m(r0, r1)} ${m(g0, g1)} ${m(b0, b1)})`;
}

/**
 * Plano de ocupación por butaca, de solo lectura: una butaca vendida va rellena con la rampa de su zona y una libre
 * va hueca. Se pinta en un canvas (una pasada, sin un nodo por butaca) para que 20,000 butacas no pesen.
 */
export function MapaOcupacion({
  mapa,
  estados,
  matiz,
  descripcion,
  altoMax = 440,
  className,
}: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);

  const modelo = useMemo(() => {
    const limites = computeMapBounds(mapa, 36);
    const puntos: Punto[] = [];
    const porZona: { vendidas: number; total: number }[] = [];
    mapa.sections.forEach((sec, zona) => {
      const acum = { vendidas: 0, total: 0 };
      for (const s of sec.seats) {
        const st = estados ? (estados[s.id] ?? 'AVAILABLE') : 'AVAILABLE';
        const estado: Punto['estado'] = CONSUMIDOS.has(st)
          ? 'vendida'
          : st === 'AVAILABLE'
            ? 'libre'
            : st === 'HELD'
              ? 'apartada'
              : 'otra';
        acum.total += 1;
        if (estado === 'vendida') acum.vendidas += 1;
        puntos.push({ x: s.x, y: s.y, zona, estado });
      }
      porZona.push(acum);
    });
    // Separación típica entre butaca y butaca vecina: el diámetro del punto sale de ahí.
    const celda = Math.max(1, Math.min(limites.width, limites.height) / 90);
    const rejilla = new Map<string, Punto[]>();
    for (const p of puntos) {
      const k = `${Math.floor(p.x / celda)}:${Math.floor(p.y / celda)}`;
      const g = rejilla.get(k);
      if (g) g.push(p);
      else rejilla.set(k, [p]);
    }
    const paso = Math.max(1, Math.floor(puntos.length / 400));
    const dist: number[] = [];
    for (let i = 0; i < puntos.length; i += paso) {
      const p = puntos[i]!;
      let mejor = Infinity;
      const cx = Math.floor(p.x / celda);
      const cy = Math.floor(p.y / celda);
      for (let dx = -2; dx <= 2; dx += 1) {
        for (let dy = -2; dy <= 2; dy += 1) {
          for (const q of rejilla.get(`${cx + dx}:${cy + dy}`) ?? []) {
            if (q === p) continue;
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d > 0 && d < mejor) mejor = d;
          }
        }
      }
      if (Number.isFinite(mejor)) dist.push(mejor);
    }
    dist.sort((a, b) => a - b);
    const separacion = dist[Math.floor(dist.length / 2)] ?? celda;
    return { limites, puntos, porZona, separacion, escenario: mapa.venue?.stage ?? null };
  }, [mapa, estados]);

  useEffect(() => {
    const cv = lienzo.current;
    const cj = caja.current;
    if (!cv || !cj) return;
    const pintar = () => {
      const ancho = cj.clientWidth;
      const { limites, puntos, porZona, separacion, escenario } = modelo;
      let esc = ancho / limites.width;
      // Teléfono acostado: el plano nunca pasa del 75 % del alto de la pantalla (no queda un hueco de pantalla completa).
      const tope = Math.min(altoMax, Math.max(220, Math.round(window.innerHeight * 0.75)));
      if (limites.height * esc > tope) esc = tope / limites.height;
      const alto = Math.round(limites.height * esc);
      const margen = (ancho - limites.width * esc) / 2;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      cv.width = Math.max(1, Math.round(ancho * dpr));
      cv.height = Math.max(1, Math.round(alto * dpr));
      cv.style.width = `${ancho}px`;
      cv.style.height = `${alto}px`;
      const g = cv.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, ancho, alto);
      const px = (x: number) => (x - limites.minX) * esc + margen;
      const py = (y: number) => (y - limites.minY) * esc;

      if (escenario) {
        const w = escenario.width * esc;
        const h = Math.max(14, (escenario.depth ?? 40) * esc);
        const x = px(escenario.x);
        const y = py(escenario.y);
        const grad = g.createLinearGradient(0, y, 0, y + h);
        grad.addColorStop(0, `hsl(${matiz} 60% 34%)`);
        grad.addColorStop(1, `hsl(${matiz} 52% 16%)`);
        g.fillStyle = grad;
        g.beginPath();
        g.roundRect(x, y, w, h, Math.min(h / 2, 14));
        g.fill();
        g.fillStyle = 'rgba(255,255,255,.78)';
        g.font = `700 ${Math.max(8, Math.min(12, h * 0.34))}px var(--v4-f-text, system-ui)`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('ESCENARIO', x + w / 2, y + h / 2);
      }

      const d = Math.max(1.6, separacion * esc * 0.78);
      const r = d / 2;
      g.lineWidth = Math.max(0.7, d * 0.12);
      for (const p of puntos) {
        const x = px(p.x);
        const y = py(p.y);
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        if (p.estado === 'vendida') {
          const z = porZona[p.zona]!;
          g.fillStyle = rampaOcupacion(matiz, z.total ? z.vendidas / z.total : 0);
          g.fill();
        } else if (p.estado === 'apartada') {
          g.fillStyle = 'rgba(208,184,150,.45)';
          g.fill();
        } else if (p.estado === 'otra') {
          g.fillStyle = 'rgba(255,255,255,.14)';
          g.fill();
        } else {
          g.strokeStyle = 'rgba(255,255,255,.42)';
          g.stroke();
        }
      }
    };
    pintar();
    const ro = new ResizeObserver(pintar);
    ro.observe(cj);
    return () => ro.disconnect();
  }, [modelo, matiz, altoMax]);

  return (
    <div ref={caja} className={className} role="img" aria-label={descripcion}>
      <canvas ref={lienzo} aria-hidden="true" style={{ display: 'block', maxWidth: '100%' }} />
    </div>
  );
}
