'use client';

import { venuePlace } from '@/lib/venue-place';
import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import { StageArt, formatTime } from '@boletera/ui';
import { EventPurchaseClient } from './EventPurchaseClient';
import { EventFicha, type ArtistaFicha, type OfertaFicha } from './EventFicha';
import { availability, longWhen } from '@/lib/event-display';
import type { ArteEvento } from '@/lib/tienda/arte';
import { sortOffersForDisplay } from '@/lib/offer-order';
import styles from './event.module.scss';

type Offer = OfertaFicha;

type StageArtist = ArtistaFicha;

export function EventStage({
  eventId,
  slug,
  title,
  description,
  startsAt,
  doorsAt,
  salesStartAt,
  genre,
  rating,
  image,
  bannerImage,
  category,
  arte = null,
  allowResale,
  transferAllowed,
  refundable,
  nonTransferable,
  offers,
  venueName,
  venueCity,
  venueAddress,
  venueSlug,
  minPrice,
  minPriceAllIn,
  currency,
  focusZone,
  mapData,
  ageSummary,
  eventMinAge,
  supportWhatsapp,
  boxOfficeHours,
  artists = [],
  dateSwitcher = null,
}: {
  eventId: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  doorsAt?: string | null;
  salesStartAt?: string | null;
  genre?: string | null;
  rating?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  category?: string | null;
  /** Arte del evento (`artwork`); sin él, la portada usa `image`/`bannerImage`. */
  arte?: ArteEvento | null;
  allowResale?: boolean;
  transferAllowed?: boolean;
  refundable?: boolean;
  nonTransferable?: boolean;
  holdExpiration?: number;
  offers: Offer[];
  venueName?: string;
  venueCity?: string;
  venueAddress?: string | null;
  venueSlug?: string | null;
  minPrice: number;
  minPriceAllIn?: number;
  currency: string;
  focusZone: string | null;
  mapData: unknown;
  /** Frase de edad que arma el API («Solo mayores de 18 años.»). */
  ageSummary?: string | null;
  eventMinAge?: number | null;
  /** Dígitos para wa.me; sin número no hay botón. */
  supportWhatsapp?: string | null;
  boxOfficeHours?: string | null;
  artists?: StageArtist[];
  /** Otras fechas del mismo evento, entre la portada y la ficha. */
  dateSwitcher?: ReactNode;
}) {
  const orderedOffers = sortOffersForDisplay(offers);
  const [stage, setStage] = useState<'ficha' | 'zona'>('ficha');
  // La zona tocada en la ficha llega elegida al paso de lugares (revisión r14).
  const [pickedZone, setPickedZone] = useState<string | null>(null);
  // «Explorar en 3D» desde la ficha abre la compra con el recinto ya en 3D (antes el 3D solo se veía tras
  // «Comprar boletos» y nadie lo encontraba).
  const [open3d, setOpen3d] = useState(false);
  const goBuy = (zone: string | null = null, in3d = false) => {
    setPickedZone(zone);
    setOpen3d(in3d);
    setStage('zona');
  };
  const place = venuePlace(venueName, venueCity, ', ');
  const hasOffer = offers.length > 0;
  const stock = availability(orderedOffers);
  const doors = doorsAt ? formatTime(doorsAt) : null;
  const poster = image || bannerImage;
  // Igual que la API (6 h de gracia para la taquilla de la noche): una función que ya pasó no ofrece comprar.
  const isPast = Date.now() >= new Date(startsAt).getTime() + 6 * 3_600_000;
  const canBuy = hasOffer && !stock.soldOut && !isPast;
  // «Comprar boletos» del inicio llega con ?comprar=1 y abre directo los lugares: antes eran dos «Comprar boletos»
  // seguidos para llegar al mapa (revisión r12: «4–5 toques hasta elegir lugar»).
  useEffect(() => {
    if (!canBuy || new URLSearchParams(window.location.search).get('comprar') !== '1') return;
    setStage('zona');
  }, [canBuy]);

  if (stage === 'zona') {
    return (
      <div className={styles.buy} data-bt-funnel="">
        <div className={styles.topbar}>
          <div className={styles.topInner}>
            <button
              type="button"
              className={styles.back}
              aria-label="Volver a la ficha del evento"
              onClick={() => setStage('ficha')}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <span className={styles.topThumb}>
              {poster ? (
                <Image src={poster} alt="" fill sizes="52px" className={styles.cover} />
              ) : (
                <StageArt seed={slug} fade={false} className={styles.cover} />
              )}
            </span>
            <div className={styles.topCopy}>
              <h1 className={styles.topTitle}>{title}</h1>
              <span className={styles.topMeta}>
                {longWhen(startsAt)}
                {place ? ` · ${place}` : ''}
                {doors ? ` · Puertas ${doors}` : ''}
              </span>
            </div>
          </div>
        </div>
        <EventPurchaseClient
          eventId={eventId}
          eventTitle={title}
          slug={slug}
          startsAt={startsAt}
          venueName={venueName}
          venueCity={venueCity}
          mapData={mapData}
          offers={orderedOffers}
          minPrice={minPrice}
          minPriceAllIn={minPriceAllIn}
          currency={currency}
          focusZone={pickedZone ?? focusZone}
          image={poster}
          allowResale={allowResale}
          initialView3d={open3d}
        />
      </div>
    );
  }

  return (
    <EventFicha
      eventId={eventId}
      slug={slug}
      title={title}
      description={description}
      startsAt={startsAt}
      doorsAt={doorsAt}
      salesStartAt={salesStartAt}
      genre={genre}
      rating={rating}
      image={image}
      bannerImage={bannerImage}
      category={category}
      arte={arte}
      allowResale={allowResale}
      transferAllowed={transferAllowed}
      refundable={refundable}
      nonTransferable={nonTransferable}
      offers={orderedOffers}
      venueName={venueName}
      venueCity={venueCity}
      venueAddress={venueAddress}
      venueSlug={venueSlug}
      minPrice={minPrice}
      minPriceAllIn={minPriceAllIn}
      currency={currency}
      mapData={mapData}
      ageSummary={ageSummary}
      eventMinAge={eventMinAge}
      supportWhatsapp={supportWhatsapp}
      boxOfficeHours={boxOfficeHours}
      artists={artists}
      dateSwitcher={dateSwitcher}
      isPast={isPast}
      canBuy={canBuy}
      soldOut={stock.soldOut}
      stockLabel={stock.label}
      onComprar={goBuy}
    />
  );
}
