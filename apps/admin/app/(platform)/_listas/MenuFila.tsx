'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { V4Icon } from '@boletera/ui';
import s from './menu-fila.module.scss';

export type AccionMenu = {
  texto: string;
  onClick?: () => void;
  href?: string;
  /** Acción que borra o apaga algo: va al final, separada y en rojo; nunca suelta entre los datos de la fila. */
  peligro?: boolean;
  deshabilitada?: boolean;
};

/**
 * Menú «⋯» de una fila. Se usa en el teléfono, donde las acciones de cada fila no caben en renglones sueltos.
 * Abre una lista con teclado (flechas, Escape) y se cierra al tocar fuera.
 */
export function MenuFila({ etiqueta, acciones }: { etiqueta: string; acciones: AccionMenu[] }) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAbierto(false);
        boton.current?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = Array.from(
        raiz.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []
      );
      if (items.length === 0) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const siguiente =
        e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[siguiente]?.focus();
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  const normales = acciones.filter((a) => !a.peligro);
  const peligrosas = acciones.filter((a) => a.peligro);

  function item(a: AccionMenu) {
    const clase = `${s.item} ${a.peligro ? s.peligro : ''}`;
    if (a.href && !a.deshabilitada) {
      return (
        <Link
          key={a.texto}
          href={a.href}
          role="menuitem"
          className={clase}
          onClick={() => setAbierto(false)}
        >
          {a.texto}
        </Link>
      );
    }
    return (
      <button
        key={a.texto}
        type="button"
        role="menuitem"
        className={clase}
        disabled={a.deshabilitada}
        onClick={() => {
          setAbierto(false);
          a.onClick?.();
        }}
      >
        {a.texto}
      </button>
    );
  }

  return (
    <div ref={raiz} className={s.menu}>
      <button
        ref={boton}
        type="button"
        className={s.boton}
        aria-label={etiqueta}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? id : undefined}
        onClick={() => setAbierto((v) => !v)}
      >
        <V4Icon name="dots-three" size={20} />
      </button>
      {abierto ? (
        <div id={id} role="menu" aria-label={etiqueta} className={s.lista}>
          {normales.map(item)}
          {normales.length > 0 && peligrosas.length > 0 ? <hr className={s.linea} /> : null}
          {peligrosas.map(item)}
        </div>
      ) : null}
    </div>
  );
}
