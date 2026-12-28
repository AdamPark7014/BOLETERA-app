import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import type { NombreVariante, Foto } from '@/lib/inicio/tipos';
import { partirTitulo } from '@/lib/inicio/datos';
import type { EventoVista } from '@/lib/tienda/grande';
import { clasesComunes as s } from '@/lib/tienda/hojas-grande';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Carril horizontal (teléfono) marcado como tal para que no cuente como desbordamiento de la página. */
export function Carril({
  children,
  etiqueta,
  className = '',
}: {
  children: ReactNode;
  etiqueta: string;
  className?: string;
}) {
  return (
    <ul className={`${s.carril} ${className}`} aria-label={etiqueta} data-scroll-x>
      {children}
    </ul>
  );
}

/** Foto de un evento o artista dentro de un marco. Sin foto libre pinta un cartel con su color y la fecha o el nombre. */
export function Marco({
  foto,
  hue,
  variante = 'card',
  sizes,
  legado = { ancho: 640, alto: 800 },
  sinFoto,
  className = '',
  children,
}: {
  foto: Foto;
  hue: number;
  variante?: NombreVariante;
  sizes: string;
  legado?: { ancho: number; alto: number };
  sinFoto?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const foco = focoCss(foto, variante);
  const vars: Vars = {
    '--ev-h': hue,
    ...(foco ? { '--fx': foco.x, '--fy': foco.y } : {}),
  };
  return (
    <span
      className={`${s.marco} ${className}`}
      style={vars}
      data-vacio={foto.tipo === 'ninguna' ? '' : undefined}
    >
      {foto.tipo === 'ninguna' ? (
        <span className={s.cartelSin} aria-hidden="true">
          {sinFoto}
        </span>
      ) : (
        <FotoEvento foto={foto} fuentes={[{ variante, sizes }]} legado={{ ...legado, sizes }} />
      )}
      {children}
    </span>
  );
}

export function fechaCorta(v: Pick<EventoVista, 'fecha'>): string {
  const p = partesFecha(v.fecha.iso, v.fecha.zona);
  return `${p.diaSem} ${p.dia} ${p.mes}`;
}

export function Precio({
  precio,
  moneda,
  agotado,
}: {
  precio: number | null;
  moneda: string;
  agotado?: boolean;
}) {
  if (agotado) return <span className={s.agotado}>Agotado</span>;
  if (precio === null) return null;
  return (
    <span className={s.precio}>
      Desde <b>{precioCorto(precio, moneda)}</b>
    </span>
  );
}

/** Evento de muestra: se dice donde aparezca, para que nadie intente ir. */
export function Muestra({ si }: { si?: boolean }) {
  return si ? <span className="ejemplo">Ejemplo</span> : null;
}

/** Lo que pasa al tocar la tarjeta, dicho con palabras. La tarjeta entera es la liga; esto es su botón a la vista. */
export function Accion({
  e,
}: {
  e: { agotado?: boolean; cerrado?: boolean; preventa?: unknown; precio?: number | null };
}) {
  const compra = !e.agotado && !e.cerrado && !e.preventa && e.precio !== null;
  return (
    <span className="acc" data-compra={compra ? '' : undefined}>
      {compra ? 'Comprar' : e.preventa && !e.agotado && !e.cerrado ? 'Ver preventa' : 'Ver evento'}
    </span>
  );
}

/** En una tarjeta: el nombre y, en segundo renglón, la gira («Mateo Alborada» / «Gira Amanecer»). */
export function Nombre({ titulo }: { titulo: string }) {
  const t = partirTitulo(titulo);
  return (
    <>
      {[t.primero, t.grande].filter(Boolean).join(' ')}
      {t.sub ? (
        <>
          <span className={s.separador}> · </span>
          <small className={s.giraSub}>{t.sub}</small>
        </>
      ) : null}
    </>
  );
}

/** Tarjeta vertical de un evento: foto, nombre, fecha, lugar y precio. */
export function Tarjeta({
  v,
  variante = 'card',
  nota,
  forma = 'cartel',
  sizes = '(max-width: 760px) 60vw, 320px',
}: {
  v: EventoVista;
  variante?: NombreVariante;
  nota?: string;
  forma?: 'cartel' | 'ancha';
  sizes?: string;
}) {
  return (
    <Link href={v.href} className={s.tarjeta}>
      <Marco
        foto={v.foto}
        hue={v.tono.h}
        variante={variante}
        sizes={sizes}
        legado={forma === 'ancha' ? { ancho: 800, alto: 500 } : { ancho: 640, alto: 800 }}
        className={forma === 'ancha' ? s.ancha : s.cartel}
        sinFoto={<span className={s.cartelNombre}>{v.titulo}</span>}
      >
        {nota ? <span className={s.sello}>{nota}</span> : null}
      </Marco>
      <span className={s.tx}>
        <b>
          <Nombre titulo={v.titulo} />
        </b>
        <span>
          {fechaCorta(v)} · {v.ciudad || v.recinto}
        </span>
        <Precio precio={v.precio} moneda={v.moneda} agotado={v.agotado} />
      </span>
    </Link>
  );
}
