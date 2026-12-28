import { Ico, type NombreIcono } from '../iconos';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

export type Hecho = { etiqueta: string; valor: string };

const ICONOS: Record<string, NombreIcono> = {
  Inicio: 'cal',
  Duración: 'reloj',
  Género: 'boleto',
  Clasificación: 'id',
  Edad: 'persona',
};

/** «Sobre el show»: la descripción del promotor y los datos que haya (duración, género, edad…). */
export function Show({ descripcion, hechos }: { descripcion: string; hechos: Hecho[] }) {
  return (
    <Bloque id="show" titulo="Sobre el show">
      {descripcion ? <p className={g.entradilla}>{descripcion}</p> : null}
      {/* Un solo dato no llena una tabla. */}
      {hechos.length > 1 ? (
        <dl className={g.hechos}>
          {hechos.map((h) => (
            <div key={h.etiqueta}>
              <Ico id={ICONOS[h.etiqueta] ?? 'boleto'} clase={g.hechoIco} />
              <dt>{h.etiqueta}</dt>
              <dd>{h.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Bloque>
  );
}
