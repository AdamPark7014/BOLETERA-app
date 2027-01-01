import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FollowButton } from '@/components/FollowButton';
import { PaginaRecinto, type RecintoDetalle } from '@/components/grande/PaginaRecinto';
import { PlanoRecinto } from '@/components/grande/recinto/PlanoRecinto';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { columnasCss } from '@/lib/columnas';
import { esNoEncontrado } from '@/lib/tienda/errores-api';
import type { EventHit } from '@/components/EventDiscoveryPanel';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';
import { mismaRegion } from '@/lib/tienda/region';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { sinCreditoDeFoto } from '@/lib/tienda/portada';
import styles from '../../hub.module.scss';
import { rutaDelPlano } from '@/lib/tienda/paginas';
import planoStyles from './plano.module.scss';
import { onePerEvent } from '@/lib/event-dates';
import { EventCard, type CardEvent } from '@/components/home/EventCard';
import homeStyles from '@/components/home/home.module.scss';
import { TicketState } from '@boletera/ui';

type VenueDetail = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
  website?: string | null;
  image?: string | null;
  /** Horario de taquilla; vacío = solo venta en línea. */
  boxOfficeHours?: string | null;
  totalCapacity?: number;
  /** Planos publicados: el de su próxima función o, si no tiene, el que el recinto tiene en uso. */
  plans?: { layoutId: string; eventId?: string | null }[];
  events: (EventHit & Pick<CardEvent, 'series' | 'dateCount' | 'dateMark'>)[];
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await fetchTenantCurrent();
  try {
    const venue = await api<VenueDetail>(`/discovery/venues/${slug}`);
    if (!venue?.name) {
      return { title: `Recinto | ${tenant.name}` };
    }
    const descripcion = (await tiendaGrande())
      ? sinCreditoDeFoto(venue.description)
      : venue.description;
    return buildHubMetadata({
      title: venue.name,
      description:
        descripcion?.slice(0, 155) ||
        `${venue.name} en ${venue.city}: cartelera y boletos oficiales en ${tenant.name}.`,
      path: `/venues/${slug}`,
      image: venue.image,
    });
  } catch {
    return { title: `Recinto | ${tenant.name}` };
  }
}

export default async function VenuePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let venue: VenueDetail | null = null;
  try {
    venue = await api<VenueDetail>(`/discovery/venues/${slug}`);
  } catch (e) {
    if (!esNoEncontrado(e)) throw e;
  }

  if (!venue) notFound();
  if (await tiendaGrande()) {
    return <PaginaRecinto recinto={venue as unknown as RecintoDetalle} />;
  }

  const rutaMapa = rutaDelPlano(venue.plans);
  const mapsUrl =
    venue.latitude != null && venue.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${venue.latitude},${venue.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${venue.name} ${venue.address} ${venue.city}`
        )}`;

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <nav className={styles.crumb} aria-label="Ruta de navegación">
          <Link href="/">Inicio</Link>
          <span aria-hidden="true">/</span>
          <Link href="/venues">Recintos</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{venue.name}</span>
        </nav>
        <header className={styles.hero}>
          <h1>{venue.name}</h1>
          <p>
            {venue.city}
            {venue.state && !mismaRegion(venue.city, venue.state) ? `, ${venue.state}` : ''}
          </p>
          <FollowButton kind="VENUE" targetId={venue.id} name={venue.name} />
        </header>

        <div className={rutaMapa ? styles.fichaRecinto : styles.fichaSola}>
          <section className={styles.metaBlock} aria-label="Datos del recinto">
            <p>
              <strong>Dirección:</strong> {venue.address}
              {venue.postalCode ? ` · CP ${venue.postalCode}` : ''}
            </p>
            {venue.description && <p>{venue.description}</p>}
            {typeof venue.totalCapacity === 'number' && (
              <p>
                <strong>Capacidad:</strong> {venue.totalCapacity.toLocaleString('es-MX')}
              </p>
            )}
            {venue.phone && (
              <p>
                <strong>Teléfono:</strong> {venue.phone}
              </p>
            )}
            {venue.boxOfficeHours ? (
              <p>
                <strong>Taquilla:</strong> {venue.boxOfficeHours}
              </p>
            ) : null}
            <p className={styles.metaLinks}>
              <a href={mapsUrl} target="_blank" rel="noreferrer">
                Cómo llegar
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
              {venue.website ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <a href={venue.website} target="_blank" rel="noreferrer">
                    Sitio del recinto
                    <span className="sr-only"> (se abre en una pestaña nueva)</span>
                  </a>
                </>
              ) : null}
            </p>
          </section>

          {rutaMapa ? (
            <section id="plano" className={planoStyles.plano} aria-labelledby="titulo-plano">
              <h2 id="titulo-plano" className={styles.sectionTitle}>
                Plano del recinto
              </h2>
              <PlanoRecinto nombre={venue.name} rutaMapa={rutaMapa} />
            </section>
          ) : null}
        </div>

        <h2 className={styles.sectionTitle}>Próximos eventos</h2>
        {venue.events.length === 0 ? (
          <TicketState
            kind="empty"
            title="Sin eventos programados"
            body="Este recinto no tiene funciones anunciadas por ahora."
            action={
              <Link href="/" className="bt-action">
                Ver otros eventos
              </Link>
            }
          />
        ) : (
          <ul
            className={homeStyles.grid}
            style={columnasCss(onePerEvent(venue.events).length, 3, 5) as CSSProperties}
          >
            {onePerEvent(venue.events).map((e) => (
              <li key={e.id}>
                <EventCard
                  event={{ ...e, venue: { name: venue.name, city: venue.city } } as CardEvent}
                />
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
