'use client';

import { Ico } from './iconos';

/** Flechas de un carril (solo en pantallas anchas; en teléfono se desliza). */
export function Flechas({ carril }: { carril: string }) {
  const mover = (d: -1 | 1) => {
    const c = document.getElementById(carril);
    c?.scrollBy({ left: c.clientWidth * 0.8 * d, behavior: 'smooth' });
  };
  return (
    <div className="flechas">
      <button type="button" aria-label="Anteriores" onClick={() => mover(-1)}>
        <Ico id="atras" />
      </button>
      <button type="button" aria-label="Siguientes" onClick={() => mover(1)}>
        <Ico id="flecha" />
      </button>
    </div>
  );
}
