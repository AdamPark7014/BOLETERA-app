import Image from 'next/image';
import { cityIfNew } from '@/lib/venue-place';
import Link from 'next/link';
import { StageArt } from '@boletera/ui';
import {
  advertisedPrice,
  dateBlock,
  eventStatusLabel,
  priceLabel,
  sizedImage,
  type OfferLite,
} from '@/lib/event-display';
import { partesFecha } from '@/lib/inicio/fechas';
import { zonaDelEvento } from '@/lib/tienda/zona';
import styles from './home.module.scss';

export type CardEvent = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  /** Zona IANA del evento (la manda la API): su día y hora se leen en la del recinto. */
  timezone?: string | null;
  category?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  minPrice: number | string;
  minPriceAllIn?: number;
  venue?: { name: string; city: string; timezone?: string | null };
  offers?: OfferLite[];
  /** Evento con varias fechas; `dateCount` lo pone `onePerEvent` al juntarlas. */
  series?: { id: string; name?: string; dateCount?: number } | null;
  dateCount?: number;
  /** «Nueva fecha», «Última fecha»… */
  dateMark?: string | null;
};

/** Tarjeta única de cartelera: póster 3:4, fecha en bloque, título a 2 líneas. */
export function EventCard({ event, eager = false }: { event: CardEvent; eager?: boolean }) {
  const price = advertisedPrice(event);
  const status = eventStatusLabel(event.offers);
  const dates = event.dateCount && event.dateCount > 1 ? event.dateCount : 0;
  const badge = status.label || event.dateMark || '';
  // Las fotos de Unsplash se piden grandes: la tarjeta es vertical y recorta una portada horizontal.
  const img = sizedImage(event.image || event.bannerImage, 1600);
  const when = dateBlock(event.startsAt, zonaDelEvento(event));
  const { diaSem, hora } = partesFecha(event.startsAt, zonaDelEvento(event));
  const venueName = event.venue?.name?.trim() ?? '';
  const city = cityIfNew(event.venue?.name, event.venue?.city);

  return (
    <Link
      href={`/events/${event.slug}`}
      className={styles.card}
      // Título muy largo: la tarjeta toma todo el renglón en el teléfono en vez de crecer a 7 renglones junto a una
      // vecina vacía (revisión r15). No se corta: regla de Adam «que no quede nada cortado».
      data-long={event.title.length > 56 ? 'si' : undefined}
    >
      <span className={styles.cardMedia}>
        {img ? (
          <Image
            src={img}
            alt=""
            fill
            loading={eager ? 'eager' : 'lazy'}
            sizes="(max-width: 720px) 150vw, 1200px"
            className={styles.cardImg}
          />
        ) : (
          <StageArt seed={event.slug} className={styles.cardImg} fade={false} />
        )}
        <time className={styles.cardDate} dateTime={event.startsAt}>
          <span className={styles.cardDay}>{when.day}</span>
          <span className={styles.cardMonth}>{when.month}</span>
        </time>
        {badge ? (
          <span
            className={styles.cardBadge}
            data-kind={status.kind || undefined}
            data-out={status.kind === 'soldout' || undefined}
          >
            {badge}
          </span>
        ) : null}
      </span>
      <span className={styles.cardBody}>
        <span className={styles.cardTitle}>{event.title}</span>
        {dates || hora ? (
          <span className={styles.cardMeta}>
            {dates ? `${dates} fechas` : `${diaSem} · ${hora}`}
          </span>
        ) : null}
        {venueName || city ? (
          // La ciudad baja a su renglón y el «·» se va: antes quedaba colgado al final de la línea
          // («Teatro Degollado ·» / «Guadalajara», revisión r11).
          <span className={styles.cardMeta}>
            {venueName}
            {venueName && city ? <span className={styles.cardSep}> · </span> : null}
            {city ? <span className={styles.cardCity}>{city}</span> : null}
          </span>
        ) : null}
        {status.kind !== 'soldout' && price > 0 ? (
          <span className={styles.cardPrice}>desde {priceLabel(price)}</span>
        ) : null}
      </span>
    </Link>
  );
}
