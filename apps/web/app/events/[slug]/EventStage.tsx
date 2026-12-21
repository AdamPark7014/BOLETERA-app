'use client';

import { venuePlace } from '@/lib/venue-place';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { StageArt, formatTime } from '@boletera/ui';
import { WaitlistSignup } from '@/components/WaitlistSignup';
import { SaleAlertButton } from '@/components/purchase/SaleAlertButton';
import { SeatMapViewer } from '@/components/SeatMapViewer';
import { Countdown } from '@/components/home/Countdown';
import { availability, longWhen, priceLabel, sizedImage } from '@/lib/event-display';
import { EventPurchaseClient } from './EventPurchaseClient';
import { ShareEventButton } from './ShareEventButton';
import { sortOffersForDisplay } from '@/lib/offer-order';
import { groupByFamily, withoutNote, zoneFamily } from '@/lib/zone-family';
import { offerTones } from '@/lib/zone-tones';
import styles from './event.module.scss';
import ficha from './event-ficha.module.scss';

type Offer = {
  id: string;
  zone: string;
  name?: string;
  basePrice: string;
  allInPrice?: number;
  remainingQuantity?: number;
  isAvailable?: boolean;
  sortOrder?: number | null;
  /** Edad mínima de la zona; se avisa solo si es más estricta que la del evento. */
  minAge?: number | null;
  /** Precio final por tipo de comprador en esta zona (lo calcula el API). */
  buyerTypePrices?: { buyerTypeId: string; name: string; allInPrice: number }[];
};

type StageArtist = { name: string; slug: string; role: 'HEADLINER' | 'SUPPORT' };

function zonePrice(offer: Offer): number {
  const value = Number(offer.allInPrice ?? offer.basePrice);
  return Number.isFinite(value) ? value : 0;
}

/** Abre WhatsApp con la duda ya encabezada por el evento. */
function whatsappHref(digits: string, title: string, startsAt: string): string {
  const text = `Hola, tengo una duda sobre «${title}» (${longWhen(startsAt)}).`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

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
  const tones = offerTones(orderedOffers);
  const [stage, setStage] = useState<'ficha' | 'zona'>('ficha');
  // La zona tocada en la ficha llega elegida al paso de lugares (revisión r14).
  const [pickedZone, setPickedZone] = useState<string | null>(null);
  // La barra fija de abajo solo aparece cuando el botón principal de la portada ya salió de la
  // pantalla: nunca dos botones dorados a la vez en el teléfono.
  const heroActionsRef = useRef<HTMLDivElement>(null);
  const [heroActionsVisible, setHeroActionsVisible] = useState(true);
  useEffect(() => {
    const el = heroActionsRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setHeroActionsVisible(entry.isIntersecting && entry.intersectionRatio > 0.6),
      // La barra de arriba tapa 52 px: el botón cuenta como ido en cuanto queda debajo de ella.
      { rootMargin: '-52px 0px 0px 0px', threshold: [0, 0.6, 1] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [stage]);
  // «Vista 3D» desde la ficha abre la compra con el recinto ya en 3D (antes el 3D solo se veía tras
  // «Comprar boletos» y nadie lo encontraba).
  const [open3d, setOpen3d] = useState(false);
  const goBuy = (in3d = false) => {
    setOpen3d(in3d);
    setStage('zona');
  };
  const place = venuePlace(venueName, venueCity, ', ');
  const announced = minPriceAllIn && minPriceAllIn > 0 ? minPriceAllIn : minPrice;
  const hasOffer = offers.length > 0;
  const stock = availability(orderedOffers);
  const doors = doorsAt ? formatTime(doorsAt) : null;
  const salesSoon =
    salesStartAt && new Date(salesStartAt).getTime() > Date.now() ? salesStartAt : null;
  const hero = sizedImage(bannerImage || image, 2400);
  const poster = image || bannerImage;
  const about = description?.trim() || '';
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
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="evento-title" data-bt-portada="">
        <span className={styles.heroMedia}>
          {hero ? (
            <Image
              src={hero}
              alt=""
              fill
              priority
              fetchPriority="high"
              sizes="(max-width: 720px) 400vw, (min-width: 2200px) 1640px, 1330px"
              className={styles.cover}
            />
          ) : (
            <StageArt seed={slug} fade={false} className={styles.cover} />
          )}
        </span>
        <span className={styles.heroShade} />
        <div className={styles.heroCopy}>
          {isPast ? (
            <span className={styles.badge}>Ya pasó</span>
          ) : stock.soldOut || stock.label.startsWith('Últimos') ? (
            <span className={styles.badge}>{stock.soldOut ? 'Agotado' : 'Últimos lugares'}</span>
          ) : null}
          <h1
            className={styles.heroTitle}
            id="evento-title"
            data-long={title.length > 24 || undefined}
          >
            {title}
          </h1>
          <p className={styles.heroLine}>
            {[longWhen(startsAt), place].filter(Boolean).join(' · ')}
            {doors ? ` · Puertas ${doors}` : ''}
          </p>
          {artists.length ? (
            <p className={styles.heroArtists}>
              Con{' '}
              {artists.map((a, i) => (
                <span key={a.slug}>
                  {i > 0 ? (i === artists.length - 1 ? ' y ' : ', ') : ''}
                  <Link href={`/artistas/${a.slug}`} className={styles.textLink}>
                    {a.name}
                  </Link>
                </span>
              ))}
            </p>
          ) : null}
          {canBuy ? (
            <div ref={heroActionsRef} className={styles.heroActions}>
              <button type="button" className={styles.primary} onClick={() => setStage('zona')}>
                Comprar boletos
              </button>
              {announced > 0 ? (
                <span className={styles.heroFrom}>
                  desde {priceLabel(announced)} con cargos e IVA
                </span>
              ) : null}
            </div>
          ) : null}
          <div className={styles.heroLinks}>
            {isPast ? null : (
              <a
                className={styles.textLink}
                href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${new Date(
                  startsAt
                )
                  .toISOString()
                  .replace(/[-:]/g, '')
                  .replace(/\.\d{3}/, '')}/${new Date(new Date(startsAt).getTime() + 3 * 3600_000)
                  .toISOString()
                  .replace(/[-:]/g, '')
                  .replace(
                    /\.\d{3}/,
                    ''
                  )}&details=${encodeURIComponent(about || title)}&location=${encodeURIComponent([venueName, venueAddress, venueCity].filter(Boolean).join(', '))}`}
                target="_blank"
                rel="noreferrer"
                aria-label="Agregar al calendario"
              >
                Calendario
              </a>
            )}
            {venueAddress || venueCity ? (
              <a
                className={styles.textLink}
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([venueAddress, venueName, venueCity].filter(Boolean).join(', '))}`}
                target="_blank"
                rel="noreferrer"
              >
                Cómo llegar
              </a>
            ) : null}
            <ShareEventButton
              title={title}
              text={[title, longWhen(startsAt), place].filter(Boolean).join(' · ')}
              className={styles.textLink}
            />
            {supportWhatsapp ? (
              <a
                className={styles.textLink}
                href={whatsappHref(supportWhatsapp, title, startsAt)}
                target="_blank"
                rel="noreferrer"
              >
                Dudas por WhatsApp
              </a>
            ) : null}
          </div>
        </div>
        {salesSoon ? (
          <div className={styles.heroCount}>
            <Countdown target={salesSoon} label="La venta abre en" />
            <SaleAlertButton eventId={eventId} />
          </div>
        ) : null}
      </section>

      {dateSwitcher}

      <div className={`${styles.fichaMain}${canBuy ? ` ${ficha.fichaWithDock}` : ''}`}>
        {isPast ? (
          <section className={styles.panel} style={{ marginTop: 16 }}>
            <h2 className={styles.h2}>Esta función ya pasó</h2>
            <p className={styles.muted}>Mira lo que viene en la cartelera.</p>
            <Link href="/events" className={styles.primary}>
              Ver la cartelera
            </Link>
          </section>
        ) : !hasOffer || stock.soldOut ? (
          <section className={styles.panel} style={{ marginTop: 16 }}>
            <h2 className={styles.h2}>{stock.soldOut ? 'Agotado' : 'Pronto a la venta'}</h2>
            <p className={styles.muted}>
              {stock.soldOut
                ? 'Si se libera un boleto al precio original, te avisamos con un enlace de 60 minutos.'
                : 'Deja tu correo y te avisamos en cuanto haya lugares a la venta.'}
            </p>
            <WaitlistSignup eventId={eventId} eventTitle={title} />
          </section>
        ) : (
          <div className={ficha.fichaBuyGrid}>
            {/* Teléfono: sin el plano aquí; el plano vive en el paso de lugares (revisión r14: «dos pantallas para
                elegir lugar»). Esta página deja la lista de zonas, que lleva a ese paso. */}
            <section
              className={`${styles.panel} ${ficha.mapSection}`}
              aria-label="Mapa del recinto"
            >
              {mapData ? (
                <div className={ficha.mapPreview}>
                  <div className={ficha.mapPreviewHead}>
                    <p className={ficha.mapPreviewLabel}>Mapa del recinto</p>
                    <div className={styles.viewSwitch} role="group" aria-label="Vista del recinto">
                      <button type="button" aria-pressed="true">
                        Plano
                      </button>
                      <button type="button" aria-pressed="false" onClick={() => goBuy(true)}>
                        Vista 3D
                      </button>
                    </div>
                  </div>
                  <div className={ficha.mapPreviewFrame}>
                    <SeatMapViewer
                      eventId={eventId}
                      mapData={mapData}
                      selected={[]}
                      onToggle={() => setStage('zona')}
                      offers={orderedOffers}
                      currency={currency}
                      compact
                    />
                  </div>
                </div>
              ) : (
                <h2 className={styles.h2} id="zonas-title">
                  Zonas
                </h2>
              )}
            </section>
            <aside className={ficha.fichaSticky} aria-labelledby="zonas-title">
              <h2 className={styles.h2} id="zonas-title">
                Zonas
              </h2>
              <ul className={ficha.zoneCards}>
                {groupByFamily(orderedOffers, (o) => o.name || o.zone).map((group) => {
                  // Varias secciones de la misma familia (Gradería 2do nivel · 201…) van en una
                  // sola tarjeta: en un recinto de 7,500 eran 40 renglones iguales.
                  const offer = group.items.reduce((best, o) =>
                    (zonePrice(o) ?? Infinity) < (zonePrice(best) ?? Infinity) ? o : best
                  );
                  const many = group.items.length > 1;
                  const price = zonePrice(offer);
                  const out = group.items.every(
                    (o) => o.isAvailable === false || o.remainingQuantity === 0
                  );
                  const left = group.items.reduce((n, o) => n + (o.remainingQuantity ?? 0), 0);
                  const few =
                    !out && group.items.every((o) => o.remainingQuantity != null) && left <= 20;
                  const stricterAge =
                    offer.minAge != null && offer.minAge > (eventMinAge ?? 0)
                      ? `Mayores de ${offer.minAge} años`
                      : null;
                  const parts = zoneFamily(offer.name || offer.zone);
                  const single = withoutNote(offer.name || offer.zone);
                  const status = out
                    ? 'Agotada: lista de espera'
                    : few
                      ? 'Últimos lugares'
                      : many
                        ? `${group.items.length} secciones`
                        : [parts.note, stricterAge].filter(Boolean).join(' · ') || null;
                  return (
                    <li key={many ? `familia-${group.family}` : offer.id}>
                      <button
                        type="button"
                        className={ficha.zoneCard}
                        disabled={out}
                        onClick={() => {
                          setPickedZone(offer.zone);
                          setStage('zona');
                        }}
                      >
                        <i
                          className={ficha.zoneSwatch}
                          style={{ background: tones.get(offer.id) }}
                          aria-hidden="true"
                        />
                        <span className={ficha.zoneCardCopy}>
                          <strong className={ficha.zoneName}>{many ? group.family : single}</strong>
                          {status ? <span className={ficha.zoneLeft}>{status}</span> : null}
                          {!out && offer.buyerTypePrices?.length ? (
                            <span className={ficha.zoneLeft}>
                              {offer.buyerTypePrices
                                .map((p) => `${p.name} ${priceLabel(p.allInPrice)}`)
                                .join(' · ')}
                            </span>
                          ) : null}
                        </span>
                        <span className={ficha.zonePrice}>
                          {many && group.items.some((o) => zonePrice(o) !== price) ? 'desde ' : ''}
                          {priceLabel(price)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {announced > 0 ? (
                <p className={`${styles.muted} ${ficha.zonesTotal}`}>
                  {/* El precio que se ve es el final (revisión r15: la ficha no lo decía). */}
                  Precios finales, con cargos e IVA. Tu lugar lo eliges en el siguiente paso.
                </p>
              ) : null}
              {/* El botón dorado de la página es «Comprar boletos» de la portada; aquí, secundario. */}
              <button
                type="button"
                className={`${styles.secondary} ${styles.zonesContinue}`}
                onClick={() => setStage('zona')}
              >
                Continuar
              </button>
            </aside>
          </div>
        )}

        <div className={ficha.fichaBelow}>
          {about ? (
            <section className={`${styles.panel} ${ficha.about}`} aria-labelledby="acerca-title">
              <h2 className={styles.h2} id="acerca-title">
                Acerca del evento
              </h2>
              <p className={ficha.aboutBody}>{about}</p>
              <dl className={ficha.aboutMeta}>
                <div>
                  <dt>Inicio</dt>
                  <dd>{longWhen(startsAt)}</dd>
                </div>
                {doors ? (
                  <div>
                    <dt>Puertas</dt>
                    <dd>{doors}</dd>
                  </div>
                ) : null}
                {rating ? (
                  <div>
                    <dt>Clasificación</dt>
                    <dd>{rating}</dd>
                  </div>
                ) : null}
                {genre ? (
                  <div>
                    <dt>Género</dt>
                    <dd>{genre}</dd>
                  </div>
                ) : null}
                {ageSummary ? (
                  <div>
                    <dt>Edad</dt>
                    <dd>{ageSummary}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Accesibilidad</dt>
                  <dd>Consulta lugares accesibles al elegir asiento en el mapa.</dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section className={styles.venue}>
            <strong className={styles.venueName}>{venueName ?? 'Recinto por confirmar'}</strong>
            {venueAddress || venueCity ? (
              <span className={styles.muted}>
                {/* La dirección suele traer ya la ciudad: «Monterrey, N. L., Monterrey». */}
                {venueAddress && venueCity && venueAddress.includes(venueCity)
                  ? venueAddress
                  : [venueAddress, venueCity].filter(Boolean).join(', ')}
              </span>
            ) : null}
            {boxOfficeHours ? (
              <span className={styles.boxOffice}>Taquilla: {boxOfficeHours}</span>
            ) : null}
            <div className={styles.heroLinks}>
              {venueAddress || venueCity ? (
                <a
                  className={styles.textLink}
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([venueAddress, venueName, venueCity].filter(Boolean).join(', '))}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Cómo llegar
                </a>
              ) : null}
              {venueSlug ? (
                <Link href={`/venues/${venueSlug}`} className={styles.textLink}>
                  Ver recinto
                </Link>
              ) : null}
              {boxOfficeHours ? (
                <Link href="/puntos-de-venta" className={styles.textLink}>
                  Puntos de venta
                </Link>
              ) : null}
            </div>
            <details className={styles.policyAccord}>
              <summary>Políticas del evento</summary>
              <ul>
                {ageSummary ? <li>{ageSummary}</li> : null}
                <li>
                  {refundable === false
                    ? 'No reembolsable salvo cancelación del organizador.'
                    : 'Reembolsable según la política publicada.'}{' '}
                  <Link href="/terminos#reembolsos" className={styles.policyLink}>
                    Ver detalle
                  </Link>
                </li>
                <li>
                  {nonTransferable || transferAllowed === false
                    ? 'Este boleto no se puede transferir.'
                    : 'Puedes transferir el boleto a otra persona desde tu cuenta.'}
                </li>
                <li>
                  {allowResale === false
                    ? 'Sin reventa oficial para este evento.'
                    : 'Reventa oficial disponible con QR nuevo para el comprador.'}
                </li>
              </ul>
            </details>
          </section>
        </div>
      </div>

      {canBuy ? (
        <div
          className={ficha.fichaDock}
          data-oculto={heroActionsVisible ? 'true' : undefined}
          inert={heroActionsVisible || undefined}
        >
          <div className={ficha.fichaDockInner}>
            {announced > 0 ? (
              <span className={ficha.fichaDockFrom}>desde {priceLabel(announced)}</span>
            ) : (
              <span className={ficha.fichaDockFrom}>Elige tu zona</span>
            )}
            <button type="button" className={styles.primary} onClick={() => setStage('zona')}>
              Comprar boletos
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
