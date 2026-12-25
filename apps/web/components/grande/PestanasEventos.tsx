'use client';

// «Próximos eventos» del recinto: pestañas por categoría y filas, de seis en seis (maqueta recinto.html).

import Link from 'next/link';
import { useState } from 'react';
import { dinero } from '@/lib/inicio/fechas';
import type { Tarjeta } from '@/lib/tienda/portada';
import { Foto } from './Foto';
import { Ico } from './iconos';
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
        <div className="l-tabs" role="group" aria-label="Categoría">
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
      <ul className="l-filas dos">
        {todos.slice(0, tope).map((e) => (
          <li key={e.id}>
            <Link className="l-fila" href={e.href} prefetch={false}>
              <div className="l-mini">
                <Foto foto={e.foto} titulo={e.titulo} hue={e.hue} sizes="140px" ancho={300} />
              </div>
              <div className="l-info">
                <h3>{e.titulo}</h3>
                <p>
                  {e.fechas > 1 ? e.cuando : `${e.cuando} · ${e.hora} h`}{' '}
                  {e.agotado ? <span className="etq etq-rojo">Agotado</span> : null}
                  {!e.agotado && e.preventa ? <span className="etq etq-oro">Preventa</span> : null}
                  {e.muestra ? <span className="ejemplo">Ejemplo</span> : null}
                </p>
              </div>
              <div className="l-fin">
                {e.precio !== null && !e.agotado ? (
                  <span className="l-precio">
                    desde <b>{dinero(e.precio, e.moneda)}</b>
                  </span>
                ) : null}
                <Ico id="flecha" />
              </div>
            </Link>
          </li>
        ))}
      </ul>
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
