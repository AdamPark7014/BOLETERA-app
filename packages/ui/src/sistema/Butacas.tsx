'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { acotarInicio, armarRejilla, columnasDe, type ButacaRejilla } from './butacas-rejilla';
import { Glifo } from './Glifo';
import type { EstadoButaca } from './Plano';

export type ButacaSistema = ButacaRejilla & { estado: EstadoButaca };

const NOMBRE: Record<EstadoButaca, string> = {
  libre: 'libre',
  elegida: 'elegido',
  vendida: 'vendido',
  apartada: 'apartado',
  bloqueada: 'bloqueado',
};

export function Leyenda({ tono, apartado = false }: { tono: number; apartado?: boolean }) {
  return (
    <div className="ley" style={{ '--z': `var(--z-${tono})` } as CSSProperties}>
      <span>
        <i />
        Libre
      </span>
      <span>
        <i className="s" />
        Elegido
      </span>
      <span>
        <i className="v">
          <Glifo nombre="x" peso="bold" tam={12} />
        </i>
        Vendido
      </span>
      {apartado ? (
        <span>
          <i className="a">
            <Glifo nombre="clock" peso="bold" tam={12} />
          </i>
          Apartado
        </span>
      ) : null}
    </div>
  );
}

/** Lado de la butaca y hueco, iguales que en `sistema.scss`. */
function ladoButaca(): number {
  if (typeof window === 'undefined') return 44;
  return window.matchMedia('(min-width: 1200px) and (pointer: fine)').matches ? 36 : 44;
}

/**
 * La butaca, una sola para todo: las filas de una zona con la curva del escenario. Si no caben las columnas,
 * se recorren por ventanas con «N libres» a cada lado.
 */
export function Butacas({
  butacas,
  tono,
  onElegir,
}: {
  butacas: readonly ButacaSistema[];
  /** Escalón de color de la zona (0–7). */
  tono: number;
  /** Solo se llama para butacas libres o elegidas. */
  onElegir?: (id: string) => void;
}) {
  const filas = useMemo(() => armarRejilla(butacas), [butacas]);
  const total = columnasDe(filas);
  const caja = useRef<HTMLDivElement>(null);
  const [caben, setCaben] = useState(6);
  const [inicio, setInicio] = useState<number | null>(null);

  useEffect(() => {
    const el = caja.current;
    if (!el) return undefined;
    const medir = () => {
      const lado = ladoButaca();
      // La letra de la fila (24) y sus dos huecos de 8.
      setCaben(Math.max(1, Math.floor((el.clientWidth - 32 + 8) / (lado + 8))));
    };
    medir();
    const vigia = new ResizeObserver(medir);
    vigia.observe(el);
    return () => vigia.disconnect();
  }, []);

  const ventana = Math.min(caben, total);
  // Sin mover, se ve el centro de la zona.
  const desde = acotarInicio(inicio ?? Math.floor((total - ventana) / 2), total, ventana);
  const hasta = desde + ventana;
  const libresEn = (a: number, b: number) =>
    filas.reduce(
      (n, f) => n + f.lugares.slice(a, b).filter((l) => l && l.estado === 'libre').length,
      0
    );
  const visibles = filas.flatMap((f) => f.lugares.slice(desde, hasta)).filter((l) => l != null);
  const numeros = visibles
    .map((l) => Number.parseInt(l.numero, 10))
    .filter((n) => Number.isFinite(n));
  const mover = (dir: 1 | -1) =>
    setInicio(acotarInicio(desde + dir * Math.max(1, ventana - 2), total, ventana));
  const centro = (ventana - 1) / 2;
  const medio = Math.max(1, ventana / 2);

  return (
    <div className="butacas-z" style={{ '--z': `var(--z-${tono})` } as CSSProperties}>
      {total > ventana ? (
        <div className="nav-as">
          <button
            type="button"
            disabled={desde === 0}
            aria-label={`${libresEn(0, desde)} libres, ver asientos anteriores`}
            onClick={() => mover(-1)}
          >
            <Glifo nombre="caret-left" peso="bold" tam={16} />
            <span>{libresEn(0, desde)} libres</span>
          </button>
          <b className="tt">
            {filas.length > 1
              ? `Filas ${filas[0]!.fila} a ${filas.at(-1)!.fila}`
              : `Fila ${filas[0]?.fila}`}
            {numeros.length ? ` · ${Math.min(...numeros)} a ${Math.max(...numeros)}` : ''}
          </b>
          <button
            type="button"
            disabled={hasta >= total}
            aria-label={`${libresEn(hasta, total)} libres, ver asientos siguientes`}
            onClick={() => mover(1)}
          >
            <span>{libresEn(hasta, total)} libres</span>
            <Glifo nombre="caret-right" peso="bold" tam={16} />
          </button>
        </div>
      ) : null}
      <div className="hacia" aria-hidden="true">
        ESCENARIO
      </div>
      <div className="butacas" ref={caja}>
        {filas.map((f) => (
          <div className="r" key={f.fila}>
            <em>{f.fila}</em>
            {f.lugares.slice(desde, hasta).map((b, i) => {
              const k = (i - centro) / medio;
              const curva = { translate: `0 ${(8 * (1 - k * k)).toFixed(1)}px` };
              if (!b) return <span key={`h${i}`} className="bt hueco" aria-hidden="true" />;
              const nombre = `Fila ${b.fila}, asiento ${b.numero}, ${NOMBRE[b.estado]}`;
              if (b.estado === 'vendida' || b.estado === 'bloqueada') {
                return (
                  <span key={b.id} className="bt ocu" style={curva} role="img" aria-label={nombre}>
                    <Glifo nombre="x" peso="bold" tam={16} />
                  </span>
                );
              }
              const clase =
                b.estado === 'elegida'
                  ? 'bt sel'
                  : b.estado === 'apartada'
                    ? 'bt apa'
                    : tono >= 4
                      ? 'bt libre clara'
                      : 'bt libre';
              return (
                <button
                  key={b.id}
                  type="button"
                  className={clase}
                  style={curva}
                  data-seat={b.id}
                  disabled={b.estado === 'apartada' || !onElegir}
                  aria-pressed={b.estado === 'elegida'}
                  aria-label={nombre}
                  onClick={() => onElegir?.(b.id)}
                >
                  {b.estado === 'apartada' ? (
                    <Glifo nombre="clock" peso="bold" tam={16} />
                  ) : (
                    b.numero
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
