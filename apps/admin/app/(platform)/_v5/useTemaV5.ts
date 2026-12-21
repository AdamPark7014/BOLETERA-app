'use client';

import { useCallback, useEffect, useState } from 'react';

export type TemaV5 = 'light' | 'dark';
const CLAVE = 'bt.v4.theme';

/** Tema del panel v5: claro por omisión (Adam, 04-12); la elección se recuerda en este navegador. */
export function useTemaV5(): { tema: TemaV5; alternar: () => void } {
  const [tema, setTema] = useState<TemaV5>('light');

  useEffect(() => {
    try {
      if (window.localStorage.getItem(CLAVE) === 'dark') setTema('dark');
    } catch {
      /* sin almacenamiento: claro */
    }
  }, []);

  const alternar = useCallback(() => {
    setTema((actual) => {
      const siguiente: TemaV5 = actual === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(CLAVE, siguiente);
      } catch {
        /* el tema vale solo en esta pestaña */
      }
      return siguiente;
    });
  }, []);

  return { tema, alternar };
}
