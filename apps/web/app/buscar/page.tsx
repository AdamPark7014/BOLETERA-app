'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Cartel } from '@/components/inicio/Cartel';
import { Icono } from '@/components/inicio/Icono';
import type { NombreGlifo } from '@/components/inicio/glifos';
import { onePerEvent } from '@/lib/event-dates';
import { cartelDe } from '@/lib/inicio/datos';
import { sinImagenesSeguidas } from '@/lib/inicio/variedad';
import type { EventoInicio } from '@/lib/inicio/tipos';
import { CajaBuscar, EJEMPLOS } from './CajaBuscar';
import { FilaResultado } from './FilaResultado';
import styles from './buscar.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Hit = EventoInicio & { score?: number; available?: boolean };

const CATEGORIAS_SALIDA = [
  { href: '/categoria/MUSIC', etiqueta: 'Conciertos', icono: 'music-notes' },
  { href: '/categoria/SPORTS', etiqueta: 'Deportes', icono: 'soccer-ball' },
  { href: '/categoria/THEATER', etiqueta: 'Teatro', icono: 'mask-happy' },
  { href: '/categoria/FESTIVAL', etiqueta: 'Festivales', icono: 'tent' },
] as const satisfies readonly { href: string; etiqueta: string; icono: NombreGlifo }[];

const EXPLORAR: { href: string; etiqueta: string; icono: NombreGlifo }[] = [
  { href: '/venues', etiqueta: 'Recintos', icono: 'house' },
  { href: '/artistas', etiqueta: 'Artistas', icono: 'microphone-stage' },
  { href: '/ciudades', etiqueta: 'Ciudades', icono: 'map-pin-area' },
  { href: '/puntos-de-venta', etiqueta: 'Puntos de venta', icono: 'storefront' },
  { href: '/resale', etiqueta: 'Reventa oficial', icono: 'swap' },
  { href: '/ayuda', etiqueta: 'Ayuda', icono: 'lifebuoy' },
];

const VISTOS = 'bt-viewed-events';

function aHit(h: Hit & { startsAt: string | Date }): Hit {
  return {
    ...h,
    startsAt: typeof h.startsAt === 'string' ? h.startsAt : new Date(h.startsAt).toISOString(),
  };
}

/** El teléfono (≤ 720 px): ahí los resultados van en lista vertical y solo «Recomendado» corre de lado. */
function useMovil(): boolean {
  const [movil, setMovil] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 720px)');
    const ver = () => setMovil(q.matches);
    ver();
    q.addEventListener('change', ver);
    return () => q.removeEventListener('change', ver);
  }, []);
  return movil;
}

function BuscarInner() {
  const params = useSearchParams();
  const qInicial = params.get('q') ?? '';
  const ciudadInicial = params.get('city') ?? '';
  const [q, setQ] = useState(qInicial);
  const [city, setCity] = useState(ciudadInicial);
  const [cities, setCities] = useState<string[]>([]);
  const [chips, setChips] = useState<string[]>([]);
  const [results, setResults] = useState<Hit[]>([]);
  const [alternatives, setAlternatives] = useState<Hit[]>([]);
  const [recomendados, setRecomendados] = useState<Hit[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'empty' | 'error' | 'ready'>(
    qInicial.trim().length >= 2 ? 'loading' : 'idle'
  );
  const [tooShort, setTooShort] = useState(false);
  const ahora = useMemo(() => new Date(), []);

  useEffect(() => {
    fetch(`${API}/discovery/facets`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { cities?: { name: string }[] } | null) => {
        if (data?.cities) setCities(data.cities.map((c) => c.name));
      })
      .catch(() => undefined);
  }, []);

  const run = useCallback(async (query: string, cityName: string) => {
    setQ(query);
    setCity(cityName);
    // Una letra no busca nada: antes la caja se quedaba muda; ahora dice por qué.
    setTooShort(query.trim().length > 0 && query.trim().length < 2);
    if (query.trim().length < 2) {
      setState('idle');
      setResults([]);
      setAlternatives([]);
      setChips([]);
      return;
    }
    setState('loading');
    try {
      const sessionId =
        localStorage.getItem('bt-search-session') ||
        (() => {
          const id = `s-${Date.now()}`;
          localStorage.setItem('bt-search-session', id);
          return id;
        })();
      const res = await fetch(`${API}/smart-search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: query, city: cityName || undefined, sessionId }),
      });
      if (!res.ok) throw new Error('fail');
      const data = await res.json();
      setChips(Array.isArray(data.chips) ? data.chips : []);
      setResults(onePerEvent((data.results || []).map(aHit)));
      setAlternatives(onePerEvent((data.alternatives || []).map(aHit)));
      const has = (data.results || []).length > 0 || (data.alternatives || []).length > 0;
      setState(has ? 'ready' : 'empty');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    if (qInicial) void run(qInicial, ciudadInicial);
  }, [qInicial, ciudadInicial, run]);

  // «Recomendado para ti» solo cuando no hay una búsqueda con respuesta.
  const sinBusqueda =
    state === 'idle' || state === 'error' || (state === 'empty' && alternatives.length === 0);
  useEffect(() => {
    if (!sinBusqueda || recomendados.length > 0) return;
    let vivo = true;
    let vistos: string[] = [];
    try {
      vistos = JSON.parse(localStorage.getItem(VISTOS) || '[]') as string[];
    } catch {
      vistos = [];
    }
    fetch(`${API}/smart-search/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewedEventIds: vistos, limit: 8 }),
      // Si las recomendaciones tardan, la sección se quita: nunca se queda «cargando» sin fin.
      signal: AbortSignal.timeout(6000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: (Hit & { startsAt: string | Date })[] } | null) => {
        if (vivo && d?.items) setRecomendados(onePerEvent(d.items.map(aHit)));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [sinBusqueda, recomendados.length]);

  function quitar(chip: string) {
    const next = chips.filter((c) => c !== chip);
    setChips(next);
    void run(next.join(' ') || q, city);
  }

  function buscar(query: string, cityName: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('q', query);
    if (cityName) url.searchParams.set('city', cityName);
    else url.searchParams.delete('city');
    window.history.replaceState({}, '', url.toString());
    void run(query, cityName);
  }

  function borrar() {
    const url = new URL(window.location.href);
    url.searchParams.delete('q');
    window.history.replaceState({}, '', url.toString());
    void run('', city);
  }

  // Una sola etiqueta igual a lo escrito no dice nada nuevo: «rock» en la caja y «Rock ×» abajo.
  const mostrarChips =
    chips.length > 0 &&
    !(chips.length === 1 && chips[0]!.trim().toLowerCase() === q.trim().toLowerCase());

  const carteles = (lista: Hit[]) => lista.map((e) => cartelDe(e, ahora));
  const movil = useMovil();
  // Pocos resultados, o el teléfono: filas con la foto a la izquierda, una bajo otra. El carrusel queda para «Recomendado».
  const pocos = results.length > 0 && results.length <= 2;
  const enFilas = pocos || movil;

  return (
    <div className={styles.px}>
      <section className={styles.bq}>
        <div className={styles.wrap}>
          <h1>Buscar</h1>
          <p className={styles.bqS}>Describe lo que buscas con tus palabras.</p>
          <CajaBuscar
            consulta={q}
            ciudad={city}
            ciudades={cities}
            alBuscar={buscar}
            alBorrar={borrar}
          />
          {mostrarChips ? (
            <div className={styles.cmo} role="group" aria-label="Cómo se entendió">
              <span className={styles.cmoK}>
                <Icono nombre="sparkle-fill" tam={16} />
                Cómo se entendió
              </span>
              {chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className={styles.cmoC}
                  aria-label={`Quitar ${chip}`}
                  onClick={() => quitar(chip)}
                >
                  {chip}
                  <Icono nombre="x-bold" tam={12} className={styles.ic} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <div className={`${styles.wrap} ${styles.bqB}`}>
        {tooShort ? (
          <p className={styles.aviso} role="status">
            Escribe al menos 2 letras para buscar.
          </p>
        ) : null}
        {state === 'loading' ? (
          // Reserva una pantalla de alto con esqueletos de tarjeta: cuando llegan los resultados el pie de página no brinca
          // dentro de la pantalla (CLS).
          <div className={styles.cargando}>
            <p className={styles.aviso} role="status">
              Buscando…
            </p>
            <div className={styles.cargandoSk} aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
          </div>
        ) : null}
        {state === 'error' ? (
          <p className={styles.aviso} role="alert">
            No se pudo buscar. Intenta de nuevo.
          </p>
        ) : null}

        {state === 'idle' && !tooShort ? (
          <>
            <section aria-label="Ejemplos">
              <h2 className={`${styles.sh} ${styles.sm}`}>Prueba con tus palabras</h2>
              <ul className={styles.ejs}>
                {EJEMPLOS.map((ex) => (
                  <li key={ex}>
                    <button type="button" onClick={() => buscar(ex, city)}>
                      <Icono nombre="magnifying-glass" tam={20} className={styles.ic} />
                      <span>{ex}</span>
                      <Icono nombre="arrow-up-right-bold" tam={16} className={styles.ic} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <nav className={styles.expl} aria-label="Explorar">
              <h2 className={`${styles.sh} ${styles.sm}`}>Explorar</h2>
              <ul>
                {EXPLORAR.map((a) => (
                  <li key={a.href}>
                    <Link href={a.href}>
                      <i className={styles.ib}>
                        <Icono nombre={a.icono} tam={24} />
                      </i>
                      <span>{a.etiqueta}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </>
        ) : null}

        {results.length > 0 ? (
          <section aria-labelledby="res">
            <h2 className={`${styles.sh} ${styles.sm}`} id="res">
              {results.length === 1 ? '1 resultado' : `${results.length} resultados`}
            </h2>
            {enFilas ? (
              <div className={`${styles.rs} ${styles.c2}`}>
                {carteles(results).map((c) => (
                  <FilaResultado key={c.id} c={c} />
                ))}
              </div>
            ) : (
              <div className={styles.rs} data-scroll-x>
                {carteles(results).map((c) => (
                  <Cartel key={c.id} c={c} />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* Sin resultados exactos la búsqueda ofrece salidas: categorías y toda la cartelera. */}
        {results.length === 0 && (state === 'empty' || alternatives.length > 0) ? (
          <section className={styles.nr} aria-label="Otras búsquedas">
            <div className={styles.nrI} aria-hidden="true">
              <Icono nombre="magnifying-glass" tam={44} />
            </div>
            <div className={styles.nrT}>
              <h2>No encontramos eventos con esa búsqueda.</h2>
              <p>Prueba con otra categoría o mira toda la cartelera.</p>
              <div className={styles.nrL}>
                {CATEGORIAS_SALIDA.map((c) => (
                  <Link key={c.href} className={styles.chip} href={c.href}>
                    <Icono nombre={c.icono} tam={18} className={styles.ic} />
                    {c.etiqueta}
                  </Link>
                ))}
                <Link className={`${styles.chip} ${styles.on}`} href="/events">
                  Toda la cartelera
                  <Icono nombre="arrow-right-bold" tam={14} className={styles.ic} />
                </Link>
              </div>
            </div>
          </section>
        ) : null}

        {alternatives.length > 0 ? (
          <section aria-labelledby="alt" className={styles.bqSec}>
            <h2 className={styles.sh} id="alt">
              {results.length === 0 ? 'Quizá te interese' : 'También te puede interesar'}
            </h2>
            {/* Seis bastan: sin resultados exactos no se enseña el catálogo entero. */}
            {movil ? (
              <div className={`${styles.rs} ${styles.c2}`}>
                {carteles(
                  alternatives.slice(0, results.length === 0 ? 6 : alternatives.length)
                ).map((c) => (
                  <FilaResultado key={c.id} c={c} />
                ))}
              </div>
            ) : (
              <div className={styles.rs} data-scroll-x>
                {sinImagenesSeguidas(
                  carteles(alternatives.slice(0, results.length === 0 ? 6 : alternatives.length)),
                  3
                ).map((c) => (
                  <Cartel key={c.id} c={c} />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {sinBusqueda && recomendados.length > 0 ? (
          <section aria-labelledby="rec" className={styles.bqSec}>
            <h2 className={styles.sh} id="rec">
              Recomendado para ti
            </h2>
            <div className={styles.rs} data-scroll-x>
              {/* Los mismos ocho, sin repetir imagen dentro de una fila de cuatro (varios eventos comparten foto de respaldo). */}
              {sinImagenesSeguidas(carteles(recomendados.slice(0, 8)), 3).map((c) => (
                <Cartel key={c.id} c={c} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default function BuscarPage() {
  return (
    <Suspense fallback={<div className={styles.px} aria-busy="true" />}>
      <BuscarInner />
    </Suspense>
  );
}
