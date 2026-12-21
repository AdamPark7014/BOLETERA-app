'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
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
  const principales = main.filter((i) => canSeeItem(role, i));
  const extra = more.filter((i) => canSeeItem(role, i));
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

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
    <nav className={s.pestanas} aria-label="Secciones del evento">
      <ul className={s.pestanasLista} data-scroll-x>
        {principales.map((i) => (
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
      {extra.length > 0 ? (
        <div className={s.menuCaja} ref={caja}>
          <button
            type="button"
            className={s.pestana}
            aria-haspopup="menu"
            aria-expanded={abierto}
            onClick={() => setAbierto((v) => !v)}
          >
            Más
            <V4Icon name="caret-down" size={14} />
          </button>
          {abierto ? (
            <div className={`${s.menu} ${s.menuDerecha}`} role="menu">
              {extra.map((i) => (
                <Link
                  key={i.id}
                  href={i.href}
                  role="menuitem"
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
