'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { pesos, pesosEje } from '../../_listas/dinero';
import type { ChartDatum } from '../_lib/derive';
import s from './tablero.module.scss';

type Props = {
  datos: readonly ChartDatum[];
  previo: readonly ChartDatum[];
  etiquetaActual: string;
  etiquetaPrevio: string;
  /** Texto de la unidad del bloque: «hora», «día»… (leyenda de las barras). */
  unidad: string;
  descripcion: string;
  /** Versión baja (7 días cuando hoy va en cero): sin la línea del periodo previo. */
  compacta?: boolean;
};

/** Escala «bonita»: el menor 1, 2, 2.5, 5 × 10^n que cubre el máximo, en cuatro tramos. */
function escala(max: number): number {
  if (max <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(max / 4));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * mag * 4 >= max) return k * mag * 4;
  return max;
}

function acumular(v: readonly ChartDatum[]): number[] {
  let t = 0;
  return v.map((d) => (t += d.value));
}

/** Curva monótona (Fritsch-Carlson) para que la línea acumulada no se pase de rosca entre puntos. */
function curva(p: readonly [number, number][]): string {
  const n = p.length;
  if (n === 0) return '';
  if (n === 1) return `M${p[0]![0]},${p[0]![1]}`;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx.push(p[i + 1]![0] - p[i]![0]);
    m.push((p[i + 1]![1] - p[i]![1]) / (dx[i] || 1));
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i += 1) t.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  t.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i += 1) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const h = Math.hypot(a, b);
    if (h > 3) {
      t[i] = (3 * a * m[i]!) / h;
      t[i + 1] = (3 * b * m[i]!) / h;
    }
  }
  let d = `M${p[0]![0]},${p[0]![1]}`;
  for (let i = 0; i < n - 1; i += 1) {
    const x0 = p[i]![0];
    const y0 = p[i]![1];
    const x1 = p[i + 1]![0];
    const y1 = p[i + 1]![1];
    const h = dx[i]! / 3;
    d += `C${x0 + h},${y0 + t[i]! * h} ${x1 - h},${y1 - t[i + 1]! * h} ${x1},${y1}`;
  }
  return d;
}

export function GraficaVentas({
  datos,
  previo,
  etiquetaActual,
  etiquetaPrevio,
  unidad,
  descripcion,
  compacta: baja = false,
}: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(640);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setAncho(Math.max(240, Math.round(el.clientWidth)));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    const n = datos.length;
    const acum = acumular(datos);
    const acumPrev = acumular(previo.slice(0, n));
    const total = acum[n - 1] ?? 0;
    const techo = escala(Math.max(total, acumPrev[n - 1] ?? 0));
    const maxBarra = Math.max(...datos.map((d) => d.value), 0);
    const mejor = maxBarra > 0 ? datos.findIndex((d) => d.value === maxBarra) : -1;
    return { n, acum, acumPrev, total, techo, maxBarra, mejor };
  }, [datos, previo]);

  const compacto = ancho < 480;
  const izq = compacto ? 44 : 52;
  const der = 8;
  const arriba = 22;
  const altoLinea = baja ? 92 : compacto ? 150 : 190;
  const altoBarras = baja ? 36 : compacto ? 44 : 54;
  const sepBarras = 14;
  const abajoEtiquetas = 24;
  const alto = arriba + altoLinea + sepBarras + altoBarras + abajoEtiquetas;
  const util = ancho - izq - der;
  const n = Math.max(g.n, 1);
  const paso = n > 1 ? util / (n - 1) : util;
  const xAt = (i: number) => izq + (n > 1 ? i * paso : util / 2);
  const yAt = (v: number) => arriba + altoLinea - (v / g.techo) * altoLinea;
  const base = arriba + altoLinea;
  const ptos: [number, number][] = g.acum.map((v, i) => [xAt(i), yAt(v)]);
  const ptosPrev: [number, number][] = g.acumPrev.map((v, i) => [xAt(i), yAt(v)]);
  const linea = curva(ptos);
  const area =
    ptos.length > 1 ? `${linea}L${ptos[ptos.length - 1]![0]},${base}L${ptos[0]![0]},${base}Z` : '';
  const anchoBarra = Math.max(3, Math.min(26, (util / n) * 0.62));
  const yBarras = base + sepBarras;
  const cada = Math.max(1, Math.ceil(n / (compacto ? 4 : 7)));
  const ultimo = ptos[ptos.length - 1];

  if (g.n === 0) return <div ref={caja} className={s.graficaVacia} />;

  return (
    <div ref={caja} className={s.grafica}>
      <svg
        width={ancho}
        height={alto}
        viewBox={`0 0 ${ancho} ${alto}`}
        role="img"
        aria-label={descripcion}
        className={s.graficaSvg}
      >
        {[0, 1, 2, 3, 4].map((k) => {
          const v = (g.techo / 4) * k;
          return (
            <g key={k}>
              <line x1={izq} x2={ancho - der} y1={yAt(v)} y2={yAt(v)} className={s.rejilla} />
              <text x={izq - 8} y={yAt(v) + 4} textAnchor="end" className={s.eje}>
                {pesosEje(v)}
              </text>
            </g>
          );
        })}
        {ptosPrev.length > 1 ? <path d={curva(ptosPrev)} className={s.lineaPrevia} /> : null}
        {area ? <path d={area} className={s.areaLinea} /> : null}
        <path d={linea} className={s.lineaActual} />
        {ultimo ? (
          <>
            <line x1={ultimo[0]} x2={ultimo[0]} y1={ultimo[1]} y2={base} className={s.guia} />
            <circle cx={ultimo[0]} cy={ultimo[1]} r={5} className={s.punto} />
            <text
              x={Math.min(ultimo[0], ancho - der)}
              y={Math.max(12, ultimo[1] - 12)}
              textAnchor={ultimo[0] > ancho * 0.6 ? 'end' : 'start'}
              className={s.etiquetaFinal}
            >
              {etiquetaActual} {pesos(g.total)}
            </text>
          </>
        ) : null}
        {datos.map((d, i) => {
          const h =
            g.maxBarra > 0 ? Math.max(d.value > 0 ? 2 : 0, (d.value / g.maxBarra) * altoBarras) : 0;
          return (
            <rect
              key={i}
              x={xAt(i) - anchoBarra / 2}
              y={yBarras + altoBarras - h}
              width={anchoBarra}
              height={h}
              rx={Math.min(3, anchoBarra / 2)}
              className={i === g.mejor ? s.barraMejor : s.barra}
            >
              <title>{`${d.label}: ${pesos(d.value)}`}</title>
            </rect>
          );
        })}
        {g.mejor >= 0 && g.n > 3 ? (
          <text
            x={
              xAt(g.mejor) > ancho - der - 80
                ? ancho - der
                : xAt(g.mejor) < izq + 80
                  ? izq
                  : xAt(g.mejor)
            }
            y={yBarras - 4}
            textAnchor={
              xAt(g.mejor) > ancho - der - 80 ? 'end' : xAt(g.mejor) < izq + 80 ? 'start' : 'middle'
            }
            className={s.etiquetaMejor}
          >
            Mejor {unidad} · {datos[g.mejor]!.label}
          </text>
        ) : null}
        {datos.map((d, i) =>
          i % cada === 0 ? (
            <text
              key={`x${i}`}
              x={xAt(i)}
              y={alto - 6}
              textAnchor={i === 0 ? 'start' : 'middle'}
              className={s.eje}
            >
              {d.label}
            </text>
          ) : null
        )}
      </svg>
      <ul className={s.leyenda}>
        <li>
          <i className={s.leyLinea} />
          {etiquetaActual}, acumulado
        </li>
        {etiquetaPrevio ? (
          <li>
            <i className={s.leyPrevia} />
            {etiquetaPrevio}
            {g.acumPrev.length ? ` · ${pesos(g.acumPrev[g.acumPrev.length - 1])}` : ''}
          </li>
        ) : null}
        <li>
          <i className={s.leyBarra} />
          Venta de cada {unidad}
        </li>
      </ul>
    </div>
  );
}
