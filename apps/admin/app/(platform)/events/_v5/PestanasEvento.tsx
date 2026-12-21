'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { V4Icon } from '@boletera/ui';
import { canSeeItem, eventItems } from '../_ticket/catalog';
import s from './resumen.module.scss';

/** Secciones del evento como pestañas: las que el rol puede abrir; el resto va en «Más». */
export function PestanasEvento({
  eventId,
  role,
  activa = 'evento',
}: {
  eventId: string;
  role: string | null | undefined;
  activa?: string;
}) {
  const { main, more } = eventItems(eventId);
  const visiblesRol = main.filter((i) => canSeeItem(role, i));
  const extraRol = more.filter((i) => canSeeItem(role, i));
  // La pestaña activa siempre se ve: si es de las que van en «Más», se promueve a la tira.
  const activaExtra = extraRol.find((i) => i.id === activa);
  const principales = activaExtra ? [...visiblesRol, activaExtra] : visiblesRol;
  const extra = extraRol.filter((i) => i !== activaExtra);
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  // En pantallas de más de 844 px las pestañas que no caben pasan solas a «Más» (nada se desliza de lado ni se corta);
  // en teléfono la tira se desliza con el dedo. `visibles` null = se pintan todas para medirlas.
  const [visibles, setVisibles] = useState<number | null>(null);
  const anchos = useRef<number[]>([]);

  const calcular = useCallback(() => {
    const el = nav.current;
    if (!el) return;
    if (window.innerWidth <= 844) {
      setVisibles((v) => (v === null ? v : null));
      return;
    }
    if (anchos.current.length !== principales.length || anchos.current.some((w) => w <= 0)) return;
    const hueco = 8;
    const masAncho = (caja.current?.offsetWidth ?? 88) + hueco;
    const total = anchos.current.reduce((a, w) => a + w + hueco, 0) - hueco;
    if (total <= el.clientWidth) {
      setVisibles(principales.length);
      return;
    }
    let usado = 0;
    let caben = 0;
    for (const w of anchos.current) {
      if (usado + w + (caben > 0 ? hueco : 0) + masAncho > el.clientWidth) break;
      usado += w + (caben > 0 ? hueco : 0);
      caben += 1;
    }
    setVisibles(Math.max(1, caben));
  }, [principales.length]);

  // Con todas las pestañas pintadas (`visibles` null) se miden y se decide cuántas caben.
  useLayoutEffect(() => {
    if (visibles !== null) return;
    const items = lista.current?.querySelectorAll<HTMLElement>(':scope > li');
    if (items && items.length === principales.length) {
      anchos.current = Array.from(items, (li) => li.offsetWidth);
    }
    calcular();
  }, [visibles, principales.length, calcular]);

  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const ro = new ResizeObserver(() => calcular());
    ro.observe(el);
    // Con la letra ya cargada los anchos cambian: se vuelve a medir con todas las pestañas pintadas.
    let vivo = true;
    void document.fonts?.ready.then(() => {
      if (vivo) setVisibles(null);
    });
    return () => {
      vivo = false;
      ro.disconnect();
    };
  }, [calcular]);

  const nVisibles = visibles ?? principales.length;
  const [bordes, setBordes] = useState({ izq: false, der: false });
  const ocultas = principales.slice(nVisibles);
  const enMenu = [...ocultas, ...extra];

  // La tira se desliza con el dedo: la pestaña activa queda a la vista y un desvanecido marca de qué lado hay más
  // (nada queda cortado de golpe junto a «Más»).
  useEffect(() => {
    const ul = lista.current;
    if (!ul) return;
    const medir = () =>
      setBordes((b) => {
        const izq = ul.scrollLeft > 2;
        const der = ul.scrollLeft + ul.clientWidth < ul.scrollWidth - 2;
        return b.izq === izq && b.der === der ? b : { izq, der };
      });
    const on = ul.querySelector<HTMLElement>('[aria-current="page"]');
    if (on && ul.scrollWidth > ul.clientWidth) {
      const r = on.getBoundingClientRect();
      const l = ul.getBoundingClientRect();
      ul.scrollLeft += r.left - l.left - (l.width - r.width) / 2;
    }
    medir();
    ul.addEventListener('scroll', medir, { passive: true });
    const ro = new ResizeObserver(medir);
    ro.observe(ul);
    return () => {
      ul.removeEventListener('scroll', medir);
      ro.disconnect();
    };
  }, [activa, nVisibles, principales.length]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  return (
    <nav className={s.pestanas} aria-label="Secciones del evento" ref={nav}>
      <ul
        className={s.pestanasLista}
        data-scroll-x
        data-izq={bordes.izq || undefined}
        data-der={bordes.der || undefined}
        ref={lista}
      >
        {principales.slice(0, nVisibles).map((i) => (
          <li key={i.id}>
            <Link
              href={i.href}
              className={i.id === activa ? s.pestanaOn : s.pestana}
              aria-current={i.id === activa ? 'page' : undefined}
            >
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
      {enMenu.length > 0 ? (
        <div className={s.menuCaja} ref={caja}>
          <button
            type="button"
            className={ocultas.some((i) => i.id === activa) ? s.pestanaOn : s.pestana}
            aria-haspopup="menu"
            aria-expanded={abierto}
            onClick={() => setAbierto((v) => !v)}
          >
            Más
            <V4Icon name="caret-down" size={14} />
          </button>
          {abierto ? (
            <div className={`${s.menu} ${s.menuDerecha}`} role="menu">
              {enMenu.map((i) => (
                <Link
                  key={i.id}
                  href={i.href}
                  role="menuitem"
                  aria-current={i.id === activa ? 'page' : undefined}
                  className={s.menuItem}
                  onClick={() => setAbierto(false)}
                >
                  {i.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
