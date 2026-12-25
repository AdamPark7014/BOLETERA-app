// Las tarjetas, las migas y las páginas de las pantallas de lista (resultados, categoría y ciudad).

import Link from 'next/link';
import { dinero } from '@/lib/inicio/fechas';
import { tarjetaDe, type EventoApi } from '@/lib/tienda/portada';
import { paginas } from '@/lib/tienda/busqueda';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { categoriaDe } from './nombres';

export function Migas({ partes }: { partes: { texto: string; href?: string }[] }) {
  return (
    <nav className="l-migas" aria-label="Ruta">
      <Link href="/">Inicio</Link>
      {partes.map((p) => (
        <span key={p.texto} className="l-miga">
          <i>/</i>
          {p.href ? (
            <Link href={p.href}>{p.texto}</Link>
          ) : (
            <span aria-current="page">{p.texto}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function Tarjeta({ e, ahora }: { e: EventoApi; ahora: Date }) {
  const t = tarjetaDe(e, ahora);
  const d = categoriaDe(t.clave);
  const estado = t.agotado
    ? { clase: 'etq-rojo', texto: 'Agotado' }
    : t.preventa
      ? { clase: 'etq-oro', texto: 'Preventa' }
      : e.lowStock
        ? { clase: 'etq-amb', texto: 'Últimos lugares' }
        : null;
  return (
    <Link className="l-card" href={t.href} prefetch={false}>
      <div className="l-foto">
        <Foto foto={t.foto} titulo={t.titulo} hue={t.hue} sizes="(max-width: 699px) 130px, 420px" />
        <span className="l-dia">
          <b>{t.diaNum}</b>
          <small>{t.mes}</small>
        </span>
        {estado ? <span className={`etq ${estado.clase}`}>{estado.texto}</span> : null}
      </div>
      <div className="l-cuerpo">
        <span className="l-cat">
          <Ico id={d.icono} />
          {t.genero || d.uno}
          {t.muestra ? <em>Ejemplo</em> : null}
        </span>
        <h3>{t.titulo}</h3>
        <p>{t.fechas > 1 ? `${t.cuando} · ${t.fechas} funciones` : `${t.cuando} · ${t.hora} h`}</p>
        <p>{[t.recinto, t.ciudad].filter(Boolean).join(', ')}</p>
        <div className="l-pie">
          <span className="l-precio">
            {t.agotado ? 'Agotado' : null}
            {!t.agotado && t.precio !== null ? (
              <>
                desde <b>{dinero(t.precio, t.moneda)}</b>
              </>
            ) : null}
          </span>
          <Ico id="flecha" />
        </div>
      </div>
    </Link>
  );
}

export function Rejilla({
  eventos,
  ahora,
  cuatro = false,
  suelta = false,
}: {
  eventos: EventoApi[];
  ahora: Date;
  cuatro?: boolean;
  /** Dentro de un carril: solo las tarjetas, sin la rejilla. */
  suelta?: boolean;
}) {
  const tarjetas = eventos.map((e) => <Tarjeta key={e.id} e={e} ahora={ahora} />);
  if (suelta) return <>{tarjetas}</>;
  return <div className={cuatro ? 'l-rejilla cuatro' : 'l-rejilla'}>{tarjetas}</div>;
}

export function Paginas({
  actual,
  total,
  href,
}: {
  actual: number;
  total: number;
  href: (pagina: number) => string;
}) {
  if (total < 2) return null;
  return (
    <nav className="l-pags" aria-label="Páginas">
      {actual > 1 ? (
        <Link href={href(actual - 1)} aria-label="Página anterior">
          <span className="l-volteo">
            <Ico id="flecha" />
          </span>
        </Link>
      ) : null}
      {paginas(actual, total).map((n, i) =>
        n ? (
          <Link key={n} href={href(n)} aria-current={n === actual ? 'page' : undefined}>
            {n}
          </Link>
        ) : (
          <span key={`s${i}`}>…</span>
        )
      )}
      {actual < total ? (
        <Link href={href(actual + 1)} aria-label="Página siguiente">
          <Ico id="flecha" />
        </Link>
      ) : null}
    </nav>
  );
}
