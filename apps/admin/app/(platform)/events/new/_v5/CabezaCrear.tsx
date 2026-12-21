'use client';

import Link from 'next/link';
import { V4Icon } from '@boletera/ui';
import s from './crear.module.scss';

/** Título de «Crear evento» y el cambio entre hacerlo con IA o a mano (dos pantallas, una sola cabeza). */
export function CabezaCrear({ modo, puedeCrear }: { modo: 'ia' | 'mano'; puedeCrear: boolean }) {
  return (
    <header className={s.cabeza}>
      <div className={s.cabezaTexto}>
        <h1 className={s.titulo}>Crear evento</h1>
        <p className={s.sub}>
          Esto crea el borrador; nada sale a la venta todavía. Al terminar te mostramos qué falta
          para publicarlo.
        </p>
      </div>
      {puedeCrear ? (
        <nav className={s.modos} aria-label="Cómo crear el evento">
          <Link
            href="/events/new/ia"
            className={`${s.modo} ${modo === 'ia' ? s.modoOn : ''}`}
            aria-current={modo === 'ia' ? 'page' : undefined}
          >
            <V4Icon name="sparkle" size={16} />
            Con IA
          </Link>
          <Link
            href="/events/new"
            className={`${s.modo} ${modo === 'mano' ? s.modoOn : ''}`}
            aria-current={modo === 'mano' ? 'page' : undefined}
          >
            <V4Icon name="pencil-simple" size={16} />A mano
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
