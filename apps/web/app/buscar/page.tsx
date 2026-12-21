'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { NAV_CATEGORIES, SiteHeader } from '@/components/SiteHeader';
import { SearchBox, SEARCH_EXAMPLES } from '@/components/search/SearchBox';
import { RecommendedForYou } from '@/components/search/RecommendedForYou';
import { onePerEvent } from '@/lib/event-dates';
import { EventCard, type CardEvent } from '@/components/home/EventCard';
import styles from './buscar.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Hit = CardEvent & { score?: number; available?: boolean };

const ATAJOS = [
  { href: '/venues', label: 'Recintos' },
  { href: '/artistas', label: 'Artistas' },
  { href: '/ciudades', label: 'Ciudades' },
  { href: '/puntos-de-venta', label: 'Puntos de venta' },
  { href: '/resale', label: 'Reventa oficial' },
  { href: '/ayuda', label: 'Ayuda' },
];

function BuscarInner() {
  const params = useSearchParams();
  const initialQ = params.get('q') ?? '';
  const initialCity = params.get('city') ?? '';
  const [q, setQ] = useState(initialQ);
  const [city, setCity] = useState(initialCity);
  const [cities, setCities] = useState<string[]>([]);
  const [chips, setChips] = useState<string[]>([]);
  const [understood, setUnderstood] = useState('');
  const [results, setResults] = useState<Hit[]>([]);
  const [alternatives, setAlternatives] = useState<Hit[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'empty' | 'error' | 'ready'>(
    initialQ.trim().length >= 2 ? 'loading' : 'idle'
  );
  const [tooShort, setTooShort] = useState(false);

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
      setUnderstood(data.understood || '');
      setChips(Array.isArray(data.chips) ? data.chips : []);
      const mapHit = (h: Hit & { startsAt: string | Date }): Hit => ({
        id: h.id,
        slug: h.slug,
        title: h.title,
        startsAt: typeof h.startsAt === 'string' ? h.startsAt : new Date(h.startsAt).toISOString(),
        category: h.category,
        image: h.image,
        minPrice: h.minPrice,
        // Precio final con cargos, el mismo de la cartelera y la ficha.
        minPriceAllIn: h.minPriceAllIn,
        venue: h.venue,
        score: h.score,
        available: h.available,
        series: h.series,
      });
      setResults(onePerEvent((data.results || []).map(mapHit)));
      setAlternatives(onePerEvent((data.alternatives || []).map(mapHit)));
      const has = (data.results || []).length > 0 || (data.alternatives || []).length > 0;
      setState(has ? 'ready' : 'empty');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    if (initialQ) void run(initialQ, initialCity);
  }, [initialQ, initialCity, run]);

  function dismissChip(chip: string) {
    const next = chips.filter((c) => c !== chip);
    setChips(next);
    // Re-busca sin ese chip en el texto: quita la etiqueta de la frase mostrada
    const phrase = next.join(' ');
    void run(phrase || q, city);
  }

  return (
    <>
      <SiteHeader />
      <main id="contenido" className={styles.main} tabIndex={-1}>
        <header className={styles.hero}>
          <h1 className={styles.title}>Buscar</h1>
          <p className={styles.sub}>Describe lo que buscas con tus palabras.</p>
          <div className={styles.box}>
            <SearchBox
              ariaLabel="Buscar con tus palabras"
              initialQuery={q}
              initialCity={city}
              cities={cities}
              onSearch={(query, cityName) => {
                const url = new URL(window.location.href);
                url.searchParams.set('q', query);
                if (cityName) url.searchParams.set('city', cityName);
                else url.searchParams.delete('city');
                window.history.replaceState({}, '', url.toString());
                void run(query, cityName);
              }}
            />
          </div>
          {!q ? (
            <ul className={styles.examples}>
              {SEARCH_EXAMPLES.map((ex) => (
                <li key={ex}>
                  <button type="button" onClick={() => void run(ex, city)}>
                    {ex}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </header>

        {/* Una sola etiqueta igual a lo escrito no dice nada nuevo: «rock» en la caja y «Rock ×» abajo (revisión r12). */}
        {chips.length > 0 &&
        !(chips.length === 1 && chips[0]!.trim().toLowerCase() === q.trim().toLowerCase()) ? (
          <div className={styles.chips} aria-label="Cómo se entendió">
            {/* «Rock» salía tres veces (caja, frase y etiqueta): la frase solo va si dice algo más que las etiquetas. */}
            {understood &&
            understood.trim().toLowerCase() !== chips.join(' ').trim().toLowerCase() ? (
              <span className={styles.understood}>{understood}</span>
            ) : null}
            <ul>
              {chips.map((chip) => (
                <li key={chip}>
                  <button
                    type="button"
                    onClick={() => dismissChip(chip)}
                    aria-label={`Quitar ${chip}`}
                  >
                    {chip} ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {tooShort ? (
          <p className={styles.meta} role="status">
            Escribe al menos 2 letras para buscar.
          </p>
        ) : null}
        {state === 'loading' ? (
          <p className={styles.meta} role="status">
            Buscando…
          </p>
        ) : null}
        {state === 'error' ? (
          <p className={styles.meta} role="alert">
            No se pudo buscar. Intenta de nuevo.
          </p>
        ) : null}

        {results.length > 0 ? (
          <section className={styles.section} aria-label="Resultados">
            <div className={styles.grid}>
              {results.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          </section>
        ) : null}

        {/* Sin resultados exactos la búsqueda ofrece salidas: categorías y toda la cartelera (revisión r12:
            «callejón sin salida»). */}
        {results.length === 0 && (state === 'empty' || alternatives.length > 0) ? (
          <section className={styles.section} aria-label="Otras búsquedas">
            <p className={styles.noExact}>No encontramos eventos con esa búsqueda.</p>
            <ul className={styles.exits}>
              {NAV_CATEGORIES.filter((c) => c.href.startsWith('/categoria')).map((c) => (
                <li key={c.href}>
                  <Link href={c.href}>{c.label}</Link>
                </li>
              ))}
              <li>
                <Link href="/events">Toda la cartelera</Link>
              </li>
            </ul>
          </section>
        ) : null}

        {alternatives.length > 0 ? (
          <section className={styles.section} aria-label="Alternativas">
            <h2 className={styles.h2}>
              {results.length === 0 ? 'Quizá te interese' : 'También te puede interesar'}
            </h2>
            <div className={styles.grid}>
              {/* Seis bastan: sin resultados exactos no se enseña el catálogo entero. */}
              {alternatives
                .slice(0, results.length === 0 ? 6 : alternatives.length)
                .map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
            </div>
          </section>
        ) : null}

        {/* Solo teléfono: lo que en la computadora vive en el pie (Inicio ya no lleva pie en el teléfono). */}
        {!q ? (
          <nav className={styles.atajos} aria-label="Explorar">
            {ATAJOS.map((a) => (
              <Link key={a.href} href={a.href}>
                {a.label}
              </Link>
            ))}
          </nav>
        ) : null}

        {/* «Recomendado» solo cuando no hay una búsqueda con respuesta: debajo de los resultados repetía eventos
            ya vistos y alargaba la página (revisor r4 y auditoría 20-12). */}
        {state === 'idle' ||
        state === 'error' ||
        (state === 'empty' && alternatives.length === 0) ? (
          <RecommendedForYou />
        ) : null}
      </main>
    </>
  );
}

export default function BuscarPage() {
  return (
    <Suspense fallback={<div className={styles.main}>Cargando…</div>}>
      <BuscarInner />
    </Suspense>
  );
}
