'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { preload } from 'react-dom';
import { EventPurchaseClient } from './EventPurchaseClient';
import { renderRecinto } from '@/components/tienda/recintos';
import { EventFicha, type ArtistaFicha, type OfertaFicha } from './EventFicha';
import { availability } from '@/lib/event-display';
import { pantallaDe, pantallaEspera, tonoDe, type ArteEvento } from '@/lib/tienda/arte';
import { zonaValida } from '@/lib/tienda/zona';
import type { FichaGrande } from '@/components/grande/ficha/tipos';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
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
  refundTerms,
  eventMinAge,
  supportWhatsapp,
  boxOfficeHours,
  artists = [],
  dateSwitcher = null,
  grande = null,
  abrirCompra = false,
  abrir3d = false,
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
  /** Condiciones de reembolso del organizador, si las escribió. */
  refundTerms?: string | null;
  /** Dígitos para wa.me; sin número no hay botón. */
  supportWhatsapp?: string | null;
  boxOfficeHours?: string | null;
  artists?: StageArtist[];
  /** Otras fechas del mismo evento, entre la portada y la ficha. */
  dateSwitcher?: ReactNode;
  /** Ficha «en grande» (con `TIENDA_GRANDE`). */
  grande?: FichaGrande | null;
  /** Llegó con `?comprar=1`: se pinta directo la compra (sin pasar por la ficha y saltar al cargar). */
  abrirCompra?: boolean;
  /** `?vista=3d`. */
  abrir3d?: boolean;
}) {
  const orderedOffers = sortOffersForDisplay(offers);
  const [stage, setStage] = useState<'ficha' | 'zona'>(() =>
    abrirCompra &&
    offers.length > 0 &&
    !availability(orderedOffers).soldOut &&
    Date.now() < new Date(startsAt).getTime() + 6 * 3_600_000
      ? 'zona'
      : 'ficha'
  );
  // La zona tocada en la ficha llega elegida al paso de lugares (revisión r14).
  const [pickedZone, setPickedZone] = useState<string | null>(null);
  const [boletos, setBoletos] = useState<number | null>(null);
  // «Explorar en 3D» desde la ficha abre la compra con el recinto ya en 3D (antes el 3D solo se veía tras
  // «Comprar boletos» y nadie lo encontraba).
  const [open3d, setOpen3d] = useState(abrir3d);
  // Ficha y «Elegir lugares» comparten la página: cada paso empieza arriba, no a la altura del botón que se tocó.
  const cambiarPaso = (paso: 'ficha' | 'zona') => {
    setStage(paso);
    // El paso vive en la dirección (?comprar=1): «Atrás» del navegador regresa a la ficha y el enlace se comparte.
    const u = new URL(window.location.href);
    if (paso === 'zona') u.searchParams.set('comprar', '1');
    else {
      u.searchParams.delete('comprar');
      u.searchParams.delete('vista');
    }
    if (u.href !== window.location.href) window.history.pushState(null, '', u);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const goBuy = (zone: string | null = null, in3d = false, cuantos: number | null = null) => {
    if (grande) precargarPantalla();
    setPickedZone(zone);
    setBoletos(cuantos);
    setOpen3d(in3d);
    cambiarPaso('zona');
  };
  const hasOffer = offers.length > 0;
  const stock = availability(orderedOffers);
  const zona = zonaValida(timezone);
  const poster = image || bannerImage;
  // La foto de la pantalla del escenario se pide con la página (no al final, detrás del 3D): el visor la encuentra en
  // caché. Mismo `crossOrigin` que el visor, o el navegador la bajaría dos veces. Mientras llega, el nombre sobre el tono.
  const fotoPantalla = pantallaDe(arte, bannerImage, image);
  const precargarPantalla = () => {
    if (fotoPantalla?.url) {
      preload(fotoPantalla.url, { as: 'image', crossOrigin: 'anonymous', fetchPriority: 'high' });
    }
  };
  // La ficha «en grande» no abre el 3D sola: ahí se pide al entrar a comprar y no le quita ancho de banda a la foto.
  if (!grande || abrir3d) precargarPantalla();
  const pantalla = { ...pantallaEspera(arte, title), ...(fotoPantalla ?? {}) };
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
  useEffect(() => {
    const alVolver = () => {
      const q = new URLSearchParams(window.location.search);
      setStage(canBuy && q.get('comprar') === '1' ? 'zona' : 'ficha');
    };
    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, [canBuy]);

  if (stage === 'zona') {
    const tono = tonoDe(arte);
    const ejemplo = renderRecinto(venueName ?? '', slug);
    return (
      <TiendaRaiz tono={tono}>
        <div className={l.paginaInm} data-bt-funnel="">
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
            onVolver={() => cambiarPaso('ficha')}
            pantalla={pantalla}
            grande={Boolean(grande)}
            boletos={boletos}
            vistaEjemplo={
              ejemplo?.asiento ? { src: ejemplo.asiento, alt: ejemplo.asientoAlt } : null
            }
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
      refundTerms={refundTerms}
      eventMinAge={eventMinAge}
      supportWhatsapp={supportWhatsapp}
      boxOfficeHours={boxOfficeHours}
      artists={artists}
      dateSwitcher={dateSwitcher}
      grande={grande}
      isPast={isPast}
      canBuy={canBuy}
      soldOut={stock.soldOut}
      stockLabel={stock.label}
      onComprar={goBuy}
    />
  );
}
