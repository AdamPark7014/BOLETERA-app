'use client';

import { useEffect, useState } from 'react';
import { Ico } from './iconos';

/** Flechas de un carril (solo en pantallas anchas; en teléfono se desliza). */
export function Flechas({ carril }: { carril: string }) {
  // Sin nada que recorrer, no hay flechas.
  const [sobra, setSobra] = useState(true);
  useEffect(() => {
    const c = document.getElementById(carril);
    if (!c) return;
    const medir = () => setSobra(c.scrollWidth > c.clientWidth + 4);
    const o = new ResizeObserver(medir);
    o.observe(c);
    return () => o.disconnect();
  }, [carril]);
  const mover = (d: -1 | 1) => {
    const c = document.getElementById(carril);
    c?.scrollBy({ left: c.clientWidth * 0.8 * d, behavior: 'smooth' });
  };
  if (!sobra) return null;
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
