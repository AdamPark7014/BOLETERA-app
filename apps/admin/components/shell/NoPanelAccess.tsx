'use client';

import { BlackTicketRoot, BrandLogo } from '@boletera/ui';
import { WEB_URL } from '@/lib/web-url';
import { isKnownRole, ROLE_LABELS } from '@/lib/permissions';
import frame from '@/app/(platform)/events/_ticket/frame.module.scss';
import styles from './no-panel-access.module.scss';

type NoPanelAccessProps = {
  role: string | null;
  onSignOut: () => void;
};

/**
 * Cuenta sin pantallas en el panel (comprador, afiliado, rol sin acceso): antes caía en un tablero vacío con
 * «Tu rol no incluye pantallas del panel» y sin salida. Aquí se dice qué cuenta es, a dónde ir y cómo salir.
 */
export function NoPanelAccess({ role, onSignOut }: NoPanelAccessProps) {
  const roleName = role && isKnownRole(role) ? ROLE_LABELS[role].toLowerCase() : null;
  return (
    <BlackTicketRoot density="admin" className={frame.root}>
      <main id="contenido-principal" className={styles.page} tabIndex={-1}>
        <BrandLogo tone="white" size={32} />
        <h1 className={styles.title}>Esta cuenta no entra al panel</h1>
        <p className={styles.body}>
          {roleName ? `Tu cuenta es de ${roleName}. ` : ''}El panel es para el equipo de la
          organización. Tus boletos y compras están en la tienda.
        </p>
        <div className={styles.actions}>
          <a href={WEB_URL} className={styles.primary}>
            Ir a la tienda
          </a>
          <button type="button" className={frame.ghostButton} onClick={onSignOut}>
            Salir
          </button>
        </div>
        <p className={styles.hint}>
          ¿Debería tener acceso al panel? Pídelo a quien administra tu organización.
        </p>
      </main>
    </BlackTicketRoot>
  );
}
