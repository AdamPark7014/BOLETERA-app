import Link from 'next/link';
import type { EventDateOption } from '@/lib/event-dates';
import { partesFecha } from '@/lib/inicio/fechas';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

/** «Elige tu fecha»: las funciones del mismo evento; cada una abre su ficha, con su recinto y sus precios. */
export function Fechas({ dates, currentId }: { dates: EventDateOption[]; currentId: string }) {
  if (dates.length < 2) return null;
  const mismoLugar = new Set(dates.map((d) => `${d.venue.name}|${d.venue.city}`)).size === 1;
  return (
    <Bloque id="fechas" titulo="Elige tu fecha" sub="El plano y los precios son de cada función.">
      <ul className={g.fechas} data-scroll-x>
        {dates.map((d) => {
          // Cada fecha se lee en la hora de su recinto; «hora de Cancún» solo si no es Ciudad de México.
          const zona = zonaDelEvento({ timezone: d.timezone, venue: d.venue });
          const p = partesFecha(d.startsAt, zona);
          // La API de fechas solo dice si está agotada (y su marca): «Disponible» no se supone.
          const nota = d.soldOut ? 'Agotado' : d.mark;
          const hora = notaDeHora({ timezone: zona });
          const actual = d.id === currentId;
          return (
            <li key={d.id}>
              <Link
                href={`/events/${d.slug}`}
                className={g.fecha}
                aria-current={actual ? 'page' : undefined}
                data-agotada={d.soldOut ? '' : undefined}
              >
                <span className={g.fechaDia}>{p.diaSemLargo}</span>
                <b>{p.dia}</b>
                <span className={g.fechaMes}>{p.mesLargo}</span>
                <span className={g.fechaHora}>
                  {p.hora}
                  {hora ? ` · ${hora}` : ''}
                </span>
                {mismoLugar ? null : (
                  <span className={g.fechaLugar}>
                    {d.venue.name}, {d.venue.city}
                  </span>
                )}
                {nota ? <span className={g.fechaNota}>{nota}</span> : null}
                {actual ? <span className={g.fechaActual}>Estás viendo esta</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </Bloque>
  );
}
