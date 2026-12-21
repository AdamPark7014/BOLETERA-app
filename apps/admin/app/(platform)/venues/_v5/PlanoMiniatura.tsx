'use client';

import { useEffect, useRef, useState } from 'react';
import type { SeatMapData } from '@boletera/shared';
import { getVenueLayout } from '@/lib/platform-api';

export type ResumenPlano = { butacas: number; secciones: number };

const ANCHO = 960;
const ALTO = 420;

function dibujar(canvas: HTMLCanvasElement, mapa: SeatMapData): ResumenPlano {
  const ctx = canvas.getContext('2d');
  let butacas = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sec of mapa.sections) {
    butacas += sec.seats.length;
    for (const seat of sec.seats) {
      if (seat.x < minX) minX = seat.x;
      if (seat.x > maxX) maxX = seat.x;
      if (seat.y < minY) minY = seat.y;
      if (seat.y > maxY) maxY = seat.y;
    }
  }
  const resumen = { butacas, secciones: mapa.sections.length };
  if (!ctx || !Number.isFinite(minX)) return resumen;
  const stage = mapa.venue?.stage;
  if (stage) {
    minX = Math.min(minX, stage.x);
    maxX = Math.max(maxX, stage.x + stage.width);
    minY = Math.min(minY, stage.y);
    maxY = Math.max(maxY, stage.y + (stage.depth ?? 20));
  }
  const margen = 40;
  const ancho = Math.max(1, maxX - minX);
  const alto = Math.max(1, maxY - minY);
  const escala = Math.min((ANCHO - margen * 2) / ancho, (ALTO - margen * 2) / alto);
  const ox = (ANCHO - ancho * escala) / 2 - minX * escala;
  const oy = (ALTO - alto * escala) / 2 - minY * escala;
  ctx.clearRect(0, 0, ANCHO, ALTO);
  if (stage) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(
      stage.x * escala + ox,
      stage.y * escala + oy,
      stage.width * escala,
      (stage.depth ?? 20) * escala,
      6
    );
    ctx.fill();
  }
  // Punto proporcional al hueco entre butacas; con miles de butacas se dibuja por secciones, sin sombras.
  const radio = Math.max(1.1, Math.min(3.2, escala * 4));
  for (const sec of mapa.sections) {
    ctx.fillStyle = sec.color || '#8fb3ff';
    ctx.beginPath();
    for (const seat of sec.seats) {
      const x = seat.x * escala + ox;
      const y = seat.y * escala + oy;
      ctx.moveTo(x + radio, y);
      ctx.arc(x, y, radio, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  return resumen;
}

/**
 * Miniatura real del plano: baja el plano del recinto una sola vez, lo pinta en un lienzo y avisa
 * cuántas butacas y secciones tiene. Si no se puede, deja el fondo sin dibujo (la tarjeta sigue sirviendo).
 */
export function PlanoMiniatura({
  token,
  venueId,
  className,
  onResumen,
}: {
  token: string;
  venueId: string;
  className?: string;
  onResumen?: (resumen: ResumenPlano) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [listo, setListo] = useState(false);
  const aviso = useRef(onResumen);
  aviso.current = onResumen;

  useEffect(() => {
    let vivo = true;
    getVenueLayout(token, venueId)
      .then((data) => {
        const mapa = data?.layout?.mapData;
        if (!vivo || !mapa || !ref.current) return;
        aviso.current?.(dibujar(ref.current, mapa));
        setListo(true);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [token, venueId]);

  return (
    <canvas
      ref={ref}
      width={ANCHO}
      height={ALTO}
      className={className}
      data-listo={listo ? 'si' : 'no'}
      aria-hidden="true"
    />
  );
}
