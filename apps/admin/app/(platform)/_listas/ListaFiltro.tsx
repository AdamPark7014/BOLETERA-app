'use client';

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { V4Icon, V4SrOnly, type V4GlyphName } from '@boletera/ui';
import styles from './ListaFiltro.module.scss';

export type OpcionFiltro = { value: string; label: string };

/**
 * Filtro de una lista: un botón con el nombre del criterio y, abierto, una lista de opciones. Teclado completo
 * (flechas, Inicio/Fin, Enter, Esc, letra inicial). En el teléfono la lista sube como hoja desde abajo.
 * La primera opción es «todos» y no marca el filtro como activo.
 */
export function ListaFiltro({
  etiqueta,
  icono,
  valor,
  opciones,
  onChange,
  className,
  compacto,
}: {
  etiqueta: string;
  icono: V4GlyphName;
  valor: string;
  opciones: readonly OpcionFiltro[];
  onChange: (valor: string) => void;
  className?: string;
  /** En el teléfono quita el ícono para que tres filtros quepan en una fila. */
  compacto?: boolean;
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  const indiceActual = Math.max(
    0,
    opciones.findIndex((o) => o.value === valor)
  );
  const elegida = opciones[indiceActual];
  const filtrando = indiceActual > 0;

  const cerrar = useCallback((devolverFoco: boolean) => {
    setAbierto(false);
    if (devolverFoco) boton.current?.focus();
  }, []);

  const elegir = (i: number) => {
    const o = opciones[i];
    if (o) onChange(o.value);
    cerrar(true);
  };

  // Abrir: la opción elegida queda activa y a la vista, y el foco pasa a la lista.
  useEffect(() => {
    if (!abierto) return;
    setActivo(indiceActual);
    lista.current?.focus();
    // Solo al abrir: elegir otra opción cierra la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    lista.current?.children[activo]?.scrollIntoView({ block: 'nearest' });
  }, [abierto, activo]);

  // Clic o toque fuera cierra sin mover el foco.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

  const alTeclear = (e: KeyboardEvent<HTMLUListElement>) => {
    const ultimo = opciones.length - 1;
    if (e.key === 'ArrowDown') setActivo((i) => Math.min(i + 1, ultimo));
    else if (e.key === 'ArrowUp') setActivo((i) => Math.max(i - 1, 0));
    else if (e.key === 'Home') setActivo(0);
    else if (e.key === 'End') setActivo(ultimo);
    else if (e.key === 'Enter' || e.key === ' ') elegir(activo);
    else if (e.key === 'Escape') cerrar(true);
    else if (e.key === 'Tab') cerrar(false);
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const letra = e.key.toLocaleLowerCase('es');
      const desde = opciones.findIndex(
        (o, i) => i > activo && o.label.toLocaleLowerCase('es').startsWith(letra)
      );
      const hallada =
        desde >= 0
          ? desde
          : opciones.findIndex((o) => o.label.toLocaleLowerCase('es').startsWith(letra));
      if (hallada >= 0) setActivo(hallada);
      else return;
    } else return;
    e.preventDefault();
  };

  return (
    <div
      ref={raiz}
      className={[styles.raiz, compacto ? styles.compacto : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      <button
        ref={boton}
        type="button"
        className={`${styles.boton} ${filtrando ? styles.activo : ''}`}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-controls={abierto ? `${id}-lista` : undefined}
        onClick={() => setAbierto((a) => !a)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setAbierto(true);
          }
        }}
      >
        <V4Icon name={icono} size={18} />
        <span className={styles.texto}>
          {filtrando ? <V4SrOnly>{`${etiqueta}: `}</V4SrOnly> : null}
          {filtrando ? elegida?.label : etiqueta}
        </span>
        <V4Icon name="caret-down" size={14} className={styles.caret} />
      </button>
      {abierto ? (
        <>
          <div className={styles.velo} aria-hidden="true" onClick={() => cerrar(false)} />
          <ul
            ref={lista}
            id={`${id}-lista`}
            role="listbox"
            tabIndex={-1}
            aria-label={etiqueta}
            aria-activedescendant={`${id}-o${activo}`}
            className={styles.lista}
            onKeyDown={alTeclear}
          >
            {opciones.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-o${i}`}
                role="option"
                aria-selected={i === indiceActual}
                className={`${styles.opcion} ${i === activo ? styles.enfocada : ''} ${i === indiceActual ? styles.elegida : ''}`}
                onPointerEnter={() => setActivo(i)}
                onClick={() => elegir(i)}
              >
                <span>{o.label}</span>
                {i === indiceActual ? <V4Icon name="check" size={16} /> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
