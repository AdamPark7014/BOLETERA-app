'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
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
import type { Venue3DViewerProps } from '@boletera/venue-3d';
import Link from 'next/link';
import { StageArt, formatTicketAmount } from '@boletera/ui';
import { useCartStore, type CartOfferLine } from '@/lib/cart-store';
import { fetchCartPricing, pricingTotal } from '@/lib/pricing';
import { useWaitingRoom } from '@/components/waiting-room/useWaitingRoom';
import { offerTones } from '@/lib/zone-tones';
import { sortOffersForDisplay } from '@/lib/offer-order';
import { groupByFamily, withoutNote, zoneFamily } from '@/lib/zone-family';
import { WaitingRoomGate } from '@/components/waiting-room/WaitingRoomGate';
import { isQueueRejection } from '@/components/waiting-room/queue-client';
import { HumanChallenge, type IssuedPowChallenge } from '@/components/HumanChallenge';
import { compactSeatLabels, plainSeatLabel, seatNote } from '@/components/seatmap/seat-labels';
import { HoldStickyBar } from '@/components/HoldStickyBar';
import { secondsUntil } from '@/lib/payment-window';
import { releaseHolds } from '@/lib/release-holds';
import styles from './event.module.scss';

/**
 * Punto de color de un grupo de zonas: si sus secciones tienen varios precios (y por eso varios colores en el plano),
 * el punto enseña todos, para que el plano y la lista digan lo mismo.
 */
function groupSwatch(colors: (string | undefined)[]): string | undefined {
  const unique = [...new Set(colors.filter((c): c is string => Boolean(c)))];
  if (unique.length <= 1) return unique[0];
  const step = 100 / unique.length;
  return `conic-gradient(${unique.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
}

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
}: {
  eventId: string;
  eventTitle?: string;
  slug?: string;
  startsAt?: string;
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
  // Recintos grandes: decenas de secciones del mismo nivel y precio se listan juntas.
  const offerGroups = useMemo(
    () => groupByFamily(orderedOffers, (o) => o.name || o.zone),
    [orderedOffers]
  );
  const [openFamily, setOpenFamily] = useState<string | null>(null);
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

  const [seats3dStatus, setSeats3dStatus] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  /**
   * «Mejor lugar»: los lugares que apartó el servidor se enseñan antes de pagar (plano, 3D y vista desde el
   * asiento), como Ticketmaster. El comprador acepta o pide otros; si pide otros se devuelven a la venta.
   */
  const [proposal, setProposal] = useState<{
    lines: CartOfferLine[];
    expiresAt: string;
    seatIds: string[];
    labels: string[];
    together: boolean;
    /** Aviso de vista («Visibilidad limitada»): se dice una vez, no en cada asiento. */
    note: string | null;
  } | null>(null);
  const [view3d, setView3d] = useState(initialView3d);
  const [Venue3DViewer, setVenue3DViewer] = useState<ComponentType<Venue3DViewerProps> | null>(
    null
  );
  const [viewer3dError, setViewer3dError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [buyMode, setBuyMode] = useState<'map' | 'best' | 'ga'>(hasSeatMap ? 'best' : 'ga');
  const [qty, setQty] = useState(2);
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
  const [allIn, setAllIn] = useState<number | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [totalMoved, setTotalMoved] = useState(false);
  /** Última cotización: «El total cambió» solo si cambia SIN tocar la selección. */
  const lastQuote = useRef<{ key: string; total: number } | null>(null);

  const focusedOffer = useMemo(() => {
    // Sin zona elegida no se resalta ninguna; con una sola zona no hay nada que elegir.
    if (!zonePick) return offers.length === 1 ? (offers[0] ?? null) : null;
    const needle = zonePick.toLowerCase();
    return (
      offers.find(
        (o) => o.zone.toLowerCase() === needle || (o.name && o.name.toLowerCase().includes(needle))
      ) ?? null
    );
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

  // La vista desde el asiento usa el mismo visor 3D: se carga al elegir butaca.
  const want3d = view3d || (buyMode === 'map' && selected.length > 0) || Boolean(proposal);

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
            color: sec.color,
            levelId: sec.levelId,
          };
        }),
    [normalized.sections, offers]
  );

  const seatsFor3d = useMemo(() => {
    // Mismo color que el plano 2D y la lista de zonas: el tono del escalón de precio.
    const zoneTone = offerTones(orderedOffers);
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
        color: (offer && zoneTone.get(offer.id)) || seat.sectionColor || '#17171A',
        price: offer ? Number(offer.basePrice) : undefined,
        levelId: seat.levelId,
        status: seat.visibility?.blocked
          ? ('blocked' as const)
          : (seats3dStatus[seat.id] as 'available' | 'held' | 'sold' | 'blocked') || 'available',
      };
    });
  }, [seats2d, normalized.sections, offers, orderedOffers, seats3dStatus]);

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
        : focusedOffer
          ? [{ offerId: focusedOffer.id, quantity: qty }]
          : [];
    if (!items.length) {
      setAllIn(0);
      setPricingLoading(false);
      return;
    }
    const controller = new AbortController();
    setPricingLoading(true);
    fetchCartPricing(API, { eventId, items }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data) {
          setAllIn(null);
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
      const label = plainSeatLabel(
        info.sectionName ? `${info.sectionName} · ${info.label}` : info.label
      );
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
      venueName,
      venueCity,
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
      handleHoldFailure(e);
    } finally {
      setLoading(false);
    }
  }

  async function checkoutBestOrGa(retryOnRace = true): Promise<boolean> {
    if (!focusedOffer) return false;
    setLoading(true);
    setHoldError(null);
    try {
      const endpoint =
        buyMode === 'ga' ? `${API}/inventory/holds` : `${API}/inventory/holds/best-available`;
      const body =
        buyMode === 'ga'
          ? { eventId, offerId: focusedOffer.id, quantity: qty }
          : { eventId, offerId: focusedOffer.id, quantity: qty, contiguous: true };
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
      const viewNote = seatNote([...(rawSeatLabels ?? []), focusedOffer.name || focusedOffer.zone]);
      // Zona general: sin butacas no hay etiquetas («General · 1», «General · 2»…): la zona ya va en la línea.
      const seatLabels: string[] = rawSeatLabels?.map(plainSeatLabel) ?? [];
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
      const proposedIds = (holdData.seats ?? [])
        .map((s) => s.seatId)
        .filter((id): id is string => Boolean(id));
      if (holdData.mode === 'RESERVED' && proposedIds.length) {
        setProposal({
          lines,
          expiresAt,
          seatIds: proposedIds,
          labels: seatLabels,
          together: holdData.together !== false,
          note: viewNote,
        });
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
      handleHoldFailure(e);
      return false;
    } finally {
      setLoading(false);
    }
  }

  /** Acepta los lugares propuestos y pasa al pago con ellos apartados. */
  function acceptProposal() {
    const current = proposal;
    if (!current) return;
    proposalRef.current = null;
    setProposal(null);
    goCheckout(current.lines, current.expiresAt);
  }

  /**
   * «Buscar otros»: pide el siguiente mejor bloque MIENTRAS los propuestos siguen apartados (así el servidor no
   * vuelve a dar los mismos) y solo entonces suelta los anteriores. Si no hay otros, se quedan los que tenía.
   */
  async function retryProposal() {
    const previous = proposal;
    if (!previous) return;
    const ok = await checkoutBestOrGa();
    if (ok) releaseHolds(previous.lines.flatMap((l) => l.holdIds));
  }

  // Cambiar de zona, de cantidad o de modo invalida la propuesta: se devuelve a la venta.
  const proposalRef = useRef(proposal);
  proposalRef.current = proposal;
  const proposalBox = useRef<HTMLElement | null>(null);
  // En el teléfono la propuesta queda debajo del plano: se lleva a la vista al aparecer.
  const proposalKey = proposal?.seatIds.join(',') ?? '';
  useEffect(() => {
    if (!proposalKey) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    proposalBox.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [proposalKey]);
  useEffect(() => {
    const current = proposalRef.current;
    if (!current) return;
    releaseHolds(current.lines.flatMap((l) => l.holdIds));
    setProposal(null);
  }, [zonePick, qty, buyMode]);

  void minPrice;
  void minPriceAllIn;
  const [moreOpen, setMoreOpen] = useState(false);
  const zoneWord = focusedOffer ? withoutNote(focusedOffer.name || focusedOffer.zone) : 'esta zona';
  const canPayMap = selected.length > 0 && buyMode === 'map';
  const canPayQty = (buyMode === 'best' || buyMode === 'ga') && qty > 0 && Boolean(focusedOffer);
  const canApart = buyMode === 'map' ? canPayMap : canPayQty;
  const offerPrice = (offer: Offer) => Number(offer.allInPrice ?? offer.basePrice);
  const cheapest = orderedOffers
    .filter((o) => o.isAvailable !== false && o.remainingQuantity !== 0)
    .reduce<Offer | null>((min, o) => (!min || offerPrice(o) < offerPrice(min) ? o : min), null);
  // Sin zona elegida el botón fijo decía «Elige una zona» y la lista quedaba a casi dos pantallas: se entra con la
  // más barata ya elegida (como DICE) y se cambia con un toque (revisor de procesos, 19-12).
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || zonePick || buyMode === 'map' || !cheapest || offers.length < 2)
      return;
    autoPicked.current = true;
    setZonePick(cheapest.zone);
  }, [zonePick, buyMode, cheapest, offers.length]);
  // Asientos que van en la compra (elegidos en el mapa o propuestos): cada uno con su ✕ para quitarlo.
  const chipSeatIds = proposal ? proposal.seatIds : buyMode === 'map' ? selected : [];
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
  const clearSeats = () => {
    editProposal();
    setSelected([]);
  };
  const summary =
    buyMode === 'map'
      ? selected.length
        ? `${selected.length} ${selected.length === 1 ? 'boleto' : 'boletos'}`
        : null
      : focusedOffer
        ? `${qty} ${qty === 1 ? 'boleto' : 'boletos'} · ${withoutNote(focusedOffer.name || focusedOffer.zone)} · ${formatTicketAmount(offerPrice(focusedOffer))} por boleto`
        : null;
  const focusedRemaining = offers.find((o) => o.id === focusedOffer?.id)?.remainingQuantity;
  const tones = offerTones(orderedOffers);
  const payLabel = loading
    ? 'Apartando…'
    : proposal
      ? 'Ir a pagar'
      : buyMode === 'map' && selected.length === 0
        ? 'Elige tus asientos'
        : !focusedOffer && buyMode !== 'map'
          ? 'Elige una zona'
          : pricingLoading
            ? 'Calculando…'
            : 'Continuar';
  const apart = () =>
    proposal ? acceptProposal() : buyMode === 'map' ? void checkoutMap() : void checkoutBestOrGa();
  const payDisabled = loading || pricingLoading || !canApart || allIn == null || allIn <= 0;
  // En 3D la vista desde el asiento ya está arriba, en «Sentarme»: no se repite debajo.
  const showSeatView = buyMode === 'map' && selected.length > 0 && !view3d;
  /** Tocar una butaca (en el plano o en 3D) pasa a «Elegir en el mapa». */
  /**
   * Cambiar los lugares propuestos sin perderlos: se sueltan los apartados y pasan como selección del
   * mapa (2D y 3D muestran los mismos), donde se quita o agrega cualquier butaca. Si se tocó una butaca,
   * ese toque ya cuenta: quita una propuesta o suma una nueva.
   */
  function editProposal(touchedSeatId?: string) {
    const current = proposalRef.current;
    if (!current) return false;
    proposalRef.current = null;
    releaseHolds(current.lines.flatMap((l) => l.holdIds));
    setProposal(null);
    let next = current.seatIds.slice(0, 8);
    if (touchedSeatId) {
      next = next.includes(touchedSeatId)
        ? next.filter((id) => id !== touchedSeatId)
        : next.length < 8
          ? [...next, touchedSeatId]
          : next;
    }
    setSelected(next);
    setBuyMode('map');
    return true;
  }

  const pickSeat = (seatId: string) => {
    if (editProposal(seatId)) return;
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
  if (room.phase === 'checking') {
    return (
      <div className={styles.buyBox} id="compra">
        <p className={styles.qtyMeta} role="status">
          Un momento…
        </p>
      </div>
    );
  }

  if (room.phase === 'queued' || room.phase === 'left') {
    return (
      <div className={styles.buyBox} id="compra">
        <WaitingRoomGate
          room={room}
          eventTitle={eventTitle}
          image={image}
          startsAt={startsAt}
          venueName={venueName}
          offers={offers}
        />
      </div>
    );
  }

  return (
    <div id="compra" className={styles.buyBody}>
      {/* El apartado corre desde que se proponen los lugares, no solo desde el carrito (antes no había reloj). */}
      <HoldStickyBar
        expiresAt={proposal?.expiresAt ?? cartExpiresAt}
        warnSeconds={120}
        onExpire={() => {
          // Vencido el apartado la propuesta ya no existe en el servidor: se limpia para no seguir a un pago imposible.
          if (proposalRef.current) {
            proposalRef.current = null;
            setProposal(null);
          }
        }}
      />
      <ol className={styles.steps} aria-label="Pasos de la compra">
        <li aria-current="step">
          <b>1</b> Elige tus lugares
        </li>
        <li>
          <b>2</b> Tus datos
        </li>
        <li>
          <b>3</b> Paga y recibe tus boletos
        </li>
      </ol>
      <div className={styles.filters}>
        <div className={styles.filtersInner}>
          {hasSeatMap && !isGaOffer ? (
            <div className={styles.segment} role="group" aria-label="Cómo elegir">
              <button
                type="button"
                aria-pressed={buyMode === 'map'}
                onClick={() => setBuyMode('map')}
              >
                Elegir en el mapa
              </button>
              <button
                type="button"
                aria-pressed={buyMode === 'best'}
                onClick={() => setBuyMode('best')}
              >
                Mejores lugares
              </button>
            </div>
          ) : null}

          {buyMode !== 'map' ? (
            <div className={styles.stepper} role="group" aria-label="Boletos">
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

          <div className={styles.more}>
            <button
              type="button"
              className={styles.moreButton}
              aria-expanded={moreOpen}
              aria-controls="mas-filtros"
              onClick={() => setMoreOpen((v) => !v)}
            >
              Más filtros
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {moreOpen ? (
              <div className={styles.morePanel} id="mas-filtros">
                {hasSeatMap && !isGaOffer ? (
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
                      setZonePick(cheapest.zone);
                      setMoreOpen(false);
                    }}
                  >
                    Precio más bajo
                  </button>
                ) : null}
                {allowResale !== false ? <Link href="/resale">Reventa oficial</Link> : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className={styles.layout}>
        <div className={styles.mapCol}>
          {room.phase === 'admitted' && (
            <p className={styles.turn} role="status">
              Es tu turno.
            </p>
          )}

          {/* Leyenda de zonas junto al mapa en el teléfono (revisión r11: «no se sabe qué color es cuánto»).
              Un renglón que se desliza: color, zona y precio desde; tocarla elige la zona. */}
          {!isGaOffer && hasSeatMap && offerGroups.length > 1 ? (
            <ul className={styles.priceStrip} aria-label="Precios por zona" data-scroll-x>
              {offerGroups.map((group) => {
                const open = group.items.filter(
                  (o) => o.isAvailable !== false && o.remainingQuantity !== 0
                );
                const first = open[0] ?? group.items[0];
                if (!first) return null;
                const from = Math.min(...(open.length ? open : group.items).map(offerPrice));
                const active =
                  Boolean(zonePick) && group.items.some((o) => o.id === focusedOffer?.id);
                return (
                  <li key={group.family}>
                    <button
                      type="button"
                      aria-pressed={active}
                      disabled={!open.length}
                      onClick={() => setZonePick(first.zone)}
                    >
                      <i
                        aria-hidden="true"
                        style={{ background: groupSwatch(group.items.map((o) => tones.get(o.id))) }}
                      />
                      <span>{withoutNote(group.family)}</span>
                      <b>{open.length ? formatTicketAmount(from) : 'Agotado'}</b>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <div className={styles.mapCard} data-view={view3d ? '3d' : 'plano'}>
            {!isGaOffer && hasSeatMap ? (
              <>
                {/* El recinto se ve siempre, también en «Mejor lugar»: antes ese modo enseñaba un
                    póster y el plano y el 3D quedaban escondidos tras otro botón. */}
                <div className={styles.viewSwitch} role="group" aria-label="Vista del recinto">
                  <button type="button" aria-pressed={!view3d} onClick={() => setView3d(false)}>
                    Plano
                  </button>
                  <button type="button" aria-pressed={view3d} onClick={() => setView3d(true)}>
                    Vista 3D
                  </button>
                </div>
                {view3d ? (
                  Venue3DViewer ? (
                    <Venue3DViewer
                      mode="orbit"
                      height={560}
                      currency={currency}
                      seats={seatsFor3d}
                      selectedIds={proposal ? proposal.seatIds : selected}
                      onToggleSeat={pickSeat}
                      onPickGaZone={(zone) => {
                        const sec = normalized.sections.find((x) => x.id === zone.id);
                        const offer = resolveOfferForSection(offers, sec?.slug ?? '', zone.name);
                        if (offer) setZonePick(offer.zone);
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
                  ) : (
                    <p className={styles.loadingMap} role="status">
                      Cargando…
                    </p>
                  )
                ) : (
                  <SeatMapViewer
                    eventId={eventId}
                    mapData={normalized}
                    selected={proposal ? proposal.seatIds : selected}
                    offers={offers}
                    currency={currency}
                    focusZone={zonePick}
                    onToggle={pickSeat}
                    onClear={() => setSelected([])}
                    conflictSeatIds={conflictSeatIds}
                    resyncToken={resyncToken}
                    compact
                    onPickGaZone={(zone) => {
                      const offer = resolveOfferForSection(offers, zone.slug, zone.name);
                      if (offer) setZonePick(offer.zone);
                    }}
                  />
                )}
                {viewer3dError ? <p className={styles.muted}>{viewer3dError}</p> : null}
              </>
            ) : (
              <div className={styles.zoneHero}>
                <StageArt seed={focusedOffer?.id ?? eventId} className={styles.cover} />
                <div className={styles.zoneHeroCopy}>
                  <strong className={styles.zoneHeroTitle}>
                    {focusedOffer ? focusedOffer.name || focusedOffer.zone : 'Elige una zona'}
                  </strong>
                  {focusedRemaining != null && focusedRemaining <= 20 ? (
                    <span className={styles.muted}>Últimos lugares</span>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {buyMode === 'map' && hasSeatMap && offers.length > 1 && !selected.length ? (
            <ul className={styles.zoneLegend} aria-label="Zonas">
              {orderedOffers.map((offer) => (
                <li key={offer.id}>
                  <i style={{ background: tones.get(offer.id) }} aria-hidden="true" />
                  {offer.name || offer.zone}
                </li>
              ))}
            </ul>
          ) : null}

          {proposal ? (
            <section
              ref={proposalBox}
              className={styles.proposal}
              aria-labelledby="propuesta-titulo"
            >
              <div className={styles.seatView}>
                {Venue3DViewer ? (
                  <Venue3DViewer
                    mode="seat"
                    chrome={false}
                    height={360}
                    currency={currency}
                    seats={seatsFor3d}
                    selectedIds={proposal.seatIds}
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
                  <StageArt seed={eventId} className={styles.cover} />
                )}
                <span className={styles.seatViewTag}>Vista aproximada</span>
              </div>
              <div className={styles.proposalBody}>
                <h3 id="propuesta-titulo" className={styles.proposalTitle}>
                  {proposal.together ? 'Tus lugares, juntos' : 'Tus lugares'}
                </h3>
                <ul className={styles.proposalSeats}>
                  {compactSeatLabels(proposal.labels).map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
                {proposal.note ? <p className={styles.viewNote}>{proposal.note}</p> : null}
                <p className={styles.muted}>
                  {proposal.together
                    ? `Los más cercanos al escenario que quedan juntos en ${zoneWord}.`
                    : `No quedan tantos juntos en ${zoneWord}: te damos los mejores sueltos.`}{' '}
                  {/* Auditoría 20-12: «mejor lugar» se leía como el mejor de todo el recinto; es el mejor de la zona
                      elegida, que entra por omisión en la más barata. */}
                  Están apartados para ti mientras decides.
                </p>
                <div className={styles.proposalActions}>
                  <button type="button" className={styles.proposalPrimary} onClick={acceptProposal}>
                    Continuar al pago
                  </button>
                  <button
                    type="button"
                    className={styles.proposalSecondary}
                    disabled={loading}
                    onClick={() => void retryProposal()}
                  >
                    {loading ? 'Buscando…' : 'Buscar otros'}
                  </button>
                  <button
                    type="button"
                    className={styles.proposalLink}
                    onClick={() => editProposal()}
                  >
                    Cambiar lugares en el mapa
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {showSeatView ? (
            <div className={styles.seatPanel}>
              <div className={styles.seatView}>
                {Venue3DViewer ? (
                  <Venue3DViewer
                    mode="seat"
                    chrome={false}
                    height={360}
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
                  <StageArt seed={eventId} className={styles.cover} />
                )}
                <span className={styles.seatViewTag}>
                  Desde {selectedInfo[selectedInfo.length - 1]?.label ?? 'tu asiento'}
                </span>
              </div>
              <ul className={styles.seatChips} aria-label="Tus asientos">
                {selectedInfo.map((info) => (
                  <li key={info.seatId}>
                    <span>
                      {info.sectionName ? `${info.sectionName} · ` : ''}
                      {info.label}
                    </span>
                    <button
                      type="button"
                      aria-label={`Quitar ${info.label}`}
                      onClick={() => toggleSeat(info.seatId)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {needChallenge ? (
            <div ref={challengeBox}>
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

          {holdError && !needChallenge ? (
            <div ref={holdErrorBox}>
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
        </div>

        <aside className={styles.side} aria-label="Zonas y total">
          <h2 className={styles.sideTitle}>Zonas</h2>
          <ul className={styles.options}>
            {offerGroups.map((group) => {
              const renderOffer = (offer: (typeof orderedOffers)[number], nested: boolean) => {
                const active = Boolean(zonePick) && focusedOffer?.id === offer.id;
                const out = offer.isAvailable === false || offer.remainingQuantity === 0;
                const few =
                  !out && offer.remainingQuantity != null && offer.remainingQuantity <= 20;
                const parts = zoneFamily(offer.name || offer.zone);
                const code = parts.code;
                const plain = withoutNote(offer.name || offer.zone);
                return (
                  <li key={offer.id}>
                    <button
                      type="button"
                      className={`${styles.option} ${nested ? styles.optionNested : ''}`}
                      aria-pressed={active}
                      disabled={out}
                      onClick={() => setZonePick(offer.zone)}
                    >
                      <i
                        className={styles.toneDot}
                        style={{ background: tones.get(offer.id) }}
                        aria-hidden="true"
                      />
                      <span className={styles.optionCopy}>
                        <strong>{nested && code ? `Sección ${code}` : plain}</strong>
                        {out || few || parts.note || offer.remainingQuantity != null ? (
                          <span>
                            {[
                              out
                                ? 'Agotada'
                                : few
                                  ? `Últimos ${offer.remainingQuantity} lugares`
                                  : offer.remainingQuantity != null
                                    ? `${offer.remainingQuantity.toLocaleString('es-MX')} libres`
                                    : null,
                              parts.note,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        ) : null}
                      </span>
                      <span className={styles.optionPrice}>
                        {formatTicketAmount(offerPrice(offer))}
                      </span>
                    </button>
                  </li>
                );
              };
              if (group.items.length === 1) return renderOffer(group.items[0]!, false);
              const open = openFamily === group.family;
              const prices = group.items.map((o) => offerPrice(o));
              const low = Math.min(...prices);
              const high = Math.max(...prices);
              const allOut = group.items.every(
                (o) => o.isAvailable === false || o.remainingQuantity === 0
              );
              return (
                <li key={`familia-${group.family}`}>
                  <button
                    type="button"
                    className={styles.option}
                    aria-expanded={open}
                    onClick={() => setOpenFamily(open ? null : group.family)}
                  >
                    <i
                      className={styles.toneDot}
                      style={{ background: groupSwatch(group.items.map((o) => tones.get(o.id))) }}
                      aria-hidden="true"
                    />
                    <span className={styles.optionCopy}>
                      <strong>{group.family}</strong>
                      <span>
                        {allOut ? 'Agotada · ' : ''}
                        {group.items.length} secciones {open ? '▴' : '▾'}
                      </span>
                    </span>
                    <span className={styles.optionPrice}>
                      {low === high ? '' : 'desde '}
                      {formatTicketAmount(low)}
                    </span>
                  </button>
                  {open ? (
                    <ul className={styles.optionsNested}>
                      {group.items.map((o) => renderOffer(o, true))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className={styles.summary} ref={summaryRef}>
            {summary ? (
              <p className={styles.summaryLine}>{summary}</p>
            ) : (
              <p className={styles.summaryHint}>
                {buyMode === 'map'
                  ? 'Toca tus asientos en el mapa. Puedes acercarte con la rueda o con dos dedos.'
                  : 'Elige una zona y cuántos boletos: te damos los mejores lugares juntos, más cerca del escenario.'}
              </p>
            )}
            {seatChips.length ? (
              <div className={styles.seatChipsWrap}>
                <ul className={styles.seatChips} aria-label="Asientos elegidos">
                  {seatChips.map((chip) => (
                    <li key={chip.id}>
                      <span>{chip.text}</span>
                      <button
                        type="button"
                        aria-label={`Quitar ${chip.text}`}
                        title="Quitar"
                        disabled={loading}
                        onClick={() => pickSeat(chip.id)}
                      >
                        <svg
                          aria-hidden="true"
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                        >
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
                {seatChips.length > 1 ? (
                  <button
                    type="button"
                    className={styles.clearSeats}
                    disabled={loading}
                    onClick={clearSeats}
                  >
                    Quitar todos
                  </button>
                ) : null}
              </div>
            ) : null}
            {allIn != null && allIn > 0 ? (
              <div className={styles.summaryTotal}>
                {/* El total ya es el precio final: se dice aquí, no solo en el pie (revisión r14). */}
                <span>Total con cargos e IVA</span>
                <strong aria-live="polite">{formatTicketAmount(allIn)}</strong>
              </div>
            ) : null}
            {totalMoved ? (
              <p className={styles.warn} role="status">
                El precio cambió.
              </p>
            ) : null}
            {allIn == null && canApart && !pricingLoading ? (
              <p className={styles.warn} role="status">
                No pudimos calcular el total. Intenta de nuevo.
              </p>
            ) : null}
            {codeOpen ? (
              <label className={styles.codeField}>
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
                // En el teléfono la barra de abajo tapaba medio mapa: sin zona ni asientos elegidos
                // solo queda el botón; el código aparece al elegir.
                className={`${styles.codeToggle} ${!summary ? styles.codeToggleIdle : ''}`}
                onClick={() => {
                  setCodeOpen(true);
                  requestAnimationFrame(() => codeInputRef.current?.focus());
                }}
              >
                ¿Tienes código de preventa?
              </button>
            )}
            <button
              type="button"
              className={styles.payButton}
              disabled={payDisabled}
              onClick={apart}
            >
              {payLabel}
            </button>
            <ul className={styles.trust} aria-label="Tu compra">
              <li>Precio final, con cargos incluidos</li>
              <li>Tus lugares quedan apartados mientras pagas</li>
              <li>Boletos en tu correo y en «Mis boletos»</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
