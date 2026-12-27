'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BlackTicketRoot, BrandLogo } from '@boletera/ui';
import { SalesMatrix } from '@/components/event-numbers/SalesMatrix';
import { Statement } from '@/components/event-numbers/Statement';
import {
  EventNumbers,
  formatEventDate,
  type NumbersModule,
} from '@/components/event-numbers/EventNumbers';
import { ApiError } from '@/lib/api';
import { eventoInicial } from '@/lib/evento-inicial';
import { logoutSession } from '@/lib/http';
import {
  downloadSalesCsv,
  getEventNumbers,
  listPortalEvents,
  type EventNumbers as Numbers,
  type PortalEvent,
} from '@/lib/promoter-api';
import { useSession } from '@/lib/use-session';
import { AccessView } from '@/components/salas/AccessView';
import { RoomView } from '@/components/salas/RoomView';
import styles from './promotor.module.scss';

/**
 * Portal del promotor (regla de Adam, 12-12-2026): dentro del mismo admin, solo su evento y cinco módulos. Sin
 * cargo por servicio ni comisión: el API no se los manda.
 */
type PortalModule = NumbersModule | 'sala' | 'accesos';

const MODULES: { id: PortalModule; label: string; short: string; hint: string }[] = [
  { id: 'resumen', label: 'Resumen', short: 'Resumen', hint: 'Todo de un vistazo' },
  { id: 'ventas', label: 'Ventas', short: 'Ventas', hint: 'Por zona, canal y día' },
  { id: 'zonas', label: 'Zonas', short: 'Zonas', hint: 'Qué queda por vender' },
  { id: 'aforo', label: 'Aforo y entradas', short: 'Aforo', hint: 'Lleno y quién ya entró' },
  { id: 'reportes', label: 'Reportes', short: 'Reportes', hint: 'Estado de cuenta y ventas' },
  { id: 'sala', label: 'Sala', short: 'Sala', hint: 'Soporte con Black Ticket' },
  { id: 'accesos', label: 'Accesos', short: 'Accesos', hint: 'Sucursales y contraseñas' },
];

export default function PromotorPage() {
  return (
    <Suspense fallback={null}>
      <Portal />
    </Suspense>
  );
}

function Portal() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const token = session.token;
  const [events, setEvents] = useState<PortalEvent[] | null>(null);
  const [numbers, setNumbers] = useState<Numbers | null>(null);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  // La lista de eventos se cierra con Escape o al tocar fuera.
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPickerOpen(false);
    const onDown = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [pickerOpen]);
  const [downloading, setDownloading] = useState(false);

  const moduleId = (MODULES.find((m) => m.id === params.get('m'))?.id ?? 'resumen') as PortalModule;
  const hub = moduleId === 'sala' || moduleId === 'accesos';
  const tabsRef = useRef<HTMLElement>(null);
  // En el teléfono la barra de módulos se desliza: la pestaña activa siempre queda a la vista.
  useEffect(() => {
    const nav = tabsRef.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on) return;
    const left = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    nav.scrollLeft = Math.max(0, left);
  }, [moduleId]);
  const eventId = params.get('e') ?? eventoInicial(events ?? [])?.id ?? null;

  useEffect(() => {
    if (session.status === 'unauthenticated') router.replace('/login');
  }, [session.status, router]);

  useEffect(() => {
    if (!token) return;
    listPortalEvents(token)
      .then(setEvents)
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar tus eventos.')
      );
  }, [token]);

  const load = useCallback(() => {
    if (!token || !eventId) return;
    getEventNumbers(token, eventId)
      .then((n) => {
        setNumbers(n);
        setError('');
      })
      .catch((e) =>
        setError(e instanceof ApiError ? e.userMessage : 'No pudimos cargar las ventas.')
      );
  }, [token, eventId]);

  useEffect(() => {
    setNumbers(null);
    load();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  function go(next: { m?: string; e?: string }) {
    const q = new URLSearchParams(params.toString());
    if (next.m) q.set('m', next.m);
    if (next.e) q.set('e', next.e);
    router.replace(`/promotor?${q.toString()}`);
    setMenuOpen(false);
  }

  async function download() {
    if (!token || !eventId) return;
    setDownloading(true);
    try {
      await downloadSalesCsv(token, eventId);
    } finally {
      setDownloading(false);
    }
  }

  async function salir() {
    await logoutSession();
    window.location.replace('/login');
  }

  const current = events?.find((e) => e.id === eventId) ?? null;
  const active = MODULES.find((m) => m.id === moduleId)!;

  return (
    <BlackTicketRoot density="admin" className={styles.root}>
      <div className={styles.frame}>
        <nav
          id="menu-promotor"
          className={menuOpen ? `${styles.rail} ${styles.railOpen}` : styles.rail}
          aria-label="Menú del promotor"
        >
          <div className={styles.brand}>
            <span className={styles.logo}>
              <BrandLogo tone="white" size={32} />
            </span>
            <span>Portal del promotor</span>
          </div>
          <ul className={styles.nav}>
            {MODULES.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  className={m.id === moduleId ? styles.navOn : styles.navItem}
                  aria-current={m.id === moduleId ? 'page' : undefined}
                  onClick={() => go({ m: m.id })}
                >
                  <strong>{m.label}</strong>
                  <span>{m.hint}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.logout} onClick={() => void salir()}>
            Salir
          </button>
        </nav>
        {menuOpen ? (
          <button
            type="button"
            className={styles.scrim}
            aria-label="Cerrar menú"
            onClick={() => setMenuOpen(false)}
          />
        ) : null}

        <main className={styles.main} id="contenido-principal">
          <header className={styles.head}>
            <button
              type="button"
              className={styles.menuButton}
              aria-label="Abrir menú"
              aria-expanded={menuOpen}
              aria-controls="menu-promotor"
              onClick={() => setMenuOpen(true)}
            >
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
            <div className={styles.headText}>
              <p className={styles.eyebrow}>{active.label}</p>
              <h1 className={styles.title}>{current?.title ?? 'Tu evento'}</h1>
              {current ? (
                <p className={styles.sub}>
                  {formatEventDate(current.startsAt)}
                  {current.venue ? ` · ${current.venue.name}, ${current.venue.city}` : ''}
                </p>
              ) : null}
              {/* El cambio de evento vive junto al título: en la barra lateral un nombre largo se partía en seis
                  renglones. Aquí la lista abre ancha, con fecha y recinto de cada evento. */}
              {events && events.length > 1 ? (
                <div className={styles.picker} ref={pickerRef}>
                  <button
                    type="button"
                    className={styles.pickerBtn}
                    aria-haspopup="listbox"
                    aria-expanded={pickerOpen}
                    onClick={() => setPickerOpen((v) => !v)}
                  >
                    Cambiar de evento
                    <span className={styles.pickerCaret} aria-hidden>
                      {pickerOpen ? '▴' : '▾'}
                    </span>
                  </button>
                  {pickerOpen ? (
                    <ul className={styles.pickerList} role="listbox" aria-label="Tus eventos">
                      {[...events]
                        .sort((a, b) => Number(b.id === eventId) - Number(a.id === eventId))
                        .map((ev) => (
                          <li key={ev.id} role="option" aria-selected={ev.id === eventId}>
                            <button
                              type="button"
                              className={ev.id === eventId ? styles.pickerOn : styles.pickerItem}
                              onClick={() => {
                                setPickerOpen(false);
                                go({ e: ev.id });
                              }}
                            >
                              <strong>{ev.title}</strong>
                              <span>
                                {formatEventDate(ev.startsAt)}
                                {ev.venue ? ` · ${ev.venue.name}` : ''}
                                {ev.id === eventId ? ' · lo estás viendo' : ''}
                              </span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          </header>

          {error ? (
            <div className={styles.notice} role="alert">
              <p>{error}</p>
              <button type="button" onClick={load}>
                Reintentar
              </button>
            </div>
          ) : null}

          {events && events.length === 0 ? (
            <div className={styles.notice}>
              <p>
                Todavía no tienes un evento asignado. Pide a Black Ticket que te dé acceso al tuyo.
              </p>
            </div>
          ) : moduleId === 'sala' && token && eventId ? (
            <RoomView key={eventId} token={token} eventId={eventId} compact />
          ) : moduleId === 'accesos' && token ? (
            <AccessView token={token} mode={{ kind: 'mine' }} />
          ) : numbers && !hub ? (
            <>
              <EventNumbers
                numbers={numbers}
                module={moduleId as NumbersModule}
                onDownload={download}
                downloading={downloading}
              />
              {moduleId === 'ventas' && token && eventId ? (
                <SalesMatrix token={token} eventId={eventId} numbers={numbers} />
              ) : null}
              {moduleId === 'reportes' && token && eventId ? (
                <Statement token={token} eventId={eventId} />
              ) : null}
            </>
          ) : !error && !hub ? (
            <div className={styles.loading} aria-busy="true" aria-label="Cargando ventas">
              <div />
              <div />
            </div>
          ) : null}
        </main>
      </div>
      <nav ref={tabsRef} className={styles.tabs} aria-label="Módulos">
        {MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={m.id === moduleId ? styles.tabOn : styles.tab}
            aria-current={m.id === moduleId ? 'page' : undefined}
            onClick={() => go({ m: m.id })}
          >
            {m.short}
          </button>
        ))}
      </nav>
    </BlackTicketRoot>
  );
}
