'use client';

import Link from 'next/link';
import { hasCapability, type Capability } from '@/lib/permissions';
import { useSession } from '../../events/_shared/api-state';
import styles from '../../events/_ticket/frame.module.scss';

const TABS: { id: string; label: string; href: string; cap: Capability }[] = [
  { id: 'comisiones', label: 'Comisiones', href: '/dinero/comisiones', cap: 'finance.view' },
  { id: 'cargos', label: 'Conceptos de cobro', href: '/dinero/cargos', cap: 'finance.view' },
  { id: 'iva', label: 'IVA', href: '/dinero/iva', cap: 'finance.view' },
  { id: 'reembolsos', label: 'Reembolsos', href: '/dinero/reembolsos', cap: 'orders.refund' },
  { id: 'conciliacion', label: 'Conciliación', href: '/dinero/conciliacion', cap: 'finance.view' },
];

/**
 * Pestañas de las reglas de dinero: comisiones, cargos, IVA y reembolsos. Cada perfil ve solo las que puede abrir;
 * con una sola no se pinta la fila.
 */
export function MoneyTabs({
  current,
}: {
  current: 'comisiones' | 'cargos' | 'iva' | 'reembolsos' | 'conciliacion';
}) {
  const session = useSession();
  const tabs = TABS.filter((tab) => tab.id === current || hasCapability(session.role, tab.cap));
  if (tabs.length < 2) return null;
  return (
    <nav className={`${styles.tabs} ${styles.tabsDesktop}`} aria-label="Reglas de dinero">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          className={tab.id === current ? styles.tabOn : styles.tab}
          aria-current={tab.id === current ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
