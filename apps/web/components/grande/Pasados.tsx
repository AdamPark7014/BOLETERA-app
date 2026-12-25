// El archivo de un artista o de un recinto (maqueta, «Eventos pasados»): ya terminaron y no se venden.

import type { Pasado } from '@/lib/tienda/paginas';
import { Nombre } from './comunes';

export function Pasados({ lista, deRecinto = false }: { lista: Pasado[]; deRecinto?: boolean }) {
  return (
    <ul className="l-pasados">
      {lista.map((e) => (
        <li key={e.id}>
          <span className="l-dia">
            <b>{e.dia}</b>
            <small>{e.mes}</small>
          </span>
          <div>
            {deRecinto ? (
              <>
                <h3>
                  <Nombre titulo={e.titulo} />
                </h3>
                <p>{e.anio}</p>
              </>
            ) : (
              <>
                <h3>{e.ciudad || e.recinto}</h3>
                <p>{[e.recinto, e.anio].filter(Boolean).join(' · ')}</p>
              </>
            )}
          </div>
          <span className="l-fin-txt">Finalizado</span>
        </li>
      ))}
    </ul>
  );
}
