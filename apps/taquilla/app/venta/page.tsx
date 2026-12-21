'use client';

import { friendlyError } from '@/lib/errors';
import { dayKey, formatEventDate } from '@boletera/ui';
import { formatTime as uiTime } from '@boletera/ui';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiJson, getTaquillaToken } from '@/lib/auth';
import { PosSeatMap, type PosMapData } from '@/components/PosSeatMap';
import { PosShell } from '@/components/PosShell';
import { ReasonNote } from '@/components/ReasonNote';
import { IconTile } from '@/components/Glyph';
import { ManagerPinDialog } from '@/components/ManagerPinDialog';
import { enqueueSale } from '@/lib/offline-queue';
import { anyDigitPressed, digitPressed, fKeyPressed, type Hotkey } from '@/lib/hotkeys';
import {
  billLabel,
  changeBreakdownLabel,
  computeCash,
  mixedCashState,
  money,
  quickCashOptions,
  round2,
  splitMixedPayment,
} from '@/lib/cash';
import {
  clearSaleDraft,
  createBestAvailableHold,
  createPosHold,
  fetchReceipt,
  getCashierId,
  getSaleDraft,
  getSessionId,
  NoShiftError,
  posCheckout,
  printBrowserReceipt,
  printReceipt,
  releasePosHolds,
  requirePosSession,
  reserveLocalQuota,
  saveLastReceipt,
  saveSaleDraft,
  syncInventoryCache,
  type OfflinePosPayload,
  type PosReceipt,
} from '@/lib/pos';
import { loadOfflineCatalog, saveOfflineCatalog } from '@/lib/offline-catalog';
import { stockImageForCategory } from '@boletera/shared';
import { Field, StageArt, formatTicketAmount } from '@boletera/ui';
import { EventPicker } from '@/components/EventPicker';
import { MixedTenderPanel, canChargeMixed } from '@/components/MixedTenderPanel';
import {
  PrintableReceipt,
  paymentLabel as receiptPaymentLabel,
} from '@/components/PrintableReceipt';
import { sellableOffersSorted, type OrderableOffer } from '@/lib/offer-order';
import styles from './venta.module.scss';

type PayMethod = 'CASH' | 'CARD' | 'COMP' | 'MIXED';

type Offer = OrderableOffer;

/** Tipo de comprador del evento (INAPAM, Niño…): descuento sobre el precio de la zona. */
type PosBuyerType = {
  id: string;
  name: string;
  discountPercent: number;
  /** Vacío = todas las zonas. */
  offerIds: string[];
  maxPerOrder: number | null;
  requiresGeneral: boolean;
  doorNote: string | null;
};

type EventRow = {
  id: string;
  title: string;
  startsAt: string;
  category?: string | null;
  venue?: { name: string };
  offers?: Offer[];
  buyerTypes?: PosBuyerType[];
};

/**
 * Etapas del cobro. Una venta de 2 generales en efectivo pasa por
 * EVENT → TICKETS → TENDER → DONE sin tocar el ratón.
 */
type Stage = 'EVENT' | 'ZONE' | 'TICKETS' | 'TENDER' | 'DONE';

type PendingAuth = null | 'COMP' | 'DISCOUNT';

const QTY_TYPING_WINDOW_MS = 900;
const EVENTS_CACHE_KEY = 'boletera_pos_events';
/** Con más secciones que esto, la lista se agrupa y se puede filtrar por familia (Cielo, General, Oro…). */
const ZONE_GROUP_FROM = 12;

/** Enter y N de «Nueva venta» no valen si el foco está en un campo o botón (p. ej. el correo del comprador). */
function onInteractive(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('input, textarea, select, button, a, form, [contenteditable="true"]'))
  );
}

/** «1 libre», «2 libres». */
function libres(n: number) {
  return `${n} ${n === 1 ? 'libre' : 'libres'}`;
}

/** Familia de una sección: «Cielo 301» → «Cielo», «Nivel 300 · 310» → «Nivel», «Palcos primeros · Centro» → «Palcos primeros». */
function zoneFamily(name: string): string {
  const head = name
    .split(' · ')[0]
    .replace(/\s+\d+$/, '')
    .trim();
  return head || name;
}

function VentaFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const urlEventId = params.get('eventId') ?? '';
  const urlOfferId = params.get('offerId') ?? '';
  const compMode = params.get('comp') === '1';

  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [eventId, setEventId] = useState(urlEventId);
  const [offerId, setOfferId] = useState(urlOfferId);
  const [stage, setStage] = useState<Stage>(urlEventId ? 'TICKETS' : 'EVENT');
  const [qty, setQty] = useState(1);
  /** Boletos de esta venta por tipo de comprador (id → cantidad); el resto es general. */
  const [typeQty, setTypeQty] = useState<Record<string, number>>({});
  const [typeError, setTypeError] = useState<string | null>(null);
  const [method, setMethod] = useState<PayMethod>(compMode ? 'COMP' : 'CASH');
  const [cashReceived, setCashReceived] = useState('');
  /** Parte del total cobrada en efectivo cuando method === MIXED. */
  const [cashPart, setCashPart] = useState('');
  const [mapData, setMapData] = useState<PosMapData | null>(null);
  const [pickSeats, setPickSeats] = useState(false);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [holdIds, setHoldIds] = useState<string[]>([]);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [ttlLeft, setTtlLeft] = useState(0);
  const [loading, setLoading] = useState(false);
  const [cardWaiting, setCardWaiting] = useState(false);
  const [receipt, setReceipt] = useState<PosReceipt | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAuth, setPendingAuth] = useState<PendingAuth>(null);
  const [managerPin, setManagerPin] = useState('');
  const [compReason, setCompReason] = useState('house');
  const [promoCode, setPromoCode] = useState('');
  const [discountUnlocked, setDiscountUnlocked] = useState(false);
  const [buyerOpen, setBuyerOpen] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [offline, setOffline] = useState(false);
  const [quote, setQuote] = useState<{
    subtotal: number;
    fees: number;
    taxes: number;
    discount: number;
    total: number;
  } | null>(null);
  const [chargedLine, setChargedLine] = useState<string | null>(null);
  const [releaseAsk, setReleaseAsk] = useState(false);
  /** Cambio del último cobro: se queda a la vista hasta la siguiente venta. */
  const [lastChange, setLastChange] = useState<number | null>(null);
  /** Familia de secciones elegida en la lista larga (vacío = todas). */
  const [zoneGroup, setZoneGroup] = useState('');
  /** Comprador de la última venta: sirve para entregar por correo/WhatsApp sin teclearlo otra vez. */
  const [lastBuyer, setLastBuyer] = useState<{ email?: string; phone?: string } | undefined>();
  /** Sin turno abierto (p. ej. tras cerrar el corte): no se vende hasta abrir uno con su fondo. */
  const [noShift, setNoShift] = useState(false);

  const holdRef = useRef<string[]>([]);
  /**
   * Cancelación del cobro con tarjeta. Antes Esc sólo apagaba el aviso y
   * `loading`, pero la promesa seguía y la venta SE COBRABA igual (y con
   * `loading` en false se podía cobrar otra vez encima).
   */
  const cardCancelRef = useRef<'idle' | 'waiting' | 'sent' | 'cancelled'>('idle');
  const qtyBuffer = useRef({ value: '', at: 0 });
  const filterRef = useRef<HTMLInputElement>(null);
  const chargeRef = useRef<HTMLButtonElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  // --- sesión / red -------------------------------------------------------
  useEffect(() => {
    if (!getTaquillaToken()) router.replace('/login');
    else setNoShift(!getSessionId());
  }, [router]);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  // --- catálogo -----------------------------------------------------------
  useEffect(() => {
    setEventsLoading(true);
    const show = (data: EventRow[]) => {
      const now = Date.now();
      const sorted = [...data].sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));
      // Primero lo que se vende hoy: un evento de dentro de tres meses no
      // debería robarle la tecla "1" al de esta noche.
      const soon = sorted.filter((e) => +new Date(e.startsAt) >= now - 12 * 3600 * 1000);
      setEvents(soon.length ? soon : sorted);
    };
    apiJson<EventRow[]>('/taquilla/events')
      .then((data) => {
        show(data);
        try {
          localStorage.setItem(EVENTS_CACHE_KEY, JSON.stringify(data));
        } catch {
          /* sin cuota: el catálogo en caché es una comodidad */
        }
        void saveOfflineCatalog(data).catch(() => undefined);
      })
      .catch(async () => {
        // Sin red tras recargar: IndexedDB primero, luego localStorage.
        const fromIdb = await loadOfflineCatalog().catch(() => []);
        if (fromIdb.length) {
          show(fromIdb as EventRow[]);
          return;
        }
        try {
          const cached = JSON.parse(localStorage.getItem(EVENTS_CACHE_KEY) || '[]') as EventRow[];
          show(Array.isArray(cached) ? cached : []);
        } catch {
          setEvents([]);
        }
      })
      .finally(() => setEventsLoading(false));
  }, []);

  useEffect(() => {
    const onConflict = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) showToast(detail.message);
    };
    window.addEventListener('bt-sync-conflict', onConflict);
    return () => window.removeEventListener('bt-sync-conflict', onConflict);
  }, [showToast]);

  const event = useMemo(() => events.find((e) => e.id === eventId) ?? null, [events, eventId]);

  const offers = useMemo(() => sellableOffersSorted(event?.offers), [event]);

  const offer = useMemo(
    () => offers.find((o) => o.id === offerId) ?? offers[0] ?? null,
    [offers, offerId]
  );

  // Recintos grandes traen decenas de secciones: se agrupan por familia y se filtran con una fila de botones.
  const zoneFamilies = useMemo(() => {
    if (offers.length <= ZONE_GROUP_FROM) return [];
    const map = new Map<string, { name: string; count: number; min: number; max: number }>();
    for (const o of offers) {
      const name = zoneFamily(o.name || o.zone || 'General');
      const price = Number(o.basePrice) || 0;
      const row = map.get(name) ?? { name, count: 0, min: price, max: price };
      row.count += 1;
      row.min = Math.min(row.min, price);
      row.max = Math.max(row.max, price);
      map.set(name, row);
    }
    return map.size > 1 ? [...map.values()] : [];
  }, [offers]);
  const zoneList = useMemo(
    () =>
      zoneGroup
        ? offers.filter((o) => zoneFamily(o.name || o.zone || 'General') === zoneGroup)
        : offers,
    [offers, zoneGroup]
  );

  // La zona la fija el catálogo, nunca la URL: el precio no puede venir de un
  // parámetro que el propio cajero puede editar en la barra de direcciones.
  useEffect(() => {
    if (!offers.length) return;
    if (!offers.some((o) => o.id === offerId)) setOfferId(offers[0].id);
  }, [offers, offerId]);

  useEffect(() => {
    if (!eventId) return;
    setMapData(null);
    apiJson<PosMapData>(`/inventory/${encodeURIComponent(eventId)}/map`)
      .then(setMapData)
      .catch(() => setMapData(null));
    void syncInventoryCache(eventId);
  }, [eventId]);

  const hasMap = Boolean(mapData?.sections?.length);
  const seatMode = hasMap && pickSeats;

  // --- holds --------------------------------------------------------------
  useEffect(() => {
    holdRef.current = holdIds;
  }, [holdIds]);

  useEffect(
    () => () => {
      if (holdRef.current.length) void releasePosHolds(holdRef.current);
    },
    []
  );

  useEffect(() => {
    if (!holdExpiresAt) {
      setTtlLeft(0);
      return undefined;
    }
    const tick = () => {
      const left = Math.max(0, Math.floor((holdExpiresAt - Date.now()) / 1000));
      setTtlLeft(left);
      if (left === 0) {
        setHoldIds([]);
        setHoldExpiresAt(null);
        showToast('La reserva expiró — vuelve a apartar los lugares');
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [holdExpiresAt, showToast]);

  const releaseHolds = useCallback(async () => {
    const ids = holdRef.current;
    setHoldIds([]);
    setHoldExpiresAt(null);
    if (ids.length) await releasePosHolds(ids);
  }, []);

  // --- importes -----------------------------------------------------------
  const unitPrice = offer ? Number(offer.basePrice) : 0;
  const ticketCount = seatMode ? selectedSeats.length : qty;
  const estimate = round2(method === 'COMP' ? 0 : ticketCount * unitPrice);
  const inSale = stage === 'TICKETS' || stage === 'TENDER';

  // Tipos de comprador de la zona elegida (INAPAM, Niño…). Decide el servidor; aquí solo se elige.
  const zoneTypes = useMemo(
    () =>
      (event?.buyerTypes ?? []).filter(
        (t) => !offer || t.offerIds.length === 0 || t.offerIds.includes(offer.id)
      ),
    [event, offer]
  );
  const typedCount = Object.values(typeQty).reduce((a, n) => a + n, 0);
  const buyerTypeLines = useMemo(
    () =>
      Object.entries(typeQty)
        .filter(([id, n]) => n > 0 && zoneTypes.some((t) => t.id === id))
        .map(([buyerTypeId, quantity]) => ({ buyerTypeId, quantity })),
    [typeQty, zoneTypes]
  );
  // Si baja la cantidad o cambia la zona, los tipos elegidos dejan de cuadrar: se limpian.
  useEffect(() => {
    if (typedCount > ticketCount) setTypeQty({});
  }, [typedCount, ticketCount]);
  useEffect(() => {
    setTypeQty({});
    setTypeError(null);
  }, [offer?.id]);

  const due = !inSale || method === 'COMP' ? 0 : round2(quote?.total ?? estimate);
  const cash = computeCash(due, cashReceived);
  const mixed = useMemo(() => splitMixedPayment(due, cashPart), [due, cashPart]);
  const mixedCash = useMemo(
    () => mixedCashState(mixed.cashPart, cashReceived),
    [mixed.cashPart, cashReceived]
  );
  const quickCash = useMemo(() => quickCashOptions(due), [due]);

  useEffect(() => {
    if (!inSale || !eventId || !offer || ticketCount < 1 || method === 'COMP') {
      setQuote(null);
      return undefined;
    }
    let cancelled = false;
    // Cotiza como taquilla y con su forma de pago: sin canal el servidor ponía los cargos de la web
    // y el cajero cobraba un total distinto del de la orden.
    const quoteScope = {
      channel: 'TAQUILLA',
      ...(method === 'CASH' || method === 'CARD' ? { paymentMethod: method } : {}),
    };
    const handle = setTimeout(() => {
      // Con tipos de comprador se cotiza el carrito: el servidor reparte el descuento por boleto
      // y rechaza combinaciones inválidas con un mensaje para el cajero.
      const request = buyerTypeLines.length
        ? apiJson<Record<string, unknown>>(
            '/pricing/calculate-cart',
            {
              method: 'POST',
              body: JSON.stringify({
                eventId,
                items: [{ offerId: offer.id, quantity: ticketCount }],
                buyerTypes: buyerTypeLines.map((l) => ({ ...l, offerId: offer.id })),
                ...(discountUnlocked && promoCode ? { promotionCode: promoCode } : {}),
                ...quoteScope,
              }),
            },
            { reauth: false }
          )
        : apiJson<Record<string, unknown>>(
            '/pricing/calculate',
            {
              method: 'POST',
              body: JSON.stringify({
                eventId,
                offerId: offer.id,
                quantity: ticketCount,
                ...(discountUnlocked && promoCode ? { promotionCode: promoCode } : {}),
                ...quoteScope,
              }),
            },
            { reauth: false }
          );
      request
        .then((raw) => {
          if (cancelled) return;
          setTypeError(null);
          const num = (key: string) => {
            const value = Number(raw[key]);
            return Number.isFinite(value) ? value : 0;
          };
          const total = num('total');
          // Un tipo al 100 % deja la venta en cero de verdad; sin tipos, cero es «sin cotización».
          if (total <= 0 && num('subtotal') <= 0 && !buyerTypeLines.length) {
            setQuote(null);
            return;
          }
          setQuote({
            subtotal: num('subtotal'),
            fees: num('fees'),
            taxes: num('taxes'),
            discount: num('discount'),
            total,
          });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setQuote(null);
          // 400 del servidor = la combinación de tipos no vale; se le explica al cajero.
          const status = (err as { status?: number } | null)?.status;
          if (buyerTypeLines.length && status === 400 && err instanceof Error) {
            setTypeError(err.message);
          }
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [inSale, eventId, offer, ticketCount, method, discountUnlocked, promoCode, buyerTypeLines]);

  // --- borrador -----------------------------------------------------------
  useEffect(() => {
    // Tras cobrar, `reset()` vuelve a EVENT pero conserva evento y zona: sin
    // este corte se guardaba un borrador vacío y cada recarga anunciaba «Venta
    // recuperada» sin venta alguna.
    if (stage === 'DONE' || stage === 'EVENT' || !eventId || !offerId) return;
    saveSaleDraft({
      eventId,
      eventTitle: event?.title,
      offerId,
      qty,
      seatIds: selectedSeats,
      method,
      cashReceived,
      cashPart,
      stage,
      savedAt: new Date().toISOString(),
    });
  }, [stage, eventId, offerId, qty, selectedSeats, method, cashReceived, cashPart, event?.title]);

  // Recupera una venta a medias tras un recargue accidental de la PWA.
  useEffect(() => {
    if (urlEventId) return;
    const draft = getSaleDraft();
    if (!draft) return;
    setEventId(draft.eventId);
    setOfferId(draft.offerId);
    setQty(draft.qty);
    setSelectedSeats(draft.seatIds ?? []);
    setMethod(draft.method);
    setCashReceived(draft.cashReceived ?? '');
    setCashPart(draft.cashPart ?? '');
    setStage(draft.stage === 'DONE' ? 'TICKETS' : (draft.stage as Stage));
    showToast('Venta recuperada del borrador local');
  }, [urlEventId, showToast]);

  // --- navegación entre etapas -------------------------------------------
  const goTickets = useCallback(() => {
    setStage('TICKETS');
    qtyBuffer.current = { value: '', at: 0 };
  }, []);

  const selectEvent = useCallback(
    (row: EventRow) => {
      setLastChange(null);
      setChargedLine(null);
      setEventId(row.id);
      setZoneGroup('');
      const list = sellableOffersSorted(row.offers);
      setOfferId(list[0]?.id ?? '');
      setSelectedSeats([]);
      void releaseHolds();
      // Con una sola zona no hay nada que elegir: un paso menos por venta.
      if (list.length > 1) setStage('ZONE');
      else goTickets();
    },
    [goTickets, releaseHolds]
  );

  const selectOffer = useCallback(
    (id: string) => {
      setOfferId(id);
      setSelectedSeats([]);
      void releaseHolds();
      goTickets();
    },
    [goTickets, releaseHolds]
  );

  const back = useCallback(() => {
    if (releaseAsk) {
      setReleaseAsk(false);
      return;
    }
    if ((stage === 'TICKETS' || stage === 'TENDER') && holdRef.current.length) {
      setReleaseAsk(true);
      return;
    }
    if (stage === 'TENDER') {
      setCashReceived('');
      goTickets();
      return;
    }
    if (stage === 'TICKETS') {
      if (offers.length > 1) setStage('ZONE');
      else setStage('EVENT');
      return;
    }
    if (stage === 'ZONE') {
      setStage('EVENT');
      return;
    }
    if (stage === 'DONE') {
      setStage('EVENT');
      return;
    }
    setFilter('');
    filterRef.current?.focus();
  }, [stage, offers.length, goTickets, releaseAsk]);

  const filteredEvents = useMemo(() => {
    if (!filter.trim()) return events.slice(0, 9);
    const needle = filter.trim().toLowerCase();
    return events
      .filter(
        (e) =>
          e.title.toLowerCase().includes(needle) ||
          (e.venue?.name ?? '').toLowerCase().includes(needle)
      )
      .slice(0, 9);
  }, [events, filter]);

  // Recién cobrada la venta, el foco va a «Nueva venta»: Enter la inicia sin buscar el botón.
  useEffect(() => {
    if (stage !== 'DONE') return undefined;
    const id = requestAnimationFrame(() => {
      const btn = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-newsale]')).find(
        (b) => b.getClientRects().length > 0
      );
      btn?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [stage]);

  // --- cobro --------------------------------------------------------------
  const reset = useCallback(
    (line?: string) => {
      clearSaleDraft();
      setStage('EVENT');
      setQty(1);
      setTypeQty({});
      setTypeError(null);
      setSelectedSeats([]);
      setCashReceived('');
      setCashPart('');
      setReceipt(null);
      setManagerPin('');
      setPromoCode('');
      setDiscountUnlocked(false);
      setReleaseAsk(false);
      setMethod(compMode ? 'COMP' : 'CASH');
      setQuote(null);
      if (line) setChargedLine(line);
      qtyBuffer.current = { value: '', at: 0 };
      queueMicrotask(() => filterRef.current?.focus());
    },
    [compMode]
  );

  const sell = useCallback(async () => {
    if (loading) return;
    if (!eventId || !offer) {
      showToast('Selecciona evento y zona');
      return;
    }
    if (ticketCount < 1) {
      showToast('Indica la cantidad');
      return;
    }
    if (typeError) {
      showToast(typeError);
      return;
    }
    if (method === 'CASH' && !cash.sufficient) {
      showToast(`Faltan ${money(cash.missing)}`);
      return;
    }
    if (method === 'MIXED') {
      if (!mixed.valid || mixed.cashPart <= 0 || mixed.cardPart <= 0) {
        showToast(mixed.error || 'El efectivo y la tarjeta deben sumar el total');
        return;
      }
      if (!mixedCash.sufficient) {
        showToast(`Faltan ${money(mixedCash.missing)} en efectivo`);
        return;
      }
    }
    if (method === 'COMP' && !managerPin) {
      setPendingAuth('COMP');
      return;
    }

    setLoading(true);
    const needsCard = method === 'CARD' || method === 'MIXED';
    if (needsCard) setCardWaiting(true);
    cardCancelRef.current = needsCard ? 'waiting' : 'idle';
    const clientSaleId = crypto.randomUUID();

    try {
      const { terminalId, sessionId } = requirePosSession();

      let holds = holdRef.current;
      if (seatMode && !holds.length && selectedSeats.length) {
        const hold = await createPosHold({
          sessionId,
          eventId,
          offerId: offer.id,
          seatIds: selectedSeats,
        });
        holds = hold.holdIds;
        setHoldIds(holds);
        setHoldExpiresAt(new Date(hold.expiresAt).getTime());
      }

      if (needsCard) {
        // Hueco del pinpad: el flujo real lo cierra el integrador de Banorte.
        await new Promise((r) => setTimeout(r, 800));
        // Esc lo cambia durante la espera; TS no ve esa mutación del ref.
        const cardState = cardCancelRef.current as 'idle' | 'waiting' | 'sent' | 'cancelled';
        if (cardState === 'cancelled') {
          showToast('Pago con tarjeta cancelado. No se cobró.');
          return;
        }
        cardCancelRef.current = 'sent';
      }

      const apiMethod = method === 'MIXED' ? 'CASH' : method;
      const mixedParts = method === 'MIXED' ? mixed.parts : undefined;
      const cashForChange =
        method === 'MIXED' ? mixedCash : method === 'CASH' ? computeCash(due, cashReceived) : null;

      const result = await posCheckout({
        terminalId,
        sessionId,
        eventId,
        offerId: offer.id,
        quantity: seatMode ? undefined : qty,
        seatIds: seatMode ? selectedSeats : undefined,
        holdIds: holds.length ? holds : undefined,
        paymentMethod: apiMethod,
        cashierId: getCashierId(),
        buyerName: buyerName.trim() || undefined,
        buyerEmail: buyerEmail.trim() || undefined,
        buyerPhone: buyerPhone.trim() || undefined,
        isComp: method === 'COMP',
        compReason: method === 'COMP' ? compReason : undefined,
        managerPin: method === 'COMP' ? managerPin : undefined,
        discountCode: discountUnlocked && promoCode ? promoCode : undefined,
        clientSaleId,
        paymentParts: mixedParts,
        cashReceived: cashForChange?.received,
        changeGiven: cashForChange?.change,
        buyerTypes: buyerTypeLines,
      });

      setHoldIds([]);
      setHoldExpiresAt(null);
      const realTotal = round2(Number(result.total));
      const finalCash =
        method === 'MIXED'
          ? mixedCashState(splitMixedPayment(realTotal, cashPart).cashPart, cashReceived)
          : computeCash(realTotal, cashReceived);
      const rec = await fetchReceipt(result.orderId, terminalId).catch(() => null);
      if (rec) {
        const enriched: PosReceipt = {
          ...rec,
          ...(method === 'CASH' || method === 'MIXED'
            ? { cashReceived: finalCash.received, changeGiven: finalCash.change }
            : {}),
          ...(mixedParts ? { paymentParts: mixedParts, paymentMethod: 'MIXED' } : {}),
        };
        setReceipt(enriched);
        saveLastReceipt(enriched);
        void printReceipt(enriched);
      }
      const folio = rec?.receiptNumber || result.publicId;
      const change = method === 'CASH' || method === 'MIXED' ? finalCash.change : 0;
      clearSaleDraft();
      // Los datos del comprador son de esta venta: la siguiente persona de la fila no hereda nombre ni correo.
      setLastBuyer({
        email: buyerEmail.trim() || undefined,
        phone: buyerPhone.trim() || undefined,
      });
      setBuyerName('');
      setBuyerEmail('');
      setBuyerPhone('');
      setBuyerOpen(false);
      setStage('DONE');
      setChargedLine(folio ? `Cobrado · ${folio}` : 'Cobrado');
      setLastChange(method === 'CASH' || method === 'MIXED' ? change : null);
      setCashReceived('');
      setCashPart('');
      setQty(1);
      setTypeQty({});
      setSelectedSeats([]);
      setQuote(null);
      window.dispatchEvent(new Event('bt-shift-refresh'));
      // El cambio ya sale grande y una sola vez en el recibo: no se repite en un aviso.
      if (Math.abs(realTotal - due) > 0.009 && (method === 'CASH' || method === 'MIXED')) {
        showToast(`El total final fue ${money(realTotal)}. Revisa el cambio.`);
      }
    } catch (err) {
      if (err instanceof NoShiftError) {
        setNoShift(true);
        showToast(err.message);
        return;
      }
      if (!navigator.onLine) {
        const needed = seatMode ? selectedSeats.length : qty;
        if (!reserveLocalQuota(eventId, needed || 1)) {
          showToast('Sin cupo local para vender sin red — sincroniza inventario');
          return;
        }
        try {
          const { terminalId, sessionId } = requirePosSession();
          const offlineMethod = method === 'COMP' || method === 'MIXED' ? 'CASH' : method;
          const payload: OfflinePosPayload = {
            type: 'pos',
            terminalId,
            sessionId,
            clientSaleId,
            checkoutData: {
              eventId,
              offerId: offer.id,
              quantity: seatMode ? undefined : qty,
              seatIds: seatMode ? selectedSeats : undefined,
              // Una cortesía sin red no se puede autorizar: se registra como
              // efectivo a 0 y queda para revisión al sincronizar.
              paymentMethod: offlineMethod,
              cashierId: getCashierId(),
              buyerName: buyerName.trim() || undefined,
              buyerEmail: buyerEmail.trim() || undefined,
              clientSaleId,
              ...(method === 'MIXED'
                ? {
                    paymentParts: mixed.parts,
                    cashReceived: mixedCash.received,
                    changeGiven: mixedCash.change,
                  }
                : {}),
              ...(buyerTypeLines.length ? { buyerTypes: buyerTypeLines } : {}),
            },
          };
          await enqueueSale(payload);
          clearSaleDraft();
          showToast(
            'Sin red: la venta quedó guardada en esta caja y se sube sola al volver la red.'
          );
          setBuyerName('');
          setBuyerEmail('');
          setBuyerPhone('');
          setBuyerOpen(false);
          reset('En cola');
          setLastChange(null);
        } catch {
          showToast('No se pudo registrar la venta ni en local');
        }
      } else {
        showToast(friendlyError(err, 'No se pudo cobrar'));
      }
    } finally {
      setLoading(false);
      setCardWaiting(false);
    }
  }, [
    loading,
    eventId,
    offer,
    ticketCount,
    method,
    cash.sufficient,
    cash.missing,
    mixed,
    mixedCash,
    cashPart,
    managerPin,
    seatMode,
    selectedSeats,
    qty,
    buyerName,
    buyerEmail,
    buyerPhone,
    compReason,
    discountUnlocked,
    promoCode,
    cashReceived,
    due,
    showToast,
    reset,
    buyerTypeLines,
    typeError,
  ]);

  // --- teclado ------------------------------------------------------------
  const pushQtyDigit = useCallback((digit: number) => {
    const now = Date.now();
    const prev = now - qtyBuffer.current.at < QTY_TYPING_WINDOW_MS ? qtyBuffer.current.value : '';
    const next = `${prev}${digit}`.replace(/^0+/, '').slice(0, 3);
    qtyBuffer.current = { value: next, at: now };
    setQty(Math.min(999, Math.max(1, Number(next) || 1)));
  }, []);

  const pushCashDigit = useCallback((digit: number) => {
    setCashReceived((v) => (v === '0' ? String(digit) : `${v}${digit}`).slice(0, 9));
  }, []);

  const releaseLast = useCallback(async () => {
    const ids = holdRef.current;
    const last = ids[ids.length - 1];
    setReleaseAsk(false);
    if (!last) return;
    await releasePosHolds([last]);
    setHoldIds(ids.slice(0, -1));
    if (ids.length === 1) setHoldExpiresAt(null);
  }, []);

  const hotkeys = useMemo<Hotkey[]>(() => {
    if (pendingAuth) return [];
    if (releaseAsk) {
      return [
        {
          keys: 'Enter',
          label: 'Soltar apartado',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => void releaseLast(),
        },
        {
          keys: 'Esc',
          label: 'Cobrar',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: () => setReleaseAsk(false),
        },
      ];
    }
    if (stage === 'EVENT') {
      return [
        {
          keys: '1-9',
          label: 'Elegir evento',
          // Con el filtro vacío los números eligen; en cuanto se escribe algo,
          // los números vuelven a ser texto (hay eventos con año en el título).
          whileTyping: true,
          match: (e) => !filter.trim() && digitPressed(e) != null && filteredEvents.length > 0,
          run: (e) => {
            const n = digitPressed(e);
            const row = n ? filteredEvents[n - 1] : undefined;
            if (row) selectEvent(row);
          },
        },
        { keys: 'Texto', label: 'Filtrar', displayOnly: true },
        {
          keys: 'Enter',
          label: 'Elegir el primero',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => filteredEvents[0] && selectEvent(filteredEvents[0]),
        },
        {
          keys: '/',
          label: 'Buscar',
          whileTyping: true,
          match: (e) => e.key === '/' && !e.metaKey && !e.ctrlKey,
          run: () => filterRef.current?.focus(),
        },
        {
          keys: 'Esc',
          label: 'Soltar',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: back,
        },
      ];
    }
    if (stage === 'ZONE') {
      return [
        {
          keys: '1-9',
          label: 'Elegir zona',
          whileTyping: true,
          match: (e) => digitPressed(e) != null,
          run: (e) => {
            const n = digitPressed(e);
            const target = n ? zoneList[n - 1] : undefined;
            if (target) selectOffer(target.id);
          },
        },
        {
          keys: 'Enter',
          label: 'Primera zona',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => zoneList[0] && selectOffer(zoneList[0].id),
        },
        {
          keys: 'Esc',
          label: 'Volver',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: back,
        },
      ];
    }
    if (stage === 'TICKETS') {
      return [
        {
          keys: '0-9',
          label: 'Cantidad',
          match: (e) => anyDigitPressed(e) != null && !seatMode,
          run: (e) => {
            const d = anyDigitPressed(e);
            if (d != null) pushQtyDigit(d);
          },
        },
        {
          keys: '+ / -',
          label: 'Ajustar',
          whileTyping: true,
          match: (e) => e.key === '+' || e.key === '-',
          run: (e) => setQty((q) => Math.max(1, Math.min(999, q + (e.key === '+' ? 1 : -1)))),
        },
        {
          keys: 'Enter',
          label: 'Cobrar',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => {
            if (ticketCount < 1) {
              showToast('Indica la cantidad');
              return;
            }
            setStage('TENDER');
            queueMicrotask(() => chargeRef.current?.focus());
          },
        },
        ...(hasMap
          ? [
              {
                keys: 'M',
                label: pickSeats ? 'Mejor disponible' : 'Elegir en mapa',
                match: (e: KeyboardEvent) => e.key.toLowerCase() === 'm',
                run: () => {
                  setPickSeats((v) => !v);
                  setSelectedSeats([]);
                  void releaseHolds();
                },
              } satisfies Hotkey,
            ]
          : []),
        {
          keys: 'Esc',
          label: 'Volver',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: back,
        },
      ];
    }
    if (stage === 'TENDER') {
      return [
        {
          keys: 'E',
          label: 'Efectivo',
          match: (e) => e.key.toLowerCase() === 'e',
          run: () => setMethod('CASH'),
        },
        {
          keys: 'T',
          label: 'Terminal',
          match: (e) => e.key.toLowerCase() === 't',
          run: () => setMethod('CARD'),
        },
        {
          keys: 'C',
          label: 'Cortesía',
          match: (e) => e.key.toLowerCase() === 'c',
          run: () => {
            setMethod('COMP');
            setPendingAuth('COMP');
          },
        },
        {
          keys: 'X',
          label: 'Mixto',
          match: (e) => e.key.toLowerCase() === 'x',
          run: () => setMethod('MIXED'),
        },
        {
          keys: 'F1-F6',
          label: 'Billete rápido',
          whileTyping: true,
          match: (e) => {
            const n = fKeyPressed(e);
            return (method === 'CASH' || method === 'MIXED') && n != null && n <= quickCash.length;
          },
          run: (e) => {
            const n = fKeyPressed(e);
            if (n) setCashReceived(String(quickCash[n - 1]));
          },
        },
        // Sin `whileTyping`: si el foco está en un campo de texto (nombre,
        // email, código de descuento) los dígitos deben escribirse ahí, no
        // sumarse al efectivo recibido.
        {
          keys: '0-9',
          label: 'Recibido',
          match: (e) => (method === 'CASH' || method === 'MIXED') && anyDigitPressed(e) != null,
          run: (e) => {
            const d = anyDigitPressed(e);
            if (d != null) pushCashDigit(d);
          },
        },
        {
          keys: '⌫',
          label: 'Borrar',
          hidden: true,
          match: (e) => (method === 'CASH' || method === 'MIXED') && e.key === 'Backspace',
          run: () => setCashReceived((v) => v.slice(0, -1)),
        },
        {
          keys: 'Enter',
          label: 'Cobrar',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => void sell(),
        },
        {
          keys: 'D',
          label: 'Descuento (PIN)',
          hidden: discountUnlocked,
          match: (e) => e.key.toLowerCase() === 'd' && !discountUnlocked,
          run: () => setPendingAuth('DISCOUNT'),
        },
        {
          keys: 'Esc',
          label: 'Volver',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: () => {
            if (cardWaiting) {
              if (cardCancelRef.current === 'waiting') {
                cardCancelRef.current = 'cancelled';
                setCardWaiting(false);
              } else {
                showToast('El cobro ya se envió; espera la respuesta.');
              }
              return;
            }
            back();
          },
        },
      ];
    }
    return [
      {
        keys: 'Enter',
        label: 'Nueva venta',
        match: (e) =>
          (e.key === 'Enter' || e.key.toLowerCase() === 'n') && !onInteractive(e.target),
        run: () => reset(),
      },
      {
        keys: 'P',
        label: 'Reimprimir',
        match: (e) => e.key.toLowerCase() === 'p',
        run: () => receipt && void printReceipt(receipt),
      },
      {
        keys: 'Esc',
        label: 'Inicio',
        whileTyping: true,
        match: (e) => e.key === 'Escape',
        run: () => router.push('/'),
      },
    ];
  }, [
    pendingAuth,
    releaseAsk,
    releaseLast,
    stage,
    filter,
    filteredEvents,
    zoneList,
    seatMode,
    hasMap,
    pickSeats,
    ticketCount,
    method,
    quickCash,
    cardWaiting,
    discountUnlocked,
    receipt,
    selectEvent,
    selectOffer,
    pushQtyDigit,
    pushCashDigit,
    releaseHolds,
    sell,
    back,
    reset,
    router,
    showToast,
  ]);

  useEffect(() => {
    if (stage === 'EVENT') filterRef.current?.focus();
  }, [stage]);

  async function reserveSelection() {
    if (!offer || !selectedSeats.length) return;
    try {
      const { sessionId } = requirePosSession();
      const hold = await createPosHold({
        sessionId,
        eventId,
        offerId: offer.id,
        seatIds: selectedSeats,
      });
      setHoldIds(hold.holdIds);
      setHoldExpiresAt(new Date(hold.expiresAt).getTime());
      showToast(`${hold.holdIds.length} lugares apartados`);
    } catch (err) {
      if (err instanceof NoShiftError) setNoShift(true);
      showToast(
        err instanceof NoShiftError ? err.message : friendlyError(err, 'No se pudieron apartar')
      );
    }
  }

  async function holdBestAvailable() {
    if (!offer) return;
    try {
      const { sessionId } = requirePosSession();
      const hold = await createBestAvailableHold({
        sessionId,
        eventId,
        offerId: offer.id,
        quantity: qty,
        contiguous: true,
      });
      setHoldIds(hold.holdIds);
      setHoldExpiresAt(new Date(hold.expiresAt).getTime());
      showToast(`${hold.holdIds.length} lugares juntos apartados`);
    } catch (err) {
      if (err instanceof NoShiftError) setNoShift(true);
      showToast(
        err instanceof NoShiftError
          ? err.message
          : friendlyError(err, 'Sin lugares juntos disponibles')
      );
    }
  }

  const canCharge =
    inSale &&
    ticketCount >= 1 &&
    !loading &&
    (method !== 'CASH' || cash.sufficient) &&
    (method !== 'MIXED' || canChargeMixed(due, cashPart, cashReceived)) &&
    (method !== 'COMP' || Boolean(managerPin));
  // Por qué «Cobrar» está apagado, en una línea (16-12: antes un botón gris sin explicación).
  const chargeReason: string | null =
    loading || releaseAsk
      ? null
      : stage === 'EVENT' || stage === 'DONE'
        ? 'Elige una función'
        : stage === 'ZONE'
          ? 'Elige una sección'
          : ticketCount < 1
            ? seatMode
              ? 'Elige tus asientos en el plano'
              : 'Elige cuántos boletos'
            : method === 'CASH' && !cash.sufficient
              ? cashReceived
                ? `Faltan ${formatTicketAmount(cash.missing)} de efectivo`
                : 'Escribe el efectivo recibido'
              : method === 'MIXED' && !canChargeMixed(due, cashPart, cashReceived)
                ? 'Completa el pago mixto'
                : method === 'COMP' && !managerPin
                  ? 'Falta el PIN de gerente'
                  : null;
  const whenLabel = (iso: string) => {
    const d = new Date(iso);
    // «Hoy» con el día de México, no el del equipo.
    const sameDay = dayKey(d) === dayKey(new Date());
    const time = uiTime(d);
    if (sameDay) return `Hoy · ${time}`;
    return `${formatEventDate(d)} · ${time}`;
  };
  const offerName = (o: Offer | null) => (o ? o.name || o.zone || 'General' : 'Sin sección');
  const subtotal = inSale ? (quote?.subtotal ?? (method === 'COMP' ? 0 : estimate)) : 0;
  const extras =
    inSale && quote
      ? [
          quote.fees ? { label: 'Cargo por servicio', amount: quote.fees } : null,
          quote.taxes ? { label: 'IVA', amount: quote.taxes } : null,
          quote.discount ? { label: 'Descuento', amount: -quote.discount } : null,
        ].filter((x): x is { label: string; amount: number } => x != null)
      : [];

  const pressPad = (key: string) => {
    if (!inSale || (method !== 'CASH' && method !== 'MIXED')) return;
    if (stage === 'TICKETS') setStage('TENDER');
    if (key === '⌫') setCashReceived((v) => v.slice(0, -1));
    else if (key === '00') setCashReceived((v) => (v ? `${v}00`.slice(0, 9) : v));
    else pushCashDigit(Number(key));
  };

  const changeEvent = () => {
    if (holdRef.current.length) setReleaseAsk(true);
    else setStage('EVENT');
  };

  return (
    <PosShell
      title={
        stage === 'ZONE' ? 'Sección' : stage === 'EVENT' || stage === 'DONE' ? 'Función' : 'Venta'
      }
      backHref="/venta"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      hotkeysEnabled={!pendingAuth}
      fill
    >
      <div className={styles.counter}>
        <div className={styles.main}>
          {toast ? (
            <p className={styles.toast} role="status">
              {toast}
            </p>
          ) : null}
          {offline ? (
            <p className={styles.offline} role="status">
              Sin red. La venta queda guardada en este equipo y el folio dirá «En cola».
            </p>
          ) : null}
          {noShift ? (
            <div className={styles.noShift} role="alert">
              <span>
                <strong>No hay turno abierto.</strong> Abre turno con tu fondo antes de vender: así
                el corte cuadra.
              </span>
              <button type="button" onClick={() => router.push('/login')}>
                Abrir turno
              </button>
            </div>
          ) : null}

          {stage === 'DONE' && receipt ? (
            <PrintableReceipt
              receipt={receipt}
              onClose={() => reset()}
              buyer={lastBuyer}
              hideActions
            />
          ) : null}

          {(stage === 'EVENT' || (stage === 'DONE' && !receipt)) && (
            <EventPicker
              events={events}
              loading={eventsLoading}
              filter={filter}
              onFilterChange={setFilter}
              selectedId={eventId}
              onSelect={selectEvent}
              filterInputRef={filterRef}
              showHotkeys
            />
          )}

          {stage !== 'EVENT' && stage !== 'DONE' && (
            <>
              <div className={styles.eventBar}>
                <div className={styles.eventCurrent}>
                  <span className={styles.thumb}>
                    <StageArt seed={eventId} fade={false} />
                    {event ? (
                      <img src={stockImageForCategory(event.category, event.title)} alt="" />
                    ) : null}
                  </span>
                  <span className={styles.eventText}>
                    <strong>{event?.title ?? 'Función'}</strong>
                    <small>
                      {event ? whenLabel(event.startsAt) : ''}
                      {event?.venue?.name ? ` · ${event.venue.name}` : ''}
                    </small>
                  </span>
                </div>
                <button type="button" className={styles.moreEvents} onClick={changeEvent}>
                  Cambiar función
                </button>
              </div>

              <div className={styles.headRow}>
                <h2 className={styles.label}>
                  {seatMode
                    ? offer && stage !== 'ZONE' && selectedSeats.length > 0
                      ? `Sección · ${offerName(offer)}`
                      : 'Elige asiento'
                    : stage === 'ZONE'
                      ? 'Elige sección'
                      : 'Sección'}
                </h2>
                <div className={styles.pills}>
                  {hasMap && !pickSeats && stage !== 'ZONE' ? (
                    <button
                      type="button"
                      className={styles.pillOn}
                      onClick={() => void holdBestAvailable()}
                    >
                      Mejor disponible
                    </button>
                  ) : null}
                  {hasMap ? (
                    <button
                      type="button"
                      className={styles.pill}
                      onClick={() => {
                        setPickSeats((v) => !v);
                        setSelectedSeats([]);
                        void releaseHolds();
                      }}
                    >
                      {pickSeats ? 'Por cantidad' : 'Elegir en mapa'}
                    </button>
                  ) : null}
                  {stage !== 'ZONE' && offers.length > ZONE_GROUP_FROM && !seatMode ? (
                    <button type="button" className={styles.pill} onClick={back}>
                      Cambiar sección
                    </button>
                  ) : null}
                  {stage !== 'ZONE' ? (
                    <button
                      type="button"
                      className={buyerName ? styles.pillOn : styles.pill}
                      aria-expanded={buyerOpen}
                      onClick={() => setBuyerOpen((v) => !v)}
                    >
                      {buyerName ? buyerName : 'Nombre en el boleto'}
                    </button>
                  ) : null}
                </div>
              </div>

              {offers.length === 0 ? (
                <p className={styles.empty}>Esta función no tiene boletos para taquilla.</p>
              ) : seatMode ? null : (
                <>
                  {zoneFamilies.length > 0 && stage === 'ZONE' ? (
                    <div className={styles.zoneChips} role="group" aria-label="Tipo de sección">
                      <button
                        type="button"
                        className={zoneGroup === '' ? styles.chipOn : styles.chip}
                        aria-pressed={zoneGroup === ''}
                        onClick={() => setZoneGroup('')}
                      >
                        Todas <small>{offers.length}</small>
                      </button>
                      {zoneFamilies.map((f) => (
                        <button
                          key={f.name}
                          type="button"
                          className={zoneGroup === f.name ? styles.chipOn : styles.chip}
                          aria-pressed={zoneGroup === f.name}
                          onClick={() => setZoneGroup(zoneGroup === f.name ? '' : f.name)}
                        >
                          {f.name}{' '}
                          <small>
                            {f.min === f.max
                              ? formatTicketAmount(f.min).replace(/\.00$/, '')
                              : `desde ${formatTicketAmount(f.min).replace(/\.00$/, '')}`}
                          </small>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <ul className={styles.sections}>
                    {(stage === 'ZONE'
                      ? zoneList
                      : offers.length > ZONE_GROUP_FROM
                        ? offers.filter((o) => o.id === offer?.id)
                        : offers
                    ).map((o, i) => {
                      const soldOut = o.remainingQuantity === 0;
                      const on = stage !== 'ZONE' && o.id === offer?.id;
                      return (
                        <li key={o.id}>
                          <button
                            type="button"
                            className={
                              soldOut ? styles.sectionOut : on ? styles.sectionOn : styles.section
                            }
                            disabled={soldOut || o.isAvailable === false}
                            aria-pressed={on}
                            onClick={() => selectOffer(o.id)}
                          >
                            <span className={styles.sectionName}>{offerName(o)}</span>
                            {stage === 'ZONE' && i < 9 ? <kbd>{i + 1}</kbd> : null}
                            {soldOut ? (
                              <span className={styles.sectionMeta}>Agotada</span>
                            ) : (
                              <span className={styles.sectionFoot}>
                                <span className={styles.sectionPrice}>
                                  {formatTicketAmount(Number(o.basePrice))}
                                </span>
                                <span className={styles.sectionMeta}>
                                  {o.remainingQuantity != null
                                    ? libres(o.remainingQuantity)
                                    : 'En venta'}
                                </span>
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              {buyerOpen && stage !== 'ZONE' ? (
                <div className={styles.buyer}>
                  <Field
                    label="Nombre"
                    hint="Nombre en el boleto"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                  />
                  <Field
                    label="Correo"
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                  />
                  <Field
                    label="Teléfono"
                    inputMode="tel"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value.replace(/\D/g, ''))}
                  />
                </div>
              ) : null}

              {(stage === 'TICKETS' || stage === 'TENDER') && !seatMode ? (
                <div className={styles.qtyPanel}>
                  <div className={styles.qty}>
                    <span className={styles.label}>Cantidad</span>
                    <div className={styles.qtyRow}>
                      <button
                        type="button"
                        className={styles.minus}
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        aria-label="Quitar un boleto"
                      >
                        −
                      </button>
                      <strong aria-live="polite">{qty}</strong>
                      <button
                        type="button"
                        className={styles.plus}
                        onClick={() => setQty((q) => Math.min(999, q + 1))}
                        aria-label="Agregar un boleto"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <span className={styles.divider} aria-hidden="true" />
                  <div className={styles.qtyInfo}>
                    <span className={styles.label}>
                      {holdIds.length ? 'Apartados para esta caja' : 'Tu selección'}
                    </span>
                    <strong>
                      {offerName(offer)} · {qty} {qty === 1 ? 'boleto' : 'boletos'}
                    </strong>
                    <small>
                      {holdExpiresAt && ttlLeft > 0
                        ? `${holdIds.length} lugares juntos apartados · ${Math.floor(ttlLeft / 60)}:${String(ttlLeft % 60).padStart(2, '0')}`
                        : offer?.remainingQuantity != null
                          ? `${libres(offer.remainingQuantity)} en la sección`
                          : null}
                    </small>
                  </div>
                </div>
              ) : null}

              {inSale && zoneTypes.length && ticketCount > 0 && method !== 'COMP' ? (
                <div className={styles.typesPanel} role="group" aria-label="Tipos de boleto">
                  <span className={styles.label}>
                    Tipos de boleto · {ticketCount - typedCount} general
                    {ticketCount - typedCount === 1 ? '' : 'es'}
                  </span>
                  {zoneTypes.map((t) => {
                    const n = typeQty[t.id] ?? 0;
                    const maxType = t.maxPerOrder ?? Infinity;
                    const canAdd = typedCount < ticketCount && n < maxType;
                    return (
                      <div key={t.id} className={styles.typeRow}>
                        <span className={styles.typeCopy}>
                          <strong>
                            {t.name} −{t.discountPercent}%
                          </strong>
                          {t.doorNote ? <small>{t.doorNote}</small> : null}
                        </span>
                        <div className={styles.qtyRow}>
                          <button
                            type="button"
                            className={styles.minus}
                            disabled={n <= 0}
                            onClick={() =>
                              setTypeQty((prev) => ({ ...prev, [t.id]: Math.max(0, n - 1) }))
                            }
                            aria-label={`Quitar un boleto ${t.name}`}
                          >
                            −
                          </button>
                          <strong aria-live="polite">{n}</strong>
                          <button
                            type="button"
                            className={styles.plus}
                            disabled={!canAdd}
                            onClick={() => setTypeQty((prev) => ({ ...prev, [t.id]: n + 1 }))}
                            aria-label={`Agregar un boleto ${t.name}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {typeError ? (
                    <p className={styles.typeError} role="alert">
                      {typeError}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {seatMode ? (
                <div className={styles.mapPane}>
                  {selectedSeats.length > 0 || (holdExpiresAt && ttlLeft > 0) ? (
                    <div className={styles.mapHead}>
                      <span>
                        {selectedSeats.length
                          ? `${selectedSeats.length} ${selectedSeats.length === 1 ? 'asiento elegido' : 'asientos elegidos'}`
                          : 'Toca los asientos en el plano'}
                        {holdExpiresAt && ttlLeft > 0
                          ? ` · ${holdIds.length} apartados · ${Math.floor(ttlLeft / 60)}:${String(ttlLeft % 60).padStart(2, '0')}`
                          : ''}
                      </span>
                      {selectedSeats.length > 0 ? (
                        <button
                          type="button"
                          className={styles.pill}
                          onClick={() => void reserveSelection()}
                        >
                          Apartar {selectedSeats.length}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <PosSeatMap
                    eventId={eventId}
                    mapData={mapData}
                    selected={selectedSeats}
                    onToggle={(id, seatOfferId) => {
                      void releaseHolds();
                      // El precio sale de la ZONA elegida: un asiento de otra
                      // sección cobrado con la oferta actual se vendía al precio
                      // equivocado (Luneta $532 cobrada como Balcón $285). Al
                      // tocar un asiento de otra zona, la venta pasa a esa zona.
                      if (seatOfferId && seatOfferId !== offer?.id) {
                        const next = offers.find((o) => o.id === seatOfferId);
                        setOfferId(seatOfferId);
                        setSelectedSeats([id]);
                        // Tocar un asiento sin haber elegido sección también abre la venta de esa sección.
                        if (stage === 'ZONE') goTickets();
                        if (next) {
                          showToast(
                            `Zona ${next.name || next.zone || 'General'} · ${formatTicketAmount(Number(next.basePrice))}`
                          );
                        }
                        return;
                      }
                      setSelectedSeats((prev) =>
                        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                      );
                    }}
                    offers={offers.map((o) => ({
                      id: o.id,
                      zone: o.zone || '',
                      name: o.name,
                      basePrice: o.basePrice,
                    }))}
                  />
                </div>
              ) : null}
            </>
          )}
        </div>

        {stage === 'DONE' ? (
          <aside className={styles.charge} aria-label="Venta cobrada" data-done="true">
            <div className={styles.doneBox}>
              <span className={styles.label}>Venta cobrada</span>
              <span className={styles.doneFolio}>{receipt?.receiptNumber ?? chargedLine}</span>
              {receipt ? (
                <>
                  <strong className={styles.doneTotal}>{formatTicketAmount(receipt.total)}</strong>
                  <span className={styles.doneMeta}>
                    {receipt.quantity} {receipt.quantity === 1 ? 'boleto' : 'boletos'} ·{' '}
                    {receiptPaymentLabel(receipt)}
                  </span>
                </>
              ) : null}
            </div>
            <div className={styles.chargeFoot}>
              <button
                type="button"
                data-newsale
                className={styles.chargeBtn}
                onClick={() => reset()}
              >
                Nueva venta
              </button>
              {receipt ? (
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={() => printBrowserReceipt(receipt)}
                >
                  Imprimir
                </button>
              ) : null}
            </div>
            <div className={styles.mobileBar}>
              <button
                type="button"
                data-newsale
                className={styles.chargeBtn}
                onClick={() => reset()}
              >
                Nueva venta
              </button>
              {receipt ? (
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={() => printBrowserReceipt(receipt)}
                >
                  Imprimir
                </button>
              ) : null}
            </div>
          </aside>
        ) : (
          <aside
            className={styles.charge}
            aria-label="Cobro"
            data-compact={inSale && (method === 'CASH' || method === 'MIXED') ? 'true' : undefined}
          >
            <div className={chargedLine && !inSale ? styles.orderHeadDone : styles.orderHead}>
              <span className={styles.label}>
                {method === 'COMP' && inSale
                  ? 'Cortesía'
                  : !inSale && chargedLine
                    ? 'Última venta'
                    : 'Orden en curso'}
              </span>
              {chargedLine && !inSale ? <span className={styles.folio}>{chargedLine}</span> : null}
            </div>

            {inSale ? (
              <div className={styles.lines}>
                <div className={styles.line}>
                  {/* Con el plano abierto y sin asientos aún no hay renglón que cobrar: «0 × sección» confundía. */}
                  <span>
                    {ticketCount > 0
                      ? `${ticketCount} × ${offerName(offer)}`
                      : 'Toca los asientos en el plano'}
                  </span>
                  <span>{ticketCount > 0 ? formatTicketAmount(subtotal) : ''}</span>
                </div>
                {extras.length ? (
                  <div className={styles.lineSub}>
                    <span>
                      {extras.map((x) => `${x.label} ${formatTicketAmount(x.amount)}`).join(' · ')}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              /* Sin venta en curso: los tres pasos de la venta, con el actual encendido (antes, una frase gris).
               Recién cobrada una venta los pasos no dicen nada y le quitan lugar al cambio: se ocultan. */
              <ol className={styles.steps} aria-label="Pasos de la venta">
                {[
                  { key: 'EVENT', n: 1, title: 'Función', hint: 'Tócala o usa su número' },
                  {
                    key: 'ZONE',
                    n: 2,
                    title: 'Sección o asientos',
                    hint: 'En el plano o la lista',
                  },
                  { key: 'PAY', n: 3, title: 'Cobro', hint: 'Efectivo, terminal o mixto' },
                ].map((s) => {
                  const current = s.key === (stage === 'ZONE' ? 'ZONE' : 'EVENT');
                  const done = s.key === 'EVENT' && stage === 'ZONE';
                  return (
                    <li
                      key={s.key}
                      className={current ? styles.stepOn : done ? styles.stepDone : styles.step}
                      aria-current={current ? 'step' : undefined}
                    >
                      <span className={styles.stepNum}>{done ? '✓' : s.n}</span>
                      <span className={styles.stepText}>
                        <strong>{s.title}</strong>
                        <small>{s.hint}</small>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className={due > 0 ? styles.total : `${styles.total} ${styles.totalMuted}`}>
              <span>Total a cobrar</span>
              <strong>{formatTicketAmount(due)}</strong>
            </div>

            <div className={styles.methods} role="group" aria-label="Forma de pago">
              {(
                [
                  { id: 'CASH', label: 'Efectivo', hot: 'E', glyph: 'cash', tone: 'green' },
                  { id: 'CARD', label: 'Terminal', hot: 'T', glyph: 'card', tone: 'blue' },
                  { id: 'MIXED', label: 'Mixto', hot: 'X', glyph: 'mixed', tone: 'violet' },
                  { id: 'COMP', label: 'Cortesía', hot: 'C', glyph: 'gift', tone: 'gold' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={method === m.id && inSale}
                  className={method === m.id && inSale ? styles.methodOn : styles.method}
                  style={{ '--tone': `var(--tone-${m.tone})` } as CSSProperties}
                  onClick={() => {
                    setMethod(m.id);
                    if (m.id === 'COMP' && !managerPin) setPendingAuth('COMP');
                    if (m.id !== 'MIXED' && m.id !== 'CASH') setCashPart('');
                  }}
                >
                  <IconTile name={m.glyph} tone={m.tone} size="sm" />
                  <span className={styles.methodLabel}>{m.label}</span>
                  <kbd>{m.hot}</kbd>
                </button>
              ))}
            </div>

            {method === 'MIXED' && inSale ? (
              <MixedTenderPanel
                due={due}
                cashPart={cashPart}
                onCashPartChange={setCashPart}
                cashReceived={cashReceived}
                onCashReceivedChange={setCashReceived}
              />
            ) : null}

            {method === 'CASH' && inSale ? (
              <>
                <div className={styles.cashRow}>
                  <label className={styles.cashBox}>
                    <span>Recibido</span>
                    <input
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="$0"
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value.replace(/[^\d.]/g, ''))}
                    />
                  </label>
                  <div
                    className={cash.sufficient ? styles.changeBox : styles.missingBox}
                    title={
                      cash.sufficient && cash.change > 0
                        ? changeBreakdownLabel(cash.change)
                        : undefined
                    }
                  >
                    <span>{cash.sufficient ? 'Cambio' : 'Faltan'}</span>
                    <strong>
                      {formatTicketAmount(cash.sufficient ? cash.change : cash.missing)}
                    </strong>
                  </div>
                </div>
                <ul className={styles.bills}>
                  {quickCash.slice(0, 4).map((amount, i) => (
                    <li key={`${amount}-${i}`}>
                      <button
                        type="button"
                        className={styles.bill}
                        onClick={() => {
                          if (stage === 'TICKETS') setStage('TENDER');
                          setCashReceived(String(amount));
                        }}
                      >
                        {amount === due ? 'Exacto' : billLabel(amount)}
                        <kbd>F{i + 1}</kbd>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className={styles.pad} role="group" aria-label="Teclado de importe recibido">
                  {['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', '⌫'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={styles.key}
                      aria-label={k === '⌫' ? 'Borrar un dígito' : undefined}
                      onClick={() => pressPad(k)}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {method === 'CARD' && inSale ? (
              <div className={cardWaiting ? styles.statusWait : styles.statusBox} role="status">
                <strong>
                  {cardWaiting ? 'Esperando la terminal' : 'Cobro con terminal bancaria'}
                </strong>
                <span>
                  {cardWaiting
                    ? 'Esc cancela el cobro con tarjeta mientras no se haya enviado.'
                    : 'Pasa la tarjeta en la terminal y confirma con Enter.'}
                </span>
              </div>
            ) : null}

            {method === 'COMP' && inSale ? (
              <div className={styles.compBox}>
                <span className={styles.compState}>
                  {managerPin ? 'Autorizada por gerente' : 'Requiere PIN de gerente'}
                </span>
                <Field
                  label="Motivo"
                  value={compReason}
                  onChange={(e) => setCompReason(e.target.value)}
                />
              </div>
            ) : null}

            {discountUnlocked ? (
              <Field
                label="Código de descuento"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              />
            ) : null}

            {!inSale ? (
              <div className={styles.idle}>
                {lastChange != null && lastChange > 0 ? (
                  <div className={styles.lastChange} role="status">
                    <span>Cambio de la última venta</span>
                    <strong>{formatTicketAmount(lastChange)}</strong>
                    <small>{changeBreakdownLabel(lastChange)}</small>
                  </div>
                ) : (
                  <span aria-hidden="true" />
                )}
              </div>
            ) : null}

            {releaseAsk ? (
              <p className={styles.releaseAsk} role="alert">
                Hay lugares apartados. Enter suelta el último apartado; Esc vuelve al cobro.
              </p>
            ) : null}

            {/* «Cobrar» va anclado abajo del panel (aunque el panel se desplace) y, si está apagado, el motivo va
              justo encima: el botón no se mueve cuando el motivo aparece o desaparece. */}
            <div className={styles.chargeFoot}>
              <ReasonNote
                id="cobrar-reason"
                show={Boolean(chargeReason)}
                reserve={false}
                className={styles.chargeReason}
              >
                {chargeReason ?? ''}
              </ReasonNote>
              <button
                ref={chargeRef}
                type="button"
                className={styles.chargeBtn}
                disabled={releaseAsk ? false : !canCharge}
                aria-describedby={chargeReason ? 'cobrar-reason' : undefined}
                onClick={() => {
                  if (releaseAsk) void releaseLast();
                  else void sell();
                }}
              >
                {releaseAsk
                  ? 'Soltar apartado'
                  : loading
                    ? cardWaiting
                      ? 'Esperando terminal…'
                      : 'Cobrando…'
                    : method === 'COMP'
                      ? 'Emitir cortesía'
                      : 'Cobrar'}
              </button>
            </div>

            <div className={styles.mobileBar} aria-hidden={false}>
              <ReasonNote
                id="cobrar-reason-m"
                show={Boolean(chargeReason)}
                reserve={false}
                className={styles.mobileReason}
              >
                {chargeReason ?? ''}
              </ReasonNote>
              <div
                className={
                  due > 0 ? styles.mobileTotal : `${styles.mobileTotal} ${styles.mobileTotalMuted}`
                }
              >
                <span>Total</span>
                <strong>{formatTicketAmount(due)}</strong>
              </div>
              <button
                type="button"
                className={styles.chargeBtn}
                disabled={releaseAsk ? false : !canCharge}
                aria-describedby={chargeReason ? 'cobrar-reason-m' : undefined}
                onClick={() => {
                  if (releaseAsk) void releaseLast();
                  else void sell();
                }}
              >
                {releaseAsk
                  ? 'Soltar apartado'
                  : loading
                    ? cardWaiting
                      ? 'Esperando…'
                      : 'Cobrando…'
                    : method === 'COMP'
                      ? 'Emitir cortesía'
                      : 'Cobrar'}
              </button>
            </div>
          </aside>
        )}
      </div>

      <ManagerPinDialog
        open={pendingAuth === 'COMP'}
        title="PIN de gerente"
        detail="Cortesía. El motivo queda en el turno."
        confirmLabel="Autorizar"
        onCancel={() => {
          setPendingAuth(null);
          if (!managerPin) setMethod('CASH');
        }}
        onConfirm={(pin) => {
          setManagerPin(pin);
          setPendingAuth(null);
          showToast('Autorizada');
        }}
      />

      <ManagerPinDialog
        open={pendingAuth === 'DISCOUNT'}
        title="PIN de gerente"
        detail="El código se aplica al cobrar."
        confirmLabel="Autorizar"
        onCancel={() => setPendingAuth(null)}
        onConfirm={() => {
          setDiscountUnlocked(true);
          setPendingAuth(null);
        }}
      />
    </PosShell>
  );
}

export default function VentaPage() {
  return (
    <Suspense>
      <VentaFlow />
    </Suspense>
  );
}
