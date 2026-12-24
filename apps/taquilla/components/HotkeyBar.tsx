'use client';

import { useMemo, useState } from 'react';
import { GLOBAL_HOTKEYS, useHotkeys, type Hotkey } from '@/lib/hotkeys';
import styles from './HotkeyBar.module.scss';

/**
 * Atajos de teclado: un botón «?» discreto (o la tecla ?) abre la hoja completa.
 * Los atajos siguen activos aunque no se muestre la leyenda.
 */
export function HotkeyBar({
  hotkeys: _hotkeys,
  enabled = true,
  boton = true,
}: {
  hotkeys: Hotkey[];
  enabled?: boolean;
  /** Sin el botón «?» visible: la hoja se abre con la tecla ? o desde el menú de la caja. */
  boton?: boolean;
}) {
  const [helpOpen, setHelpOpen] = useState(false);

  useHotkeys(
    [
      {
        keys: '?',
        label: 'Leyenda',
        match: (e) => e.key === '?' || (e.key === '/' && e.shiftKey),
        run: () => setHelpOpen((v) => !v),
      },
      {
        keys: 'Esc',
        label: 'Cerrar',
        whileTyping: true,
        hidden: true,
        match: (e) => e.key === 'Escape' && helpOpen,
        run: () => setHelpOpen(false),
      },
    ],
    enabled
  );

  const groups = useMemo(() => {
    const map = new Map<string, typeof GLOBAL_HOTKEYS>();
    for (const hk of GLOBAL_HOTKEYS) {
      const list = map.get(hk.scope) ?? [];
      list.push(hk);
      map.set(hk.scope, list);
    }
    return [...map.entries()];
  }, []);

  return (
    <>
      {boton ? (
        <button
          type="button"
          className={styles.helpButton}
          aria-label="Atajos de teclado"
          aria-expanded={helpOpen}
          title="Atajos de teclado (?)"
          onClick={() => setHelpOpen((v) => !v)}
        >
          ?
        </button>
      ) : null}

      {helpOpen ? (
        <div
          className={styles.overlay}
          role="dialog"
          aria-modal="true"
          aria-label="Leyenda de atajos"
          onClick={() => setHelpOpen(false)}
        >
          <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
            <h2>Leyenda</h2>
            {groups.map(([scope, items]) => (
              <section key={scope} className={styles.group}>
                <h3>{scope}</h3>
                <ul className={styles.grid}>
                  {items.map((hk) => (
                    <li key={`${scope}-${hk.keys}-${hk.label}`}>
                      <kbd>{hk.keys}</kbd>
                      {hk.label}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
