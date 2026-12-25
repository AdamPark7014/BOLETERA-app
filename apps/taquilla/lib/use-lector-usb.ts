'use client';

import { useEffect, useRef } from 'react';
import { esRafagaDeLector } from './codigo-escaneado';

/**
 * Lector de código USB (se presenta como teclado): teclea el código muy rápido y cierra con Enter. Cuando el foco
 * está en un campo, el campo y su formulario ya lo reciben; fuera de un campo, aquí se acumula la ráfaga para no
 * perder la lectura (antes, en Entregar, escanear sin el foco en el buscador no hacía nada).
 */
export function useLectorUsb(onCodigo: (codigo: string) => void, activo = true) {
  const cb = useRef(onCodigo);
  cb.current = onCodigo;
  useEffect(() => {
    if (!activo) return undefined;
    let buffer = '';
    let ultima = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const ahora = Date.now();
      if (!esRafagaDeLector(ultima, ahora)) buffer = '';
      ultima = ahora;
      if (e.key === 'Enter') {
        if (buffer.length >= 4) {
          e.preventDefault();
          cb.current(buffer);
        }
        buffer = '';
        return;
      }
      if (e.key.length === 1) buffer += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activo]);
}
