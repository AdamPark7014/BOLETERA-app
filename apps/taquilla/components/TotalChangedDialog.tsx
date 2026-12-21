'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { TotalChangedPrompt } from '@boletera/shared';
import base from './Dialog.module.scss';
import styles from './TotalChangedDialog.module.scss';

/** Tiempo en que los botones no responden: un Enter repetido de la venta no debe confirmar el total sin leerlo. */
const READ_GUARD_MS = 600;

/**
 * «El total cambió»: antes y ahora, confirmar antes de cobrar (409 `ORDER_TOTAL_CHANGED`).
 *
 * Todos los textos vienen de `totalChangedPrompt` en `@boletera/shared`; aquí solo se pintan. Mientras está abierto no se
 * puede cobrar otra vez ni cambiar la venta: es modal, el foco no sale de sus dos botones y Esc solo cancela cuando no
 * hay nada que devolver (con la terminal ya cobrada, cancelar manda a «Devuelve $X al cliente» y no se hace por accidente).
 */
export function TotalChangedDialog({
  prompt,
  onConfirm,
  onCancel,
}: {
  prompt: TotalChangedPrompt | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!prompt) return undefined;
    setReady(false);
    confirmRef.current?.focus();
    const wait = setTimeout(() => setReady(true), READ_GUARD_MS);
    // El foco no sale del diálogo aunque algo más intente tomarlo (campo de la venta, búsqueda…).
    const onFocusIn = (e: FocusEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        confirmRef.current?.focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      clearTimeout(wait);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [prompt]);

  if (!prompt) return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Las teclas son de este diálogo: la pantalla de venta de abajo no las ve.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (prompt && prompt.refundOnCancel == null && ready) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const buttons = Array.from(
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []
    );
    if (!buttons.length) return;
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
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
      <div className={`${base.dialog} ${styles.dialog}`}>
        <h2 id={titleId} className={base.title}>
          {prompt.title}
        </h2>
        <div id={bodyId} className={styles.lines}>
          {prompt.lines.map((line, i) => (
            <p key={i} className={styles.line}>
              {line}
            </p>
          ))}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancel}
            aria-disabled={!ready}
            onClick={() => ready && onCancel()}
          >
            {prompt.cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`${base.primary} ${styles.confirm}`}
            aria-disabled={!ready}
            onClick={() => ready && onConfirm()}
          >
            {prompt.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
