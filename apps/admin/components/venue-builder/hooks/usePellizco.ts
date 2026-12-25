'use client';

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';

type Punto = { x: number; y: number };

export type GestoDeDosDedos = {
  /** Cuánto se separaron (o juntaron) los dedos desde el movimiento anterior. */
  factor: number;
  /** Punto medio anterior y nuevo, en píxeles del lienzo. */
  de: Punto;
  a: Punto;
};

/**
 * Dos dedos sobre el plano: acercar, alejar y mover (el mismo gesto que el plano de la tienda y de la taquilla).
 * Va en fase de captura para que, con el segundo dedo, ninguna herramienta del editor siga con lo que empezó
 * el primero.
 */
export function usePellizco({
  alTocar,
  alPellizcar,
  alMover,
}: {
  /** Primer dedo abajo: momento de guardar cómo estaba todo. */
  alTocar: () => void;
  /** Llegó el segundo dedo: deshacer lo que el primero haya empezado. */
  alPellizcar: () => void;
  alMover: (gesto: GestoDeDosDedos) => void;
}) {
  const dedos = useRef(new Map<number, Punto>());
  const anterior = useRef<{ d: number; c: Punto } | null>(null);
  /** Hubo pellizco: hasta levantar todos los dedos nada más llega a las herramientas. */
  const hubo = useRef(false);

  const medir = () => {
    const [a, b] = [...dedos.current.values()] as [Punto, Punto];
    return { d: Math.hypot(b.x - a.x, b.y - a.y), c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const soltar = (e: ReactPointerEvent) => {
    if (!dedos.current.delete(e.pointerId)) return;
    if (hubo.current) e.stopPropagation();
    if (dedos.current.size < 2) anterior.current = null;
    if (!dedos.current.size) hubo.current = false;
  };

  return {
    onPointerDownCapture(e: ReactPointerEvent) {
      if (e.pointerType !== 'touch') return;
      // El primer dedo de un gesto limpia lo que un «pointerup» perdido hubiera dejado atorado.
      if (e.isPrimary) {
        dedos.current.clear();
        anterior.current = null;
        hubo.current = false;
      }
      dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (dedos.current.size === 1) {
        alTocar();
        return;
      }
      e.stopPropagation();
      if (dedos.current.size === 2) {
        hubo.current = true;
        anterior.current = medir();
        alPellizcar();
      }
    },
    onPointerMoveCapture(e: ReactPointerEvent) {
      if (!dedos.current.has(e.pointerId)) return;
      dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!hubo.current) return;
      e.stopPropagation();
      const antes = anterior.current;
      if (!antes || dedos.current.size < 2) return;
      const ahora = medir();
      if (antes.d > 0 && ahora.d > 0) {
        const r = e.currentTarget.getBoundingClientRect();
        alMover({
          factor: ahora.d / antes.d,
          de: { x: antes.c.x - r.left, y: antes.c.y - r.top },
          a: { x: ahora.c.x - r.left, y: ahora.c.y - r.top },
        });
      }
      anterior.current = ahora;
    },
    onPointerUpCapture: soltar,
    onPointerCancelCapture: soltar,
  };
}
