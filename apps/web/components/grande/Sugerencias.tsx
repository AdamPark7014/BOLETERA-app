'use client';

// Sugerencias mientras se escribe: artistas, eventos, recintos y ciudades, con su foto y su próxima fecha. Las usan
// el buscador de la portada y el del encabezado. Qué sale y en qué orden: `lib/tienda/sugerencias.ts`.

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE } from '@/lib/api';
import {
  armarSugerencias,
  soloLaUltima,
  type Encontrados,
  type Nombrados,
  type Respuesta,
  type Sugeridos,
} from '@/lib/tienda/sugerencias';
import { lugarDe } from '@/lib/tienda/portada';
import { Nombre } from './comunes';
import { Fija, Foto } from './Foto';
import { claveCiudad, FOTO_CIUDAD } from './fotos';
import { Ico } from './iconos';
import { hrefBuscar } from './nombres';

export type { Sugeridos };

/**
 * Petición simple (sin encabezados propios), como el plano del recinto: el catálogo es público, así no depende del
 * permiso de CORS, y la tienda se reconoce por el dominio desde el que se pide.
 */
async function leer<T>(ruta: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${ruta}`, { signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function consultar(texto: string, signal: AbortSignal) {
  const [busqueda, nombrados] = await Promise.all([
    leer<Encontrados>(
      `/discovery/search?${new URLSearchParams({ q: texto, limit: '48' })}`,
      signal
    ),
    leer<Nombrados>(
      `/smart-search/suggest?${new URLSearchParams({ q: texto, limit: '6' })}`,
      signal
    ),
  ]);
  return { busqueda, nombrados };
}

/** Si el API no contesta, no hay sugerencias y «Buscar» sigue sirviendo. */
export function useSugerencias(q: string): Sugeridos | null {
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null);
  const pedir = useRef<((texto: string) => Promise<void>) | null>(null);
  const texto = q.trim();
  useEffect(() => {
    if (texto.length < 2) return;
    pedir.current ??= soloLaUltima(consultar, (t, r) =>
      setRespuesta(r.busqueda || r.nombrados ? { texto: t, ...r } : null)
    );
    const espera = window.setTimeout(() => void pedir.current!(texto), 100);
    return () => window.clearTimeout(espera);
  }, [texto]);
  return useMemo(
    () => (texto.length < 2 || !respuesta ? null : armarSugerencias(texto, respuesta, new Date())),
    [texto, respuesta]
  );
}

export function ListaSugerencias({ datos, alElegir }: { datos: Sugeridos; alElegir?: () => void }) {
  const { artistas, eventos, recintos, ciudades, total, texto, buscando } = datos;
  if (!artistas.length && !eventos.length && !recintos.length && !ciudades.length) {
    return (
      <p style={{ padding: 14 }} role="status">
        {buscando
          ? `Buscando «${texto}»…`
          : `No encontramos «${texto}». Prueba con otra ciudad o fecha.`}
      </p>
    );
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
              {t.cuando} · {lugarDe(t)}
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
