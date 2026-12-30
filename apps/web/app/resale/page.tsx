import { formatEventDateTime, formatPrice } from '@boletera/ui';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { Marco } from '@/components/inicio/Marco';
import { cargarCartelesPorSlug } from '@/lib/inicio/marco';
import { fetchTenantCurrent } from '@/lib/tenant';
import styles from './resale.module.scss';
import { BuyResaleButton } from './BuyResaleButton';

import { API_BASE as API, getTenantHostHeaders } from '@/lib/api';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return {
    title: `Reventa oficial | ${tenant.name}`,
    description:
      'Boletos de reventa verificados, con tope de precio y código QR nuevo para el comprador.',
  };
}

type Listing = {
  id: string;
  askingPrice: string | number;
  fee?: string | number;
  status: string;
  listedAt?: string;
  ticket?: {
    code?: string;
    section?: string | null;
    row?: string | null;
    seatNumber?: string | null;
    event?: {
      title?: string;
      slug?: string;
      startsAt?: string;
      /** Zona IANA del evento (la manda la API): su hora se lee en la del recinto. */
      timezone?: string | null;
    };
  };
  priceComparison?: {
    originalPrice: number;
    resalePrice: number;
    markup: string;
  };
};

/** La API devuelve constantes en inglés; en pantalla van en español. */
const LISTING_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Disponible',
  PENDING: 'En revisión',
  SOLD: 'Vendido',
  CANCELLED: 'Retirado',
  EXPIRED: 'Vencido',
};

const GARANTIAS = [
  { icono: 'seal-check-fill', titulo: 'Verificado', texto: 'Cada boleto sale de una compra real.' },
  {
    icono: 'percent',
    titulo: 'Con tope de precio',
    texto: 'El precio se queda dentro del tope del evento.',
  },
  { icono: 'qr-code', titulo: 'QR nuevo', texto: 'El QR del vendedor deja de valer.' },
] as const;

function Migas() {
  return (
    <nav className={styles.crumbs} aria-label="Migas">
      <Link href="/">Cartelera</Link>
      <Icono nombre="caret-right-bold" tam={12} />
      <span aria-current="page">Reventa oficial</span>
    </nav>
  );
}

export default async function ResalePage() {
  let listings: Listing[] = [];
  let failed = false;
  try {
    const res = await fetch(`${API}/resale/listings?limit=40`, {
      headers: await getTenantHostHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('resale');
    const data = await res.json();
    listings = Array.isArray(data) ? data : (data.listings ?? []);
  } catch {
    failed = true;
  }
  const carteles = await cargarCartelesPorSlug();

  return (
    <Marco>
      <div className={styles.px}>
        <div className={styles.wrap}>
          <Migas />
          <section className={styles.rvH} style={{ '--ev-h': 38, '--k': 1 } as CSSProperties}>
            <div className={styles.rvT}>
              <h1>Reventa oficial</h1>
              <p>
                Boletos de reventa verificados, con tope de precio y código QR nuevo para el
                comprador.
              </p>
              <div className={styles.rvA}>
                <Link href="/resale/vender" className={`${c.btn} ${c.btnChamp} ${c.lg}`}>
                  Vender mi boleto
                </Link>
                <Link href="/cuenta" className={`${c.btn} ${c.btnGlass} ${c.lg}`}>
                  Mis boletos
                </Link>
              </div>
            </div>
            <ul className={styles.rvP} aria-label="Cómo te cuidamos">
              {GARANTIAS.map((g) => (
                <li key={g.titulo}>
                  <i className={styles.ib}>
                    <Icono nombre={g.icono} tam={24} />
                  </i>
                  <b>{g.titulo}</b>
                  <span>{g.texto}</span>
                </li>
              ))}
            </ul>
          </section>

          {failed ? (
            <section className={styles.vac} aria-labelledby="v1">
              <div className={styles.vacI}>
                <i className={styles.ib}>
                  <Icono nombre="warning-circle-fill" tam={30} />
                </i>
              </div>
              <h2 id="v1">No pudimos cargar los listados</h2>
              <p>Intenta de nuevo en unos minutos.</p>
              <Link href="/resale/vender" className={`${c.btn} ${c.btnInk}`}>
                Vender mi boleto
              </Link>
            </section>
          ) : !listings.length ? (
            <>
              <section className={styles.vac} aria-labelledby="v1">
                <div className={styles.vacI}>
                  <i className={styles.ib}>
                    <Icono nombre="tag" tam={30} />
                  </i>
                </div>
                <h2 id="v1">Todavía no hay boletos en reventa</h2>
                <p>Cuando alguien publique uno lo verás aquí con su precio y asiento.</p>
                <Link href="/resale/vender" className={`${c.btn} ${c.btnInk}`}>
                  Vender mi boleto
                </Link>
              </section>
              <section className={styles.cf} aria-labelledby="cf">
                <h3 id="cf" className={styles.sh}>
                  Cómo funciona
                </h3>
                <ol className={styles.cfL}>
                  <li>
                    <b>1</b>
                    <p>Publicas tu boleto con un precio dentro del tope del evento.</p>
                  </li>
                  <li>
                    <b>2</b>
                    <p>Quien lo compra paga ese precio más un cargo por servicio.</p>
                  </li>
                  <li>
                    <b>3</b>
                    <p>
                      Tu QR deja de valer, el comprador recibe uno nuevo y a ti te depositan lo de
                      la venta.
                    </p>
                  </li>
                </ol>
              </section>
            </>
          ) : (
            <section aria-labelledby="dis" className={styles.rvS}>
              <h2 className={styles.sh} id="dis">
                Disponibles ahora
              </h2>
              <div className={styles.rlG}>
                {listings.map((l) => {
                  const event = l.ticket?.event;
                  const when = event?.startsAt ? new Date(event.startsAt) : null;
                  const asiento = [
                    l.ticket?.section,
                    l.ticket?.row ? `fila\u00a0${l.ticket.row}` : null,
                    l.ticket?.seatNumber ? `asiento\u00a0${l.ticket.seatNumber}` : null,
                  ]
                    .filter(Boolean)
                    .join(', ');
                  // Precio final desde la lista: lo que se pide más el cargo por servicio.
                  const total = Number(l.askingPrice) + (Number(l.fee) || 0);
                  const original = l.priceComparison?.originalPrice;
                  const markup = Number(l.priceComparison?.markup ?? 0);
                  const cartel = event?.slug ? carteles.get(event.slug) : undefined;
                  const foco = cartel ? focoCss(cartel.foto, 'banner') : null;
                  const vars = {
                    '--ev-h': cartel?.tono.h ?? 38,
                    '--k': cartel?.tono.k ?? 1,
                    '--fx': foco?.x ?? '50%',
                    '--fy': foco?.y ?? '35%',
                  } as CSSProperties;
                  const activo = l.status === 'ACTIVE';

                  return (
                    <article key={l.id} className={styles.rl} style={vars}>
                      <div className={styles.rlArt}>
                        {cartel ? (
                          <FotoEvento
                            foto={cartel.foto}
                            fuentes={[
                              { variante: 'banner', sizes: '(max-width: 720px) 100vw, 30vw' },
                            ]}
                            legado={{
                              ancho: 900,
                              alto: 600,
                              sizes: '(max-width: 720px) 100vw, 30vw',
                            }}
                          />
                        ) : null}
                        <span className={styles.rlV}>
                          {activo ? <Icono nombre="seal-check-fill" tam={16} /> : null}
                          {activo
                            ? 'Verificado · QR nuevo'
                            : (LISTING_STATUS_LABEL[l.status] ?? l.status)}
                        </span>
                      </div>
                      <div className={styles.rlBd}>
                        <h3>{event?.title || 'Evento'}</h3>
                        <p className={styles.rlW}>
                          {when
                            ? `${formatEventDateTime(when, zonaDelEvento(event))}${notaDeHora(event) ? ` · ${notaDeHora(event)}` : ''}`
                            : 'Fecha por confirmar'}
                          {asiento ? ` · ${asiento}` : ''}
                        </p>
                        {typeof original === 'number' && original > 0 ? (
                          <p className={styles.rlO}>
                            Precio original <b>{formatPrice(original)}</b>
                            {Number.isFinite(markup) ? (
                              <span
                                className={`${styles.st} ${markup > 0 ? styles.wait : markup < 0 ? styles.ok : styles.nu}`}
                              >
                                <i />
                                {markup > 0
                                  ? `+${markup}% sobre el original`
                                  : markup < 0
                                    ? `${Math.abs(markup)}% bajo el original`
                                    : 'Al precio original'}
                              </span>
                            ) : null}
                          </p>
                        ) : null}
                        <dl className={styles.rlD} aria-label="Desglose del precio">
                          <div>
                            <dt>Precio del vendedor</dt>
                            <dd>{formatPrice(Number(l.askingPrice))}</dd>
                          </div>
                          <div>
                            <dt>Cargo por servicio</dt>
                            <dd>{formatPrice(Number(l.fee) || 0)}</dd>
                          </div>
                          <div className={styles.t}>
                            <dt>Total</dt>
                            <dd>{formatPrice(total)}</dd>
                          </div>
                        </dl>
                        <div className={styles.rlB}>
                          {activo ? <BuyResaleButton listingId={l.id} label="Comprar" /> : null}
                          {event?.slug ? (
                            <Link href={`/events/${event.slug}`} className={`${c.btn} ${c.line}`}>
                              Ver evento
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </Marco>
  );
}
