'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { formatTime } from '@boletera/ui';
import { WaitlistSignup } from '@/components/WaitlistSignup';
import { SaleAlertButton } from '@/components/purchase/SaleAlertButton';
import { SeatMapViewer } from '@/components/SeatMapViewer';
import { Countdown } from '@/components/home/Countdown';
import { ArteEvento } from '@/components/tienda/ArteEvento';
import { Icono } from '@/components/tienda/Icono';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { categoryLabel, longWhen, priceLabel, sizedImage } from '@/lib/event-display';
import { venuePlace } from '@/lib/venue-place';
import { groupByFamily, withoutNote, zoneFamily } from '@/lib/zone-family';
import { creditoDe, tonoDe, type ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import { resumirGrupo, totalesRecinto } from '@/lib/tienda/ficha';
import { relleno, tonosEvento } from '@/lib/tienda/tonos';
import { fechaConAnio, horaCorta } from '@/lib/tienda/fechas';
import { partirTitulo } from '@/lib/tienda/titulo';
import { ShareEventButton } from './ShareEventButton';
import t from '@/components/tienda/tienda.module.scss';
import f from './ficha.module.scss';

export type OfertaFicha = {
  id: string;
  zone: string;
  name?: string;
  basePrice: string;
  allInPrice?: number;
  remainingQuantity?: number;
  totalQuantity?: number;
  isAvailable?: boolean;
  sortOrder?: number | null;
  /** Edad mínima de la zona; se avisa solo si es más estricta que la del evento. */
  minAge?: number | null;
  /** Precio final por tipo de comprador en esta zona (lo calcula el API). */
  buyerTypePrices?: { buyerTypeId: string; name: string; allInPrice: number }[];
};

export type ArtistaFicha = { name: string; slug: string; role: 'HEADLINER' | 'SUPPORT' };

/** Abre WhatsApp con la duda ya encabezada por el evento. */
function whatsappHref(digits: string, title: string, startsAt: string): string {
  const text = `Hola, tengo una duda sobre «${title}» (${longWhen(startsAt)}).`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const aFechaGoogle = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

function calendarioHref(p: {
  title: string;
  startsAt: string;
  about: string;
  venueName?: string;
  venueAddress?: string | null;
  venueCity?: string;
}): string {
  const inicio = new Date(p.startsAt);
  const fin = new Date(inicio.getTime() + 3 * 3600_000);
  const lugar = [p.venueName, p.venueAddress, p.venueCity].filter(Boolean).join(', ');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(p.title)}&dates=${aFechaGoogle(inicio)}/${aFechaGoogle(fin)}&details=${encodeURIComponent(p.about || p.title)}&location=${encodeURIComponent(lugar)}`;
}

const mapsHref = (partes: (string | null | undefined)[]) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(partes.filter(Boolean).join(', '))}`;

/** Monta algo pesado solo cuando su caja está por entrar en pantalla (el mini plano de un recinto grande). */
function useCercaDePantalla<T extends HTMLElement>(margen = '320px') {
  const ref = useRef<T>(null);
  const [cerca, setCerca] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || cerca) return;
    if (typeof IntersectionObserver === 'undefined') {
      setCerca(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setCerca(true);
          io.disconnect();
        }
      },
      { rootMargin: margen }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cerca, margen]);
  return [ref, cerca] as const;
}

export type EventFichaProps = {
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
  arte?: ArteDelEvento | null;
  allowResale?: boolean;
  transferAllowed?: boolean;
  refundable?: boolean;
  nonTransferable?: boolean;
  /** Ofertas ya en el orden de la pantalla. */
  offers: OfertaFicha[];
  venueName?: string;
  venueCity?: string;
  venueAddress?: string | null;
  venueSlug?: string | null;
  minPrice: number;
  minPriceAllIn?: number;
  currency: string;
  mapData: unknown;
  ageSummary?: string | null;
  eventMinAge?: number | null;
  supportWhatsapp?: string | null;
  boxOfficeHours?: string | null;
  artists?: ArtistaFicha[];
  /** Otras fechas del mismo evento, entre la portada y el «dock». */
  dateSwitcher?: ReactNode;
  isPast: boolean;
  canBuy: boolean;
  soldOut: boolean;
  /** Etiqueta de cupo del API: «Últimos 12», «Disponible»… */
  stockLabel: string;
  /** Abre «Elegir lugares»: con una zona ya elegida, o directo en 3D. */
  onComprar: (zona?: string | null, en3d?: boolean) => void;
};

export function EventFicha(p: EventFichaProps) {
  const {
    title,
    description,
    startsAt,
    doorsAt,
    salesStartAt,
    genre,
    rating,
    category,
    arte,
    offers,
    venueName,
    venueCity,
    venueAddress,
    venueSlug,
    minPrice,
    minPriceAllIn,
    mapData,
    ageSummary,
    eventMinAge,
    supportWhatsapp,
    boxOfficeHours,
    artists = [],
    isPast,
    canBuy,
    soldOut,
    onComprar,
  } = p;

  const tono = tonoDe(arte);
  const tonos = tonosEvento(offers, tono.h, tono.k);
  const partido = partirTitulo(title);
  const lugar = venuePlace(venueName, venueCity, ', ');
  const anunciado = minPriceAllIn && minPriceAllIn > 0 ? minPriceAllIn : minPrice;
  const doors = doorsAt ? formatTime(doorsAt) : null;
  const salesSoon =
    salesStartAt && new Date(salesStartAt).getTime() > Date.now() ? salesStartAt : null;
  const about = description?.trim() || '';
  const poster = p.image || p.bannerImage;
  const respaldo = sizedImage(p.bannerImage || p.image, 2400);
  const credito = creditoDe(arte);
  const totales = totalesRecinto(offers);
  const hasOffer = offers.length > 0;
  const conMapa = Boolean(mapData);
  const grupos = groupByFamily(offers, (o) => o.name || o.zone);
  // Recintos con muchas zonas: las zonas pasan debajo, en cuadrícula, y el plano sube junto al número.
  const muchasZonas = grupos.length > 5;
  // Qué precio lleva cada color del plano (solo cuando hay tantas zonas que la lista sola no lo explica).
  const escalas = muchasZonas
    ? [
        ...grupos
          .reduce((m, g) => {
            const r = resumirGrupo(g.items);
            const previo = m.get(r.desde);
            m.set(r.desde, {
              precio: r.desde,
              color: tonos.get(r.mejor.id),
              n: (previo?.n ?? 0) + 1,
            });
            return m;
          }, new Map<number, { precio: number; color: string | undefined; n: number }>())
          .values(),
      ]
        .sort((a, b) => b.precio - a.precio)
        .slice(0, 8)
    : [];

  // Artistas que no están ya escritos en el título: «Con X y Y» solo aporta si dice algo nuevo.
  const tituloMin = title.toLowerCase();
  const invitados = artists.filter((a) => !tituloMin.includes(a.name.toLowerCase()));

  // La barra fija de abajo solo aparece cuando el botón principal de la portada ya salió de la pantalla:
  // nunca dos botones champaña a la vez.
  const accionesRef = useRef<HTMLDivElement>(null);
  const [accionesVisibles, setAccionesVisibles] = useState(true);
  useEffect(() => {
    const el = accionesRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) =>
        setAccionesVisibles(Boolean(entry?.isIntersecting && entry.intersectionRatio > 0.6)),
      // La barra de arriba tapa ~72 px: el botón cuenta como ido en cuanto queda debajo de ella.
      { rootMargin: '-72px 0px 0px 0px', threshold: [0, 0.6, 1] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [canBuy]);

  // Al llegar al pie de la página la barra se va: así nunca tapa el último renglón del pie.
  const [pieVisible, setPieVisible] = useState(false);
  useEffect(() => {
    const pie = document.querySelector('footer');
    if (!pie || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setPieVisible(Boolean(entry?.isIntersecting)),
      {
        threshold: 0,
      }
    );
    io.observe(pie);
    return () => io.disconnect();
  }, []);
  const barraVisible = !accionesVisibles && !pieVisible;

  const [mapaRef, mapaCerca] = useCercaDePantalla<HTMLDivElement>();

  const etiquetaEstado = isPast
    ? 'Ya pasó'
    : soldOut
      ? 'Agotado'
      : p.stockLabel.startsWith('Últimos')
        ? 'Últimos lugares'
        : null;
  const edadChip = eventMinAge && eventMinAge > 0 ? `Mayores de ${eventMinAge}` : null;
  const categoria = [categoryLabel(category), genre].filter(Boolean).join(' · ');

  return (
    <TiendaRaiz tono={tono}>
      <div className={f.pagina}>
        {/* ------------------------------------------------------------- portada */}
        <section
          className={`${f.portada} ${t.sobreOscuro}`}
          aria-labelledby="evento-title"
          data-bt-portada=""
        >
          <div className={f.fondo} aria-hidden="true" />
          <div className={f.placa}>
            <ArteEvento
              arte={arte}
              variante="web"
              varianteTelefono="phone"
              respaldo={respaldo}
              alt={title}
              prioridad
              sizes="(max-width: 720px) 100vw, (min-width: 2200px) 1640px, 76vw"
              sizesRespaldo="(max-width: 720px) 240vw, (min-width: 2200px) 1640px, 76vw"
              className={f.placaImg}
            />
          </div>
          <i className={f.velo} aria-hidden="true" />

          <div className={f.portadaIn}>
            <p className={f.etiquetas}>
              {etiquetaEstado ? (
                <span className={`${t.chip} ${t.chipChamp}`}>{etiquetaEstado}</span>
              ) : null}
              <span className={t.chip}>{categoria}</span>
              {rating ? <span className={t.chip}>{rating}</span> : null}
              {edadChip ? <span className={t.chip}>{edadChip}</span> : null}
            </p>
            <h1 className={f.titulo} id="evento-title" data-largo={partido.largo}>
              {partido.primero ? (
                <>
                  <span className={f.primero}>{partido.primero}</span>{' '}
                </>
              ) : null}
              <span className={f.grande}>{partido.grande}</span>
            </h1>
            {invitados.length ? (
              <p className={f.sub}>
                Con{' '}
                {invitados.map((a, i) => (
                  <span key={a.slug}>
                    {i > 0 ? (i === invitados.length - 1 ? ' y ' : ', ') : ''}
                    <Link href={`/artistas/${a.slug}`} className={f.subLink}>
                      {a.name}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}

            <ul className={f.info}>
              <li>
                <i className={f.ib}>
                  <Icono nombre="calendario" tam={22} />
                </i>
                <span>
                  <b>{fechaConAnio(startsAt)}</b>
                  <small>
                    {horaCorta(startsAt)} h{doors ? ` · Puertas ${doors}` : ''}
                  </small>
                </span>
              </li>
              {venueName || venueCity ? (
                <li>
                  <i className={f.ib}>
                    <Icono nombre="lugar" tam={22} />
                  </i>
                  <span>
                    <b>{venueName ?? venueCity}</b>
                    {venueName && venueCity ? <small>{venueCity}</small> : null}
                  </span>
                </li>
              ) : null}
            </ul>

            {canBuy ? (
              <div ref={accionesRef} className={f.compra}>
                <button
                  type="button"
                  className={`${t.btn} ${t.lg} ${t.champ}`}
                  onClick={() => onComprar(null, false)}
                >
                  Elegir lugares
                  <span className={t.srOnly}> y comprar boletos</span>
                </button>
                {conMapa ? (
                  <button
                    type="button"
                    className={`${t.btn} ${t.lg} ${t.cristal} ${f.btn3d}`}
                    onClick={() => onComprar(null, true)}
                  >
                    <Icono nombre="cubo3d" tam={20} />
                    <span>Explorar en 3D</span>
                  </button>
                ) : null}
                {anunciado > 0 ? (
                  <span className={f.precioHero}>
                    <small>desde · precio final</small>
                    <b>{priceLabel(anunciado)}</b>
                  </span>
                ) : null}
              </div>
            ) : null}

            {salesSoon ? (
              <div className={f.proximamente}>
                <Countdown target={salesSoon} label="La venta abre en" />
                <SaleAlertButton eventId={p.eventId} />
              </div>
            ) : null}

            {p.dateSwitcher ? <div className={f.fechasHero}>{p.dateSwitcher}</div> : null}

            <ul className={f.enlaces} aria-label="Más acciones">
              {isPast ? null : (
                <li>
                  <a
                    href={calendarioHref({
                      title,
                      startsAt,
                      about,
                      venueName,
                      venueAddress,
                      venueCity,
                    })}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Agregar al calendario"
                  >
                    <Icono nombre="calendarioMas" tam={18} />
                    Calendario
                  </a>
                </li>
              )}
              <li>
                <ShareEventButton
                  title={title}
                  text={[title, longWhen(startsAt), lugar].filter(Boolean).join(' · ')}
                  className={f.enlaceBtn}
                />
              </li>
              {supportWhatsapp ? (
                <li>
                  <a
                    href={whatsappHref(supportWhatsapp, title, startsAt)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icono nombre="whatsapp" tam={18} />
                    Dudas por WhatsApp
                  </a>
                </li>
              ) : null}
            </ul>
          </div>

          {credito.texto ? (
            <p className={f.credito}>
              Foto:{' '}
              {credito.url ? (
                <a href={credito.url} target="_blank" rel="noreferrer noopener">
                  {credito.texto}
                </a>
              ) : (
                credito.texto
              )}
            </p>
          ) : null}
        </section>

        {/* ------------------------------------------------------------- dock: elegir lugar */}
        <div className={`${t.envoltura} ${f.dockEnv}`}>
          {isPast ? (
            <section className={`${f.aviso} ${t.sobreOscuro}`}>
              <h2>Esta función ya pasó</h2>
              <p>Mira lo que viene en la cartelera.</p>
              <Link href="/events" className={`${t.btn} ${t.champ}`}>
                Ver la cartelera
              </Link>
            </section>
          ) : !hasOffer || soldOut ? (
            <section className={`${f.aviso} ${t.sobreOscuro}`}>
              <h2>{soldOut ? 'Agotado' : 'Pronto a la venta'}</h2>
              <p>
                {soldOut
                  ? 'Si se libera un boleto al precio original, te avisamos con un enlace de 60 minutos.'
                  : 'Deja tu correo y te avisamos en cuanto haya lugares a la venta.'}
              </p>
              <WaitlistSignup eventId={p.eventId} eventTitle={title} />
            </section>
          ) : (
            <section
              className={`${f.dock} ${t.sobreOscuro}${conMapa ? '' : ` ${f.dockSinMapa}`}${muchasZonas ? ` ${f.dockMuchas}` : ''}`}
              aria-labelledby="dock-titulo"
              id="elegir"
            >
              <header className={f.dkCab}>
                <p className={f.dkKick}>Elige tu lugar</p>
                {totales ? (
                  <h2
                    id="dock-titulo"
                    className={f.dkNum}
                    data-digitos={String(totales.libres).length > 3 ? 'muchos' : undefined}
                  >
                    <b>{totales.libres.toLocaleString('es-MX')}</b>
                    <span>
                      {conMapa ? 'lugares libres' : 'boletos disponibles'}
                      {totales.total ? (
                        <>
                          <br />
                          de {totales.total.toLocaleString('es-MX')}{' '}
                          {conMapa ? 'butacas' : 'en total'}
                        </>
                      ) : null}
                    </span>
                  </h2>
                ) : (
                  <h2 id="dock-titulo" className={f.dkTitulo}>
                    Elige tu zona
                  </h2>
                )}
              </header>

              {conMapa && escalas.length > 1 ? (
                <div className={f.escalas}>
                  <p>Precio por color del plano</p>
                  <ul>
                    {escalas.map((e) => (
                      <li key={e.precio} style={{ '--z': e.color } as CSSProperties}>
                        <i aria-hidden="true" />
                        <b>{priceLabel(e.precio)}</b>
                        <span>
                          {e.n} {e.n === 1 ? 'zona' : 'zonas'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {conMapa ? (
                <div className={f.dkMapa} ref={mapaRef}>
                  <div className={f.mapaMarco}>
                    {mapaCerca ? (
                      <SeatMapViewer
                        eventId={p.eventId}
                        mapData={mapData}
                        selected={[]}
                        onToggle={() => onComprar(null, false)}
                        offers={offers}
                        currency={p.currency}
                        tones={tonos}
                        compact
                        vistaPrevia
                      />
                    ) : (
                      <p className={f.mapaCarga} role="status">
                        Cargando el plano…
                      </p>
                    )}
                  </div>
                  <p className={f.leyenda}>
                    <span>
                      <i className={f.lg1} aria-hidden="true" />
                      Libre
                    </span>
                    <span>
                      <i className={f.lg2} aria-hidden="true" />
                      Ocupado
                    </span>
                    <span className={f.leyendaTip}>Toca el plano para elegir tus lugares</span>
                  </p>
                </div>
              ) : null}

              <ul className={f.dkZonas}>
                {grupos.map((grupo) => {
                  // Varias secciones de la misma familia (Gradería 2do nivel · 201…) van en una sola fila:
                  // en un recinto de 7,500 eran 40 renglones iguales.
                  const r = resumirGrupo(grupo.items);
                  const oferta = grupo.items.find((o) => o.id === r.mejor.id) ?? grupo.items[0]!;
                  const varias = grupo.items.length > 1;
                  const edadMas =
                    oferta.minAge != null && oferta.minAge > (eventMinAge ?? 0)
                      ? `Mayores de ${oferta.minAge} años`
                      : null;
                  const partes = zoneFamily(oferta.name || oferta.zone);
                  const nombre = varias ? grupo.family : withoutNote(oferta.name || oferta.zone);
                  const color = varias
                    ? relleno(grupo.items.map((o) => tonos.get(o.id)))
                    : tonos.get(oferta.id);
                  const nota = r.agotada
                    ? 'Agotada: lista de espera'
                    : r.pocas
                      ? 'Últimos lugares'
                      : varias
                        ? `${grupo.items.length} secciones`
                        : [partes.note, edadMas].filter(Boolean).join(' · ') || null;
                  return (
                    <li key={varias ? `familia-${grupo.family}` : oferta.id}>
                      <button
                        type="button"
                        className={f.zona}
                        disabled={r.agotada}
                        style={{ '--z': color } as CSSProperties}
                        onClick={() => onComprar(oferta.zone, false)}
                      >
                        <span className={f.zonaNombre}>
                          <i aria-hidden="true" />
                          {nombre}
                        </span>
                        <b className={f.zonaPrecio}>
                          {varias && r.variosPrecios ? <small>desde </small> : null}
                          {priceLabel(r.desde)}
                        </b>
                        {r.pct !== null ? (
                          <span className={f.zonaBarra} aria-hidden="true">
                            <i style={{ width: `${r.pct}%` }} />
                          </span>
                        ) : null}
                        <span className={f.zonaLibres}>
                          {r.agotada ? (
                            'Agotada'
                          ) : r.libres !== null ? (
                            <>
                              <b>{r.libres.toLocaleString('es-MX')}</b> libres
                              {r.total ? ` de ${r.total.toLocaleString('es-MX')}` : ''}
                            </>
                          ) : (
                            'Disponible'
                          )}
                          {nota && !r.agotada ? ` · ${nota}` : ''}
                        </span>
                        {!r.agotada && oferta.buyerTypePrices?.length ? (
                          <span className={f.zonaLibres}>
                            {oferta.buyerTypePrices
                              .map((b) => `${b.name} ${priceLabel(b.allInPrice)}`)
                              .join(' · ')}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className={f.dkCta}>
                <button
                  type="button"
                  className={`${t.btn} ${t.lg} ${t.champ} ${t.bloque}`}
                  onClick={() => onComprar(null, false)}
                >
                  Elegir lugares
                  <Icono nombre="siguiente" tam={18} />
                </button>
                {anunciado > 0 ? (
                  <p className={f.fino}>
                    Precios finales, con cargo por servicio e IVA. Tu lugar lo eliges en el
                    siguiente paso.
                  </p>
                ) : null}
              </div>
            </section>
          )}
        </div>

        {/* ------------------------------------------------------------- el recinto */}
        {venueName ? (
          <section
            className={`${t.envoltura} ${f.seccion}`}
            id="recinto"
            aria-labelledby="recinto-titulo"
          >
            <header className={f.secCab}>
              <div>
                <p className={t.kicker}>El recinto</p>
                <h2 id="recinto-titulo" className={f.secTitulo}>
                  {venueName}
                </h2>
              </div>
              {canBuy && conMapa ? (
                <div className={f.secDer}>
                  <p>
                    {totales?.total ? `${totales.total.toLocaleString('es-MX')} butacas. ` : ''}
                    Mira cómo se ve el recinto y elige tu lugar viéndolo en 3D antes de pagar.
                  </p>
                  <button
                    type="button"
                    className={f.enlaceFlecha}
                    onClick={() => onComprar(null, true)}
                  >
                    Explorar en 3D
                    <Icono nombre="siguiente" tam={18} />
                  </button>
                </div>
              ) : null}
            </header>
            <div className={`${f.recinto} ${t.sobreOscuro}`}>
              <div className={f.recintoTexto}>
                <span className={f.recintoPastilla}>
                  <Icono nombre={canBuy && conMapa ? 'cubo3d' : 'lugar'} tam={16} />
                  {canBuy && conMapa ? 'Recinto en 3D' : 'El recinto'}
                </span>
                <p className={f.recintoNombre}>
                  {venueAddress && venueCity && venueAddress.includes(venueCity)
                    ? venueAddress
                    : [venueAddress, venueCity].filter(Boolean).join(', ') || venueName}
                </p>
              </div>
              <dl className={f.recintoDatos}>
                {totales?.total ? (
                  <div>
                    <dt>Aforo</dt>
                    <dd>{totales.total.toLocaleString('es-MX')}</dd>
                  </div>
                ) : null}
                {grupos.length ? (
                  <div>
                    <dt>Zonas</dt>
                    <dd>{grupos.length}</dd>
                  </div>
                ) : null}
                {boxOfficeHours ? (
                  <div>
                    <dt>Taquilla</dt>
                    <dd className={f.recintoDatoTexto}>{boxOfficeHours}</dd>
                  </div>
                ) : null}
              </dl>
              {canBuy && conMapa ? (
                <button
                  type="button"
                  className={`${t.btn} ${t.champ} ${f.recintoBtn}`}
                  onClick={() => onComprar(null, true)}
                >
                  <Icono nombre="cubo3d" tam={20} />
                  Explorar en 3D
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------------- lo que conviene saber */}
        <section className={`${t.envoltura} ${f.seccion}`} aria-labelledby="saber-titulo">
          <header className={f.secCab}>
            <div>
              <p className={t.kicker}>Antes de ir</p>
              <h2 id="saber-titulo" className={f.secTitulo}>
                Lo que conviene
                <br />
                saber
              </h2>
            </div>
          </header>
          <div className={f.saber}>
            <article className={`${t.tarjeta} ${f.saberCard}`} aria-labelledby="acerca-titulo">
              <h3 id="acerca-titulo">Acerca del evento</h3>
              {about ? <p className={f.acercaTexto}>{about}</p> : null}
              <dl className={f.datos}>
                <div>
                  <dt>
                    <i className={f.ibOscuro}>
                      <Icono nombre="calendario" tam={22} />
                    </i>
                    <span>Inicio</span>
                  </dt>
                  <dd>
                    {fechaConAnio(startsAt)}, {horaCorta(startsAt)} h
                  </dd>
                </div>
                {doors ? (
                  <div>
                    <dt>
                      <i className={f.ibOscuro}>
                        <Icono nombre="reloj" tam={22} />
                      </i>
                      <span>Puertas</span>
                    </dt>
                    <dd>{doors}</dd>
                  </div>
                ) : null}
                {rating ? (
                  <div>
                    <dt>
                      <i className={f.ibOscuro}>
                        <Icono nombre="info" tam={22} />
                      </i>
                      <span>Clasificación</span>
                    </dt>
                    <dd>{rating}</dd>
                  </div>
                ) : null}
                {genre ? (
                  <div>
                    <dt>
                      <i className={f.ibOscuro}>
                        <Icono nombre="musica" tam={22} />
                      </i>
                      <span>Género</span>
                    </dt>
                    <dd>{genre}</dd>
                  </div>
                ) : null}
                {ageSummary ? (
                  <div>
                    <dt>
                      <i className={f.ibOscuro}>
                        <Icono nombre="usuarios" tam={22} />
                      </i>
                      <span>Edad</span>
                    </dt>
                    <dd>{ageSummary}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>
                    <i className={f.ibOscuro}>
                      <Icono nombre="butaca" tam={22} />
                    </i>
                    <span>Accesibilidad</span>
                  </dt>
                  <dd>Consulta lugares accesibles al elegir asiento en el mapa.</dd>
                </div>
              </dl>
            </article>

            <article
              className={`${t.tarjeta} ${f.saberCard} ${f.saberRecinto}`}
              aria-labelledby="rec-titulo"
            >
              <h3 id="rec-titulo">Recinto</h3>
              <p className={f.recNombre}>{venueName ?? 'Recinto por confirmar'}</p>
              {venueAddress || venueCity ? (
                <p className={f.recDir}>
                  {/* La dirección suele traer ya la ciudad: «Monterrey, N. L., Monterrey». */}
                  {venueAddress && venueCity && venueAddress.includes(venueCity)
                    ? venueAddress
                    : [venueAddress, venueCity].filter(Boolean).join(', ')}
                </p>
              ) : null}
              {boxOfficeHours ? <p className={f.recTaquilla}>Taquilla: {boxOfficeHours}</p> : null}
              <div className={f.recBotones}>
                {venueAddress || venueCity ? (
                  <a
                    className={`${t.btn} ${t.sm} ${t.tinta}`}
                    href={mapsHref([venueAddress, venueName, venueCity])}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icono nombre="brujula" tam={18} />
                    Cómo llegar
                  </a>
                ) : null}
                {venueSlug ? (
                  <Link href={`/venues/${venueSlug}`} className={`${t.btn} ${t.sm} ${t.linea}`}>
                    Ver recinto
                  </Link>
                ) : null}
                {boxOfficeHours ? (
                  <Link href="/puntos-de-venta" className={`${t.btn} ${t.sm} ${t.linea}`}>
                    Puntos de venta
                  </Link>
                ) : null}
              </div>
            </article>

            <article className={`${t.tarjeta} ${f.saberCard}`} aria-labelledby="pol-titulo">
              <h3 id="pol-titulo">Políticas del evento</h3>
              <ul className={f.politicas}>
                {ageSummary ? (
                  <li>
                    <i className={f.ibOscuro}>
                      <Icono nombre="usuarios" tam={22} />
                    </i>
                    <span>{ageSummary}</span>
                  </li>
                ) : null}
                <li>
                  <i className={f.ibOscuro}>
                    <Icono nombre="reembolso" tam={22} />
                  </i>
                  <span>
                    {p.refundable === false
                      ? 'No reembolsable salvo cancelación del organizador.'
                      : 'Reembolsable según la política publicada.'}{' '}
                    <Link href="/terminos#reembolsos">Ver detalle</Link>
                  </span>
                </li>
                <li>
                  <i className={f.ibOscuro}>
                    <Icono nombre="transferir" tam={22} />
                  </i>
                  <span>
                    {p.nonTransferable || p.transferAllowed === false
                      ? 'Este boleto no se puede transferir.'
                      : 'Puedes transferir el boleto a otra persona desde tu cuenta.'}
                  </span>
                </li>
                <li>
                  <i className={f.ibOscuro}>
                    <Icono nombre="reventa" tam={22} />
                  </i>
                  <span>
                    {p.allowResale === false
                      ? 'Sin reventa oficial para este evento.'
                      : 'Reventa oficial disponible con QR nuevo para el comprador.'}
                  </span>
                </li>
              </ul>
            </article>
          </div>
        </section>

        {/* ------------------------------------------------------------- barra de compra fija */}
        {canBuy ? (
          <div
            className={f.barra}
            data-visible={barraVisible ? 'true' : undefined}
            data-largo={title.length > 44 ? 'si' : undefined}
            inert={!barraVisible || undefined}
          >
            <div className={f.barraIn}>
              <span className={f.barraIm}>
                {/* Solo se monta cuando la barra se ve: una imagen perezosa oculta confundía al detector de LCP. */}
                {barraVisible ? (
                  <ArteEvento
                    arte={arte}
                    variante="icon"
                    respaldo={sizedImage(poster, 200)}
                    alt=""
                    sizes="52px"
                    className={f.barraImg}
                  />
                ) : null}
              </span>
              <span className={f.barraTexto}>
                {/* Un título largo no cabe en una línea sin «…»: la barra usa fecha y recinto como encabezado. */}
                {title.length > 44 ? (
                  <>
                    <b>{longWhen(startsAt)}</b>
                    <span>{venueName}</span>
                  </>
                ) : (
                  <>
                    <b>{title}</b>
                    <span>{[longWhen(startsAt), venueName].filter(Boolean).join(' · ')}</span>
                  </>
                )}
              </span>
              <span className={f.barraPrecio}>
                <small>{anunciado > 0 ? 'desde · precio final' : 'Elige tu zona'}</small>
                {anunciado > 0 ? <b>{priceLabel(anunciado)}</b> : null}
              </span>
              <button
                type="button"
                className={`${t.btn} ${t.champ}`}
                onClick={() => onComprar(null, false)}
              >
                Elegir lugares
                <span className={t.srOnly}> y comprar boletos</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </TiendaRaiz>
  );
}
