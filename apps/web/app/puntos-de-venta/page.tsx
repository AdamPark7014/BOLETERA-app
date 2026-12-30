import type { Metadata } from 'next';
import Link from 'next/link';
import type { CardEvent } from '@/components/home/EventCard';
import { ProximosEventos } from '@/components/home/ProximosEventos';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { longWhen } from '@/lib/event-display';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { buildHubMetadata } from '@/lib/seo';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { fetchTenantCurrent } from '@/lib/tenant';
import { TicketState } from '@boletera/ui';
import hub from '../hub.module.scss';
import styles from './puntos.module.scss';

/** Alineado con Cache-Control de discovery (s-maxage=30). */
export const revalidate = 30;

type Point = {
  name: string;
  slug: string;
  address: string;
  city: string;
  state?: string | null;
  postalCode?: string | null;
  phone?: string | null;
  boxOfficeHours: string;
  upcomingCount: number;
  nextEvents: { slug: string; title: string; startsAt: string; timezone?: string | null }[];
};

type PointsOfSale = { cities: { city: string; points: Point[] }[] };

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: 'Puntos de venta',
    description: `Taquillas donde puedes comprar boletos de ${tenant.name} en efectivo o con tarjeta.`,
    path: '/puntos-de-venta',
  });
}

function mapsHref(p: Point): string {
  const query = [p.address, p.name, p.city, p.state].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export default async function PointsOfSalePage() {
  let data: PointsOfSale = { cities: [] };
  let failed = false;
  try {
    data = await api<PointsOfSale>('/discovery/points-of-sale');
  } catch {
    failed = true;
  }
  const grande = await tiendaGrande();
  const total = data.cities.reduce((sum, c) => sum + c.points.length, 0);
  const eventos =
    !failed && !grande && total === 0
      ? await api<CardEvent[]>('/discovery/events?limit=20').catch(() => [])
      : [];

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={hub.page}>
        <nav className={hub.crumb} aria-label="Ruta de navegación">
          <Link href="/">Inicio</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Puntos de venta</span>
        </nav>
        <header className={hub.hero}>
          <h1>Puntos de venta</h1>
          <p>
            {!failed && total === 0
              ? 'Aquí verás las taquillas para comprar en persona cuando abran.'
              : 'Taquillas donde puedes comprar en persona, en efectivo o con tarjeta.'}
          </p>
        </header>

        {failed ? (
          <TicketState
            kind="error"
            title="No pudimos cargar los puntos de venta"
            body="Es un problema temporal de nuestro lado. Vuelve a intentarlo en unos minutos."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : total === 0 ? (
          <TicketState
            kind="empty"
            title="Por ahora la venta es solo en línea"
            icon={
              // eslint-disable-next-line @next/next/no-img-element -- webp ya optimizado
              <img
                src="/iconos-v5/como_llegar-oscuro-192.webp"
                alt=""
                width={96}
                height={96}
                decoding="async"
              />
            }
            body="Cuando un recinto abra su taquilla para los próximos eventos, aparecerá aquí con su horario."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : (
          <div className={styles.cities}>
            {data.cities.map((group) => (
              <section key={group.city} aria-labelledby={`ciudad-${group.city}`}>
                <h2 className={hub.sectionTitle} id={`ciudad-${group.city}`}>
                  {group.city}
                </h2>
                <ul className={styles.list}>
                  {group.points.map((p) => (
                    <li key={p.slug} className={styles.point}>
                      <div className={styles.head}>
                        {/* En pantallas anchas la ciudad va en cada tarjeta: todas forman una sola rejilla pareja. */}
                        {grande ? (
                          <em className={styles.ciudad} aria-hidden="true">
                            {group.city}
                          </em>
                        ) : null}
                        <strong>{p.name}</strong>
                        <span>
                          {[p.address, p.postalCode ? `C.P. ${p.postalCode}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <p className={styles.hours}>
                        <span className={styles.label}>Taquilla</span>
                        {p.boxOfficeHours}
                      </p>
                      {p.nextEvents.length ? (
                        <div className={styles.next}>
                          <span className={styles.label}>
                            {p.upcomingCount === 1
                              ? 'Próxima fecha'
                              : `${p.upcomingCount} fechas próximas`}
                          </span>
                          {/* Un renglón por evento: título y fecha ya no se enciman al partir la línea. */}
                          <ul className={styles.events}>
                            {p.nextEvents.slice(0, 2).map((e) => (
                              <li key={e.slug}>
                                <Link href={`/events/${e.slug}`}>
                                  <span className={styles.eventTitle}>{e.title}</span>
                                  <span className={styles.when}>
                                    {longWhen(e.startsAt, zonaDelEvento(e))}
                                    {notaDeHora(e) ? ` · ${notaDeHora(e)}` : ''}
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                          {/* La cifra de arriba y la lista cuadran: el resto se ve en el recinto. */}
                          {p.upcomingCount > Math.min(2, p.nextEvents.length) ? (
                            <Link href={`/venues/${p.slug}`} className={styles.more}>
                              {/* La cifra cuenta fechas; el recinto junta las de un mismo evento. */}
                              {grande
                                ? `Ver sus ${p.upcomingCount} fechas`
                                : `Ver los ${p.upcomingCount} eventos`}
                            </Link>
                          ) : null}
                        </div>
                      ) : null}
                      <div className={styles.links}>
                        <a href={mapsHref(p)} target="_blank" rel="noreferrer">
                          Cómo llegar
                        </a>
                        {p.phone ? <a href={`tel:${p.phone.replace(/\s/g, '')}`}>Llamar</a> : null}
                        <Link href={`/venues/${p.slug}`}>Ver recinto</Link>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        <ProximosEventos eventos={eventos} />
      </main>
    </>
  );
}
