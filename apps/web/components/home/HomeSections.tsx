import Image from 'next/image';
import Link from 'next/link';
import { StageArt } from '@boletera/ui';
import {
  advertisedPrice,
  availability,
  longWhen,
  priceLabel,
  sizedImage,
} from '@/lib/event-display';
import { venuePlace } from '@/lib/venue-place';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import type { CardEvent } from './EventCard';
import styles from './home.module.scss';

/* ------------------------------------------------------------------ portada */

export function HomeHero({ event }: { event: CardEvent | null }) {
  if (!event) {
    return (
      <section className={styles.hero} aria-label="Black Ticket">
        <span className={styles.heroMedia}>
          <StageArt seed="black-ticket-home" fade={false} className={styles.heroImg} />
        </span>
        <span className={styles.heroShade} />
        <div className={styles.heroCopy}>
          <p className={styles.heroBrand}>Black Ticket</p>
          <h1 className={styles.heroTitle}>Boletos oficiales</h1>
        </div>
      </section>
    );
  }

  const img = event.bannerImage || event.image;
  const price = advertisedPrice(event);
  const stock = availability(event.offers);
  const place = venuePlace(event.venue?.name, event.venue?.city, ', ');
  const scarce = stock.soldOut
    ? 'Agotado'
    : stock.label.startsWith('Últimos')
      ? 'Últimos boletos'
      : null;

  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <span className={styles.heroMedia}>
        {img ? (
          <Image
            src={sizedImage(img, 2400) || img}
            alt=""
            fill
            priority
            fetchPriority="high"
            // La foto (2.4:1) cubre la caja: en tableta vertical (casi cuadrada) hace falta 2.4 veces el ancho; a 1180 px
            // (~1.6:1) basta 1.5 (antes 2.4 en ambas: 442 KB, capataz r19/r22).
            sizes="(max-width: 720px) 400vw, (max-width: 960px) 240vw, (max-width: 1200px) 150vw, (max-width: 1920px) 140vw, 1920px"
            className={styles.heroImg}
          />
        ) : (
          <StageArt seed={event.slug} fade={false} className={styles.heroImg} />
        )}
      </span>
      <span className={styles.heroShade} />
      <div className={styles.heroCopy}>
        <p className={styles.heroBrand}>Black Ticket</p>
        {scarce ? <span className={styles.badge}>{scarce}</span> : null}
        <h1
          className={styles.heroTitle}
          id="hero-title"
          data-long={event.title.length > 24 || undefined}
        >
          {event.title}
        </h1>
        {/* Fecha y recinto en dos bloques que no se parten: en el teléfono quedan uno bajo el otro y en escritorio, en un renglón. */}
        <p className={styles.heroLine}>
          <span className={styles.heroWhen}>
            {longWhen(event.startsAt, zonaDelEvento(event))}
            {notaDeHora(event) ? ` · ${notaDeHora(event)}` : ''}
          </span>
          {place ? (
            <span
              className={styles.heroPlace}
              style={place.length <= 28 ? { whiteSpace: 'nowrap' } : undefined}
            >
              {place}
            </span>
          ) : null}
        </p>
        <div className={styles.heroActions}>
          <Link
            href={stock.soldOut ? `/events/${event.slug}` : `/events/${event.slug}?comprar=1`}
            className={styles.primary}
          >
            {stock.soldOut ? 'Ver evento' : 'Comprar boletos'}
          </Link>
          {!stock.soldOut && price > 0 ? (
            <span className={styles.heroFrom}>desde {priceLabel(price)} con cargos e IVA</span>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function HomeHeroSkeleton() {
  return <section className={`${styles.hero} ${styles.skel}`} aria-hidden="true" />;
}

/* --------------------------------------------------------------- membresía */

export function MembershipBand() {
  return (
    <section className={styles.member} aria-labelledby="membresia-title">
      <Image
        src="/hero/04-experience.jpg"
        alt=""
        fill
        sizes="(max-width: 767px) 100vw, 50vw"
        className={styles.memberArt}
      />
      <span className={styles.memberShade} />
      <div className={styles.memberCopy}>
        <h2 className={styles.memberTitle} id="membresia-title">
          Membresía Black
        </h2>
        <p className={styles.memberText}>
          Acceso anticipado y beneficios en eventos seleccionados.
        </p>
        <Link href="/membresias" className={styles.secondary}>
          Ver planes
        </Link>
      </div>
    </section>
  );
}
