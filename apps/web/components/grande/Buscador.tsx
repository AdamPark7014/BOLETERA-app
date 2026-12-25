'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { tarjetaDe, type EventoApi, type Tarjeta } from '@/lib/tienda/portada';
import { Foto } from './Foto';
import { Ico, type NombreIcono } from './iconos';
import { categoriaDe, hrefBuscar } from './nombres';
import { Nombre } from './comunes';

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
  const [sugerencias, setSugerencias] = useState<{ total: number; lista: Tarjeta[] } | null>(null);
  const forma = useRef<HTMLFormElement>(null);

  // Sugerencias mientras escribe; si el API no contesta, el botón «Buscar» sigue sirviendo.
  useEffect(() => {
    const texto = q.trim();
    if (texto.length < 2) return;
    let vigente = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await api<{ items: EventoApi[]; total: number }>(
          `/discovery/search?${new URLSearchParams({ q: texto, limit: '5' })}`
        );
        const ahora = new Date();
        if (vigente) {
          setSugerencias({ total: r.total, lista: r.items.map((e) => tarjetaDe(e, ahora)) });
        }
      } catch {
        if (vigente) setSugerencias(null);
      }
    }, 280);
    return () => {
      vigente = false;
      window.clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    const fuera = (ev: MouseEvent) => {
      if (!forma.current?.contains(ev.target as Node)) setSugerencias(null);
    };
    const escape = (ev: KeyboardEvent) => ev.key === 'Escape' && setSugerencias(null);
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

  const abierto = sugerencias !== null && q.trim().length >= 2;

  return (
    <section className="busca w" id="buscador" aria-label="Buscar eventos">
      <form ref={forma} role="search" autoComplete="off" action="/buscar" onSubmit={buscar}>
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
              onChange={(e) => setQ(e.target.value)}
              aria-controls="sug"
            />
          </label>
          <div className={abierto ? 'sugerencias abierto' : 'sugerencias'} id="sug">
            {abierto && sugerencias.lista.length ? (
              <>
                {sugerencias.lista.map((t) => (
                  <Link key={t.id} href={t.href} prefetch={false}>
                    <Foto foto={t.foto} titulo={t.titulo} hue={t.hue} sizes="50px" ancho={120} />
                    <span>
                      <b>
                        <Nombre titulo={t.titulo} />
                      </b>
                      <small>
                        {t.cuando} · {[t.recinto, t.ciudad].filter(Boolean).join(', ')}
                      </small>
                    </span>
                  </Link>
                ))}
                <p style={{ padding: '8px 10px', color: 'var(--tx2)', fontSize: '.86rem' }}>
                  {sugerencias.total} {sugerencias.total === 1 ? 'resultado' : 'resultados'}
                </p>
              </>
            ) : abierto ? (
              <p style={{ padding: 14 }}>
                No encontramos «{q.trim()}». Prueba con otra ciudad o fecha.
              </p>
            ) : null}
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
          Buscar
        </button>
      </form>
      {atajos.length ? (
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
