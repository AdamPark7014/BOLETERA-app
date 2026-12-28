'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Ico } from './iconos';

/**
 * Filtros: columna fija en pantallas anchas; en teléfono y tableta, un panel que sube desde abajo. Los filtros son
 * enlaces y el panel se queda abierto mientras se eligen.
 */
export function PanelFiltros({
  filtros,
  activos,
  total,
  orden,
  children,
}: {
  filtros: ReactNode;
  activos: number;
  total: number;
  orden: ReactNode;
  children: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  const cuenta = `${total.toLocaleString('es-MX')} ${total === 1 ? 'evento' : 'eventos'}`;

  useEffect(() => {
    if (!abierto) return;
    const volver = boton.current;
    const salir = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('keydown', salir);
    document.body.style.overflow = 'hidden';
    cerrar.current?.focus();
    return () => {
      document.removeEventListener('keydown', salir);
      document.body.style.overflow = '';
      volver?.focus();
    };
  }, [abierto]);

  return (
    <div className="l-res w">
      <aside
        className={abierto ? 'l-filtros abierto' : 'l-filtros'}
        id="filtros"
        data-activos={activos}
        aria-label="Filtros"
      >
        <div className="l-f-top">
          <strong>Filtros</strong>
          <button
            ref={cerrar}
            type="button"
            className="hdr-ic"
            aria-label="Cerrar filtros"
            onClick={() => setAbierto(false)}
          >
            <Ico id="x" />
          </button>
        </div>
        <div className="l-f-cuerpo">{filtros}</div>
        <div className="l-f-pie">
          <Link href="/buscar" className="btn btn-linea">
            Limpiar
          </Link>
          <button type="button" className="btn btn-oro" onClick={() => setAbierto(false)}>
            Ver {cuenta}
          </button>
        </div>
      </aside>
      {abierto ? <div className="l-velo" onClick={() => setAbierto(false)} /> : null}
      <div className="l-salida">
        <div className="l-barra">
          <button
            ref={boton}
            type="button"
            className="btn btn-linea btn-ch"
            id="abrir-f"
            aria-controls="filtros"
            aria-expanded={abierto}
            onClick={() => setAbierto(true)}
          >
            <Ico id="filtros" />
            {activos ? `Filtros (${activos})` : 'Filtros'}
          </button>
          {orden}
        </div>
        {children}
      </div>
    </div>
  );
}
