'use client';

import { useEffect, useState } from 'react';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

export type Seccion = { id: string; texto: string };

/** Pestañas pegadas bajo el encabezado: saltan a cada sección y marcan la que se está leyendo. */
export function Pestanas({ secciones }: { secciones: Seccion[] }) {
  const [activa, setActiva] = useState('');
  const clave = secciones.map((s) => s.id).join(' ');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) if (e.isIntersecting) setActiva(e.target.id);
      },
      // La franja que cuenta: la del tercio superior de la pantalla.
      { rootMargin: '-30% 0px -60% 0px' }
    );
    for (const id of clave.split(' ')) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [clave]);

  if (secciones.length < 3) return null;
  return (
    <nav className={g.pestanas} aria-label="Secciones del evento">
      <ul data-scroll-x>
        {secciones.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} aria-current={activa === s.id ? 'location' : undefined}>
              {s.texto}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
