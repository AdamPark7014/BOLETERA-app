'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icono } from '@/components/inicio/Icono';
import styles from './buscar.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
const RECIENTES = 'bt-search-recent';

export const EJEMPLOS = [
  'rock este sábado en CDMX por menos de 800',
  'para ir con niños el domingo',
  'boletos baratos para el clásico',
  'teatro mañana en Puebla',
  'festival este fin de semana',
];

type Sugerencia = {
  tipo: 'event' | 'venue' | 'city' | 'artist' | 'recent' | 'example';
  titulo: string;
  subtitulo?: string;
  href?: string;
};

const ETIQUETA: Record<Sugerencia['tipo'], string> = {
  event: 'Evento',
  venue: 'Recinto',
  city: 'Ciudad',
  artist: 'Artista',
  recent: 'Reciente',
  example: 'Ejemplo',
};

function leerRecientes(): string[] {
  try {
    const crudo = localStorage.getItem(RECIENTES);
    const lista = crudo ? (JSON.parse(crudo) as string[]) : [];
    return Array.isArray(lista) ? lista.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function guardarReciente(q: string) {
  try {
    const sig = [q, ...leerRecientes().filter((x) => x !== q)].slice(0, 8);
    localStorage.setItem(RECIENTES, JSON.stringify(sig));
  } catch {
    // Sin almacenamiento (modo privado): la búsqueda sigue, solo no se recuerda.
  }
}

type Voz = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function crearVoz(): Voz | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => Voz;
    webkitSpeechRecognition?: new () => Voz;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

type Props = {
  consulta: string;
  ciudad: string;
  ciudades: string[];
  alBuscar: (q: string, ciudad: string) => void;
  /** Con la búsqueda hecha, la «x» borra el texto y la página vuelve a su inicio. */
  alBorrar?: () => void;
};

/** La caja de «Buscar»: cápsula con lupa, texto libre, voz, ciudad y la lista de sugerencias. */
export function CajaBuscar({ consulta, ciudad, ciudades, alBuscar, alBorrar }: Props) {
  const router = useRouter();
  const idLista = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(consulta);
  const [city, setCity] = useState(ciudad);
  const [abierta, setAbierta] = useState(false);
  const [items, setItems] = useState<Sugerencia[]>([]);
  const [activo, setActivo] = useState(-1);
  const [hayVoz, setHayVoz] = useState(false);
  const [escuchando, setEscuchando] = useState(false);

  // La página puede cambiar la consulta (un ejemplo, quitar una etiqueta): la caja la sigue.
  useEffect(() => setQ(consulta), [consulta]);
  useEffect(() => setCity(ciudad), [ciudad]);
  useEffect(() => setHayVoz(Boolean(crearVoz())), []);

  const fijas = useCallback((texto: string): Sugerencia[] => {
    const t = texto.toLowerCase();
    const recientes = leerRecientes()
      .filter((r) => !t || r.toLowerCase().includes(t))
      .slice(0, 4)
      .map((r) => ({ tipo: 'recent' as const, titulo: r }));
    const ejemplos = EJEMPLOS.filter((e) => !t || e.toLowerCase().includes(t))
      .slice(0, 3)
      .map((e) => ({ tipo: 'example' as const, titulo: e }));
    return [...recientes, ...ejemplos];
  }, []);

  useEffect(() => {
    let vivo = true;
    const espera = window.setTimeout(async () => {
      if (q.trim().length < 2) {
        if (vivo) setItems(fijas(q));
        return;
      }
      try {
        const res = await fetch(`${API}/smart-search/suggest?q=${encodeURIComponent(q.trim())}`);
        const d = res.ok ? await res.json() : {};
        if (!vivo) return;
        type Fila = { slug?: string; title: string; subtitle?: string };
        const sig: Sugerencia[] = [
          ...((d.events ?? []) as Fila[]).map((e) => ({
            tipo: 'event' as const,
            titulo: e.title,
            subtitulo: e.subtitle,
            href: `/events/${e.slug}`,
          })),
          ...((d.venues ?? []) as Fila[]).map((v) => ({
            tipo: 'venue' as const,
            titulo: v.title,
            subtitulo: v.subtitle,
            href: `/venues/${v.slug}`,
          })),
          ...((d.cities ?? []) as Fila[]).map((c) => ({ tipo: 'city' as const, titulo: c.title })),
          ...((d.artists ?? []) as { name: string; slug: string; href?: string }[]).map((a) => ({
            tipo: 'artist' as const,
            titulo: a.name,
            href: a.href ?? `/artistas/${a.slug}`,
          })),
        ];
        setItems(sig.length ? sig : fijas(q));
        setActivo(-1);
      } catch {
        if (vivo) setItems(fijas(q));
      }
    }, 200);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [q, fijas]);

  function buscar(texto: string, c = city) {
    const limpio = texto.trim();
    if (!limpio) return;
    guardarReciente(limpio);
    setAbierta(false);
    alBuscar(limpio, c);
  }

  function elegir(it: Sugerencia) {
    if (it.href && (it.tipo === 'event' || it.tipo === 'venue' || it.tipo === 'artist')) {
      guardarReciente(it.titulo);
      router.push(it.href);
    } else {
      setQ(it.titulo);
      buscar(it.titulo);
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAbierta(true);
      setActivo((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActivo((i) => Math.max(i - 1, -1));
    } else if (e.key === 'Enter') {
      const it = activo >= 0 ? items[activo] : undefined;
      if (it) {
        e.preventDefault();
        elegir(it);
      }
    } else if (e.key === 'Escape') {
      setAbierta(false);
      setActivo(-1);
    }
  }

  function dictar() {
    const rec = crearVoz();
    if (!rec) return;
    rec.lang = 'es-MX';
    rec.continuous = false;
    rec.interimResults = false;
    setEscuchando(true);
    rec.onresult = (ev) => {
      const texto = ev.results[0]?.[0]?.transcript ?? '';
      if (texto) {
        setQ(texto);
        buscar(texto);
      }
    };
    rec.onerror = () => setEscuchando(false);
    rec.onend = () => setEscuchando(false);
    rec.start();
  }

  const idActivo = activo >= 0 ? `${idLista}-${activo}` : undefined;

  return (
    <form
      className={`${styles.sb} ${abierta && items.length > 0 ? styles.open : ''}`}
      role="search"
      aria-label="Buscar con tus palabras"
      onSubmit={(e) => {
        e.preventDefault();
        buscar(q);
      }}
    >
      <span className={styles.sbI}>
        <Icono nombre="magnifying-glass-bold" tam={26} />
      </span>
      <label className={styles.sr} htmlFor={`${idLista}-q`}>
        Buscar
      </label>
      <input
        ref={campo}
        id={`${idLista}-q`}
        name="q"
        type="search"
        role="combobox"
        aria-expanded={abierta}
        aria-controls={idLista}
        aria-autocomplete="list"
        aria-activedescendant={idActivo}
        value={q}
        placeholder="¿Qué quieres ver?"
        autoComplete="off"
        onChange={(e) => {
          setQ(e.target.value);
          setAbierta(true);
        }}
        onFocus={() => setAbierta(true)}
        onBlur={() => window.setTimeout(() => setAbierta(false), 150)}
        onKeyDown={alTeclear}
      />
      {q ? (
        <button
          type="button"
          className={styles.sbX}
          aria-label="Borrar la búsqueda"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQ('');
            setAbierta(false);
            alBorrar?.();
            campo.current?.focus();
          }}
        >
          <Icono nombre="x-bold" tam={14} />
        </button>
      ) : null}
      {hayVoz ? (
        <button
          type="button"
          className={styles.sbMic}
          aria-label={escuchando ? 'Escuchando…' : 'Buscar por voz'}
          aria-pressed={escuchando}
          onClick={dictar}
        >
          <Icono nombre="microphone-stage" tam={24} />
        </button>
      ) : null}
      <label className={styles.sbCity}>
        <Icono nombre="map-pin-fill" tam={18} className={styles.ic} />
        <span className={styles.sr}>Ciudad</span>
        <select
          name="city"
          value={city}
          onChange={(e) => {
            setCity(e.target.value);
            if (q.trim()) buscar(q, e.target.value);
          }}
        >
          <option value="">Todas las ciudades</option>
          {ciudades.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <Icono nombre="caret-down-bold" tam={12} className={styles.ic} />
      </label>
      <span className={styles.sbK} aria-hidden="true">
        <kbd>/</kbd>
      </span>
      {abierta && items.length > 0 ? (
        <ul id={idLista} className={styles.sgl} role="listbox" aria-label="Sugerencias">
          {items.map((it, i) => (
            <li
              key={`${it.tipo}-${it.titulo}-${i}`}
              id={`${idLista}-${i}`}
              role="option"
              aria-selected={i === activo}
              data-activo={i === activo || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(it)}
            >
              <span
                className={`${styles.sglT} ${it.tipo === 'event' ? styles.ev : ''} ${it.tipo === 'artist' ? styles.ar : ''}`}
              >
                {ETIQUETA[it.tipo]}
              </span>
              <span className={styles.sglX}>
                <b>{it.titulo}</b>
                {it.subtitulo ? <small>{it.subtitulo}</small> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
