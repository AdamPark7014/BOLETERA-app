import type { EventoVista, Ultimo } from '@/lib/tienda/grande';
import { Carril, Seccion, Tarjeta } from './comunes';
import s from './grande.module.scss';

/** Carril de carteles (teatro) o de tarjetas anchas (familia). */
export function Coleccion({
  id,
  titulo,
  sub,
  href,
  lista,
  forma = 'cartel',
}: {
  id: string;
  titulo: string;
  sub?: string;
  href: string;
  lista: EventoVista[];
  forma?: 'cartel' | 'ancha';
}) {
  return (
    <Seccion id={id} titulo={titulo} sub={sub} ver={{ href, texto: 'Ver todos' }}>
      <Carril etiqueta={titulo} className={forma === 'ancha' ? s.anchas : s.carteles}>
        {lista.map((v) => (
          <li key={v.id}>
            <Tarjeta
              v={v}
              forma={forma}
              variante={forma === 'ancha' ? 'web' : 'poster'}
              sizes={
                forma === 'ancha'
                  ? '(max-width: 760px) 80vw, 420px'
                  : '(max-width: 760px) 55vw, 260px'
              }
            />
          </li>
        ))}
      </Carril>
    </Seccion>
  );
}

/** Solo lo que de verdad casi se agota (lugares que quedan según el API). */
export function UltimosLugares({ lista }: { lista: Ultimo[] }) {
  return (
    <Seccion id="ultimos" titulo="Últimos lugares">
      <Carril etiqueta="Últimos lugares" className={s.carteles}>
        {lista.map((v) => (
          <li key={v.id}>
            <Tarjeta v={v} nota={v.restante === 1 ? 'Queda 1' : `Quedan ${v.restante}`} />
          </li>
        ))}
      </Carril>
    </Seccion>
  );
}
