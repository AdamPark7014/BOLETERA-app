'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { entero } from '../../_v5/numeros';
import type { CapaVenta } from './useVentaPorZona';
import s from './resumen.module.scss';

type Props = {
  dias: string[];
  capas: CapaVenta[];
  /** Aforo del evento; la línea punteada solo se dibuja si cabe con sentido en la escala. */
  capacidad: number;
  matiz: number;
  descripcion: string;
};

const MES = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DIA_LARGO = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function fechaCorta(dia: string): string {
  return MES.format(new Date(`${dia}T00:00:00Z`)).replace(/\./g, '');
}

function fechaLarga(dia: string): string {
  return DIA_LARGO.format(new Date(`${dia}T00:00:00Z`)).replace(/\./g, '');
}

/** Techo «redondo» y paso de la rejilla para que el eje diga 0, 150, 300, 450… */
export function escalaEje(maximo: number): { techo: number; paso: number } {
  const m = Math.max(maximo, 1);
  const crudo = m / 4;
  const mag = 10 ** Math.floor(Math.log10(crudo));
  const norm = crudo / mag;
  const base = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const paso = Math.max(1, base * mag);
  return { techo: Math.ceil(m / paso) * paso, paso };
}

export function colorCapa(matiz: number, i: number, n: number): string {
  const t = n <= 1 ? 0.5 : i / (n - 1);
  const luz = 24 + t * 50;
  const sat = 56 - t * 14;
  return `hsl(${matiz} ${sat}% ${luz}%)`;
}

export function GraficaAcumulada({ dias, capas, capacidad, matiz, descripcion }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(720);
  const [altoCaja, setAltoCaja] = useState(300);
  const [foco, setFoco] = useState<number | null>(null);
  const idTitulo = useId();

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => {
      setAncho(Math.max(260, Math.round(el.clientWidth)));
      setAltoCaja(Math.round(el.clientHeight));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = dias.length;
  const g = useMemo(() => {
    const topes = dias.map((_, d) => {
      let acc = 0;
      return capas.map((c) => (acc += c.acumulado[d] ?? 0));
    });
    const total = topes[n - 1]?.[capas.length - 1] ?? 0;
    const conAforo = capacidad > 0 && capacidad <= Math.max(total, 1) * 2.2;
    const eje = escalaEje(Math.max(total, conAforo ? capacidad : 0) * 1.04);
    return { topes, total, conAforo, ...eje };
  }, [dias, capas, capacidad, n]);

  const ancha = ancho >= 640;
  // Los nombres largos no se rotulan en la gráfica (van en la leyenda): entonces no se reserva el margen derecho.
  const rotulosCaben = capas.every((c) => c.nombre.length <= 16);
  const izq = ancha ? 46 : 40;
  const der = ancha ? (rotulosCaben ? 124 : 24) : 10;
  const arriba = 14;
  const alto = Math.max(ancha ? 300 : 230, Math.min(altoCaja, 680));
  const abajo = 30;
  const util = ancho - izq - der;
  const baseY = alto - abajo;
  const x = (i: number) => izq + (n > 1 ? (i / (n - 1)) * util : util / 2);
  const y = (v: number) => baseY - (v / g.techo) * (baseY - arriba);

  const marcas = Array.from({ length: Math.floor(g.techo / g.paso) + 1 }, (_, k) => k * g.paso);
  const cadaX = Math.max(1, Math.ceil(n / (ancha ? 6 : 3)));
  const etiquetasX = dias
    .map((d, i) => ({ d, i }))
    .filter(({ i }) => i % cadaX === 0 || i === n - 1)
    .filter(({ i }, _k, a) => !(i !== n - 1 && a[a.length - 1]!.i - i < cadaX * 0.6));

  const capasPath = capas.map((c, k) => {
    const alta = dias.map((_, d) => `${x(d).toFixed(1)},${y(g.topes[d]![k]!).toFixed(1)}`);
    const baja = dias
      .map((_, d) => `${x(d).toFixed(1)},${y(k === 0 ? 0 : g.topes[d]![k - 1]!).toFixed(1)}`)
      .reverse();
    return {
      c,
      relleno: `M${[...alta, ...baja].join('L')}Z`,
      borde: `M${alta.join('L')}`,
      color: colorCapa(matiz, k, capas.length),
    };
  });

  // Etiquetas directas a la derecha, separadas para que no se encimen.
  const directas = ancha
    ? (() => {
        const ult = g.topes[n - 1] ?? [];
        const crudas = capas.map((c, k) => ({
          k,
          c,
          y: y(((k === 0 ? 0 : (ult[k - 1] ?? 0)) + (ult[k] ?? 0)) / 2),
        }));
        const orden = [...crudas].sort((a, b) => a.y - b.y);
        let previo = -Infinity;
        for (const e of orden) {
          e.y = Math.max(e.y, previo + 30);
          previo = e.y;
        }
        return orden.filter((e) => e.c.total > 0);
      })()
    : [];
  // Un nombre se muestra completo o no se muestra en la gráfica (la leyenda de abajo siempre lo trae completo).
  const directasCaben = rotulosCaben;

  const mover = (px: number) => {
    const el = caja.current;
    if (!el || n === 0) return;
    const r = el.getBoundingClientRect();
    const rel = (px - r.left - izq) / Math.max(util, 1);
    setFoco(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
  };
  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setFoco((f) => Math.max(0, (f ?? n - 1) - 1));
    else if (e.key === 'ArrowRight') setFoco((f) => Math.min(n - 1, (f ?? n - 1) + 1));
    else if (e.key === 'Escape' || e.key === 'Home') setFoco(null);
    else return;
    e.preventDefault();
  };

  if (n < 2 || capas.length === 0) return null;
  const tip = foco == null ? null : foco;
  const tipX = tip == null ? 0 : x(tip);

  return (
    <div className={s.graficaRaiz}>
      <div ref={caja} className={s.graficaLienzo}>
        <svg
          width={ancho}
          height={alto}
          viewBox={`0 0 ${ancho} ${alto}`}
          role="img"
          aria-labelledby={idTitulo}
          className={s.graficaSvg}
          tabIndex={0}
          onKeyDown={teclas}
          onPointerMove={(e) => mover(e.clientX)}
          onPointerLeave={() => setFoco(null)}
          onBlur={() => setFoco(null)}
        >
          <title id={idTitulo}>{descripcion}</title>
          {marcas.map((v) => (
            <g key={v}>
              <line x1={izq} x2={ancho - der} y1={y(v)} y2={y(v)} className={s.rejilla} />
              <text x={izq - 8} y={y(v) + 4} textAnchor="end" className={s.eje}>
                {entero(v)}
              </text>
            </g>
          ))}
          {etiquetasX.map(({ d, i }) => (
            <text
              key={d}
              x={x(i)}
              y={alto - 8}
              textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
              className={s.eje}
            >
              {fechaCorta(d)}
            </text>
          ))}
          {g.conAforo ? (
            <g>
              <line
                x1={izq}
                x2={ancho - der}
                y1={y(capacidad)}
                y2={y(capacidad)}
                className={s.lineaAforo}
              />
              <text x={ancho - der} y={y(capacidad) - 6} textAnchor="end" className={s.eje}>
                Aforo {entero(capacidad)}
              </text>
            </g>
          ) : null}
          {capasPath.map(({ c, relleno, color }) => (
            <path key={c.id} d={relleno} fill={color} className={s.capa} />
          ))}
          {capasPath.map(({ c, borde }) => (
            <path key={`${c.id}-b`} d={borde} className={s.capaBorde} />
          ))}
          <circle cx={x(n - 1)} cy={y(g.total)} r={5.5} className={s.puntoFinal} />
          {directas
            .filter(() => directasCaben)
            .map((e) => (
              <g key={e.c.id}>
                <circle
                  cx={ancho - der + 12}
                  cy={e.y - 4}
                  r={4}
                  fill={colorCapa(matiz, e.k, capas.length)}
                />
                <text x={ancho - der + 22} y={e.y - 1} className={s.directaNombre}>
                  {e.c.nombre}
                </text>
                <text x={ancho - der + 22} y={e.y + 13} className={s.directaValor}>
                  {entero(e.c.total)}
                </text>
              </g>
            ))}
          {tip != null ? (
            <g>
              <line x1={tipX} x2={tipX} y1={arriba} y2={baseY} className={s.guiaX} />
              <circle
                cx={tipX}
                cy={y(g.topes[tip]![capas.length - 1]!)}
                r={4.5}
                className={s.puntoGuia}
              />
            </g>
          ) : null}
        </svg>

        {tip != null ? (
          <div
            className={s.tip}
            style={{
              left: Math.min(Math.max(tipX, 90), Math.max(ancho - 90, 90)),
            }}
            role="status"
          >
            <b>{fechaLarga(dias[tip]!)}</b>
            <ul>
              {[...capas].reverse().map((c) => {
                const k = capas.indexOf(c);
                return (
                  <li key={c.id}>
                    <i style={{ background: colorCapa(matiz, k, capas.length) }} />
                    <span>{c.nombre}</span>
                    <em>{entero(c.acumulado[tip] ?? 0)}</em>
                  </li>
                );
              })}
            </ul>
            <p>
              Total <b>{entero(g.topes[tip]![capas.length - 1]!)}</b>
            </p>
          </div>
        ) : null}
      </div>

      <ul className={s.leyenda} aria-label="Zonas del gráfico">
        {capas.map((c, k) => (
          <li key={c.id}>
            <i style={{ background: colorCapa(matiz, k, capas.length) }} />
            {c.nombre}
          </li>
        ))}
        {g.conAforo ? (
          <li>
            <i className={s.leyendaAforo} />
            Aforo
          </li>
        ) : null}
      </ul>
    </div>
  );
}
