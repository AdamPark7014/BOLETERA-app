'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CUANDO, busquedaHref, type Cuando } from '@/lib/tienda/grande';
import tienda from '@/components/tienda/tienda6.module.scss';
import s from './grande.module.scss';

export type Atajo = { href: string; texto: string };

/** Buscador de la portada (qué, ciudad, cuándo y categoría) y atajos a lo que de verdad hay. */
export function BuscadorPortada({
  ciudades,
  categorias,
  ciudad: ciudadInicial,
  atajos,
}: {
  ciudades: string[];
  categorias: { clave: string; etiqueta: string }[];
  ciudad: string | null;
  atajos: Atajo[];
}) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [ciudad, setCiudad] = useState(ciudadInicial ?? '');
  const [cuando, setCuando] = useState<Cuando>('');
  const [categoria, setCategoria] = useState('');

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    router.push(busquedaHref({ q, ciudad, cuando, categoria }));
  };

  return (
    <div className={`${tienda.w} ${s.buscadorZona}`}>
      <form className={s.buscador} aria-label="Buscar eventos" onSubmit={buscar}>
        <label className={`${s.campo} ${s.campoQue}`}>
          <span>Qué quieres ver</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Artista, evento o recinto"
            autoComplete="off"
          />
        </label>
        <label className={s.campo}>
          <span>Ciudad</span>
          <select value={ciudad} onChange={(e) => setCiudad(e.target.value)}>
            <option value="">Todas</option>
            {ciudades.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={s.campo}>
          <span>Cuándo</span>
          <select value={cuando} onChange={(e) => setCuando(e.target.value as Cuando)}>
            {CUANDO.map((c) => (
              <option key={c.clave} value={c.clave}>
                {c.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className={s.campo}>
          <span>Categoría</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((c) => (
              <option key={c.clave} value={c.clave}>
                {c.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={`${tienda.btn} ${tienda.oro} ${s.botonBuscar}`}>
          Buscar
        </button>
      </form>
      {atajos.length ? (
        <ul className={s.atajos} aria-label="Atajos" data-scroll-x>
          {atajos.map((a) => (
            <li key={a.href}>
              <Link href={a.href} className={s.chip}>
                {a.texto}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
