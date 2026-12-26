'use client';

import '@boletera/ui/src/styles/v4.scss';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { refundScreenTexts } from '@boletera/shared';
import { V4Root, type V4Theme } from '@boletera/ui';
import { money } from '@/lib/cash';
import {
  getPendingRefundsServerSnapshot,
  getPendingRefundsSnapshot,
  resolveRefund,
  subscribePendingRefunds,
} from '@/lib/pending-refunds';
import {
  DEVOLUCION_SIN_GUARDAR,
  apartadasAlGerente,
  esDevolucionDeCaja,
  listarCongeladas,
  noSeGuardo,
} from '@/lib/cobro-terminal';
import { CONGELADAS_EVENT, reabrirDevolucion } from '@/lib/terminal-aparato';
import { DevolucionDeCaja } from './sistema/DevolucionDeCaja';
import { TEMA_KEY } from './v5/tema-key';
import styles from './PendingRefundScreen.module.scss';

/** Tiempo en que el botón no responde: un Enter repetido de la venta no debe cerrar la devolución sin leerla. */
const READ_GUARD_MS = 800;

function savedTheme(): V4Theme {
  try {
    return window.localStorage.getItem(TEMA_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** El título sale de `refundScreenTexts`; el monto se parte de él solo para pintarlo más grande (el texto no cambia). */
function TitleWithAmount({ title, amount }: { title: string; amount: string }) {
  const at = title.indexOf(amount);
  if (at < 0) return <>{title}</>;
  return (
    <>
      <span className={styles.titleSide}>{title.slice(0, at).trim()}</span>{' '}
      <span className={styles.amount}>{amount}</span>{' '}
      <span className={styles.titleSide}>{title.slice(at + amount.length).trim()}</span>
    </>
  );
}

/**
 * «Devuelve $X al cliente»: pantalla completa y bloqueante (21-12-2026). Sale cuando el servidor dice que el dinero entró
 * y los boletos no se emitieron (`SETTLEMENT_REFUND_REQUIRED`) o cuando el cajero cancela porque el total cambió con la
 * terminal ya cobrada. Vive en el layout: cubre TODAS las rutas, sigue ahí al recargar o cerrar la pestaña (`localStorage`)
 * y solo se va con «Ya lo devolví». No dice «vendido», no muestra boletos ni imprime nada. Si hay varias, de una en una.
 */
export function PendingRefundScreen() {
  const list = useSyncExternalStore(
    subscribePendingRefunds,
    getPendingRefundsSnapshot,
    getPendingRefundsServerSnapshot
  );
  // Las que «Lo resuelve el gerente» apartó no tapan la caja: se avisan arriba hasta que salgan en un corte.
  const [apartadas, setApartadas] = useState<string[]>([]);
  useEffect(() => {
    const leer = () => setApartadas(apartadasAlGerente(listarCongeladas(localStorage)));
    leer();
    window.addEventListener(CONGELADAS_EVENT, leer);
    window.addEventListener('storage', leer);
    return () => {
      window.removeEventListener(CONGELADAS_EVENT, leer);
      window.removeEventListener('storage', leer);
    };
  }, [list]);
  const delante = apartadas.length ? list.filter((r) => !apartadas.includes(r.id)) : list;
  const aparte = apartadas.length ? list.filter((r) => apartadas.includes(r.id)) : [];
  const current = delante[0] ?? null;
  const total = delante.length;

  const titleId = useId();
  const bodyId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState<V4Theme>('light');
  const [ready, setReady] = useState(false);
  const currentId = current?.id ?? null;
  const shown = currentId != null;

  // La pantalla no deja desplazar la venta de atrás.
  useEffect(() => {
    if (!shown) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [shown]);

  // Cada devolución: tema guardado, foco en el botón y unos instantes para leerla antes de poder cerrarla.
  useEffect(() => {
    if (currentId == null) return undefined;
    setTheme(savedTheme());
    setReady(false);
    buttonRef.current?.focus();
    const wait = setTimeout(() => setReady(true), READ_GUARD_MS);
    // El foco no sale de la pantalla aunque la venta de atrás intente tomarlo (campo de búsqueda, reset de la venta…).
    const onFocusIn = (e: FocusEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      clearTimeout(wait);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [currentId]);

  if (!current) {
    return aparte.length ? (
      <div
        role="status"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 300,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 16px',
          background: '#7a1220',
          color: '#fff',
          fontSize: 16,
        }}
      >
        <b>
          Por devolver {money(aparte.reduce((s, r) => s + r.amount, 0))} · lo resuelve el gerente
        </b>
        <button
          type="button"
          onClick={() => reabrirDevolucion(aparte[0].id)}
          style={{
            minHeight: 48,
            padding: '0 20px',
            borderRadius: 12,
            border: '1px solid #fff',
            background: 'transparent',
            color: 'inherit',
            fontSize: 16,
          }}
        >
          Ver
        </button>
      </div>
    ) : null;
  }
  // Sistema único: lo cobrado sin boleto pide la referencia y deja salida al gerente.
  if (esDevolucionDeCaja(current.id)) {
    return <DevolucionDeCaja key={current.id} devolucion={current} cuantas={total} theme={theme} />;
  }

  const texts = refundScreenTexts(current, money);
  const amountText = money(current.amount);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Las teclas son de esta pantalla: ni los atajos de la venta ni otras pantallas las reciben.
    e.stopPropagation();
    if (e.key === 'Tab' || e.key === 'Escape' || e.repeat) e.preventDefault();
  }

  function done() {
    if (!ready || !current) return;
    setReady(false);
    resolveRefund(current.id);
  }

  return (
    <V4Root theme={theme} className={styles.overlay}>
      <div
        ref={rootRef}
        className={styles.frame}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={onKeyDown}
      >
        <div className={styles.scroll}>
          <section className={styles.card}>
            <div className={styles.head}>
              <span className={styles.glyph} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor">
                  <path
                    d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              {total > 1 ? <span className={styles.count}>1 de {total}</span> : null}
            </div>

            <h1 id={titleId} className={styles.title}>
              <TitleWithAmount title={texts.title} amount={amountText} />
            </h1>

            <div id={bodyId} className={styles.body}>
              <p className={styles.lead}>{texts.lead}</p>
              {texts.folio ? <p className={styles.folio}>{texts.folio}</p> : null}
              {texts.lines.length ? (
                <ul className={styles.lines}>
                  {texts.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
              <p className={styles.warning}>{texts.warning}</p>
              {noSeGuardo(current.id) ? (
                <p className={styles.warning} role="alert">
                  {DEVOLUCION_SIN_GUARDAR}
                </p>
              ) : null}
            </div>
          </section>
        </div>

        <div className={styles.bar}>
          <button
            ref={buttonRef}
            type="button"
            className={styles.button}
            aria-disabled={!ready}
            onClick={done}
          >
            {texts.button}
          </button>
        </div>
      </div>
    </V4Root>
  );
}
