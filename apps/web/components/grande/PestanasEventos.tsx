'use client';

// «Próximos eventos» del recinto: pestañas por categoría y filas, de seis en seis (maqueta recinto.html).

import { useState } from 'react';
import type { Tarjeta } from '@/lib/tienda/portada';
import { Filas } from './ListaEventos';
import { categoriaDe, enOrdenDeMenu } from './nombres';

export function PestanasEventos({ eventos }: { eventos: Tarjeta[] }) {
  const [clave, setClave] = useState('');
  const [tope, setTope] = useState(6);
  const categorias = enOrdenDeMenu(
    [...new Set(eventos.map((e) => e.clave))].map((c) => ({ clave: c }))
  );
  const todos = eventos.filter((e) => !clave || e.clave === clave);
  const elegir = (c: string) => {
    setClave(c);
    setTope(6);
  };

  return (
    <>
      {categorias.length > 1 ? (
        <div className="l-tabs" data-scroll-x role="group" aria-label="Categoría">
          <button type="button" aria-pressed={clave === ''} onClick={() => elegir('')}>
            Todos
          </button>
          {categorias.map((c) => (
            <button
              key={c.clave}
              type="button"
              aria-pressed={clave === c.clave}
              onClick={() => elegir(c.clave)}
            >
              {categoriaDe(c.clave).nombre}
            </button>
          ))}
        </div>
      ) : null}
      <Filas eventos={todos.slice(0, tope)} dos />
      {todos.length > tope ? (
        <p className="l-mas">
          <button type="button" className="ver" onClick={() => setTope((t) => t + 6)}>
            Ver más
          </button>
        </p>
      ) : null}
    </>
  );
}
