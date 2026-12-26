'use client';

import { usePathname, useRouter } from 'next/navigation';
import { memo, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Skeleton } from '@boletera/ui';
import { usePrefetchNavigation } from '@/lib/prefetch';
import { canAccessBackoffice } from '@/lib/permissions';
import { useSession } from '@/lib/use-session';
import { PRECIOS_NUEVOS } from '@/app/(platform)/_v5/rutas';
import { NoPanelAccess } from './NoPanelAccess';
import { ShellCommandPalette, type CommandPaletteMode } from './ShellCommandPalette';
import { ShellSidebar } from './ShellSidebar';
import { ShellTopbar } from './ShellTopbar';
import { ThemeProvider } from './use-theme';
import { useShellPrefs } from './use-shell-prefs';
import styles from '@/app/(platform)/shell.module.scss';

type PlatformShellProps = {
  children: ReactNode;
};

/** Lista, alta, ficha del evento y las secciones del índice usan el índice de oficios, sin el árbol viejo. */
function isTicketSurface(pathname: string): boolean {
  if (pathname.startsWith('/dinero/')) return true;
  if (pathname === '/access-control' || pathname === '/scanner') return true;
  if (pathname === '/staff') return true;
  if (pathname === '/artistas') return true;
  if (pathname === '/payouts' || pathname === '/fraud' || pathname === '/reports') return true;
  if (pathname === '/billing/cfdi') return true;
  if (pathname === '/campaigns' || pathname === '/venues' || pathname === '/maps') return true;
  const venueMap = pathname.split('/').filter(Boolean);
  if (venueMap.length === 3 && venueMap[0] === 'venues' && venueMap[2] === 'map') return true;
  // Ficha del recinto (`/venues/[id]`): pantalla v5 con su propio marco.
  if (venueMap.length === 2 && venueMap[0] === 'venues') return true;
  if (pathname === '/partners' || pathname === '/season' || pathname === '/waitlist') return true;
  if (pathname === '/platform') return true;
  if (
    pathname === '/settings/organization' ||
    pathname === '/settings/branding' ||
    pathname === '/settings/content' ||
    pathname === '/settings/payments'
  ) {
    return true;
  }
  if (SECTION_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return true;
  }
  if (venueMap.length === 3 && venueMap[0] === 'venues' && venueMap[2] === '3d') return true;
  return false;
}

/** Secciones del índice que se abren con todo lo que cuelga de ellas. */
const SECTION_PREFIXES = [
  '/dashboard',
  '/orders',
  '/inventory',
  '/reservations',
  '/pricing',
  '/channels',
  '/calendar',
  '/resale',
  '/memberships',
  '/sponsorships',
  '/analytics',
  '/reports',
  '/audit',
  '/crm',
  '/automations',
  '/integrations',
  '/api-management',
  '/ai',
  '/platform',
  '/events',
  '/clientes',
  '/salas',
  '/lo-tuyo',
  '/taquilla',
  '/compradores',
  '/promotores',
];

function SkipLink() {
  return (
    <a href="#contenido-principal" className={styles.skipLink}>
      Saltar al contenido
    </a>
  );
}

function ShellLoading() {
  return (
    <div className={styles.shell} aria-busy="true" aria-live="polite">
      <div className={styles.loadingSidebar} aria-hidden="true">
        <Skeleton shape="rect" height={40} width="80%" />
        <Skeleton shape="rect" height={32} width="100%" delay={40} />
        <Skeleton shape="rect" height={32} width="90%" delay={80} />
        <Skeleton shape="rect" height={32} width="95%" delay={120} />
      </div>
      <div className={styles.content}>
        <div className={styles.loadingTopbar}>
          <Skeleton shape="text" width={180} height={16} />
        </div>
        <main className={styles.main}>
          <Skeleton shape="text" width="40%" height={28} />
          <Skeleton shape="rect" height={160} delay={60} />
        </main>
      </div>
    </div>
  );
}

function PlatformShellInner({ children }: PlatformShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { status, role, signOut } = useSession();
  const { linkProps } = usePrefetchNavigation();
  const prefs = useShellPrefs();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandMode, setCommandMode] = useState<CommandPaletteMode>('all');

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login');
    } else if (status === 'authenticated' && role === 'PROMOTER') {
      // Regla de Adam (12-12-2026): el promotor solo ve su portal con su evento.
      router.replace('/promotor');
    }
  }, [router, status, role]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggleCompact = prefs.toggleCompact;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === '[' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        toggleCompact();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [toggleCompact]);

  const openCommand = useCallback(() => {
    setCommandMode('all');
    setCommandOpen(true);
  }, []);

  const openShortcuts = useCallback(() => {
    setCommandMode('shortcuts');
    setCommandOpen(true);
  }, []);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const openMobile = useCallback(() => setMobileOpen(true), []);

  if (status === 'loading') {
    // Las pantallas Black Ticket son oscuras: mientras se lee la sesión, fondo oscuro liso
    // (el esqueleto claro del shell viejo destellaba en blanco antes de cada pantalla).
    if (isTicketSurface(pathname)) {
      return (
        <div
          className={PRECIOS_NUEVOS ? undefined : styles.bare}
          aria-busy="true"
          aria-label="Cargando"
        />
      );
    }
    return <ShellLoading />;
  }

  if (status !== 'authenticated' || role === 'PROMOTER') {
    return null;
  }

  // Comprador, afiliado o un rol sin pantallas: una explicación y una salida, no un tablero vacío.
  if (!canAccessBackoffice(role)) {
    return (
      <NoPanelAccess
        role={role}
        onSignOut={() => void signOut().finally(() => router.replace('/login'))}
      />
    );
  }

  if (isTicketSurface(pathname)) {
    return (
      <div className={styles.bare}>
        <SkipLink />
        <main id="contenido-principal" className={styles.bareMain} tabIndex={-1}>
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <SkipLink />
      <ShellSidebar
        pathname={pathname}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobile}
        prefs={prefs}
        linkProps={linkProps}
        onOpenCommand={openCommand}
        onOpenShortcuts={openShortcuts}
      />

      <div className={styles.content}>
        <ShellTopbar
          pathname={pathname}
          onOpenMobile={openMobile}
          onOpenCommand={openCommand}
          linkProps={linkProps}
        />
        <main id="contenido-principal" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>

      {mobileOpen ? (
        <button
          type="button"
          className={styles.overlay}
          aria-label="Cerrar menú"
          onClick={closeMobile}
        />
      ) : null}

      <ShellCommandPalette
        open={commandOpen}
        onOpenChange={(open) => {
          setCommandOpen(open);
          if (!open) setCommandMode('all');
        }}
        mode={commandMode}
        onToggleCompact={prefs.toggleCompact}
      />
    </div>
  );
}

function PlatformShellComponent({ children }: PlatformShellProps) {
  return (
    <ThemeProvider>
      <PlatformShellInner>{children}</PlatformShellInner>
    </ThemeProvider>
  );
}

export const PlatformShell = memo(PlatformShellComponent);
