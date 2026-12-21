'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { V4Root } from '@boletera/ui';
// Tokens del sistema v4 (alcance `[data-v4]`): las listas los traen por su cuenta; si el marco ya los importa, es el mismo archivo.
import '@boletera/ui/src/styles/v4.scss';
import styles from './ListaRoot.module.scss';

type Tema = 'light' | 'dark';

/**
 * Alcance del sistema v4 para las listas del panel (Eventos, Órdenes, Reportes).
 * El tema se toma del marco que las contiene: primero el `data-v4-theme` de un ancestro (el marco nuevo), luego el marco
 * oscuro único de antes (`data-black-ticket`) y, si no hay ninguno, el `data-theme` de la página (selector de tema). Así la lista nunca se ve clara dentro de un marco oscuro.
 */
export function ListaRoot({ children, label }: { children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tema, setTema] = useState<Tema>('light');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const leer = (): Tema => {
      const del = el.parentElement?.closest('[data-v4-theme]')?.getAttribute('data-v4-theme');
      if (del === 'dark' || del === 'light') return del;
      // El marco anterior (BlackTicketRoot) es de tema oscuro único: la lista se pinta de noche dentro de él.
      if (el.parentElement?.closest('[data-black-ticket]')) return 'dark';
      return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    };
    setTema(leer());
    const mo = new MutationObserver(() => setTema(leer()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (n.hasAttribute('data-v4-theme')) {
        mo.observe(n, { attributes: true, attributeFilter: ['data-v4-theme'] });
      }
    }
    return () => mo.disconnect();
  }, []);

  return (
    <div ref={ref} className={styles.host}>
      <V4Root theme={tema} className={styles.root} aria-label={label}>
        {children}
      </V4Root>
    </div>
  );
}
