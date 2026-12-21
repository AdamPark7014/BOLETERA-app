import { TicketState, formatEventDateTime, formatPrice } from '@boletera/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { fetchTenantCurrent } from '@/lib/tenant';
import styles from './resale.module.scss';
import { BuyResaleButton } from './BuyResaleButton';

import { API_BASE as API } from '@/lib/api';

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

export default async function ResalePage() {
  let listings: Listing[] = [];
  let failed = false;
  try {
    const res = await fetch(`${API}/resale/listings?limit=40`, { cache: 'no-store' });
    if (!res.ok) throw new Error('resale');
    const data = await res.json();
    listings = Array.isArray(data) ? data : (data.listings ?? []);
  } catch {
    failed = true;
  }

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Cartelera', href: '/' }, { label: 'Reventa oficial' }]} />
        <header className={styles.head}>
          <h1>Reventa oficial</h1>
          <div className={styles.heroActions}>
            <Link href="/resale/vender" className={styles.headAction}>
              Vender mi boleto
            </Link>
            <Link href="/cuenta" className={styles.headAction}>
              Mis boletos
            </Link>
          </div>
        </header>

        <section aria-labelledby="resale-list-title">
          <div className={styles.sectionHead}>
            <h2 id="resale-list-title">Disponibles ahora</h2>
          </div>

          {failed ? (
            <TicketState
              kind="error"
              title="No pudimos cargar los listados"
              body="Intenta de nuevo en unos minutos."
              action={
                <Link href="/resale/vender" className="bt-action">
                  Vender mi boleto
                </Link>
              }
            />
          ) : !listings.length ? (
            <>
              <TicketState
                kind="empty"
                title="Todavía no hay boletos en reventa"
                body="Cuando alguien publique uno lo verás aquí con su precio y asiento."
                action={
                  <Link href="/resale/vender" className="bt-action">
                    Vender mi boleto
                  </Link>
                }
              />
              <section className={styles.how} aria-labelledby="como-funciona">
                <h3 id="como-funciona">Cómo funciona</h3>
                <ol>
                  <li>Publicas tu boleto con un precio dentro del tope del evento.</li>
                  <li>Quien lo compra paga ese precio más un cargo por servicio.</li>
                  <li>
                    Tu QR deja de valer, el comprador recibe uno nuevo y a ti te depositan lo de la
                    venta.
                  </li>
                </ol>
              </section>
            </>
          ) : (
            <ul className={styles.list}>
              {listings.map((l) => {
                const event = l.ticket?.event;
                const when = event?.startsAt ? new Date(event.startsAt) : null;
                const seat = [
                  l.ticket?.section,
                  l.ticket?.row ? `Fila ${l.ticket.row}` : null,
                  l.ticket?.seatNumber ? `Asiento ${l.ticket.seatNumber}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                // Precio final desde la lista: lo que se pide más el cargo por servicio.
                const price = Number(l.askingPrice) + (Number(l.fee) || 0);
                const original = l.priceComparison?.originalPrice;
                const markup = Number(l.priceComparison?.markup ?? 0);

                return (
                  <li key={l.id} className={styles.card}>
                    <div>
                      {l.status === 'ACTIVE' ? (
                        <p className={styles.verified}>Verificado · QR nuevo</p>
                      ) : (
                        <p className={styles.status}>
                          {LISTING_STATUS_LABEL[l.status] ?? l.status}
                        </p>
                      )}
                      <h3>{event?.title || 'Evento'}</h3>
                      <p className={styles.meta}>
                        {when ? formatEventDateTime(when) : 'Fecha por confirmar'}
                        {seat ? ` · ${seat}` : ''}
                      </p>
                      {typeof original === 'number' && original > 0 && (
                        <p className={styles.compare}>
                          Precio original {formatPrice(original)}
                          {Number.isFinite(markup) ? (
                            <>
                              {' · '}
                              {markup > 0
                                ? `+${markup}% sobre el original`
                                : markup < 0
                                  ? `${markup}% bajo el original`
                                  : 'Al precio original'}
                            </>
                          ) : null}
                        </p>
                      )}
                    </div>
                    <div className={styles.side}>
                      <div className={styles.breakdown} aria-label="Desglose del precio">
                        <p className={styles.breakdownLine}>
                          <span>Precio del vendedor</span>
                          <span>{formatPrice(Number(l.askingPrice))}</span>
                        </p>
                        <p className={styles.breakdownLine}>
                          <span>Cargo por servicio</span>
                          <span>{formatPrice(Number(l.fee) || 0)}</span>
                        </p>
                        <p className={styles.breakdownTotal}>
                          <span>Total</span>
                          <strong>{formatPrice(price)}</strong>
                        </p>
                      </div>
                      {l.status === 'ACTIVE' ? (
                        <BuyResaleButton listingId={l.id} label="Comprar" />
                      ) : null}
                      {event?.slug ? (
                        <Link href={`/events/${event.slug}`} className={styles.eventLink}>
                          Ver evento
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
