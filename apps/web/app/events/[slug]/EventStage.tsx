'use client';

import { venuePlace } from '@/lib/venue-place';
import { useEffect, useState, type ReactNode } from 'react';
import { formatTime } from '@boletera/ui';
import { EventPurchaseClient } from './EventPurchaseClient';
import { EventFicha, type ArtistaFicha, type OfertaFicha } from './EventFicha';
import { availability, longWhen } from '@/lib/event-display';
import { tonoDe, type ArteEvento } from '@/lib/tienda/arte';
import { zonaValida } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { unirConPunto } from '@/lib/tienda/separadores';
import { Icono } from '@/components/tienda/Icono';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import t from '@/components/tienda/tienda.module.scss';
import { sortOffersForDisplay } from '@/lib/offer-order';
import l from './lugares.module.scss';

type Offer = OfertaFicha;

type StageArtist = ArtistaFicha;

export function EventStage({
  eventId,
  slug,
  title,
  description,
  startsAt,
  timezone,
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
  /** Zona IANA del evento (la manda la API): su hora se lee en la del recinto, no en la del navegador. */
  timezone?: string | null;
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
  // Ficha y «Elegir lugares» comparten la página: cada paso empieza arriba, no a la altura del botón que se tocó.
  const cambiarPaso = (paso: 'ficha' | 'zona') => {
    setStage(paso);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const goBuy = (zone: string | null = null, in3d = false) => {
    setPickedZone(zone);
    setOpen3d(in3d);
    cambiarPaso('zona');
  };
  const place = venuePlace(venueName, venueCity, ', ');
  const hasOffer = offers.length > 0;
  const stock = availability(orderedOffers);
  const zona = zonaValida(timezone);
  const doors = doorsAt ? formatTime(doorsAt, zona) : null;
  // «Sábado, 14 de marzo, 21:00 · hora de Cancún»: la nota solo sale si el evento no es de la Ciudad de México.
  const nota = notaDeHora({ timezone: zona });
  const cuando = nota ? `${longWhen(startsAt, zona)} · ${nota}` : longWhen(startsAt, zona);
  const poster = image || bannerImage;
  // Igual que la API (6 h de gracia para la taquilla de la noche): una función que ya pasó no ofrece comprar.
  const isPast = Date.now() >= new Date(startsAt).getTime() + 6 * 3_600_000;
  const canBuy = hasOffer && !stock.soldOut && !isPast;
  // «Comprar boletos» del inicio llega con ?comprar=1 y abre directo los lugares: antes eran dos «Comprar boletos»
  // seguidos para llegar al mapa (revisión r12: «4–5 toques hasta elegir lugar»).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!canBuy || q.get('comprar') !== '1') return;
    // `?vista=3d` abre los lugares ya en 3D (enlaces y capturas del recinto).
    if (q.get('vista') === '3d') setOpen3d(true);
    setStage('zona');
  }, [canBuy]);

  if (stage === 'zona') {
    const tono = tonoDe(arte);
    return (
      <TiendaRaiz tono={tono}>
        <div className={l.pagina} data-bt-funnel="">
          <div className={`${t.envoltura} ${l.cab}`}>
            <button
              type="button"
              className={`${t.ibtn} ${l.atras}`}
              aria-label="Volver a la ficha del evento"
              onClick={() => cambiarPaso('ficha')}
            >
              <Icono nombre="atras" tam={22} />
            </button>
            <div className={l.cabTxt}>
              <h1>Elegir lugares</h1>
              <p>{unirConPunto([title, cuando, place, doors && `Puertas ${doors}`])}</p>
            </div>
            <ol className={l.pasos} aria-label="Pasos de la compra">
              <li aria-current="step" data-on="">
                <b>1</b>Lugares
              </li>
              <li>
                <b>2</b>Pago
              </li>
              <li>
                <b>3</b>Boletos
              </li>
            </ol>
          </div>
          <EventPurchaseClient
            eventId={eventId}
            eventTitle={title}
            slug={slug}
            startsAt={startsAt}
            timezone={zona}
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
            tono={tono}
            categoria={category ?? undefined}
          />
        </div>
      </TiendaRaiz>
    );
  }

  return (
    <EventFicha
      eventId={eventId}
      slug={slug}
      title={title}
      description={description}
      startsAt={startsAt}
      timezone={zona}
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
