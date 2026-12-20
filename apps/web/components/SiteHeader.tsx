'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useId, useState } from 'react';
import { BrandLogo } from '@boletera/ui';
import { getStoredUser, type AuthUser } from '@/lib/auth';
import styles from './SiteHeader.module.scss';
import { SearchBox } from '@/components/search/SearchBox';
import { TabBar, tabBarShown } from '@/components/TabBar';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/** Navegación por categoría de la maqueta. Palenque no es categoría del API: busca por texto. */
export const NAV_CATEGORIES = [
  { href: '/categoria/MUSIC', label: 'Conciertos' },
  { href: '/?q=palenque', label: 'Palenque' },
  { href: '/categoria/SPORTS', label: 'Deportes' },
  { href: '/categoria/THEATER', label: 'Teatro' },
  { href: '/categoria/FESTIVAL', label: 'Festivales' },
  { href: '/membresias', label: 'Membresías' },
];

/** Raíces de las pestañas de abajo: ahí no hay «atrás». */
const TAB_ROOTS = new Set(['/', '/buscar', '/cuenta', '/login']);

type SiteHeaderProps = {
  /** Compacto (pago, fila): sin navegación ni buscador. */
  compact?: boolean;
  /** Compatibilidad con llamadas anteriores; el tema es único. */
  theme?: 'light' | 'dark';
};

function initials(user: AuthUser): string {
  const first = user.firstName?.trim()?.[0] ?? '';
  const last = user.lastName?.trim()?.[0] ?? '';
  return (first + last || user.email?.[0] || '·').toUpperCase();
}

function SearchPill() {
  const params = useSearchParams();
  const [cities, setCities] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(`${API}/discovery/facets`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { cities?: { name: string }[] } | null) => {
        if (alive && data?.cities) setCities(data.cities.map((c) => c.name));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return (
    <SearchBox
      initialQuery={params.get('q') ?? ''}
      initialCity={params.get('city') ?? ''}
      cities={cities}
    />
  );
}

/** Encabezado: logo, buscador con ciudad, Mis boletos y cuenta; menú móvil a pantalla completa. */
export function SiteHeader({ compact = false }: SiteHeaderProps) {
  const pathname = usePathname();
  const menuId = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setUser(getStoredUser());
    setReady(true);
  }, [pathname]);

  useEffect(() => {
    setMenuOpen(false);
    // Tras un redireccionamiento (p. ej. /cuenta → /login) el foco caía en «Saltar al contenido» y el aviso tapaba el
    // logo en el teléfono: solo debe verse si la persona llega con el teclado.
    const active = document.activeElement as HTMLElement | null;
    if (active?.classList.contains(styles.skip)) active.blur();
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <>
      <a className={styles.skip} href="#contenido">
        Saltar al contenido
      </a>
      <header
        className={styles.header}
        data-compact={compact || undefined}
        data-phone-search={pathname === '/' ? 'show' : 'hide'}
        data-site-header=""
      >
        <div className={styles.inner}>
          {/* Teléfono: «‹» de app a la izquierda en toda pantalla que no sea la raíz de una pestaña, como iOS
              (revisión r9: en una categoría no había cómo volver salvo la barra de abajo). */}
          {!compact && !TAB_ROOTS.has(pathname) ? <BackButton /> : null}
          <Link href="/" className={styles.logo} aria-label="Black Ticket, inicio">
            <BrandLogo size={30} />
          </Link>

          {!compact ? (
            <div className={styles.searchSlot}>
              <Suspense fallback={<div className={styles.search} aria-hidden="true" />}>
                <SearchPill />
              </Suspense>
            </div>
          ) : (
            <span className={styles.spacer} />
          )}

          <div className={styles.actions}>
            {/* La lupa solo donde no está la barra inferior (que ya trae «Buscar»): revisor 19-12. */}
            {!compact && !tabBarShown(pathname) ? (
              <Link
                href="/buscar"
                className={`${styles.searchLink} ${styles.detailHide}`}
                aria-label="Buscar eventos"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="m16 16 4.5 4.5" />
                </svg>
              </Link>
            ) : null}
            <Link href="/cuenta" className={styles.tickets}>
              Mis boletos
            </Link>
            {!ready ? (
              <span className={styles.avatarSlot} aria-hidden="true" />
            ) : user ? (
              <Link
                href="/cuenta"
                className={styles.avatar}
                aria-label={`Cuenta de ${user.firstName || user.email}`}
              >
                {initials(user)}
              </Link>
            ) : pathname.startsWith('/login') ? null : (
              <Link
                href="/login"
                className={`${styles.enter} ${tabBarShown(pathname) ? styles.withTabs : styles.detailHide}`}
              >
                Entrar
              </Link>
            )}
            {!compact ? (
              <button
                type="button"
                // Con la barra inferior en el teléfono, «Explorar» y «Cuenta» ya hacen este trabajo.
                className={`${styles.menuToggle} ${tabBarShown(pathname) ? styles.withTabs : styles.detailHide}`}
                aria-expanded={menuOpen}
                aria-controls={menuId}
                aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <span aria-hidden="true">{menuOpen ? '✕' : '☰'}</span>
              </button>
            ) : null}
          </div>
        </div>
        {!compact ? (
          <nav className={styles.nav} aria-label="Categorías">
            <div className={styles.navInner}>
              {NAV_CATEGORIES.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={pathname === item.href ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </nav>
        ) : null}
      </header>

      {menuOpen && !compact ? (
        <div
          id={menuId}
          className={styles.menuOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
        >
          <div className={styles.menuTop}>
            <BrandLogo size={28} />
            <button type="button" className={styles.menuClose} onClick={() => setMenuOpen(false)}>
              Cerrar
            </button>
          </div>
          <nav className={styles.menuNav} aria-label="Menú principal">
            {NAV_CATEGORIES.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-current={pathname === item.href ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
            <Link href="/cuenta" onClick={() => setMenuOpen(false)}>
              Mis boletos
            </Link>
            <Link href="/resale" onClick={() => setMenuOpen(false)}>
              Reventa oficial
            </Link>
            <Link href="/ciudades" onClick={() => setMenuOpen(false)}>
              Ciudades
            </Link>
            <Link href="/ayuda" onClick={() => setMenuOpen(false)}>
              Ayuda
            </Link>
            {user ? (
              <Link href="/cuenta" onClick={() => setMenuOpen(false)}>
                Mi cuenta
              </Link>
            ) : (
              <Link href="/login" className={styles.menuPrimary} onClick={() => setMenuOpen(false)}>
                Entrar
              </Link>
            )}
          </nav>
        </div>
      ) : null}
      {!compact ? <TabBar /> : null}
    </>
  );
}

/** «‹» de app: vuelve a la pantalla anterior o, si se entró directo, a la cartelera. */
function BackButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className={styles.back}
      aria-label="Atrás"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push('/');
      }}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M15 5 8 12l7 7" />
      </svg>
    </button>
  );
}
