'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { FotoEvento } from '@/components/inicio/Arte';
import { precioCorto } from '@/lib/tienda/precio';
import type { Foto as FotoDeEvento } from '@/lib/inicio/tipos';
import { Foto, matizDe } from './Foto';
import { Ico, type NombreIcono } from './iconos';

export type Diapositiva = {
  id: string;
  href: string;
  hrefFechas: string;
  titulo: string;
  linea: string;
  kicker: string;
  icono: NombreIcono;
  /** Clase del color de su categoría. */
  color: string;
  fechas: string;
  /** Con una sola función, «Ver fechas» no lleva a ningún lado nuevo. */
  variasFechas: boolean;
  lugar: string;
  corto: string;
  precio: number | null;
  moneda: string;
  preventa: boolean;
  agotado: boolean;
  cerrado?: boolean;
  muestra: boolean;
  foto: FotoDeEvento;
  focoWeb: { x: number; y: number };
  focoTel: { x: number; y: number };
  /** Punto focal de la foto vertical, la de una tableta parada. */
  focoTab: { x: string; y: string } | null;
};

type Vars = CSSProperties & Record<`--${string}`, string | number>;

const PAUSA_MS = 7000;
const pct = (n: number) => `${Math.round(n * 100)}%`;
/** Cuánto achicar el título para que su palabra más larga quepa sin partirse (1 hasta nueve letras). */
const ajusteDe = (titulo: string) =>
  Math.round(Math.min(1, 9 / Math.max(...titulo.split(/\s+/).map((p) => p.length))) * 100) / 100;

export function Heroe({ diapositivas }: { diapositivas: Diapositiva[] }) {
  const n = diapositivas.length;
  const [actual, setActual] = useState(0);
  const [pausa, setPausa] = useState(false);
  // Las demás fotos se piden después de la primera: así la principal llega antes.
  const [todas, setTodas] = useState(false);
  const toque = useRef<number | null>(null);

  const ir = useCallback((i: number) => setActual(((i % n) + n) % n), [n]);

  useEffect(() => {
    const montar = () => setTodas(true);
    if (document.readyState === 'complete') {
      const t = window.setTimeout(montar, 0);
      return () => window.clearTimeout(t);
    }
    window.addEventListener('load', montar, { once: true });
    return () => window.removeEventListener('load', montar);
  }, []);

  useEffect(() => {
    if (pausa || n < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setTimeout(() => ir(actual + 1), PAUSA_MS);
    return () => window.clearTimeout(t);
  }, [actual, pausa, ir, n]);

  const primera = diapositivas[0]!;

  return (
    <section
      className={pausa ? 'hero pausa' : 'hero'}
      id="hero"
      aria-roledescription="carrusel"
      aria-labelledby="escenario-nombre"
      style={primera.foto.tipo === 'arte' ? ({ '--tel-fy': primera.focoTel.y } as Vars) : undefined}
      onFocus={() => setPausa(true)}
      onBlur={() => setPausa(false)}
      onTouchStart={(e) => (toque.current = e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        if (toque.current === null) return;
        const d = e.changedTouches[0]!.clientX - toque.current;
        toque.current = null;
        if (Math.abs(d) > 48) ir(actual + (d < 0 ? 1 : -1));
      }}
    >
      {diapositivas.map((d, i) => {
        const H = i === 0 ? 'h1' : 'h2';
        return (
          <div
            key={d.id}
            className={`slide ${d.color}${i === actual ? ' activa' : ''}`}
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${i + 1} de ${n}`}
            inert={i !== actual}
          >
            {i === 0 || todas ? (
              <div
                className="foto"
                style={
                  d.foto.tipo === 'arte'
                    ? ({
                        '--fp': `${pct(d.focoWeb.x)} ${pct(d.focoWeb.y)}`,
                        '--fp-tel': `${pct(d.focoTel.x)} ${pct(d.focoTel.y)}`,
                        '--fy-web': d.focoWeb.y,
                        '--fy-tel': d.focoTel.y,
                        ...(d.focoTab ? { '--fp-tab': `${d.focoTab.x} ${d.focoTab.y}` } : {}),
                      } as Vars)
                    : undefined
                }
              >
                {d.foto.tipo === 'ninguna' ? (
                  <span className="cartel-t" style={{ '--h': matizDe(d.titulo) } as Vars} />
                ) : (
                  <FotoEvento
                    foto={d.foto}
                    prioridad={i === 0}
                    fuentes={[
                      { variante: 'phone', media: '(max-width: 699px)', sizes: '100vw' },
                      {
                        variante: 'poster',
                        media:
                          '(min-width: 700px) and (max-width: 1199px) and (orientation: portrait)',
                        sizes: '100vw',
                      },
                      { variante: 'web', sizes: '100vw' },
                    ]}
                    legado={{
                      ancho: 1920,
                      alto: 1280,
                      sizes: '(max-width: 699px) 180vw, 100vw',
                    }}
                  />
                )}
              </div>
            ) : null}
            <div className="slide-txt">
              <div className="w">
                <span className="kicker">
                  <Ico id={d.icono} />
                  {d.kicker}
                  {d.muestra ? <span className="ejemplo">Ejemplo</span> : null}
                </span>
                <H
                  id={i === 0 ? 'escenario-nombre' : undefined}
                  className={d.titulo.length > 28 ? 'largo' : undefined}
                  style={{ '--ajuste': ajusteDe(d.titulo) } as Vars}
                >
                  {d.titulo}
                </H>
                {d.linea ? <p className="gira-n">{d.linea}</p> : null}
                <div className="meta">
                  <span>
                    <Ico id="cal" />
                    {d.fechas}
                  </span>
                  {d.lugar ? (
                    <span>
                      <Ico id="pin" />
                      {d.lugar}
                    </span>
                  ) : null}
                  {d.precio !== null ? (
                    <span>
                      <Ico id="boleto" />
                      Desde {precioCorto(d.precio, d.moneda)}
                    </span>
                  ) : null}
                </div>
                <div className="acciones">
                  <Link className="btn btn-oro btn-gr" href={d.href} prefetch={i === 0}>
                    {d.agotado || d.cerrado
                      ? 'Ver evento'
                      : d.preventa
                        ? 'Ver preventa'
                        : 'Comprar boletos'}{' '}
                    <Ico id="flecha" />
                  </Link>
                  {d.variasFechas ? (
                    <Link
                      className="btn btn-vidrio btn-gr solo-ancho-enlace"
                      href={d.hrefFechas}
                      prefetch={false}
                    >
                      Ver fechas
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        );
      })}
      {n > 1 ? (
        <>
          <ol className="sigue" aria-label="Elegir destacado">
            {diapositivas.map((d, i) => (
              <li key={d.id}>
                <button type="button" aria-current={i === actual} onClick={() => ir(i)}>
                  {todas ? (
                    <Foto foto={d.foto} titulo={d.titulo} sizes="90px" ancho={200} />
                  ) : (
                    <div className="foto" />
                  )}
                  <span>
                    <b>{d.titulo}</b>
                    <small>{d.corto}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="hero-ctl">
            <div className="w">
              <div className="puntos">
                {diapositivas.map((d, i) => (
                  <button
                    key={d.id}
                    type="button"
                    className={i === actual ? 'activa' : undefined}
                    aria-label={`Ver ${d.titulo}`}
                    onClick={() => ir(i)}
                  >
                    <i />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
