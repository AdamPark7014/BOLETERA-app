'use client';

import { friendlyError } from '@/lib/errors';
import { eventWhenText } from '@/lib/event-zone';
import {
  Suspense,
  lazy,
  useCallback,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  ModeloVenta,
  RespuestaDeVenta,
  TerminalDeCobro,
  VistaDeCobro,
} from '@/components/sistema/modelo';
import {
  checkoutConflictFrom,
  pendingRefundFromCancel,
  planForConflict,
  retryAfterTotalConfirmed,
  type CheckoutConflict,
  type PendingRefund,
  type TotalChangedConflict,
  type TotalChangedPrompt,
} from '@boletera/shared';
import { ApiError, apiJson, getTaquillaToken } from '@/lib/auth';
import { PosSeatMap, type PosMapData } from '@/components/PosSeatMap';
import { PosShell } from '@/components/PosShell';
import { VentaSinRedDialog, type VentaSinRed } from '@/components/VentaSinRedDialog';
import { detalleDeVenta } from '@/lib/queue-review';
import {
  avisoDeApartado,
  motivoParaNoCobrar,
  tocaRenovar,
  venceAqui,
  type EstadoApartado,
} from '@/lib/apartado-caja';
import { ManagerPinDialog } from '@/components/ManagerPinDialog';
import { TotalChangedDialog } from '@/components/TotalChangedDialog';
import {
  ConfirmarCobroDialog,
  ESPERA_CONFIRMAR_MS,
  type ResumenDeCobro,
} from '@/components/ConfirmarCobroDialog';
import { enqueueSale } from '@/lib/offline-queue';
import {
  ensayarCobro,
  EnsayoSinRespuesta,
  formaQueQueda,
  formaReal,
  pagoDelEnsayo,
  totalVigente,
  type Ensayo,
} from '@/lib/ensayo';
import {
  AVISO_SIN_RED,
  apartadosParaLaCifra,
  borradorDeLaCaja,
  deLaCajaAlVolver,
  cifraQueManda,
  claveDeButacas,
  claveDeVenta,
  puedeAbrirTerminal,
  tarjetaSinSenal,
} from '@/lib/forma-de-cobro';
import { addRefund } from '@/lib/pending-refunds';
import {
  SIN_RESPUESTA,
  congeladaDeDevolucion,
  conTope,
  devolucionDe,
  guardarCongelada,
  marcarSinGuardar,
  type VentaCongelada,
} from '@/lib/cobro-terminal';
import {
  borrarIntentoDelAparato,
  guardarIntentoEnAparato,
  leerIntentoDelAparato,
} from '@/lib/intento-store';
import {
  cobradoSinBoleto,
  reenvioConTotalNuevo,
  tenderOf,
  type IntentoCobro,
} from '@/lib/sale-conflict';
import {
  arrancarCobro,
  cobroGuardado,
  conEnviado,
  desenlaceDeRevision,
  intentoComprometido,
  montosPorDevolver,
  conTerminalCobrada,
  conTotalConfirmado,
  conflictoDeRespuesta,
  desenlaceDeError,
  firmaDeVenta,
  intentoNuevo,
  respuestaDevuelta,
  siguienteIntento,
  sinTerminalCobrada,
  type Desenlace,
  type IntentoDeVenta,
} from '@/lib/sale-attempt';
import { anyDigitPressed, digitPressed, fKeyPressed, type Hotkey } from '@/lib/hotkeys';
import {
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
  getTerminalId,
  NoShiftError,
  posCheckout,
  printBrowserReceipt,
  printReceipt,
  releasePosHolds,
  renovarPosHold,
  estadoPosHold,
  type SaleDraft,
  soltarAlSalir,
  tomarSinSoltar,
  requirePosSession,
  reserveLocalQuota,
  reviewSale,
  saveLastReceipt,
  saveSaleDraft,
  syncInventoryCache,
  type OfflinePosPayload,
  type PosReceipt,
} from '@/lib/pos';
import { loadOfflineCatalog, saveOfflineCatalog } from '@/lib/offline-catalog';
import { formatTicketAmount } from '@boletera/ui';
import { canChargeMixed } from '@/components/MixedTenderPanel';
import { PrintableReceipt } from '@/components/PrintableReceipt';
import { CobroV5 } from '@/components/v5/CobroV5';
import { FuncionesV5, libresDe, type FuncionV5 } from '@/components/v5/FuncionesV5';
import {
  SalaV5,
  SalaVaciaV5,
  SeccionesV5,
  type BarraV5,
  type ChipV5,
  type SeccionV5,
} from '@/components/v5/SalaV5';
import type { HintV5 } from '@/components/v5/ShellV5';
import type { Etapa, PayMethod, PosBuyerType } from '@/components/v5/tipos-venta';
import {
  armarFamilias,
  escalonesPorOferta,
  matizDelEvento,
  resumirSeleccion,
  textoAsiento,
  type Familia,
} from '@/components/v5/venta-helpers';
import { sellableOffersSorted, type OrderableOffer } from '@/lib/offer-order';
import styles from './venta.module.scss';

/** Sistema único en la venta. Apagado por omisión (next.config.ts): ni su código ni su CSS viajan. */
const SISTEMA = process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1';
const SIN_ENSAYO = { holdIds: [] as string[], venta: '', butacas: [] as string[] };

/**
 * Sistema único: la devolución de una venta que el servidor rechazó se anota, en efectivo o con tarjeta; el corte la cuenta
 * hasta entonces. Si no se puede guardar en el equipo, queda la pantalla «Devuelve» de siempre.
 */
function pedirDevolucion(
  devolucion: PendingRefund,
  venta: Parameters<typeof congeladaDeDevolucion>[1]
) {
  const v = congeladaDeDevolucion(devolucion, venta);
  if (guardarCongelada(localStorage, v)) {
    addRefund(devolucionDe(v, devolucion.createdAt));
    return;
  }
  marcarSinGuardar(devolucion.id);
  addRefund(devolucion);
}

/** La tarjeta de la venta anterior quedó cobrada y el servidor no la registró: se pide devolver y queda anotada. */
function pedirTarjetaAnterior(
  monto: number,
  clave: string | null,
  anterior: IntentoDeVenta | null
) {
  const devolucion: PendingRefund = {
    id: clave ?? crypto.randomUUID(),
    publicId: null,
    amount: monto,
    cash: 0,
    card: monto,
    currency: 'MXN',
    origin: 'SERVER',
    createdAt: new Date().toISOString(),
  };
  if (!SISTEMA) {
    addRefund(devolucion);
    return;
  }
  pedirDevolucion(devolucion, {
    evento: 'Venta anterior',
    lugares: 'Venta sin registrar',
    boletos: 0,
    conocida: false,
    cobro: {
      clientSaleId: devolucion.id,
      eventId: '',
      offerId: '',
      terminalId: getTerminalId() ?? '',
      sessionId: anterior?.enviado?.sessionId ?? getSessionId() ?? '',
      cashierId: getCashierId(),
    },
  });
}
const VENTA_CAMBIO =
  'La venta cambió mientras se revisaba. No se tocó la terminal: revísala y vuelve a confirmar.';
const VentaSistema =
  process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1'
    ? lazy(() =>
        import('@/components/sistema/VentaSistema').then((m) => ({ default: m.VentaSistema }))
      )
    : null;
/** El diálogo ya se cerró cuando la tecla llega aquí, pero la tecla nació dentro de él. */
const vieneDeDialogo = (e: KeyboardEvent) =>
  e.target instanceof Element && e.target.closest('[role="alertdialog"]') != null;

const SIN_TOTAL_DE_TERMINAL = 'No se pudo confirmar el total. No se cobró: vuelve a intentarlo.';

/** Lo que cobra (o cobró) la terminal en este cobro: la parte de tarjeta del mixto o el total con tarjeta. */
function montoDeTerminal(intent: IntentoCobro): number {
  return intent.sale.tender === 'MIXED'
    ? (intent.sale.cardAmount ?? 0)
    : intent.sale.tender === 'CARD'
      ? intent.sale.expectedTotal
      : 0;
}

/** Falló el apartado de lugares (antes de mandar el cobro): no es la respuesta del cobro y la clave no cambia. */
class ErrorDeApartado extends Error {
  constructor(
    public causa: unknown,
    public aviso = 'No se pudieron apartar los lugares'
  ) {
    super(causa instanceof Error ? causa.message : aviso);
    this.name = 'ErrorDeApartado';
  }
}

/** Un 200 del cobro con la orden sin completar: se trata por el mismo camino que su 409. */
class CobroSinCompletar extends Error {
  constructor(
    public conflict: CheckoutConflict,
    /** La orden ya se devolvió: la terminal deja de contar como cobrada. */
    public devuelta = false
  ) {
    super('El cobro no quedó completado');
    this.name = 'CobroSinCompletar';
  }
}

type Offer = OrderableOffer;

type EventRow = FuncionV5 & {
  offers?: Offer[];
  buyerTypes?: PosBuyerType[];
};

/**
 * Etapas del cobro. Una venta de 2 generales en efectivo pasa por
 * EVENT → TICKETS → TENDER → DONE sin tocar el ratón.
 */
type Stage = Etapa;

type PendingAuth = null | 'COMP' | 'DISCOUNT' | 'REVISION';

const QTY_TYPING_WINDOW_MS = 900;
const EVENTS_CACHE_KEY = 'boletera_pos_events';
/** Sin plano y con más secciones que esto, las secciones se agrupan en familias que filtran la lista. */
const FAMILIAS_SIN_PLANO_DESDE = 12;

/** Enter y N de «Nueva venta» no valen si el foco está en un campo o botón (p. ej. el correo del comprador). */
function onInteractive(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('input, textarea, select, button, a, form, [contenteditable="true"]'))
  );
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
  /** Mixto en el sistema único: a cuál de sus dos cifras van el teclado de la pantalla y los números sueltos. */
  const [mixtoEn, setMixtoEn] = useState<'parte' | 'recibido'>('parte');
  const [mapData, setMapData] = useState<PosMapData | null>(null);
  const [pickSeats, setPickSeats] = useState(false);
  // Butacas que apartó «Mejor disponible»: se ven marcadas en el plano y se dice fila y asiento.
  const [asignadas, setAsignadas] = useState<string[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [holdIds, setHoldIds] = useState<string[]>([]);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [ttlLeft, setTtlLeft] = useState(0);
  // Hasta cuándo deja alargarse el apartado (lo dice el servidor), y si es un API que todavía no sabe renovar.
  const [tope, setTope] = useState<{ de: string; hasta: number | null } | null>(null);
  const [sinRenovar, setSinRenovar] = useState(false);
  const [renovando, setRenovando] = useState(false);
  const renovandoRef = useRef(false);
  const intentoRenovarRef = useRef(0);
  /** La última vez que la cajera tocó, tecleó o cambió algo: solo entonces se alarga solo el apartado. */
  const actividadRef = useRef(0);
  /** El apartado venció en el servidor: se dice hasta que haya lugares apartados otra vez. */
  const [lugarPerdido, setLugarPerdido] = useState(false);
  const recuperarRef = useRef<SaleDraft | null>(null);
  const recuperandoRef = useRef(false);
  // Nada se guarda antes de leer el borrador anterior: al abrir con la función en la liga se pisaba.
  const borradorLeidoRef = useRef(false);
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
  const [cotizado, setCotizado] = useState<{
    subtotal: number;
    fees: number;
    taxes: number;
    discount: number;
    total: number;
    methodTotals?: Partial<Record<'CASH' | 'CARD', string>>;
    /** Con qué forma de pago se pidió. */
    forma: PayMethod;
    /** Apartados que se ensayaron. Sin esto el total es una cotización suelta: no abre la terminal. */
    apartado?: string;
    /** Butacas ensayadas y venta (`claveDeVenta`) a la que pertenece la cifra. */
    butacas?: string;
    venta?: string;
  } | null>(null);
  // El total de efectivo no sirve para tarjeta ni para mixto: al cambiar de forma se vuelve a pedir.
  const quote = SISTEMA ? totalVigente(cotizado, method) : cotizado;
  const [chargedLine, setChargedLine] = useState<string | null>(null);
  const preparandoRef = useRef(false);
  // Clave del apartado hecho al confirmar la cifra: si la respuesta se pierde, el siguiente toque recibe el mismo.
  /** El apartado que se pidió y no contestó: con la misma llave el servidor devuelve el mismo. */
  const apartadoSinRespuestaRef = useRef<{
    sessionId: string;
    eventId: string;
    offerId: string;
    quantity?: number;
    seatIds?: string[];
    idempotencyKey: string;
  } | null>(null);
  const [releaseAsk, setReleaseAsk] = useState(false);
  /** Cambio del último cobro: se queda a la vista hasta la siguiente venta. */
  const [lastChange, setLastChange] = useState<number | null>(null);
  // La venta que se guardó sin red: en pantalla hasta que el cajero la confirme.
  const [sinRedGuardada, setSinRedGuardada] = useState<VentaSinRed | null>(null);
  /** «2 boletos · $2.00»: la última venta del turno, al pie del cobro (maqueta). */
  const [ultimaVenta, setUltimaVenta] = useState<string | null>(null);
  /** Familia de zonas elegida en los chips de la sala (vacío = todas): el plano se acerca a ella. */
  const [focusFamily, setFocusFamily] = useState('');
  /** Sube cada vez que se elige (o se suelta) una zona, para que el plano vuelva a encuadrar. */
  const [focusKey, setFocusKey] = useState(0);
  /** Comprador de la última venta: sirve para entregar por correo/WhatsApp sin teclearlo otra vez. */
  const [lastBuyer, setLastBuyer] = useState<{ email?: string; phone?: string } | undefined>();
  /** Sin turno abierto (p. ej. tras cerrar el corte): no se vende hasta abrir uno con su fondo. */
  const [noShift, setNoShift] = useState(false);
  /**
   * 409 `ORDER_TOTAL_CHANGED`: el total real subió. Mientras esté puesto, el diálogo «El total cambió» tapa la venta y no
   * se puede cobrar otra vez ni cambiarla; lleva el cobro armado para reenviarlo con LA MISMA clave si se confirma.
   */
  const [totalAsk, setTotalAsk] = useState<{
    prompt: TotalChangedPrompt;
    conflict: TotalChangedConflict;
    intent: IntentoCobro;
  } | null>(null);
  /** 409 `ORDER_FAILED`: la venta no se completó y sigue armada; se queda a la vista hasta el siguiente cobro. */
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  /** Hay un cobro sin cerrar (sin respuesta o con la terminal ya cobrada): se ofrece revisarlo con supervisor. */
  const [hayCobroSinCerrar, setHayCobroSinCerrar] = useState(false);

  const holdRef = useRef<string[]>([]);
  // Un apartado que venció no se renueva solo: la venta vuelve a solo sugerir (24-12).
  const vencioRef = useRef(false);
  /**
   * Lo que la terminal ya cobró en una venta fallida que sigue armada: el siguiente cobro solo la registra, sin pedir ni
   * simular la terminal otra vez. Vale solo para esa misma venta (forma de pago y cantidad).
   */
  /** El intento de cobro de la venta armada (`lib/sale-attempt`): su clave y si la terminal ya cobró. */
  const intentoRef = useRef<IntentoDeVenta | null>(null);
  /** Candado contra el doble toque: el estado `loading` tarda un pintado; esto no. */
  const enCursoRef = useRef(false);
  /** El paso «Confirma el cobro» está abierto: «Cobrar» nunca cobra solo. */
  const [confirmando, setConfirmando] = useState(false);
  // Al cerrar la confirmación, el segundo toque de un doble toque caía en lo que había debajo (p. ej. «Cortesía»).
  const [escudo, setEscudo] = useState(false);
  /** «Cobrar» está apartando lo sugerido antes de abrir la confirmación: otro toque no aparta dos veces. */
  const apartandoRef = useRef(false);
  // Sistema único: la venta congelada mientras la terminal o el registro no contestan (`lib/cobro-terminal.ts`).
  const [congelada, setCongelada] = useState<VentaCongelada | null>(null);
  const congeladaRef = useRef<VentaCongelada | null>(null);
  congeladaRef.current = congelada;
  /** Lo que la pantalla Cobrar tiene a la vista, para enseñarlo igual con la venta ya congelada. */
  const vistaRef = useRef<VistaDeCobro | null>(null);
  const [cambioDeTotal, setCambioDeTotal] = useState<{ antes: number; ahora: number } | null>(null);
  const [noPaso, setNoPaso] = useState(false);
  const [confirmandoTotal, setConfirmandoTotal] = useState(false);
  /** Sistema único: mientras se confirma, se cobra o espera la terminal, ningún toque ni tecla cambia la venta. */
  const ocupada = () =>
    SISTEMA && (apartandoRef.current || enCursoRef.current || congeladaRef.current != null);
  /**
   * Fija el intento y lo guarda en el aparato: un cobro sin respuesta o con la terminal ya cobrada sobrevive a recargar
   * la página o a salir de la venta (si no, el borrador rearmaría la misma venta con otra clave: venta doble).
   */
  const fijarIntento = useCallback((i: IntentoDeVenta | null) => {
    const antes = intentoRef.current;
    intentoRef.current = i;
    setHayCobroSinCerrar(intentoComprometido(i));
    if (i && (intentoComprometido(i) || i.confirmado)) guardarIntentoEnAparato(i);
    // Solo se borra el intento guardado si es el de esta pantalla (otra pestaña puede tener el suyo).
    else borrarIntentoDelAparato(i?.clientSaleId ?? antes?.clientSaleId ?? null);
  }, []);
  useEffect(() => {
    const guardado = leerIntentoDelAparato();
    if (guardado && !intentoRef.current) {
      intentoRef.current = guardado;
      setHayCobroSinCerrar(intentoComprometido(guardado));
    }
    // Un cobro comprometido no se abandona cerrando la pestaña sin aviso.
    const warn = (e: BeforeUnloadEvent) => {
      if (!intentoComprometido(intentoRef.current)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  /** El cobro con el total nuevo que el diálogo «El total cambió» le deja a `sell` al confirmar. */
  const resendRef = useRef<IntentoCobro | null>(null);
  /**
   * Cancelación del cobro con tarjeta. Antes Esc sólo apagaba el aviso y
   * `loading`, pero la promesa seguía y la venta SE COBRABA igual (y con
   * `loading` en false se podía cobrar otra vez encima).
   */
  const cardCancelRef = useRef<'idle' | 'waiting' | 'sent' | 'cancelled'>('idle');
  // Apartado que la caja hizo sola al cobrar (zona por cantidad): si la venta cambia, se cambia sin avisos.
  const apartadoAlCobrarRef = useRef('');
  const qtyBuffer = useRef({ value: '', at: 0 });
  const filterRef = useRef<HTMLInputElement>(null);
  const chargeRef = useRef<HTMLButtonElement>(null);
  /** Función cuyo plano ya abrió «Elegir en plano» por omisión (para no pisar lo que el cajero cambie después). */
  const pickedAutoFor = useRef('');

  const showToast = useCallback((msg: string, ms = 4000) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), ms);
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
      // Las ventas sin red que el servidor no aceptó traen su consejo: es largo y el cajero debe alcanzar a leerlo.
      if (detail?.message) showToast(detail.message, 12000);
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

  // Con plano, la venta abre en «Mejor disponible» con el recinto entero (maqueta): cantidad, zona y Cobrar; tocar
  // una butaca pasa a elegir en el plano. M cambia entre los dos.
  useEffect(() => {
    if (!hasMap || !eventId || pickedAutoFor.current === eventId) return;
    pickedAutoFor.current = eventId;
    setPickSeats(false);
  }, [hasMap, eventId]);

  // Etiqueta real de cada asiento del plano («F-11» → fila F, asiento 11) para decirlo en palabras de ventanilla.
  const seatInfo = useMemo(() => {
    const info = new Map<string, { id: string; label?: string; row?: string }>();
    for (const sec of mapData?.sections ?? []) {
      for (const seat of sec.seats ?? []) info.set(seat.id, seat);
    }
    return info;
  }, [mapData]);
  const seatResumen = useMemo(
    () => resumirSeleccion(selectedSeats.map((id) => seatInfo.get(id) ?? { id })),
    [selectedSeats, seatInfo]
  );

  // --- holds --------------------------------------------------------------
  useEffect(() => {
    holdRef.current = holdIds;
  }, [holdIds]);

  // Devuelve lugares de la venta. Si el servidor no pudo, se dice por qué y los lugares siguen en la venta.
  const devolverLugares = useCallback(
    async (ids: string[], alFallar?: string) => {
      try {
        await releasePosHolds(ids);
        return true;
      } catch (err) {
        const razon = friendlyError(err, 'No se pudo quitar el lugar.');
        showToast(alFallar ?? `${razon} Sigue apartado en esta venta.`, 7000);
        return false;
      }
    },
    [showToast]
  );

  useEffect(
    () => () => {
      // Con la tarjeta por contestar, los lugares no se sueltan al salir: la venta sigue en el aparato.
      if (SISTEMA && congeladaRef.current) return;
      if (!holdRef.current.length) return;
      soltarAlSalir(holdRef.current);
      const borrador = getSaleDraft();
      if (borrador) saveSaleDraft({ ...borrador, holdIds: undefined, holdExpiresAt: undefined });
    },
    []
  );

  useEffect(() => {
    const quedaron = tomarSinSoltar();
    if (quedaron.length) {
      void devolverLugares(
        quedaron,
        'Al salir de la venta no se pudieron quitar los lugares: siguen apartados hasta que venzan.'
      );
    }
  }, [devolverLugares]);

  useEffect(() => {
    if (!holdExpiresAt) {
      setTtlLeft(0);
      return undefined;
    }
    const tick = () => {
      const left = Math.max(0, Math.floor((holdExpiresAt - Date.now()) / 1000));
      setTtlLeft(left);
      // Con el cobro en camino no se suelta nada de la pantalla: manda la respuesta del cobro.
      if (left === 0 && !enCursoRef.current && !(SISTEMA && congeladaRef.current)) {
        vencioRef.current = true;
        // Lo que se iba a confirmar ya no está apartado.
        setConfirmando(false);
        setHoldIds([]);
        setHoldExpiresAt(null);
        showToast('La reserva expiró — vuelve a apartar los lugares');
        // El aviso flotante se va solo: el de la pantalla se queda hasta volver a apartar.
        if (SISTEMA) setLugarPerdido(true);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [holdExpiresAt, showToast]);

  // Un soltado a la vez: quien llegue mientras tanto espera la misma respuesta.
  const soltandoRef = useRef<Promise<boolean> | null>(null);
  const unSoltado = useCallback((pedido: () => Promise<boolean>) => {
    soltandoRef.current ??= pedido().finally(() => {
      soltandoRef.current = null;
    });
    return soltandoRef.current;
  }, []);

  const releaseHolds = useCallback(
    (alFallar?: string) => {
      const ids = holdRef.current;
      if (!ids.length) return Promise.resolve(true);
      // Sin red, el apartado que la caja hizo sola al cobrar no puede frenar la venta: se olvida y vence solo.
      if (SISTEMA && !navigator.onLine && apartadoAlCobrarRef.current === ids.join()) {
        holdRef.current = [];
        setHoldIds([]);
        setHoldExpiresAt(null);
        return Promise.resolve(true);
      }
      return unSoltado(async () => {
        if (!(await devolverLugares(ids, alFallar))) return false;
        // Solo se limpia lo devuelto: mientras llegaba la respuesta pudo apartarse otra cosa.
        if (holdRef.current === ids) {
          holdRef.current = [];
          setHoldIds([]);
          setHoldExpiresAt(null);
        }
        return true;
      });
    },
    [devolverLugares, unSoltado]
  );

  /** Un cambio de la venta que deja lugares fuera: primero se devuelven; si no se puede, la venta queda como estaba. */
  const alQuitar = useCallback(
    (cambio: () => void) => {
      // Mientras se aparta o se suelta, otro toque cambiaría la venta a espaldas de lo apartado.
      if (apartandoRef.current || soltandoRef.current || ocupada()) return;
      if (!holdRef.current.length) cambio();
      else void releaseHolds().then((ok) => (ok ? cambio() : undefined));
    },
    [releaseHolds]
  );

  // «Cualquier zona» (maqueta): la mejor zona con lugar; al escoger una en la lista se queda esa.
  const [zonaLibre, setZonaLibre] = useState(true);
  const previaTurno = useRef(0);
  // «Mejor disponible» sin apartar al abrir (24-12): con varias cajas abiertas sin vender, apartar solo dejaba los mejores
  // lugares fuera de la tienda en línea. Al abrir la función la caja solo SUGIERE y marca; se aparta con la primera
  // acción del cajero (cantidad, zona, forma de pago, tocar una butaca o Cobrar).
  const [sugeridas, setSugeridas] = useState<string[]>([]);
  const [mejorActivo, setMejorActivo] = useState(false);
  const [avisoLugares, setAvisoLugares] = useState<string | null>(null);
  const qtyBase = useRef<number | null>(null);
  /** La cajera cambió la cantidad: eso ya es apartar, aunque el «+» llegara antes de que cargaran las funciones. */
  const cambiarCantidad = useCallback((siguiente: (q: number) => number) => {
    if (ocupada()) return;
    setQty((q) => {
      qtyBase.current ??= q;
      return siguiente(q);
    });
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

  // Las butacas que la pantalla dice vender (vacío en admisión general) y la venta elegida.
  const butacasDeVenta = useMemo(
    () =>
      seatMode ? selectedSeats : hasMap && holdIds.length === asignadas.length ? asignadas : [],
    [seatMode, selectedSeats, hasMap, holdIds, asignadas]
  );
  const venta = claveDeVenta({
    eventId,
    offerId: offer?.id ?? '',
    forma: method,
    cantidad: ticketCount,
    butacas: seatMode ? selectedSeats : [],
    tipos: buyerTypeLines,
    codigo: discountUnlocked ? promoCode : '',
  });
  const ventaRef = useRef(venta);
  ventaRef.current = venta;

  const due = !inSale || method === 'COMP' ? 0 : round2(quote?.total ?? estimate);
  const cash = computeCash(due, cashReceived);
  const mixed = useMemo(() => splitMixedPayment(due, cashPart), [due, cashPart]);
  const mixedCash = useMemo(
    () => mixedCashState(mixed.cashPart, cashReceived),
    [mixed.cashPart, cashReceived]
  );
  const quickCash = useMemo(() => quickCashOptions(due), [due]);

  const paraEnsayar = useMemo(
    () => (SISTEMA ? { holdIds, venta, butacas: butacasDeVenta } : SIN_ENSAYO),
    [holdIds, venta, butacasDeVenta]
  );

  useEffect(() => {
    const { holdIds, venta, butacas: butacasDeVenta } = paraEnsayar;
    if (!inSale || !eventId || !offer || ticketCount < 1 || method === 'COMP') {
      setCotizado(null);
      return undefined;
    }
    // El sistema único no enseña un total viejo: mientras llega el nuevo dice «Calculando…».
    if (SISTEMA) setCotizado((antes) => cifraQueManda(antes, null, holdIds.join(), venta));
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
      const cotizar = () =>
        buyerTypeLines.length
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
      // Con los lugares ya apartados se pregunta el ensayo: la cotización guardada del apartado es el tope y la
      // orden cobra exactamente eso. Sin apartado, sin ruta (API anterior) o sin red, la cotización de siempre.
      const request: Promise<Record<string, unknown>> =
        SISTEMA && holdIds.length === ticketCount
          ? ensayarCobro(
              {
                eventId,
                offerId: offer.id,
                holdIds,
                quantity: ticketCount,
                ...(butacasDeVenta.length ? { seatIds: butacasDeVenta } : {}),
                ...pagoDelEnsayo(method),
                ...(discountUnlocked && promoCode ? { discountCode: promoCode } : {}),
                buyerTypes: buyerTypeLines,
              },
              { reauth: false }
            )
              // Un ensayo que el servidor rechaza no se cambia por una cotización suelta.
              .catch((e: unknown) => {
                if (e instanceof EnsayoSinRespuesta) return null;
                throw e;
              })
              .then((r) =>
                r
                  ? { ...r, apartado: holdIds.join(), butacas: claveDeButacas(butacasDeVenta) }
                  : cotizar()
              )
          : cotizar();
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
            setCotizado(
              SISTEMA ? (antes) => cifraQueManda(antes, null, holdIds.join(), venta) : null
            );
            return;
          }
          const nueva: NonNullable<typeof cotizado> = {
            forma: method,
            venta,
            ...(typeof raw.apartado === 'string'
              ? { apartado: raw.apartado, butacas: String(raw.butacas ?? '') }
              : {}),
            subtotal: num('subtotal'),
            fees: num('fees'),
            taxes: num('taxes'),
            discount: num('discount'),
            total,
            // Precios por forma de pago: el total de cada una, del servidor y sin recalcular.
            ...(raw.methodTotals
              ? { methodTotals: raw.methodTotals as Partial<Record<'CASH' | 'CARD', string>> }
              : {}),
          };
          setCotizado(
            SISTEMA ? (antes) => cifraQueManda(antes, nueva, holdIds.join(), venta) : nueva
          );
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setCotizado(
            SISTEMA ? (antes) => cifraQueManda(antes, null, holdIds.join(), venta) : null
          );
          // 400 del servidor = la combinación de tipos no vale; se le explica al cajero.
          const status = (err as { status?: number } | null)?.status;
          if (buyerTypeLines.length && status === 400 && err instanceof Error) {
            setTypeError(err.message);
          } else if (SISTEMA && (status === 400 || status === 409)) {
            showToast(friendlyError(err, SIN_TOTAL_DE_TERMINAL), 8000);
          }
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [
    inSale,
    eventId,
    offer,
    ticketCount,
    method,
    discountUnlocked,
    promoCode,
    buyerTypeLines,
    paraEnsayar,
    showToast,
  ]);

  // Sistema único: el aviso de «cambió» o «no pasó» habla de la venta de antes si la venta cambia.
  useEffect(() => {
    if (!SISTEMA) return;
    setCambioDeTotal(null);
    setNoPaso(false);
  }, [eventId, offer?.id, method, ticketCount, selectedSeats]);

  const [cotizacionLenta, setCotizacionLenta] = useState(false);
  const cotizando =
    SISTEMA &&
    inSale &&
    method !== 'COMP' &&
    ticketCount > 0 &&
    !quote &&
    !offline &&
    !cotizacionLenta;
  // Si la cotización no llega en 4 s, se muestra el estimado como hoy y el servidor manda al cobrar.
  useEffect(() => {
    if (!SISTEMA) return undefined;
    setCotizacionLenta(false);
    const id = setTimeout(() => setCotizacionLenta(true), 4000);
    return () => clearTimeout(id);
  }, [inSale, eventId, offer?.id, ticketCount, method]);

  // --- borrador -----------------------------------------------------------
  useEffect(() => {
    // Tras cobrar, `reset()` vuelve a EVENT pero conserva evento y zona: sin
    // este corte se guardaba un borrador vacío y cada recarga anunciaba «Venta
    // recuperada» sin venta alguna.
    if (stage === 'DONE' || stage === 'EVENT' || !eventId || !offerId) return;
    // Mientras se pregunta por lo apartado antes de recargar, no se pisa lo que se tiene que recuperar.
    if (!borradorLeidoRef.current || recuperandoRef.current) return;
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
      ...(holdIds.length && holdExpiresAt
        ? {
            holdIds,
            holdExpiresAt,
            asignadas,
            pickSeats,
            ...borradorDeLaCaja(apartadoAlCobrarRef.current, holdIds),
          }
        : {}),
    });
  }, [
    stage,
    eventId,
    offerId,
    qty,
    selectedSeats,
    method,
    cashReceived,
    cashPart,
    event?.title,
    holdIds,
    holdExpiresAt,
    asignadas,
    pickSeats,
  ]);

  // Recupera una venta a medias tras un recargue accidental de la PWA.
  useEffect(() => {
    borradorLeidoRef.current = true;
    const draft = getSaleDraft();
    if (!draft) return;
    // Con la función en la liga solo se retoma lo de esa función que tenía lugares apartados.
    if (urlEventId && (draft.eventId !== urlEventId || !draft.holdIds?.length)) return;
    setEventId(draft.eventId);
    setOfferId(draft.offerId);
    setQty(draft.qty);
    setSelectedSeats(draft.seatIds ?? []);
    setMethod(draft.method);
    setCashReceived(draft.cashReceived ?? '');
    setCashPart(draft.cashPart ?? '');
    setStage(draft.stage === 'DONE' ? 'TICKETS' : (draft.stage as Stage));
    if (draft.holdIds?.length) {
      // La zona y el modo son los que el cajero tenía: cambiarlos solos soltaría lo apartado.
      recuperandoRef.current = true;
      recuperarRef.current = draft;
      pickedAutoFor.current = draft.eventId;
      setPickSeats(Boolean(draft.pickSeats));
      setZonaLibre(false);
    }
    showToast('Venta recuperada del borrador local');
  }, [urlEventId, showToast]);

  // --- navegación entre etapas -------------------------------------------
  const goTickets = useCallback(() => {
    setStage('TICKETS');
    qtyBuffer.current = { value: '', at: 0 };
  }, []);

  const selectEvent = useCallback(
    (row: EventRow) => {
      alQuitar(() => {
        setLastChange(null);
        setChargedLine(null);
        setEventId(row.id);
        setFocusFamily('');
        setFocusKey((k) => k + 1);
        const list = sellableOffersSorted(row.offers);
        setOfferId(list[0]?.id ?? '');
        setSelectedSeats([]);
        // Con una sola zona no hay nada que elegir: un paso menos por venta.
        if (list.length > 1) setStage('ZONE');
        else goTickets();
      });
    },
    [goTickets, alQuitar]
  );

  const selectOffer = useCallback(
    (id: string) => {
      alQuitar(() => {
        setOfferId(id);
        setSelectedSeats([]);
        goTickets();
      });
    },
    [goTickets, alQuitar]
  );

  const familias = useMemo(() => armarFamilias(offers), [offers]);
  const familiaDeOferta = useCallback(
    (id: string) => familias.find((f) => f.ofertas.some((o) => o.id === id))?.key ?? '',
    [familias]
  );

  /** Chip de zona del plano: el plano se acerca a esa zona y la venta pasa a su primera sección con lugar. */
  const pickFamily = useCallback(
    (f: Familia) => {
      const mismo = focusFamily === f.key;
      setFocusFamily(mismo ? '' : f.key);
      setFocusKey((k) => k + 1);
      if (mismo) return;
      if (f.ofertas.some((o) => o.id === offerId)) {
        if (stage === 'ZONE') goTickets();
        return;
      }
      const first = f.ofertas.find((o) => o.remainingQuantity !== 0 && o.isAvailable !== false);
      selectOffer((first ?? f.ofertas[0]!).id);
    },
    [focusFamily, offerId, stage, goTickets, selectOffer]
  );

  const back = useCallback(() => {
    if (ocupada()) return;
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

  /** Sin plano: las secciones como tarjetas; con familias, las de la familia elegida. */
  const sinPlanoFamilias =
    !hasMap && offers.length > FAMILIAS_SIN_PLANO_DESDE && familias.length > 1;
  const seccionesVisibles = useMemo(
    () =>
      sinPlanoFamilias && focusFamily
        ? (familias.find((f) => f.key === focusFamily)?.ofertas ?? offers)
        : offers,
    [sinPlanoFamilias, focusFamily, familias, offers]
  );
  const chipFamilias = hasMap ? familias : sinPlanoFamilias ? familias : [];

  /** Número 1–9 de la etapa «zona»: elige el chip (con plano) o la tarjeta de sección (sin plano). */
  const elegirZona = useCallback(
    (i: number) => {
      if (hasMap) {
        const f = familias[i];
        if (f) pickFamily(f);
        return;
      }
      const o = seccionesVisibles[i];
      if (o && o.remainingQuantity !== 0 && o.isAvailable !== false) selectOffer(o.id);
    },
    [hasMap, familias, pickFamily, seccionesVisibles, selectOffer]
  );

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
      // La venta terminó: sus apartados no pasan a la siguiente.
      holdRef.current = [];
      setHoldIds([]);
      setHoldExpiresAt(null);
      setLugarPerdido(false);
      setMethod(compMode ? 'COMP' : 'CASH');
      setCotizado(null);
      setRetryNotice(null);
      // Un intento comprometido (sin respuesta o con la terminal cobrada) no se tira al limpiar la pantalla: la siguiente
      // venta lo encuentra (se repite, se bloquea o lo cobrado va a devoluciones). Los caminos que cierran la venta lo
      // dejan en null antes.
      if (!intentoComprometido(intentoRef.current)) fijarIntento(null);
      resendRef.current = null;
      if (line) setChargedLine(line);
      qtyBuffer.current = { value: '', at: 0 };
      queueMicrotask(() => filterRef.current?.focus());
    },
    [compMode, fijarIntento]
  );

  /**
   * La venta murió (por devolver, o cancelada con la terminal ya cobrada): nada de «vendido», recibo ni boletos. Se limpia
   * la venta armada, el comprador y los apartados que ya no sirven; la pantalla «Devuelve $X al cliente» se encarga del resto.
   */
  const dropSale = useCallback(() => {
    setTotalAsk(null);
    // La venta ya murió: sus lugares no pasan a la siguiente, aunque no se hayan podido devolver.
    const muertos = holdRef.current;
    holdRef.current = [];
    setHoldIds([]);
    setHoldExpiresAt(null);
    if (muertos.length) {
      void devolverLugares(
        muertos,
        'No se liberaron los lugares de la venta anulada; se liberan solos al vencer.'
      );
    }
    setBuyerName('');
    setBuyerEmail('');
    setBuyerPhone('');
    setBuyerOpen(false);
    setLastChange(null);
    setChargedLine(null);
    reset();
  }, [devolverLugares, reset]);

  /**
   * Revisión con supervisor (24-12-2026): un cobro sin cerrar que ya no se puede repetir (la zona se agotó, se perdió el
   * borrador, cambió el turno) se busca en el servidor por su clave con el PIN del gerente. Si la venta quedó, no se
   * cobra otra vez; si sigue en proceso, la caja sigue bloqueada; si no hay venta vigente, se libera y lo cobrado (la
   * terminal y el efectivo enviado) pasa a «Devuelve $X al cliente». El servidor registra quién lo revisó.
   */
  const revisarConSupervisor = useCallback(
    async (pin: string) => {
      setPendingAuth(null);
      const intento = intentoRef.current;
      if (!intento || !intentoComprometido(intento)) {
        setRetryNotice(null);
        setHayCobroSinCerrar(false);
        return;
      }
      if (enCursoRef.current) return;
      enCursoRef.current = true;
      try {
        // Solo hace falta la terminal: la revisión vale aunque el turno ya se haya cerrado.
        const terminalId = getTerminalId();
        if (!terminalId) {
          showToast('Esta caja no tiene terminal. Entra de nuevo para revisar la venta.');
          return;
        }
        const devolver = montosPorDevolver(intento);
        const turno = SISTEMA ? (intento.enviado?.sessionId ?? getSessionId() ?? '') : '';
        const r = await reviewSale({
          terminalId,
          clientSaleId: intento.clientSaleId,
          managerPin: pin,
          cashToRefund: devolver.cash,
          cardToRefund: devolver.card,
          ...(SISTEMA ? { sessionId: turno, registraDevoluciones: true } : {}),
        });
        // Otra pantalla pudo cambiar el intento mientras tanto: solo se resuelve el que se revisó.
        if (intentoRef.current?.clientSaleId !== intento.clientSaleId) return;
        const d = desenlaceDeRevision(intento, r);
        if (d.kind === 'EN_PROCESO') {
          setRetryNotice(
            `La venta${d.publicId ? ` ${d.publicId}` : ''} sigue en proceso${SISTEMA ? '' : ' en el servidor'}. No se libera para no venderla dos veces: vuelve a revisarla en unos minutos (pasados 10 minutos ${SISTEMA ? 'se cierra' : 'el servidor la cierra'} al revisarla).`
          );
          return;
        }
        if (d.kind === 'VENDIDA') {
          fijarIntento(null);
          reset(`Venta ${d.publicId ?? ''} confirmada por supervisor`.replace('  ', ' '));
          showToast(
            `La venta sí quedó${d.publicId ? ` (${d.publicId})` : ''}. No se cobró otra vez; búscala para reimprimir.`
          );
          return;
        }
        const total = round2(d.devolver.cash + d.devolver.card);
        if (total > 0) {
          const devolucion: PendingRefund = {
            id: intento.clientSaleId,
            publicId: null,
            amount: total,
            cash: d.devolver.cash,
            card: d.devolver.card,
            currency: 'MXN',
            origin: 'SERVER',
            createdAt: new Date().toISOString(),
          };
          if (SISTEMA) {
            pedirDevolucion(devolucion, {
              evento: 'Venta revisada con gerente',
              lugares: 'Venta sin registrar',
              boletos: 0,
              cobro: {
                clientSaleId: intento.clientSaleId,
                eventId: '',
                offerId: '',
                terminalId,
                sessionId: turno,
                cashierId: getCashierId(),
              },
            });
          } else addRefund(devolucion);
        }
        fijarIntento(null);
        dropSale();
        showToast(
          total > 0
            ? `La venta no quedó. Caja liberada; devuelve ${money(total)} al cliente.`
            : 'La venta no quedó y no había cobro. Caja liberada.'
        );
      } catch (err) {
        showToast(friendlyError(err, 'No se pudo revisar la venta'));
      } finally {
        enCursoRef.current = false;
      }
    },
    [dropSale, fijarIntento, reset, showToast]
  );

  /**
   * Cobra la venta armada. `resendRef` solo lo llena el diálogo «El total cambió» tras confirmar el total nuevo: el mismo
   * cobro (misma `clientSaleId`, la orden no se creó) con el total nuevo, sin volver a pedir la terminal.
   * Regla de dinero (`lib/sale-attempt`): la misma venta armada lleva SIEMPRE la misma `clientSaleId` mientras el servidor no
   * diga que la orden no existe (fallida o rechazada). Un error incierto (red, tiempo agotado, 5xx) repite con la misma clave:
   * el servidor devuelve la venta que ya hizo y no vende ni cobra dos veces. Si cambia la venta (zona, lugares, cantidad,
   * forma de pago o total), es otra venta y lleva clave nueva.
   */
  const sell = useCallback(async () => {
    const guardado = resendRef.current;
    // Con «El total cambió» abierto solo se cobra desde el propio diálogo: nada de cobrar otra vez encima.
    if (loading || enCursoRef.current || (totalAsk && !guardado)) return;
    resendRef.current = null;
    if (!eventId || !offer) {
      showToast('Selecciona evento y zona');
      return;
    }
    const firma = firmaDeVenta({
      eventId,
      offerId: offer.id,
      quantity: seatMode ? undefined : qty,
      seatIds: seatMode ? selectedSeats : undefined,
      method,
      buyerTypes: buyerTypeLines,
      discountCode: discountUnlocked && promoCode ? promoCode : undefined,
    });
    // El reenvío del diálogo solo vale para ESTA venta y ESTA clave: nunca se manda con datos de otra pantalla.
    const vivo = intentoRef.current;
    const retry =
      guardado && vivo && vivo.firma === firma && guardado.clientSaleId === vivo.clientSaleId
        ? guardado
        : null;
    const nuevaClave = () => crypto.randomUUID();
    const arranque = arrancarCobro(vivo, firma, nuevaClave);
    if (arranque.kind === 'BLOQUEADA') {
      // Un cobro anterior no tuvo respuesta: el servidor pudo haberlo registrado. Otra clave sería una venta doble.
      setRetryNotice(
        `El cobro anterior no se confirmó y pudo quedar registrado. Deja la venta como estaba (evento, zona, lugares, cantidad y forma de pago) y toca Cobrar: ${SISTEMA ? 'se verá' : 'el servidor dirá'} en qué quedó, sin cobrar dos veces.`
      );
      showToast('Primero confirma el cobro anterior');
      return;
    }
    if (!retry) {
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
        // Con una parte en $0 ya no es mixto: se pasa a esa forma y su total se vuelve a pedir antes de la terminal.
        const sola =
          SISTEMA && !arranque.intento.terminalCobrada
            ? formaQueQueda(method, cashPart, mixed)
            : null;
        if (sola) {
          setMethod(sola);
          showToast(
            `Con una parte en $0 ya no es mixto: quedó en ${sola === 'CASH' ? 'efectivo' : 'tarjeta'}. Revisa el total y vuelve a cobrar.`,
            8000
          );
          return;
        }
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
    }

    // Lo que el cajero tiene a la vista: con eso se manda `expectedTotal` y se reparte una devolución si hace falta.
    const tender = tenderOf(method);
    const cashNow =
      method === 'MIXED' ? mixedCash : method === 'CASH' ? computeCash(due, cashReceived) : null;
    let intento = arranque.intento;
    if (arranque.devolver > 0) {
      // La venta anterior dejó la tarjeta cobrada y el servidor no la registró: ese dinero se devuelve, no se pierde.
      pedirTarjetaAnterior(arranque.devolver, arranque.claveAnterior, intentoRef.current);
      showToast(
        `La tarjeta ya había cobrado ${money(arranque.devolver)} de la venta anterior: quedó en devoluciones pendientes.`
      );
    }
    fijarIntento(intento);
    const guardadoDelIntento = cobroGuardado(intento);
    const delGuardado = Boolean(retry ?? guardadoDelIntento);
    const intent: IntentoCobro = retry ??
      guardadoDelIntento ?? {
        clientSaleId: intento.clientSaleId,
        sale: {
          tender: tender ?? 'CASH',
          expectedTotal: due,
          ...(tender === 'MIXED' ? { cardAmount: mixed.cardPart } : {}),
          ...(cashNow ? { cashReceived: cashNow.received } : {}),
        },
        paymentParts: method === 'MIXED' ? mixed.parts : undefined,
        cash: cashNow ? { received: cashNow.received, change: cashNow.change } : null,
      };

    // Sin señal no se pasa la tarjeta (sistema único), aunque el toque venga de un diálogo ya abierto.
    if (
      SISTEMA &&
      tarjetaSinSenal({
        forma: method === 'MIXED' ? formaReal(method, intent.paymentParts) : method,
        conRed: navigator.onLine,
        yaCobrada: intento.terminalCobrada,
      })
    ) {
      showToast(AVISO_SIN_RED, 8000);
      return;
    }

    // Con la terminal ya cobrada en este mismo intento, solo se registra: no se vuelve a pedir la tarjeta.
    // Un mixto que quedó sin parte de tarjeta no abre la terminal (sistema único).
    const conTarjeta =
      method === 'CARD' ||
      (method === 'MIXED' && (!SISTEMA || formaReal(method, intent.paymentParts) !== 'CASH'));
    const needsCard = conTarjeta && !intento.terminalCobrada;
    // Sistema único: la terminal solo se abre con la venta confirmada y congelada (`congelarParaTerminal`).
    if (SISTEMA && needsCard) {
      showToast(SIN_TOTAL_DE_TERMINAL, 8000);
      return;
    }

    enCursoRef.current = true;
    setLoading(true);
    setRetryNotice(null);
    if (needsCard) setCardWaiting(true);
    cardCancelRef.current = needsCard ? 'waiting' : 'idle';

    try {
      const { terminalId, sessionId } = requirePosSession();
      const alEmpezar = ventaRef.current;
      let butacas = butacasDeVenta;

      let holds = holdRef.current;
      // Con un envío anterior sin respuesta no se aparta: los lugares pueden estar ocupados por esa misma venta y el
      // apartado diría «ocupado». El cobro va directo con la misma clave y el servidor contesta lo que ya hizo.
      if (seatMode && !holds.length && selectedSeats.length && !intento.sinRespuesta) {
        try {
          const hold = await createPosHold({
            sessionId,
            eventId,
            offerId: offer.id,
            seatIds: selectedSeats,
          });
          holds = hold.holdIds;
          setHoldIds(holds);
          setHoldExpiresAt(venceAqui(hold));
        } catch (e) {
          // El apartado no es la respuesta del cobro: la clave no cambia.
          throw new ErrorDeApartado(e);
        }
      }

      // Antes de pasar la tarjeta: lo apartado es lo que se cobra (el servidor tampoco lo vende si no coincide).
      const deLaVenta = seatMode ? selectedSeats.length : qty;
      const yaEnviado = intento.sinRespuesta || intento.terminalCobrada;
      if (holds.length && holds.length !== deLaVenta && !yaEnviado) {
        if (!SISTEMA || apartadoAlCobrarRef.current !== holds.join()) {
          void releaseHolds();
          showToast(
            'Los lugares apartados no eran los de la venta. No se cobró: revísalos y vuelve a cobrar.',
            7000
          );
          return;
        }
        // Los apartó la propia caja al cobrar y la cantidad cambió: se sueltan y abajo se apartan los de ahora.
        if (!(await releaseHolds())) return;
        holds = [];
      }

      // El total de verdad, ANTES de tocar la terminal: lo apartado, con su cotización y su forma de pago. Si ya no
      // es el de la pantalla, se avisa y no se cobra nada. Se manda como `totalEnsayado` (ni un centavo distinto).
      // Mixto que ya solo lleva tarjeta (bajó el total) se manda como tarjeta: con CASH se cotizaría a precio de efectivo.
      const forma = method === 'COMP' ? 'CASH' : formaReal(method, intent.paymentParts);
      const apiMethod =
        method === 'MIXED' ? (SISTEMA && forma === 'CARD' ? 'CARD' : 'CASH') : method;
      let totalEnsayado = intent.totalEnsayado;
      let ensayo: Ensayo | null = null;
      // Sistema único: se cobra la cifra ensayada. La tarjeta se ensaya al confirmar el total (`congelarParaTerminal`).
      if (SISTEMA && apiMethod !== 'COMP' && !yaEnviado && !delGuardado) {
        if (!seatMode && !holds.length) {
          try {
            const hold = await createPosHold({
              sessionId,
              eventId,
              offerId: offer.id,
              quantity: qty,
              // Si la respuesta se pierde, el siguiente toque recibe el MISMO apartado y no aparta otros.
              idempotencyKey: `caja-${intent.clientSaleId}-${offer.id}-${qty}`,
            });
            holds = hold.holdIds;
            holdRef.current = holds;
            apartadoAlCobrarRef.current = holds.join();
            butacas = hasMap ? (hold.seatIds ?? []) : [];
            if (hasMap) setAsignadas(butacas);
            setHoldIds(holds);
            setHoldExpiresAt(venceAqui(hold));
          } catch (e) {
            // Sin red se sigue como antes (la venta se guarda).
            if (navigator.onLine) throw new ErrorDeApartado(e);
          }
        }
        if (holds.length) {
          try {
            ensayo = await ensayarCobro({
              eventId,
              offerId: offer.id,
              holdIds: holds,
              quantity: deLaVenta,
              ...(butacas.length ? { seatIds: butacas } : {}),
              ...pagoDelEnsayo(forma, intent.paymentParts),
              ...(discountUnlocked && promoCode ? { discountCode: promoCode } : {}),
              buyerTypes: buyerTypeLines,
              buyerEmail: buyerEmail.trim() || undefined,
            });
          } catch (e) {
            // El ensayo no es la respuesta del cobro: la clave no cambia. Sin respuesta, en efectivo se sigue
            // (`expectedTotal` frena una subida y la pantalla avisa si bajó).
            if (!(e instanceof EnsayoSinRespuesta)) {
              throw new ErrorDeApartado(
                e,
                'No se pudo confirmar el total. No se cobró: vuelve a intentarlo.'
              );
            }
          }
        }
        if (ensayo) {
          if (Math.abs(ensayo.total - intent.sale.expectedTotal) > 0.009) {
            setCotizado({
              ...ensayo,
              forma: method,
              apartado: holds.join(),
              butacas: claveDeButacas(butacas),
              venta: alEmpezar,
            });
            showToast(
              `El total es ${money(ensayo.total)}, no ${money(intent.sale.expectedTotal)}. No se cobró: revísalo y vuelve a cobrar.`,
              8000
            );
            return;
          }
          totalEnsayado = ensayo.total;
        }
      }

      // Antes de abrir la terminal el servidor confirma (y alarga) el apartado; sin eso no se cobra. Con un envío anterior
      // sin respuesta no se pregunta: los lugares pueden ser ya de esa venta y el cobro va a decir qué pasó.
      if (needsCard && !intento.sinRespuesta) {
        if (!holds.length && !hasMap) {
          // Admisión general: también se aparta antes de la terminal, no después de cobrar.
          try {
            const hold = await createPosHold({
              sessionId,
              eventId,
              offerId: offer.id,
              quantity: qty,
            });
            holds = hold.holdIds;
            holdRef.current = holds;
            setHoldIds(holds);
            setHoldExpiresAt(venceAqui(hold));
          } catch (e) {
            throw new ErrorDeApartado(e);
          }
        }
        if (!holds.length) {
          showToast('No hay lugares apartados. No se cobró: elígelos y vuelve a cobrar.', 7000);
          return;
        }
        const estado = await renovarPosHold(holds, sessionId, true);
        aplicarApartado(holds, estado, true);
        const aviso = motivoParaNoCobrar(estado);
        if (aviso) {
          showToast(aviso, 7000);
          return;
        }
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
        intento = conTerminalCobrada(intento, montoDeTerminal(intent));
        fijarIntento(intento);
      }

      // Lo que va con esta clave queda anotado: un reintento manda esto y no lo que diga la pantalla.
      intento = conEnviado(intento, {
        ...intent,
        totalEnsayado,
        ...(SISTEMA ? { sessionId } : {}),
      });
      fijarIntento(intento);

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
        clientSaleId: intent.clientSaleId,
        paymentParts: intent.paymentParts,
        cashReceived: intent.cash?.received,
        changeGiven: intent.cash?.change,
        // Lo que el cajero ve en pantalla: si el total real es mayor, el API no cobra y pide confirmarlo (409).
        expectedTotal: method === 'COMP' ? undefined : intent.sale.expectedTotal,
        totalEnsayado,
        buyerTypes: buyerTypeLines,
      });

      // Un 200 no siempre es venta hecha: con la orden sin completar se trata como su 409 (en proceso, por devolver…).
      const sinCompletar = conflictoDeRespuesta(result);
      if (sinCompletar) throw new CobroSinCompletar(sinCompletar, respuestaDevuelta(result));

      fijarIntento(siguienteIntento(intento, 'VENDIDA', nuevaClave));
      setHoldIds([]);
      setHoldExpiresAt(null);
      const realTotal = round2(Number(result.total));
      // Con el total confirmado en el diálogo, el efectivo y el cambio son los del reenvío (la tarjeta no se mueve).
      const finalCash = delGuardado
        ? method === 'MIXED'
          ? mixedCashState(
              intent.paymentParts?.find((p) => p.method === 'CASH')?.amount ?? 0,
              intent.cash?.received ?? 0
            )
          : computeCash(realTotal, intent.cash?.received ?? realTotal)
        : method === 'MIXED'
          ? mixedCashState(splitMixedPayment(realTotal, cashPart).cashPart, cashReceived)
          : computeCash(realTotal, cashReceived);
      const rec = await fetchReceipt(result.orderId, terminalId).catch(() => null);
      if (rec) {
        const enriched: PosReceipt = {
          ...rec,
          ...(method === 'CASH' || method === 'MIXED'
            ? { cashReceived: finalCash.received, changeGiven: finalCash.change }
            : {}),
          ...(intent.paymentParts
            ? { paymentParts: intent.paymentParts, paymentMethod: 'MIXED' }
            : {}),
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
      if (rec) {
        setUltimaVenta(
          `${rec.quantity} ${rec.quantity === 1 ? 'boleto' : 'boletos'} · ${formatTicketAmount(rec.total)}`
        );
      }
      setCashReceived('');
      setCashPart('');
      setQty(1);
      setTypeQty({});
      setSelectedSeats([]);
      setCotizado(null);
      window.dispatchEvent(new Event('bt-shift-refresh'));
      // El cambio ya sale grande y una sola vez en el recibo: no se repite en un aviso.
      if (
        Math.abs(realTotal - intent.sale.expectedTotal) > 0.009 &&
        (method === 'CASH' || method === 'MIXED')
      ) {
        showToast(`El total final fue ${money(realTotal)}. Revisa el cambio.`);
      }
    } catch (err) {
      if (err instanceof ErrorDeApartado) {
        showToast(friendlyError(err.causa, err.aviso));
        return;
      }
      if (err instanceof NoShiftError) {
        setNoShift(true);
        showToast(err.message);
        return;
      }
      // Los tres 409 del cobro: antes de la rama sin red y de cualquier otro error. Los textos son los de `@boletera/shared`.
      const conflict =
        err instanceof CobroSinCompletar
          ? err.conflict
          : err instanceof ApiError
            ? checkoutConflictFrom(err.status, err.body)
            : null;
      if (conflict) {
        if (err instanceof CobroSinCompletar && err.devuelta) intento = sinTerminalCobrada(intento);
        // El total cambió con la terminal ya cobrada: ni se pregunta ni se reintenta.
        const sinBoleto = SISTEMA
          ? cobradoSinBoleto(intento, intent, conflict, new Date().toISOString())
          : null;
        if (sinBoleto) {
          pedirDevolucion(sinBoleto, {
            evento: event ? `${whenLabel(event)} · ${event.title}` : 'Venta',
            lugares: vistaRef.current?.lugares ?? '',
            boletos: ticketCount,
            recibido: intent.cash?.received,
            cambio: intent.cash?.change,
            conocida: false,
            cobro: {
              clientSaleId: intento.clientSaleId,
              eventId,
              offerId: offer.id,
              terminalId: getTerminalId() ?? '',
              sessionId: intent.sessionId ?? getSessionId() ?? '',
              cashierId: getCashierId(),
            },
          });
          fijarIntento(siguienteIntento(intento, 'POR_DEVOLVER', nuevaClave));
          dropSale();
          return;
        }
        const plan = planForConflict(conflict, intent.sale, new Date().toISOString(), money);
        const desenlace: Desenlace =
          plan.type === 'ASK_TOTAL'
            ? 'TOTAL_CAMBIO'
            : plan.type === 'SHOW_REFUND'
              ? 'POR_DEVOLVER'
              : plan.type === 'IN_PROGRESS'
                ? 'EN_PROCESO'
                : 'FALLIDA';
        if (
          desenlace === 'FALLIDA' &&
          plan.type !== 'ASK_TOTAL' &&
          'terminalAlreadyCharged' in plan &&
          plan.terminalAlreadyCharged &&
          !(err instanceof CobroSinCompletar && err.devuelta)
        ) {
          intento = conTerminalCobrada(intento, montoDeTerminal(intent));
        }
        fijarIntento(siguienteIntento(intento, desenlace, nuevaClave));
        if (plan.type === 'ASK_TOTAL') {
          // El servidor no cobró ni creó la orden. Se confirma el total nuevo (o se cancela y, si la terminal ya cobró, se devuelve).
          setTotalAsk({ prompt: plan.prompt, conflict: plan.conflict, intent });
        } else if (plan.type === 'SHOW_REFUND') {
          // El dinero entró y los boletos no salieron: pantalla «Devuelve $X al cliente». Sin recibo, sin boletos, sin «vendido».
          if (SISTEMA) {
            pedirDevolucion(plan.refund, {
              evento: event ? `${whenLabel(event)} · ${event.title}` : 'Venta',
              lugares: vistaRef.current?.lugares ?? '',
              boletos: ticketCount,
              recibido: intent.cash?.received,
              cambio: intent.cash?.change,
              cobro: {
                clientSaleId: intent.clientSaleId,
                eventId,
                offerId: offer.id,
                terminalId: getTerminalId() ?? '',
                sessionId: getSessionId() ?? '',
                cashierId: getCashierId(),
              },
            });
          } else addRefund(plan.refund);
          dropSale();
        } else if (plan.type === 'IN_PROGRESS') {
          // ORDER_PENDING: la venta sigue en proceso en el servidor. No se cobra otra vez ni se sueltan los lugares: el
          // siguiente toque a Cobrar repite la MISMA venta (misma `clientSaleId`, la guarda el intento) y el servidor
          // contesta con su resultado. Mientras tanto la venta no se puede cambiar (`arrancarCobro` la bloquea).
          setRetryNotice(plan.notice);
        } else {
          // Venta fallida sin cobro del servidor: sigue armada y el siguiente toque a Cobrar usa una clientSaleId NUEVA.
          // Con la terminal ya cobrada (tarjeta o mixto) esa vez solo se registra (lo guarda el intento).
          setRetryNotice(plan.notice);
          void releaseHolds();
        }
        return;
      }
      if (!navigator.onLine) {
        // La cortesía y el descuento piden autorización del servidor: guardarlos sin red los registraba a precio completo.
        if (method === 'COMP' || (discountUnlocked && promoCode)) {
          fijarIntento(siguienteIntento(intento, 'INCIERTO', nuevaClave));
          showToast(
            method === 'COMP'
              ? 'Sin red no se puede dar una cortesía. Espera la red o cobra la venta.'
              : 'Sin red no se puede aplicar el descuento. Espera la red o quítalo.'
          );
          return;
        }
        const needed = seatMode ? selectedSeats.length : qty;
        if (!reserveLocalQuota(eventId, needed || 1)) {
          // El envío pudo salir antes de caer la red: no se sabe si quedó. Misma clave hasta saberlo.
          fijarIntento(siguienteIntento(intento, 'INCIERTO', nuevaClave));
          showToast('Sin cupo local para vender sin red — sincroniza inventario');
          return;
        }
        try {
          const { terminalId, sessionId } = requirePosSession();
          const offlineMethod = method === 'MIXED' ? 'CASH' : method;
          const payload: OfflinePosPayload = {
            type: 'pos',
            terminalId,
            sessionId,
            clientSaleId: intent.clientSaleId,
            detalle: {
              evento: event?.title,
              zona: offer.name || offer.zone || undefined,
              lugares: seatMode
                ? [resumirSeleccion(selectedSeats.map((id) => seatInfo.get(id) ?? { id })).filas]
                : undefined,
            },
            checkoutData: {
              eventId,
              offerId: offer.id,
              quantity: seatMode ? undefined : qty,
              seatIds: seatMode ? selectedSeats : undefined,
              paymentMethod: offlineMethod,
              // Vacía también: así el servidor no suelta lo de otra venta al subir esta.
              holdIds: [...holdRef.current],
              cashierId: getCashierId(),
              buyerName: buyerName.trim() || undefined,
              buyerEmail: buyerEmail.trim() || undefined,
              clientSaleId: intent.clientSaleId,
              ...(method === 'MIXED'
                ? {
                    paymentParts: intent.paymentParts,
                    cashReceived: intent.cash?.received,
                    changeGiven: intent.cash?.change,
                  }
                : {}),
              // El total que el cajero vio: si al subir la venta el total real es mayor, el API no la registra y queda por revisar.
              expectedTotal: intent.sale.expectedTotal,
              ...(buyerTypeLines.length ? { buyerTypes: buyerTypeLines } : {}),
            },
          };
          await enqueueSale(payload);
          // Guardada en la cola con su misma clave: la venta de esta pantalla terminó.
          // Al subirla se apartan sus lugares de nuevo: se intentan soltar; sin red, vencen solos.
          void releasePosHolds(holdRef.current).catch(() => undefined);
          fijarIntento(null);
          clearSaleDraft();
          setSinRedGuardada({
            total: intent.sale.expectedTotal ?? 0,
            cambio: offlineMethod === 'CASH' ? (intent.cash?.change ?? 0) : 0,
            detalle: detalleDeVenta(payload),
          });
          setBuyerName('');
          setBuyerEmail('');
          setBuyerPhone('');
          setBuyerOpen(false);
          reset('En cola');
          setLastChange(null);
        } catch {
          fijarIntento(siguienteIntento(intento, 'INCIERTO', nuevaClave));
          showToast('No se pudo registrar la venta ni en local');
        }
      } else {
        // Sin uno de los 409 del cobro: si el servidor dijo que no, la siguiente vez es otra clave; si no se sabe (red,
        // tiempo agotado, 5xx), el siguiente toque repite la MISMA venta y el servidor contesta lo que ya hizo.
        const desenlace = desenlaceDeError(err instanceof ApiError ? err.status : null);
        fijarIntento(siguienteIntento(intento, desenlace, nuevaClave));
        const cobradoEnTerminal = desenlace !== 'INCIERTO' && intento.terminalCobrada;
        const aviso =
          desenlace === 'INCIERTO'
            ? `${friendlyError(err, 'No se pudo confirmar el cobro')} Toca Cobrar otra vez: es la misma venta y no se cobra dos veces.`
            : cobradoEnTerminal
              ? `${friendlyError(err, 'No se pudo cobrar')} La tarjeta ya cobró ${money(intento.montoTerminal)}: si cobras esta misma venta solo se registra; si la cambias, ese cobro queda para devolver.`
              : friendlyError(err, 'No se pudo cobrar');
        showToast(aviso);
        // El servidor dijo que no: los lugares apartados ya no sirven a esta venta (como con ORDER_FAILED).
        if (desenlace === 'RECHAZO_DEFINITIVO') {
          void releaseHolds(`${aviso} Los lugares siguen apartados en esta venta.`);
        }
      }
    } finally {
      enCursoRef.current = false;
      setLoading(false);
      setCardWaiting(false);
    }
  }, [
    loading,
    totalAsk,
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
    dropSale,
    releaseHolds,
    buyerTypeLines,
    butacasDeVenta,
    holdIds,
    asignadas,
    hasMap,
    typeError,
    fijarIntento,
    event,
    seatInfo,
  ]);

  /** «El total cambió» → confirmar: el mismo cobro con el total nuevo; la terminal ya aprobó, solo se registra. */
  const confirmTotal = useCallback(() => {
    if (!totalAsk || enCursoRef.current) return;
    const next = reenvioConTotalNuevo(
      totalAsk.intent,
      retryAfterTotalConfirmed(totalAsk.intent.sale, totalAsk.conflict)
    );
    // El cobro confirmado queda en el intento: si este envío se pierde, el siguiente toque lo repite con la misma clave.
    if (intentoRef.current) fijarIntento(conTotalConfirmado(intentoRef.current, next));
    resendRef.current = intentoRef.current?.confirmado ?? next;
    setTotalAsk(null);
    void sell();
  }, [totalAsk, sell, fijarIntento]);

  /**
   * «El total cambió» → cancelar. Efectivo: no se cobró nada, el diálogo se cierra y la venta sigue armada. Con la terminal
   * ya cobrada hay que devolver lo cobrado: pantalla «Devuelve $X al cliente» y la venta armada se limpia.
   */
  const cancelTotal = useCallback(() => {
    if (!totalAsk) return;
    const owed = totalAsk.prompt.refundOnCancel;
    const { intent, conflict } = totalAsk;
    setTotalAsk(null);
    if (owed == null) {
      // No se cobró nada: el total confirmado antes (si lo hubo) ya no vale.
      const vivo = intentoRef.current;
      if (vivo?.confirmado) fijarIntento({ ...vivo, confirmado: null });
      queueMicrotask(() => chargeRef.current?.focus());
      return;
    }
    const devolucion = pendingRefundFromCancel(
      owed,
      intent.sale.tender,
      intent.sale.cardAmount,
      conflict.currency,
      crypto.randomUUID(),
      new Date().toISOString()
    );
    if (SISTEMA) {
      pedirDevolucion(devolucion, {
        evento: event ? `${whenLabel(event)} · ${event.title}` : 'Venta',
        lugares: vistaRef.current?.lugares ?? '',
        boletos: ticketCount,
        recibido: intent.cash?.received,
        cambio: intent.cash?.change,
        conocida: false,
        cobro: {
          clientSaleId: intent.clientSaleId,
          eventId: eventId ?? '',
          offerId: offer?.id ?? '',
          terminalId: getTerminalId() ?? '',
          sessionId: intent.sessionId ?? getSessionId() ?? '',
          cashierId: getCashierId(),
        },
      });
    } else addRefund(devolucion);
    // Lo cobrado ya quedó para devolver: la venta terminó.
    fijarIntento(null);
    dropSale();
  }, [totalAsk, dropSale, fijarIntento, event, ticketCount, eventId, offer]);

  // Con la terminal ya cobrada y el total por decidir, cerrar la pestaña dejaría un cobro sin dueño.
  const askHoldsTerminal = totalAsk != null && totalAsk.prompt.refundOnCancel != null;
  useEffect(() => {
    if (!askHoldsTerminal) return undefined;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [askHoldsTerminal]);

  // --- teclado ------------------------------------------------------------
  const pushQtyDigit = useCallback(
    (digit: number) => {
      const now = Date.now();
      const prev = now - qtyBuffer.current.at < QTY_TYPING_WINDOW_MS ? qtyBuffer.current.value : '';
      const next = `${prev}${digit}`.replace(/^0+/, '').slice(0, 3);
      qtyBuffer.current = { value: next, at: now };
      cambiarCantidad(() => Math.min(999, Math.max(1, Number(next) || 1)));
    },
    [cambiarCantidad]
  );

  /** La cifra que se está escribiendo: lo recibido o, en el mixto del sistema único, la que esté elegida. */
  const setCifra =
    SISTEMA && method === 'MIXED' && mixtoEn === 'parte' ? setCashPart : setCashReceived;
  const pushCashDigit = useCallback(
    (digit: number) => {
      setCifra((v) => (v === '0' ? String(digit) : `${v}${digit}`).slice(0, 9));
    },
    [setCifra]
  );
  /** Al entrar o salir del mixto se empieza en blanco: lo recibido por el total no sirve para una parte (daría otro cambio). */
  const cambiarForma = useCallback(
    (m: PayMethod) => {
      setMethod(m);
      if (!SISTEMA || (m === 'MIXED') === (method === 'MIXED')) return;
      setCashReceived('');
      setCashPart('');
      setMixtoEn('parte');
    },
    [method]
  );

  const releaseLast = useCallback(async () => {
    const ids = holdRef.current;
    const last = ids[ids.length - 1];
    setReleaseAsk(false);
    if (!last || soltandoRef.current) return;
    if (!(await unSoltado(() => devolverLugares([last])))) return;
    // La venta queda con lo que sigue apartado: si no, se cobraría también lo soltado.
    const quedan = ids.slice(0, -1);
    holdRef.current = quedan;
    setHoldIds(quedan);
    setSelectedSeats((prev) => prev.slice(0, quedan.length));
    setAsignadas((prev) => prev.slice(0, quedan.length));
    if (!quedan.length) setHoldExpiresAt(null);
    else if (!seatMode && offer) {
      previaClave.current = `${offer.id}:${quedan.length}:a`;
      setQty(quedan.length);
    }
  }, [devolverLugares, unSoltado, seatMode, offer]);

  const hotkeys = useMemo<Hotkey[]>(() => {
    // Con un diálogo encima (PIN, «El total cambió», confirmar el cobro) las teclas son suyas, no de la venta.
    if (pendingAuth || totalAsk || confirmando) return [];
    // Sistema único: con la tarjeta por contestar no hay atajos; se responde en la pantalla.
    if (SISTEMA && congelada) return [];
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
            if (n) elegirZona(n - 1);
          },
        },
        {
          keys: 'Enter',
          label: 'Primera zona',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => elegirZona(0),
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
          run: (e) =>
            cambiarCantidad((q) => Math.max(1, Math.min(999, q + (e.key === '+' ? 1 : -1)))),
        },
        {
          keys: 'Enter',
          label: 'Cobrar',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => {
            if (SISTEMA) {
              void cobrarRef.current();
              return;
            }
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
                label: pickSeats ? 'Mejor disponible' : 'Elegir en el plano',
                match: (e: KeyboardEvent) => e.key.toLowerCase() === 'm',
                run: () =>
                  alQuitar(() => {
                    setPickSeats((v) => !v);
                    setSelectedSeats([]);
                  }),
              } satisfies Hotkey,
            ]
          : []),
        {
          keys: 'Esc',
          label: 'Volver',
          whileTyping: true,
          match: (e) => e.key === 'Escape',
          run: (e) => {
            if (!(SISTEMA && vieneDeDialogo(e))) back();
          },
        },
      ];
    }
    if (stage === 'TENDER') {
      return [
        {
          keys: 'E',
          label: 'Efectivo',
          match: (e) => e.key.toLowerCase() === 'e',
          run: () => !ocupada() && cambiarForma('CASH'),
        },
        {
          keys: 'T',
          label: 'Terminal',
          match: (e) => e.key.toLowerCase() === 't',
          run: () => !ocupada() && cambiarForma('CARD'),
        },
        {
          keys: 'C',
          label: 'Cortesía',
          match: (e) => e.key.toLowerCase() === 'c',
          run: () => {
            if (ocupada()) return;
            cambiarForma('COMP');
            setPendingAuth('COMP');
          },
        },
        {
          keys: 'X',
          label: 'Mixto',
          match: (e) => e.key.toLowerCase() === 'x',
          run: () => (SISTEMA ? !ocupada() && cambiarForma('MIXED') : setMethod('MIXED')),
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
            if (n && !ocupada()) setCashReceived(String(quickCash[n - 1]));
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
            if (d != null && !ocupada()) pushCashDigit(d);
          },
        },
        {
          keys: '⌫',
          label: 'Borrar',
          hidden: true,
          match: (e) => (method === 'CASH' || method === 'MIXED') && e.key === 'Backspace',
          run: () => !ocupada() && setCifra((v) => v.slice(0, -1)),
        },
        {
          keys: 'Enter',
          label: 'Cobrar',
          whileTyping: true,
          match: (e) => e.key === 'Enter',
          run: () => void cobrarRef.current(),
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
          run: (e) => {
            if (SISTEMA && vieneDeDialogo(e)) return;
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
        run: () => receipt && void printReceipt(receipt, { reimpresion: true }),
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
    totalAsk,
    confirmando,
    congelada,
    releaseAsk,
    releaseLast,
    stage,
    filter,
    filteredEvents,
    elegirZona,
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
    setCifra,
    cambiarForma,
    alQuitar,
    sell,
    back,
    reset,
    router,
    showToast,
  ]);

  useEffect(() => {
    if (stage === 'EVENT') filterRef.current?.focus();
  }, [stage]);

  async function reserveSelection(): Promise<boolean> {
    if (!offer || !selectedSeats.length || apartandoRef.current) return false;
    apartandoRef.current = true;
    try {
      const { sessionId } = requirePosSession();
      const hold = await createPosHold({
        sessionId,
        eventId,
        offerId: offer.id,
        seatIds: selectedSeats,
      });
      setHoldIds(hold.holdIds);
      setHoldExpiresAt(venceAqui(hold));
      if (!SISTEMA) showToast(`${hold.holdIds.length} lugares apartados`);
      return true;
    } catch (err) {
      if (err instanceof NoShiftError) setNoShift(true);
      showToast(
        err instanceof NoShiftError ? err.message : friendlyError(err, 'No se pudieron apartar')
      );
      return false;
    } finally {
      apartandoRef.current = false;
    }
  }

  async function holdBestAvailable(silencioso = false, turno?: number) {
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
      // Una vista previa vieja (cambió la cantidad o la zona mientras llegaba) se suelta en lugar de pisar la nueva.
      if (turno != null && turno !== previaTurno.current) {
        void devolverLugares(
          hold.holdIds,
          'No se devolvieron los lugares de la vista anterior; se liberan solos al vencer.'
        );
        return;
      }
      // Antes de pintar: un efecto pendiente ya debe verlo apartado, o lo soltaría para apartarlo otra vez.
      holdRef.current = hold.holdIds;
      setHoldIds(hold.holdIds);
      setAsignadas(hold.seatIds);
      setHoldExpiresAt(venceAqui(hold));
      // Lo apartado ya es la venta: pasa al cobro (antes se quedaba en «Elige una sección» con los lugares retenidos).
      if (stage === 'ZONE') goTickets();
      const n = hold.holdIds.length;
      if (!silencioso) showToast(n === 1 ? '1 lugar apartado' : `${n} lugares juntos apartados`);
    } catch (err) {
      if (err instanceof NoShiftError) setNoShift(true);
      if (silencioso && turno != null && turno !== previaTurno.current) return;
      showToast(
        err instanceof NoShiftError
          ? err.message
          : friendlyError(err, 'Sin lugares juntos disponibles')
      );
    }
  }

  // «Mejor disponible» con «Cualquier zona»: la venta toma sola la mejor zona con lugar (la de mayor precio).
  const mejorZona = useMemo(
    () =>
      [...offers]
        .filter((o) => o.remainingQuantity !== 0 && o.isAvailable !== false)
        .sort((a, b) => Number(b.basePrice) - Number(a.basePrice))[0] ?? null,
    [offers]
  );
  useEffect(() => {
    if (!hasMap || pickSeats || !zonaLibre || !mejorZona) return;
    if (stage !== 'ZONE' && stage !== 'TICKETS') return;
    if (stage === 'TICKETS' && offer?.id === mejorZona.id) return;
    selectOffer(mejorZona.id);
  }, [hasMap, pickSeats, zonaLibre, stage, mejorZona, offer?.id, selectOffer]);

  // «Se asignan VIP · Fila A · 3 y 4»: lo que apartó «Mejor disponible», en palabras de ventanilla.
  const asignanTxt = useMemo(() => {
    const lista = holdIds.length ? asignadas : sugeridas;
    if (!lista.length) return null;
    const porId = new Map<string, { id: string; label: string; row?: string; seccion: string }>();
    for (const sec of mapData?.sections ?? []) {
      for (const st of sec.seats ?? []) {
        porId.set(st.id, {
          id: st.id,
          label: st.label ?? '',
          row: st.row,
          seccion: sec.name ?? '',
        });
      }
    }
    const elegidas = lista
      .map((id) => porId.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (!elegidas.length) return null;
    // Maqueta: «VIP · Fila A · 3 y 4».
    const filas = new Set(elegidas.map((e) => e.row ?? ''));
    const nums = elegidas
      .map((e) => e.label.split('-').pop() ?? '')
      .filter(Boolean)
      .sort((a, b) => Number(a) - Number(b));
    const unir = (xs: string[]) =>
      xs.length === 1 ? xs[0]! : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
    const fila = [...filas][0];
    const detalle =
      filas.size === 1 && fila && nums.length === elegidas.length
        ? `Fila ${fila} · ${unir(nums)}`
        : resumirSeleccion(elegidas).filas;
    return [elegidas[0]?.seccion, detalle].filter(Boolean).join(' · ');
  }, [holdIds, asignadas, sugeridas, mapData]);

  // Al entrar a una función o cerrar una venta, se vuelve a solo sugerir.
  useEffect(() => {
    setMejorActivo(false);
    setSugeridas([]);
    setAvisoLugares(null);
    setLugarPerdido(false);
    qtyBase.current = null;
  }, [eventId]);
  useEffect(() => {
    if (stage !== 'EVENT' && stage !== 'DONE') return;
    setMejorActivo(false);
    setAvisoLugares(null);
    qtyBase.current = null;
  }, [stage]);
  // Venció el apartado: no se renueva; se sugiere otra vez sin apartar.
  useEffect(() => {
    if (!vencioRef.current) return;
    vencioRef.current = false;
    setMejorActivo(false);
    setAsignadas([]);
    qtyBase.current = qty;
    previaClave.current = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdIds]);

  // Sugerencia (maqueta «Se asignan VIP · Fila A · 3 y 4»): sin acción del cajero solo se consulta y se marca en el
  // plano (GET de solo lectura). Cambiar la cantidad o la zona ya es acción: suelta lo anterior y aparta lo nuevo.
  const previaClave = useRef('');
  /** Lo que se está apartando ahora: otra pasada del efecto no lo suelta para volver a apartarlo. */
  const enVueloRef = useRef<{ clave: string; turno: number } | null>(null);
  useEffect(() => {
    if (!hasMap || pickSeats || stage !== 'TICKETS' || !offer || qty < 1 || loading || offline)
      return;
    if (qtyBase.current == null) qtyBase.current = qty;
    const accion = mejorActivo || qty !== qtyBase.current;
    const clave = `${offer.id}:${qty}:${accion ? 'a' : 's'}`;
    if (clave === previaClave.current) {
      // Se volvió a lo que va en camino (un «+» y un «−» seguidos): esa respuesta vuelve a valer.
      if (enVueloRef.current?.clave === clave) {
        previaTurno.current = enVueloRef.current.turno;
        return;
      }
      // Con una devolución en camino lo apartado ya no cuenta: si no se sigue, se aparta la cantidad de la vuelta anterior
      // (la pantalla decía 2 y quedaban 3 apartados).
      if ((holdRef.current.length && !soltandoRef.current) || (!accion && sugeridas.length)) return;
    }
    const turno = ++previaTurno.current;
    const ofertaId = offer.id;
    // Si no se pudieron devolver, la venta sigue con lo que ya tenía apartado: la cantidad vuelve a la de eso.
    const antes = previaClave.current;
    const volverALoApartado = () => {
      previaClave.current = antes;
      const cuantos = Number(antes.split(':')[1]);
      if (cuantos) setQty(cuantos);
    };
    const t = setTimeout(() => {
      void (async () => {
        if (accion) {
          if (!mejorActivo) setMejorActivo(true);
          if (!(await releaseHolds())) return volverALoApartado();
          if (turno !== previaTurno.current) return;
          previaClave.current = clave;
          enVueloRef.current = { clave, turno };
          setSugeridas([]);
          await holdBestAvailable(true, turno);
          if (enVueloRef.current?.turno === turno) enVueloRef.current = null;
          return;
        }
        if (!(await releaseHolds())) return volverALoApartado();
        try {
          const r = await apiJson<{ options?: { seatIds: string[] }[] }>(
            `/inventory/${encodeURIComponent(eventId)}/best-available?offerId=${encodeURIComponent(ofertaId)}&quantity=${qty}&options=1`
          );
          if (turno !== previaTurno.current) return;
          previaClave.current = clave;
          setAsignadas([]);
          setSugeridas(r.options?.[0]?.seatIds ?? []);
        } catch {
          if (turno === previaTurno.current) setSugeridas([]);
        }
      })();
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMap, pickSeats, stage, offer?.id, qty, loading, offline, mejorActivo]);

  /**
   * Lo que el servidor contestó sobre el apartado. Nunca se suelta ni se vuelve a apartar aquí. Al alargar, lo que no se
   * puede se deja correr con su reloj; al volver a la página (`alVolver`), lo que ya no es de esta venta se olvida.
   */
  function aplicarApartado(ids: string[], r: EstadoApartado, alVolver = false) {
    // Ya no se intenta más con este apartado.
    const noInsistir = () => setTope({ de: ids.join(), hasta: holdExpiresAt });
    const olvidar = (texto: string) => {
      holdRef.current = [];
      setHoldIds([]);
      setHoldExpiresAt(null);
      setConfirmando(false);
      showToast(texto, 7000);
    };
    switch (r.tipo) {
      case 'VIVO':
        setHoldExpiresAt(r.vence);
        setTope({ de: ids.join(), hasta: r.tope });
        break;
      case 'TOPE':
        noInsistir();
        break;
      case 'VENCIDO':
        vencioRef.current = true;
        setLugarPerdido(true);
        olvidar('Se perdió el lugar: el apartado venció.');
        break;
      case 'VENDIDO':
        if (alVolver) olvidar('Esos lugares ya se vendieron. Revísalo en Buscar antes de cobrar.');
        else {
          noInsistir();
          showToast('Esos lugares ya aparecen vendidos: revísalo en Buscar antes de cobrar.', 7000);
        }
        break;
      case 'AJENO':
        if (alVolver) olvidar('Ese apartado ya no es de esta caja: elige los lugares de nuevo.');
        else {
          noInsistir();
          showToast(
            'Ese apartado ya no es de esta caja: revisa los lugares antes de cobrar.',
            7000
          );
        }
        break;
      case 'PAGANDO':
        noInsistir();
        showToast('Esos lugares se están cobrando: espera a que termine.');
        break;
      case 'SIN_API':
        setSinRenovar(true);
        break;
      default:
        break;
    }
  }

  async function renovar(aMano: boolean) {
    const ids = holdRef.current;
    // Mientras se suelta un lugar no se alarga: la respuesta hablaría de lo que ya no es de la venta.
    if (!ids.length || renovandoRef.current || soltandoRef.current) return;
    renovandoRef.current = true;
    intentoRenovarRef.current = Date.now();
    setRenovando(true);
    try {
      const r = await renovarPosHold(ids, requirePosSession().sessionId);
      // Mientras se cobra manda la respuesta del cobro: estos apartados pasan a ser de esa venta.
      if (holdRef.current !== ids || enCursoRef.current || soltandoRef.current) return;
      aplicarApartado(ids, r);
      if (aMano && r.tipo === 'VIVO') showToast('Apartado alargado.');
      if (aMano && r.tipo === 'SIN_RESPUESTA') {
        showToast('Sin respuesta: los lugares siguen apartados hasta que termine el reloj.');
      }
    } catch (err) {
      if (aMano) showToast(friendlyError(err, 'No se pudo alargar el apartado.'));
    } finally {
      renovandoRef.current = false;
      setRenovando(false);
    }
  }

  useEffect(() => {
    const anotar = () => {
      actividadRef.current = Date.now();
    };
    const eventos = ['pointerdown', 'keydown', 'input', 'change'] as const;
    eventos.forEach((e) => window.addEventListener(e, anotar, true));
    return () => eventos.forEach((e) => window.removeEventListener(e, anotar, true));
  }, []);

  useEffect(() => {
    if (holdIds.length) setLugarPerdido(false);
  }, [holdIds]);

  // Tras recargar la página: se pregunta por lo apartado y, si sigue vivo, la venta continúa con ello.
  useEffect(() => {
    const d = recuperarRef.current;
    if (!d?.holdIds?.length || d.eventId !== eventId) return;
    recuperarRef.current = null;
    void (async () => {
      const ids = d.holdIds!;
      let r: EstadoApartado = { tipo: 'SIN_RESPUESTA' };
      try {
        r = await estadoPosHold(ids, requirePosSession().sessionId);
      } finally {
        recuperandoRef.current = false;
      }
      if (holdRef.current.length) return;
      if (r.tipo === 'VENCIDO' || r.tipo === 'AJENO' || r.tipo === 'VENDIDO') {
        setSelectedSeats([]);
        aplicarApartado(ids, r, true);
        return;
      }
      // Sin noticias del servidor (sin red o API anterior) corre el reloj que ya se tenía.
      const vence = r.tipo === 'VIVO' ? r.vence : (d.holdExpiresAt ?? 0);
      if (vence <= Date.now()) return;
      previaTurno.current++;
      previaClave.current = `${d.offerId}:${d.qty}:a`;
      qtyBase.current = d.qty;
      holdRef.current = ids;
      apartadoAlCobrarRef.current = deLaCajaAlVolver(d, ids);
      setHoldIds(ids);
      setAsignadas(d.asignadas ?? []);
      setSugeridas([]);
      setMejorActivo(true);
      setHoldExpiresAt(vence);
      if (r.tipo === 'VIVO') setTope({ de: ids.join(), hasta: r.tope });
      if (r.tipo === 'SIN_API') setSinRenovar(true);
    })().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const topeActual = tope && tope.de === holdIds.join() ? tope.hasta : null;
  const avisoApartado =
    holdIds.length && holdExpiresAt && ttlLeft > 0
      ? avisoDeApartado({
          ahora: holdExpiresAt - ttlLeft * 1000,
          vence: holdExpiresAt,
          tope: topeActual,
          sinRenovar,
        })
      : null;

  // Quedan 2 minutos o menos y la cajera sigue en la venta: se alarga el mismo apartado, sin soltarlo.
  useEffect(() => {
    if (!avisoApartado?.renovable || offline || loading) return;
    const toca = tocaRenovar({
      ahora: Date.now(),
      quedaMs: ttlLeft * 1000,
      ultimaActividad: actividadRef.current,
      ultimoIntento: intentoRenovarRef.current,
    });
    if (toca) void renovar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttlLeft, avisoApartado?.renovable, offline, loading]);

  /** Un solo apartado de estos a la vez: elegir la forma de pago y tocar «Cobrar» seguidos no aparta dos veces. */
  const sugiriendoRef = useRef<Promise<boolean> | null>(null);
  function apartarSugeridas(): Promise<boolean> {
    sugiriendoRef.current ??= apartarLaVenta().finally(() => {
      sugiriendoRef.current = null;
    });
    return sugiriendoRef.current;
  }

  /**
   * Aparta lo sugerido; sin sugerencia, los mejores lugares. Si alguien tomó lo sugerido (otra caja o la tienda), aparta
   * los siguientes mejores, lo dice claro y devuelve false: no se cobra hasta que el cajero vea los lugares nuevos.
   */
  async function apartarLaVenta(): Promise<boolean> {
    setMejorActivo(true);
    if (!offer || holdRef.current.length) return true;
    const turno = ++previaTurno.current;
    const pedidas = sugeridas;
    // El efecto de «Mejor disponible» ve que esto ya va en camino y no aparta por segunda vez.
    const clave = `${offer.id}:${qty}:a`;
    previaClave.current = clave;
    enVueloRef.current = { clave, turno };
    try {
      if (!pedidas.length) {
        await holdBestAvailable(true, turno);
        return holdRef.current.length > 0;
      }
      const { sessionId } = requirePosSession();
      const hold = await createPosHold({ sessionId, eventId, offerId: offer.id, seatIds: pedidas });
      // La cantidad cambió mientras llegaba: estos lugares ya no son la venta.
      if (turno !== previaTurno.current) {
        void devolverLugares(
          hold.holdIds,
          'No se devolvieron los lugares de la vista anterior; se liberan solos al vencer.'
        );
        return false;
      }
      holdRef.current = hold.holdIds;
      setHoldIds(hold.holdIds);
      setAsignadas(hold.seatIds?.length ? hold.seatIds : pedidas);
      setHoldExpiresAt(venceAqui(hold));
      setSugeridas([]);
      return true;
    } catch (err) {
      if (err instanceof NoShiftError) {
        setNoShift(true);
        showToast(err.message);
        return false;
      }
      if (turno !== previaTurno.current) return false;
      setSugeridas([]);
      await holdBestAvailable(true, turno);
      setAvisoLugares(
        'Esos lugares se acaban de vender. Te asigné los siguientes mejores: revísalos y vuelve a cobrar.'
      );
      return false;
    } finally {
      if (enVueloRef.current?.turno === turno) enVueloRef.current = null;
    }
  }

  const tarjetaSinRed =
    SISTEMA &&
    tarjetaSinSenal({
      forma: method,
      conRed: !offline,
      yaCobrada: Boolean(intentoRef.current?.terminalCobrada),
    });
  const canCharge =
    !tarjetaSinRed &&
    inSale &&
    ticketCount >= 1 &&
    !loading &&
    (method !== 'CASH' || cash.sufficient) &&
    (method !== 'MIXED' ||
      (SISTEMA && formaQueQueda(method, cashPart, mixed) !== null) ||
      canChargeMixed(due, cashPart, cashReceived)) &&
    (method !== 'COMP' || Boolean(managerPin));
  // Por qué «Cobrar» está apagado, en una línea (16-12: antes un botón gris sin explicación).
  const chargeReason: string | null =
    loading || releaseAsk
      ? null
      : tarjetaSinRed
        ? AVISO_SIN_RED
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
                  ? !SISTEMA
                    ? 'Completa el pago mixto'
                    : !cashPart.trim()
                      ? 'Escribe cuánto paga en efectivo'
                      : (mixed.error ??
                        `Faltan ${formatTicketAmount(mixedCash.missing)} de efectivo`)
                  : method === 'COMP' && !managerPin
                    ? 'Falta el PIN de gerente'
                    : null;

  /** Sistema único: cuándo se abrió «Cobrar», para que un doble toque no cobre de una vez. */
  const entroACobrarRef = useRef(0);
  useLayoutEffect(() => {
    if (SISTEMA && stage === 'TENDER') entroACobrarRef.current = Date.now();
  }, [stage]);
  /** Sistema único: aparta los lugares y abre la pantalla Cobrar (que es la confirmación). */
  const irACobrar = async () => {
    if (loading || enCursoRef.current || totalAsk) return;
    if (apartandoRef.current || soltandoRef.current) return;
    if (!eventId || !offer) {
      showToast('Selecciona evento y zona');
      return;
    }
    if (ticketCount < 1) {
      showToast(seatMode ? 'Elige tus asientos en el plano' : 'Elige cuántos boletos');
      return;
    }
    if (typeError) {
      showToast(typeError);
      return;
    }
    if (hasMap && !pickSeats && !holdRef.current.length) {
      apartandoRef.current = true;
      const igual = await apartarSugeridas().finally(() => {
        apartandoRef.current = false;
      });
      if (!igual || !holdRef.current.length) return;
    } else if (seatMode && !holdRef.current.length && !offline) {
      if (!(await reserveSelection())) return;
    }
    setStage('TENDER');
  };

  /** Sistema único: antes de la terminal siempre se confirma el total; lo ya cobrado solo se registra. */
  const porConfirmarTotal =
    SISTEMA &&
    !tarjetaSinRed &&
    (method === 'CARD' || method === 'MIXED') &&
    !intentoRef.current?.terminalCobrada;
  const butacasRef = useRef(butacasDeVenta);
  butacasRef.current = butacasDeVenta;
  const cuantosRef = useRef(ticketCount);
  cuantosRef.current = ticketCount;

  /**
   * Aparta con su llave, por cantidad o por butacas: si la respuesta se pierde, repetirlo devuelve el mismo apartado. Si
   * entre tanto cambió lo que se vende, el anterior se pide con su llave y se devuelve para no dejarlo ocupando lugares.
   */
  const apartarConLlave = async (sessionId: string, signal?: AbortSignal) => {
    const previo = apartadoSinRespuestaRef.current;
    const lugares = seatMode ? { seatIds: selectedSeats } : { quantity: qty };
    const mismo =
      previo?.sessionId === sessionId &&
      previo.offerId === offer!.id &&
      previo.quantity === lugares.quantity &&
      claveDeButacas(previo.seatIds ?? []) === claveDeButacas(lugares.seatIds ?? []);
    if (previo && !mismo) {
      await createPosHold(previo, { signal })
        .then((h) =>
          devolverLugares(h.holdIds, 'Quedó un apartado anterior; se libera solo al vencer.')
        )
        .catch(() => undefined);
    }
    const pedido =
      previo && mismo
        ? previo
        : {
            sessionId,
            eventId,
            offerId: offer!.id,
            ...lugares,
            idempotencyKey: `caja-${crypto.randomUUID()}`,
          };
    apartadoSinRespuestaRef.current = pedido;
    try {
      const hold = await createPosHold(pedido, { signal });
      apartadoSinRespuestaRef.current = null;
      return hold;
    } catch (e) {
      // Con un «no» del servidor no quedó nada; sin respuesta, pudo quedar.
      const status = (e as { status?: number }).status;
      if (status && status < 500) apartadoSinRespuestaRef.current = null;
      throw e;
    }
  };

  /**
   * Aparta los lugares de esta venta, los ensaya con la forma elegida y asegura el apartado para cobrar. `null` = no hay
   * cifra que confirmar. `senal`: al vencer la espera se corta lo de atrás y ya no toca la venta.
   */
  const confirmarTotalDeTerminal = async (senal: AbortSignal) => {
    if (!eventId || !offer) return null;
    try {
      const { sessionId } = requirePosSession();
      const alConfirmar = ventaRef.current;
      let butacas = butacasDeVenta;
      const holds = await apartadosParaLaCifra({
        actuales: holdRef.current,
        lugares: ticketCount,
        deLaCaja: apartadoAlCobrarRef.current === holdRef.current.join(),
        soltar: () => releaseHolds(),
        apartar: async () => {
          const hold = await apartarConLlave(sessionId, senal);
          if (senal.aborted) {
            void releasePosHolds(hold.holdIds).catch(() => undefined);
            throw new Error(SIN_RESPUESTA);
          }
          holdRef.current = hold.holdIds;
          if (!seatMode) {
            apartadoAlCobrarRef.current = hold.holdIds.join();
            butacas = hasMap ? (hold.seatIds ?? []) : [];
            if (hasMap) setAsignadas(butacas);
          }
          setHoldIds(hold.holdIds);
          setHoldExpiresAt(venceAqui(hold));
          return hold.holdIds;
        },
      });
      if (!holds || senal.aborted) return null;
      const forma = method === 'MIXED' ? formaReal(method, mixed.parts) : 'CARD';
      const ensayo =
        holds.length === ticketCount
          ? await ensayarCobro(
              {
                eventId,
                offerId: offer.id,
                holdIds: holds,
                quantity: ticketCount,
                ...(butacas.length ? { seatIds: butacas } : {}),
                ...pagoDelEnsayo(forma, method === 'MIXED' ? mixed.parts : undefined),
                ...(discountUnlocked && promoCode ? { discountCode: promoCode } : {}),
                buyerTypes: buyerTypeLines,
                buyerEmail: buyerEmail.trim() || undefined,
              },
              { signal: senal }
            )
          : null;
      if (senal.aborted) return null;
      if (!ensayo) {
        showToast(SIN_TOTAL_DE_TERMINAL, 8000);
        return null;
      }
      const estado = await renovarPosHold(holds, sessionId, true, senal);
      if (senal.aborted) return null;
      aplicarApartado(holds, estado, true);
      const aviso = motivoParaNoCobrar(estado);
      if (aviso) {
        showToast(aviso, 7000);
        return null;
      }
      if (ventaRef.current !== alConfirmar) {
        showToast(VENTA_CAMBIO, 8000);
        return null;
      }
      setCotizado({
        ...ensayo,
        forma: method,
        apartado: holds.join(),
        butacas: claveDeButacas(butacas),
        venta: alConfirmar,
      });
      return {
        total: ensayo.total,
        forma,
        holds,
        butacas,
        venta: alConfirmar,
        vence: estado.tipo === 'VIVO' ? estado.vence : undefined,
      };
    } catch (e) {
      if (!senal.aborted) showToast(friendlyError(e, SIN_TOTAL_DE_TERMINAL), 8000);
      return null;
    }
  };

  /** Paso a): con la cifra confirmada congela la venta y la guarda en el aparato. La terminal todavía no se tocó. */
  const congelarParaTerminal = async () => {
    if (!eventId || !offer || !event) return;
    const sola =
      method === 'MIXED' && !intentoRef.current?.terminalCobrada
        ? formaQueQueda(method, cashPart, mixed)
        : null;
    if (sola) {
      setMethod(sola);
      showToast(
        `Con una parte en $0 ya no es mixto: quedó en ${sola === 'CASH' ? 'efectivo' : 'tarjeta'}.`
      );
      return;
    }
    const antes = due;
    const firma = firmaDeVenta({
      eventId,
      offerId: offer.id,
      quantity: seatMode ? undefined : qty,
      seatIds: seatMode ? selectedSeats : undefined,
      method,
      buyerTypes: buyerTypeLines,
      discountCode: discountUnlocked && promoCode ? promoCode : undefined,
    });
    const arranque = arrancarCobro(intentoRef.current, firma, () => crypto.randomUUID());
    if (arranque.kind === 'BLOQUEADA') {
      setRetryNotice(
        `El cobro anterior no se confirmó y pudo quedar registrado. Deja la venta como estaba (evento, zona, lugares, cantidad y forma de pago) y toca Cobrar: ${SISTEMA ? 'se verá' : 'el servidor dirá'} en qué quedó, sin cobrar dos veces.`
      );
      showToast('Primero confirma el cobro anterior');
      return;
    }
    // Si el servidor no contesta, «Confirmando…» no se queda para siempre.
    const lista = await conTope(confirmarTotalDeTerminal, 20_000).catch(() => {
      showToast(`${SIN_RESPUESTA} No se cobró: vuelve a intentarlo.`, 8000);
      return null;
    });
    if (!lista) return;
    if (Math.abs(lista.total - antes) > 0.009) {
      setCambioDeTotal({ antes, ahora: lista.total });
      entroACobrarRef.current = Date.now();
      return;
    }
    // Compuerta única: lo apartado y ensayado tiene que ser lo que la pantalla dice vender AHORA.
    const abierta =
      ventaRef.current === lista.venta &&
      puedeAbrirTerminal({
        conRed: navigator.onLine,
        forma: lista.forma,
        apartados: holdRef.current,
        lugares: cuantosRef.current,
        butacas: butacasRef.current,
        ensayo: {
          total: lista.total,
          forma: lista.forma,
          apartados: lista.holds.join(),
          butacas: claveDeButacas(lista.butacas),
        },
        total: antes,
      });
    if (!abierta) {
      showToast(navigator.onLine ? VENTA_CAMBIO : AVISO_SIN_RED, 8000);
      return;
    }
    if (arranque.devolver > 0) {
      // La venta anterior dejó la tarjeta cobrada y el servidor no la registró: ese dinero se devuelve.
      pedirTarjetaAnterior(arranque.devolver, arranque.claveAnterior, intentoRef.current);
    }
    fijarIntento(arranque.intento);
    const { terminalId, sessionId } = requirePosSession();
    const mixta = lista.forma === 'MIXED';
    const v: VentaCongelada = {
      id: arranque.intento.clientSaleId,
      estado: 'EN_TERMINAL',
      creada: new Date().toISOString(),
      total: lista.total,
      tarjeta: mixta ? mixed.cardPart : lista.total,
      moneda: 'MXN',
      forma: mixta ? 'MIXED' : 'CARD',
      ...(mixta
        ? {
            efectivo: {
              importe: mixed.cashPart,
              recibido: mixedCash.received,
              cambio: mixedCash.change,
            },
          }
        : {}),
      evento: `${whenLabel(event)} · ${event.title}`,
      lugares: vistaRef.current?.lugares ?? '',
      cartel: vistaRef.current?.cartel,
      desglose: vistaRef.current?.desglose,
      boletos: ticketCount,
      holdExpiraEn: lista.vence,
      cobro: {
        terminalId,
        sessionId,
        eventId,
        offerId: offer.id,
        quantity: seatMode ? undefined : qty,
        seatIds: seatMode ? selectedSeats : undefined,
        holdIds: lista.holds,
        paymentMethod: mixta ? 'CASH' : 'CARD',
        cashierId: getCashierId(),
        buyerName: buyerName.trim() || undefined,
        buyerEmail: buyerEmail.trim() || undefined,
        buyerPhone: buyerPhone.trim() || undefined,
        discountCode: discountUnlocked && promoCode ? promoCode : undefined,
        clientSaleId: arranque.intento.clientSaleId,
        paymentParts: mixta ? mixed.parts : undefined,
        cashReceived: mixta ? mixedCash.received : undefined,
        changeGiven: mixta ? mixedCash.change : undefined,
        expectedTotal: lista.total,
        totalEnsayado: lista.total,
        buyerTypes: buyerTypeLines,
      },
    };
    if (!guardarCongelada(localStorage, v)) {
      showToast(
        'No se pudo guardar la venta en este equipo. No se cobró: cobra en efectivo o libera espacio.',
        8000
      );
      return;
    }
    setCambioDeTotal(null);
    setNoPaso(false);
    setCongelada(v);
  };

  /** La venta congelada ya quedó registrada: mismo final que un cobro normal, con lo congelado. */
  const ventaCobradaEnTerminal = async (v: VentaCongelada, result: RespuestaDeVenta) => {
    setCongelada(null);
    fijarIntento(null);
    holdRef.current = [];
    setHoldIds([]);
    setHoldExpiresAt(null);
    const rec = await conTope((senal) =>
      fetchReceipt(result.orderId, v.cobro.terminalId, senal)
    ).catch(() => null);
    if (rec) {
      const enriched: PosReceipt = {
        ...rec,
        ...(v.efectivo
          ? {
              cashReceived: v.efectivo.recibido,
              changeGiven: v.efectivo.cambio,
              paymentParts: v.cobro.paymentParts as PosReceipt['paymentParts'],
              paymentMethod: 'MIXED',
            }
          : {}),
      };
      setReceipt(enriched);
      saveLastReceipt(enriched);
      void printReceipt(enriched);
    }
    const folio = rec?.receiptNumber || result.publicId;
    clearSaleDraft();
    setLastBuyer({
      email: v.cobro.buyerEmail as string | undefined,
      phone: v.cobro.buyerPhone as string | undefined,
    });
    setBuyerName('');
    setBuyerEmail('');
    setBuyerPhone('');
    setBuyerOpen(false);
    setStage('DONE');
    setChargedLine(folio ? `Cobrado · ${folio}` : 'Cobrado');
    setLastChange(v.efectivo ? v.efectivo.cambio : null);
    if (rec) {
      setUltimaVenta(
        `${rec.quantity} ${rec.quantity === 1 ? 'boleto' : 'boletos'} · ${formatTicketAmount(rec.total)}`
      );
    }
    setCashReceived('');
    setCashPart('');
    setQty(1);
    setTypeQty({});
    setSelectedSeats([]);
    setCotizado(null);
    window.dispatchEvent(new Event('bt-shift-refresh'));
  };

  /** Lo que la pantalla de la terminal le avisa a la caja. */
  const terminal: TerminalDeCobro = {
    congelada,
    vista: vistaRef,
    alRecuperar: (v) => setCongelada(v),
    alEnviar: (v) => {
      setCongelada(v);
      // «Ya cobré»: queda como cobro enviado; el corte y una recarga lo ven como cobro sin cerrar.
      const clave = String(v.cobro.clientSaleId);
      // Tras recargar no queda intento en memoria: se arma con la misma clave.
      const base =
        intentoRef.current?.clientSaleId === clave
          ? intentoRef.current
          : intentoNuevo(`congelada:${v.id}`, () => clave);
      fijarIntento(
        conEnviado(conTerminalCobrada(base, v.tarjeta), {
          clientSaleId: clave,
          sale: {
            tender: v.forma,
            expectedTotal: v.total,
            ...(v.forma === 'MIXED' ? { cardAmount: v.tarjeta } : {}),
          },
          paymentParts: undefined,
          cash: null,
          totalEnsayado: v.total,
        })
      );
    },
    alNoPasar: () => {
      setCongelada(null);
      setNoPaso(true);
      entroACobrarRef.current = Date.now();
    },
    alSubir: (v) => setCongelada(v),
    alVender: (v, result) => void ventaCobradaEnTerminal(v, result),
    alSoltar: () => {
      setCongelada(null);
      fijarIntento(null);
      dropSale();
    },
    alAnotar: () => {
      setCongelada(null);
      fijarIntento(null);
      // Los lugares siguen apartados para registrarla: la venta nueva no los suelta.
      holdRef.current = [];
      setHoldIds([]);
      setHoldExpiresAt(null);
      reset();
    },
  };

  /**
   * «Cobrar» (columna, hoja o Enter) nunca cobra solo: abre «Confirma el cobro» con total, lugares y forma de pago, y solo
   * su botón llama a `sell`. Antes aparta lo sugerido por «Mejor disponible», para confirmar los lugares de verdad.
   */
  const cobrar = async () => {
    if (releaseAsk) {
      void releaseLast();
      return;
    }
    if (avisoLugares) {
      setAvisoLugares(null);
      return;
    }
    if (SISTEMA && stage !== 'TENDER') {
      void irACobrar();
      return;
    }
    if (confirmando || loading || enCursoRef.current || totalAsk) return;
    if (apartandoRef.current || soltandoRef.current) return;
    if (!eventId || !offer || typeError || !canCharge) {
      if (method === 'COMP' && !managerPin && inSale && ticketCount >= 1) setPendingAuth('COMP');
      else showToast(typeError ?? chargeReason ?? 'Selecciona evento y zona');
      return;
    }
    if (hasMap && !pickSeats && !holdRef.current.length) {
      // Sin lugares apartados no se pasa a confirmar: se apartan ahora o no se cobra.
      apartandoRef.current = true;
      const igual = await apartarSugeridas().finally(() => {
        apartandoRef.current = false;
      });
      if (!igual || !holdRef.current.length) return;
    }
    // Sistema único con tarjeta: paso a). Se aparta, se ensaya, se asegura y se congela; la terminal no se toca todavía.
    if (porConfirmarTotal) {
      if (preparandoRef.current || cotizando) return;
      if (Date.now() - entroACobrarRef.current < ESPERA_CONFIRMAR_MS) return;
      preparandoRef.current = true;
      // La venta queda fija mientras se aparta y se ensaya.
      apartandoRef.current = true;
      setConfirmandoTotal(true);
      await congelarParaTerminal().finally(() => {
        preparandoRef.current = false;
        apartandoRef.current = false;
        setConfirmandoTotal(false);
      });
      return;
    }
    if (SISTEMA) {
      // La pantalla Cobrar ES la confirmación: total, lugares y forma de pago a la vista.
      if (cotizando || Date.now() - entroACobrarRef.current < ESPERA_CONFIRMAR_MS) return;
      void sell();
      return;
    }
    setConfirmando(true);
  };
  const cobrarRef = useRef(cobrar);
  cobrarRef.current = cobrar;

  /** Segundo toque, ya en la confirmación: aquí sí se cobra (`sell` trae su propio candado contra el doble envío). */
  const cerrarConfirmacion = () => {
    setConfirmando(false);
    setEscudo(true);
    window.setTimeout(() => setEscudo(false), ESPERA_CONFIRMAR_MS);
  };
  const confirmarCobro = () => {
    cerrarConfirmacion();
    void sell();
  };
  const cancelarConfirmacion = () => {
    cerrarConfirmacion();
    queueMicrotask(() => chargeRef.current?.focus());
  };
  /** Lo que se va a cobrar, en palabras de ventanilla. Solo presenta: los importes son los de la venta. */
  const resumenDeCobro = (): ResumenDeCobro => {
    const ids = seatMode ? selectedSeats : holdIds.length ? asignadas : [];
    const filas = ids.length
      ? resumirSeleccion(ids.map((id) => seatInfo.get(id) ?? { id })).filas
      : '';
    const tipos = buyerTypeLines.map(
      (l) =>
        `Incluye ${l.quantity} ${zoneTypes.find((t) => t.id === l.buyerTypeId)?.name ?? 'con tarifa especial'}`
    );
    const dinero = (etiqueta: string, n: number) => ({ etiqueta, valor: formatTicketAmount(n) });
    const efectivo = method === 'CASH' ? cash : method === 'MIXED' ? mixedCash : null;
    const importes =
      method === 'MIXED'
        ? [dinero('En efectivo', mixed.cashPart), dinero('Con tarjeta', mixed.cardPart)]
        : [];
    if (efectivo) {
      importes.push(dinero('Recibe', efectivo.received));
      // Con cambio por entregar sale enorme aparte; sin él, se dice que es cero.
      if (efectivo.change <= 0) importes.push(dinero('Cambio', 0));
    }
    return {
      total: formatTicketAmount(due),
      boletos: `${ticketCount} ${ticketCount === 1 ? 'boleto' : 'boletos'}`,
      lugares: [offerName(offer), filas, ...tipos].filter(Boolean),
      pago: { CASH: 'Efectivo', CARD: 'Terminal', MIXED: 'Mixto', COMP: 'Cortesía' }[method],
      importes,
      cambio: efectivo && efectivo.change > 0 ? formatTicketAmount(efectivo.change) : undefined,
      nota:
        method === 'CARD' || method === 'MIXED'
          ? 'Al confirmar, cobra en la terminal bancaria.'
          : method === 'COMP'
            ? `Sin cobro. Motivo: ${compReason}`
            : undefined,
      accion:
        method === 'COMP' ? 'Confirmar cortesía' : `Confirmar y cobrar ${formatTicketAmount(due)}`,
    };
  };
  // «Hoy» y la hora son los del recinto de la función (`timezone` del evento); «· hora de Cancún» solo fuera de la hora de CDMX.
  const whenLabel = (e: FuncionV5) => eventWhenText(e.startsAt, e).label;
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
    if (key === '⌫') setCifra((v) => v.slice(0, -1));
    else if (key === 'C') setCifra('');
    else pushCashDigit(Number(key));
  };

  const changeEvent = () => {
    if (ocupada()) return;
    if (holdRef.current.length) setReleaseAsk(true);
    else setStage('EVENT');
  };

  const togglePick = () =>
    alQuitar(() => {
      setPickSeats((v) => !v);
      setSelectedSeats([]);
    });

  // Todo lo de abajo es presentación: pasa lo que ya calculó la venta a las piezas v5.
  const mapOffers = useMemo(
    () =>
      offers.map((o) => ({
        id: o.id,
        zone: o.zone || '',
        name: o.name,
        basePrice: o.basePrice,
      })),
    [offers]
  );
  const tonos = useMemo(() => escalonesPorOferta(offers), [offers]);
  const focusOfferIds = useMemo(
    () =>
      focusFamily
        ? (familias.find((f) => f.key === focusFamily)?.ofertas.map((o) => o.id) ?? null)
        : null,
    [focusFamily, familias]
  );
  const eventHue = event && stage !== 'EVENT' ? matizDelEvento(event) : 228;
  const precio0 = (n: number) =>
    Number.isInteger(n) ? `$${n.toLocaleString('es-MX')}` : formatTicketAmount(n);
  const cuenta = (n: number) => n.toLocaleString('es-MX');
  const libresTxt = (n: number | null) =>
    n == null ? 'En venta' : `${cuenta(n)} ${n === 1 ? 'libre' : 'libres'}`;
  const holdClock =
    holdExpiresAt && ttlLeft > 0
      ? `${Math.floor(ttlLeft / 60)}:${String(ttlLeft % 60).padStart(2, '0')}`
      : null;

  const chips: ChipV5[] =
    !event || stage === 'EVENT' || stage === 'DONE'
      ? []
      : [
          // «Todas» primero (maqueta): regresa al recinto completo sin soltar lo elegido.
          ...(hasMap && chipFamilias.length > 1
            ? [
                {
                  key: '__todas',
                  nombre: 'Todas',
                  escalon: 0,
                  precio: '',
                  // Maqueta: «Todas 5,632», solo el número de libres.
                  libres: cuenta(chipFamilias.reduce((n, f) => n + (f.libres ?? 0), 0)),
                  agotada: false,
                  activa: !focusFamily,
                },
              ]
            : []),
          ...chipFamilias.map((f, i) => ({
            key: f.key,
            nombre: f.nombre,
            escalon: f.escalon,
            precio: hasMap ? '' : precio0(f.min),
            desde: f.min !== f.max,
            libres: hasMap ? (f.libres == null ? '' : cuenta(f.libres)) : libresTxt(f.libres),
            agotada: f.agotada,
            // La zona que se está vendiendo queda marcada aunque el plano muestre todo el recinto.
            // En «Mejor disponible» con el recinto entero solo va marcada «Todas» (maqueta).
            activa:
              f.key === focusFamily ||
              (inSale &&
                !focusFamily &&
                !(hasMap && !pickSeats) &&
                f.ofertas.some((o) => o.id === offer?.id)),
            numero: hasMap && stage === 'ZONE' && i < 9 ? i + 1 : undefined,
          })),
        ];
  const secciones: SeccionV5[] = seccionesVisibles.map((o, i) => ({
    id: o.id,
    nombre: offerName(o),
    escalon: tonos.get(o.id) ?? 3,
    precio: formatTicketAmount(Number(o.basePrice)),
    libres: libresTxt(o.remainingQuantity ?? null),
    agotada: o.remainingQuantity === 0 || o.isAvailable === false,
    activa: stage !== 'ZONE' && o.id === offer?.id,
    numero: stage === 'ZONE' && i < 9 ? i + 1 : undefined,
  }));

  const libresEvento = event ? libresDe(event) : null;
  const detalleSala = event
    ? [
        event.title,
        whenLabel(event),
        libresEvento != null
          ? `${cuenta(libresEvento)} libres${seatInfo.size ? ` de ${cuenta(seatInfo.size)}` : ''}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Elige la función que vas a vender';

  const hayBarra =
    Boolean(event && offers.length > 0) && (inSale || (seatMode && stage === 'ZONE'));
  const barra: BarraV5 | null = hayBarra
    ? seatMode
      ? {
          etiqueta: holdClock
            ? `Apartados para esta caja · vence en ${holdClock}`
            : selectedSeats.length
              ? `Selección · ${offerName(offer)}`
              : 'Selección',
          resumen: selectedSeats.length
            ? (seatResumen.prefijo ?? seatResumen.filas)
            : 'Toca los asientos en el plano',
          destacado: selectedSeats.length ? seatResumen.numeros : undefined,
          cantidad: selectedSeats.length,
          onMenos: () => alQuitar(() => setSelectedSeats((prev) => prev.slice(0, -1))),
          onMas: () => undefined,
          menosOff: selectedSeats.length === 0,
          masOff: true,
          menosTitulo: 'Quitar el último asiento',
          masTitulo: 'Toca otro asiento en el plano para agregarlo',
          unitario: selectedSeats.length
            ? `${selectedSeats.length} × ${formatTicketAmount(unitPrice)}`
            : 'Sin asientos',
          total: formatTicketAmount(estimate),
          extra:
            selectedSeats.length > 0 ? (
              <button
                type="button"
                className={styles.apartar}
                onClick={() => void reserveSelection()}
              >
                Apartar {selectedSeats.length}
              </button>
            ) : undefined,
        }
      : {
          etiqueta: holdClock ? `Apartados para esta caja · vence en ${holdClock}` : 'Selección',
          resumen: `${offerName(offer)} · ${qty} ${qty === 1 ? 'boleto' : 'boletos'}`,
          cantidad: qty,
          onMenos: () => cambiarCantidad((q) => Math.max(1, q - 1)),
          onMas: () => cambiarCantidad((q) => Math.min(999, q + 1)),
          menosOff: qty <= 1,
          masOff: qty >= 999,
          menosTitulo: 'Quitar un boleto (−)',
          masTitulo: 'Agregar un boleto (+)',
          unitario: `${qty} × ${formatTicketAmount(unitPrice)}`,
          total: formatTicketAmount(estimate),
        }
    : null;

  /** Tocar una butaca del plano: la agrega o la quita; si es de otra zona, la venta pasa a esa zona. */
  const tocarButaca = (id: string, seatOfferId?: string) =>
    alQuitar(() => cambiarButaca(id, seatOfferId));
  const cambiarButaca = (id: string, seatOfferId?: string) => {
    // El precio sale de la ZONA elegida: un asiento de otra sección cobrado con la oferta actual se vendía
    // al precio equivocado (Luneta $532 cobrada como Balcón $285). Al tocar un asiento de otra zona, la
    // venta pasa a esa zona.
    if (seatOfferId && seatOfferId !== offer?.id) {
      const next = offers.find((o) => o.id === seatOfferId);
      setOfferId(seatOfferId);
      setSelectedSeats([id]);
      if (focusFamily) setFocusFamily(familiaDeOferta(seatOfferId));
      // Tocar un asiento sin haber elegido sección también abre la venta de esa sección.
      if (stage === 'ZONE') goTickets();
      if (next) {
        showToast(
          `Zona ${next.name || next.zone || 'General'} · ${formatTicketAmount(Number(next.basePrice))}`
        );
      }
      return;
    }
    setSelectedSeats((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const onMetodo = (m: PayMethod) => {
    if (ocupada()) return;
    setNoPaso(false);
    cambiarForma(m);
    if (hasMap && !pickSeats && sugeridas.length && !holdRef.current.length)
      void apartarSugeridas();
    if (m === 'COMP' && !managerPin) setPendingAuth('COMP');
    if (m !== 'MIXED' && m !== 'CASH') setCashPart('');
  };

  /** Sistema único: lo que las pantallas nuevas leen y avisan. La regla de negocio se queda aquí. */
  const modelo = (): ModeloVenta => ({
    etapa: stage,
    eventos: events,
    cargandoEventos: eventsLoading,
    filtradas: filteredEvents,
    filtro: filter,
    onFiltro: setFilter,
    filtroRef: filterRef,
    onElegirEvento: (e) => selectEvent(e as EventRow),
    evento: event,
    cuando: whenLabel,
    onCambiarFuncion: changeEvent,
    ofertas: offers,
    oferta: offer,
    onElegirZona: (id) => {
      setZonaLibre(false);
      if (!pickSeats) setMejorActivo(true);
      selectOffer(id);
    },
    onVerButacas: () => {
      if (stage === 'ZONE') goTickets();
    },
    mapData,
    hayPlano: hasMap,
    enButacas: seatMode,
    elegidas: seatMode ? selectedSeats : holdIds.length ? asignadas : sugeridas,
    onButaca: (id, seatOfferId) => {
      if (seatMode) {
        tocarButaca(id, seatOfferId);
        return;
      }
      // Desde «Mejor disponible», tocar un asiento pasa a elegir butaca por butaca (como hoy).
      previaTurno.current++;
      alQuitar(() => {
        setAsignadas([]);
        setPickSeats(true);
        cambiarButaca(id, seatOfferId);
      });
    },
    onQuitarButaca: (id) =>
      alQuitar(() => setSelectedSeats((prev) => prev.filter((x) => x !== id))),
    onModo: togglePick,
    cantidad: ticketCount,
    onCantidad: (n) => {
      if (!ocupada()) setQty(n);
    },
    // Al cobrar, el precio de cada boleto es el de la forma de pago elegida (el subtotal del servidor); con tipos de
    // comprador no hay un solo precio y se queda el de la zona.
    precio:
      stage === 'TENDER' && quote && method !== 'COMP' && !buyerTypeLines.length && ticketCount > 0
        ? round2(quote.subtotal / ticketCount)
        : unitPrice,
    asignan: asignanTxt,
    sugerido: !holdIds.length,
    avisoLugares,
    onAvisoVisto: () => setAvisoLugares(null),
    reloj: holdClock,
    apartados: holdIds.length,
    avisoApartado,
    renovando,
    onRenovar: () => void renovar(true),
    lugarPerdido,
    preguntaSoltar: releaseAsk,
    onSoltarUltimo: () => void releaseLast(),
    onSeguirCobrando: () => setReleaseAsk(false),
    total: due,
    cotizando,
    totalesPorMetodo: quote?.methodTotals,
    subtotal,
    extras,
    tipos: zoneTypes,
    tipoCant: typeQty,
    onTipo: (id, n) => setTypeQty((prev) => ({ ...prev, [id]: n })),
    tipoError: typeError,
    compradorAbierto: buyerOpen,
    onComprador: () => setBuyerOpen((v) => !v),
    nombre: buyerName,
    correo: buyerEmail,
    telefono: buyerPhone,
    onNombre: setBuyerName,
    onCorreo: setBuyerEmail,
    onTelefono: setBuyerPhone,
    descuentoAbierto: discountUnlocked,
    codigo: promoCode,
    onCodigo: setPromoCode,
    onDescuento: () => setPendingAuth('DISCOUNT'),
    metodo: method,
    onMetodo,
    recibido: cashReceived,
    onRecibido: setCashReceived,
    efectivo: cash,
    billetes: quickCash,
    onTecla: pressPad,
    mixto: {
      parte: cashPart,
      onParte: (v) => {
        setCashPart(v);
        setMixtoEn('parte');
      },
      tarjeta: mixed.cardPart,
      error: mixed.valid ? null : (mixed.error ?? null),
      efectivo: mixedCash,
      en: mixtoEn,
      onEn: setMixtoEn,
    },
    autorizada: Boolean(managerPin),
    motivo: compReason,
    onMotivo: setCompReason,
    porConfirmarTotal,
    terminal,
    cambioDeTotal,
    noPaso,
    confirmando: confirmandoTotal,
    tarjetaSinRed,
    puedeCobrar: canCharge,
    razon: chargeReason,
    cobrando: loading,
    onCobrar: () => void cobrar(),
    onVolverALugares: () => {
      if (!loading && !enCursoRef.current) setStage('TICKETS');
    },
    recibo: receipt,
    compradorRecibo: lastBuyer,
    folio: chargedLine,
    ultimaVenta,
    onNueva: () => reset(),
    onImprimir: () => {
      if (receipt) printBrowserReceipt(receipt);
    },
    sinRed: offline,
    sinTurno: noShift,
    onAbrirTurno: () => router.push('/login'),
    avisoReintento: retryNotice,
    onEntendido: () => setRetryNotice(null),
    cobroSinCerrar: hayCobroSinCerrar,
    onRevisar: () => setPendingAuth('REVISION'),
    toast,
  });

  const hints: HintV5[] = releaseAsk
    ? [
        { keys: ['Enter'], label: 'Soltar apartado' },
        { keys: ['Esc'], label: 'Volver al cobro' },
      ]
    : stage === 'EVENT'
      ? [
          { keys: ['1', '9'], range: true, label: 'Elegir función' },
          { keys: ['/'], label: 'Buscar' },
          { keys: ['Enter'], label: 'La primera' },
          { keys: ['Esc'], label: 'Soltar' },
        ]
      : stage === 'ZONE'
        ? [
            { keys: ['1', '9'], range: true, label: 'Elegir zona' },
            { keys: ['Enter'], label: 'La primera' },
            { keys: ['Esc'], label: 'Volver' },
          ]
        : stage === 'TICKETS'
          ? [
              { keys: ['Enter'], label: 'Cobrar' },
              { keys: ['Esc'], label: 'Volver' },
              ...(seatMode ? [] : [{ keys: ['0', '9'], range: true, label: 'Cantidad' }]),
              ...(hasMap ? [{ keys: ['M'], label: pickSeats ? 'Mejor disponible' : 'Plano' }] : []),
              { keys: ['E', 'T', 'X'], label: 'Forma de pago' },
            ]
          : stage === 'TENDER'
            ? [
                { keys: ['Enter'], label: 'Cobrar' },
                { keys: ['Esc'], label: 'Volver' },
                { keys: ['F1', 'F6'], range: true, label: 'Billetes' },
                { keys: ['E', 'T', 'X'], label: 'Forma de pago' },
                { keys: ['C'], label: 'Cortesía' },
                ...(discountUnlocked ? [] : [{ keys: ['D'], label: 'Descuento' }]),
              ]
            : [
                { keys: ['Enter'], label: 'Nueva venta' },
                { keys: ['P'], label: 'Reimprimir' },
                { keys: ['Esc'], label: 'Inicio' },
              ];

  const salaTitulo = event && stage !== 'EVENT' ? (event.venue?.name ?? event.title) : 'Taquilla';
  // Maqueta 24-12: con la función elegida, la lista se va y la función queda como píldora en la barra; el plano ocupa
  // todo lo que deja el cobro. Elegir otra función vuelve a mostrar la lista.
  const conFuncion = Boolean(event) && stage !== 'EVENT';

  let centro: ReactNode;
  if (stage === 'EVENT') {
    centro = eventsLoading ? (
      <SalaVaciaV5
        titulo="Cargando funciones"
        texto="Un momento: estoy trayendo el catálogo de esta caja."
        icono="reloj"
      />
    ) : events.length === 0 ? (
      <SalaVaciaV5
        titulo="No hay funciones en venta"
        texto="Esta caja no tiene funciones con boletos para taquilla. Revisa la red o pide que activen la venta en taquilla."
        icono="alerta"
      />
    ) : (
      <SalaVaciaV5
        titulo="Elige una función"
        texto="Tócala en la lista o escribe su número. Con el plano abierto eliges los asientos tocándolos."
      />
    );
  } else if (stage === 'DONE') {
    centro = (
      <div className={styles.hechoSala}>
        {receipt ? (
          <PrintableReceipt
            receipt={receipt}
            onClose={() => reset()}
            buyer={lastBuyer}
            hideActions
          />
        ) : (
          <SalaVaciaV5
            titulo="Venta registrada"
            texto={
              chargedLine
                ? `${chargedLine}. Si fue sin red, el folio dirá «En cola» hasta que vuelva la conexión.`
                : 'La venta quedó registrada.'
            }
          />
        )}
      </div>
    );
  } else if (offers.length === 0) {
    centro = (
      <SalaVaciaV5
        titulo="Sin boletos para taquilla"
        texto="Esta función no tiene boletos para vender en taquilla."
        icono="alerta"
      />
    );
  } else if (seatMode) {
    centro = (
      <div className={styles.saMap}>
        <PosSeatMap
          eventId={eventId}
          mapData={mapData}
          selected={selectedSeats}
          focusOfferIds={focusOfferIds}
          focusKey={String(focusKey)}
          globo={false}
          onToggle={tocarButaca}
          offers={mapOffers}
        />
      </div>
    );
  } else if (hasMap) {
    // «Mejor disponible» con el recinto a la vista (maqueta aprobada): lo apartado se marca en el plano y se dice
    // la fila y los asientos; antes el plano desaparecía y quedaba una frase sobre negro.
    const vivas = holdIds.length ? asignadas : sugeridas;
    centro = (
      <div className={styles.saMap}>
        <PosSeatMap
          eventId={eventId}
          mapData={mapData}
          selected={vivas}
          focusOfferIds={focusOfferIds}
          focusKey={String(focusKey)}
          onToggle={(id, seatOfferId) => {
            previaTurno.current++;
            alQuitar(() => {
              setAsignadas([]);
              setPickSeats(true);
              cambiarButaca(id, seatOfferId);
            });
          }}
          offers={mapOffers}
        />
      </div>
    );
  } else {
    centro = <SeccionesV5 secciones={secciones} onElegir={selectOffer} />;
  }

  return (
    <PosShell
      title={
        stage === 'ZONE' ? 'Sección' : stage === 'EVENT' || stage === 'DONE' ? 'Función' : 'Venta'
      }
      backHref="/venta"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      hotkeysEnabled={
        !pendingAuth && !totalAsk && !confirmando && !sinRedGuardada && !(SISTEMA && congelada)
      }
      variant={SISTEMA ? 'sistema' : 'v5'}
      eventHue={eventHue}
      evento={
        conFuncion && event
          ? {
              titulo: event.title,
              // Barra (maqueta): «Sáb 2 ene · 21:00», sin el «de» para que quepa el recinto.
              detalle: whenLabel(event).replace(/(\d) de /, '$1 '),
              lugar: event.venue?.name ?? undefined,
              onCambiar: changeEvent,
            }
          : null
      }
      hints={hints}
      footNote="Cortesía y descuento piden el PIN de un gerente"
    >
      {VentaSistema ? (
        <Suspense fallback={null}>
          <VentaSistema m={modelo()} />
        </Suspense>
      ) : (
        <div
          className={styles.venta}
          data-con-funcion={conFuncion ? '' : undefined}
          data-modo={hasMap && pickSeats ? 'plano' : 'mejor'}
          data-apartado={holdIds.length ? '' : undefined}
        >
          {offline ||
          noShift ||
          retryNotice ||
          (hayCobroSinCerrar && !loading) ||
          avisoApartado ||
          lugarPerdido ? (
            <div className={styles.avisos}>
              {lugarPerdido ? (
                <p
                  className={`${styles.aviso} ${styles.avisoMal}`}
                  role="alert"
                  data-aviso-perdido=""
                >
                  Se perdió el lugar: el apartado venció. Elige los lugares de nuevo.
                </p>
              ) : null}
              {avisoApartado ? (
                <div className={styles.aviso} role="status" data-aviso-apartado="">
                  <span>{avisoApartado.texto}</span>
                  {avisoApartado.renovable ? (
                    <button type="button" disabled={renovando} onClick={() => void renovar(true)}>
                      Más tiempo
                    </button>
                  ) : null}
                </div>
              ) : null}
              {offline ? (
                <p className={styles.aviso} role="status">
                  Sin red. La venta queda guardada en este equipo y el folio dirá «En cola».
                </p>
              ) : null}
              {retryNotice || (hayCobroSinCerrar && !loading) ? (
                <div className={`${styles.aviso} ${styles.avisoMal}`} role="alert">
                  <span>
                    {retryNotice ??
                      'Hay un cobro sin cerrar. Repítelo con la misma venta o revísalo con un supervisor.'}
                  </span>
                  {hayCobroSinCerrar ? (
                    <button type="button" onClick={() => setPendingAuth('REVISION')}>
                      Revisar con supervisor
                    </button>
                  ) : null}
                  {retryNotice ? (
                    <button type="button" onClick={() => setRetryNotice(null)}>
                      Entendido
                    </button>
                  ) : null}
                </div>
              ) : null}
              {noShift ? (
                <div className={`${styles.aviso} ${styles.avisoMal}`} role="alert">
                  <span>
                    <strong>No hay turno abierto.</strong> Abre turno con tu fondo antes de vender:
                    así el corte cuadra.
                  </span>
                  <button type="button" onClick={() => router.push('/login')}>
                    Abrir turno
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className={styles.cuerpo}>
            {conFuncion ? null : (
              <FuncionesV5
                events={events}
                loading={eventsLoading}
                eligiendo={stage === 'EVENT' || !event}
                filtradas={filteredEvents}
                filter={filter}
                onFilter={setFilter}
                filterRef={filterRef}
                selectedId={eventId}
                onSelect={(row) => selectEvent(row as EventRow)}
                onCambiar={changeEvent}
                whenLabel={whenLabel}
                totalButacas={seatInfo.size || null}
              />
            )}

            <SalaV5
              sinTitulo={conFuncion}
              titulo={salaTitulo}
              detalle={detalleSala}
              chips={chips}
              miga={(() => {
                const f =
                  hasMap && focusFamily ? familias.find((x) => x.key === focusFamily) : null;
                if (!f) return null;
                const fc = chipFamilias.find((x) => x.key === f.key);
                return {
                  detalle: [
                    f.nombre,
                    fc ? libresTxt(fc.libres) : null,
                    fc ? `${fc.min !== fc.max ? 'desde ' : ''}${formatTicketAmount(fc.min)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  onVolver: () => {
                    setFocusFamily('');
                    setFocusKey((k) => k + 1);
                  },
                };
              })()}
              onChip={(key) => {
                if (key === '__todas') {
                  setZonaLibre(true);
                  setFocusFamily('');
                  setFocusKey((k) => k + 1);
                  return;
                }
                if (hasMap) {
                  const f = familias.find((x) => x.key === key);
                  // Una zona elegida en los chips manda sobre «Cualquier zona».
                  if (f) {
                    setZonaLibre(false);
                    if (!pickSeats) setMejorActivo(true);
                    pickFamily(f);
                  }
                } else {
                  setFocusFamily((cur) => (cur === key ? '' : key));
                }
              }}
              modo={undefined}
              barra={hasMap ? null : barra}
            >
              {centro}
            </SalaV5>

            <CobroV5
              etapa={stage}
              enVenta={inSale}
              metodo={method}
              onMetodo={onMetodo}
              boletos={ticketCount}
              renglon={`${ticketCount} × ${offerName(offer)}`}
              detalle={seatMode && selectedSeats.length ? seatResumen.filas : ''}
              asientos={(seatMode ? selectedSeats : holdIds.length ? asignadas : []).map((id) => ({
                id,
                texto: `${offerName(offer)} · ${textoAsiento(seatInfo.get(id) ?? { id })}`,
                tarifa: zoneTypes.length ? '' : 'General',
                precio: unitPrice,
              }))}
              ultimaVenta={ultimaVenta}
              mejor={
                hasMap && !pickSeats && stage !== 'EVENT' && stage !== 'DONE'
                  ? {
                      cantidad: qty,
                      onMenos: () => cambiarCantidad((q) => Math.max(1, q - 1)),
                      onMas: () => cambiarCantidad((q) => Math.min(20, q + 1)),
                      zonas: offers
                        .filter((o) => o.remainingQuantity !== 0 && o.isAvailable !== false)
                        .map((o) => ({
                          id: o.id,
                          nombre: `${offerName(o)} · ${formatTicketAmount(Number(o.basePrice))}`,
                        })),
                      zonaId: zonaLibre ? '' : (offer?.id ?? ''),
                      onZona: (id) => {
                        if (!id) {
                          setZonaLibre(true);
                          if (mejorZona) selectOffer(mejorZona.id);
                          return;
                        }
                        setZonaLibre(false);
                        setMejorActivo(true);
                        selectOffer(id);
                      },
                      asignan: asignanTxt,
                      sugerido: !holdIds.length,
                      aviso: avisoLugares,
                      buscando: !asignanTxt && stage === 'TICKETS',
                      onPlano: togglePick,
                    }
                  : null
              }
              onQuitarAsiento={
                seatMode
                  ? (id) => alQuitar(() => setSelectedSeats((prev) => prev.filter((x) => x !== id)))
                  : undefined
              }
              onSoltar={
                !seatMode && holdIds.length ? () => alQuitar(() => setAsignadas([])) : undefined
              }
              subtotal={subtotal}
              extras={extras}
              due={due}
              tipos={zoneTypes}
              tipoCant={typeQty}
              tiposContados={typedCount}
              onTipo={(id, n) => setTypeQty((prev) => ({ ...prev, [id]: n }))}
              tipoError={typeError}
              compradorAbierto={buyerOpen}
              onComprador={() => setBuyerOpen((v) => !v)}
              nombre={buyerName}
              correo={buyerEmail}
              telefono={buyerPhone}
              onNombre={setBuyerName}
              onCorreo={setBuyerEmail}
              onTelefono={setBuyerPhone}
              descuentoAbierto={discountUnlocked}
              codigo={promoCode}
              onCodigo={setPromoCode}
              onDescuento={() => setPendingAuth('DISCOUNT')}
              recibido={cashReceived}
              onRecibido={(v) => {
                if (stage === 'TICKETS') setStage('TENDER');
                setCashReceived(v);
              }}
              cash={cash}
              billetes={quickCash}
              onBillete={(monto) => {
                if (stage === 'TICKETS') setStage('TENDER');
                setCashReceived(String(monto));
              }}
              onTecla={pressPad}
              parteEfectivo={cashPart}
              onParteEfectivo={setCashPart}
              esperandoTarjeta={cardWaiting}
              autorizada={Boolean(managerPin)}
              motivo={compReason}
              onMotivo={setCompReason}
              ultimoCambio={lastChange}
              apartadoAviso={releaseAsk}
              razon={chargeReason}
              puedeCobrar={canCharge}
              cobrando={loading}
              onCobrar={() => void cobrar()}
              cobrarRef={chargeRef}
              resumenBarra={
                inSale && ticketCount > 0
                  ? (() => {
                      const ids = seatMode ? selectedSeats : holdIds.length ? asignadas : [];
                      const g = ids.length
                        ? resumirSeleccion(ids.map((id) => seatInfo.get(id) ?? { id })).globo
                        : '';
                      return `${ticketCount} × ${offerName(offer)}${g ? ` · ${g.replace(' · ', ' ')}` : ''}`;
                    })()
                  : 'Sin venta en curso'
              }
              recibo={receipt}
              folio={chargedLine}
              onNueva={() => reset()}
              onImprimir={() => receipt && printBrowserReceipt(receipt)}
            />
          </div>

          {toast ? (
            <p className={styles.toast} role="status">
              {toast}
            </p>
          ) : null}
        </div>
      )}

      {confirmando ? (
        <ConfirmarCobroDialog
          resumen={resumenDeCobro()}
          onConfirm={confirmarCobro}
          onCancel={cancelarConfirmacion}
        />
      ) : null}
      {escudo ? <div className={styles.escudo} data-escudo="" aria-hidden="true" /> : null}

      <VentaSinRedDialog
        venta={sinRedGuardada}
        onClose={() => setSinRedGuardada(null)}
        onVerPendientes={() => {
          setSinRedGuardada(null);
          router.push('/corte#por-revisar');
        }}
      />

      <TotalChangedDialog
        prompt={totalAsk?.prompt ?? null}
        onConfirm={confirmTotal}
        onCancel={cancelTotal}
      />

      <ManagerPinDialog
        open={pendingAuth === 'REVISION'}
        title="Revisar el cobro con supervisor"
        detail={`Se busca la venta${SISTEMA ? '' : ' en el servidor'} por su clave. Solo se libera la caja si no quedó; lo cobrado pasa a devoluciones. Queda registrado quién lo revisó.`}
        confirmLabel="Revisar"
        onCancel={() => setPendingAuth(null)}
        onConfirm={revisarConSupervisor}
      />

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
