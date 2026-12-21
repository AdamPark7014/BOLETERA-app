'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { V4Button, V4Icon } from '@boletera/ui';
import own from './edit-sections.module.scss';

/** Tarjeta de un grupo de campos: título, una línea que dice para qué sirve y los campos en rejilla. */
export function Tarjeta({
  titulo,
  descripcion,
  ancho,
  children,
  accion,
}: {
  titulo: string;
  descripcion?: string;
  /** Ocupa las dos columnas cuando la pantalla las tiene. */
  ancho?: boolean;
  accion?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`${own.tarjeta} ${ancho ? own.tarjetaAncha : ''}`} aria-labelledby={id}>
      <header className={own.tarjetaCabeza}>
        <div>
          <h2 id={id} className={own.tarjetaTitulo}>
            {titulo}
          </h2>
          {descripcion ? <p className={own.tarjetaNota}>{descripcion}</p> : null}
        </div>
        {accion}
      </header>
      {children}
    </section>
  );
}

/** Interruptor v5: 44 × 26, dorado cuando está encendido. */
export function Interruptor({
  encendido,
  etiqueta,
  onChange,
  soloLectura,
}: {
  encendido: boolean;
  etiqueta: string;
  onChange: (siguiente: boolean) => void;
  soloLectura?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={encendido}
      aria-label={etiqueta}
      disabled={soloLectura}
      className={`${own.interruptor} ${encendido ? own.interruptorOn : ''}`}
      onClick={() => onChange(!encendido)}
    >
      <span className={own.perilla} />
    </button>
  );
}

/** Fila con su texto a la vista y el interruptor a la derecha. */
export function FilaInterruptor({
  etiqueta,
  pista,
  encendido,
  onChange,
  soloLectura,
}: {
  etiqueta: string;
  pista?: string;
  encendido: boolean;
  onChange: (siguiente: boolean) => void;
  soloLectura?: boolean;
}) {
  return (
    <div className={own.filaInterruptor}>
      <div className={own.filaTexto}>
        <p className={own.filaEtiqueta}>{etiqueta}</p>
        {pista ? <p className={own.filaPista}>{pista}</p> : null}
      </div>
      <Interruptor
        encendido={encendido}
        etiqueta={etiqueta}
        onChange={onChange}
        soloLectura={soloLectura}
      />
    </div>
  );
}

/** Casilla de una zona: toda la píldora se toca (44 px). */
export function Casilla({
  id,
  etiqueta,
  pista,
  marcada,
  onChange,
}: {
  id?: string;
  etiqueta: string;
  pista?: string;
  marcada: boolean;
  onChange: (marcada: boolean) => void;
}) {
  const generado = useId();
  const casillaId = id ?? generado;
  return (
    <label htmlFor={casillaId} className={own.casilla} data-marcada={marcada ? 'true' : undefined}>
      <input
        id={casillaId}
        type="checkbox"
        checked={marcada}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={own.casillaMarca} aria-hidden="true">
        <V4Icon name="check" size={14} />
      </span>
      <span className={own.casillaTexto}>
        <span>{etiqueta}</span>
        {pista ? <small>{pista}</small> : null}
      </span>
    </label>
  );
}

export type EstadoBarra = {
  tono: 'limpio' | 'cambios' | 'guardando' | 'ok' | 'error';
  texto: string;
};

/**
 * Barra de acción de cada pestaña: a la izquierda cómo van los cambios y a la derecha UNA acción principal.
 * Queda pegada abajo (sobre la barra del teléfono) para que el botón se vea sin bajar la página.
 */
export function BarraAccion({ estado, children }: { estado: EstadoBarra; children: ReactNode }) {
  return (
    <div className={own.barra} data-barra-accion="">
      <p
        className={own.barraEstado}
        data-tono={estado.tono}
        role={estado.tono === 'error' ? 'alert' : 'status'}
        aria-live="polite"
      >
        <span className={own.barraPunto} aria-hidden="true">
          {estado.tono === 'ok' ? <V4Icon name="check" size={12} /> : null}
        </span>
        <span>{estado.texto}</span>
      </p>
      <div className={own.barraAcciones}>{children}</div>
    </div>
  );
}

/**
 * Al enfocar un campo, que no quede debajo de la barra pegada (con el teclado del teléfono abierto la pantalla es
 * baja): sube la página lo justo para que termine 12 px arriba de la barra, sin sacar su inicio de la vista.
 * Va en `onFocusCapture` de la página; las pestañas de Artistas y Tipos quedan cubiertas porque cuelgan de ella.
 */
export function campoSobreLaBarra(evento: FocusEvent<HTMLElement>) {
  const campo = evento.target;
  if (!campo.matches('input, select, textarea')) return;
  // Un cuadro después: el teclado todavía está acomodando el visor.
  window.requestAnimationFrame(() => {
    const barra = document.querySelector<HTMLElement>('[data-barra-accion]');
    if (!barra || !campo.isConnected) return;
    const b = barra.getBoundingClientRect();
    const c = campo.getBoundingClientRect();
    if (b.height === 0 || c.height === 0) return;
    const sube = Math.min(c.bottom - (b.top - 12), c.top - 8);
    if (c.top < b.bottom && sube > 0) window.scrollBy({ top: sube, behavior: 'auto' });
  });
}

/** Diálogo nativo (`<dialog>`): capa superior, foco atrapado y Escape cierran sin código extra. */
export function Dialogo({
  titulo,
  descripcion,
  onCerrar,
  children,
  pie,
}: {
  titulo: string;
  descripcion?: string;
  onCerrar: () => void;
  children?: ReactNode;
  pie: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  const tituloId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previo = document.activeElement as HTMLElement | null;
    if (!el.open) el.showModal();
    // Al abrir, el foco va a lo que se espera tocar primero (`data-foco`) y no al botón de cerrar.
    el.querySelector<HTMLElement>('[data-foco]')?.focus();
    const alCancelar = (evento: Event) => {
      evento.preventDefault();
      cerrar.current();
    };
    el.addEventListener('cancel', alCancelar);
    return () => {
      el.removeEventListener('cancel', alCancelar);
      if (el.open) el.close();
      previo?.focus?.();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={own.dialogo}
      aria-labelledby={tituloId}
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) cerrar.current();
      }}
    >
      <div className={own.dialogoCuerpo}>
        <header className={own.dialogoCabeza}>
          <h2 id={tituloId}>{titulo}</h2>
          <V4Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Cerrar"
            onClick={() => cerrar.current()}
          >
            <V4Icon name="x" size={18} />
          </V4Button>
        </header>
        {descripcion ? <p className={own.dialogoNota}>{descripcion}</p> : null}
        {children}
        <footer className={own.dialogoPie}>{pie}</footer>
      </div>
    </dialog>
  );
}

/** Marca de qué lado de una tira que se desliza todavía hay más (para el desvanecido de los bordes). */
export function useBordesDeTira(ref: RefObject<HTMLElement | null>, clave: unknown) {
  const [bordes, setBordes] = useState({ izq: false, der: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () =>
      setBordes((actual) => {
        const izq = el.scrollLeft > 2;
        const der = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
        return actual.izq === izq && actual.der === der ? actual : { izq, der };
      });
    medir();
    el.addEventListener('scroll', medir, { passive: true });
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => {
      el.removeEventListener('scroll', medir);
      observador.disconnect();
    };
  }, [ref, clave]);
  return bordes;
}
