import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { partesFecha } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import type { NombreVariante, Foto } from '@/lib/inicio/tipos';
import { partirTitulo } from '@/lib/inicio/datos';
import type { EventoVista } from '@/lib/tienda/grande';
import tienda from '@/components/tienda/tienda6.module.scss';
import s from './grande.module.scss';
import { creditoFoto, type FotoFija } from './fotos';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Sección de la portada o de la ficha: título, una línea y (opcional) «Ver todo». */
export function Seccion({
  id,
  titulo,
  sub,
  ver,
  children,
  extra,
}: {
  id: string;
  titulo: string;
  sub?: string;
  ver?: { href: string; texto: string };
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`${tienda.w} ${s.sec}`} aria-labelledby={`${id}-t`}>
      <header className={s.cab}>
        <div>
          <h2 id={`${id}-t`} className={`${tienda.d} ${s.titulo}`}>
            {titulo}
          </h2>
          {sub ? <p className={s.sub}>{sub}</p> : null}
        </div>
        {extra}
        {ver ? (
          <Link href={ver.href} className={s.ver}>
            {ver.texto}
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}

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

/** Foto fija (categoría o ciudad) con srcset de dos anchos; nunca se agranda. */
export function ImagenFija({ f, sizes }: { f: FotoFija; sizes: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ya viene en sus dos anchos y en webp
    <img
      src={`${f.base}-${f.anchos[0]}.webp`}
      srcSet={f.anchos.map((a) => `${f.base}-${a}.webp ${a}w`).join(', ')}
      sizes={sizes}
      width={f.ancho}
      height={f.alto}
      alt=""
      loading="lazy"
      decoding="async"
      style={f.posicion ? { objectPosition: f.posicion } : undefined}
    />
  );
}

/** Columnas de un mosaico según cuántas teselas hay, para no dejar huecos (hasta 5 en una fila; más, en dos). */
export function rejilla(n: number) {
  const cols = n <= 5 ? n : Math.ceil((n + (n % 2)) / 2);
  return {
    style: { '--cols': cols } as CSSProperties,
    'data-doble': n > 5 && n % 2 === 1 ? '' : undefined,
    'data-impar': n % 2 === 1 ? '' : undefined,
  };
}

/** Créditos de las fotos fijas (las CC BY y CC BY-SA lo exigen), juntos al pie de su sección. */
export function Creditos({ fotos }: { fotos: { de: string; f: FotoFija }[] }) {
  const conCredito = fotos.filter(({ f }) => f.licencia !== 'CC0');
  if (conCredito.length === 0) return null;
  return (
    <p className={s.creditos}>
      {conCredito.map(({ de, f }) => `${de}: ${creditoFoto(f)}`).join(' · ')}
    </p>
  );
}
