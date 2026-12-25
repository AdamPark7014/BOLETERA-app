'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { money } from '@/lib/cash';
import base from './Dialog.module.scss';
import styles from './VentaSinRedDialog.module.scss';

/** Un Enter repetido del cobro no debe cerrar el aviso sin leerlo. */
const READ_GUARD_MS = 600;

export interface VentaSinRed {
  total: number;
  /** Cambio en efectivo que se le debe al cliente. */
  cambio: number;
  detalle: string;
}

/**
 * La venta se guardó sin red: se queda en pantalla hasta que el cajero lo confirme (antes era un aviso de cuatro
 * segundos). Sin registro en el servidor no hay boletos: nada se imprime ni se entrega.
 */
export function VentaSinRedDialog({
  venta,
  onClose,
  onVerPendientes,
}: {
  venta: VentaSinRed | null;
  onClose: () => void;
  onVerPendientes: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const okRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!venta) return undefined;
    setReady(false);
    okRef.current?.focus();
    const wait = setTimeout(() => setReady(true), READ_GUARD_MS);
    const onFocusIn = (e: FocusEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        okRef.current?.focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      clearTimeout(wait);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [venta]);

  if (!venta) return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Las teclas son de este aviso: la venta de abajo no las ve.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (ready) onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const botones = Array.from(
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []
    );
    const primero = botones[0];
    const ultimo = botones[botones.length - 1];
    if (!primero || !ultimo) return;
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  }

  return (
    <div
      ref={rootRef}
      className={base.overlay}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onKeyDown={onKeyDown}
    >
      <div className={base.dialog}>
        <h2 id={titleId} className={base.title}>
          Venta guardada sin red
        </h2>
        <div id={bodyId} className={styles.cuerpo}>
          <p className={styles.alto}>No imprimas ni entregues boletos todavía.</p>
          <p className={styles.total}>{money(venta.total)}</p>
          {venta.detalle ? <p className={styles.detalle}>{venta.detalle}</p> : null}
          {venta.cambio > 0 ? (
            <p className={styles.cambio}>
              <span>Cambio a entregar</span>
              <b>{money(venta.cambio)}</b>
            </p>
          ) : null}
          <p className={styles.detalle}>
            Sube sola al volver la red. Si el servidor no la acepta, aparece en «Por revisar».
          </p>
        </div>
        <div className={base.actions}>
          <button type="button" aria-disabled={!ready} onClick={() => ready && onVerPendientes()}>
            Ver pendientes
          </button>
          <button
            ref={okRef}
            type="button"
            className={base.primary}
            aria-disabled={!ready}
            onClick={() => ready && onClose()}
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
