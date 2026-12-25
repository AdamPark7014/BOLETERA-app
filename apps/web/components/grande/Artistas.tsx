import Link from 'next/link';
import type { Foto } from '@/lib/inicio/tipos';
import type { ArtistaPortada, Gira } from '@/lib/tienda/grande';
import { Carril, Marco, Seccion } from './comunes';
import s from './grande.module.scss';

const inicial = (n: string) => <span className={s.inicial}>{n.slice(0, 1).toUpperCase()}</span>;

export function Artistas({ lista }: { lista: (ArtistaPortada & { foto: Foto })[] }) {
  return (
    <Seccion
      id="artistas"
      titulo="Artistas en cartelera"
      ver={{ href: '/artistas', texto: 'Todos' }}
    >
      <Carril etiqueta="Artistas" className={s.artistas}>
        {lista.map((a) => (
          <li key={a.slug}>
            <Link href={`/artistas/${a.slug}`} className={s.artista}>
              <Marco
                foto={a.foto}
                hue={a.artwork?.eventHue ?? 38}
                variante="icon"
                sizes="160px"
                legado={{ ancho: 320, alto: 320 }}
                className={s.redonda}
                sinFoto={inicial(a.name)}
              />
              <b>{a.name}</b>
              <span>
                {a.upcomingCount} {a.upcomingCount === 1 ? 'fecha' : 'fechas'}
              </span>
            </Link>
          </li>
        ))}
      </Carril>
    </Seccion>
  );
}

export function Giras({ lista }: { lista: Gira[] }) {
  return (
    <Seccion id="giras" titulo="Con varias fechas">
      <ul className={s.giras}>
        {lista.map((g) => (
          <li key={g.clave}>
            <Link href={g.href} className={s.gira}>
              <Marco
                foto={g.foto}
                hue={38}
                variante="icon"
                sizes="72px"
                legado={{ ancho: 144, alto: 144 }}
                className={s.mini}
                sinFoto={inicial(g.nombre)}
              />
              <span className={s.filaTx}>
                <b>{g.nombre}</b>
                <span>
                  {g.fechas} fechas
                  {g.ciudades.length ? ` · ${g.ciudades.slice(0, 4).join(' · ')}` : ''}
                </span>
              </span>
              <span className={s.flecha} aria-hidden="true">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}
