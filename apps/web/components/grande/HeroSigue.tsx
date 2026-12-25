import Link from 'next/link';
import { partesFecha } from '@/lib/inicio/fechas';
import type { EventoVista } from '@/lib/tienda/grande';
import { Insignia, Marco } from './comunes';
import s from './grande.module.scss';

/** Lo que sigue en cartelera, dentro de la portada: a un lado en pantallas anchas, carril en el teléfono. */
export function HeroSigue({ lista }: { lista: EventoVista[] }) {
  if (lista.length === 0) return null;
  return (
    <ul className={s.sigue} aria-label="También en cartelera" data-scroll-x>
      {lista.map((v) => {
        const p = partesFecha(v.fecha.iso, v.fecha.zona);
        return (
          <li key={v.id}>
            <Link href={v.href} className={s.sigueItem}>
              <Marco
                foto={v.foto}
                hue={v.tono.h}
                variante="icon"
                sizes="76px"
                legado={{ ancho: 152, alto: 120 }}
                className={s.sigueFoto}
                sinFoto={<Insignia iso={v.fecha.iso} zona={v.fecha.zona} />}
              />
              <span>
                <b>{v.titulo}</b>
                <span>
                  {p.dia} {p.mes} · {v.ciudad || v.recinto}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
