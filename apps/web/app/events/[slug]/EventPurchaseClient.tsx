'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react';
import { useRouter } from 'next/navigation';
import { SeatMapViewer, type SelectedSeatInfo } from '@/components/SeatMapViewer';
import {
  describeInventoryError,
  describeNetworkError,
  type InventoryError,
} from '@/components/seatmap/errors';
import {
  ensureGuestSession,
  renewGuestSession,
  peekGuestSessionId,
} from '@/components/seatmap/session';
import { HoldErrorNotice } from '@/components/seatmap/HoldErrorNotice';
import { flatSeats, normalizeSeatMap, resolveOfferForSection } from '@boletera/venue-engine';
import { esAireLibre } from '@/lib/tienda/aire-libre';
import type { PantallaEscenario, Venue3DViewerProps } from '@boletera/venue-3d';
import { precioCorto } from '@/lib/tienda/precio';
import { detectarEntornoVisor, esTelefonoTactil, visorRealistaActivo } from '@/lib/tienda/visor';
import Link from 'next/link';
import { formatTicketAmount } from '@boletera/ui';
import { useCartStore, type CartOfferLine } from '@/lib/cart-store';
import {
  FORMA_DE_PAGO_POR_OMISION,
  fetchCartPricing,
  pricingTotal,
  type CartPricing,
} from '@/lib/pricing';
import { precioFinal } from '@/lib/tienda/ficha';
import { useWaitingRoom } from '@/components/waiting-room/useWaitingRoom';
import { CHAMPANA_ZONA, relleno } from '@/lib/tienda/tonos';
import { leyendaDePrecios, tonosDelPlano, tonosSobrios } from '@/lib/tienda/plano';
import { decirLugares, numeroDe, zonasDelPrecio } from '@/lib/tienda/lugares';
import { AL_ACERCARSE } from '@/lib/tienda/precarga-3d';
import { buscarZona } from '@/lib/tienda/zona-elegida';
import { sinPartir, unirConPunto } from '@/lib/tienda/separadores';
import { horaCorta } from '@/lib/tienda/fechas';
import {
  cantidadAlElegirZona,
  cantidadInicial,
  haySeleccion,
  textoContinuar,
} from '@/lib/tienda/seleccion';
import { lineasDeCotizacion } from '@/lib/tienda/cotizacion';
import { Icono } from '@/components/tienda/Icono';
import { AVISO_SIN_JUNTOS, pedirAvisoSinJuntos } from '@/lib/tienda/juntos';
import { SIN_ACCESIBLES_SUFICIENTES, cuerpoApartadoPorCantidad } from '@/lib/tienda/apartado';
import { releaseHolds } from '@/lib/release-holds';
import { seatSummaryLines } from '@/components/seatmap/seat-labels';
import t from '@/components/tienda/tienda.module.scss';
import { sortOffersForDisplay } from '@/lib/offer-order';
import { groupByFamily, withoutNote, zoneFamily } from '@/lib/zone-family';
import { WaitingRoomGate } from '@/components/waiting-room/WaitingRoomGate';
import { isQueueRejection } from '@/components/waiting-room/queue-client';
import { HumanChallenge, type IssuedPowChallenge } from '@/components/HumanChallenge';
import { HoldStickyBar } from '@/components/HoldStickyBar';
import { secondsUntil } from '@/lib/payment-window';
import l from './lugares.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Offer = {
  id: string;
  zone: string;
  name?: string;
  basePrice: string;
  allInPrice?: number;
  remainingQuantity?: number;
  isAvailable?: boolean;
  sortOrder?: number | null;
};

type HoldResponse = {
  holds?: { id: string; seatId?: string | null }[];
  expiresAt?: string;
  seats?: {
    seatId?: string | null;
    label?: string;
    section?: string;
    row?: string;
    seatNumber?: string;
  }[];
  mode?: 'RESERVED' | 'GA';
  /** false = no había tantos juntos y vienen sueltos. */
  together?: boolean;
};

function isInventoryError(value: unknown): value is InventoryError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof (value as InventoryError).message === 'string'
  );
}

/**
 * El visor 3D carga texturas que suspenden el render. Sin un límite propio, la suspensión subía hasta el
 * `loading.tsx` de la ruta y, al elegir una butaca en el teléfono, toda la página se cambiaba por el esqueleto
 * «Cargando el evento» (auditoría de procesos, 20-12-2026). Aquí solo espera el recuadro del visor.
 */
function withSuspense(
  Viewer: ComponentType<Venue3DViewerProps>
): ComponentType<Venue3DViewerProps> {
  function Viewer3DWithFallback(props: Venue3DViewerProps) {
    return (
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="Cargando la vista 3D"
            style={{
              height: props.height ?? 360,
              borderRadius: 16,
              background: 'rgba(255, 255, 255, 0.04)',
            }}
          />
        }
      >
        <Viewer {...props} />
      </Suspense>
    );
  }
  return Viewer3DWithFallback;
}

export function EventPurchaseClient({
  eventId,
  eventTitle,
  slug,
  startsAt,
  timezone,
  venueName,
  venueCity,
  mapData,
  offers,
  minPrice = 0,
  minPriceAllIn,
  currency = 'MXN',
  focusZone = null,
  image = null,
  allowResale,
  initialView3d = false,
  tono,
  categoria,
  onVolver,
  vistaEjemplo = null,
  pantalla,
  grande = false,
  boletos = null,
}: {
  eventId: string;
  eventTitle?: string;
  slug?: string;
  startsAt?: string;
  /** Zona IANA del evento (la manda la API): la hora del carrito y del pago se lee en la del recinto. */
  timezone?: string;
  venueName?: string;
  venueCity?: string;
  mapData: unknown;
  offers: Offer[];
  minPrice?: number;
  /** Precio final al comprador (cargos e IVA incluidos). */
  minPriceAllIn?: number;
  currency?: string;
  focusZone?: string | null;
  /** Miniatura del evento para la lista de opciones. */
  image?: string | null;
  allowResale?: boolean;
  /** La ficha manda aquí al tocar «Vista 3D»: el recinto abre ya en 3D. */
  initialView3d?: boolean;
  /** Matiz del evento (de su arte): el plano, la lista de zonas y el 3D usan los mismos colores. */
  tono: { h: number; k: number };
  /** `EventCategory` tal cual viene de la API (MUSIC, COMEDY, SPORTS…): el visor 3D decide con ella quién sale en el escenario. */
  categoria?: string;
  /** Recinto a pantalla completa: «‹» de la fila de controles (vuelve a la ficha). */
  onVolver?: () => void;
  /** Foto de ejemplo de la vista desde una butaca (render del recinto), si existe para este evento. */
  vistaEjemplo?: { src: string; alt: string } | null;
  /** La pantalla grande del escenario 3D (arte del evento); sin ella queda apagada. */
  pantalla?: PantallaEscenario;
  /** Tienda «en grande» (con `TIENDA_GRANDE`): el plano pulido. Sin esto, el de siempre. */
  grande?: boolean;
  /** Cuántos boletos eligió ya en la ficha (eventos sin plano). */
  boletos?: number | null;
}) {
  const router = useRouter();
  const addToCart = useCartStore((s) => s.addItem);
  const cartItems = useCartStore((s) => s.items);
  const cartExpiresAt = useMemo(() => {
    const mine = cartItems.filter((i) => i.eventId === eventId && secondsUntil(i.expiresAt) > 0);
    if (!mine.length) return null;
    return mine.reduce(
      (soonest, item) =>
        !soonest || new Date(item.expiresAt).getTime() < new Date(soonest).getTime()
          ? item.expiresAt
          : soonest,
      null as string | null
    );
  }, [cartItems, eventId]);
  const orderedOffers = useMemo(() => sortOffersForDisplay(offers), [offers]);
  const tones = useMemo(
    () => (grande ? tonosSobrios(orderedOffers) : tonosDelPlano(orderedOffers, tono.h, tono.k)),
    [orderedOffers, tono.h, tono.k, grande]
  );
  // Recintos grandes: decenas de secciones del mismo nivel y precio se listan juntas.
  const offerGroups = useMemo(
    () => groupByFamily(orderedOffers, (o) => o.name || o.zone),
    [orderedOffers]
  );
  // Leyenda del modo Precio: cada color del plano con su precio.
  const leyenda = useMemo(() => {
    const lista = leyendaDePrecios(orderedOffers, tones);
    // Tienda nueva: del más barato al más caro, igual que la ficha.
    return grande ? lista.reverse() : lista;
  }, [orderedOffers, tones, grande]);
  const [openFamily, setOpenFamily] = useState<string | null>(null);
  /** Teléfono: la lista de zonas va plegada (solo se ve la zona elegida) para no alargar la página. */
  const [zonasAbiertas, setZonasAbiertas] = useState(false);
  /**
   * «Mejor lugar» sin lugares juntos: los lugares ya están apartados, pero antes de pagar se le dice a quien compra y
   * decide (seguir con los más cercanos o buscar otra zona). La referencia guarda lo mismo para soltarlos al salir.
   */
  const [sinJuntos, setSinJuntos] = useState<{
    lines: CartOfferLine[];
    expiresAt: string;
    resumen: string[];
  } | null>(null);
  const sinJuntosRef = useRef<typeof sinJuntos>(null);
  const sinJuntosBox = useRef<HTMLDivElement | null>(null);
  /** «Necesito un lugar accesible»: el visor abre «Elegir por lista» con el filtro puesto y avisa cuando ya lo hizo. */
  const [pedirAccesible, setPedirAccesible] = useState(false);
  /** «Necesito un lugar accesible»: el mejor lugar se aparta SOLO entre butacas accesibles (solo cuenta en «mejor lugar»). */
  const [soloAccesible, setSoloAccesible] = useState(false);
  const accesibleListo = useCallback(() => setPedirAccesible(false), []);
  /**
   * Sala de espera. Va por delante de todo lo demás: si el evento la tiene
   * activa, el API responde 403 a cualquier hold sin pase, así que dejar elegir
   * butacas antes de tener turno sería enseñar una compra que no existe.
   */
  const room = useWaitingRoom(eventId);
  const { getPass: getQueuePass, onQueueRejected, releaseSpot } = room;
  const normalized = useMemo(() => normalizeSeatMap(mapData), [mapData]);
  const seats2d = useMemo(() => flatSeats(normalized), [normalized]);
  const hasSeatMap = seats2d.length > 0;
  /** Recinto sin butacas numeradas pero con sus zonas dibujadas: también lleva plano y 3D; se compra por zona y cantidad. */
  const soloZonas = useMemo(
    () =>
      !hasSeatMap &&
      normalized.sections.some(
        (s) =>
          (s.capacity ?? 0) > 0 &&
          (s.shape?.points?.length ?? 0) >= 3 &&
          resolveOfferForSection(offers, s.slug, s.name)
      ),
    [hasSeatMap, normalized.sections, offers]
  );

  const [seats3dStatus, setSeats3dStatus] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [view3d, setView3d] = useState(initialView3d);
  const [Venue3DViewer, setVenue3DViewer] = useState<ComponentType<Venue3DViewerProps> | null>(
    null
  );
  const [viewer3dError, setViewer3dError] = useState<string | null>(null);
  /**
   * Dibujo 3D realista del visor. Un solo interruptor (`NEXT_PUBLIC_VISOR_REALISTA=0` lo apaga) y se apaga solo sin
   * WebGL o en un equipo justo (`lib/tienda/visor.ts`): ahí queda el dibujo de siempre.
   */
  const [realista, setRealista] = useState(false);
  useEffect(() => {
    const activo = visorRealistaActivo(detectarEntornoVisor());
    setRealista(activo);
    // Galería 24-12-2026: el recinto abre en 3D a pantalla completa donde el equipo puede; si no, el plano.
    // En el teléfono abre el plano (ligero y táctil); el 3D se pide con su botón.
    // En grande, la tableta de pie también: el recinto a lo ancho quedaba chico entre dos bandas negras.
    const deTabletaDePie =
      grande && window.matchMedia('(max-width: 1100px) and (orientation: portrait)').matches;
    if (activo && (hasSeatMap || soloZonas) && !esTelefonoTactil() && !deTabletaDePie)
      setView3d(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [loading, setLoading] = useState(false);
  const [buyMode, setBuyMode] = useState<'map' | 'best' | 'ga'>(hasSeatMap ? 'map' : 'ga');
  const [qty, setQty] = useState(() => boletos ?? cantidadInicial(focusZone));
  /** Último error de reserva ya traducido a algo accionable. */
  const [holdError, setHoldError] = useState<InventoryError | null>(null);
  /** Código de preventa: el campo se abre a pedido o cuando la fase lo exige. */
  const [accessCode, setAccessCode] = useState('');
  const [codeOpen, setCodeOpen] = useState(false);
  const summaryObserver = useRef<ResizeObserver | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  /** Butacas que perdimos en un 409: el mapa las señala. */
  const [conflictSeatIds, setConflictSeatIds] = useState<string[]>([]);
  /** Cambiarlo obliga al visor a resincronizar el inventario. */
  const [resyncToken, setResyncToken] = useState(0);
  const [zonePick, setZonePick] = useState<string | null>(focusZone);
  /** Elegir zona (lista, plano o 3D) propone dos boletos; antes no hay nada elegido. */
  const elegirZona = useCallback((zona: string) => {
    setZonePick(zona);
    setQty(cantidadAlElegirZona);
  }, []);
  /**
   * «Mejor lugar» en la tienda en grande: butacas concretas que propone el servidor sin apartarlas. Quedan elegidas en
   * el plano (se ven fila y asiento antes de pagar) y la cantidad las vuelve a pedir. Tocar otra butaca lo deja en
   * elección a mano.
   */
  const [propuesta, setPropuesta] = useState<{
    offerId: string;
    ids: string[];
    juntos: boolean;
  } | null>(null);
  const [proponiendo, setProponiendo] = useState(false);
  const pedidoPropuesta = useRef(0);
  const [allIn, setAllIn] = useState<number | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [totalMoved, setTotalMoved] = useState(false);
  /** Desglose de la última cotización (subtotal, cargo por servicio, IVA, descuento): lo manda el API, no se recalcula. */
  const [quote, setQuote] = useState<CartPricing | null>(null);
  /** Selección para la que se pidió `quote`: si cambió, el desglose es viejo y no se enseña. */
  const [quoteKey, setQuoteKey] = useState('');
  /** `precio`: cada zona con su color. `ocupacion`: libres en champaña y las zonas se apagan al llenarse. */
  const [colorMode, setColorMode] = useState<'precio' | 'ocupacion'>('precio');
  /** Teléfono: el 3D de órbita mide menos para que quepa con la barra de compra. */
  const [estrecho, setEstrecho] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 720px)');
    const sync = () => setEstrecho(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  /** Última cotización: «El total cambió» solo si cambia SIN tocar la selección. */
  const lastQuote = useRef<{ key: string; total: number } | null>(null);

  const focusedOffer = useMemo(() => {
    // Sin zona elegida no se resalta ninguna; con una sola zona no hay nada que elegir.
    if (!zonePick) return offers.length === 1 ? (offers[0] ?? null) : null;
    return buscarZona(offers, zonePick, (o) => o.zone);
  }, [zonePick, offers]);

  const seatsForFocusedOffer = useMemo(() => {
    if (!focusedOffer) return [];
    return seats2d.filter((seat) => {
      const sec = normalized.sections.find((s) => s.id === seat.sectionId);
      const offer = resolveOfferForSection(offers, sec?.slug ?? '', seat.sectionName);
      return offer?.id === focusedOffer.id;
    });
  }, [focusedOffer, seats2d, normalized.sections, offers]);

  // True GA only when there is no seat map, or the focused zone is GA and has no seats.
  const isGaOffer = useMemo(() => {
    if (!hasSeatMap) return true;
    if (!focusedOffer || !zonePick) return false;
    if (seatsForFocusedOffer.length > 0) return false;
    const label = `${focusedOffer.zone} ${focusedOffer.name ?? ''}`.toLowerCase();
    return /\bga\b|general|pista/.test(label);
  }, [hasSeatMap, focusedOffer, zonePick, seatsForFocusedOffer.length]);

  useEffect(() => {
    if (!hasSeatMap) {
      setBuyMode('ga');
      return;
    }
    if (isGaOffer) setBuyMode('ga');
    else setBuyMode((m) => (m === 'ga' ? 'map' : m));
  }, [hasSeatMap, isGaOffer]);
  /** Se enseña el recinto (plano o 3D). Sin esto, la compra es solo la lista de zonas. */
  const conMapa = hasSeatMap ? !isGaOffer : soloZonas;

  // La vista desde el asiento usa el mismo visor 3D: se carga al elegir butaca. En el teléfono, solo si se pide:
  // cargar el 3D completo con el primer toque dejaba a Safari de iPhone sin memoria a media compra.
  const [telefono, setTelefono] = useState(false);
  const [vistaPedida, setVistaPedida] = useState(false);
  useEffect(() => setTelefono(esTelefonoTactil()), []);
  const vistaAsiento = !telefono || vistaPedida;
  /** Safari de iPhone le quitó la GPU al 3D (memoria): de vuelta al plano, con los asientos elegidos y un aviso. */
  const sinMemoria3d = useCallback(() => {
    setView3d(false);
    setVistaPedida(false);
    setViewer3dError(
      'El 3D no cupo en la memoria de este teléfono. Seguimos en el plano y tus asientos siguen elegidos.'
    );
  }, []);
  const want3d = view3d || (buyMode === 'map' && selected.length > 0 && vistaAsiento);

  // El visor avisa al pintar sus primeros cuadros. Si nunca avisa (GPU rara), a los 8 s se muestra igual.
  const [visorListo, setVisorListo] = useState(false);
  useEffect(() => {
    if (!grande) return;
    if (!view3d) setVisorListo(false);
    if (!view3d || !Venue3DViewer) return;
    const t = window.setTimeout(() => setVisorListo(true), 8000);
    return () => window.clearTimeout(t);
  }, [grande, view3d, Venue3DViewer]);

  useEffect(() => {
    if (!want3d || Venue3DViewer || viewer3dError) return;
    let cancelled = false;
    import('@boletera/venue-3d')
      .then((m) => {
        if (cancelled) return;
        setVenue3DViewer(() => withSuspense(m.Venue3DViewer));
      })
      .catch(() => {
        if (cancelled) return;
        setViewer3dError('No se pudo cargar la vista 3D');
        setView3d(false);
      });
    return () => {
      cancelled = true;
    };
  }, [want3d, Venue3DViewer, viewer3dError]);

  useEffect(() => {
    fetch(`${API}/3d/events/${eventId}/interactive`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.statusBySeat && typeof data.statusBySeat === 'object') {
          setSeats3dStatus(data.statusBySeat as Record<string, string>);
          return;
        }
        if (!data.venue) return;
        const status: Record<string, string> = {};
        for (const section of data.venue as { seats?: { id: string; status?: string }[] }[]) {
          for (const s of section.seats ?? []) {
            if (s.status) status[s.id] = s.status;
          }
        }
        setSeats3dStatus(status);
      })
      .catch(() => {});
  }, [eventId]);

  // Pista general (de pie): en 3D se llena de gente según lo vendido de su zona.
  const gaZones3d = useMemo(
    () =>
      normalized.sections
        .filter(
          (sec) =>
            !sec.seats.length && (sec.capacity ?? 0) > 0 && (sec.shape?.points?.length ?? 0) >= 3
        )
        .map((sec) => {
          const offer = resolveOfferForSection(offers, sec.slug, sec.name);
          const capacity = sec.capacity ?? 0;
          const left = offers.find((o) => o.id === offer?.id)?.remainingQuantity ?? capacity;
          return {
            id: sec.id,
            name: sec.name,
            points: sec.shape!.points,
            capacity,
            sold: Math.max(0, capacity - left),
            color: (grande && offer && tones.get(offer.id)) || sec.color,
            levelId: sec.levelId,
          };
        }),
    [normalized.sections, offers, grande, tones]
  );

  const seatsFor3d = useMemo(() => {
    // Mismo color que el plano 2D y la lista de zonas: el tono del escalón de precio.
    return seats2d.map((seat) => {
      const sec = normalized.sections.find((s) => s.id === seat.sectionId);
      const offer = resolveOfferForSection(offers, sec?.slug ?? '', seat.sectionName);
      return {
        id: seat.id,
        label: seat.label,
        x: seat.x,
        y: seat.y,
        z: seat.position?.y ?? seat.elevation ?? 0,
        rotation: seat.rotation ?? 0,
        row: seat.row,
        elevation: seat.elevation,
        position: seat.position,
        rotation3d: seat.rotation3d,
        coord3d: seat.coord3d,
        visibility: seat.visibility,
        metadata: seat.metadata,
        section: seat.sectionName,
        color: (offer && tones.get(offer.id)) || seat.sectionColor || '#17171A',
        price: offer ? precioFinal(offer) : undefined,
        levelId: seat.levelId,
        status: seat.visibility?.blocked
          ? ('blocked' as const)
          : (seats3dStatus[seat.id] as 'available' | 'held' | 'sold' | 'blocked') || 'available',
      };
    });
  }, [seats2d, normalized.sections, offers, tones, seats3dStatus]);

  const selectedInfo: SelectedSeatInfo[] = useMemo(() => {
    return selected
      .map((id) => {
        const seat = seats2d.find((s) => s.id === id);
        if (!seat) return null;
        const sec = normalized.sections.find((s) => s.id === seat.sectionId);
        const offer = resolveOfferForSection(offers, sec?.slug ?? '', seat.sectionName);
        return {
          seatId: id,
          label: seat.label,
          sectionName: seat.sectionName,
          sectionSlug: sec?.slug ?? '',
          price: offer ? Number(offer.basePrice) : 0,
          offerId: offer?.id ?? '',
        };
      })
      .filter((x): x is SelectedSeatInfo => Boolean(x));
  }, [selected, seats2d, normalized.sections, offers]);

  const selectionKey =
    buyMode === 'map'
      ? selectedInfo.map((info) => `${info.offerId}:${info.seatId}`).join('|')
      : `${focusedOffer?.id ?? ''}:${qty}`;

  useEffect(() => {
    const items =
      buyMode === 'map'
        ? Array.from(
            selectedInfo.reduce((map, info) => {
              if (!info.offerId) return map;
              map.set(info.offerId, (map.get(info.offerId) ?? 0) + 1);
              return map;
            }, new Map<string, number>())
          ).map(([offerId, quantity]) => ({ offerId, quantity }))
        : focusedOffer && qty > 0
          ? [{ offerId: focusedOffer.id, quantity: qty }]
          : [];
    if (!items.length) {
      setAllIn(0);
      setQuote(null);
      setPricingLoading(false);
      return;
    }
    const controller = new AbortController();
    setPricingLoading(true);
    // Con la forma de pago que el cobro trae marcada: el total de aquí es el del resumen.
    fetchCartPricing(
      API,
      { eventId, items, paymentMethod: FORMA_DE_PAGO_POR_OMISION },
      controller.signal
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data) {
          setAllIn(null);
          setQuote(null);
          return;
        }
        const next = pricingTotal(data);
        // Agregar o quitar una butaca cambia el total y no es una sorpresa: el
        // aviso es para el precio que se mueve con la MISMA selección (precio
        // dinámico). Antes saltaba al elegir la segunda butaca y no se quitaba.
        const previous = lastQuote.current;
        if (previous && previous.key === selectionKey) {
          if (Math.abs(previous.total - next) >= 0.01) setTotalMoved(true);
        } else {
          setTotalMoved(false);
        }
        lastQuote.current = { key: selectionKey, total: next };
        setQuote(data);
        setQuoteKey(selectionKey);
        setAllIn(next);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPricingLoading(false);
      });
    return () => controller.abort();
  }, [eventId, selectionKey, buyMode, focusedOffer, qty, selectedInfo]);

  // En teléfono y tableta el resumen es una barra fija: la página reserva su altura real para que no tape nada.
  const summaryRef = useCallback((node: HTMLDivElement | null) => {
    summaryObserver.current?.disconnect();
    summaryObserver.current = null;
    const root = document.documentElement;
    if (!node) {
      root.style.removeProperty('--compra-barra');
      return;
    }
    const measure = () => root.style.setProperty('--compra-barra', `${node.offsetHeight}px`);
    measure();
    summaryObserver.current = new ResizeObserver(measure);
    summaryObserver.current.observe(node);
  }, []);

  function toggleSeat(seatId: string) {
    setSelected((prev) => {
      if (prev.includes(seatId)) return prev.filter((id) => id !== seatId);
      if (prev.length >= 8) return prev;
      return [...prev, seatId];
    });
  }

  function groupLines(infos: SelectedSeatInfo[], holdBySeat: Map<string, string>): CartOfferLine[] {
    const byOffer = new Map<string, CartOfferLine>();
    for (const info of infos) {
      const holdId = holdBySeat.get(info.seatId);
      if (!holdId || !info.offerId) continue;
      const existing = byOffer.get(info.offerId);
      // «Zona · Fila A · Asiento 6» con el aviso de vista tal cual: el pago y el boleto lo separan y lo dicen una vez.
      const seat = seats2d.find((x) => x.id === info.seatId);
      const row = seat?.row?.trim();
      const number = numeroDe({ label: info.label, row });
      const label = row
        ? `${info.sectionName ? `${info.sectionName} · ` : ''}Fila ${row} · Asiento ${number}`
        : info.sectionName
          ? `${info.sectionName} · ${info.label}`
          : info.label;
      if (existing) {
        existing.holdIds.push(holdId);
        existing.seatLabels = [...(existing.seatLabels ?? []), label];
        existing.quantity += 1;
        existing.lineTotal = (existing.lineTotal ?? 0) + info.price;
      } else {
        const offer = offers.find((o) => o.id === info.offerId);
        byOffer.set(info.offerId, {
          offerId: info.offerId,
          offerName: offer?.name || offer?.zone,
          holdIds: [holdId],
          seatLabels: [label],
          quantity: 1,
          lineTotal: info.price,
        });
      }
    }
    return Array.from(byOffer.values());
  }

  /**
   * Reserva con identidad de invitado estable.
   *
   * Tres reglas del contrato nuevo que aquí se respetan explícitamente:
   *  · `sessionId` SIEMPRE (400 si falta y no hay JWT). Antes se generaba un
   *    UUID nuevo por petición, lo que rompía el tope de 10 boletos y hacía
   *    imposible liberar el propio hold (DELETE → 403).
   *  · NUNCA `x-channel` ni `x-cashier-id` en rutas públicas → 403.
   *  · La identidad la EMITE Y FIRMA el servidor (`POST /inventory/session`).
   *    Antes la inventaba el navegador, asi que el tope por comprador se
   *    imponia sobre un valor que el comprador elegia y bastaba con cambiarlo
   *    en cada peticion para saltarselo.
   *  · Un 400 por `sessionId` (caducada o de una version anterior) se resuelve
   *    pidiendo otra al servidor y reintentando una vez, sin enseñar nada al
   *    comprador.
   *  · `queuePass` en todo hold cuando la sala nos admitió. En eventos sin sala
   *    el API lo ignora; en eventos con sala, su ausencia es un 403.
   */
  const [clearanceToken, setClearanceToken] = useState<string | null>(null);
  const [needChallenge, setNeedChallenge] = useState(false);
  const [pendingChallenge, setPendingChallenge] = useState<IssuedPowChallenge | null>(null);
  /** Tras resolver el reto «Soy una persona» el apartado se reintenta solo: no hay que volver a tocar «Continuar». */
  const retryAfterChallenge = useRef(false);
  const challengeBox = useRef<HTMLDivElement | null>(null);
  const holdErrorBox = useRef<HTMLDivElement | null>(null);

  const postHold = useCallback(
    async (endpoint: string, body: Record<string, unknown>): Promise<HoldResponse> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const sessionId = attempt === 0 ? await ensureGuestSession() : await renewGuestSession();
        let res: Response;
        try {
          res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // `JSON.stringify` descarta `undefined`: sin pase no se manda el campo.
            body: JSON.stringify({
              ...body,
              sessionId,
              queuePass: getQueuePass(),
              accessCode: accessCode.trim() || undefined,
              clearanceToken: clearanceToken || undefined,
            }),
          });
        } catch {
          throw describeNetworkError();
        }
        let payload: unknown = null;
        try {
          payload = await res.json();
        } catch {
          // Algunas respuestas de error llegan sin cuerpo; el status basta.
        }
        if (res.ok) return (payload ?? {}) as HoldResponse;
        // Un 403 de la fila no es un error de inventario: el pase caducó, se
        // perdió o la sala se activó mientras el comprador miraba el mapa.
        // Se le devuelve a la sala explicando qué pasó, en vez de enseñarle
        // «esa reserva pertenece a otra sesión», que no dice nada y asusta.
        if (res.status === 428) {
          retryAfterChallenge.current = true;
          setNeedChallenge(true);
          const rawChallenge =
            payload && typeof payload === 'object'
              ? (payload as { challenge?: Partial<IssuedPowChallenge> }).challenge
              : undefined;
          if (
            rawChallenge?.challengeId &&
            rawChallenge.salt &&
            typeof rawChallenge.bits === 'number' &&
            rawChallenge.bits > 0
          ) {
            setPendingChallenge({
              challengeId: rawChallenge.challengeId,
              salt: rawChallenge.salt,
              bits: rawChallenge.bits,
              provider: rawChallenge.provider,
            });
          } else {
            setPendingChallenge(null);
          }
          const challengeError: InventoryError = {
            kind: 'forbidden',
            message: 'Confirma que eres una persona para continuar con la compra.',
            selfHealing: false,
            staleMap: false,
          };
          throw challengeError;
        }
        if (isQueueRejection(res.status, payload)) {
          onQueueRejected();
          const queueError: InventoryError = {
            kind: 'forbidden',
            message:
              'Este evento tiene sala de espera y tu pase ya no era válido. Te devolvimos a la fila.',
            selfHealing: false,
            staleMap: false,
          };
          throw queueError;
        }
        const error = describeInventoryError(res.status, payload);
        if (error.selfHealing && attempt === 0) continue;
        throw error;
      }
      throw describeInventoryError(500);
    },
    [getQueuePass, onQueueRejected, accessCode, clearanceToken]
  );

  /** Un 409 no puede dejar al comprador mirando un spinner: se marca y se sigue. */
  function handleHoldFailure(raw: unknown) {
    const error = isInventoryError(raw) ? raw : describeNetworkError();
    setHoldError(error);
    if (error.kind === 'access-code') {
      setCodeOpen(true);
      // Tras pintar el campo, el foco va ahí para escribir sin buscarlo.
      requestAnimationFrame(() => codeInputRef.current?.focus());
    }
    if (error.seatId) {
      setConflictSeatIds([error.seatId]);
      setSelected((prev) => prev.filter((id) => id !== error.seatId));
    }
    if (error.staleMap) setResyncToken((t) => t + 1);
  }

  function goCheckout(lines: CartOfferLine[], expiresAt: string) {
    const seatCount = lines.reduce((s, l) => s + l.quantity, 0);
    addToCart({
      eventId,
      eventTitle: eventTitle ?? 'Evento',
      slug,
      startsAt,
      timezone,
      venueName,
      venueCity,
      image,
      expiresAt,
      seatCount,
      currency,
      lines,
    });
    // Los lugares ya están apartados y el pase queda guardado: mantener el
    // sitio en la fila sólo alargaría la espera de los que vienen detrás.
    releaseSpot();
    const params = new URLSearchParams({
      eventId,
      holdIds: lines.flatMap((l) => l.holdIds).join(','),
      expiresAt,
    });
    if (lines.length === 1) params.set('offerId', lines[0].offerId);
    router.push(`/checkout?${params}`);
  }

  async function checkoutMap() {
    if (!selected.length) return;
    setLoading(true);
    setHoldError(null);
    setConflictSeatIds([]);
    try {
      const holdData = await postHold(`${API}/inventory/holds`, {
        eventId,
        seatIds: selected,
      });
      const holds: { id: string; seatId?: string | null }[] = holdData.holds ?? [];
      const holdBySeat = new Map<string, string>();
      for (const h of holds) {
        if (h.seatId) holdBySeat.set(h.seatId, h.id);
      }
      // Fallback if seatId missing on hold: zip by selection order
      if (holdBySeat.size === 0 && holds.length === selected.length) {
        selected.forEach((seatId, i) => holdBySeat.set(seatId, holds[i].id));
      }
      const lines = groupLines(selectedInfo, holdBySeat);
      if (!lines.length) {
        throw {
          kind: 'unknown' as const,
          message:
            'No pudimos asociar tus butacas con una zona de venta. Recarga la página y vuelve a elegir.',
          selfHealing: false,
          staleMap: true,
        };
      }
      const expiresAt = holdData.expiresAt ?? new Date(Date.now() + 900_000).toISOString();
      goCheckout(lines, expiresAt);
    } catch (e) {
      const oferta = propuesta && offers.find((o) => o.id === propuesta.offerId);
      if (oferta && isInventoryError(e) && e.kind === 'seat-taken') {
        // Los lugares propuestos se fueron mientras se decidía: se proponen otros y se dice, sin pasar al pago.
        const hay = await proponerMejor(oferta, selected.length, true);
        handleHoldFailure({
          ...e,
          seatId: undefined,
          message: hay
            ? 'Alguien se llevó esos lugares justo antes que tú. Ya te marcamos los siguientes mejores: revísalos y continúa.'
            : 'Alguien se llevó esos lugares justo antes que tú. Elige otros en el recinto.',
        });
        return;
      }
      handleHoldFailure(e);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Pide al servidor los mejores lugares de una zona, sin apartarlos, y los deja elegidos en el plano. Si no puede
   * decir butacas (zona de pie, sin plano o sin señal) se queda en «mejor lugar de la zona», que las asigna al apartar.
   */
  async function proponerMejor(oferta: Offer, cuantos: number, otros = false): Promise<boolean> {
    const pedido = ++pedidoPropuesta.current;
    setProponiendo(true);
    try {
      const params = new URLSearchParams({
        offerId: oferta.id,
        quantity: String(cuantos),
        // Tras perderlos, entre las tres mejores opciones: si no, todos volverían a pedir la misma.
        options: otros ? '3' : '1',
      });
      if (otros) params.set('t', String(Date.now()));
      const res = await fetch(`${API}/inventory/${eventId}/best-available?${params}`, {
        // Con mala señal no se queda «Buscando…»: pasa a «mejor lugar de la zona», que también vende.
        signal: AbortSignal.timeout(12_000),
      });
      const data = res.ok
        ? ((await res.json()) as { options?: { seatIds: string[]; together: boolean }[] })
        : null;
      if (pedido !== pedidoPropuesta.current) return false;
      const opciones = (data?.options ?? []).filter(
        (o) =>
          o.seatIds.length === cuantos && o.seatIds.every((id) => seats2d.some((x) => x.id === id))
      );
      const opcion = opciones[otros ? Math.floor(Math.random() * opciones.length) : 0];
      if (!opcion) throw new Error('sin propuesta');
      setPropuesta({ offerId: oferta.id, ids: opcion.seatIds, juntos: opcion.together });
      setSelected(opcion.seatIds);
      setBuyMode('map');
      return true;
    } catch {
      if (pedido !== pedidoPropuesta.current) return false;
      setPropuesta(null);
      setSelected([]);
      setBuyMode('best');
      return false;
    } finally {
      if (pedido === pedidoPropuesta.current) setProponiendo(false);
    }
  }

  async function checkoutBestOrGa(retryOnRace = true): Promise<boolean> {
    if (!focusedOffer) return false;
    setLoading(true);
    setHoldError(null);
    try {
      const endpoint =
        buyMode === 'ga' ? `${API}/inventory/holds` : `${API}/inventory/holds/best-available`;
      const body = cuerpoApartadoPorCantidad({
        eventId,
        offerId: focusedOffer.id,
        quantity: qty,
        modo: buyMode,
        accesible: soloAccesible,
      });
      const holdData = await postHold(endpoint, body);
      const holds: { id: string }[] = holdData.holds ?? [];
      const rawSeatLabels: string[] | undefined = holdData.seats?.map(
        (s: { label?: string; section?: string; row?: string; seatNumber?: string }) =>
          // «Gradería 1er nivel · 106 · Fila A · Asiento 3»: se lee en voz alta sin adivinar.
          s.row || s.seatNumber
            ? [
                s.section,
                s.row ? `Fila ${s.row}` : null,
                s.seatNumber ? `Asiento ${s.seatNumber}` : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : s.label || 'Asiento'
      );
      // Etiquetas tal cual llegan (con el aviso de vista): el pago y los boletos lo dicen una vez, aparte.
      // Zona general: sin butacas no hay etiquetas («General · 1»…): la zona ya va en la línea.
      const seatLabels: string[] = rawSeatLabels ?? [];
      const lines: CartOfferLine[] = [
        {
          offerId: focusedOffer.id,
          offerName: focusedOffer.name || focusedOffer.zone,
          holdIds: holds.map((h) => h.id),
          seatLabels,
          quantity: holds.length,
          lineTotal: Number(focusedOffer.basePrice) * holds.length,
        },
      ];
      const expiresAt = holdData.expiresAt ?? new Date(Date.now() + 900_000).toISOString();
      if (pedirAvisoSinJuntos(holdData.together, holds.length, buyMode)) {
        // No hay lugares juntos: se dice antes de pagar. Los lugares quedan apartados mientras decide.
        const pendiente = {
          lines,
          expiresAt,
          resumen: seatSummaryLines(seatLabels).lines,
        };
        sinJuntosRef.current = pendiente;
        setSinJuntos(pendiente);
        return true;
      }
      goCheckout(lines, expiresAt);
      return true;
    } catch (e) {
      // Aquí elige el servidor: si alguien se le adelantó, basta pedir el siguiente bloque. Se intenta una vez
      // sin molestar; si vuelve a perderlo, se dice en palabras de este modo (no «elige otra butaca en el mapa»).
      if (isInventoryError(e) && e.kind === 'seat-taken' && buyMode === 'ga') {
        // Zona general: no hay butacas que perder, solo menos boletos de los pedidos. «Only 2 of 3 tickets available…»
        const left = /Only (\d+) of \d+/i.exec(e.message ?? '')?.[1];
        handleHoldFailure({
          ...e,
          seatId: undefined,
          message:
            left && Number(left) > 0
              ? `Solo quedan ${left} boleto${Number(left) === 1 ? '' : 's'} en esta zona. Baja la cantidad o elige otra zona.`
              : 'Ya no quedan boletos en esta zona. Elige otra zona.',
        });
        return false;
      }
      if (isInventoryError(e) && e.kind === 'seat-taken') {
        if (retryOnRace) {
          setLoading(false);
          return checkoutBestOrGa(false);
        }
        handleHoldFailure({
          ...e,
          seatId: undefined,
          message:
            'Alguien se llevó esos lugares justo antes que tú. Toca «Reintentar» y buscamos los siguientes mejores.',
        });
        return false;
      }
      if (isInventoryError(e) && e.kind === 'invalid' && buyMode === 'best' && soloAccesible) {
        // El API no aparta nada si las butacas accesibles no alcanzan: se dice en palabras de quien compra.
        handleHoldFailure({ ...e, message: SIN_ACCESIBLES_SUFICIENTES });
        return false;
      }
      handleHoldFailure(e);
      return false;
    } finally {
      setLoading(false);
    }
  }

  void minPrice;
  void minPriceAllIn;
  const [moreOpen, setMoreOpen] = useState(false);
  /** Recinto a pantalla completa: alto medido del escenario (el 3D pide un alto en píxeles) y panel de opciones. */
  const [inmAlto, setInmAlto] = useState<number | null>(null);
  const [panelPedido, setPanelPedido] = useState(false);
  const inmRef = useRef<ResizeObserver | null>(null);
  const escenaInmRef = useCallback((node: HTMLDivElement | null) => {
    inmRef.current?.disconnect();
    inmRef.current = null;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const h = Math.round(entry?.contentRect.height ?? 0);
      if (h > 0) setInmAlto(h);
    });
    ro.observe(node);
    inmRef.current = ro;
  }, []);
  const canPayMap = selected.length > 0 && buyMode === 'map';
  const canPayQty = (buyMode === 'best' || buyMode === 'ga') && qty > 0 && Boolean(focusedOffer);
  const canApart = buyMode === 'map' ? canPayMap : canPayQty;
  const offerPrice = (offer: Offer) => precioFinal(offer);
  const cheapest = orderedOffers
    .filter((o) => o.isAvailable !== false && o.remainingQuantity !== 0)
    .reduce<Offer | null>((min, o) => (!min || offerPrice(o) < offerPrice(min) ? o : min), null);
  // Asientos que van en la compra (elegidos en el mapa o propuestos): cada uno con su ✕ para quitarlo.
  const chipSeatIds = buyMode === 'map' ? selected : [];
  const seatChips = chipSeatIds
    .map((id) => {
      const seat = seats2d.find((x) => x.id === id);
      return seat
        ? {
            id,
            text: seat.sectionName ? `${withoutNote(seat.sectionName)} ${seat.label}` : seat.label,
          }
        : null;
    })
    .filter((x): x is { id: string; text: string } => Boolean(x));
  const clearSeats = () => setSelected([]);
  const focusedRemaining = offers.find((o) => o.id === focusedOffer?.id)?.remainingQuantity;
  // La vista limitada se dice al elegir, no hasta el pago.
  const avisoVista =
    buyMode === 'map'
      ? (chipSeatIds
          .map((id) => zoneFamily(seats2d.find((x) => x.id === id)?.sectionName ?? '').note)
          .find(Boolean) ?? null)
      : focusedOffer
        ? zoneFamily(focusedOffer.name || focusedOffer.zone).note
        : null;
  const payLabel = textoContinuar({
    apartando: loading,
    avisoSinJuntos: sinJuntos !== null,
    modo: buyMode,
    asientos: selected.length,
    hayZona: Boolean(focusedOffer),
    cantidad: qty,
    calculando: pricingLoading,
    buscando: proponiendo,
  });
  const apart = () => (buyMode === 'map' ? void checkoutMap() : void checkoutBestOrGa());
  const payDisabled =
    loading ||
    proponiendo ||
    pricingLoading ||
    !canApart ||
    allIn == null ||
    allIn <= 0 ||
    sinJuntos !== null;

  /** Quita el aviso de «sin lugares juntos»; con `soltar` también devuelve los lugares apartados a la venta. */
  const descartarSinJuntos = useCallback((soltar: boolean) => {
    const actual = sinJuntosRef.current;
    if (!actual) return;
    sinJuntosRef.current = null;
    setSinJuntos(null);
    if (soltar) releaseHolds(actual.lines.flatMap((linea) => linea.holdIds));
  }, []);
  const seguirSinJuntos = () => {
    const actual = sinJuntosRef.current;
    if (!actual) return;
    if (secondsUntil(actual.expiresAt) <= 0) {
      // Se tardó más que el apartado: no se manda a pagar lugares que ya no son suyos.
      descartarSinJuntos(true);
      handleHoldFailure({
        kind: 'unknown',
        message:
          'Se acabó el tiempo de estos lugares. Toca «Reintentar» y buscamos los mejores otra vez.',
        selfHealing: false,
        staleMap: false,
      } satisfies InventoryError);
      return;
    }
    sinJuntosRef.current = null;
    setSinJuntos(null);
    goCheckout(actual.lines, actual.expiresAt);
  };
  const abrirZonas = () => {
    setZonasAbiertas(true);
    // Con plano a pantalla completa la lista se abre encima del recinto: mover la página escondería la barra de arriba.
    if (conMapa) return;
    requestAnimationFrame(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      document
        .getElementById('lista-zonas')
        ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    });
  };
  const buscarOtraZona = () => {
    descartarSinJuntos(true);
    abrirZonas();
  };
  // Cambiar zona, cantidad o forma de comprar deja sin efecto el aviso: los lugares apartados se sueltan.
  useEffect(() => {
    descartarSinJuntos(true);
  }, [focusedOffer?.id, qty, buyMode, soloAccesible, descartarSinJuntos]);
  // Salir de la página con el aviso abierto también los suelta (si no, quedarían apartados hasta vencer).
  useEffect(() => () => descartarSinJuntos(true), [descartarSinJuntos]);
  useEffect(() => {
    if (!sinJuntos) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    sinJuntosBox.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }, [sinJuntos]);
  // En 3D la vista desde el asiento ya está arriba, en «Sentarme»: no se repite debajo.
  const showSeatView = buyMode === 'map' && selected.length > 0 && !view3d;
  /** Tocar una butaca (en el plano o en 3D) pasa a «Elegir en el mapa». */
  const pickSeat = (seatId: string) => {
    pedidoPropuesta.current += 1;
    setProponiendo(false);
    setPropuesta(null);
    if (buyMode !== 'map') setBuyMode('map');
    toggleSeat(seatId);
  };

  // Reto resuelto → se reintenta el apartado con la autorización nueva (llega por estado, por eso es un efecto).
  useEffect(() => {
    if (!clearanceToken || !retryAfterChallenge.current) return;
    retryAfterChallenge.current = false;
    apart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearanceToken]);

  // El reto y los avisos de apartado salen bajo el mapa: en pantalla grande quedaban fuera de la vista.
  useEffect(() => {
    if (!needChallenge) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    challengeBox.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }, [needChallenge]);
  useEffect(() => {
    if (!holdError || needChallenge) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    holdErrorBox.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }, [holdError, needChallenge]);

  // --- puerta de la sala de espera -------------------------------------------
  // Todo lo de arriba son hooks y se ejecuta siempre; sólo el render se corta.
  // «Mejor lugar» en 3D: la cámara va atrás de esos lugares, con el escenario al fondo; al quitarlos, regresa a todo el recinto. Sumar un
  // boleto en la misma sección no mueve la vista.
  const seccionPropuesta =
    grande && propuesta?.ids.length && selected.length
      ? (seats2d.find((s) => s.id === propuesta.ids[0])?.sectionId ?? null)
      : null;
  const [ordenCamara, setOrdenCamara] = useState<Venue3DViewerProps['cameraCommand']>(null);
  /** «Ver desde aquí»: la cámara se sienta en la butaca de en medio de las elegidas y mira al escenario. */
  const [sentado, setSentado] = useState(false);
  const butacaVista =
    grande && sentado && view3d && selected.length
      ? selected[Math.floor((selected.length - 1) / 2)]!
      : null;
  useEffect(() => {
    if (!view3d || selected.length === 0) setSentado(false);
  }, [view3d, selected.length]);
  useEffect(() => {
    setOrdenCamara((antes) => {
      if (butacaVista)
        return { token: (antes?.token ?? 0) + 1, kind: 'seatView', seatId: butacaVista };
      if (!seccionPropuesta) return antes ? { token: antes.token + 1, kind: 'venue' } : antes;
      return {
        token: (antes?.token ?? 0) + 1,
        kind: 'zone',
        angle: 'stage',
        seatIds: propuesta?.ids,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seccionPropuesta, butacaVista]);

  if (room.phase === 'checking') {
    // Con plano, el «Un momento…» ya ocupa el mismo marco a pantalla completa: la página no brinca al abrir la compra.
    if (conMapa) {
      return (
        <div className={`${l.inm} ${l.inmEspera}`} id="compra">
          <p role="status">Un momento…</p>
        </div>
      );
    }
    return (
      <div className={`${t.envoltura} ${l.centro}`} id="compra">
        <p role="status">Un momento…</p>
      </div>
    );
  }

  if (room.phase === 'queued' || room.phase === 'left') {
    return (
      <div className={`${t.envoltura} ${l.centro}`} id="compra">
        <WaitingRoomGate
          room={room}
          eventTitle={eventTitle}
          image={image}
          startsAt={startsAt}
          timezone={timezone}
          venueName={venueName}
          offers={offers}
        />
      </div>
    );
  }

  // --- lo que lleva la tarjeta «Tu selección» --------------------------------
  const nBoletos = buyMode === 'map' ? selected.length : qty;
  const nTexto = `${nBoletos} ${nBoletos === 1 ? 'boleto' : 'boletos'}`;
  // Zona de la selección: la de las butacas elegidas (si todas son de una) o la que se tocó en la lista.
  const idsSel =
    buyMode === 'map'
      ? [...new Set(selectedInfo.map((info) => info.offerId).filter(Boolean))]
      : focusedOffer
        ? [focusedOffer.id]
        : [];
  const ofertaSel = idsSel.length === 1 ? (offers.find((o) => o.id === idsSel[0]) ?? null) : null;
  const nombreSel = ofertaSel ? withoutNote(ofertaSel.name || ofertaSel.zone) : null;
  const tituloSel =
    idsSel.length > 1
      ? 'Varias zonas'
      : (nombreSel ??
        (buyMode === 'map' ? 'Aún sin asientos' : grande ? 'Aún sin zona' : 'Elige una zona'));
  const puntoSel =
    idsSel.length > 1
      ? relleno(idsSel.map((id) => tones.get(id)))
      : ofertaSel
        ? tones.get(ofertaSel.id)
        : undefined;
  const subSel =
    buyMode === 'map'
      ? selected.length
        ? `${selected.length} ${selected.length === 1 ? 'asiento elegido' : 'asientos elegidos'}`
        : 'Toca tus asientos en el plano.'
      : buyMode === 'best'
        ? 'Los mejores lugares juntos, lo más cerca del escenario.'
        : 'Sin elegir asiento: te asignamos lugares disponibles.';
  // Total y renglones solo cuentan si son de la selección que se ve (si no, «Calculando…», nunca un importe viejo).
  const haySel = haySeleccion({
    modo: buyMode,
    asientos: selected.length,
    hayZona: Boolean(focusedOffer),
    cantidad: qty,
  });
  const hayTotal =
    haySel && allIn != null && allIn > 0 && quote != null && quoteKey === selectionKey;
  /** Sin zona no hay qué apartar: el botón fijo del teléfono abre la lista en vez de quedarse apagado. */
  const faltaZona = buyMode !== 'map' && !focusedOffer && offers.length > 1;
  const falloCotizacion = allIn == null && canApart && !pricingLoading;
  const lineas = hayTotal ? lineasDeCotizacion(quote, unirConPunto([nTexto, nombreSel])) : [];
  const zonaDisponible = (o: Offer) => o.isAvailable !== false && o.remainingQuantity !== 0;

  const tarjetaZona = (offer: Offer, anidada: boolean) => {
    const activa = Boolean(zonePick) && focusedOffer?.id === offer.id;
    const agotada = !zonaDisponible(offer);
    const pocas = !agotada && offer.remainingQuantity != null && offer.remainingQuantity <= 20;
    const partes = zoneFamily(offer.name || offer.zone);
    const nombre =
      anidada && partes.code
        ? `Sección\u00a0${partes.code}`
        : sinPartir(withoutNote(offer.name || offer.zone));
    const cupo = agotada
      ? 'Agotada'
      : pocas
        ? offer.remainingQuantity === 1
          ? 'Último lugar'
          : `Últimos ${offer.remainingQuantity} lugares`
        : offer.remainingQuantity != null
          ? `${offer.remainingQuantity.toLocaleString('es-MX')} disponibles`
          : 'Disponible';
    return (
      <button
        type="button"
        className={l.zb}
        data-grande={grande || undefined}
        style={{ '--z': tones.get(offer.id) } as CSSProperties}
        aria-pressed={activa}
        disabled={agotada}
        onClick={() => {
          elegirZona(offer.zone);
          setZonasAbiertas(false);
        }}
      >
        <span className={l.zbNom}>
          <i aria-hidden="true" />
          <span>{nombre}</span>
        </span>
        <b>
          {grande
            ? precioCorto(offerPrice(offer), currency)
            : formatTicketAmount(offerPrice(offer))}
        </b>
        <small>{unirConPunto([cupo, partes.note])}</small>
      </button>
    );
  };

  // Mientras el 3D arma la escena se ve el plano, atenuado y con el avance: nunca un recuadro negro.
  const esperando3d = grande && view3d && !visorListo;

  /** Tienda de siempre: qué zona y qué precio es cada color, y cuál está ocupado, en su renglón sobre el plano. */
  const clavePlano =
    !grande && colorMode === 'precio' && leyenda.length > 0 ? (
      <ul
        className={l.clave}
        data-larga={leyenda.length > 4 || undefined}
        data-scroll-x
        aria-label="Zona y precio de cada color"
      >
        <li>
          <i className={l.lgOcupado} aria-hidden="true" />
          Ocupado
        </li>
        {leyenda.map((e) => (
          <li key={e.precio}>
            <i style={{ background: e.color }} aria-hidden="true" />
            {zonasDelPrecio(
              offers.filter((o) => offerPrice(o) === e.precio).map((o) => o.name || o.zone),
              offers.filter((o) => offerPrice(o) !== e.precio).map((o) => o.name || o.zone)
            )}
            <b>{formatTicketAmount(e.precio)}</b>
          </li>
        ))}
      </ul>
    ) : null;

  // El plano y el visor se arman una vez: con la tienda en grande apagada se pintan como siempre.
  const planoEl = conMapa ? (
    <SeatMapViewer
      grande={grande}
      eventId={eventId}
      mapData={normalized}
      selected={selected}
      offers={offers}
      currency={currency}
      focusZone={zonePick}
      onToggle={pickSeat}
      onClear={() => setSelected([])}
      conflictSeatIds={conflictSeatIds}
      resyncToken={resyncToken}
      acercarA={propuesta?.ids}
      compact
      tones={tones}
      colorMode={colorMode}
      clave={clavePlano}
      abrirAccesibles={pedirAccesible}
      onAbrirAccesiblesListo={accesibleListo}
      onPickGaZone={(zone) => {
        const offer = resolveOfferForSection(offers, zone.slug, zone.name);
        if (offer && zonaDisponible(offer as Offer)) elegirZona(offer.zone);
      }}
    />
  ) : null;
  const visor3dEl =
    conMapa && Venue3DViewer ? (
      <Venue3DViewer
        mode="orbit"
        categoria={categoria}
        realista={realista}
        ligero={telefono}
        onSinMemoria={sinMemoria3d}
        onListo={grande ? () => setVisorListo(true) : undefined}
        etiquetasSobreButacas={grande}
        zonasDeColor={grande}
        giroInicial={!grande}
        cameraCommand={ordenCamara}
        aireLibre={grande && (normalized.venue?.openAir || esAireLibre(venueName))}
        aspecto={grande ? normalized.venue?.look : undefined}
        pantalla={pantalla}
        height={inmAlto ?? (estrecho ? 400 : 560)}
        currency={currency}
        seats={seatsFor3d}
        selectedIds={selected}
        onToggleSeat={pickSeat}
        onPickGaZone={(zone) => {
          const sec = normalized.sections.find((x) => x.id === zone.id);
          const offer = resolveOfferForSection(offers, sec?.slug ?? '', zone.name);
          if (offer && zonaDisponible(offer as Offer)) elegirZona(offer.zone);
        }}
        stage={normalized.venue?.stage}
        aisles={normalized.venue?.aisles}
        obstacles={normalized.venue?.obstacles}
        stairs={normalized.venue?.stairs}
        exits={normalized.venue?.exits}
        furniture={normalized.venue?.furniture}
        focusPoints={normalized.venue?.focusPoints}
        levels={normalized.venue?.levels}
        mapData={normalized}
        gaZones={gaZones3d}
      />
    ) : null;

  const escenaEl = (
    <div
      className={l.escena}
      data-vista={conMapa ? (view3d && !esperando3d ? '3d' : 'plano') : 'zona'}
      data-cargando-3d={(conMapa && esperando3d) || undefined}
      data-grande={grande || undefined}
    >
      {conMapa ? (
        !grande ? (
          view3d ? (
            (visor3dEl ?? (
              <p className={l.cargando} role="status">
                Cargando la vista 3D…
              </p>
            ))
          ) : (
            planoEl
          )
        ) : (
          <>
            {!view3d || esperando3d ? planoEl : null}
            {view3d ? (
              <div className={esperando3d ? l.visorEspera : l.visor}>{visor3dEl}</div>
            ) : null}
            {esperando3d ? (
              <div className={l.avance3d} role="status">
                <span>Preparando la vista 3D…</span>
                <span className={l.barra3d} aria-hidden="true" />
              </div>
            ) : null}
          </>
        )
      ) : (
        <div className={l.zonaHero}>
          <strong>
            {focusedOffer ? focusedOffer.name || focusedOffer.zone : 'Elige una zona'}
          </strong>
          {focusedRemaining != null && focusedRemaining <= 20 ? <span>Últimos lugares</span> : null}
        </div>
      )}
      {viewer3dError ? <p className={l.aviso3d}>{viewer3dError}</p> : null}
    </div>
  );
  const zonasEl = (
    <ul
      className={l.zonas}
      id="lista-zonas"
      aria-label="Zonas"
      data-abierta={zonasAbiertas || !conMapa || undefined}
    >
      {offerGroups.map((group) => {
        if (group.items.length === 1) {
          return <li key={group.items[0]!.id}>{tarjetaZona(group.items[0]!, false)}</li>;
        }
        const abierta = openFamily === group.family;
        const precios = group.items.map((o) => offerPrice(o));
        const bajo = Math.min(...precios);
        const alto = Math.max(...precios);
        const todasAgotadas = group.items.every((o) => !zonaDisponible(o));
        return [
          <li key={`familia-${group.family}`}>
            <button
              type="button"
              className={l.zb}
              style={{ '--z': relleno(group.items.map((o) => tones.get(o.id))) } as CSSProperties}
              aria-expanded={abierta}
              onClick={() => setOpenFamily(abierta ? null : group.family)}
            >
              <span className={l.zbNom}>
                <i aria-hidden="true" />
                <span>{group.family}</span>
              </span>
              <b>{formatTicketAmount(bajo)}</b>
              <small>
                {todasAgotadas ? 'Agotada · ' : ''}
                {group.items.length} secciones{bajo === alto ? '' : ' · desde'}{' '}
                {abierta ? '▴' : '▾'}
              </small>
            </button>
          </li>,
          abierta ? (
            <li key={`sub-${group.family}`} className={l.subzonas}>
              {group.items.map((o) => (
                <div key={o.id}>{tarjetaZona(o, true)}</div>
              ))}
            </li>
          ) : null,
        ];
      })}
    </ul>
  );
  const leyendaEl = conMapa ? (
    <ul className={l.leyenda} aria-label="Leyenda del plano">
      {colorMode === 'ocupacion' || leyenda.length === 0 ? (
        <li>
          <i className={l.lgLibre} style={{ background: CHAMPANA_ZONA }} aria-hidden="true" />
          Libre
        </li>
      ) : (
        <>
          {leyenda.length > 1 ? <li>Libre, según su precio:</li> : null}
          {leyenda.map((e) => (
            <li key={e.precio}>
              <i className={l.lgLibre} style={{ background: e.color }} aria-hidden="true" />
              {leyenda.length > 1
                ? formatTicketAmount(e.precio)
                : unirConPunto(['Libre', formatTicketAmount(e.precio)])}
            </li>
          ))}
        </>
      )}
      <li>
        <i className={l.lgOcupado} aria-hidden="true" />
        Ocupado
      </li>
      <li>
        <i className={l.lgSel} aria-hidden="true" />
        Tu selección
      </li>
    </ul>
  ) : null;
  const selEl = (
    <section className={l.sel} aria-label="Tu selección">
      <p className={`${t.kicker} ${l.selKick}`}>Tu selección</p>
      <div className={l.selZona} style={{ '--z': puntoSel } as CSSProperties}>
        <span className={l.punto} aria-hidden="true" />
        <div>
          <h2>{tituloSel}</h2>
          <p>{subSel}</p>
        </div>
      </div>

      {seatChips.length ? (
        <div className={l.chips}>
          {seatChips.map((chip) => (
            <span key={chip.id} className={l.chip}>
              {chip.text}
              <button
                type="button"
                aria-label={`Quitar ${chip.text}`}
                title="Quitar"
                disabled={loading}
                onClick={() => pickSeat(chip.id)}
              >
                <Icono nombre="cerrar" tam={14} />
              </button>
            </span>
          ))}
          {seatChips.length > 1 ? (
            <button type="button" className={l.quitarTodos} disabled={loading} onClick={clearSeats}>
              Quitar todos
            </button>
          ) : null}
        </div>
      ) : null}

      <div className={l.acciones}>
        {conMapa && !soloZonas ? (
          <button
            type="button"
            className={l.mejor}
            aria-pressed={buyMode === 'best'}
            onClick={() => setBuyMode(buyMode === 'best' ? 'map' : 'best')}
          >
            <Icono nombre="destello" tam={18} />
            Mejor lugar disponible
          </button>
        ) : null}
        {buyMode !== 'map' && focusedOffer ? (
          <div className={l.cantidad} role="group" aria-label="Boletos">
            <button
              type="button"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="Quitar un boleto"
              disabled={qty <= 1}
            >
              −
            </button>
            <span aria-live="polite">
              {qty} {qty === 1 ? 'boleto' : 'boletos'}
              {qty >= 8 ? ' · máximo' : ''}
            </span>
            <button
              type="button"
              onClick={() => setQty((q) => Math.min(8, q + 1))}
              aria-label={qty >= 8 ? 'Máximo 8 boletos por compra' : 'Agregar un boleto'}
              disabled={qty >= 8}
            >
              +
            </button>
          </div>
        ) : null}
        {conMapa && !soloZonas ? (
          <button
            type="button"
            className={l.accesible}
            aria-pressed={buyMode === 'best' && soloAccesible}
            onClick={() => {
              // Mejor lugar, pero solo entre butacas accesibles; otro toque lo quita.
              if (buyMode === 'best' && soloAccesible) {
                setSoloAccesible(false);
                return;
              }
              setBuyMode('best');
              setSoloAccesible(true);
            }}
          >
            <Icono nombre="accesible" tam={18} />
            Necesito un lugar accesible
          </button>
        ) : null}
        {(conMapa && cheapest && offers.length > 1) || allowResale !== false ? (
          <button
            type="button"
            className={l.mas}
            aria-expanded={moreOpen}
            aria-controls="mas-opciones"
            onClick={() => setMoreOpen((v) => !v)}
          >
            Más opciones
          </button>
        ) : null}
      </div>
      {conMapa && buyMode === 'best' && soloAccesible ? (
        <p className={l.accesibleNota}>
          Apartamos los mejores lugares accesibles de la zona.{' '}
          <button
            type="button"
            onClick={() => {
              // Prefiere verlos: la lista vive en el mapa 2D, con el filtro de accesibles puesto.
              setView3d(false);
              setSoloAccesible(false);
              setBuyMode('map');
              setPedirAccesible(true);
            }}
          >
            Elegir por lista
          </button>
        </p>
      ) : null}
      {moreOpen ? (
        <div className={l.masLista} id="mas-opciones">
          {conMapa && !soloZonas ? (
            <button
              type="button"
              aria-pressed={buyMode === 'ga'}
              onClick={() => {
                setBuyMode('ga');
                setMoreOpen(false);
              }}
            >
              Acceso general
            </button>
          ) : null}
          {cheapest && offers.length > 1 ? (
            <button
              type="button"
              aria-pressed={Boolean(zonePick) && focusedOffer?.id === cheapest.id}
              onClick={() => {
                elegirZona(cheapest.zone);
                setMoreOpen(false);
              }}
            >
              Precio más bajo
            </button>
          ) : null}
          {allowResale !== false ? <Link href="/resale">Reventa oficial</Link> : null}
        </div>
      ) : null}

      {lineas.length ? (
        <dl className={l.lineas}>
          {lineas.map((linea) => (
            <div key={linea.clave} data-info={linea.informativa ? '' : undefined}>
              <dt>{linea.texto}</dt>
              <dd>{formatTicketAmount(linea.valor)}</dd>
            </div>
          ))}
        </dl>
      ) : buyMode === 'map' && selected.length === 0 ? null : (
        // Con el plano vacío solo habla la línea de arriba («Toca tus asientos en el plano»).
        <p className={l.vacio}>
          {falloCotizacion
            ? 'Sin total por ahora.'
            : haySel
              ? 'Calculando tu total…'
              : focusedOffer
                ? 'Elige cuántos boletos.'
                : grande
                  ? 'Tu total aparece aquí.'
                  : 'Elige una zona y cuántos boletos: te damos los mejores lugares juntos.'}
        </p>
      )}

      {haySel ? (
        <div className={l.total}>
          <span>
            <b>Total a pagar</b>
            <small>Incluye cargos e IVA</small>
          </span>
          <strong aria-live="polite" data-vacio={hayTotal ? undefined : ''}>
            {hayTotal ? formatTicketAmount(allIn) : '—'}
          </strong>
        </div>
      ) : null}

      {totalMoved ? (
        <p className={l.aviso} role="status">
          El precio cambió.
        </p>
      ) : null}
      {falloCotizacion ? (
        <p className={l.aviso} role="status">
          No pudimos calcular el total. Intenta de nuevo.
        </p>
      ) : null}

      <button
        type="button"
        className={`${t.btn} ${t.lg} ${t.tinta} ${t.bloque} ${l.selCta}`}
        disabled={payDisabled}
        onClick={apart}
      >
        {payLabel}
      </button>

      {codeOpen ? (
        <label className={l.codigo}>
          <span>Código de preventa</span>
          <input
            ref={codeInputRef}
            value={accessCode}
            onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            placeholder="Ej. FANS2026"
          />
        </label>
      ) : (
        <button
          type="button"
          className={l.codigoBtn}
          onClick={() => {
            setCodeOpen(true);
            requestAnimationFrame(() => codeInputRef.current?.focus());
          }}
        >
          ¿Tienes código de preventa?
        </button>
      )}
      <p className={l.nota}>
        Apartamos tus lugares al continuar. Eliges cómo pagar en el siguiente paso.
      </p>

      {needChallenge ? (
        <div className={l.avisos} ref={challengeBox}>
          <HumanChallenge
            sessionId={peekGuestSessionId() ?? undefined}
            challenge={pendingChallenge}
            onSolved={(token) => {
              setClearanceToken(token);
              setPendingChallenge(null);
              setNeedChallenge(false);
              setHoldError(null);
            }}
          />
        </div>
      ) : null}

      {sinJuntos ? (
        <div className={l.avisos} ref={sinJuntosBox}>
          <div className={l.juntos} role="alert">
            <p className={l.juntosTitulo}>
              <Icono nombre="alerta" tam={20} />
              {AVISO_SIN_JUNTOS}
            </p>
            {sinJuntos.resumen.length ? (
              <ul className={l.juntosLugares}>
                {sinJuntos.resumen.map((linea) => (
                  <li key={linea}>{linea}</li>
                ))}
              </ul>
            ) : null}
            <div className={l.juntosAcciones}>
              <button type="button" className={l.juntosOtra} onClick={buscarOtraZona}>
                Buscar otra zona
              </button>
              <button type="button" className={l.juntosSigue} onClick={seguirSinJuntos}>
                Continuar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {holdError && !needChallenge ? (
        <div className={l.avisos} ref={holdErrorBox}>
          <HoldErrorNotice
            error={holdError}
            onRetry={holdError.kind === 'hold-limit' ? undefined : apart}
            onChooseAgain={() => {
              setHoldError(null);
              setConflictSeatIds([]);
              setSelected([]);
              setZonePick(null);
            }}
            onDismiss={() => {
              setHoldError(null);
              setConflictSeatIds([]);
            }}
          />
        </div>
      ) : null}
    </section>
  );

  /** Recinto a pantalla completa (galería 24-12-2026): una fila de controles arriba y el total abajo al escoger. */
  const fechaFila = startsAt
    ? unirConPunto([
        new Intl.DateTimeFormat('es-MX', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: timezone || 'America/Mexico_City',
        })
          .format(new Date(startsAt))
          .replace(/\./g, '')
          .replace(/,/g, '')
          .replace(/ de /g, ' ')
          .replace(/^./, (c) => c.toUpperCase()),
        horaCorta(startsAt, timezone),
      ])
    : null;

  const inmersivo = () => {
    const avisoAbierto =
      needChallenge || sinJuntos !== null || (holdError !== null && !needChallenge);
    const panel = panelPedido || avisoAbierto || codeOpen;
    const zonaElegida =
      focusedOffer && zonePick ? withoutNote(focusedOffer.name || focusedOffer.zone) : null;
    // «Sáb 27 feb 2027 · 21:00», en la hora del recinto.
    const lugarSel = seatChips.length
      ? decirLugares(
          chipSeatIds.flatMap((id) => {
            const seat = seats2d.find((x) => x.id === id);
            return seat ? [seat] : [];
          })
        ).join(', ')
      : buyMode === 'map'
        ? tituloSel
        : unirConPunto([
            tituloSel,
            buyMode !== 'best'
              ? null
              : !grande
                ? 'mejor lugar de la zona'
                : proponiendo
                  ? 'buscando lugares…'
                  : 'el mejor lugar libre, al continuar',
          ]);
    const ofertaPropuesta = propuesta
      ? (offers.find((o) => o.id === propuesta.offerId) ?? null)
      : null;
    const conCantidad = soloZonas
      ? focusedOffer !== null
      : buyMode !== 'map' || ofertaPropuesta !== null;
    const cambiarCantidad = (n: number) => {
      setQty(n);
      if (ofertaPropuesta) void proponerMejor(ofertaPropuesta, n);
    };
    // El precio de lo que se está viendo; «desde» solo cuando aún no hay zona.
    const zonaVista = haySel ? ofertaSel : zonaElegida ? focusedOffer : null;
    const precioBarra = zonaVista
      ? `${formatTicketAmount(offerPrice(zonaVista))} c/u`
      : cheapest && !haySel
        ? `desde ${formatTicketAmount(offerPrice(cheapest))}`
        : null;
    // En el teléfono, ya con lugares, la cantidad baja al total: arriba no cabía junto al nombre de la zona.
    const cantidad = (clase: string) => (
      <div className={`${l.inmCtl} ${l.inmCant} ${clase}`} role="group" aria-label="Boletos">
        <button
          type="button"
          onClick={() => cambiarCantidad(Math.max(1, qty - 1))}
          aria-label="Quitar un boleto"
          disabled={qty <= 1}
        >
          −
        </button>
        <span aria-live="polite">
          {qty} {qty === 1 ? 'boleto' : 'boletos'}
        </span>
        <button
          type="button"
          onClick={() => cambiarCantidad(Math.min(8, qty + 1))}
          aria-label={qty >= 8 ? 'Máximo 8 boletos por compra' : 'Agregar un boleto'}
          disabled={qty >= 8}
        >
          +
        </button>
      </div>
    );
    return (
      <>
        {/* Fuera del recinto: tiene su propio renglón y no tapa los mandos del plano. */}
        <HoldStickyBar expiresAt={cartExpiresAt} warnSeconds={120} compact />
        <div id="compra" className={l.inm}>
          {/* Hasta medir su alto la escena no se ve: así no salta de 560 px al alto real al cargar. */}
          <div
            className={l.inmEscena}
            ref={escenaInmRef}
            data-medida={inmAlto == null && view3d ? 'no' : undefined}
          >
            {escenaEl}
          </div>

          <header className={l.inmFila}>
            {onVolver ? (
              <button
                type="button"
                className={l.inmAtras}
                aria-label="Volver a la ficha del evento"
                onClick={onVolver}
              >
                <Icono nombre="atras" tam={20} />
              </button>
            ) : null}
            <div className={l.inmEv}>
              <h1>{eventTitle ?? 'Elegir lugares'}</h1>
              <p>
                {fechaFila}
                {venueName ? (
                  <span className={l.inmRecinto}>{fechaFila ? ` · ${venueName}` : venueName}</span>
                ) : null}
              </p>
              {grande ? (
                <div className={l.inmPaso} role="img" aria-label="Paso 1 de 3: elige tus lugares">
                  <i data-on="" />
                  <i />
                  <i />
                  <span>Paso 1 de 3</span>
                </div>
              ) : null}
            </div>
            <div className={l.inmSeg} role="group" aria-label="Vista del recinto">
              <button type="button" aria-pressed={!view3d} onClick={() => setView3d(false)}>
                Plano
              </button>
              <button
                type="button"
                aria-pressed={view3d}
                onClick={() => {
                  setViewer3dError(null);
                  setView3d(true);
                }}
                {...AL_ACERCARSE}
              >
                3D
              </button>
            </div>
            {offers.length > 1 ? (
              <button
                type="button"
                className={l.inmCtl}
                aria-expanded={zonasAbiertas}
                aria-controls="lista-zonas"
                onClick={() => setZonasAbiertas((v) => !v)}
              >
                <span
                  className={l.zbNom}
                  style={{ '--z': puntoSel ?? tones.get(focusedOffer?.id ?? '') } as CSSProperties}
                >
                  <i aria-hidden="true" />
                  <span>{haySel ? tituloSel : (zonaElegida ?? 'Zonas')}</span>
                </span>
                {precioBarra ? <small>{precioBarra}</small> : null}
              </button>
            ) : null}
            {conCantidad ? cantidad(haySel ? l.inmSoloAncho : '') : null}
          </header>

          {grande && leyenda.length > 1 && colorMode === 'precio' && !panel && !butacaVista ? (
            <ul
              className={l.inmPrecios}
              data-total={haySel || undefined}
              aria-label="Precio de cada color"
            >
              {leyenda.map((e) => (
                <li key={e.precio}>
                  {/* El color es del precio, no de la zona: primero el precio y luego dónde se consigue. */}
                  <i style={{ background: e.color }} aria-hidden="true" />
                  <b>{formatTicketAmount(e.precio)}</b>
                  <span>
                    {zonasDelPrecio(
                      offers.filter((o) => offerPrice(o) === e.precio).map((o) => o.name || o.zone),
                      offers.filter((o) => offerPrice(o) !== e.precio).map((o) => o.name || o.zone)
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {zonasAbiertas ? (
            <div className={l.inmZonas}>
              <p className={l.inmZonasTit}>Zonas y precio final</p>
              {zonasEl}
            </div>
          ) : null}

          {!haySel ? (
            <div className={l.inmPie}>
              <p className={l.inmPista} role="status">
                <i aria-hidden="true" />
                {soloZonas
                  ? 'Toca una zona del recinto'
                  : zonaElegida
                    ? 'Toca un lugar o pide el mejor de la zona'
                    : view3d
                      ? 'Toca una butaca o pide el mejor lugar'
                      : 'Toca tu lugar en el plano'}
              </p>
              <div className={l.inmBotones}>
                {soloZonas ? (
                  <button type="button" className={l.inmMejor} onClick={abrirZonas}>
                    Ver zonas y precios
                  </button>
                ) : (
                  <button
                    type="button"
                    className={l.inmMejor}
                    disabled={proponiendo}
                    onClick={() => {
                      if (grande) {
                        // Sin zona elegida, la de mejor precio de lista con lugares; con vista limitada, solo si no hay otra.
                        const libres = offers
                          .filter(zonaDisponible)
                          .sort((a, b) => offerPrice(b) - offerPrice(a));
                        const oferta =
                          (zonaElegida && focusedOffer) ||
                          libres.find((o) => !zoneFamily(o.name || o.zone).note) ||
                          libres[0];
                        if (!oferta) return;
                        const cuantos = cantidadAlElegirZona(qty);
                        setZonePick(oferta.zone);
                        setQty(cuantos);
                        void proponerMejor(oferta, cuantos);
                        return;
                      }
                      setBuyMode('best');
                      // Un toque: sin zona elegida propone la primera zona con lugares (la mejor del orden de la
                      // lista). La lista no se abre sola: taparía el recinto, el total y «Continuar al pago»; se abre con «Zonas».
                      if (!focusedOffer && offers.length > 1) {
                        // Con vista limitada solo se propone si no queda otra cosa.
                        const libres = orderedOffers.filter(zonaDisponible);
                        const mejor =
                          libres.find((o) => !zoneFamily(o.name || o.zone).note) ?? libres[0];
                        if (mejor) elegirZona(mejor.zone);
                      }
                    }}
                  >
                    <Icono nombre="destello" tam={18} />
                    {proponiendo ? (
                      'Buscando…'
                    ) : (
                      <span>
                        Mejor lugar<span className={l.inmLargo}> disponible</span>
                      </span>
                    )}
                  </button>
                )}
                <button type="button" className={l.inmMas} onClick={() => setPanelPedido(true)}>
                  Opciones
                </button>
              </div>
            </div>
          ) : (
            <div className={l.inmTotal} aria-label="Tu selección">
              {grande && !soloZonas ? (
                <button
                  type="button"
                  className={l.inmMirar}
                  aria-pressed={Boolean(butacaVista)}
                  onClick={() => {
                    if (!butacaVista) {
                      setViewer3dError(null);
                      setView3d(true);
                    }
                    setSentado(!butacaVista);
                  }}
                  {...AL_ACERCARSE}
                >
                  <Icono nombre={butacaVista ? 'atras' : 'ojo'} tam={20} />
                  {butacaVista ? 'Ver todo el recinto' : 'Ver desde aquí'}
                </button>
              ) : null}
              {vistaEjemplo ? (
                <figure className={l.inmVista}>
                  <img src={vistaEjemplo.src} alt={vistaEjemplo.alt} width={136} height={77} />
                  <figcaption>Vista de ejemplo</figcaption>
                </figure>
              ) : null}
              <div className={l.inmLugar}>
                <b>{lugarSel}</b>
                <span>
                  <span className={conCantidad ? l.inmNum : l.inmNumSolo}>{nTexto} · </span>
                  <button type="button" onClick={() => setPanelPedido(true)}>
                    Detalles
                  </button>
                </span>
                {propuesta && !propuesta.juntos && selected.length > 1 ? (
                  <span className={l.inmAviso} role="status">
                    <Icono nombre="alerta" tam={16} />
                    {AVISO_SIN_JUNTOS}
                  </span>
                ) : null}
                {avisoVista ? (
                  <span className={l.inmAviso} role="status">
                    <Icono nombre="alerta" tam={16} />
                    {avisoVista}
                  </span>
                ) : null}
              </div>
              {conCantidad ? cantidad(l.inmSoloTel) : null}
              <div className={l.inmMonto}>
                <b aria-live="polite">{hayTotal ? formatTicketAmount(allIn) : '—'}</b>
                <span>Total con cargos e IVA</span>
              </div>
              <button
                type="button"
                className={l.inmContinuar}
                disabled={payDisabled}
                onClick={apart}
              >
                {payLabel}
              </button>
            </div>
          )}

          {panel ? (
            <div className={l.inmPanel} role="dialog" aria-label="Tu selección y opciones">
              <button
                type="button"
                className={l.inmCerrar}
                aria-label="Cerrar"
                onClick={() => {
                  setPanelPedido(false);
                  setCodeOpen(false);
                }}
              >
                <Icono nombre="cerrar" tam={18} />
              </button>
              {leyendaEl}
              {selEl}
            </div>
          ) : null}
        </div>
      </>
    );
  };

  if (conMapa) return inmersivo();

  return (
    <div id="compra" className={t.envoltura}>
      <HoldStickyBar expiresAt={cartExpiresAt} warnSeconds={120} compact />

      {grande ? (
        <header className={l.cabezaZona}>
          {onVolver ? (
            <button
              type="button"
              className={l.cabezaAtras}
              aria-label="Volver a la ficha del evento"
              onClick={onVolver}
            >
              <Icono nombre="atras" tam={20} />
            </button>
          ) : null}
          <div>
            <h1>{eventTitle ?? 'Elegir boletos'}</h1>
            <p>{unirConPunto([fechaFila, venueName])}</p>
          </div>
        </header>
      ) : null}

      <div className={l.grilla}>
        <section className={l.mapa} aria-label="Plano y zonas del recinto">
          {room.phase === 'admitted' && (
            <p className={l.turno} role="status">
              Es tu turno.
            </p>
          )}

          {conMapa ? (
            <div className={l.barra}>
              <div className={l.seg} role="group" aria-label="Vista del recinto">
                <button type="button" aria-pressed={!view3d} onClick={() => setView3d(false)}>
                  Plano
                </button>
                <button
                  type="button"
                  aria-pressed={view3d}
                  onClick={() => {
                    setViewer3dError(null);
                    setView3d(true);
                  }}
                  {...AL_ACERCARSE}
                >
                  <Icono nombre="cubo3d" tam={18} />
                  3D
                </button>
              </div>
              {!view3d ? (
                <div className={l.seg} role="group" aria-label="Qué mostrar en el plano">
                  <button
                    type="button"
                    aria-pressed={colorMode === 'precio'}
                    onClick={() => setColorMode('precio')}
                  >
                    Precio
                  </button>
                  <button
                    type="button"
                    aria-pressed={colorMode === 'ocupacion'}
                    onClick={() => setColorMode('ocupacion')}
                  >
                    Ocupación
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Sin plano no hay nada que enseñar aquí: la caja vacía empujaba los precios. */}
          {grande && !conMapa ? <h2 className={l.tituloZonas}>Elige una zona</h2> : escenaEl}

          {conMapa && offers.length > 1 ? (
            <button
              type="button"
              className={l.zonasToggle}
              aria-expanded={zonasAbiertas}
              aria-controls="lista-zonas"
              onClick={() => setZonasAbiertas((v) => !v)}
            >
              <span className={l.zbNom} style={{ '--z': puntoSel } as CSSProperties}>
                <i aria-hidden="true" />
                <span>{zonasAbiertas ? 'Zonas y precios' : tituloSel}</span>
              </span>
              <small>{offers.length} zonas</small>
              <Icono nombre="chevron" tam={18} />
            </button>
          ) : null}

          {zonasEl}

          {leyendaEl}
        </section>

        <aside className={l.lado} aria-label="Tu selección">
          {conMapa && buyMode === 'map' ? (
            showSeatView && !vistaAsiento ? (
              <button type="button" className={l.vistaVacia} onClick={() => setVistaPedida(true)}>
                <Icono nombre="ojo" tam={28} />
                Ver el escenario desde{' '}
                {selectedInfo[selectedInfo.length - 1]?.label ?? 'tu asiento'}
              </button>
            ) : showSeatView ? (
              <figure className={l.vista}>
                {Venue3DViewer ? (
                  <Venue3DViewer
                    mode="seat"
                    categoria={categoria}
                    realista={realista}
                    ligero={telefono}
                    onSinMemoria={sinMemoria3d}
                    pantalla={pantalla}
                    chrome={false}
                    height={estrecho ? 220 : 260}
                    currency={currency}
                    seats={seatsFor3d}
                    selectedIds={selected}
                    stage={normalized.venue?.stage}
                    aisles={normalized.venue?.aisles}
                    obstacles={normalized.venue?.obstacles}
                    stairs={normalized.venue?.stairs}
                    exits={normalized.venue?.exits}
                    furniture={normalized.venue?.furniture}
                    focusPoints={normalized.venue?.focusPoints}
                    levels={normalized.venue?.levels}
                    mapData={normalized}
                    gaZones={gaZones3d}
                  />
                ) : (
                  <p className={l.cargando} role="status">
                    {viewer3dError ?? 'Cargando la vista 3D…'}
                  </p>
                )}
                <figcaption className={l.vistaTag}>
                  <Icono nombre="ojo" tam={16} />
                  Desde {selectedInfo[selectedInfo.length - 1]?.label ?? 'tu asiento'}
                </figcaption>
              </figure>
            ) : (
              <p className={l.vistaVacia}>
                <Icono nombre="ojo" tam={28} />
                {view3d
                  ? 'Estás viendo el recinto en 3D. Elige un asiento y mira el escenario desde ahí.'
                  : 'Toca un asiento y mira cómo se ve el escenario desde ahí.'}
              </p>
            )
          ) : null}

          {selEl}
        </aside>
      </div>

      {/* Teléfono: el total y «Continuar al pago» siempre a la mano del pulgar. */}
      <div
        className={`${l.compra} ${t.sobreOscuro}`}
        ref={summaryRef}
        aria-label="Continuar con la compra"
      >
        {haySel || nombreSel ? (
          <span className={l.compraZona} style={{ '--z': puntoSel } as CSSProperties}>
            <i aria-hidden="true" />
            <span>{tituloSel}</span>
            {haySel ? <b>{nTexto}</b> : null}
          </span>
        ) : null}
        {haySel ? (
          <span className={l.compraNum}>
            <small>Total</small>
            <strong>{hayTotal ? formatTicketAmount(allIn) : '—'}</strong>
          </span>
        ) : null}
        <button
          type="button"
          className={`${t.btn} ${t.champ} ${l.compraBtn}`}
          disabled={!faltaZona && payDisabled}
          onClick={faltaZona ? abrirZonas : apart}
        >
          {faltaZona ? 'Elegir zona' : payLabel}
        </button>
      </div>
    </div>
  );
}
