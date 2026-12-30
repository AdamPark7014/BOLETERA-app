import Link from 'next/link';
import { FotoEvento, encuadreDe, focoCss } from '@/components/inicio/Arte';
import { dinero } from '@/lib/inicio/fechas';
import type { BandaRecinto, Destacado, InicioDatos } from '@/lib/inicio/tipos';
import { CarteleraTienda } from './CarteleraTienda';
import { EncabezadoTienda, PieTienda } from './EncabezadoTienda';
import { renderRecinto } from './recintos';
import styles from './tienda6.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

export const Flecha = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Luz de escenario: dos haces y bruma. Decorativa. */
export function LuzEscenario() {
  return (
    <>
      <div className={`${styles.haz} ${styles.hazA}`} aria-hidden="true" />
      <div className={`${styles.haz} ${styles.hazB}`} aria-hidden="true" />
      <div className={styles.bruma} aria-hidden="true" />
    </>
  );
}

/** «Auditorio Metropolitano · Puebla» → recinto y ciudad. */
export function partirLugar(lugar: string): { recinto: string; ciudad: string } {
  const [recinto = '', ...resto] = lugar.split(' · ');
  return { recinto, ciudad: resto.join(' · ') };
}

export function DatosEvento({
  fecha,
  hora,
  lugar,
  tema = 'oscuro',
}: {
  fecha: string;
  hora: string;
  lugar: string;
  tema?: 'oscuro' | 'claro';
}) {
  const { recinto, ciudad } = partirLugar(lugar);
  return (
    <>
      <div className={styles.dato}>
        <img src={`/tienda/ico-calendario-${tema}.webp`} alt="" width={46} height={46} />
        <div>
          <b>{fecha}</b>
          <span>{hora}</span>
        </div>
      </div>
      {recinto ? (
        <div className={styles.dato}>
          <img src={`/tienda/ico-como_llegar-${tema}.webp`} alt="" width={46} height={46} />
          <div>
            <b>{recinto}</b>
            {ciudad ? <span>{ciudad}</span> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Escala del nombre: por el largo total y por la palabra más larga (que nunca debe partirse). */
export function largoNombre(nombre: string): 'largo' | 'enorme' | undefined {
  const palabra = Math.max(...nombre.split(/\s+/).map((p) => p.length));
  if (nombre.length > 26 || palabra > 15) return 'enorme';
  if (nombre.length > 18 || palabra > 11) return 'largo';
  return undefined;
}

function nombreDe(d: Destacado): string {
  return [d.titulo.primero, d.titulo.grande].filter(Boolean).join(' ');
}

/** El evento principal sobre el escenario: foto del artista a la derecha, nombre grande, fecha, lugar y compra. */
export function Escenario({
  d,
  varios,
  sigue,
}: {
  d: Destacado;
  varios: boolean;
  /** Lo que sigue en cartelera (portada «en grande»): al lado en pantallas anchas, debajo en las demás. */
  sigue?: React.ReactNode;
}) {
  const foco = focoCss(d.foto, 'web');
  // En el teléfono la foto va bajo el encabezado y el buscador: la cara se coloca con el foco de SU variante.
  const tel = encuadreDe(d.foto, 'phone');
  const vars: Vars = {
    '--ev-h': d.tono.h,
    '--fx': foco?.x ?? '50%',
    '--fy': foco?.y ?? '18%',
    ...(tel ? { '--tel-ar': tel.proporcion.toFixed(4), '--tel-fy': tel.fy.toFixed(4) } : {}),
  };
  const fecha = `${d.fecha.diaSem} ${d.fecha.dia} ${d.fecha.mes} ${d.fecha.anio}`;
  return (
    <section
      className={styles.esc}
      style={vars}
      aria-labelledby="escenario-nombre"
      data-sigue={sigue ? '' : undefined}
    >
      <LuzEscenario />
      {d.foto.tipo !== 'ninguna' ? (
        <div className={styles.escFoto} data-encuadre={tel ? '' : undefined}>
          <FotoEvento
            foto={d.foto}
            prioridad
            fuentes={[
              { variante: 'phone', media: '(max-width: 760px)', sizes: '100vw' },
              // La foto llena el alto de la portada (hasta 880 px): se pide por ese alto, no por su ancho.
              { variante: 'web', sizes: 'max(66vw, 1565px)' },
            ]}
            // Banner apaisado recortado al alto de la portada: se pide por el alto (≈2.4 × alto de pantalla).
            legado={{ ancho: 1600, alto: 900, sizes: '(max-width: 760px) 140vh, max(66vw, 240vh)' }}
          />
        </div>
      ) : (
        <div className={styles.escSinFoto} aria-hidden="true" />
      )}
      <div className={`${styles.w} ${styles.escIn}`}>
        <span className={styles.et} data-agotado={d.agotado ? '' : undefined}>
          <i aria-hidden="true" />
          {d.agotado ? 'Agotado' : varios ? 'Esta semana en venta' : 'En venta'}
        </span>
        <h1
          id="escenario-nombre"
          className={`${styles.nombre} ${styles.d}`}
          data-largo={largoNombre(nombreDe(d))}
        >
          {nombreDe(d)}
        </h1>
        {d.titulo.sub ? <p className={styles.gira}>{d.titulo.sub}</p> : null}
        <div className={styles.fila}>
          <DatosEvento fecha={fecha} hora={d.fecha.hora} lugar={d.lugar} />
        </div>
        <div className={styles.compra}>
          {d.precio ? (
            <div className={styles.desde}>
              Desde<b>{dinero(d.precio, d.moneda)}</b>
            </div>
          ) : null}
          {d.agotado ? (
            <Link href={`/events/${d.slug}`} className={`${styles.btn} ${styles.vid} ${styles.gr}`}>
              Ver evento
            </Link>
          ) : (
            <>
              <Link href={d.href} className={`${styles.btn} ${styles.oro} ${styles.gr}`}>
                Elegir lugares <Flecha />
              </Link>
              <Link
                href={`/events/${d.slug}`}
                className={`${styles.btn} ${styles.vid} ${styles.gr} ${styles.escVer}`}
              >
                Ver evento
              </Link>
            </>
          )}
        </div>
        {/* El crédito ya llega listo («Foto: … · licencia», docs/ARTE-DEL-EVENTO.md): no se antepone otro «Foto:». */}
        {d.credito ? <p className={styles.credito}>{d.credito}</p> : null}
        {sigue}
      </div>
    </section>
  );
}

/** Con un solo evento: el recinto en 3D, la cuenta regresiva y la vista de ejemplo desde un asiento. */
export function Recinto({
  banda,
  d,
  ahoraIso,
}: {
  banda: BandaRecinto;
  d: Destacado;
  ahoraIso: string;
}) {
  const render = renderRecinto(banda.recinto, banda.evento.slug);
  const falta = Math.max(0, Date.parse(banda.evento.fecha.iso) - Date.parse(ahoraIso));
  const dias = Math.floor(falta / 864e5);
  const horas = Math.floor(falta / 36e5) % 24;
  const libres = banda.libres ?? 0;
  return (
    <section className={styles.r3} aria-labelledby="recinto-titulo">
      {render ? (
        <div className={styles.r3Vista}>
          <picture>
            <source
              media="(max-width: 760px)"
              srcSet={render.telSet}
              sizes="107vw"
              width={780}
              height={900}
            />
            <img
              src={render.ancha}
              srcSet={render.anchaSet}
              sizes="100vw"
              width={1920}
              height={1080}
              alt={`Recinto 3D: ${banda.recinto}`}
              loading="lazy"
              decoding="async"
            />
          </picture>
        </div>
      ) : null}
      <div className={`${styles.w} ${styles.r3Sobre} ${render ? '' : styles.r3Sinvista}`}>
        <div>
          <h2 id="recinto-titulo" className={styles.d}>
            Elige tu lugar
            <br />
            viendo el escenario
          </h2>
          <p className={styles.r3Lugar}>
            {banda.recinto}
            {libres > 0 ? ` · ${libres.toLocaleString('es-MX')} lugares libres` : ''}
          </p>
          {falta > 0 ? (
            <div
              className={styles.cuenta}
              role="img"
              aria-label={`Faltan ${dias} días y ${horas} horas`}
            >
              <div aria-hidden="true">
                <b>{dias}</b>
                <span>días</span>
              </div>
              <div aria-hidden="true">
                <b>{horas}</b>
                <span>horas</span>
              </div>
            </div>
          ) : null}
          {!d.agotado ? (
            <div className={styles.compra}>
              <Link href={d.href} className={`${styles.btn} ${styles.oro} ${styles.gr}`}>
                Elegir lugares <Flecha />
              </Link>
            </div>
          ) : null}
        </div>
        {render?.asiento ? (
          <div className={styles.desdeAsiento}>
            <img
              src={render.asiento}
              alt={render.asientoAlt}
              width={1920}
              height={1080}
              loading="lazy"
              decoding="async"
            />
            <span>Vista de ejemplo · {render.asientoAlt}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function SinEventos({ error, titulo }: { error: boolean; titulo?: string }) {
  return (
    <section className={styles.esc} aria-labelledby="sin-eventos">
      <LuzEscenario />
      <div className={`${styles.w} ${styles.escIn}`} style={{ minHeight: 'min(70svh, 620px)' }}>
        <h1 id="sin-eventos" className={`${styles.nombre} ${styles.d}`} data-largo="enorme">
          {titulo ??
            (error ? 'No pudimos cargar la cartelera' : 'Pronto, nuevos eventos a la venta')}
        </h1>
        <p className={styles.gira}>
          {error
            ? 'Vuelve a intentar en unos minutos. Tus boletos siguen en «Mis boletos».'
            : 'Aquí aparecerán en cuanto se abra la venta.'}
        </p>
        <div className={styles.compra}>
          {error ? (
            <Link href="/" className={`${styles.btn} ${styles.oro} ${styles.gr}`}>
              Reintentar
            </Link>
          ) : null}
          <Link href="/cuenta" className={`${styles.btn} ${styles.vid} ${styles.gr}`}>
            Mis boletos
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Inicio de la tienda (galería aprobada 24-12-2026). Uno o muchos eventos, búsqueda, vacío y error. */
export function PortadaTienda({
  datos,
  cuentaEliminada,
}: {
  datos: InicioDatos;
  cuentaEliminada: boolean;
}) {
  const principal = datos.estado === 'ok' && !datos.resultados ? datos.destacados[0] : undefined;
  const resto = principal ? datos.cartelera.filter((c) => c.id !== principal.id) : [];
  const varios = resto.length > 0;

  return (
    <>
      <EncabezadoTienda variante={datos.resultados ? 'solido' : 'escenario'} />
      <main id="contenido" tabIndex={-1} className={styles.main}>
        {cuentaEliminada ? (
          <p className={styles.w} role="status" style={{ padding: '96px 0 0' }}>
            Tu cuenta se eliminó.
          </p>
        ) : null}
        {datos.resultados ? (
          <CarteleraTienda
            titulo={datos.resultados.titulo}
            eventos={datos.resultados.eventos}
            vacio={
              datos.estado === 'error'
                ? 'No pudimos buscar ahora. Intenta de nuevo.'
                : 'Sin resultados.'
            }
            h1
          />
        ) : principal ? (
          <>
            <Escenario d={principal} varios={varios} />
            {varios ? (
              <CarteleraTienda titulo="Cartelera" eventos={resto} vacio="" conPrincipal />
            ) : datos.recinto ? (
              <Recinto banda={datos.recinto} d={principal} ahoraIso={datos.ahoraIso} />
            ) : null}
          </>
        ) : (
          <SinEventos error={datos.estado === 'error'} />
        )}
      </main>
      <PieTienda />
    </>
  );
}
