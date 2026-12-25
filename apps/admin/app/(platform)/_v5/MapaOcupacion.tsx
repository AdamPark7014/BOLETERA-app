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
  /** Zona (oferta) que se resalta: sus butacas en champaña pleno y las demás atenuadas. */
  resaltar?: string | null;
  /** Oferta de cada butaca (id de butaca → id de oferta). */
  ofertaDe?: Record<string, string> | null;
};

type Punto = {
  x: number;
  y: number;
  zona: number;
  estado: 'vendida' | 'libre' | 'apartada' | 'otra';
  oferta: string | null;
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
  resaltar = null,
  ofertaDe = null,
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
        puntos.push({ x: s.x, y: s.y, zona, estado, oferta: ofertaDe?.[s.id] ?? null });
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
  }, [mapa, estados, ofertaDe]);

  useEffect(() => {
    const cv = lienzo.current;
    const cj = caja.current;
    if (!cv || !cj) return;
    const pintar = () => {
      const ancho = cj.clientWidth;
      const { limites, puntos, separacion, escenario } = modelo;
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

      // Maqueta (24-12): el escenario es una barra gris delgada; no compite con las butacas.
      if (escenario) {
        const w = escenario.width * esc;
        const h = Math.max(8, Math.min(14, (escenario.depth ?? 40) * esc * 0.4));
        const x = px(escenario.x);
        const y = py(escenario.y);
        g.fillStyle = 'rgba(255,255,255,.16)';
        g.beginPath();
        g.roundRect(x, y, w, h, h / 2);
        g.fill();
      }

      // Libres en gris (se lee la forma de cada zona) y ocupadas en blanco encima, un poco más grandes, para que se
      // vean aunque sean pocas. El champaña es solo de la zona resaltada (revisor 25-12: «Libre» y «VIP» se confundían).
      const d = Math.max(1.8, separacion * esc * 0.8);
      const r = d / 2;
      const capas: Array<['libre' | 'otra' | 'apartada' | 'vendida', string, number]> = [
        ['libre', 'rgba(255,255,255,.34)', r],
        ['otra', 'rgba(255,255,255,.12)', r],
        ['apartada', 'rgba(214,190,150,.8)', r],
        ['vendida', '#ffffff', Math.max(r * 1.4, 2)],
      ];
      // Zona resaltada (maqueta: VIP en champaña pleno): sus libres van enteras y las de las demás zonas, atenuadas.
      const hayResalte = Boolean(resaltar && puntos.some((p) => p.oferta === resaltar));
      for (const [estado, color, radio] of capas) {
        for (const enZona of hayResalte && estado === 'libre' ? [false, true] : [null]) {
          g.fillStyle =
            enZona === true ? '#e6c98f' : enZona === false ? 'rgba(255,255,255,.26)' : color;
          g.beginPath();
          for (const p of puntos) {
            if (p.estado !== estado) continue;
            if (enZona !== null && (p.oferta === resaltar) !== enZona) continue;
            const x = px(p.x);
            const y = py(p.y);
            g.moveTo(x + radio, y);
            g.arc(x, y, radio, 0, Math.PI * 2);
          }
          g.fill();
        }
      }
    };
    pintar();
    const ro = new ResizeObserver(pintar);
    ro.observe(cj);
    return () => ro.disconnect();
  }, [modelo, matiz, altoMax, resaltar]);

  return (
    <div ref={caja} className={className} role="img" aria-label={descripcion}>
      <canvas ref={lienzo} aria-hidden="true" style={{ display: 'block', maxWidth: '100%' }} />
    </div>
  );
}
