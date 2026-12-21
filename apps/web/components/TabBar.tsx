'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getStoredUser } from '@/lib/auth';
import styles from './TabBar.module.scss';

/*
 * Barra inferior del teléfono (capataz 19-12, «se siente web, no app»): Explorar, Buscar, Boletos y Cuenta
 * al alcance del pulgar, como DICE o la app de Apple. Se esconde donde manda una barra de compra o un paso
 * que no debe distraer (ficha del evento, pago, fila, entrar).
 */
const HIDDEN_PREFIXES = [
  '/events/',
  '/checkout',
  '/cart',
  '/espera',
  '/orders',
  // El boleto recibido es la pantalla del QR en la puerta: igual que /orders, sin pestañas.
  '/boletos',
  // El pago de un abono o una membresía es un paso de compra: sin pestañas que distraigan.
  '/abonos/pago',
  '/membresias/pago',
];

/** ¿La barra inferior se ve en esta ruta? El encabezado lo usa para no repetir la lupa donde ya está «Buscar». */
export function tabBarShown(pathname: string): boolean {
  return !HIDDEN_PREFIXES.some((p) => pathname.startsWith(p));
}

type Tab = { id: string; label: string; href: string; icon: React.ReactNode };

const ICONS = {
  explore: (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  ),
  tickets: (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M3.5 8V6.5a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1V8a2.5 2.5 0 0 0 0 5v4.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V13a2.5 2.5 0 0 0 0-5z" />
      <path d="M14.5 5.5v13" strokeDasharray="2 2.5" />
    </svg>
  ),
  account: (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
    </svg>
  ),
};

export function TabBar() {
  const pathname = usePathname() || '/';
  const [loggedIn, setLoggedIn] = useState(false);
  const [cuentaTab, setCuentaTab] = useState<string | null>(null);

  useEffect(() => {
    setLoggedIn(Boolean(getStoredUser()));
    setCuentaTab(new URLSearchParams(window.location.search).get('tab'));
  }, [pathname]);

  useEffect(() => {
    const on = (e: Event) => setCuentaTab((e as CustomEvent<string>).detail);
    window.addEventListener('bt:cuenta-tab', on);
    return () => window.removeEventListener('bt:cuenta-tab', on);
  }, []);

  if (!tabBarShown(pathname)) return null;

  const tabs: Tab[] = [
    { id: 'explore', label: 'Explorar', href: '/', icon: ICONS.explore },
    { id: 'search', label: 'Buscar', href: '/buscar', icon: ICONS.search },
    { id: 'tickets', label: 'Boletos', href: '/cuenta', icon: ICONS.tickets },
    {
      id: 'account',
      label: 'Cuenta',
      href: loggedIn ? '/cuenta?tab=datos' : '/login',
      icon: ICONS.account,
    },
  ];

  const onCuenta = pathname.startsWith('/cuenta');
  const active = (id: string) => {
    // Todo lo que se recorre desde la cartelera (recintos, artistas, abonos, puntos de venta…) vive bajo Explorar:
    // antes esas pantallas no marcaban ninguna pestaña y se perdía dónde estabas (revisión r12).
    if (id === 'explore')
      return (
        !pathname.startsWith('/buscar') &&
        !onCuenta &&
        !pathname.startsWith('/login') &&
        !pathname.startsWith('/ayuda')
      );
    if (id === 'search') return pathname.startsWith('/buscar');
    if (id === 'tickets') return onCuenta && cuentaTab !== 'datos';
    // Entrar es la cara de «Cuenta» sin sesión.
    return (
      (onCuenta && cuentaTab === 'datos') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/ayuda')
    );
  };

  return (
    <nav className={styles.bar} aria-label="Navegación principal" data-bt-tabbar="">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          className={styles.item}
          aria-current={active(t.id) ? 'page' : undefined}
          onClick={() => {
            if (onCuenta && t.href.startsWith('/cuenta')) {
              const next = t.id === 'account' ? 'datos' : 'proximos';
              window.dispatchEvent(new CustomEvent('bt:cuenta-tab', { detail: next }));
            }
          }}
        >
          {t.icon}
          <span>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
