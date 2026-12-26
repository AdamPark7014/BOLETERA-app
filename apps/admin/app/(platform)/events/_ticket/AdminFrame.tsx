'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { BlackTicketRoot, BrandLogo } from '@boletera/ui';
import { logoutSession } from '@/lib/http';
import { hasAnyCapability, hasCapability, isKnownRole, ROLE_LABELS } from '@/lib/permissions';
import { useSession } from '@/lib/use-session';
import { useConnectionStatus } from '@/components/shell/use-connection-status';
import { ShellIcon } from '@/components/shell/icons';
import {
  activeIndexId,
  activeSectionId,
  canSeeItem,
  eventIdFromPath,
  SECTIONS,
  eventItems,
  sectionsForRole,
  visibleActiveId,
  type IndexItem,
} from './catalog';
import { MarcoV5 } from '../../_v5/MarcoV5';
import { PRECIOS_NUEVOS, usaMarcoV5 } from '../../_v5/rutas';
import { NoAccess } from './NoAccess';
import { NotificationBell } from './NotificationBell';
import { useGlobalSearch, type SearchHit } from './useGlobalSearch';
import styles from './frame.module.scss';
import { bloquearScroll } from '@/lib/bloqueo-scroll';

// Con el sistema único, todas las pantallas llevan su marco. Se decide al compilar: apagado, no viaja nada.
const MarcoUnico = PRECIOS_NUEVOS
  ? dynamic(() => import('../../../sistema/_panel/MarcoUnico'))
  : null;

type FrameValue = {
  query: string;
  eventId: string | null;
  section: string;
  /** La ficha avisa que el evento no existe o es del archivo: el menú deja de ofrecer «Este evento». */
  markEventMissing?: (eventId: string) => void;
};

const FrameContext = createContext<FrameValue>({ query: '', eventId: null, section: 'lista' });

export function useAdminFrame(): FrameValue {
  return useContext(FrameContext);
}

function initialsOf(display: string | null | undefined): string {
  if (!display) return 'BT';
  const name = display.split('@')[0] ?? '';
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  const letters = (parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : name.slice(0, 2)) || 'BT';
  return letters.toUpperCase();
}

function roleName(role: string | null): string {
  if (!role) return 'Sin rol';
  return isKnownRole(role) ? ROLE_LABELS[role] : role;
}

export function AdminFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const session = useSession();
  const role = session.role;
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const eventId = eventIdFromPath(pathname);
  const [missingEventId, setMissingEventId] = useState<string | null>(null);
  const sectionParam = search.get('seccion');
  const section = eventId
    ? (sectionParam ?? 'evento')
    : (activeIndexId(pathname, sectionParam) ?? 'lista');
  // `active` decide el permiso de la pantalla; `marked` es lo que el menú pinta (una pantalla oculta marca a su padre).
  const active = activeIndexId(pathname, sectionParam);
  const marked = visibleActiveId(pathname, sectionParam);
  const activeSection = activeSectionId(pathname);
  const navScrollRef = useRef<HTMLDivElement>(null);
  const subTabsRef = useRef<HTMLElement>(null);
  const sections = useMemo(() => sectionsForRole(role), [role]);
  const ev = useMemo(() => {
    if (!eventId || eventId === missingEventId) return null;
    const items = eventItems(eventId);
    return {
      main: items.main.filter((item) => canSeeItem(role, item)),
      more: items.more.filter((item) => canSeeItem(role, item)),
    };
  }, [eventId, role, missingEventId]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [] as (IndexItem & { section: string })[];
    return sections
      .flatMap((group) => group.items.map((item) => ({ ...item, section: group.label })))
      .filter(
        (item) =>
          item.label.toLowerCase().includes(needle) || item.section.toLowerCase().includes(needle)
      )
      .slice(0, 8);
  }, [query, sections]);

  const data = useGlobalSearch(query, searchOpen, session.token, role);
  const hits: SearchHit[] = useMemo(
    () => [
      ...matches.map((item) => ({
        key: `p-${item.id}`,
        href: item.href,
        label: item.label,
        meta: item.section,
        group: 'Pantallas' as const,
      })),
      ...data.events,
      ...data.orders,
    ],
    [matches, data.events, data.orders]
  );

  const dayHref = hasAnyCapability(role, ['access.scan', 'safety.view'])
    ? hasCapability(role, 'safety.view')
      ? '/access-control'
      : '/scanner'
    : null;
  // Descargar ventas trae correos de compradores: solo quien administra (Reportes sigue en el menú de los demás).
  const canExport = role === 'ADMIN' || role === 'SUPER_ADMIN';

  useEffect(() => {
    if (pathname !== '/dashboard' || !role) return;
    if (hasCapability(role, 'dashboard.view')) return;
    const target = sectionsForRole(role)[0]?.items[0]?.href;
    if (target && target !== '/dashboard') router.replace(target);
  }, [pathname, role, router]);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [pathname, sectionParam]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCtrlK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (isCtrlK) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setSearchOpen(false);
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const nodes = document.querySelectorAll<HTMLElement>('[data-param]');
    const hit = [...nodes].find((node) =>
      (node.dataset.param ?? '').toLowerCase().includes(needle)
    );
    hit?.scrollIntoView({ block: 'nearest' });
  }, [query, section]);

  // Con el menú abierto en el teléfono, la página de atrás no se desplaza; al cambiar de pantalla se cierra.
  useEffect(() => {
    if (!menuOpen) return;
    return bloquearScroll();
  }, [menuOpen]);
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, sectionParam]);

  // El menú es más alto que la pantalla en módulos largos (Contabilidad): la entrada activa siempre a la vista.
  useEffect(() => {
    const box = navScrollRef.current;
    if (!box) return;
    const current =
      box.querySelector<HTMLElement>('[aria-current="page"]') ??
      box.querySelector<HTMLElement>('[aria-current="true"]');
    current?.scrollIntoView({ block: 'nearest' });
  }, [pathname, sectionParam, role]);

  // Teléfono: la fila de pantallas del módulo se desplaza de lado; la activa se centra sin mover la página.
  useEffect(() => {
    const row = subTabsRef.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on) return;
    row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
    // Cada orilla se desvanece solo si hay más chips de ese lado (revisión r14: chip cortado en seco a la izquierda).
    const edges = () => {
      row.dataset.more = [
        row.scrollLeft > 2 ? 'start' : '',
        row.scrollLeft + row.clientWidth < row.scrollWidth - 2 ? 'end' : '',
      ]
        .filter(Boolean)
        .join(' ');
    };
    edges();
    row.addEventListener('scroll', edges, { passive: true });
    return () => row.removeEventListener('scroll', edges);
  }, [pathname, sectionParam, role]);

  async function salir() {
    await logoutSession();
    router.replace('/login');
  }

  // Hijo de un módulo o sección del evento: el activo lleva fondo y la barra dorada; el padre solo va en negritas.
  function itemLink(item: IndexItem, sub = false) {
    const current = item.id === marked;
    const className = current ? styles.subCurrent : styles.subLink;
    return (
      <li key={item.id}>
        <Link href={item.href} className={className} aria-current={current ? 'page' : undefined}>
          {sub ? null : <span className={styles.dot} aria-hidden="true" />}
          {item.label}
        </Link>
      </li>
    );
  }

  const subTabs = eventId
    ? []
    : (sections.find((g) => g.id === activeSection)?.items.filter((item) => !item.notTab) ?? []);
  const moreOn =
    menuOpen ||
    (Boolean(activeSection) && !sections.slice(0, 4).some((g) => g.id === activeSection));
  const email = session.user?.email ?? null;
  const displayName = session.user?.name || email;
  const firstHref = sections[0]?.items[0]?.href ?? null;
  const activeItem = active
    ? SECTIONS.flatMap((group) => group.items).find((item) => item.id === active)
    : undefined;
  const blocked = Boolean(role && activeItem && !eventId && !canSeeItem(role, activeItem));

  if (MarcoUnico) {
    return (
      <FrameContext.Provider
        value={{ query, eventId, section, markEventMissing: setMissingEventId }}
      >
        <MarcoUnico
          titulo={eventId ? 'Evento' : (activeItem?.label ?? 'Panel')}
          hermanas={subTabs}
          actual={marked}
          nueva={usaMarcoV5(pathname, sectionParam)}
        >
          {blocked ? <NoAccess href={firstHref ?? '/dashboard'} /> : children}
        </MarcoUnico>
      </FrameContext.Provider>
    );
  }

  // Pantallas ya rediseñadas (v5): marco claro nuevo con la misma lógica de menú, permisos, búsqueda y avisos.
  if (usaMarcoV5(pathname, sectionParam)) {
    return (
      <FrameContext.Provider
        value={{ query, eventId, section, markEventMissing: setMissingEventId }}
      >
        <MarcoV5
          sections={sections}
          activeSection={activeSection}
          marked={marked}
          eventId={eventId}
          titulo={eventId ? 'Evento' : (activeItem?.label ?? 'Panel')}
          bloqueado={
            blocked ? { titulo: activeItem?.label ?? '', href: firstHref ?? '/dashboard' } : null
          }
          role={role}
          token={session.token}
          organizationId={session.organizationId}
          nombre={displayName ?? null}
          correo={email}
          rolNombre={roleName(role)}
          iniciales={initialsOf(displayName)}
          query={query}
          onQuery={setQuery}
          searchOpen={searchOpen}
          onSearchOpen={setSearchOpen}
          searchRef={searchRef}
          hits={hits}
          searching={data.searching}
          onEnter={() => {
            if (hits[0]) {
              router.push(hits[0].href);
              setQuery('');
            }
          }}
          menuOpen={menuOpen}
          onMenu={setMenuOpen}
          dayHref={dayHref}
          canExport={canExport}
          onSalir={() => void salir()}
        >
          {children}
        </MarcoV5>
      </FrameContext.Provider>
    );
  }

  return (
    <BlackTicketRoot density="admin" className={styles.root}>
      <FrameContext.Provider
        value={{ query, eventId, section, markEventMissing: setMissingEventId }}
      >
        <div className={styles.frame}>
          <nav
            id="menu-principal"
            className={menuOpen ? `${styles.index} ${styles.indexOpen}` : styles.index}
            aria-label="Menú principal"
          >
            <div className={styles.brandRow}>
              <Link href="/dashboard" className={styles.brand} aria-label="Black Ticket, inicio">
                <BrandLogo tone="white" size={32} />
              </Link>
              <button
                type="button"
                className={styles.closeMenu}
                aria-label="Cerrar menú"
                onClick={() => setMenuOpen(false)}
              >
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
            </div>

            <div ref={navScrollRef} className={styles.indexScroll} data-scroll-y>
              {sections.length > 0 ? (
                <>
                  <p className={styles.groupLabel}>ORGANIZACIÓN</p>
                  <ul className={styles.navList}>
                    {sections.map((group) => {
                      const open = group.id === activeSection;
                      const first = group.items[0]!;
                      return (
                        <li key={group.id}>
                          <Link
                            href={first.href}
                            className={open ? styles.navCurrent : styles.navLink}
                            aria-current={open && !eventId ? 'true' : undefined}
                          >
                            <span
                              className={styles.navIcon}
                              data-icon={group.icon}
                              aria-hidden="true"
                            >
                              <ShellIcon name={group.icon} size={17} />
                            </span>
                            {group.label}
                          </Link>
                          {open && group.items.length > 1 && !eventId ? (
                            <ul
                              className={styles.subList}
                              aria-label={`Pantallas de ${group.label}`}
                            >
                              {group.items.map((item) => itemLink(item, true))}
                            </ul>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p className={styles.quiet}>
                  Tu rol no incluye pantallas del panel. Pide acceso a quien administra tu
                  organización.
                </p>
              )}

              {ev ? (
                <>
                  <p className={styles.groupLabel}>ESTE EVENTO</p>
                  <ul className={styles.navList}>
                    {[...ev.main, ...ev.more].map((item) => itemLink(item))}
                  </ul>
                </>
              ) : null}
            </div>

            <div className={styles.userCard}>
              <span className={styles.avatar} aria-hidden="true">
                {initialsOf(displayName)}
              </span>
              <div className={styles.userText}>
                <span className={styles.userName} title={email ?? undefined}>
                  {displayName ?? 'Sesión activa'}
                </span>
                <span className={styles.userRole} title={roleName(role)}>
                  {roleName(role)}
                </span>
              </div>
              <button type="button" className={styles.logout} onClick={() => void salir()}>
                Salir
              </button>
            </div>
          </nav>

          {menuOpen ? (
            <button
              type="button"
              className={styles.scrim}
              aria-label="Cerrar menú"
              onClick={() => setMenuOpen(false)}
            />
          ) : null}

          <div className={styles.main}>
            <header className={styles.topbar}>
              <button
                type="button"
                className={styles.menuButton}
                aria-label="Abrir menú"
                aria-expanded={menuOpen}
                aria-controls="menu-principal"
                onClick={() => setMenuOpen(true)}
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
              <Link href="/dashboard" className={styles.topBrand} aria-label="Black Ticket, inicio">
                <BrandLogo tone="white" size={22} />
              </Link>
              <div className={styles.search} role="search">
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-4-4" />
                </svg>
                <input
                  ref={searchRef}
                  id="indice-buscar"
                  type="search"
                  className={styles.searchInput}
                  aria-label="Buscar en esta pantalla y en el menú"
                  placeholder="Busca un evento, una orden o una pantalla"
                  value={query}
                  autoComplete="off"
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && hits[0]) {
                      event.preventDefault();
                      router.push(hits[0].href);
                      setQuery('');
                    }
                  }}
                />
                {searchOpen && (hits.length > 0 || data.searching) ? (
                  <div className={styles.searchResults} role="listbox" aria-label="Resultados">
                    {(['Pantallas', 'Eventos', 'Órdenes'] as const).map((group) => {
                      const rows = hits.filter((hit) => hit.group === group);
                      if (rows.length === 0) return null;
                      return (
                        <div key={group} className={styles.searchGroup}>
                          <p className={styles.searchGroupLabel}>{group}</p>
                          <ul>
                            {rows.map((hit) => (
                              <li key={hit.key}>
                                <Link
                                  href={hit.href}
                                  className={styles.searchHit}
                                  onClick={() => setQuery('')}
                                >
                                  <span className={styles.searchLabel}>{hit.label}</span>
                                  <span className={styles.searchSection}>{hit.meta}</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                    {data.searching ? (
                      <p className={styles.searchGroupLabel} role="status">
                        Buscando órdenes…
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <LiveStatus />
              <NotificationBell token={session.token} role={role} />
              {canExport ? (
                <Link href="/reports" className={styles.ghostButton}>
                  Exportar
                </Link>
              ) : null}
              {dayHref ? (
                <Link
                  href={dayHref}
                  className={`${styles.goldButton} ${styles.dayButton}`}
                  aria-label="Modo día del evento"
                >
                  {/* En el teléfono queda el ícono (revisor r4: la píldora de 160 px saturaba la cabecera). */}
                  <svg aria-hidden="true" className={styles.dayIcon} viewBox="0 0 24 24">
                    <path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z" />
                  </svg>
                  <span className={styles.dayText}>Modo día del evento</span>
                </Link>
              ) : null}
            </header>
            {/* Teléfono: las pantallas del módulo actual quedan a un toque, sin abrir «Más». */}
            {subTabs.length > 1 ? (
              <nav
                ref={subTabsRef}
                className={styles.subTabs}
                aria-label="Pantallas de este módulo"
                data-scroll-x
              >
                {subTabs.map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={item.id === marked ? styles.subTabOn : styles.subTab}
                    aria-current={item.id === marked ? 'page' : undefined}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>
            ) : null}
            <div id="contenido-frame" className={styles.canvas}>
              {blocked ? (
                <section>
                  <header className={styles.sectionHead}>
                    <h1 className={styles.sectionTitle}>{activeItem?.label}</h1>
                    <NoAccess href={firstHref ?? '/dashboard'} />
                  </header>
                </section>
              ) : (
                children
              )}
            </div>
          </div>

          {/* Teléfono: los módulos principales viven abajo, al alcance del pulgar; el resto está en «Más». */}
          {sections.length > 0 ? (
            <nav className={styles.tabBar} aria-label="Módulos">
              {sections.slice(0, 4).map((group) => {
                const on = group.id === activeSection && !menuOpen;
                return (
                  <Link
                    key={group.id}
                    href={group.items[0]!.href}
                    className={on ? styles.tabItemOn : styles.tabItem}
                    aria-current={on ? 'page' : undefined}
                  >
                    <span className={styles.navIcon} data-icon={group.icon} aria-hidden="true">
                      <ShellIcon name={group.icon} size={22} />
                    </span>
                    <span className={styles.tabText}>{group.label.split(' ')[0]}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                className={moreOn ? styles.tabItemOn : styles.tabItem}
                aria-expanded={menuOpen}
                aria-controls="menu-principal"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className={styles.navIcon} data-icon="more" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                    <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" />
                  </svg>
                </span>
                <span className={styles.tabText}>Más</span>
              </button>
            </nav>
          ) : null}
        </div>
      </FrameContext.Provider>
    </BlackTicketRoot>
  );
}

function LiveStatus() {
  const status = useConnectionStatus();
  // Mientras se conecta queda el hueco (vacío) con su margen automático: así los botones de la derecha no brincan
  // del centro a la orilla al llegar el estado (CLS en monitores anchos, capataz 19-12).
  if (status.tone !== 'online' && status.tone !== 'offline') {
    return <span className={styles.live} aria-hidden="true" />;
  }
  const live = status.tone === 'online';
  const text = live ? 'En vivo' : 'Sin conexión';
  const tone = live ? styles.liveOk : styles.liveWait;
  return (
    <span className={`${styles.live} ${tone}`} title={status.detail} role="status">
      <span className={styles.liveDot} aria-hidden="true" />
      <span className={styles.liveText}>{text}</span>
    </span>
  );
}
