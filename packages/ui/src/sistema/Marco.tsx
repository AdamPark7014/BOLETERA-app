'use client';

import type { ComponentType, CSSProperties, ReactNode } from 'react';
import { Glifo, type NombreGlifo } from './Glifo';
import { Icono3D } from './Icono3D';
import { PLACA_BT } from './marca';
import type { Tema } from './tema';
import './sistema.scss';

export type ItemNav = {
  href: string;
  texto: string;
  glifo: NombreGlifo;
  activo?: boolean;
  /** Barra lateral y riel alto (tableta de pie): ahí hay lugar; en el teléfono se llega por «Más». */
  soloLateral?: boolean;
  /** En la barra del teléfono, cuando ahí se enciende otra que en la lateral. */
  activoCorto?: boolean;
  /** Ícono 3D del módulo (`iconos-v5`) en vez del trazo; añade la clase `m-<ícono>` para su color. */
  icono?: string;
};

export type Persona = {
  iniciales: string;
  nombre: string;
  puesto: string;
  /** A dónde lleva tocar la persona (perfil o Más). */
  href?: string;
  /** O abre algo sin salir de la pantalla (el «Más» de la caja). */
  alTocar?: () => void;
};

/** La app pasa su `Link` (next/link) para que la navegación no recargue; sin él, un `<a>`. */
export type Enlace = ComponentType<{
  href: string;
  className?: string;
  'aria-current'?: 'page';
  children: ReactNode;
}>;

const Ancla: Enlace = ({ href, children, ...resto }) => (
  <a href={href} {...resto}>
    {children}
  </a>
);

function enlaces(items: readonly ItemNav[], Link: Enlace, clase?: string) {
  return items.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      className={
        [clase, item.soloLateral && clase ? 'extra' : '', item.icono ? `m-${item.icono}` : '']
          .filter(Boolean)
          .join(' ') || undefined
      }
      aria-current={item.activo ? 'page' : undefined}
    >
      {item.icono ? (
        <Icono3D id={item.icono} tam={28} />
      ) : (
        <Glifo nombre={item.glifo} peso={item.activo ? 'fill' : 'regular'} />
      )}
      <span>{item.texto}</span>
    </Link>
  ));
}

/**
 * Armazón del sistema único: barra inferior en teléfono, riel en tableta, barra lateral desde 1200.
 * `sinBarra` quita la barra inferior (venta y cobro, que tienen su propio pie).
 */
export function Marco({
  tema,
  items,
  persona,
  Link = Ancla,
  sinBarra = false,
  clase,
  matiz,
  extraNav,
  pie,
  children,
}: {
  tema: Tema;
  items: readonly ItemNav[];
  persona: Persona;
  Link?: Enlace;
  sinBarra?: boolean;
  clase?: string;
  /** Matiz (0–359) del arte del evento para la rampa de zonas. */
  matiz?: number | null;
  /** Botones extra al pie del riel y la barra lateral (tema, salir…). */
  extraNav?: ReactNode;
  /** Lo que va fijo fuera del contenido (barra de cobro, diálogos). */
  pie?: ReactNode;
  children: ReactNode;
}) {
  const cortos = items
    .filter((item) => !item.soloLateral)
    .map((item) => (item.activoCorto == null ? item : { ...item, activo: item.activoCorto }));
  // Con la sección propia a la vista, «Más» ya no se marca: una sola encendida.
  const enLateral = items.some((item) => item.soloLateral && item.activo);
  const largos = enLateral
    ? items.map((item) => (item.soloLateral ? item : { ...item, activo: false }))
    : items;
  const estilo = matiz == null ? undefined : ({ '--ev-h': String(matiz) } as CSSProperties);
  const yo = (
    <>
      <span className="av" aria-hidden="true">
        {persona.iniciales}
      </span>
      <span>
        <b>{persona.nombre}</b>
        <span>{persona.puesto}</span>
      </span>
    </>
  );
  return (
    <div
      className={['bts', clase, sinBarra ? 'sin-barra' : ''].filter(Boolean).join(' ')}
      data-tema={tema}
      style={estilo}
    >
      <nav className="riel marco-nav" aria-label="Navegación">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PLACA_BT} alt="Black Ticket" width={56} height={40} />
        {enlaces(largos, Link, 'it')}
        <div className="pie-nav">
          {extraNav}
          {persona.alTocar ? (
            <button
              type="button"
              className="av"
              aria-label={`${persona.iniciales}, ${persona.nombre}: más opciones`}
              onClick={persona.alTocar}
            >
              {persona.iniciales}
            </button>
          ) : (
            <span className="av" role="img" aria-label={persona.nombre}>
              {persona.iniciales}
            </span>
          )}
        </div>
      </nav>
      <nav className="lateral marco-nav" aria-label="Navegación">
        <div className="marca">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PLACA_BT} alt="" width={48} height={32} />
          <b>Black Ticket</b>
        </div>
        {enlaces(largos, Link, 'it')}
        <div className="pie-nav">
          {extraNav}
          {persona.href ? (
            <Link href={persona.href} className="yo">
              {yo}
            </Link>
          ) : persona.alTocar ? (
            <button type="button" className="yo" onClick={persona.alTocar}>
              {yo}
            </button>
          ) : (
            <div className="yo">{yo}</div>
          )}
        </div>
      </nav>
      {/* Alrededor de una pantalla que ya trae su contenido solo va la barra: un segundo <main> repetía el id. */}
      {children == null ? null : (
        <main id="contenido-principal" tabIndex={-1}>
          {children}
        </main>
      )}
      {pie}
      {sinBarra ? null : (
        <div className="tabz">
          <nav className="tabbar" aria-label="Navegación">
            {enlaces(cortos, Link)}
          </nav>
        </div>
      )}
    </div>
  );
}
