'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { V4Button, V4Icon } from '@boletera/ui';
import s from './eventos.module.scss';

export type AccionMenu = { clave: string; texto: string; href: string; externa?: boolean };

/**
 * «…» de una fila: solo acciones que existen (abrir, editar, órdenes, estadísticas, ver en la tienda). Menú con
 * flechas, Inicio/Fin, Esc y foco que vuelve al botón.
 */
export function MenuFila({
  titulo,
  acciones,
}: {
  titulo: string;
  acciones: readonly AccionMenu[];
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!abierto) return;
    setActivo(0);
    lista.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const fuera = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    lista.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')[activo]?.focus();
  }, [abierto, activo]);

  if (acciones.length === 0) return null;

  const alTeclear = (e: KeyboardEvent<HTMLUListElement>) => {
    const ultimo = acciones.length - 1;
    if (e.key === 'ArrowDown') setActivo((i) => (i >= ultimo ? 0 : i + 1));
    else if (e.key === 'ArrowUp') setActivo((i) => (i <= 0 ? ultimo : i - 1));
    else if (e.key === 'Home') setActivo(0);
    else if (e.key === 'End') setActivo(ultimo);
    else if (e.key === 'Escape') {
      setAbierto(false);
      boton.current?.focus();
    } else if (e.key === 'Tab') setAbierto(false);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={raiz} className={s.menuRaiz}>
      <V4Button
        ref={boton}
        variant="ghost"
        iconOnly
        size="sm"
        aria-label={`Acciones de ${titulo}`}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? `${id}-menu` : undefined}
        onClick={() => setAbierto((a) => !a)}
      >
        <V4Icon name="dots-three" size={22} weight="fill" />
      </V4Button>
      {abierto ? (
        <ul
          ref={lista}
          id={`${id}-menu`}
          role="menu"
          aria-label={`Acciones de ${titulo}`}
          className={s.menu}
          onKeyDown={alTeclear}
        >
          {acciones.map((a, i) => (
            <li key={a.clave} role="none">
              <Link
                href={a.href}
                role="menuitem"
                tabIndex={i === activo ? 0 : -1}
                className={s.menuItem}
                {...(a.externa ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                onClick={() => setAbierto(false)}
              >
                {a.texto}
                {a.externa ? <V4Icon name="arrow-up-right" size={14} /> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
