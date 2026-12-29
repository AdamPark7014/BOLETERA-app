'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { V4Avatar, V4Button, V4Card, V4Icon, V4Skeleton, V4SrOnly } from '@boletera/ui';
import styles from './panel.module.scss';
import { useHoja } from './useHoja';

export { styles as panel };

/** Enlace de regreso sobre el título de una pantalla que cuelga de otra. */
export function Volver({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={styles.volver}>
      <V4Icon name="caret-left" size={16} />
      {children}
    </Link>
  );
}

/** Tarjeta con título, nota y acción a la derecha. `plana` quita el relleno inferior (tablas que llegan al borde). */
export function Tarjeta({
  titulo,
  nota,
  accion,
  children,
  plana,
  etiqueta,
  className,
  id,
  desplegable,
}: {
  id?: string;
  /** Convierte la tarjeta en un plegable cerrado: el texto es lo que se ve en la cabecera. */
  desplegable?: string;
  titulo?: ReactNode;
  nota?: ReactNode;
  accion?: ReactNode;
  children: ReactNode;
  plana?: boolean;
  etiqueta?: string;
  className?: string;
}) {
  return (
    <V4Card
      id={id}
      className={`${styles.tarjeta ?? ''} ${plana ? (styles.tarjetaPlana ?? '') : ''} ${className ?? ''}`}
      aria-label={etiqueta ?? (typeof titulo === 'string' ? titulo : undefined)}
    >
      {desplegable ? (
        <details className={styles.plegable}>
          <summary>
            {desplegable}
            <V4Icon name="caret-down" size={18} />
          </summary>
          {children}
        </details>
      ) : null}
      {!desplegable && (titulo || nota || accion) ? (
        <header className={styles.cabeza}>
          {titulo ? <h2 className={styles.titulo}>{titulo}</h2> : <span />}
          {nota ? <p className={styles.nota}>{nota}</p> : null}
          {accion}
        </header>
      ) : null}
      {desplegable ? null : children}
    </V4Card>
  );
}

/** Banda de cifras grandes. `columnas` es lo que cabe a escritorio. */
export function Cifras({
  columnas,
  children,
  pie,
  etiqueta,
  parejas = false,
}: {
  columnas: 2 | 3 | 4;
  /** Panel nuevo, en teléfono: de dos en dos. Solo para cifras cortas. */
  parejas?: boolean;
  children: ReactNode;
  pie?: ReactNode;
  etiqueta: string;
}) {
  return (
    <V4Card className={`${styles.tarjeta ?? ''}`} aria-label={etiqueta}>
      <div
        className={styles.cifras}
        data-parejas={parejas ? '' : undefined}
        style={{ '--columnas': columnas } as CSSProperties}
      >
        {children}
      </div>
      {pie}
    </V4Card>
  );
}

/** Lleva la vista a la primera lista que exista con alguno de esos ids. */
export function irAlListado(...ids: string[]) {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) {
      const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
      return;
    }
  }
}

export function Cifra({
  etiqueta,
  valor,
  nota,
  aviso,
  href,
  onAbrir,
  ancla,
}: {
  etiqueta: string;
  valor: ReactNode;
  nota?: ReactNode;
  aviso?: boolean;
  /** La cifra abre la lista de donde sale (enlace). */
  href?: string;
  /** La cifra abre la lista de donde sale (acción en la misma pantalla). */
  onAbrir?: () => void;
  /** La cifra baja a la lista (id) de esta misma pantalla. */
  ancla?: string;
}) {
  const abrir = onAbrir ?? (ancla ? () => irAlListado(ancla) : undefined);
  return (
    <div className={`${styles.cifra ?? ''} ${aviso ? (styles.cifraAviso ?? '') : ''}`}>
      <span className={styles.cifraEtiqueta}>{etiqueta}</span>
      <span className={styles.cifraValor}>
        {href ? (
          <Link href={href} className={styles.cifraEnlace}>
            {valor}
            <V4SrOnly>, {etiqueta}: abrir la lista</V4SrOnly>
          </Link>
        ) : abrir ? (
          <button type="button" className={styles.cifraEnlace} onClick={abrir}>
            {valor}
            <V4SrOnly>, {etiqueta}: abrir la lista</V4SrOnly>
          </button>
        ) : (
          valor
        )}
      </span>
      {nota ? <span className={styles.cifraNota}>{nota}</span> : null}
    </div>
  );
}

/** Cifras menores bajo la banda grande. */
export function Franja({ columnas, children }: { columnas: 2 | 3; children: ReactNode }) {
  return (
    <div className={styles.franja} style={{ '--columnas': columnas } as CSSProperties}>
      {children}
    </div>
  );
}

export function FranjaCelda({ etiqueta, valor }: { etiqueta: string; valor: ReactNode }) {
  return (
    <div className={styles.franjaCelda}>
      <span>{etiqueta}</span>
      <strong>{valor}</strong>
    </div>
  );
}

export function iniciales(nombre: string): string {
  const partes = nombre
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    // «Supervisor de taquilla» es ST, no SD.
    .filter((p, i) => i === 0 || !/^(de|del|la|las|los|el|y)$/i.test(p));
  const dos = (partes.length > 1 ? [partes[0], partes[1]] : [partes[0] ?? '?']).map(
    (p) => p?.[0] ?? ''
  );
  return dos.join('').toUpperCase().slice(0, 2) || '?';
}

export function Persona({
  nombre,
  apoyo,
  size = 40,
}: {
  nombre: string;
  apoyo?: ReactNode;
  size?: number;
}) {
  return (
    <div className={styles.persona}>
      <V4Avatar initials={iniciales(nombre)} size={size} />
      <div className={styles.personaTextos}>
        <strong>{nombre}</strong>
        {apoyo ? <span>{apoyo}</span> : null}
      </div>
    </div>
  );
}

export function Buscador({
  valor,
  onChange,
  etiqueta,
  placeholder,
}: {
  valor: string;
  onChange: (valor: string) => void;
  etiqueta: string;
  placeholder: string;
}) {
  return (
    <label className={styles.buscar}>
      <V4Icon name="magnifying-glass" size={18} />
      <input
        type="search"
        value={valor}
        placeholder={placeholder}
        aria-label={etiqueta}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Aviso({
  tono,
  titulo,
  children,
}: {
  tono?: 'ok' | 'malo' | 'atencion';
  titulo?: ReactNode;
  children?: ReactNode;
}) {
  const clase =
    tono === 'ok'
      ? styles.avisoOk
      : tono === 'malo'
        ? styles.avisoMalo
        : tono === 'atencion'
          ? styles.avisoAtencion
          : '';
  return (
    <p
      className={`${styles.aviso ?? ''} ${clase ?? ''}`}
      role={tono === 'malo' ? 'alert' : 'status'}
    >
      <span>
        {titulo ? <strong>{titulo}</strong> : null}
        {children}
      </span>
    </p>
  );
}

/** Esqueleto de una tarjeta mientras carga. */
export function Esqueleto({ filas = 4, etiqueta }: { filas?: number; etiqueta: string }) {
  return (
    <V4Card className={styles.tarjeta} aria-busy="true" aria-label={etiqueta}>
      <div className={styles.cabeza}>
        <V4Skeleton width={160} height={20} />
      </div>
      <div className={styles.esqueleto}>
        {Array.from({ length: filas }, (_, i) => (
          <V4Skeleton key={i} height={40} radius={12} />
        ))}
      </div>
    </V4Card>
  );
}

/** Valor que se actualiza `ms` después de dejar de cambiar (búsquedas que consultan la API). */
export function useRetraso<T>(valor: T, ms = 300): T {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

/**
 * Diálogo modal del panel: en escritorio centrado, en el teléfono una hoja que sube desde abajo. El foco entra y se
 * queda dentro, Esc cierra, y al cerrar el foco vuelve a lo que lo abrió. `ocupado` impide cerrarlo a medias.
 */
export function Dialogo({
  abierto,
  titulo,
  descripcion,
  onCerrar,
  ocupado,
  pie,
  children,
}: {
  abierto: boolean;
  titulo: string;
  descripcion?: ReactNode;
  onCerrar: () => void;
  ocupado?: boolean;
  pie?: ReactNode;
  children?: ReactNode;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = () => {
    if (!ocupado) onCerrar();
  };
  useHoja(abierto, () => cerrar.current(), raiz);
  const tituloId = useId();
  if (!abierto) return null;
  return (
    <>
      <div className={styles.velo} aria-hidden="true" onClick={() => cerrar.current()} />
      <div
        ref={raiz}
        className={styles.dialogo}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
      >
        <div className={styles.dialogoCabeza}>
          <div>
            <h2 id={tituloId}>{titulo}</h2>
            {descripcion ? <p>{descripcion}</p> : null}
          </div>
          <V4Button
            variant="ghost"
            iconOnly
            aria-label="Cerrar"
            disabled={ocupado}
            onClick={() => cerrar.current()}
          >
            <V4Icon name="x" size={18} />
          </V4Button>
        </div>
        <div className={styles.dialogoCuerpo}>{children}</div>
        {pie ? <div className={styles.dialogoPie}>{pie}</div> : null}
      </div>
    </>
  );
}

/** Contador con − y + (cupo, usos, plazos). El valor se ve entre los dos botones; los topes bloquean el botón. */
export function Contador({
  etiqueta,
  valor,
  min,
  max,
  sufijo,
  onCambio,
}: {
  etiqueta: string;
  /** `null` = sin valor (se ve «—»): el primer toque de + parte del mínimo. */
  valor: number | null;
  min: number;
  max: number | null;
  sufijo?: string;
  onCambio: (n: number) => void;
}) {
  return (
    <div className={styles.paso} role="group" aria-label={etiqueta}>
      <button
        type="button"
        aria-label={`Bajar ${etiqueta}`}
        disabled={valor == null || valor <= min}
        onClick={() => onCambio(Math.max(min, (valor ?? min) - 1))}
      >
        <V4Icon name="minus" size={16} />
      </button>
      <output aria-live="polite">
        {valor == null ? '—' : valor}
        {valor != null && sufijo ? ` ${sufijo}` : ''}
      </output>
      <button
        type="button"
        aria-label={`Subir ${etiqueta}`}
        disabled={max != null && valor != null && valor >= max}
        onClick={() =>
          onCambio(valor == null ? min : max == null ? valor + 1 : Math.min(max, valor + 1))
        }
      >
        <V4Icon name="plus" size={16} />
      </button>
    </div>
  );
}
