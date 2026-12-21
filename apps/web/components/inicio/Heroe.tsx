'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { dinero, numero } from '@/lib/inicio/fechas';
import { textos } from '@/lib/inicio/textos';
import type { Destacado, Disponibilidad } from '@/lib/inicio/tipos';
import { FotoEvento, MiniaturaEvento, focoCss } from './Arte';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

const DURACION = 7000;

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Letras de la palabra más larga: con ellas el CSS calcula el tamaño al que cabe sin partirse. */
const letrasMax = (texto: string) => Math.max(1, ...texto.split(/\s+/).map((p) => p.length));

function Disponible({ d }: { d: Disponibilidad }) {
  const t = textos();
  if (!d) return null;
  if (d.tipo === 'agotado') {
    return <span className={`${styles.avail} ${styles.availOut}`}>{t.agotado}</span>;
  }
  if (d.tipo === 'pocos') {
    return (
      <span className={`${styles.avail} ${styles.availWarn}`}>
        <i className={styles.live} aria-hidden="true" />
        {d.restante === 1 ? (
          t.ultimoLugar
        ) : (
          <>
            {t.ultimosPrefijo}&nbsp;<b>{numero(d.restante)}</b>&nbsp;{t.lugaresPlural}
          </>
        )}
      </span>
    );
  }
  return (
    <span className={styles.avail}>
      <i className={styles.live} aria-hidden="true" />
      <b>{numero(d.restante)}</b>&nbsp;{t.lugaresDisponibles(d.restante)}
    </span>
  );
}

function Diapositiva({
  d,
  i,
  total,
  activa,
}: {
  d: Destacado;
  i: number;
  total: number;
  activa: boolean;
}) {
  const t = textos();
  const web = focoCss(d.foto, 'web');
  const phone = focoCss(d.foto, 'phone');
  const vars: Vars = {
    '--fx': web?.x ?? '50%',
    '--fy': web?.y ?? '30%',
    '--fxm': phone?.x ?? '50%',
    '--fym': phone?.y ?? '0%',
    '--dx': d.ajuste.dx,
    '--dy': d.ajuste.dy,
    '--dyp': d.ajuste.dyp,
  };
  const Titulo = i === 0 ? 'h1' : 'h2';
  const { primero, grande, sub, largo } = d.titulo;

  return (
    <article
      className={`${styles.slide} ${activa ? styles.slideOn : ''}`}
      style={vars}
      aria-roledescription="diapositiva"
      aria-label={t.slideAria(i + 1, total, d.tituloCompleto)}
      aria-hidden={activa ? undefined : true}
      inert={activa ? undefined : true}
    >
      <div className={`${styles.plate} ${styles.depth}`} style={{ '--d': -10 } as Vars}>
        {d.foto.tipo === 'ninguna' ? (
          <div className={styles.plateVacia}>
            <Icono nombre="ticket-fill" tam={160} />
          </div>
        ) : (
          <FotoEvento
            foto={d.foto}
            prioridad={i === 0}
            className={styles.plateImg}
            fuentes={[
              { variante: 'phone', media: '(max-width: 720px)', sizes: '100vw' },
              { variante: 'web', sizes: '(max-width: 1100px) 100vw, 76vw' },
            ]}
            legado={{
              ancho: 1920,
              alto: 800,
              sizes: '(max-width: 720px) 450vw, (max-width: 1100px) 260vw, 110vw',
            }}
          />
        )}
      </div>
      <i className={styles.shade} />
      <i
        className={`${styles.plateFilo} ${styles.depth}`}
        style={{ '--d': -10 } as Vars}
        aria-hidden="true"
      />

      <div
        className={`${styles.stubWrap} ${styles.depth}`}
        style={{ '--d': 30 } as Vars}
        aria-hidden="true"
      >
        <div className={styles.stub}>
          <span className={styles.stubDw}>{d.fecha.diaSem.toLocaleUpperCase('es-MX')}</span>
          <b className={styles.stubDn}>{d.fecha.dia}</b>
          <span className={styles.stubDm}>
            {d.fecha.mes.toLocaleUpperCase('es-MX')} {d.fecha.anio}
          </span>
          <hr className={styles.stubHr} />
          <span className={styles.stubDh}>{d.fecha.hora} h</span>
          {d.fecha.en ? <span className={styles.stubDen}>{d.fecha.en}</span> : null}
        </div>
      </div>

      <div className={`${styles.info} ${styles.depth}`} style={{ '--d': 8 } as Vars}>
        {d.categoria ? (
          <p className={styles.eyebrow}>
            <span className={styles.pillc}>{d.categoria}</span>
          </p>
        ) : null}
        <Titulo
          className={styles.title}
          data-largo={largo}
          style={{ '--n': letrasMax(grande) } as Vars}
          aria-label={d.tituloCompleto}
        >
          {primero ? (
            <span className={styles.first} aria-hidden="true">
              {primero}
            </span>
          ) : null}
          <span className={styles.giant} aria-hidden="true">
            {grande}
          </span>
        </Titulo>
        {sub ? <p className={styles.sub}>{sub}</p> : null}
        <p className={styles.meta}>
          <span className={styles.metaFecha}>
            <Icono nombre="calendar-blank" tam={18} />
            {d.fecha.largo}
          </span>
          {d.lugar ? (
            <span>
              <Icono nombre="map-pin" tam={18} />
              {d.lugar}
            </span>
          ) : null}
        </p>
        <div className={styles.buy}>
          <Link className={`${styles.btn} ${styles.btnChamp} ${styles.btnLg}`} href={d.href}>
            {d.agotado ? t.verEvento : t.comprar}
          </Link>
          {d.hrefRecinto ? (
            <Link
              className={`${styles.btn} ${styles.btnGlass} ${styles.btnLg}`}
              href={d.hrefRecinto}
            >
              <Icono nombre="cube" tam={20} />
              {t.verRecinto}
            </Link>
          ) : null}
          <p className={styles.price}>
            <Disponible d={d.disponibilidad} />
            {d.precio ? (
              <span>
                {t.desde} <b>{dinero(d.precio, d.moneda)}</b>
              </span>
            ) : null}
            {d.precio ? <small>{t.precioFinal}</small> : null}
          </p>
        </div>
      </div>
    </article>
  );
}

export function Heroe({ destacados, ciudad }: { destacados: Destacado[]; ciudad: string | null }) {
  const t = textos();
  const total = destacados.length;
  const [cur, setCur] = useState(0);
  const [ciclo, setCiclo] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [encima, setEncima] = useState(false);
  const [enFoco, setEnFoco] = useState(false);
  const [oculto, setOculto] = useState(false);
  const [reducido, setReducido] = useState(false);
  const seccion = useRef<HTMLElement>(null);
  const toque = useRef(0);

  const ir = useCallback(
    (n: number) => {
      setCur((actual) => {
        const siguiente = (n + total) % total;
        return siguiente === actual ? actual : siguiente;
      });
      setCiclo((c) => c + 1);
    },
    [total]
  );

  useEffect(() => {
    // `?estatico` (y `?slide=N`) dejan el héroe quieto en una diapositiva: así se capturan pantallas iguales cada vez.
    const q = new URLSearchParams(location.search);
    if (q.has('estatico')) setPausado(true);
    const n = Number(q.get('slide'));
    if (q.has('slide') && Number.isInteger(n) && n >= 0 && n < total) setCur(n);
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const leer = () => setReducido(mq.matches);
    leer();
    mq.addEventListener('change', leer);
    const vis = () => setOculto(document.hidden);
    document.addEventListener('visibilitychange', vis);
    return () => {
      mq.removeEventListener('change', leer);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [total]);

  const parado = pausado || encima || enFoco || oculto || reducido || total < 2;

  // Cambio automático cada 7 s; se detiene al pasar el cursor, con el foco dentro, con la pestaña oculta o si el
  // visitante pidió menos movimiento (WCAG 2.2.2: además hay un botón de pausa).
  useEffect(() => {
    if (parado) return;
    const id = window.setTimeout(() => ir(cur + 1), DURACION);
    return () => window.clearTimeout(id);
  }, [parado, cur, ciclo, ir]);

  // Profundidad por capas con el cursor (solo ratón y sin pedir menos movimiento) y desplazamiento del héroe.
  useEffect(() => {
    const el = seccion.current;
    if (!el) return;
    const fino = matchMedia('(hover: hover) and (pointer: fine)').matches;
    let cuadro = 0;
    let tx = 0;
    let ty = 0;
    const mover = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (cuadro) return;
      cuadro = requestAnimationFrame(() => {
        cuadro = 0;
        el.style.setProperty('--mx', tx.toFixed(3));
        el.style.setProperty('--my', ty.toFixed(3));
      });
    };
    const salir = () => {
      el.style.setProperty('--mx', '0');
      el.style.setProperty('--my', '0');
    };
    if (fino && !reducido) {
      el.addEventListener('pointermove', mover);
      el.addEventListener('pointerleave', salir);
    }
    let marco = 0;
    const alDesplazar = () => {
      if (marco) return;
      marco = requestAnimationFrame(() => {
        marco = 0;
        const p = Math.min(1, Math.max(0, window.scrollY / el.offsetHeight));
        el.style.setProperty('--sy', reducido ? '0' : p.toFixed(3));
      });
    };
    alDesplazar();
    window.addEventListener('scroll', alDesplazar, { passive: true });
    return () => {
      el.removeEventListener('pointermove', mover);
      el.removeEventListener('pointerleave', salir);
      window.removeEventListener('scroll', alDesplazar);
      if (cuadro) cancelAnimationFrame(cuadro);
      if (marco) cancelAnimationFrame(marco);
    };
  }, [reducido]);

  const actual = destacados[cur] ?? destacados[0]!;
  const vars: Vars = {
    '--ev-h': actual.tono.h,
    '--k': actual.tono.k,
    '--dur': `${DURACION / 1000}s`,
  };
  const estado = `${pausado || encima || enFoco ? styles.pausado : ''} ${reducido ? styles.detenido : ''}`;

  return (
    <section
      ref={seccion}
      className={`${styles.hero} ${estado}`}
      style={vars}
      aria-roledescription="carrusel"
      aria-label={t.heroeAria(ciudad)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setEncima(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        setEncima(false);
        setCiclo((c) => c + 1);
      }}
      onFocusCapture={(e) => {
        // Solo el foco de teclado detiene el cambio: un clic en una miniatura no debe dejar el carrusel parado.
        if ((e.target as HTMLElement).matches(':focus-visible')) setEnFoco(true);
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setEnFoco(false);
          setCiclo((c) => c + 1);
        }
      }}
      onKeyDown={(e) => {
        if (total < 2) return;
        if (e.key === 'ArrowRight') ir(cur + 1);
        if (e.key === 'ArrowLeft') ir(cur - 1);
      }}
      onTouchStart={(e) => {
        toque.current = e.touches[0]?.clientX ?? 0;
      }}
      onTouchEnd={(e) => {
        const d = (e.changedTouches[0]?.clientX ?? 0) - toque.current;
        if (total > 1 && Math.abs(d) > 50) ir(cur + (d < 0 ? 1 : -1));
      }}
    >
      <div className={styles.heroBg} aria-hidden="true" />
      <div className={styles.slides} aria-live={parado ? 'polite' : 'off'}>
        {destacados.map((d, i) => (
          <Diapositiva key={d.id} d={d} i={i} total={total} activa={i === cur} />
        ))}
      </div>

      {total > 1 ? (
        <div className={styles.chapters} role="group" aria-label={t.elegirDestacado}>
          {destacados.map((d, i) => (
            <button
              key={d.id}
              type="button"
              className={`${styles.ch} ${i === cur ? styles.chOn : ''}`}
              aria-current={i === cur ? 'true' : undefined}
              aria-label={t.verEventoDe(d.tituloCompleto)}
              onClick={() => ir(i)}
            >
              {d.foto.tipo === 'ninguna' ? (
                <span className={`${styles.chThumb} ${styles.chThumbVacia}`} aria-hidden="true">
                  <Icono nombre="ticket-fill" tam={20} />
                </span>
              ) : (
                <MiniaturaEvento foto={d.foto} tam={46} className={styles.chThumb} />
              )}
              <span className={styles.chText}>
                <span className={styles.chT}>{d.tituloCompleto}</span>
                <span className={styles.chBar} aria-hidden="true">
                  <i key={i === cur ? ciclo : 'x'} />
                </span>
              </span>
            </button>
          ))}
          <span className={styles.chCtl}>
            <button
              type="button"
              className={`${styles.ibtn} ${styles.ibtnGlass}`}
              onClick={() => ir(cur - 1)}
              aria-label={t.anterior}
            >
              <Icono nombre="caret-left-bold" tam={18} />
            </button>
            {!reducido ? (
              <button
                type="button"
                className={`${styles.ibtn} ${styles.ibtnGlass}`}
                onClick={() => {
                  setPausado((p) => !p);
                  if (pausado) setCiclo((c) => c + 1);
                }}
                aria-label={pausado ? t.reanudar : t.pausar}
                aria-pressed={pausado}
              >
                <Icono nombre={pausado ? 'play-fill' : 'pause-fill'} tam={16} />
              </button>
            ) : null}
            <button
              type="button"
              className={`${styles.ibtn} ${styles.ibtnGlass}`}
              onClick={() => ir(cur + 1)}
              aria-label={t.siguiente}
            >
              <Icono nombre="caret-right-bold" tam={18} />
            </button>
          </span>
        </div>
      ) : null}

      <p className={styles.credit}>{actual.credito}</p>
    </section>
  );
}
