'use client';

import { useEffect } from 'react';

/**
 * Manda al servidor los errores del navegador (y si Safari le quita la GPU al 3D) para poder ver qué pasó en un
 * iPhone sin consola. Máximo 5 avisos por página; sin datos personales (el servidor además los limpia).
 */
export function RegistroErrores() {
  useEffect(() => {
    let enviados = 0;
    const enviar = (tipo: string, mensaje: string, archivo?: string, linea?: number) => {
      if (enviados >= 5) return;
      enviados += 1;
      const datos = JSON.stringify({
        tipo,
        mensaje,
        archivo,
        linea,
        ruta: location.pathname,
        pantalla: `${innerWidth}x${innerHeight}`,
      });
      try {
        if (
          !navigator.sendBeacon?.(
            '/api/errores-cliente',
            new Blob([datos], { type: 'application/json' })
          )
        ) {
          void fetch('/api/errores-cliente', { method: 'POST', body: datos, keepalive: true });
        }
      } catch {
        // El registro nunca rompe la página.
      }
    };
    const alError = (e: ErrorEvent) => enviar('error', e.message, e.filename, e.lineno);
    const alRechazo = (e: PromiseRejectionEvent) =>
      enviar('promesa', e.reason instanceof Error ? e.reason.message : String(e.reason));
    const alPerderGpu = () => enviar('gpu', 'webglcontextlost');
    window.addEventListener('error', alError);
    window.addEventListener('unhandledrejection', alRechazo);
    document.addEventListener('webglcontextlost', alPerderGpu, true);
    return () => {
      window.removeEventListener('error', alError);
      window.removeEventListener('unhandledrejection', alRechazo);
      document.removeEventListener('webglcontextlost', alPerderGpu, true);
    };
  }, []);
  return null;
}
