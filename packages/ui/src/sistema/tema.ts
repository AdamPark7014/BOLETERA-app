'use client';

import { useCallback, useEffect, useState } from 'react';

export type Tema = 'claro' | 'oscuro';

const CLAVE = 'bt.sistema.tema';

function leerGuardado(): Tema | null {
  try {
    const v = window.localStorage.getItem(CLAVE);
    return v === 'claro' || v === 'oscuro' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Tema del sistema único. Manda lo que eligió la persona; si no ha elegido, `seguirDocumento` copia el
 * `data-theme` de la app (el panel ya tiene su preferencia) y sin él queda claro, que es lo de omisión.
 */
export function useTema(seguirDocumento = false): { tema: Tema; cambiar: () => void } {
  const [tema, setTema] = useState<Tema>('claro');

  useEffect(() => {
    const raiz = document.documentElement;
    const resolver = () => {
      const guardado = leerGuardado();
      if (guardado) return setTema(guardado);
      setTema(seguirDocumento && raiz.getAttribute('data-theme') === 'dark' ? 'oscuro' : 'claro');
    };
    resolver();
    if (!seguirDocumento) return undefined;
    const vigia = new MutationObserver(resolver);
    vigia.observe(raiz, { attributes: true, attributeFilter: ['data-theme'] });
    return () => vigia.disconnect();
  }, [seguirDocumento]);

  const cambiar = useCallback(() => {
    setTema((actual) => {
      const nuevo: Tema = actual === 'claro' ? 'oscuro' : 'claro';
      try {
        window.localStorage.setItem(CLAVE, nuevo);
      } catch {
        // Sin almacenamiento (modo privado): vale para esta visita.
      }
      return nuevo;
    });
  }, []);

  return { tema, cambiar };
}
