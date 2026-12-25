'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import base from './Dialog.module.scss';
import styles from './ConfirmarCobroDialog.module.scss';

/** Sin responder hasta pasado este tiempo: ni el segundo toque de un doble toque ni un Enter repetido cobran. */
export const ESPERA_CONFIRMAR_MS = 450;

export type ResumenDeCobro = {
  total: string;
  /** «2 boletos». */
  boletos: string;
  /** Zona y lugares, un renglón por dato: «Luneta Derecha», «Fila A · asientos 1 y 2». */
  lugares: string[];
  /** «Efectivo», «Terminal»… */
  pago: string;
  /** «Recibe $2,000», «Cambio $100»… */
  importes: { etiqueta: string; valor: string }[];
  /** El cambio a entregar, cuando lo hay: se pinta enorme. */
  cambio?: string;
  nota?: string;
  /** Texto del botón que sí cobra. */
  accion: string;
};

/**
 * Paso de confirmación de «Cobrar» (25-12: a 1180 un solo toque cobraba). Muestra total, lugares y forma de pago y
 * cobra con un segundo toque en OTRA parte de la pantalla: la hoja se ancla arriba y sus botones quedan a media altura,
 * lejos de todos los «Cobrar» (que viven abajo). El fondo no cierra nada: un doble toque se queda aquí sin efecto.
 */
export function ConfirmarCobroDialog({
  resumen,
  onConfirm,
  onCancel,
}: {
  resumen: ResumenDeCobro;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const usado = useRef(false);
  const [listo, setListo] = useState(false);

  // Si cambia lo que se va a cobrar con la hoja abierta (llega la cotización), la espera vuelve a empezar.
  const huella = JSON.stringify([
    resumen.total,
    resumen.lugares,
    resumen.pago,
    resumen.importes,
    resumen.cambio,
  ]);
  useEffect(() => {
    setListo(false);
    const espera = setTimeout(() => setListo(true), ESPERA_CONFIRMAR_MS);
    return () => clearTimeout(espera);
  }, [huella]);

  useEffect(() => {
    confirmRef.current?.focus({ preventScroll: true });
    // El foco no sale de la hoja aunque algo más intente tomarlo (campo de la venta, búsqueda…).
    const onFocusIn = (e: FocusEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        confirmRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  function confirmar() {
    if (!listo || usado.current) return;
    usado.current = true;
    onConfirm();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Las teclas son de esta hoja: la venta de abajo no las ve.
    e.stopPropagation();
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const botones = Array.from(
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []
    );
    if (!botones.length) return;
    const primero = botones[0]!;
    const ultimo = botones[botones.length - 1]!;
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
      className={`${base.overlay} ${styles.velo}`}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onKeyDown={onKeyDown}
      data-confirmar-cobro=""
    >
      <div className={`${base.dialog} ${styles.hoja}`}>
        <h2 id={titleId} className={base.title}>
          Confirma el cobro
        </h2>
        <p className={styles.total}>
          <span>Total con cargos e IVA</span>
          <strong>{resumen.total}</strong>
        </p>
        <div id={bodyId} className={styles.datos}>
          <dl>
            <div>
              <dt>{resumen.boletos}</dt>
              <dd>
                {resumen.lugares.map((l, i) => (
                  <span key={i}>{l}</span>
                ))}
              </dd>
            </div>
            <div>
              <dt>Forma de pago</dt>
              <dd>
                <b>{resumen.pago}</b>
              </dd>
            </div>
            {resumen.importes.map((x) => (
              <div key={x.etiqueta}>
                <dt>{x.etiqueta}</dt>
                <dd>{x.valor}</dd>
              </div>
            ))}
          </dl>
          {resumen.nota ? <p className={styles.nota}>{resumen.nota}</p> : null}
        </div>
        {resumen.cambio ? (
          <p className={styles.cambio} data-cambio="">
            <span>Cambio a entregar</span>
            <strong>{resumen.cambio}</strong>
          </p>
        ) : null}
        <div className={styles.acciones}>
          <button
            ref={confirmRef}
            type="button"
            className={styles.confirmar}
            aria-disabled={!listo}
            onClick={confirmar}
          >
            {resumen.accion}
          </button>
          <button type="button" className={styles.volver} onClick={() => listo && onCancel()}>
            Volver a la venta
          </button>
        </div>
      </div>
    </div>
  );
}
