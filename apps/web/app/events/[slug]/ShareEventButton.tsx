'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * «Compartir»: en el celular abre la hoja de compartir del sistema (WhatsApp, Instagram…);
 * en escritorio copia el enlace. Comparte la ficha sin parámetros (zona, afiliado) para que
 * quien lo reciba vea el evento limpio.
 */
export function ShareEventButton({
  title,
  text,
  className,
  icono,
}: {
  title: string;
  text: string;
  className?: string;
  /** Icono a la izquierda del texto (mismo tamaño que los otros enlaces de la portada). */
  icono?: ReactNode;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );

  function flash(message: string) {
    setNotice(message);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(null), 2500);
  }

  async function share() {
    const url = `${window.location.origin}${window.location.pathname}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (error) {
        // Cerrar la hoja de compartir no es un error.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash('Enlace copiado');
    } catch {
      flash('No se pudo copiar; copia la dirección del navegador');
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => void share()}>
        {icono}
        {notice === 'Enlace copiado' ? 'Enlace copiado' : 'Compartir'}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {notice ?? ''}
      </span>
      {notice && notice !== 'Enlace copiado' ? <span role="alert">{notice}</span> : null}
    </>
  );
}
