import Link from 'next/link';
import type { EventoVista } from '@/lib/tienda/grande';
import { Carril, Insignia, Marco, Seccion, fechaCorta } from './comunes';
import { dinero } from '@/lib/inicio/fechas';
import s from './grande.module.scss';

/** Los más comprados de la semana (compras reales del API). No sale con pocos datos. */
export function Ranking({ lista }: { lista: EventoVista[] }) {
  return (
    <Seccion id="ranking" titulo="Lo más comprado esta semana">
      <Carril etiqueta="Ranking de la semana" className={s.ranking}>
        {lista.map((v, i) => (
          <li key={v.id}>
            <Link href={v.href} className={s.puesto}>
              <Marco
                foto={v.foto}
                hue={v.tono.h}
                sizes="(max-width: 760px) 62vw, 300px"
                legado={{ ancho: 600, alto: 750 }}
                className={s.puestoPic}
                sinFoto={<Insignia iso={v.fecha.iso} zona={v.fecha.zona} />}
              />
              <b className={s.numero} aria-label={`Lugar ${i + 1}`}>
                {i + 1}
              </b>
              <span className={s.puestoTx}>
                <b>{v.titulo}</b>
                <span>
                  {fechaCorta(v)} · {v.ciudad || v.recinto}
                  {v.precio !== null && !v.agotado ? ` · desde ${dinero(v.precio, v.moneda)}` : ''}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </Carril>
    </Seccion>
  );
}
