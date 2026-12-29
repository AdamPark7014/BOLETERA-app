'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Ico, type NombreIcono } from './iconos';
import { categoriaDe, hrefBuscar } from './nombres';
import { ListaSugerencias, useSugerencias } from './Sugerencias';

/** Cada opción de fecha ya trae sus días (los calcula el servidor, con la hora de México). */
export type OpcionFecha = { valor: string; texto: string; desde: string; hasta: string };

export function Buscador({
  ciudades,
  ciudad,
  fechas,
  categorias,
  atajos,
}: {
  ciudades: string[];
  ciudad: string | null;
  fechas: OpcionFecha[];
  categorias: string[];
  atajos: { id: string; texto: string; icono: NombreIcono; href: string }[];
}) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [verSugerencias, setVerSugerencias] = useState(false);
  const sugeridos = useSugerencias(q);
  const forma = useRef<HTMLFormElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fuera = (ev: MouseEvent) => {
      if (!forma.current?.contains(ev.target as Node)) setVerSugerencias(false);
    };
    const escape = (ev: KeyboardEvent) => ev.key === 'Escape' && setVerSugerencias(false);
    document.addEventListener('click', fuera);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', fuera);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    const fecha = fechas.find((f) => f.valor === datos.get('fecha'));
    router.push(
      hrefBuscar({
        q: q.trim(),
        city: String(datos.get('city') ?? ''),
        category: String(datos.get('category') ?? ''),
        from: fecha?.desde,
        to: fecha?.hasta,
      })
    );
  };

  const abierto = verSugerencias && sugeridos !== null;

  // El campo de la portada vive al pie de la foto: si abajo no caben las sugerencias, se abren hacia arriba.
  useEffect(() => {
    const caja = lista.current;
    const campo = caja?.parentElement;
    if (!abierto || !caja || !campo) return;
    const acomoda = () => {
      const r = campo.getBoundingClientRect();
      const abajo = (window.visualViewport?.height ?? window.innerHeight) - r.bottom;
      const arriba = r.top - (document.querySelector('.hdr')?.getBoundingClientRect().bottom ?? 0);
      const sube = abajo < 420 && arriba > abajo;
      caja.dataset.lado = sube ? 'arriba' : 'abajo';
      caja.style.maxHeight = `${Math.max(220, Math.min(640, (sube ? arriba : abajo) - 16))}px`;
    };
    acomoda();
    window.visualViewport?.addEventListener('resize', acomoda);
    return () => window.visualViewport?.removeEventListener('resize', acomoda);
  }, [abierto]);

  return (
    <section className="busca w" id="buscador" aria-label="Buscar eventos">
      <form
        ref={forma}
        role="search"
        aria-label="Encuentra tu evento"
        autoComplete="off"
        action="/buscar"
        onSubmit={buscar}
      >
        <div className="campo q">
          <Ico id="lupa" />
          <label>
            <small>Qué quieres ver</small>
            <input
              name="q"
              type="search"
              enterKeyHint="search"
              placeholder="Artista, evento o recinto"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setVerSugerencias(true);
              }}
              onFocus={() => setVerSugerencias(true)}
              aria-controls="sug"
            />
          </label>
          <div ref={lista} className={abierto ? 'sugerencias abierto' : 'sugerencias'} id="sug">
            {abierto ? <ListaSugerencias datos={sugeridos} /> : null}
          </div>
        </div>
        <div className="campo">
          <Ico id="pin" />
          <label>
            <small>Ciudad</small>
            <select name="city" defaultValue={ciudad && ciudades.includes(ciudad) ? ciudad : ''}>
              <option value="">Todo México</option>
              {ciudades.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <Ico id="abajo" />
        </div>
        <div className="campo">
          <Ico id="cal" />
          <label>
            <small>Fecha</small>
            <select name="fecha" defaultValue="">
              <option value="">Cualquiera</option>
              {fechas.map((f) => (
                <option key={f.valor} value={f.valor}>
                  {f.texto}
                </option>
              ))}
            </select>
          </label>
          <Ico id="abajo" />
        </div>
        <div className="campo">
          <Ico id="cuadros" />
          <label>
            <small>Categoría</small>
            <select name="category" defaultValue="">
              <option value="">Todas</option>
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {categoriaDe(c).nombre}
                </option>
              ))}
            </select>
          </label>
          <Ico id="abajo" />
        </div>
        <button className="btn btn-oro" type="submit">
          <Ico id="lupa" />
          <span className="busca-tx">Buscar</span>
        </button>
      </form>
      {/* Uno solo quedaba suelto bajo el buscador: es una fila de atajos, no un botón. */}
      {atajos.length > 1 ? (
        <div className="rapidas" data-scroll-x>
          {atajos.map((a) => (
            <a key={a.id} href={a.href}>
              <Ico id={a.icono} />
              {a.texto}
            </a>
          ))}
        </div>
      ) : null}
    </section>
  );
}
