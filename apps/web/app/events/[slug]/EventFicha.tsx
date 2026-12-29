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
import { Ico } from '@/components/grande/iconos';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { categoryLabel, longWhen, priceLabel, sizedImage } from '@/lib/event-display';
import { venuePlace } from '@/lib/venue-place';
import { groupByFamily, juntarLados, withoutNote, zoneFamily } from '@/lib/zone-family';
import { creditoDe, tonoDe, type ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import { resolveOfferForSection } from '@boletera/venue-engine';
import { resumirGrupo, totalesRecinto } from '@/lib/tienda/ficha';
import { relleno } from '@/lib/tienda/tonos';
import { escalonesDeZona, leyendaDePrecios, tonosDelPlano, tonosSobrios } from '@/lib/tienda/plano';
import { AL_ACERCARSE, precargarAlVer } from '@/lib/tienda/precarga-3d';
import { MARGEN_BOTON, barraDeCompraVisible, botonQuedoArriba } from '@/lib/tienda/barra-compra';
import { puntoPegado, unirConPunto } from '@/lib/tienda/separadores';
import { precioCorto } from '@/lib/tienda/precio';
import { fechaConAnio, horaCorta } from '@/lib/tienda/fechas';
import { zonaValida } from '@/lib/tienda/zona';
import { imagenRecinto } from '@/lib/tienda/portada';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { BOLETOS_SUGERIDOS, topeDeBoletos } from '@/lib/tienda/seleccion';
import { ShareEventButton } from './ShareEventButton';
import t from '@/components/tienda/tienda.module.scss';
import s6 from '@/components/tienda/tienda6.module.scss';
import { fuentesInicio } from '@/components/inicio/fuentes';
import { Flecha, LuzEscenario } from '@/components/tienda/PortadaTienda';
import { renderRecinto } from '@/components/tienda/recintos';
import { partirTitulo as partirConGira } from '@/lib/inicio/datos';
import f from './ficha.module.scss';
import { esTelefonoTactil } from '@/lib/tienda/visor';
import type { EnEscena } from '@/components/grande/ficha/Escena';
import { HeroeFicha, type ZonaPrecio } from '@/components/grande/ficha/HeroeFicha';
import { VistaPorZona } from '@/components/grande/ficha/VistaPorZona';
import {
  AntesDelRecinto,
  DespuesDelRecinto,
  FotoRecinto,
  Horarios,
  PestanasFicha,
  type DatosFicha,
} from '@/components/grande/ficha/Secciones';
import type { FichaGrande } from '@/components/grande/ficha/tipos';
import { colorDe, yaDiceCiudad } from '@/components/grande/nombres';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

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

export type ArtistaFicha = EnEscena & { role: 'HEADLINER' | 'SUPPORT' };

/** Abre WhatsApp con la duda ya encabezada por el evento. */
function whatsappHref(digits: string, title: string, cuando: string): string {
  const text = `Hola, tengo una duda sobre «${title}» (${cuando}).`;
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

/**
 * Monta algo pesado cuando su caja está por entrar en pantalla (el mini plano de un recinto grande) o, si nadie ha
 * bajado hasta ahí, un rato después de abrir la página: un hueco con «Cargando…» a media ficha no sirve a nadie.
 */
function useCercaDePantalla<T extends HTMLElement>(margen = '320px', esperaMs = 2500) {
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
    const espera = window.setTimeout(() => setCerca(true), esperaMs);
    return () => {
      io.disconnect();
      window.clearTimeout(espera);
    };
  }, [cerca, margen, esperaMs]);
  return [ref, cerca] as const;
}

export type EventFichaProps = {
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
  refundTerms?: string | null;
  supportWhatsapp?: string | null;
  boxOfficeHours?: string | null;
  artists?: ArtistaFicha[];
  /** Otras fechas del mismo evento, entre la portada y el «dock». */
  dateSwitcher?: ReactNode;
  /** Ficha «en grande» (con `TIENDA_GRANDE`); sin esto, la de siempre. */
  grande?: FichaGrande | null;
  isPast: boolean;
  canBuy: boolean;
  soldOut: boolean;
  /** Etiqueta de cupo del API: «Últimos 12», «Disponible»… */
  stockLabel: string;
  /** Abre «Elegir lugares»: con una zona ya elegida, o directo en 3D. */
  onComprar: (zona?: string | null, en3d?: boolean, boletos?: number | null) => void;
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
  const tonos = p.grande ? tonosSobrios(offers) : tonosDelPlano(offers, tono.h, tono.k);
  const lugar = venuePlace(venueName, venueCity, ', ');
  const anunciado = minPriceAllIn && minPriceAllIn > 0 ? minPriceAllIn : minPrice;
  const zona = zonaValida(p.timezone);
  const doors = doorsAt ? formatTime(doorsAt, zona) : null;
  // «hora de Cancún» solo si el evento no es de la Ciudad de México; en Ciudad de México no se dice nada.
  const nota = notaDeHora({ timezone: zona });
  const cuando = puntoPegado(
    nota ? `${longWhen(startsAt, zona)} · ${nota}` : longWhen(startsAt, zona)
  );
  const salesSoon =
    salesStartAt && new Date(salesStartAt).getTime() > Date.now() ? salesStartAt : null;
  const about = description?.trim() || '';
  const poster = p.image || p.bannerImage;
  const respaldo = sizedImage(p.bannerImage || p.image, 2400);
  const credito = creditoDe(arte);
  const tieneArte = Boolean(arte?.variants?.web || arte?.variants?.poster || respaldo);
  const totales = totalesRecinto(offers);
  // Galería 24-12-2026: debajo de la portada va el recinto en 3D (la vista ya renderizada del visor), no el plano plano.
  const render3d = renderRecinto(venueName, p.slug);
  // La dirección suele traer ya la ciudad («Monterrey, N. L., Monterrey»): no se repite.
  const direccionRecinto =
    venueAddress && yaDiceCiudad(venueAddress, venueCity)
      ? venueAddress
      : [venueAddress, venueCity].filter(Boolean).join(', ');
  const hasOffer = offers.length > 0;
  const conMapa = Boolean(mapData);
  const familias = groupByFamily(offers, (o) => o.name || o.zone);
  // Tienda nueva con plano: los lados de una zona al mismo precio son una fila; el lado se elige en el plano.
  const grupos =
    p.grande && conMapa ? juntarLados(familias, (o) => resumirGrupo([o]).desde) : familias;
  // Recintos con muchas zonas: las zonas pasan debajo, en cuadrícula, y el plano sube junto al número.
  const muchasZonas = grupos.length > 5;
  const filas = grupos.map((grupo) => {
    const r = resumirGrupo(grupo.items);
    const oferta = grupo.items.find((o) => o.id === r.mejor.id) ?? grupo.items[0]!;
    const varias = grupo.items.length > 1;
    return { grupo, r, oferta, varias, clave: varias ? `familia-${grupo.family}` : oferta.id };
  });
  // Tienda nueva: de lo más barato a lo más caro, como el «Desde» de arriba; lo agotado, al final.
  if (p.grande)
    filas.sort((a, b) => Number(a.r.agotada) - Number(b.r.agotada) || a.r.desde - b.r.desde);
  const clavesBaratas = new Set(
    [...filas]
      .sort((a, b) => a.r.desde - b.r.desde)
      .slice(0, 4)
      .map((x) => x.clave)
  );
  const hayExtras = muchasZonas;
  // Tienda en grande sin plano: aquí mismo se eligen zona y cantidad; la pantalla que sigue ya trae el total.
  const aqui = Boolean(p.grande) && !conMapa;
  const [zonaElegida, setZonaElegida] = useState<string | null>(null);
  const [boletos, setBoletos] = useState(BOLETOS_SUGERIDOS);
  const vendibles = filas.filter((x) => !x.r.agotada);
  const elegida =
    vendibles.find((x) => x.clave === zonaElegida) ??
    (vendibles.length === 1 ? vendibles[0] : undefined);
  const tope = topeDeBoletos(elegida?.oferta.remainingQuantity);
  const cuantos = Math.min(boletos, tope);
  const irAZonas = () =>
    document.getElementById('elegir')?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  const seguir = () => {
    if (!aqui) onComprar(null, false);
    else if (elegida) onComprar(elegida.oferta.zone, false, cuantos);
    else irAZonas();
  };
  // Qué significa cada color del plano: «libre» y su precio.
  const leyenda = leyendaDePrecios(offers, tonos);
  if (p.grande) leyenda.reverse();

  // Artistas que no están ya escritos en el título: «Con X y Y» solo aporta si dice algo nuevo.
  const tituloMin = title.toLowerCase();
  const invitados = artists.filter((a) => !tituloMin.includes(a.name.toLowerCase()));

  // La barra fija de abajo solo aparece cuando el botón principal de la portada ya quedó arriba de la pantalla:
  // nunca dos botones champaña a la vez.
  const accionesRef = useRef<HTMLDivElement>(null);
  const [botonAtras, setBotonAtras] = useState(false);
  useEffect(() => {
    const el = accionesRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry) setBotonAtras(botonQuedoArriba(entry));
      },
      { rootMargin: MARGEN_BOTON, threshold: [0, 0.4, 1] }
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
  // El botón del dock («Elegir lugares» junto al plano) es el segundo sitio donde ya se ve la acción.
  const ctaRef = useRef<HTMLDivElement>(null);
  // Tienda en grande: «Plano y precios» abre con el recinto en 3D (la captura del visor); el plano 2D va al lado.
  const [vistaRecinto, setVistaRecinto] = useState<'3d' | 'plano'>('3d');
  const [ctaVisible, setCtaVisible] = useState(false);
  useEffect(() => {
    const el = ctaRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setCtaVisible(Boolean(entry?.isIntersecting)),
      {
        threshold: 0.6,
      }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [canBuy]);
  const barraVisible = barraDeCompraVisible({
    botonAtras,
    otroBotonALaVista: ctaVisible,
    pieALaVista: pieVisible,
  });

  // En teléfono la lista de zonas se corta en las 4 más baratas; «Ver las N» las abre todas.
  const [verTodas, setVerTodas] = useState(false);

  const [mapaRef, mapaCerca] = useCercaDePantalla<HTMLDivElement>();
  // El visor 3D se va bajando cuando la sección del recinto entra en vista.
  useEffect(() => precargarAlVer(mapaRef.current), [mapaRef]);

  const etiquetaEstado = isPast
    ? 'Ya pasó'
    : soldOut
      ? 'Agotado'
      : p.stockLabel.startsWith('Últimos')
        ? 'Últimos lugares'
        : null;
  const edadChip = eventMinAge && eventMinAge > 0 ? `Mayores de ${eventMinAge}` : null;
  // Nombre arriba y gira abajo, igual que en el Inicio («Daniel Boaventura» / «En Casa Tour»).
  const conGira = partirConGira(title);
  const nombreFicha = [conGira.primero, conGira.grande].filter(Boolean).join(' ');
  const giraFicha = conGira.sub;
  // Las zonas (familias) de la más cara a la más barata, con el color del plano.
  const zonasPrecio: ZonaPrecio[] = filas
    .map((x) => ({
      clave: x.clave,
      nombre: x.varias ? x.grupo.family : withoutNote(x.oferta.name || x.oferta.zone),
      desde: x.r.desde,
      agotada: x.grupo.items.every((o) => o.remainingQuantity === 0 || o.isAvailable === false),
      color: relleno(x.grupo.items.map((o) => tonos.get(o.id))) ?? 'rgba(255,255,255,.5)',
    }))
    .sort((a, b) => b.desde - a.desde);
  const zonasTarjeta = zonasPrecio.slice(0, 4);
  // En qué zona (fila de precios) cae una sección del plano.
  const zonaDeSeccion = (slug: string, nombre: string) => {
    const id = resolveOfferForSection(offers, slug, nombre)?.id;
    return filas.find((x) => x.grupo.items.some((o) => o.id === id))?.clave;
  };
  const categoria = unirConPunto([categoryLabel(category), genre]);
  const grande = p.grande ?? null;
  const captura3d =
    grande && !render3d && venueSlug
      ? imagenRecinto({ slug: venueSlug, name: venueName ?? '' })
      : null;
  const en3d = Boolean(captura3d?.tresD) && vistaRecinto === '3d';
  // La tienda nueva no promete avisos sin correo encendido; con el interruptor apagado, como siempre.
  const correoActivo = !grande || process.env.NEXT_PUBLIC_AVISOS_DE_VENTA === 'true';
  // En la tienda nueva un precio redondo se anuncia sin «.00»; con el interruptor apagado, como siempre.
  const precio = grande ? (n: number) => precioCorto(n, p.currency) : priceLabel;
  const datos: DatosFicha = {
    descripcion: about,
    startsAt,
    zona,
    nota,
    doorsAt,
    puertas: doors,
    genero: genre,
    clasificacion: rating,
    edad: ageSummary,
    edadMinima: eventMinAge,
    reembolsable: p.refundable !== false,
    condicionesReembolso: p.refundTerms ?? null,
    transferible: !(p.nonTransferable || p.transferAllowed === false),
    reventa: p.allowResale !== false,
    taquilla: boxOfficeHours,
    artistas: artists,
  };

  // Las piezas que comparten el encabezado de siempre y el de la tienda nueva.
  const creditoNodo = credito.texto ? (
    <>
      Foto:{' '}
      {credito.url ? (
        <a href={credito.url} target="_blank" rel="noreferrer noopener">
          {credito.texto}
        </a>
      ) : (
        credito.texto
      )}
    </>
  ) : null;
  const proximamente = salesSoon ? (
    <div className={f.proximamente}>
      <Countdown target={salesSoon} label="La venta abre en" />
      <SaleAlertButton eventId={p.eventId} />
    </div>
  ) : null;
  const enlaces = (clase: string | undefined) => (
    <ul className={clase} aria-label="Más acciones">
      {isPast ? null : (
        <li>
          <a
            href={calendarioHref({ title, startsAt, about, venueName, venueAddress, venueCity })}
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
          icono={<Icono nombre="compartir" tam={18} />}
          title={title}
          text={[title, cuando, lugar].filter(Boolean).join(' · ')}
          className={f.enlaceBtn}
        />
      </li>
      {supportWhatsapp ? (
        <li>
          <a href={whatsappHref(supportWhatsapp, title, cuando)} target="_blank" rel="noreferrer">
            <Icono nombre="whatsapp" tam={18} />
            WhatsApp
          </a>
        </li>
      ) : null}
    </ul>
  );

  // Un solo botón dorado: en la tienda nueva va debajo de las zonas; en la actual, junto al plano.
  const elegirEnPlano = (
    <button
      type="button"
      className={`${s6.btn} ${s6.oro} ${s6.gr}`}
      // En el teléfono «plano» es el plano 2D; el 3D (ligero) se pide con su botón.
      onClick={() => onComprar(null, Boolean(render3d) && !esTelefonoTactil())}
      {...(render3d ? AL_ACERCARSE : {})}
    >
      {grande ? 'Elegir lugares' : 'Elegir en el plano'}
      <Flecha />
    </button>
  );

  return (
    <TiendaRaiz tono={tono}>
      <div
        className={grande ? `${f.pagina} ${colorDe(category ?? '')}` : f.pagina}
        data-barra={canBuy && barraVisible ? 'si' : undefined}
        data-ficha-grande={grande ? '' : undefined}
      >
        {/* ------------------------------------------------------------- portada (galería 24-12-2026) */}
        {grande ? (
          <HeroeFicha
            ficha={grande}
            foto={
              tieneArte ? (
                <ArteEvento
                  arte={arte}
                  variante="web"
                  varianteTelefono="tablet"
                  respaldo={respaldo}
                  alt={title}
                  prioridad
                  sizes="100vw"
                  sizesRespaldo="180vw"
                />
              ) : null
            }
            category={category}
            genre={genre}
            estado={etiquetaEstado ?? (salesSoon ? 'Próximamente' : null)}
            nombre={nombreFicha}
            gira={giraFicha}
            con={
              invitados.length ? (
                <>
                  Con{' '}
                  {invitados.map((a, i) => (
                    <span key={a.slug}>
                      {i > 0 ? (i === invitados.length - 1 ? ' y ' : ', ') : ''}
                      <Link href={`/artistas/${a.slug}`}>{a.name}</Link>
                    </span>
                  ))}
                </>
              ) : null
            }
            startsAt={startsAt}
            zona={zona}
            hora={unirConPunto([
              `${horaCorta(startsAt, zona)}\u00a0h`,
              nota,
              doors && `Puertas\u00a0${doors}`,
            ])}
            lugar={[venueName, venueCity].filter(Boolean).join(', ')}
            edad={edadChip}
            zonas={zonasPrecio}
            moneda={p.currency}
            compra={canBuy}
            accionesRef={accionesRef}
            onElegir={aqui ? irAZonas : () => onComprar(null, false)}
            conPlano={conMapa}
            limitada={
              // El «Desde» es de lugares con visibilidad limitada: se dice junto al precio, no hasta abajo.
              filas.length > 0 &&
              !filas[0]!.r.agotada &&
              zoneFamily(filas[0]!.oferta.name || filas[0]!.oferta.zone).note !== null
            }
          >
            {proximamente}
            {enlaces('ev-enlaces')}
          </HeroeFicha>
        ) : (
          <>
            <section
              className={`${fuentesInicio} ${s6.fic} ${t.sobreOscuro}`}
              aria-labelledby="evento-title"
              data-bt-portada=""
              data-arte={tieneArte ? 'si' : 'no'}
            >
              <LuzEscenario />
              <div className={`${s6.w} ${s6.ficIn}`} data-sin-foto={tieneArte ? undefined : ''}>
                {tieneArte ? (
                  <div className={s6.ficFoto}>
                    <ArteEvento
                      arte={arte}
                      variante="web"
                      varianteTelefono="web"
                      respaldo={respaldo}
                      alt={title}
                      prioridad
                      sizes="(max-width: 760px) 100vw, 60vw"
                      // La foto de siempre es un banner apaisado (≈2.4:1) recortado a 4:3 o 3:2: se pide por el alto.
                      sizesRespaldo="(max-width: 760px) 180vw, 100vw"
                      className={s6.ficImg}
                    />
                    {creditoNodo ? <span className={s6.ficCr}>{creditoNodo}</span> : null}
                  </div>
                ) : null}
                <div className={s6.tar}>
                  <p className={s6.tarEt}>
                    <span className={s6.et} data-agotado={soldOut || isPast ? '' : undefined}>
                      <i aria-hidden="true" />
                      {etiquetaEstado ?? (salesSoon ? 'Próximamente' : 'En venta')}
                    </span>
                    {categoria ? <span className={s6.tarCat}>{categoria}</span> : null}
                    {edadChip ? <span className={s6.tarCat}>{edadChip}</span> : null}
                  </p>
                  <h1
                    className={`${s6.tarNombre} ${s6.d}`}
                    id="evento-title"
                    data-largo={
                      nombreFicha.length > 48
                        ? 'enorme'
                        : nombreFicha.length > 26
                          ? 'largo'
                          : undefined
                    }
                  >
                    {nombreFicha}
                  </h1>
                  {giraFicha ? <p className={s6.tarGira}>{giraFicha}</p> : null}
                  {invitados.length ? (
                    <p className={s6.tarGira}>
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
                  <div className={s6.tarDatos}>
                    <div className={s6.dato}>
                      <img src="/tienda/ico-calendario-oscuro.webp" alt="" width={40} height={40} />
                      <div>
                        <b>{fechaConAnio(startsAt, zona)}</b>
                        <span>
                          {unirConPunto([
                            horaCorta(startsAt, zona),
                            nota,
                            doors && `Puertas ${doors}`,
                          ])}
                        </span>
                      </div>
                    </div>
                    {venueName || venueCity ? (
                      <div className={s6.dato}>
                        <img
                          src="/tienda/ico-como_llegar-oscuro.webp"
                          alt=""
                          width={40}
                          height={40}
                        />
                        <div>
                          <b>{venueName ?? venueCity}</b>
                          {venueName && venueCity ? <span>{venueCity}</span> : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  {zonasTarjeta.length > 0 ? (
                    <ul
                      className={s6.zonas}
                      aria-label="Precio final por zona"
                      data-cortas={zonasTarjeta.every((z) => z.nombre.length <= 9) ? '' : undefined}
                    >
                      {zonasTarjeta.map((z) => (
                        <li key={z.clave} data-agotada={z.agotada ? '' : undefined}>
                          <span>
                            <i style={{ background: z.color }} aria-hidden="true" />
                            {z.nombre}
                          </span>
                          <b>{z.agotada ? 'Agotada' : priceLabel(z.desde)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {canBuy ? (
                    <div ref={accionesRef} className={s6.tarCompra}>
                      <button
                        type="button"
                        className={`${s6.btn} ${s6.oro} ${s6.gr}`}
                        onClick={() => onComprar(null, false)}
                      >
                        Elegir lugares
                        <span className={t.srOnly}> y comprar boletos</span>
                        <Flecha />
                      </button>
                      <p className={s6.tarNota}>
                        {anunciado > 0 && zonasTarjeta.length === 0
                          ? `Desde ${priceLabel(anunciado)} · `
                          : ''}
                        Precio final con cargos e IVA incluidos
                      </p>
                    </div>
                  ) : null}
                  {proximamente}
                  {p.dateSwitcher ? <div className={f.fechasHero}>{p.dateSwitcher}</div> : null}
                  {enlaces(s6.tarEnlaces)}
                </div>
              </div>
            </section>
          </>
        )}

        {grande ? (
          <>
            <PestanasFicha
              datos={datos}
              ficha={grande}
              compra={canBuy}
              conMapa={conMapa}
              recinto={Boolean(venueName)}
            />
            <div>{p.dateSwitcher}</div>
          </>
        ) : null}

        {/* ------------------------------------------------------------- dock: elegir lugar */}
        <div className={`${t.envoltura} ${f.dockEnv}`}>
          {isPast ? (
            <section className={`${f.aviso} ${t.sobreOscuro}${grande ? ` ${g.suelto}` : ''}`}>
              <h2>Esta función ya pasó</h2>
              <p>Mira lo que viene en la cartelera.</p>
              <Link href="/events" className={`${t.btn} ${t.champ}`}>
                Ver la cartelera
              </Link>
            </section>
          ) : !hasOffer || soldOut ? (
            <section className={`${f.aviso} ${t.sobreOscuro}${grande ? ` ${g.suelto}` : ''}`}>
              <h2>{soldOut ? 'Agotado' : 'Pronto a la venta'}</h2>
              <p>
                {soldOut
                  ? correoActivo
                    ? 'Si se libera un boleto al precio original, te avisamos con un enlace de 60 minutos.'
                    : 'No quedan lugares para esta función. Mira las otras fechas o la cartelera.'
                  : correoActivo
                    ? 'La venta de esta función todavía no abre. Puedes dejar tu correo en la lista de espera.'
                    : 'La venta de esta función todavía no abre.'}
              </p>
              {correoActivo ? <WaitlistSignup eventId={p.eventId} eventTitle={title} /> : null}
            </section>
          ) : (
            <section
              className={`${f.dock} ${t.sobreOscuro}${conMapa ? '' : ` ${f.dockSinMapa}`}${grande ? ` ${g.ancla} ${g.suelto}` : ''}`}
              aria-labelledby="zonas-title"
              id="elegir"
              data-sin-mapa={conMapa ? undefined : ''}
            >
              {conMapa ? (
                <div className={f.vista} data-tipo={render3d ? 'render' : 'plano'} ref={mapaRef}>
                  {captura3d?.tresD ? (
                    <div className={g.vistaModos} role="group" aria-label="Cómo ver el recinto">
                      <button
                        type="button"
                        aria-pressed={vistaRecinto === '3d'}
                        onClick={() => setVistaRecinto('3d')}
                      >
                        <Icono nombre="cubo3d" tam={16} />
                        3D
                      </button>
                      <button
                        type="button"
                        aria-pressed={vistaRecinto === 'plano'}
                        onClick={() => setVistaRecinto('plano')}
                      >
                        Plano
                      </button>
                    </div>
                  ) : null}
                  {en3d ? (
                    <button
                      type="button"
                      className={g.vista3d}
                      onClick={() => onComprar(null, true)}
                      aria-label="Recorrer en 3D"
                      {...AL_ACERCARSE}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- captura en webp ya a su medida */}
                      <img
                        src={captura3d!.imagen}
                        alt={`${venueName ?? 'Recinto'} en 3D, visto desde el público`}
                        width={960}
                        height={600}
                        loading="lazy"
                        decoding="async"
                      />
                      <span className={g.vista3dEtq}>
                        <Icono nombre="cubo3d" tam={18} />
                        Recorrer en 3D
                      </span>
                    </button>
                  ) : render3d ? (
                    <picture>
                      <source media="(max-width: 760px)" srcSet={render3d.tel} />
                      <img
                        className={f.vistaImg}
                        src={render3d.ancha}
                        alt={`${venueName ?? 'Recinto'} en 3D, visto desde el público`}
                        loading="lazy"
                        decoding="async"
                      />
                    </picture>
                  ) : (
                    <div className={f.mapaMarco}>
                      {mapaCerca ? (
                        <SeatMapViewer
                          eventId={p.eventId}
                          mapData={mapData}
                          selected={[]}
                          onToggle={() => onComprar(null, false)}
                          onAbrir={() => onComprar(null, false)}
                          offers={offers}
                          currency={p.currency}
                          tones={tonos}
                          compact
                          vistaPrevia
                          grande={Boolean(grande)}
                        />
                      ) : (
                        <div className={f.mapaCarga} role="status">
                          {/* Esqueleto del recinto (escenario y tres gradas): ocupa el mismo lugar que el plano. */}
                          <svg className={f.mapaEsq} viewBox="0 0 320 160" aria-hidden="true">
                            <rect x="110" y="6" width="100" height="22" rx="5" />
                            <path d="M105 150 A55 55 0 0 1 215 150" />
                            <path d="M75 150 A85 85 0 0 1 245 150" />
                            <path d="M45 150 A115 115 0 0 1 275 150" />
                          </svg>
                          <span>Cargando el plano…</span>
                        </div>
                      )}
                    </div>
                  )}
                  <div className={f.vistaPie} ref={grande ? undefined : ctaRef}>
                    {grande && (render3d || en3d) ? null : render3d || en3d ? (
                      <p className={f.vistaEtq}>
                        {venueName} en 3D
                        {totales
                          ? ` · ${totales.libres.toLocaleString('es-MX')} lugares libres`
                          : ''}
                      </p>
                    ) : (
                      <p className={f.leyenda}>
                        {leyenda.length > 1 ? <span>Libre, según su precio:</span> : null}
                        {leyenda.map((e) => (
                          <span key={e.precio} style={{ '--z': e.color } as CSSProperties}>
                            <i className={f.lg1} aria-hidden="true" />
                            {leyenda.length > 1
                              ? precio(e.precio)
                              : unirConPunto(['Libre', precio(e.precio)])}
                          </span>
                        ))}
                        <span>
                          <i className={f.lg2} aria-hidden="true" />
                          Ocupado
                        </span>
                      </p>
                    )}
                    <div className={f.vistaAcc}>
                      {render3d || en3d ? null : (
                        <button
                          type="button"
                          className={grande ? `${f.ver3d} ${g.unaLinea}` : f.ver3d}
                          onClick={() => onComprar(null, true)}
                          {...AL_ACERCARSE}
                        >
                          <Icono nombre="cubo3d" tam={18} />
                          Ver en 3D
                        </button>
                      )}
                      {grande ? null : elegirEnPlano}
                    </div>
                  </div>
                </div>
              ) : null}

              <header className={f.dkCab}>
                <h2 id="zonas-title" className={f.dkTitulo}>
                  {conMapa ? 'Zonas y precios' : 'Elige tu zona'}
                </h2>
                {totales && !(grande && conMapa) ? (
                  <p className={f.dkResumen}>
                    <b>{totales.libres.toLocaleString('es-MX')}</b>{' '}
                    {conMapa ? 'lugares libres' : 'boletos disponibles'}
                    {totales.total
                      ? ` de ${totales.total.toLocaleString('es-MX')} ${conMapa ? 'butacas' : 'en total'}`
                      : ''}
                  </p>
                ) : null}
              </header>

              <ul
                className={f.dkZonas}
                data-colapsado={hayExtras && !verTodas ? 'si' : undefined}
                id="lista-zonas"
              >
                {filas.map(({ grupo, r, oferta, varias, clave }) => {
                  // Varias secciones de la misma familia (Gradería 2do nivel · 201…) van en una sola fila:
                  // en un recinto de 7,500 eran 40 renglones iguales.
                  const edadMas =
                    oferta.minAge != null && oferta.minAge > (eventMinAge ?? 0)
                      ? `Mayores de ${oferta.minAge} años`
                      : null;
                  const partes = zoneFamily(oferta.name || oferta.zone);
                  const nombre = varias ? grupo.family : withoutNote(oferta.name || oferta.zone);
                  const color = varias
                    ? relleno(grupo.items.map((o) => tonos.get(o.id)))
                    : tonos.get(oferta.id);
                  // Los mismos precios y colores que la leyenda del plano, para que las dos pantallas digan lo mismo.
                  const escalones =
                    grande && conMapa && varias && r.variosPrecios && !r.agotada
                      ? escalonesDeZona(grupo.items, tonos).reverse()
                      : [];
                  const nota = r.agotada
                    ? 'Agotada: lista de espera'
                    : r.pocas
                      ? 'Últimos lugares'
                      : varias
                        ? // Con el desglose por precio debajo, contarlas otra vez sobra.
                          escalones.length > 1
                          ? null
                          : `${grupo.items.length} secciones`
                        : unirConPunto([partes.note, edadMas]) || null;
                  return (
                    <li key={clave} data-extra={clavesBaratas.has(clave) ? undefined : 'si'}>
                      <button
                        type="button"
                        className={f.zona}
                        disabled={r.agotada}
                        aria-pressed={aqui ? elegida?.clave === clave : undefined}
                        style={{ '--z': color } as CSSProperties}
                        onClick={() =>
                          aqui ? setZonaElegida(clave) : onComprar(oferta.zone, false)
                        }
                      >
                        <span className={f.zonaNombre}>
                          <i aria-hidden="true" />
                          <span className={f.zonaTxt} title={nombre}>
                            {nombre}
                          </span>
                        </span>
                        <b className={f.zonaPrecio}>
                          {varias && r.variosPrecios ? <small>desde </small> : null}
                          {precio(r.desde)}
                        </b>
                        {r.pct !== null && !grande ? (
                          <span className={f.zonaBarra} aria-hidden="true">
                            <i style={{ width: `${r.pct}%` }} />
                          </span>
                        ) : null}
                        <span className={f.zonaLibres}>
                          {r.agotada ? (
                            'Agotada'
                          ) : grande && r.libres !== null ? (
                            r.pocas ? (
                              `${r.libres === 1 ? 'Queda' : 'Quedan'} ${r.libres.toLocaleString('es-MX')}`
                            ) : (
                              'Disponible'
                            )
                          ) : r.libres !== null ? (
                            <>
                              <b>{r.libres.toLocaleString('es-MX')}</b>{' '}
                              {r.libres === 1 ? 'libre' : 'libres'}
                              {r.total ? ` de ${r.total.toLocaleString('es-MX')}` : ''}
                            </>
                          ) : (
                            'Disponible'
                          )}
                          {nota && !r.agotada ? `\u00A0· ${nota}` : ''}
                        </span>
                        {escalones.length > 1 ? (
                          <span className={f.zonaEscalones}>
                            {escalones.map((e) => (
                              <span key={e.precio}>
                                <i style={{ background: e.color }} aria-hidden="true" />
                                <span>
                                  {e.cuales
                                    ? `${e.secciones === 1 ? 'Sección' : 'Secciones'} ${e.cuales}`
                                    : `${e.secciones} ${e.secciones === 1 ? 'sección' : 'secciones'}`}
                                  {e.limitada ? <small>Visibilidad limitada</small> : null}
                                </span>
                                <b>{precio(e.precio)}</b>
                              </span>
                            ))}
                          </span>
                        ) : null}
                        {!r.agotada && oferta.buyerTypePrices?.length ? (
                          <span className={f.zonaLibres}>
                            {unirConPunto(
                              oferta.buyerTypePrices.map((b) => `${b.name} ${precio(b.allInPrice)}`)
                            )}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {hayExtras ? (
                <button
                  type="button"
                  className={f.verMas}
                  aria-expanded={verTodas}
                  aria-controls="lista-zonas"
                  onClick={() => setVerTodas((v) => !v)}
                >
                  {verTodas ? 'Ver menos zonas' : `Ver las ${filas.length} zonas`}
                </button>
              ) : null}

              <div className={f.dkCta} ref={conMapa && !grande ? undefined : ctaRef}>
                {aqui ? (
                  <div className={g.eleccion}>
                    {elegida ? (
                      <div className={g.contador} role="group" aria-label="Cuántos boletos">
                        <button
                          type="button"
                          aria-label="Quitar un boleto"
                          disabled={cuantos <= 1}
                          onClick={() => setBoletos(cuantos - 1)}
                        >
                          −
                        </button>
                        <span aria-live="polite">
                          <b>{cuantos}</b> {cuantos === 1 ? 'boleto' : 'boletos'}
                        </span>
                        <button
                          type="button"
                          aria-label={cuantos >= tope ? `Máximo ${tope}` : 'Agregar un boleto'}
                          disabled={cuantos >= tope}
                          onClick={() => setBoletos(cuantos + 1)}
                        >
                          +
                        </button>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className={`${s6.btn} ${s6.oro} ${s6.gr}`}
                      disabled={!elegida}
                      onClick={seguir}
                    >
                      {elegida ? 'Continuar' : 'Primero elige una zona'}
                      {elegida ? <Flecha /> : null}
                    </button>
                  </div>
                ) : conMapa ? (
                  grande ? (
                    elegirEnPlano
                  ) : null
                ) : (
                  <button
                    type="button"
                    className={`${s6.btn} ${s6.oro} ${s6.gr}`}
                    onClick={() => onComprar(null, false)}
                  >
                    Elegir boletos
                    <Flecha />
                  </button>
                )}
                {anunciado > 0 ? (
                  <p className={f.fino}>
                    {conMapa
                      ? 'Precios finales, con cargo por servicio e IVA. Tu lugar lo eliges en el siguiente paso.'
                      : grande
                        ? 'Precios finales, con cargo por servicio e IVA. Este evento no tiene mapa: te damos los mejores lugares libres de la zona que elijas.'
                        : 'Precios finales, con cargo por servicio e IVA. Te asignamos los mejores lugares disponibles.'}
                  </p>
                ) : null}
              </div>
            </section>
          )}
        </div>

        {grande ? <AntesDelRecinto datos={datos} ficha={grande} /> : null}

        {/* ------------------------------------------------------------- el recinto (una sola vez) */}
        {venueName ? (
          <section
            className={`${t.envoltura} ${f.seccion}${grande ? ` ${g.ancla}` : ''}`}
            id="recinto"
            aria-labelledby="recinto-titulo"
          >
            <div
              className={`${f.recinto} ${t.sobreOscuro}${grande?.fotoRecinto ? ` ${g.recintoCon}` : ''}`}
            >
              {grande ? <FotoRecinto src={grande.fotoRecinto} nombre={venueName} /> : null}
              <div className={f.recintoTexto}>
                <p className={f.recintoKick}>El recinto</p>
                <h2 id="recinto-titulo" className={f.recintoNombre}>
                  {venueName}
                </h2>
                {direccionRecinto ? <p className={f.recintoDir}>{direccionRecinto}</p> : null}
                <div className={f.recintoBotones}>
                  {venueAddress || venueCity ? (
                    <a
                      className={`${t.btn} ${t.cristal}`}
                      href={mapsHref([venueAddress, venueName, venueCity])}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {grande ? (
                        <Ico id="pin" />
                      ) : (
                        <IconoModulo id="como_llegar" tam={32} fijo="oscuro" />
                      )}
                      Cómo llegar
                    </a>
                  ) : null}
                  {canBuy && conMapa && !grande ? (
                    <button
                      type="button"
                      className={`${t.btn} ${t.champ}`}
                      onClick={() => onComprar(null, true)}
                      {...AL_ACERCARSE}
                    >
                      <Icono nombre="cubo3d" tam={20} />
                      Explorar en 3D
                    </button>
                  ) : null}
                  {venueSlug ? (
                    <Link href={`/venues/${venueSlug}`} className={f.recintoEnlace}>
                      Ver recinto
                    </Link>
                  ) : null}
                </div>
              </div>
              {(!grande && (totales?.total || grupos.length)) || boxOfficeHours ? (
                <dl className={f.recintoDatos}>
                  {/* Al comprador no le sirve cuántos boletos hay ni cuántas zonas: solo la taquilla. */}
                  {!grande && totales?.total ? (
                    <div>
                      <dt>Aforo</dt>
                      <dd>{totales.total.toLocaleString('es-MX')}</dd>
                    </div>
                  ) : null}
                  {!grande && grupos.length ? (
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
              ) : null}
              {grande && conMapa ? (
                <VistaPorZona
                  recinto={venueName}
                  mapData={mapData}
                  zonas={zonasPrecio}
                  zonaDe={zonaDeSeccion}
                  categoria={category}
                />
              ) : null}
              {grande ? <Horarios datos={datos} ficha={grande} /> : null}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------------- lo que conviene saber */}
        {grande ? (
          <DespuesDelRecinto datos={datos} ficha={grande} />
        ) : (
          <section className={`${t.envoltura} ${f.seccion}`} aria-labelledby="saber-titulo">
            <header className={f.secCab}>
              <div>
                <p className={t.kicker}>Antes de ir</p>
                <h2 id="saber-titulo" className={f.secTitulo}>
                  Lo que conviene saber
                </h2>
              </div>
            </header>
            <div className={f.saber}>
              <article className={`${t.tarjeta} ${f.saberCard}`} aria-labelledby="acerca-titulo">
                <h3 id="acerca-titulo">Acerca del evento</h3>
                {about ? <p className={f.acercaTexto}>{about}</p> : null}
                <dl className={f.datos}>
                  <div>
                    <dt>Inicio</dt>
                    <dd>
                      {fechaConAnio(startsAt, zona)}, {horaCorta(startsAt, zona)} h
                      {nota ? `\u00A0· ${nota}` : ''}
                    </dd>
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
                </dl>
              </article>

              <article className={`${t.tarjeta} ${f.saberCard}`} aria-labelledby="pol-titulo">
                <h3 id="pol-titulo">Políticas del evento</h3>
                <ul className={f.politicas}>
                  <li>
                    <IconoModulo id="compras" tam={52} />
                    <span>
                      {p.refundTerms ? (
                        <span style={{ display: 'block', whiteSpace: 'pre-line' }}>
                          {p.refundTerms}
                        </span>
                      ) : p.refundable === false ? (
                        'No reembolsable salvo cancelación del organizador. '
                      ) : (
                        'Reembolsable según la política publicada. '
                      )}
                      <Link href="/terminos#reembolsos">Ver detalle</Link>
                    </span>
                  </li>
                  <li>
                    <IconoModulo id="transferencias" tam={52} />
                    <span>
                      {p.nonTransferable || p.transferAllowed === false
                        ? 'Este boleto no se puede transferir.'
                        : 'Puedes transferir el boleto a otra persona desde tu cuenta.'}
                    </span>
                  </li>
                  <li>
                    <IconoModulo id="reventa" tam={52} />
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
        )}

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
                    variante="web"
                    respaldo={sizedImage(poster, 200)}
                    alt=""
                    sizes="104px"
                    className={f.barraImg}
                  />
                ) : null}
              </span>
              <span className={f.barraTexto}>
                {/* Un título largo no cabe en una línea sin «…»: la barra usa fecha y recinto como encabezado. */}
                {title.length > 44 ? (
                  <>
                    <b>{cuando}</b>
                    <span>{venueName}</span>
                  </>
                ) : (
                  <>
                    <b>{title}</b>
                    <span>{unirConPunto([cuando, venueName])}</span>
                  </>
                )}
              </span>
              <span className={f.barraPrecio}>
                {aqui && elegida ? (
                  <>
                    <small>precio final por boleto</small>
                    <b>{precio(elegida.r.desde)}</b>
                  </>
                ) : (
                  <>
                    <small>{anunciado > 0 ? 'desde · precio final' : 'Elige tu zona'}</small>
                    {anunciado > 0 ? <b>{precio(anunciado)}</b> : null}
                  </>
                )}
              </span>
              <button type="button" className={`${s6.btn} ${s6.oro}`} onClick={seguir}>
                {aqui && elegida
                  ? `Continuar con ${cuantos}`
                  : aqui
                    ? 'Elegir boletos'
                    : 'Elegir lugares'}
                <span className={t.srOnly}> y comprar boletos</span>
                <Flecha />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </TiendaRaiz>
  );
}
