import Link from 'next/link';
import { numero, partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import type { ParadaGira } from '@/lib/tienda/ficha-grande';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

/** Las otras paradas del artista: otras ciudades u otras temporadas. Sin paradas, no hay sección. */
export function Gira({ artista, paradas }: { artista: string; paradas: ParadaGira[] }) {
  if (paradas.length === 0) return null;
  return (
    <Bloque id="gira" titulo="Más fechas" sub={`Otras presentaciones de ${artista}.`}>
      <ul className={g.paradas}>
        {paradas.map((p) => {
          const d = partesFecha(p.iso, p.zona);
          return (
            <li key={p.clave}>
              <Link href={p.href} className={g.parada}>
                <span className={g.paradaDia} aria-hidden="true">
                  <b>{d.dia}</b>
                  <span>{d.mes}</span>
                </span>
                <span className={g.paradaTx}>
                  <b>{p.ciudad || p.recinto}</b>
                  <span>
                    <span className={g.soloLector}>
                      {d.diaSem} {d.dia} {d.mes}.{' '}
                    </span>
                    {p.recinto}
                    {p.fechas > 1 ? ` · ${numero(p.fechas)} funciones` : ''}
                  </span>
                </span>
                <span className={g.paradaPrecio}>
                  {p.agotada ? (
                    'Agotado'
                  ) : p.precio !== null ? (
                    <>
                      Desde <b>{precioCorto(p.precio, p.moneda)}</b>
                    </>
                  ) : (
                    'Ver'
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Bloque>
  );
}
