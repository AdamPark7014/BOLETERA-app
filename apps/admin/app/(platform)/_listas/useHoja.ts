'use client';

import { useEffect, type RefObject } from 'react';

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Comportamiento de una hoja modal: el foco entra, Tab da la vuelta dentro, Esc cierra, la página de atrás no se
 * desplaza y, al cerrar, el foco vuelve a lo que lo tenía (la fila de la que se abrió).
 */
export function useHoja(activa: boolean, onCerrar: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!activa) return;
    const antes = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCerrar();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const dentro = [...el.querySelectorAll<HTMLElement>(ENFOCABLES)].filter(
        (n) => n.offsetParent !== null
      );
      if (dentro.length === 0) {
        e.preventDefault();
        return;
      }
      const primero = dentro[0]!;
      const ultimo = dentro[dentro.length - 1]!;
      if (e.shiftKey && (document.activeElement === primero || document.activeElement === el)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('keydown', alTeclear);
      document.body.style.overflow = overflow;
      if (antes && document.contains(antes)) antes.focus({ preventScroll: true });
    };
    // `onCerrar` cambia de identidad en cada render del padre; la hoja solo se arma una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activa]);
}
