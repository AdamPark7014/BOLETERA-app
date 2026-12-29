import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDateLong } from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { AffiliateRefCapture } from '@/components/AffiliateRefCapture';
import { DateSwitcher } from './DateSwitcher';
import { EventStage } from './EventStage';
import type { ArtistaFicha } from './EventFicha';
import { cargarFichaGrande } from '@/components/grande/ficha/cargar';
import { CabezaGrande, PieGrande } from '@/components/grande/CabezaGrande';
import { AbrirArriba } from './AbrirArriba';
import { ScriptTema } from '@/components/tienda/ScriptTema';
import { api } from '@/lib/api';
import { esNoEncontrado } from '@/lib/tienda/errores-api';
import type { EventDateOption } from '@/lib/event-dates';
import { buildEventJsonLd, localPosterFallback } from '@/lib/seo/event-jsonld';
import { absUrlWithOrigin, getSiteOrigin } from '@/lib/site-url';
import { fetchTenantCurrent } from '@/lib/tenant';
import type { ArteEvento } from '@/lib/tienda/arte';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { jsonLdSeguro } from '@/lib/tienda/json-ld';

/** Alineado con Cache-Control de discovery (s-maxage=30). */
export const revalidate = 30;

type EventDetail = {
  /** Precio final al comprador, cargos e IVA incluidos. */
  minPriceAllIn?: number;
  /** Evento de muestra: no está a la venta. */
  isSample?: boolean;
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt?: string | null;
  /** Zona IANA del evento (la manda la API); sin ella, la hora de México. */
  timezone?: string | null;
  doorsAt?: string | null;
  durationMinutes?: number | null;
  salesStartAt?: string | null;
  category?: string | null;
  genre?: string | null;
  rating?: string | null;
  currency?: string;
  image?: string | null;
  bannerImage?: string | null;
  posterAspect?: string | null;
  metadata?: { posterAspect?: string } | null;
  allowResale?: boolean;
  transferAllowed?: boolean;
  refundable?: boolean;
  nonTransferable?: boolean;
  holdExpiration?: number;
  /** Políticas públicas; `ageSummary` llega redactado por el API. */
  policies?: {
    minAge?: number | null;
    ageSummary?: string | null;
    refundTerms?: string | null;
  } | null;
  /** Dígitos para wa.me; `null` = sin botón de WhatsApp. */
  supportWhatsapp?: string | null;
  /** Arte del evento (siete recortes y su punto focal); `null` o ausente en eventos sin arte generado. */
  artwork?: ArteEvento | null;
  seatMap: { snapshotData: unknown } | null;
  offers: {
    id: string;
    zone: string;
    name?: string;
    basePrice: string;
    allInPrice?: number;
    remainingQuantity?: number;
    totalQuantity?: number;
    isAvailable?: boolean;
    minAge?: number | null;
    /** Precio final por tipo de comprador en esta zona. */
    buyerTypePrices?: { buyerTypeId: string; name: string; allInPrice: number }[];
  }[];
  /** Todas las fechas próximas del mismo evento; vacío si es una sola. */
  dates?: EventDateOption[];
  /** Quién se presenta, en el orden del cartel. */
  artists?: ArtistaFicha[];
  venue?: {
    name: string;
    slug?: string | null;
    image?: string | null;
    city: string;
    state?: string | null;
    address?: string | null;
    postalCode?: string | null;
    phone?: string | null;
    website?: string | null;
    /** Horario de taquilla; vacío = solo venta en línea. */
    boxOfficeHours?: string | null;
    timezone?: string | null;
  };
  organization?: { name: string };
  /** Solo con enlace: no se anuncia ni se indexa. */
  unlisted?: boolean;
};

/*
 * `generateMetadata` y el propio componente piden el mismo evento. Como
 * `api()` va con cache: 'no-store', Next no puede deduplicar por sí solo y
 * salían dos viajes al API por visita. `cache()` los colapsa en uno dentro de
 * la misma petición.
 */
const loadEvent = cache(async (slug: string) => api<EventDetail>(`/discovery/events/${slug}`));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const [event, origin, tenant] = await Promise.all([
      loadEvent(slug),
      getSiteOrigin(),
      fetchTenantCurrent(),
    ]);
    const dateLabel = formatDateLong(event.startsAt, zonaDelEvento(event));
    const venue = [event.venue?.name, event.venue?.city].filter(Boolean).join(', ');
    const title = `${event.title} | Boletos oficiales`;
    const description =
      event.description?.slice(0, 155) ||
      `Compra boletos oficiales para ${event.title}${venue ? ` en ${venue}` : ''} · ${dateLabel}. Pago Banorte.`;
    const fallback = localPosterFallback(event.category, event.slug);
    const image =
      absUrlWithOrigin(origin, event.bannerImage || event.image) ||
      absUrlWithOrigin(origin, fallback);
    const url = `${origin}/events/${slug}`;
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        url,
        // Next Metadata no tiene og:type=event; article es el más cercano al ficha.
        type: 'article',
        locale: 'es_MX',
        siteName: tenant.name,
        images: image ? [{ url: image }] : undefined,
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: image ? [image] : undefined,
      },
      alternates: { canonical: url },
      // Solo con enlace: quien tiene la liga lo abre, pero no se indexa en buscadores.
      ...(event.unlisted ? { robots: { index: false, follow: false } } : {}),
    };
  } catch {
    const tenant = await fetchTenantCurrent();
    return { title: `Evento | ${tenant.name}` };
  }
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ zone?: string; ref?: string; comprar?: string; vista?: string }>;
}) {
  const { slug } = await params;
  const { zone, ref, comprar, vista } = await searchParams;

  let event: EventDetail;
  try {
    event = await loadEvent(slug);
  } catch (e) {
    // Solo un 404 de verdad es «no existe». Un 429 o un 5xx suben a la pantalla de error, que reintenta.
    if (esNoEncontrado(e)) notFound();
    throw e;
  }
  const [tenant, origin, grande] = await Promise.all([
    fetchTenantCurrent(),
    getSiteOrigin(),
    tiendaGrande().then((on) => (on ? cargarFichaGrande(event) : null)),
  ]);
  const brandName = tenant.name;
  const prices = event.offers.map((o) => Number(o.basePrice)).filter((n) => !Number.isNaN(n));
  const minPrice = prices.length ? Math.min(...prices) : 0;
  const jsonLd = buildEventJsonLd({
    origin,
    slug,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    currency: event.currency,
    image: event.image,
    bannerImage: event.bannerImage,
    category: event.category,
    venue: event.venue,
    organization: event.organization,
    tenantName: brandName,
    offers: event.offers,
    imageFallbackPath: localPosterFallback(event.category, event.slug),
    performers: (event.artists ?? []).map((a) => ({
      name: a.name,
      url: `${origin}/artistas/${a.slug}`,
    })),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdSeguro(jsonLd) }}
      />
      {grande ? <CabezaGrande /> : <SiteHeader />}
      <AffiliateRefCapture refCode={ref} eventId={event.id} />
      <ScriptTema />
      <AbrirArriba />
      <main id="contenido" tabIndex={-1}>
        <EventStage
          eventId={event.id}
          slug={event.slug}
          title={event.title}
          description={event.description}
          startsAt={event.startsAt}
          timezone={zonaDelEvento(event)}
          doorsAt={event.doorsAt}
          salesStartAt={event.salesStartAt}
          genre={event.genre}
          rating={event.rating}
          image={event.image}
          bannerImage={event.bannerImage}
          category={event.category}
          arte={event.artwork ?? null}
          allowResale={event.allowResale}
          transferAllowed={event.transferAllowed}
          refundable={event.refundable}
          nonTransferable={event.nonTransferable}
          holdExpiration={event.holdExpiration}
          offers={event.offers}
          venueName={event.venue?.name}
          venueCity={event.venue?.city}
          venueAddress={event.venue?.address}
          venueSlug={event.venue?.slug}
          minPrice={minPrice}
          minPriceAllIn={event.minPriceAllIn}
          currency={event.currency || 'MXN'}
          focusZone={zone ?? null}
          mapData={event.seatMap?.snapshotData}
          ageSummary={event.policies?.ageSummary ?? null}
          eventMinAge={event.policies?.minAge ?? null}
          refundTerms={event.policies?.refundTerms ?? null}
          supportWhatsapp={event.supportWhatsapp ?? null}
          boxOfficeHours={event.venue?.boxOfficeHours ?? null}
          artists={event.artists ?? []}
          dateSwitcher={
            grande ? grande.fechas : <DateSwitcher dates={event.dates ?? []} currentId={event.id} />
          }
          grande={grande?.ficha}
          abrirCompra={comprar === '1'}
          abrir3d={comprar === '1' && vista === '3d'}
        />
      </main>
      {grande ? <PieGrande muestra={event.isSample} /> : null}
    </>
  );
}
