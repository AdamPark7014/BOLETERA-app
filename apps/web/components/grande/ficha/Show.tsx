import { Bloque } from './Bloque';
import g from './ficha-grande.module.scss';

export type Hecho = { etiqueta: string; valor: string };

/** «Sobre el show»: la descripción del promotor y los datos que haya (duración, puertas, edad…). */
export function Show({ descripcion, hechos }: { descripcion: string; hechos: Hecho[] }) {
  return (
    <Bloque id="show" titulo="Sobre el show">
      {descripcion ? <p className={g.entradilla}>{descripcion}</p> : null}
      {/* Solo la hora de inicio ya está en la portada: la tabla sale cuando dice algo más. */}
      {hechos.length > 1 ? (
        <dl className={g.hechos}>
          {hechos.map((h) => (
            <div key={h.etiqueta}>
              <dt>{h.etiqueta}</dt>
              <dd>{h.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Bloque>
  );
}
