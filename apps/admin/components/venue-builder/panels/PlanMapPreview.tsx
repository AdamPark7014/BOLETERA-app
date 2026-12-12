'use client';

import { useEffect, useRef } from 'react';
import type { SeatMapData } from '@boletera/shared';
import styles from './AiSuggestPanel.module.scss';

/**
 * Vista previa fiel de un mapa propuesto: cada butaca como punto del color de su zona, la pista de
 * pie como área y el escenario en gris, encuadrado al tamaño real del mapa.
 */
export function PlanMapPreview({ map, label }: { map: SeatMapData; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#070a0f';
      ctx.fillRect(0, 0, w, h);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const grow = (x: number, y: number) => {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      };
      for (const sec of map.sections) {
        for (const seat of sec.seats) grow(seat.x, seat.y);
        for (const [x, y] of sec.shape?.points ?? []) grow(x, y);
      }
      const stage = map.venue?.stage;
      const stageDepth = stage ? (stage.depth ?? 0) : 0;
      if (stage) {
        grow(stage.x, stage.y);
        grow(stage.x + stage.width, stage.y + stageDepth);
      }
      if (!Number.isFinite(minX)) return;
      const pad = 10;
      const k = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1));
      const ox = (w - (maxX - minX) * k) / 2 - minX * k;
      const oy = (h - (maxY - minY) * k) / 2 - minY * k;
      if (stage) {
        ctx.fillStyle = '#4b4f58';
        ctx.fillRect(ox + stage.x * k, oy + stage.y * k, stage.width * k, stageDepth * k);
      }
      const r = Math.max(0.6, Math.min(2.4, 9 * k));
      for (const sec of map.sections) {
        const color = sec.color ?? '#c9a46a';
        const pts = sec.shape?.points ?? [];
        if (!sec.seats.length && pts.length > 2) {
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = color;
          ctx.beginPath();
          pts.forEach(([x, y], i) => {
            if (i) ctx.lineTo(ox + x * k, oy + y * k);
            else ctx.moveTo(ox + x * k, oy + y * k);
          });
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = color;
        for (const seat of sec.seats) {
          ctx.beginPath();
          ctx.arc(ox + seat.x * k, oy + seat.y * k, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [map]);
  return (
    <figure className={styles.previewPane}>
      <figcaption className={styles.previewCaption}>{label}</figcaption>
      <div className={styles.previewHost} style={{ height: 'min(46vh, 22rem)' }}>
        <canvas ref={ref} className={styles.previewCanvas} aria-label={label} />
      </div>
    </figure>
  );
}
