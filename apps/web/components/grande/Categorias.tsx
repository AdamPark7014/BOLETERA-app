import Link from 'next/link';
import { numero } from '@/lib/inicio/fechas';
import { ETIQUETA_CATEGORIA } from '@/lib/inicio/textos';
import type { Faceta } from '@/lib/inicio/tipos';
import { Creditos, ImagenFija, Seccion, rejilla } from './comunes';
import { FOTO_CATEGORIA } from './fotos';
import s from './grande.module.scss';

/** Mosaico de categorías con cuántos eventos hay (conteos del API). Con una sola categoría no hay nada que explorar. */
export function Categorias({ facetas, conteos }: { facetas: Faceta; conteos: boolean }) {
  const lista = facetas.categories.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  if (lista.length < 2) return null;
  return (
    <Seccion id="categorias" titulo="Explora por categoría">
      <ul className={s.mosaico} aria-label="Categorías" {...rejilla(lista.length)}>
        {lista.map((c) => {
          const f = FOTO_CATEGORIA[c.key];
          return (
            <li key={c.key}>
              <Link href={`/categoria/${encodeURIComponent(c.key)}`} className={s.tesela}>
                {f ? <ImagenFija f={f} sizes="(max-width: 760px) 70vw, 420px" /> : null}
                <span className={s.teselaTx}>
                  <b>{ETIQUETA_CATEGORIA[c.key] ?? ETIQUETA_CATEGORIA.OTHER}</b>
                  {conteos ? (
                    <span>
                      {numero(c.count)} {c.count === 1 ? 'evento' : 'eventos'}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Creditos
        fotos={lista.flatMap((c) => {
          const f = FOTO_CATEGORIA[c.key];
          return f ? [{ de: ETIQUETA_CATEGORIA[c.key] ?? c.key, f }] : [];
        })}
      />
    </Seccion>
  );
}
