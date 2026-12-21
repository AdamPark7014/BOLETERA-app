'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cx } from '../../lib/cx';
import s from './V4LineChart.module.scss';

export interface V4LinePoint {
  label: string;
  value: number;
}

export interface V4LineChartProps {
  points: readonly V4LinePoint[];
  /** Serie de comparación (periodo previo, ayer) alineada por posición. */
  compare?: readonly (number | null | undefined)[];
  /** Cifra completa para la lectura al tocar: «$12,430.00». */
  format: (value: number) => string;
  /** Cifra corta del eje: «300 mil». Por omisión, `format`. */
  formatTick?: (value: number) => string;
  height?: number;
  ariaLabel: string;
  nowLabel?: string;
  compareLabel?: string;
  /** Punto vivo en el último corte. */
  live?: boolean;
  className?: string;
}

/** Eje «bonito»: máximo redondeado hacia arriba a 1, 2, 2.5, 5 × 10ⁿ y cuatro divisiones. */
function niceAxis(max: number): { top: number; step: number } {
  if (!(max > 0)) return { top: 4, step: 1 };
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / pow;
  const mult = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
  const step = mult * pow;
  return { top: Math.ceil(max / step) * step, step };
}

/**
 * Línea con área suave, comparación punteada, retícula de cuatro divisiones y punto vivo. Mide su ancho para que
 * el texto del eje salga siempre a 12 px reales (no escalado), tanto a 390 como a 3440.
 */
export function V4LineChart({
  points,
  compare,
  format,
  formatTick,
  height = 220,
  ariaLabel,
  nowLabel = 'Este periodo',
  compareLabel,
  live = true,
  className,
}: V4LineChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [picked, setPicked] = useState<number | null>(null);
  const gid = useId().replace(/:/g, '');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, Math.round(el.clientWidth)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tick = formatTick ?? format;
  const geo = useMemo(() => {
    const values = points.map((p) => p.value);
    const cmp = (compare ?? [])
      .slice(0, points.length)
      .map((v) => (typeof v === 'number' ? v : null));
    const max = Math.max(0, ...values, ...cmp.map((v) => v ?? 0));
    const axis = niceAxis(max);
    const labels = [0, 1, 2, 3, 4].map((i) => tick(axis.step * i));
    const padL = Math.min(64, Math.max(34, Math.max(...labels.map((l) => l.length)) * 6.6 + 12));
    const padR = 14;
    const padT = 12;
    const padB = 28;
    const w = Math.max(10, width - padL - padR);
    const h = Math.max(10, height - padT - padB);
    const n = points.length;
    const x = (i: number) => padL + (n <= 1 ? w : (i / (n - 1)) * w);
    const y = (v: number) => padT + h - (v / axis.top) * h;
    const line = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`)
      .join(' ');
    const area =
      n > 0 ? `${line} L${x(n - 1).toFixed(1)} ${padT + h} L${x(0).toFixed(1)} ${padT + h} Z` : '';
    let cmpLine = '';
    cmp.forEach((v, i) => {
      if (v == null) return;
      cmpLine += `${cmpLine ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    });
    // Etiquetas del eje X: caben ~una cada 84 px, siempre la primera y la última.
    const fit = Math.max(2, Math.floor(w / 84));
    const every = Math.max(1, Math.ceil((n - 1) / (fit - 1)));
    const xLabels = points
      .map((p, i) => ({ i, text: p.label }))
      .filter(({ i }) => i === n - 1 || i % every === 0)
      .filter(({ i }) => i === n - 1 || n - 1 - i >= every * 0.6);
    return { axis, padL, padR, padT, padB, w, h, x, y, line, area, cmpLine, xLabels, n };
  }, [points, compare, width, height, tick]);

  const last = points.length - 1;
  const active = picked ?? (last >= 0 ? last : null);
  const activePoint = active != null ? points[active] : null;
  const activePrev = active != null ? compare?.[active] : null;

  function pick(clientX: number) {
    const el = ref.current;
    if (!el || geo.n === 0) return;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left - geo.padL) / geo.w;
    setPicked(Math.max(0, Math.min(geo.n - 1, Math.round(rel * (geo.n - 1)))));
  }

  if (points.length === 0) return null;

  return (
    <div className={cx(s.wrap, className)}>
      <div className={s.readout} aria-live="polite">
        <span className={s.when}>{activePoint?.label}</span>
        <strong className={s.now}>{activePoint ? format(activePoint.value) : ''}</strong>
        {activePrev != null ? <span className={s.prev}>antes {format(activePrev)}</span> : null}
      </div>
      <div
        ref={ref}
        className={s.plot}
        style={{ height }}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setPicked(null)}
        onPointerDown={(e) => pick(e.clientX)}
      >
        <svg width={width} height={height} role="img" aria-label={ariaLabel} className={s.svg}>
          <defs>
            <linearGradient id={`a${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0"
                stopColor="var(--v4-chart-area, var(--v4-info, #2457c5))"
                stopOpacity="0.16"
              />
              <stop
                offset="1"
                stopColor="var(--v4-chart-area, var(--v4-info, #2457c5))"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => {
            const v = geo.axis.step * i;
            const yy = geo.y(v);
            return (
              <g key={i}>
                <line
                  x1={geo.padL}
                  x2={width - geo.padR}
                  y1={yy}
                  y2={yy}
                  className={i === 0 ? s.base : s.grid}
                />
                <text x={geo.padL - 10} y={yy + 4} textAnchor="end" className={s.tick}>
                  {tick(v)}
                </text>
              </g>
            );
          })}
          {geo.xLabels.map(({ i, text }) => (
            <text
              key={i}
              x={geo.x(i)}
              y={height - 8}
              textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
              className={s.tick}
            >
              {text}
            </text>
          ))}
          <path d={geo.area} fill={`url(#a${gid})`} />
          {geo.cmpLine ? <path d={geo.cmpLine} className={s.cmp} /> : null}
          <path d={geo.line} className={s.line} />
          {active != null && activePoint ? (
            <g>
              {picked != null ? (
                <line
                  x1={geo.x(active)}
                  x2={geo.x(active)}
                  y1={geo.padT}
                  y2={geo.padT + geo.h}
                  className={s.cursor}
                />
              ) : null}
              <circle
                cx={geo.x(active)}
                cy={geo.y(activePoint.value)}
                r={6}
                className={cx(s.dot, live && picked == null && s.live)}
              />
            </g>
          ) : null}
        </svg>
      </div>
      <div className={s.legend}>
        <span>
          <i className={s.keyNow} aria-hidden="true" />
          {nowLabel}
        </span>
        {compare && compareLabel ? (
          <span>
            <i className={s.keyPrev} aria-hidden="true" />
            {compareLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}
