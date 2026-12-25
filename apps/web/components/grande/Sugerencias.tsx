'use client';

// Sugerencias mientras se escribe: artistas, eventos, recintos y ciudades, con su foto y su próxima fecha. Las usan
// el buscador de la portada y el del encabezado.

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API_BASE } from '@/lib/api';
import {
  fotoDeArtista,
  imagenRecinto,
  tarjetaDe,
  type EventoApi,
  type Tarjeta,
} from '@/lib/tienda/portada';
import { Nombre } from './comunes';
import { Fija, Foto } from './Foto';
import { claveCiudad, FOTO_CIUDAD } from './fotos';
import { Ico } from './iconos';
import { hrefBuscar } from './nombres';

type Nombrados = {
  artists?: { name: string; slug: string; image?: string | null; genre?: string | null }[];
  venues?: { slug: string; title: string; subtitle?: string | null }[];
};

type Encontrados = { items: EventoApi[]; total: number };

export type Sugeridos = {
  texto: string;
  total: number;
  artistas: {
    slug: string;
    nombre: string;
    linea: string;
    foto: ReturnType<typeof fotoDeArtista>;
  }[];
  eventos: Tarjeta[];
  recintos: { slug: string; nombre: string; linea: string; imagen: string | null }[];
  ciudades: { nombre: string; linea: string }[];
};

function armar(
  texto: string,
  busqueda: Encontrados | null,
  nombrados: Nombrados | null
): Sugeridos {
  const ahora = new Date();
  const crudos = busqueda?.items ?? [];
  const tarjetas = crudos.map((e) => tarjetaDe(e, ahora));
  // Una fila por evento: las fechas de una misma gira no se repiten.
  const unicos = tarjetas.filter((t, i) => tarjetas.findIndex((o) => o.titulo === t.titulo) === i);

  const artistas = (nombrados?.artists ?? []).slice(0, 2).map((a) => {
    const suya = tarjetas.find((t) => claveCiudad(t.titulo).includes(claveCiudad(a.name)));
    return {
      slug: a.slug,
      nombre: a.name,
      linea: suya ? `Próxima: ${suya.cuando} · ${suya.ciudad}` : a.genre || 'Artista',
      foto: fotoDeArtista({ image: a.image }),
    };
  });

  const porNombre = (nombrados?.venues ?? []).map((v) => ({
    slug: v.slug,
    nombre: v.title,
    ciudad: v.subtitle ?? '',
  }));
  const deEventos = crudos.flatMap((e) =>
    e.venue?.slug ? [{ slug: e.venue.slug, nombre: e.venue.name, ciudad: e.venue.city }] : []
  );
  const recintos = [...porNombre, ...deEventos]
    .filter((v, i, l) => l.findIndex((o) => o.slug === v.slug) === i)
    .slice(0, 2)
    .map((v) => {
      const ahi = tarjetas.find((t) => t.recinto === v.nombre);
      return {
        slug: v.slug,
        nombre: v.nombre,
        linea: ahi ? `${v.ciudad} · próxima ${ahi.cuando}` : v.ciudad,
        imagen: imagenRecinto({ slug: v.slug, name: v.nombre })?.imagen ?? null,
      };
    });

  const porCiudad = new Map<string, Tarjeta[]>();
  for (const t of tarjetas) {
    if (t.ciudad) porCiudad.set(t.ciudad, [...(porCiudad.get(t.ciudad) ?? []), t]);
  }
  const ciudades = [...porCiudad]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 2)
    .map(([nombre, suyas]) => ({
      nombre,
      linea: `${suyas.length} ${suyas.length === 1 ? 'fecha' : 'fechas'} · próxima ${suyas[0]!.cuando}`,
    }));

  return {
    texto,
    total: busqueda?.total ?? 0,
    artistas,
    eventos: unicos.slice(0, 3),
    recintos,
    ciudades,
  };
}

/**
 * Petición simple (sin encabezados propios), como el plano del recinto: el catálogo es público, así no depende del
 * permiso de CORS, y la tienda se reconoce por el dominio desde el que se pide.
 */
async function leer<T>(ruta: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${ruta}`);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Si el API no contesta, no hay sugerencias y «Buscar» sigue sirviendo. */
export function useSugerencias(q: string): Sugeridos | null {
  const [datos, setDatos] = useState<Sugeridos | null>(null);
  const texto = q.trim();
  useEffect(() => {
    if (texto.length < 2) return;
    let vigente = true;
    const t = window.setTimeout(async () => {
      const [busqueda, nombrados] = await Promise.all([
        leer<Encontrados>(`/discovery/search?${new URLSearchParams({ q: texto, limit: '24' })}`),
        leer<Nombrados>(`/smart-search/suggest?${new URLSearchParams({ q: texto, limit: '6' })}`),
      ]);
      if (vigente) setDatos(busqueda || nombrados ? armar(texto, busqueda, nombrados) : null);
    }, 180);
    return () => {
      vigente = false;
      window.clearTimeout(t);
    };
  }, [texto]);
  return texto.length < 2 ? null : datos;
}

export function ListaSugerencias({ datos, alElegir }: { datos: Sugeridos; alElegir?: () => void }) {
  const { artistas, eventos, recintos, ciudades, total, texto } = datos;
  if (!artistas.length && !eventos.length && !recintos.length && !ciudades.length) {
    return <p style={{ padding: 14 }}>No encontramos «{texto}». Prueba con otra ciudad o fecha.</p>;
  }
  return (
    <>
      {artistas.length ? <h5>Artistas</h5> : null}
      {artistas.map((a) => (
        <Link key={a.slug} href={`/artistas/${a.slug}`} prefetch={false} onClick={alElegir}>
          <Foto foto={a.foto} titulo={a.nombre} sizes="50px" ancho={120} />
          <span>
            <b>{a.nombre}</b>
            <small>{a.linea}</small>
          </span>
        </Link>
      ))}
      {eventos.length ? <h5>Eventos</h5> : null}
      {eventos.map((t) => (
        <Link key={t.id} href={t.href} prefetch={false} onClick={alElegir}>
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
      {recintos.length ? <h5>Recintos</h5> : null}
      {recintos.map((r) => (
        <Link key={r.slug} href={`/venues/${r.slug}`} prefetch={false} onClick={alElegir}>
          {r.imagen ? (
            <span className="foto">
              {/* eslint-disable-next-line @next/next/no-img-element -- captura en webp ya a su medida */}
              <img src={r.imagen} alt="" width={96} height={60} loading="lazy" decoding="async" />
            </span>
          ) : (
            <span className="foto sin">
              <Ico id="cubo" />
            </span>
          )}
          <span>
            <b>{r.nombre}</b>
            <small>{r.linea}</small>
          </span>
        </Link>
      ))}
      {ciudades.length ? <h5>Ciudades</h5> : null}
      {ciudades.map((c) => (
        <Link
          key={c.nombre}
          href={hrefBuscar({ q: texto, city: c.nombre })}
          prefetch={false}
          onClick={alElegir}
        >
          {FOTO_CIUDAD[claveCiudad(c.nombre)] ? (
            <Fija foto={FOTO_CIUDAD[claveCiudad(c.nombre)]!} sizes="50px" />
          ) : (
            <span className="foto sin">
              <Ico id="pin" />
            </span>
          )}
          <span>
            <b>{c.nombre}</b>
            <small>{c.linea}</small>
          </span>
        </Link>
      ))}
      {total ? (
        <Link className="todo" href={hrefBuscar({ q: texto })} prefetch={false} onClick={alElegir}>
          Ver {total === 1 ? 'el resultado' : `los ${total} resultados`}
        </Link>
      ) : null}
    </>
  );
}
