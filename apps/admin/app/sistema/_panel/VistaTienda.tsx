'use client';

import { useEffect } from 'react';
import { Glifo } from '@boletera/ui/src/sistema';

/**
 * La página del evento en la tienda, dentro del panel (regla de Adam: nada abre otra ventana ni otra app). La tienda
 * no puede prohibir que el panel la incruste (`frame-ancestors`), o esto saldría en blanco.
 */
export function VistaTienda({
  url,
  titulo,
  onCerrar,
}: {
  url: string;
  titulo: string;
  onCerrar: () => void;
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  return (
    <div className="velo" onClick={onCerrar}>
      <section
        className="card vista-tienda"
        role="dialog"
        aria-modal="true"
        aria-label={`${titulo} en la tienda`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="enc">
          <h2>En la tienda</h2>
          <button type="button" className="circ" aria-label="Cerrar" onClick={onCerrar} autoFocus>
            <Glifo nombre="x" peso="bold" tam={20} />
          </button>
        </div>
        <iframe src={url} title={`${titulo} en la tienda`} />
      </section>
    </div>
  );
}
