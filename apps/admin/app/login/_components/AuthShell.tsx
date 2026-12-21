'use client';

import type { ReactNode } from 'react';
import { V4Icon, V4Logo, V4Root } from '@boletera/ui';
import '@boletera/ui/src/styles/v4.scss';
import { useTemaV5 } from '../../(platform)/_v5/useTemaV5';
import { ArcoButacas } from './ArcoButacas';
import styles from '../login.module.scss';

/**
 * Lienzo de las pantallas de acceso del panel: a la izquierda el auditorio con la marca de Black Ticket
 * (siempre oscuro) y a la derecha el formulario, claro u oscuro como el resto del panel. En teléfono la
 * escena queda arriba y el formulario sube sobre ella como una hoja.
 */
export function AuthShell({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  const { tema, alternar } = useTemaV5();
  return (
    <V4Root theme={tema} className={styles.pagina} data-login-v5="">
      <V4Root theme="dark" className={styles.escena} aria-hidden="true">
        <ArcoButacas className={styles.arte} recorte />
        <span className={styles.marca}>
          <V4Logo size={52} />
        </span>
      </V4Root>
      <main className={styles.lado} id="contenido">
        <button
          type="button"
          className={styles.tema}
          onClick={alternar}
          aria-label={tema === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
        >
          <V4Icon name={tema === 'dark' ? 'sun' : 'moon'} size={20} />
        </button>
        <div className={styles.columna}>
          <header className={styles.cabeza}>
            <h1>{title}</h1>
            {lead ? <p className={styles.quiet}>{lead}</p> : null}
          </header>
          {children}
        </div>
      </main>
    </V4Root>
  );
}

/** Aviso de una línea. Los errores se anuncian; lo demás, sin interrumpir. */
export function StatusBanner({
  tone,
  id,
  children,
}: {
  tone: 'error' | 'success' | 'info';
  id?: string;
  children: ReactNode;
}) {
  const className =
    tone === 'error' ? styles.danger : tone === 'success' ? styles.success : styles.info;
  return (
    <p id={id} className={className} role={tone === 'error' ? 'alert' : 'status'}>
      <V4Icon
        name={tone === 'error' ? 'warning' : tone === 'success' ? 'check-circle' : 'info'}
        size={18}
      />
      <span>{children}</span>
    </p>
  );
}
