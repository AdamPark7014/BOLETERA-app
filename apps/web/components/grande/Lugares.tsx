import Link from 'next/link';
import { renderRecinto } from '@/components/tienda/recintos';
import { numero } from '@/lib/inicio/fechas';
import type { Foto } from '@/lib/inicio/tipos';
import type { CiudadPortada, RecintoPortada } from '@/lib/tienda/grande';
import { Carril, Creditos, ImagenFija, Marco, Seccion, rejilla } from './comunes';
import { FOTO_CIUDAD, claveCiudad } from './fotos';
import s from './grande.module.scss';

const eventos = (n: number) => `${numero(n)} ${n === 1 ? 'evento' : 'eventos'}`;

/** Por ciudad, con los conteos del API. Sin foto propia de la ciudad, la tarjeta va con el color de la marca. */
export function Ciudades({ lista, conteos }: { lista: CiudadPortada[]; conteos: boolean }) {
  const visibles = lista.slice(0, 10);
  return (
    <Seccion
      id="ciudades"
      titulo="Por ciudad"
      ver={{ href: '/ciudades', texto: 'Todas las ciudades' }}
    >
      <ul className={s.ciudades} aria-label="Ciudades" {...rejilla(visibles.length)}>
        {visibles.map((c) => {
          const f = FOTO_CIUDAD[claveCiudad(c.nombre)];
          return (
            <li key={c.nombre}>
              <Link href={c.href} className={s.tesela}>
                {f ? <ImagenFija f={f} sizes="(max-width: 760px) 50vw, 340px" /> : null}
                <span className={s.teselaTx}>
                  <b>{c.nombre}</b>
                  {conteos ? <span>{eventos(c.cuenta)}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Creditos
        fotos={visibles.flatMap((c) => {
          const f = FOTO_CIUDAD[claveCiudad(c.nombre)];
          return f ? [{ de: c.nombre, f }] : [];
        })}
      />
    </Seccion>
  );
}

/** La imagen del recinto: su vista 3D renderizada o la foto que tenga. Nunca un dibujo. */
export function fotoRecinto(r: RecintoPortada): Foto {
  // La vista 3D atada a un artista solo vale en su evento: aquí solo las del recinto.
  const render = renderRecinto(r.name, '');
  if (render) return { tipo: 'legado', src: render.ancha };
  return r.image ? { tipo: 'legado', src: r.image } : { tipo: 'ninguna' };
}

/**
 * Recintos con eventos. Con foto van en cuadrícula; si la mayoría no tiene, en filas: un muro de iniciales no dice nada.
 */
export function Recintos({ lista }: { lista: (RecintoPortada & { foto: Foto })[] }) {
  const enCuadricula = lista.filter((r) => r.foto.tipo !== 'ninguna').length * 2 >= lista.length;
  const donde = (r: RecintoPortada) =>
    [r.city, eventos(r.eventCount ?? 0)].filter(Boolean).join(' · ');

  return (
    <Seccion
      id="recintos"
      titulo="Recintos"
      ver={{ href: '/venues', texto: 'Ver todos los recintos' }}
    >
      {enCuadricula ? (
        <Carril etiqueta="Recintos" className={s.recintos}>
          {lista.map((r) => (
            <li key={r.id}>
              <Link href={`/venues/${r.slug}`} className={s.tarjeta}>
                <Marco
                  foto={r.foto}
                  hue={38}
                  sizes="(max-width: 760px) 75vw, 360px"
                  legado={{ ancho: 720, alto: 450 }}
                  className={s.ancha}
                  sinFoto={<span className={s.inicial}>{r.name.slice(0, 1)}</span>}
                />
                <span className={s.tx}>
                  <b>{r.name}</b>
                  <span>{donde(r)}</span>
                </span>
              </Link>
            </li>
          ))}
        </Carril>
      ) : (
        <ul className={s.giras}>
          {lista.map((r) => (
            <li key={r.id}>
              <Link href={`/venues/${r.slug}`} className={s.gira}>
                <span className={`${s.marco} ${s.mini}`} aria-hidden="true">
                  <span className={s.cartelSin}>
                    <span className={s.inicial}>{r.name.slice(0, 1)}</span>
                  </span>
                </span>
                <span className={s.filaTx}>
                  <b>{r.name}</b>
                  <span>{donde(r)}</span>
                </span>
                <span className={s.flecha} aria-hidden="true">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Seccion>
  );
}
