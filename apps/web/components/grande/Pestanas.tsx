'use client';

// Pestañas de las páginas de lista («Por mes», «¿Cuándo vas?»): el contenido llega ya pintado del servidor.

import { useState, type ReactNode } from 'react';

export function Pestanas({
  etiqueta,
  pestanas,
}: {
  etiqueta: string;
  pestanas: { clave: string; texto: string; contenido: ReactNode }[];
}) {
  const [clave, setClave] = useState('');
  const activa = pestanas.find((p) => p.clave === clave) ?? pestanas[0];
  if (!activa) return null;
  return (
    <>
      <div className="l-tabs" data-scroll-x role="group" aria-label={etiqueta}>
        {pestanas.map((p) => (
          <button
            key={p.clave}
            type="button"
            aria-pressed={p === activa}
            onClick={() => setClave(p.clave)}
          >
            {p.texto}
          </button>
        ))}
      </div>
      <div key={activa.clave}>{activa.contenido}</div>
    </>
  );
}
