'use client';

import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { Suspense, forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { formatEventDate, formatTicketAmount, formatTime } from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { networkError, readApiError, type ApiErrorInfo } from '@/lib/api-errors';
import { authHeaders, getStoredUser } from '@/lib/auth';
import {
  checkoutFingerprint,
  clearCheckoutAttempt,
  getCheckoutIdempotencyKey,
  registrarOrdenDeIntento,
  soltarIntentoDeOrden,
} from '@/lib/checkout-attempt';
import { useCartStore } from '@/lib/cart-store';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { enviarOrden } from '@/lib/tienda/reintento-orden';
import { peekGuestSessionId } from '@/components/seatmap/session';
import { decidirOrdenRepetida } from '@/lib/tienda/orden-repetida';
import {
  ACCION_ACCESO_OCUPADO_REVISAR,
  ORDER_ACCESS_BUSY,
  destinoAccesoOcupado,
  destinoDeCompra,
} from '@/lib/tienda/conflicto-orden';
import {
  orderPath,
  readStoredOrderAccessToken,
  saveOrderAccessToken,
  saveOrderDeviceToken,
} from '@/lib/order-access';
import { describeSeats, seatSummaryLines } from '@/components/seatmap/seat-labels';
import { conCandado, crearCandado } from '@/lib/tienda/candado';
import {
  formatCountdown,
  isDeferredMethod,
  paymentWindowNotice,
  secondsUntil,
  type PaymentMethodId,
} from '@/lib/payment-window';
import { releaseHolds } from '@/lib/release-holds';
import {
  consultarApartado,
  renovarApartado,
  vigiaDeRenovacion,
} from '@/lib/tienda/apartado-servidor';
import p from './pago.module.scss';
import t from '@/components/tienda/tienda.module.scss';
import { Icono } from '@/components/tienda/Icono';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { ArteEvento as ArteImagen } from '@/components/tienda/ArteEvento';
import { tonoDe, type ArteEvento } from '@/lib/tienda/arte';
import { inicialesDe, lineasDeCotizacion, precioPorBoleto } from '@/lib/tienda/cotizacion';
import {
  fetchCartPricingResult,
  methodPrice,
  pricingTotal,
  sameTotal,
  type BuyerTypeLine,
  type CartPricing,
  FORMA_DE_PAGO_POR_OMISION,
} from '@/lib/pricing';
import { BuyerTypePicker, type PickerLine, type PublicBuyerType } from './BuyerTypePicker';
import { clearAffiliateRef, getAffiliateRefForEvent } from '@/lib/affiliate-ref';
import { embeddablePaymentUrl } from '../orders/[publicId]/EmbeddedPaymentPanel';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type PaymentAction = {
  gateway: string;
  intentId: string;
  redirectUrl?: string;
  reference?: string;
  metadata?: {
    type?: string;
    clabe?: string;
    concept?: string;
    demo?: boolean;
  };
  status: string;
};

type CreatedOrder = {
  publicId: string;
  /** Se entrega UNA sola vez, aquí. Es la credencial del comprador invitado. */
  accessToken?: string;
  /** Pase de este navegador para ver el QR sin pedir código (orders/order-device.ts). */
  deviceToken?: string;
  totalAmount?: string;
  currency?: string;
  expiresAt?: string;
  paymentAction?: PaymentAction;
  /** Solo al repetir una llave: el API devuelve la orden (sin prueba de dueño, solo lo mínimo) y `replayed: true`. */
  status?: string;
  replayed?: boolean;
};

type GatewayInfo = {
  settlement: string;
  demo: boolean;
  mode?: 'demo' | 'live';
  productionReady?: boolean;
  buyerNote?: string;
  accountClabeMasked?: string | null;
  methods?: string[];
};

function isCheckoutMethod(value: unknown): value is PaymentMethodId {
  return value === 'CARD' || value === 'SPEI' || value === 'OXXO';
}

/**
 * Sin lista, solo tarjeta: SPEI y OXXO dependen de la pasarela (hoy solo Banorte los
 * ofrece) y prometerlos sin confirmación lleva a un cobro que no puede hacerse.
 * Una lista vacía es una organización que los apagó.
 */
function readOffered(data: GatewayInfo | null): PaymentMethodId[] {
  if (!data || !Array.isArray(data.methods)) return ['CARD'];
  return data.methods.filter(isCheckoutMethod);
}

const METHODS: { id: PaymentMethodId; label: string; detail: string; when: string }[] = [
  {
    id: 'CARD',
    label: 'Tarjeta de crédito o débito',
    detail: 'Visa o Mastercard',
    when: 'Al instante',
  },
  {
    id: 'SPEI',
    label: 'Transferencia SPEI',
    detail: 'Desde tu banco',
    when: 'Hasta 12 h',
  },
  {
    id: 'OXXO',
    label: 'Efectivo en OXXO',
    detail: 'Paga en tienda con referencia',
    when: 'Hasta 24 h',
  },
];

/** Aviso de expiración con dos minutos de margen; suficiente para reaccionar. */
type FieldErrors = { name?: string; email?: string; phone?: string };

function validate(name: string, email: string, phone: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!name.trim()) errors.name = 'Escribe el nombre en el boleto.';
  else if (name.trim().length > 120) errors.name = 'El nombre no puede pasar de 120 caracteres.';

  const cleanEmail = email.trim();
  if (!cleanEmail) errors.email = 'Escribe el correo.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail))
    errors.email = 'Ese correo no parece válido.';

  const cleanPhone = phone.replace(/[\s()-]/g, '');
  if (cleanPhone && !/^\+?\d{10,15}$/.test(cleanPhone))
    errors.phone = 'Si trae teléfono, son 10 a 15 dígitos.';

  return errors;
}

/** Campo de texto de la tienda: etiqueta arriba, error debajo y ligado por `aria-describedby`. */
const Campo = forwardRef<
  HTMLInputElement,
  {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
    type?: string;
    autoComplete?: string;
    placeholder?: string;
  }
>(function Campo(
  { id, label, value, onChange, error, type = 'text', autoComplete, placeholder },
  ref
) {
  return (
    <div className={p.campo} data-error={error ? '' : undefined}>
      <label htmlFor={id}>{label}</label>
      <input
        ref={ref}
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});

/** La prueba de que el apartado es de quien pregunta: la sesión de invitado y, con cuenta, su token. */
function cabecerasDelApartado(): Record<string, string> {
  const sesion = peekGuestSessionId();
  return {
    ...(sesion ? { 'x-session-id': sesion } : {}),
    ...(authHeaders() as Record<string, string>),
  };
}

function CheckoutForm() {
  const params = useSearchParams();
  const router = useRouter();
  const eventId = params.get('eventId') ?? '';
  const offerId = params.get('offerId') ?? '';
  const urlHoldIds = useMemo(
    () => (params.get('holdIds') ?? '').split(',').filter(Boolean),
    [params]
  );
  const rawCart = useCartStore((s) => s.items.find((i) => i.eventId === eventId));
  const removeFromCart = useCartStore((s) => s.removeAt);
  const guardarVencimiento = useCartStore((s) => s.setExpiry);
  const cartIndex = useCartStore((s) => s.items.findIndex((i) => i.eventId === eventId));

  const cartItem = rawCart
    ? {
        ...rawCart,
        lines: rawCart.lines?.length
          ? rawCart.lines
          : rawCart.offerId && rawCart.holdIds
            ? [
                {
                  offerId: rawCart.offerId,
                  holdIds: rawCart.holdIds,
                  seatLabels: rawCart.seatLabels,
                  quantity: rawCart.holdIds.length,
                  lineTotal: rawCart.lineTotal,
                },
              ]
            : [],
      }
    : null;
  const orderLines = cartItem?.lines?.length
    ? cartItem.lines
    : offerId && urlHoldIds.length
      ? [
          {
            offerId,
            holdIds: urlHoldIds,
            quantity: urlHoldIds.length,
            offerName: undefined,
            seatLabels: undefined,
          },
        ]
      : [];
  const holdIds = orderLines.flatMap((l) => l.holdIds);
  const cartExpires = cartItem?.expiresAt;
  // El reloj es el del servidor (lib/tienda/apartado-servidor.ts): la URL o el carrito pueden traer uno viejo.
  const [relojServidor, setRelojServidor] = useState<string | null>(null);
  /** El servidor ya rechazó estos lugares al pagar: ninguna consulta los revive en pantalla. */
  const apartadoRechazado = useRef(false);
  const expiresAt = relojServidor || params.get('expiresAt') || cartExpires || null;

  const [holdExpired, setHoldExpired] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [showErrors, setShowErrors] = useState(false);
  const [promo, setPromo] = useState('');
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [promoValid, setPromoValid] = useState(false);
  const [promoChecking, setPromoChecking] = useState(false);
  const [method, setMethod] = useState<PaymentMethodId>(FORMA_DE_PAGO_POR_OMISION);
  /** Meses sin intereses (solo tarjeta y total ≥ umbral). Viaja al PaymentIntent. */
  const [installments, setInstallments] = useState<number>(1);
  /** Meses elegidos solo cuentan con tarjeta y más de 1; lo que se cotiza, se cobra y marca la llave del intento. */
  const msiElegido = method === 'CARD' && installments > 1 ? installments : undefined;
  /** Hay sesión iniciada: el comprador se ve como tarjeta y los campos se abren con «Editar». */
  const [cuenta, setCuenta] = useState(false);
  const [editarDatos, setEditarDatos] = useState(false);
  const [tono, setTono] = useState({ h: 38, k: 1 });
  const [tiempoInicial, setTiempoInicial] = useState(0);
  const [loading, setLoading] = useState(false);
  /** Un solo cobro a la vez para «Pagar», «Reintentar» y el envío del formulario (lib/tienda/candado.ts). */
  const [candadoCobro] = useState(crearCandado);
  const [pricing, setPricing] = useState<CartPricing | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  /** Total que el comprador tiene delante; nunca se cobra otro sin confirmar. */
  const [quotedTotal, setQuotedTotal] = useState<number | null>(null);
  const [priceChange, setPriceChange] = useState<{ from: number; to: number } | null>(null);
  /**
   * Total que el servidor dijo (409 `ORDER_TOTAL_CHANGED`) y el comprador ya vio. Mientras esté puesto es el importe
   * aprobado: se manda como `expectedTotal` y no se vuelve a discutir contra la cotización, que pudo salir distinta.
   */
  const [totalServidor, setTotalServidor] = useState<number | null>(null);
  const [failure, setFailure] = useState<ApiErrorInfo | null>(null);
  /** Una compra propia sigue en curso (el API la devolvió por llave repetida o en el 409 de lugares): «Continuar mi compra». */
  const [compraEnProceso, setCompraEnProceso] = useState<{ href: string; externo: boolean } | null>(
    null
  );
  /** Los lugares los tiene otra compra que no es de este comprador: lo único que se puede hacer es elegir otros. */
  const [eligeOtros, setEligeOtros] = useState(false);
  // 409 `ORDER_ACCESS_BUSY`: hay un intento anterior en curso que pudo haber cobrado. Lleva a Mis boletos (o a la orden
  // si el API la nombra) y deja «Revisar otra vez» con la misma llave; nunca afirma que no hubo cobro.
  const [accesoOcupado, setAccesoOcupado] = useState<{ href: string; etiqueta: string } | null>(
    null
  );
  const failureRef = useRef<HTMLDivElement>(null);
  // En el teléfono el aviso queda al final de la página y el botón de pagar va fijo abajo: sin esto, un error
  // del servidor no se ve (el botón solo vuelve a decir «Pagar»).
  const expiredRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure && !holdExpired) {
      failureRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [failure, holdExpired]);
  // El servidor dijo que el apartado venció: el aviso de arriba ya trae la salida («Volver al evento»); se lleva a la
  // vista en vez de repetir el mismo mensaje abajo, donde el teléfono se queda tras tocar «Pagar».
  useEffect(() => {
    if (holdExpired) expiredRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [holdExpired]);
  const [gatewayInfo, setGatewayInfo] = useState<GatewayInfo | null>(null);
  const [offered, setOffered] = useState<PaymentMethodId[] | null>(null);
  // Meses sin intereses: solo se ofrecen cuando el API los confirma; sin respuesta no se inventan planes.
  const [msiConfig, setMsiConfig] = useState<{ minTotal: number; plans: number[] } | null>(null);
  const [eventImage, setEventImage] = useState<string | null>(null);
  /**
   * El carrito vive en el navegador: en el servidor siempre está vacío. Sin esperar al montaje, el primer pintado era
   * «No tienes un apartado activo» y un instante después el formulario: la página entera saltaba (CLS).
   */
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const [arte, setArte] = useState<ArteEvento | null>(null);
  const [tick, setTick] = useState(0);

  // ENCARGO08_MSI_FETCH
  useEffect(() => {
    if (!eventId) return;
    const controller = new AbortController();
    const q = encodeURIComponent(eventId);
    fetch(`${API}/payments/msi?eventId=${q}`, { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        const minTotal = Number(data.minTotal);
        const plans = Array.isArray(data.plans)
          ? data.plans.map(Number).filter((n: number) => [1, 3, 6, 9, 12].includes(n))
          : [];
        if (Number.isFinite(minTotal) && minTotal > 0 && plans.length) {
          setMsiConfig({ minTotal, plans });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [eventId]);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const methodRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Prellenado desde la sesión: una sola vez al montar. Leerlo en cada render
  // (como antes) reescribía el campo en cada pulsación y el usuario no podía
  // corregir el nombre heredado de su cuenta.
  useEffect(() => {
    const id = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const storedUser = getStoredUser();
    if (!storedUser) return;
    setCuenta(true);
    const nombre = `${storedUser.firstName} ${storedUser.lastName}`.trim();
    setName((current) => current || nombre);
    setEmail((current) => current || storedUser.email);
    // Sesión sin nombre o sin correo: los campos se abren desde el inicio y siguen abiertos mientras se escribe.
    if (!nombre || !storedUser.email) setEditarDatos(true);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    fetch(`${API}/payments/config${query}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: GatewayInfo | null) => {
        setGatewayInfo(data);
        setOffered(readOffered(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setOffered(['CARD']);
      });
    return () => controller.abort();
  }, [eventId]);

  // Miniatura del evento y tipos de comprador: el carrito no los guarda, la ficha pública sí.
  const cartSlug = rawCart?.slug;
  const [buyerTypes, setBuyerTypes] = useState<PublicBuyerType[]>([]);
  const [zoneInfo, setZoneInfo] = useState<
    Record<string, { name: string; prices: Record<string, number> }>
  >({});
  const [buyerTypeLines, setBuyerTypeLines] = useState<BuyerTypeLine[]>([]);
  const [typeError, setTypeError] = useState<string | null>(null);
  useEffect(() => {
    if (!cartSlug) return;
    const controller = new AbortController();
    fetch(`${API}/discovery/events/${encodeURIComponent(cartSlug)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            image?: string | null;
            bannerImage?: string | null;
            artwork?: ArteEvento | null;
            buyerTypes?: PublicBuyerType[];
            offers?: {
              id: string;
              name?: string;
              zone: string;
              buyerTypePrices?: { buyerTypeId: string; allInPrice: number }[];
            }[];
          } | null
        ) => {
          if (!data) return;
          setEventImage(data.image || data.bannerImage || null);
          setArte(data.artwork ?? null);
          setTono(tonoDe(data.artwork ?? null));
          setBuyerTypes(data.buyerTypes ?? []);
          setZoneInfo(
            Object.fromEntries(
              (data.offers ?? []).map((o) => [
                o.id,
                {
                  name: o.name || o.zone,
                  prices: Object.fromEntries(
                    (o.buyerTypePrices ?? []).map((p) => [p.buyerTypeId, p.allInPrice])
                  ),
                },
              ])
            )
          );
        }
      )
      .catch(() => undefined);
    return () => controller.abort();
  }, [cartSlug]);

  useEffect(() => {
    if (!offered?.length || offered.includes(method)) return;
    setMethod(offered[0]);
  }, [offered, method]);

  const visibleMethods = METHODS.filter((item) => offered?.includes(item.id));

  const linesKey = orderLines.map((l) => `${l.offerId}:${l.holdIds.join(',')}`).join('|');
  const pricingItems = useMemo(
    () =>
      orderLines.map((l) => ({
        offerId: l.offerId,
        quantity: l.holdIds.length || l.quantity || 1,
        // Con sus apartados, la API cotiza lo mismo que va a cobrar: si el precio subió después, vale el que apartó.
        holdIds: l.holdIds,
      })),
    // `linesKey` resume la forma del pedido; recalcular por identidad de array
    // dispararía una petición de precio en cada render.
    [linesKey] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pickerLines: PickerLine[] = useMemo(
    () =>
      pricingItems.map((i) => ({
        offerId: i.offerId,
        quantity: i.quantity,
        zoneName: zoneInfo[i.offerId]?.name ?? 'Tu zona',
        prices: zoneInfo[i.offerId]?.prices ?? {},
      })),
    [pricingItems, zoneInfo]
  );

  // Precio completo desde el primer render de esta pantalla: sin él, el
  // comprador solo vería el subtotal hasta después de teclear sus datos.
  // Con tipos de comprador el servidor decide (y explica) si la combinación vale.
  useEffect(() => {
    if (!eventId || !pricingItems.length) return;
    const controller = new AbortController();
    setPricingLoading(true);
    fetchCartPricingResult(
      API,
      {
        eventId,
        items: pricingItems,
        promotionCode: promoValid ? promo : undefined,
        ...(buyerTypeLines.length ? { buyerTypes: buyerTypeLines } : {}),
        // Una regla de cobro puede depender de la forma de pago o de los meses: se cotiza con lo que se va a cobrar.
        paymentMethod: method,
        ...(msiElegido ? { installments: msiElegido } : {}),
      },
      controller.signal
    )
      .then(({ pricing: data, error }) => {
        if (controller.signal.aborted) return;
        setTypeError(error);
        if (!data) return;
        setPricing(data);
        setQuotedTotal(pricingTotal(data));
        setTotalServidor(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPricingLoading(false);
      });
    return () => controller.abort();
  }, [eventId, pricingItems, promo, promoValid, buyerTypeLines, method, msiElegido]);

  // Se pregunta al entrar y al volver a la pestaña. Con el cobro en curso no: los lugares ya van en la orden.
  const idsApartados = holdIds.join(',');
  useEffect(() => {
    if (!idsApartados || loading) return;
    let vigente = true;
    const preguntar = async () => {
      const estado = await consultarApartado(
        `${API}/inventory/holds/status?ids=${encodeURIComponent(idsApartados)}`,
        cabecerasDelApartado()
      );
      if (!vigente || apartadoRechazado.current) return;
      if (estado.tipo === 'vivo') {
        setRelojServidor(estado.expiresAt);
        guardarVencimiento(eventId, estado.expiresAt);
        setHoldExpired(false);
      }
      if (estado.tipo === 'vencido') setHoldExpired(true);
    };
    const alVolver = () => {
      if (document.visibilityState === 'visible') void preguntar();
    };
    void preguntar();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      vigente = false;
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [idsApartados, loading, eventId, guardarVencimiento]);

  // Lo que mira el vigía cada segundo, sin volver a poner sus escuchas.
  const relojRef = useRef({ vence: Number.NaN, cobrando: false });
  useEffect(() => {
    relojRef.current = {
      vence: expiresAt ? Date.parse(expiresAt) : Number.NaN,
      cobrando: loading,
    };
  }, [expiresAt, loading]);

  // Se renueva solo si la persona sigue activa en el pago: toques, teclado o cambio de campo.
  useEffect(() => {
    if (!idsApartados) return;
    const vigia = vigiaDeRenovacion({
      ahora: () => Date.now(),
      vence: () => relojRef.current.vence,
      enPantalla: () =>
        document.visibilityState === 'visible' &&
        !relojRef.current.cobrando &&
        !apartadoRechazado.current,
      renovar: () =>
        renovarApartado(
          `${API}/inventory/holds/renew`,
          idsApartados.split(','),
          cabecerasDelApartado()
        ),
      alRenovar: (nuevo) => {
        setRelojServidor(nuevo);
        guardarVencimiento(eventId, nuevo);
      },
      alVencer: () => setHoldExpired(true),
    });
    const toco = () => vigia.huboActividad();
    const gestos = ['pointerdown', 'keydown', 'input', 'change'];
    for (const gesto of gestos) document.addEventListener(gesto, toco, true);
    const cada = window.setInterval(() => void vigia.latido(), 1000);
    return () => {
      window.clearInterval(cada);
      for (const gesto of gestos) document.removeEventListener(gesto, toco, true);
    };
  }, [idsApartados, eventId, guardarVencimiento]);

  // Regresar con «atrás» desde la pasarela puede devolver esta página tal como quedó (cobrando, con el candado puesto):
  // al volver, el comprador puede intentar de nuevo.
  useEffect(() => {
    const alVolver = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      candadoCobro.soltar();
      setLoading(false);
    };
    window.addEventListener('pageshow', alVolver);
    return () => window.removeEventListener('pageshow', alVolver);
  }, [candadoCobro]);

  async function validatePromo() {
    if (!promo.trim() || !eventId) return;
    setPromoMsg(null);
    setPromoChecking(true);
    try {
      const res = await fetch(`${API}/campaigns/validate-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: promo.trim(), eventId, userId: email.trim() || 'guest' }),
      });
      // La API contesta 200 con `{ valid: false, reason }` cuando el código no existe o no aplica: sin leer el
      // cuerpo, un código falso salía como «aplicado» (auditoría de procesos, 20-12-2026).
      const data = (await res.json().catch(() => null)) as {
        valid?: boolean;
        reason?: string;
      } | null;
      if (res.ok && data?.valid !== false) {
        setPromoValid(true);
        setPromoMsg('Código aplicado. El total de abajo ya lo incluye.');
      } else {
        setPromoValid(false);
        setPromoMsg(
          data?.reason && data.reason !== 'Código inválido'
            ? `${data.reason}.`
            : 'Ese código no existe o no aplica a esta función.'
        );
      }
    } catch {
      setPromoValid(false);
      setPromoMsg('No pudimos validar el código. Revisa tu conexión.');
    } finally {
      setPromoChecking(false);
    }
  }

  /** Lleva el foco al primer campo con error (WCAG 2.2: 3.3.1 / 3.3.3). */
  const focusFirstError = useCallback((errors: FieldErrors) => {
    if (errors.name) nameRef.current?.focus();
    else if (errors.email) emailRef.current?.focus();
    else if (errors.phone) phoneRef.current?.focus();
  }, []);

  /** Flechas dentro del radiogroup, como pide el patrón ARIA de radios. */
  function onMethodKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const next = (index + (forward ? 1 : -1) + visibleMethods.length) % visibleMethods.length;
    setMethod(visibleMethods[next].id);
    methodRefs.current[next]?.focus();
  }

  /** «Editar» abre los campos; «Listo» solo los pliega si lo escrito es válido (si no, deja ver el error). */
  function alternarDatos() {
    if (!editarDatos) {
      setEditarDatos(true);
      return;
    }
    const errors = validate(name, email, phone);
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setShowErrors(true);
      focusFirstError(errors);
      return;
    }
    setEditarDatos(false);
  }

  function handleHoldExpired() {
    apartadoRechazado.current = true;
    setHoldExpired(true);
    // Sin lugares apartados ninguna llave de este pago puede volver a servir.
    clearCheckoutAttempt();
    // El hold ya no vale en el servidor: dejar la entrada en el carrito solo
    // sirve para que el comprador vuelva a chocar contra el mismo 400.
    if (cartIndex >= 0) removeFromCart(cartIndex);
  }

  async function pay() {
    await conCandado(candadoCobro, cobrar);
  }

  /**
   * El cobro. Regresa `true` solo cuando la orden quedó creada y la página va a navegar (pasarela o página de la
   * orden): ahí el candado y «Procesando…» se quedan puestos, porque un toque de más, o volver con «atrás», no debe
   * abrir otra orden sobre los mismos asientos. (La llave del intento se conserva por huella: ver checkout-attempt.)
   */
  async function cobrar(): Promise<boolean> {
    let navega = false;
    const errors = validate(name, email, phone);
    setFieldErrors(errors);
    setShowErrors(true);
    if (Object.keys(errors).length) {
      // Con sesión los campos pueden estar plegados: se abren y se montan antes de llevarles el foco.
      flushSync(() => setEditarDatos(true));
      focusFirstError(errors);
      return false;
    }

    setLoading(true);
    setFailure(null);
    setCompraEnProceso(null);
    setEligeOtros(false);
    setAccesoOcupado(null);
    try {
      // Reconsulta del precio pegada al cobro: entre que se pintó el resumen y
      // este clic pudo cambiar el precio dinámico o caducar la promoción.
      // Cobrar un importe distinto del mostrado sin decirlo es lo que no se
      // puede hacer, así que se muestra el cambio y se exige un segundo clic.
      const { pricing: fresh, error: freshTypeError } = await fetchCartPricingResult(API, {
        eventId,
        items: pricingItems,
        promotionCode: promoValid ? promo : undefined,
        ...(buyerTypeLines.length ? { buyerTypes: buyerTypeLines } : {}),
        paymentMethod: method,
        ...(msiElegido ? { installments: msiElegido } : {}),
      });
      if (freshTypeError) {
        // Mismo 400 que daría la orden: se corrige antes de cobrar.
        setTypeError(freshTypeError);
        setLoading(false);
        return false;
      }
      // Importe que el comprador vio y aprobó: contra él se compara una orden que el servidor devuelva por repetición.
      let totalAprobado: number | null = priceChange ? priceChange.to : quotedTotal;
      if (fresh) {
        const freshTotal = pricingTotal(fresh);
        setPricing(fresh);
        if (totalServidor != null && priceChange && sameTotal(priceChange.to, totalServidor)) {
          // El servidor ya dijo cuánto cuesta esta compra y el comprador lo vio y volvió a tocar «Pagar»: ese es el
          // importe aprobado (la cotización pudo salir distinta y no se discute otra vez en círculo).
          totalAprobado = totalServidor;
        } else {
          // Con una confirmación pendiente, el importe aprobado es el de la
          // confirmación: si volvió a moverse entre los dos clics hay que
          // preguntar otra vez, no cobrar el tercero en silencio.
          const approved = priceChange ? priceChange.to : (quotedTotal ?? freshTotal);
          setQuotedTotal(freshTotal);
          if (!sameTotal(approved, freshTotal)) {
            setPriceChange({ from: approved, to: freshTotal });
            setLoading(false);
            return false;
          }
          totalAprobado = freshTotal;
        }
      }
      setPriceChange(null);

      const fingerprint = checkoutFingerprint({
        eventId,
        holdIds,
        paymentMethod: method,
        promotionCode: promoValid ? promo : undefined,
        buyerTypes: buyerTypeLines,
        installments: msiElegido,
      });

      // Cuerpo estricto: el ValidationPipe rechaza con 400 cualquier campo no
      // declarado. `userId` sale del JWT, nunca de aquí. `items` gana sobre
      // `holdIds`/`offerId` en el servidor, así que se manda uno u otro.
      const multiLine = orderLines.length > 1;
      const body: Record<string, unknown> = {
        eventId,
        buyerName: name.trim(),
        buyerEmail: email.trim(),
        paymentMethod: method,
      };
      if (msiElegido) body.installments = msiElegido;
      // Lo que el comprador aprobó en pantalla: si el total real es mayor, el API contesta 409 `ORDER_TOTAL_CHANGED`
      // y no abre ni cobra nada.
      if (totalAprobado != null) body.expectedTotal = Math.round(totalAprobado * 100) / 100;
      if (multiLine) {
        body.items = orderLines.map((l) => ({ offerId: l.offerId, holdIds: l.holdIds }));
      } else {
        body.holdIds = holdIds;
        const singleOffer = orderLines[0]?.offerId || offerId;
        if (singleOffer) body.offerId = singleOffer;
      }
      if (buyerTypeLines.length) body.buyerTypes = buyerTypeLines;
      const cleanPhone = phone.replace(/[\s()-]/g, '');
      if (cleanPhone) body.buyerPhone = cleanPhone;
      if (promoValid && promo.trim()) body.promotionCode = promo.trim();
      const affiliateRef = getAffiliateRefForEvent(eventId);
      if (affiliateRef) body.affiliateRef = affiliateRef;

      // Mismo cuerpo y misma llave en cada envío: si el API contesta `ORDER_ACCESS_BUSY` (otro intento usa la
      // credencial de esta orden) se repite sola tras ~1 s y no se crea una segunda orden (`enviarOrden`).
      const res = await enviarOrden(() =>
        fetch(`${API}/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Estable por intento: un reintento tras un timeout devuelve la orden
            // ya creada en vez de cobrar dos veces.
            'Idempotency-Key': getCheckoutIdempotencyKey(fingerprint),
            // Prueba de que los lugares son de este comprador (la sesión firmada con la que los apartó): con ella una
            // llave repetida o un 409 de lugares en otra orden le devuelven SU compra.
            ...(peekGuestSessionId() ? { 'x-session-id': peekGuestSessionId() as string } : {}),
            ...authHeaders(),
          },
          body: JSON.stringify(body),
        })
      );

      if (!res.ok) {
        const info = await readApiError(res, 'No se pudo crear la orden');
        const conflicto = info.conflicto;
        if (conflicto?.codigo === 'ORDER_TOTAL_CHANGED') {
          // El total real es mayor que el aprobado: no se creó nada. Se enseña antes y ahora y se pide confirmar.
          setPriceChange({ from: conflicto.esperado, to: conflicto.total });
          setQuotedTotal(conflicto.total);
          setTotalServidor(conflicto.total);
          return false;
        }
        if (conflicto?.codigo === ORDER_ACCESS_BUSY) {
          // Si el API nombra la orden en curso y trae su credencial, se guarda antes de llevar a ella.
          if (conflicto.retomar?.accessToken) {
            saveOrderAccessToken(conflicto.retomar.publicId, conflicto.retomar.accessToken);
          }
          setAccesoOcupado(destinoAccesoOcupado(conflicto.retomar, orderPath));
          setFailure(info);
          return false;
        }
        if (conflicto?.codigo === 'HOLDS_IN_ANOTHER_ORDER') {
          const retomar = conflicto.retomar;
          if (retomar) {
            // Es su propia compra: el API entrega un token nuevo y se guarda ANTES de llevarlo a ella.
            saveOrderAccessToken(retomar.publicId, retomar.accessToken);
            saveOrderDeviceToken(retomar.publicId, retomar.deviceToken);
            setCompraEnProceso(
              destinoDeCompra(
                retomar,
                method,
                (url) => embeddablePaymentUrl(url) != null,
                orderPath
              )
            );
          } else {
            setEligeOtros(true);
          }
          setFailure(info);
          return false;
        }
        setFailure(info);
        if (info.needsNewHold) handleHoldExpired();
        return false;
      }

      const order = (await res.json()) as CreatedOrder;
      // La llave se queda con su huella y se anota de qué orden es: si el comprador regresa y toca «Pagar» con lo
      // mismo (o prueba SPEI y vuelve a tarjeta), el API devuelve ESTA orden en vez de abrir otra sobre los mismos
      // lugares. Solo se suelta si el banco da la orden por fallida (`soltarIntentoDeOrden`).
      registrarOrdenDeIntento(fingerprint, order.publicId);
      // El token vuelve una sola vez. Se archiva ANTES de navegar (o de saltar
      // a la pasarela, que vuelve por una URL que el banco compone y en la que
      // no cabe el token). Repetición de una llave: el API devuelve la orden sin `accessToken` ni `paymentAction`
      // (solo los entrega al crearla) y se usa el token que este navegador ya guardó.
      saveOrderAccessToken(order.publicId, order.accessToken);
      const tokenOrden =
        order.accessToken ?? readStoredOrderAccessToken(order.publicId) ?? undefined;
      // Una orden repetida con un total que ya no es el aprobado: qué hacer depende de su estado, y nunca se le
      // dice «toca pagar otra vez» sobre una compra pagada o con un cobro en marcha (`decidirOrdenRepetida`).
      if (!order.accessToken || order.replayed) {
        const decision = decidirOrdenRepetida(order, totalAprobado);
        const de = Number(order.totalAmount);
        if (decision.tipo === 'ir-a-su-compra') {
          navega = true;
          router.push(orderPath(order.publicId, tokenOrden));
          return true;
        }
        if (decision.tipo === 'sin-cobro') {
          // Pendiente y sin cobro: la llave se queda y no se invita a pagar; primero la API la cancela o la retoma.
          setCompraEnProceso(
            destinoDeCompra(
              {
                publicId: order.publicId,
                accessToken: tokenOrden,
                paymentAction: order.paymentAction,
              },
              method,
              (url) => embeddablePaymentUrl(url) != null,
              orderPath
            )
          );
          setFailure({
            status: 409,
            kind: 'conflict',
            message: `Ya tienes una compra en proceso por ${formatTicketAmount(de)} y el total ahora es ${formatTicketAmount(totalAprobado ?? de)}. Continúa con esa compra para no perder tus lugares.`,
          });
          return false;
        }
        if (decision.tipo === 'reintentar') {
          // Fallida o cancelada: no cobra ni se puede retomar. Se suelta su llave y el siguiente intento es una orden nueva.
          soltarIntentoDeOrden(order.publicId);
          setFailure({
            status: 409,
            kind: 'conflict',
            message: `Tu compra anterior no se completó (era por ${formatTicketAmount(de)}) y ahora el total es ${formatTicketAmount(totalAprobado ?? de)}. Toca pagar otra vez para continuar con el total nuevo.`,
          });
          return false;
        }
      }
      // Este navegador compró: queda confirmado y no se le pide código para ver el QR.
      saveOrderDeviceToken(order.publicId, order.deviceToken);
      clearAffiliateRef();

      const action = order.paymentAction;
      // CentumPay se paga dentro de nuestra página; la dirección la lee de la orden.
      navega = true;
      if (action?.gateway === 'CENTUMPAY' && embeddablePaymentUrl(action.redirectUrl)) {
        router.push(orderPath(order.publicId, tokenOrden, '/pago', { method }));
        return true;
      }
      if (action?.redirectUrl) {
        window.location.href = action.redirectUrl;
        return true;
      }

      if (action) {
        router.push(
          orderPath(order.publicId, tokenOrden, '/pago', {
            method,
            ref: action.reference ?? '',
            clabe: action.metadata?.clabe ?? '',
            concept: action.metadata?.concept ?? '',
          })
        );
        return true;
      }

      router.push(orderPath(order.publicId, tokenOrden));
      return true;
    } catch (e) {
      setFailure(networkError(e));
      return false;
    } finally {
      // Navegando se queda en «Procesando…»; si la navegación no ocurre (bloqueada, o se volvió con «atrás»), el
      // candado se suelta solo a los 30 s o al regresar a la página (efecto `pageshow`).
      if (navega) window.setTimeout(liberarCobro, 30_000);
      else setLoading(false);
    }
  }

  function liberarCobro() {
    candadoCobro.soltar();
    setLoading(false);
  }

  const seatLabels =
    cartItem?.lines?.flatMap((l) => l.seatLabels ?? []) ?? cartItem?.seatLabels ?? [];
  const seatInfo = describeSeats(seatLabels);
  const seatLines = seatSummaryLines(seatLabels);
  const zonas = [
    ...new Set((cartItem?.lines ?? []).map((l) => l.offerName).filter((z): z is string => !!z)),
  ];
  // Zona general: no hay butacas; se dice la zona («General ×3») en vez de inventar números de asiento.
  const zoneLabels =
    seatLabels.length === 0
      ? (cartItem?.lines ?? [])
          .filter((l) => l.offerName)
          .map(
            (l) =>
              `${l.offerName}${(l.quantity ?? l.holdIds.length) > 1 ? ` ×${l.quantity ?? l.holdIds.length}` : ''}`
          )
      : [];
  const total = quotedTotal ?? pricingTotal(pricing);
  const remain = secondsUntil(expiresAt);
  void tick;
  useEffect(() => {
    if (tiempoInicial === 0 && remain > 0) setTiempoInicial(remain);
  }, [remain, tiempoInicial]);
  // El reloj llegó a cero: se marca vencido (lo que antes hacía la barra del apartado) y el aviso se lleva a la vista.
  useEffect(() => {
    if (expiresAt && remain <= 0 && !holdExpired) setHoldExpired(true);
  }, [expiresAt, remain, holdExpired]);
  const expired = holdExpired || (Boolean(expiresAt) && remain <= 0);
  const holdWarn = !expired && Boolean(expiresAt) && remain <= 120;
  const canPay =
    !loading && !expired && holdIds.length > 0 && offered != null && offered.includes(method);
  const deferred = isDeferredMethod(method);
  const payAmount = priceChange ? priceChange.to : total;
  const payLabel = deferred ? 'Generar referencia' : `Pagar ${formatTicketAmount(payAmount)}`;
  const ticketCount = holdIds.length;
  // La fecha y la hora del apartado se leen en la zona del recinto; la nota solo sale si no es Ciudad de México.
  const fecha = cartItem?.startsAt ? formatEventDate(cartItem.startsAt, cartItem.timezone) : null;
  const hora = cartItem?.startsAt ? formatTime(cartItem.startsAt, cartItem.timezone) : null;
  const notaHora = cartItem?.startsAt ? notaDeHora({ timezone: cartItem.timezone }) : null;
  const pagarDeshabilitado = !canPay || !pricing || pricingLoading || !!typeError;
  // El aro del reloj se vacía desde el tiempo que había al abrir esta pantalla.
  const aro = tiempoInicial ? Math.max(0, Math.min(100, (remain / tiempoInicial) * 100)) : 100;

  /**
   * Los lugares los tiene otra compra: no se sueltan (no son de este intento) y se vuelve al evento a elegir otros.
   * El apartado de este comprador se queda hasta que venza solo.
   */
  function elegirOtros() {
    clearCheckoutAttempt();
    if (cartIndex >= 0) removeFromCart(cartIndex);
    router.push(cartItem?.slug ? `/events/${cartItem.slug}` : '/');
  }
  function dropHold() {
    releaseHolds(holdIds);
    clearCheckoutAttempt();
    if (cartIndex >= 0) removeFromCart(cartIndex);
    router.push(cartItem?.slug ? `/events/${cartItem.slug}` : '/');
  }

  const backHref = cartItem?.slug ? `/events/${cartItem.slug}` : '/';

  if (!montado) {
    return (
      <>
        <SiteHeader compact />
        <TiendaRaiz tono={tono}>
          <main
            id="contenido"
            tabIndex={-1}
            className={`${p.pagina} ${p.esperando}`}
            aria-busy="true"
          >
            <span className={t.srOnly} role="status">
              Cargando tu pago…
            </span>
          </main>
        </TiendaRaiz>
      </>
    );
  }

  // Sin apartado no hay nada que pagar: un estado claro con salida, nunca
  // un formulario con «Pagar $0.00».
  if (holdIds.length === 0) {
    return (
      <>
        <SiteHeader />
        <TiendaRaiz tono={tono}>
          <main id="contenido" tabIndex={-1} className={`${t.envoltura} ${p.sinApartado}`}>
            <section className={`${t.tarjeta} ${p.sinApartadoTarjeta}`}>
              <h1>No tienes un apartado activo</h1>
              <p>Elige tus asientos y aquí verás tu pago.</p>
              <Link href="/" className={`${t.btn} ${t.lg} ${t.tinta}`}>
                Ver la cartelera
              </Link>
            </section>
          </main>
        </TiendaRaiz>
      </>
    );
  }

  const showMsi = method === 'CARD' && msiConfig != null && payAmount >= msiConfig.minTotal;
  const msiPlans = msiConfig?.plans ?? [];
  const correoListo = !validate('-', email, '').email;
  const zonasTexto = [
    ...seatInfo.groups.map((group) => group.zone),
    ...zoneLabels.map((z) => z.replace(/ ×\d+$/, '')),
  ];
  const zonaUnica = [...new Set(zonasTexto)];
  // El mismo nombre que en el carrito y en la orden; cuántos son se lee arriba y en la barra.
  const lineaBase = 'Precio de los boletos';
  const iniciales = inicialesDe(name);
  const lineas = lineasDeCotizacion(
    pricing,
    lineaBase,
    `Descuento incluido${promo.trim() ? ` · ${promo.trim().toUpperCase()}` : ''}`
  );
  // El plano dice el precio de cada boleto ya con cargos; aquí se repite para que las dos pantallas cuadren.
  const cadaBoleto = pricing
    ? precioPorBoleto(payAmount, ticketCount, {
        parejos: zonaUnica.length === 1 && buyerTypeLines.length === 0,
        descuento: pricing.discount,
      })
    : null;
  const camposVisibles = !cuenta || editarDatos;
  // El desglose va una vez a la vista: junto al total en pantalla ancha, arriba con la compra en tableta y teléfono.
  const desglose = (
    <dl className={p.lineas}>
      {lineas.length ? (
        lineas.map((linea) => (
          <div key={linea.clave} data-info={linea.informativa ? '' : undefined}>
            <dt>{linea.texto}</dt>
            <dd>{formatTicketAmount(linea.valor)}</dd>
          </div>
        ))
      ) : (
        <div>
          <dt>{lineaBase}</dt>
          <dd>…</dd>
        </div>
      )}
      {cadaBoleto != null ? (
        <div className={p.cadaBoleto}>
          <dt>Cada boleto, con cargos e IVA</dt>
          <dd>{formatTicketAmount(cadaBoleto)}</dd>
        </div>
      ) : null}
    </dl>
  );

  return (
    <>
      <SiteHeader compact />
      <TiendaRaiz tono={tono}>
        <main
          id="contenido"
          tabIndex={-1}
          className={p.pagina}
          data-vencido={expired && !loading ? '' : undefined}
        >
          <div className={`${t.envoltura} ${p.cab}`}>
            <Link
              href={backHref}
              className={`${t.ibtn} ${p.atras}`}
              aria-label="Volver a elegir lugares"
            >
              <Icono nombre="atras" tam={22} />
            </Link>
            <div className={p.cabTxt}>
              <h1>Pago</h1>
              <p className={p.guia}>Revisa tu compra y elige cómo pagar</p>
            </div>
            <ol className={p.pasos} aria-label="Pasos de la compra">
              <li data-ok="">
                <b>
                  <Icono nombre="check" tam={14} />
                </b>
                Asientos
              </li>
              <li data-on="" aria-current="step">
                <b>2</b>Pago
              </li>
              <li>
                <b>3</b>Boletos
              </li>
            </ol>
            <div
              className={p.reloj}
              role="timer"
              aria-label="Tiempo para pagar"
              data-warn={holdWarn ? '' : undefined}
              data-vencido={expired ? '' : undefined}
            >
              <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
                {/* Tienda nueva: con manecillas; un aro solo parecía una opción por marcar. */}
                <path
                  className={p.manecillas}
                  d="M13 8.2V13l3 2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx="13"
                  cy="13"
                  r="10.5"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity=".25"
                  strokeWidth="3"
                />
                <circle
                  cx="13"
                  cy="13"
                  r="10.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  pathLength="100"
                  strokeDasharray={`${aro} 100`}
                  transform="rotate(-90 13 13)"
                />
              </svg>
              <span>
                <small>Te quedan</small>
                <b>{expired ? '00:00' : formatCountdown(remain)}</b>
              </span>
            </div>
          </div>

          {holdWarn ? (
            <div className={t.envoltura}>
              <p className={p.aviso} role="status">
                Quedan menos de 2 minutos de apartado. Termina el pago o tus lugares se liberan.
              </p>
            </div>
          ) : null}
          {expired ? (
            <div className={t.envoltura}>
              <div className={p.alerta} role="alert" ref={expiredRef}>
                <strong>El apartado venció.</strong>
                <span>
                  Tus lugares se liberaron.{' '}
                  {cartItem?.slug ? 'Vuelve al evento' : 'Busca tu evento'} y elige de nuevo.
                </span>
                <Link href={backHref} className={p.alertaLink}>
                  {cartItem?.slug ? 'Volver al evento' : 'Ver la cartelera'}
                </Link>
              </div>
            </div>
          ) : null}

          <div className={`${t.envoltura} ${p.grilla}`}>
            <form
              id="form-pago"
              className={p.form}
              noValidate
              onKeyDown={(event) => {
                // Enter en un campo no cobra: pagar es un toque deliberado en el botón (sobre todo con un cambio de total pendiente).
                if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
                  event.preventDefault();
                }
              }}
              onSubmit={(event) => {
                event.preventDefault();
                if (!pagarDeshabilitado) void pay();
              }}
            >
              {buyerTypes.length && !expired ? (
                <BuyerTypePicker
                  lines={pickerLines}
                  types={buyerTypes}
                  value={buyerTypeLines}
                  onChange={(next) => {
                    setTypeError(null);
                    setBuyerTypeLines(next);
                  }}
                  error={typeError}
                  disabled={loading}
                />
              ) : null}

              {/* Teléfono y tableta: qué se compra, antes de pedir datos. En pantalla ancha lo dice el boleto. */}
              <section className={p.corto} aria-label="Tu compra">
                <h2>{cartItem?.eventTitle ?? 'Tu apartado'}</h2>
                <p>
                  {[fecha, hora ? `${hora} h` : null, cartItem?.venueName]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {[
                  ...seatLines.lines,
                  // Sin fila en la etiqueta («A-1»): la zona y todos en un renglón.
                  ...(seatLines.others.length
                    ? [[...zonas, seatLines.others.join(', ')].join(' · ')]
                    : []),
                  ...(seatLabels.length ? [] : zoneLabels),
                ].map((linea) => (
                  <b key={linea}>{linea}</b>
                ))}
                {seatInfo.note ? (
                  <span className={p.vista}>
                    <Icono nombre="alerta" tam={16} />
                    {seatInfo.note}
                  </span>
                ) : null}
                <div className={p.cortoTotal}>
                  <h3>Resumen</h3>
                  {desglose}
                  <p>
                    <span>Total con cargos e IVA</span>
                    <strong>{pricing ? formatTicketAmount(payAmount) : '…'}</strong>
                  </p>
                </div>
              </section>

              <section className={`${p.tarjeta} ${p.comprador}`} aria-labelledby="datos-title">
                <h2 className={camposVisibles && !cuenta ? p.titulo : t.srOnly} id="datos-title">
                  Tus datos
                </h2>
                {cuenta ? (
                  <div className={p.cuenta}>
                    <span className={p.avatar} aria-hidden="true">
                      {iniciales || '·'}
                    </span>
                    <span className={p.cuentaTxt}>
                      <b>{name.trim() || 'Tu cuenta'}</b>
                      <span>
                        {/* Si no cabe, se parte antes de la arroba y no a media palabra. */}
                        {email.trim().split('@')[0]}
                        <wbr />
                        {email.includes('@') ? `@${email.trim().split('@')[1]}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={p.editar}
                      aria-expanded={camposVisibles}
                      onClick={alternarDatos}
                    >
                      {camposVisibles ? 'Listo' : 'Editar'}
                    </button>
                  </div>
                ) : null}
                {camposVisibles ? (
                  <div className={p.campos}>
                    <Campo
                      ref={nameRef}
                      id="pago-nombre"
                      label="Nombre en el boleto"
                      value={name}
                      autoComplete="name"
                      onChange={(value) => {
                        setName(value);
                        if (showErrors) setFieldErrors(validate(value, email, phone));
                      }}
                      error={showErrors ? fieldErrors.name : undefined}
                    />
                    <Campo
                      ref={emailRef}
                      id="pago-correo"
                      label="Correo"
                      type="email"
                      value={email}
                      autoComplete="email"
                      placeholder="nombre@dominio.com"
                      onChange={(value) => {
                        setEmail(value);
                        if (showErrors) setFieldErrors(validate(name, value, phone));
                      }}
                      error={showErrors ? fieldErrors.email : undefined}
                    />
                    <Campo
                      ref={phoneRef}
                      id="pago-telefono"
                      label="Teléfono (opcional)"
                      type="tel"
                      value={phone}
                      autoComplete="tel"
                      placeholder="10 dígitos"
                      onChange={(value) => {
                        setPhone(value);
                        if (showErrors) setFieldErrors(validate(name, email, value));
                      }}
                      error={showErrors ? fieldErrors.phone : undefined}
                    />
                  </div>
                ) : null}
                {/* La paloma verde solo cuando ya hay un correo bien escrito: con el campo vacío no confirma nada. */}
                <p className={p.destino} data-listo={cuenta || correoListo ? '' : undefined}>
                  <Icono nombre={cuenta || correoListo ? 'paloma' : 'correo'} tam={18} />
                  <span>
                    {cuenta ? (
                      'Tus boletos aparecerán en Mis boletos.'
                    ) : correoListo ? (
                      <>
                        Tu orden queda ligada a {email.trim().split('@')[0]}
                        <wbr />@{email.trim().split('@')[1]}
                      </>
                    ) : (
                      'Tu orden queda ligada al correo que escribas.'
                    )}
                  </span>
                </p>
              </section>

              <section className={p.tarjeta} aria-labelledby="pago-title">
                <h2 className={p.titulo} id="pago-title">
                  Método de pago
                </h2>
                {offered == null ? (
                  <div className={p.esqueleto} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                ) : null}
                {offered != null && visibleMethods.length === 0 ? (
                  <p className={p.suave}>No hay un método de pago disponible para esta función.</p>
                ) : null}
                {visibleMethods.length > 0 ? (
                  <div className={p.metodos} role="radiogroup" aria-labelledby="pago-title">
                    {visibleMethods.map((item, index) => {
                      const active = method === item.id;
                      const precio = methodPrice(pricing, item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          tabIndex={active ? 0 : -1}
                          ref={(element) => {
                            methodRefs.current[index] = element;
                          }}
                          onKeyDown={(event) => onMethodKeyDown(event, index)}
                          onClick={() => setMethod(item.id)}
                          className={p.metodo}
                        >
                          <IconoModulo
                            id={
                              item.id === 'CARD' ? 'tarjeta' : item.id === 'SPEI' ? 'spei' : 'oxxo'
                            }
                            tam={56}
                            className={p.metodoIco}
                          />
                          <span className={p.metodoTxt}>
                            <strong>{item.label}</strong>
                            <small>
                              {precio ? item.when : item.detail}
                              {precio ? null : (
                                <span className={p.cuandoTel}>
                                  {' · '}
                                  {/* «12 h» no se parte al final del renglón. */}
                                  {item.when.replace(/ h$/, '\u00a0h')}
                                  {item.id === 'CARD' ? null : ' para pagar'}
                                </span>
                              )}
                            </small>
                          </span>
                          {precio ? (
                            <span className={p.metodoPrecio}>
                              <strong>{formatTicketAmount(precio.total)}</strong>
                              {precio.saves > 0 ? (
                                <small>Ahorras {formatTicketAmount(precio.saves)}</small>
                              ) : null}
                            </span>
                          ) : (
                            <span className={p.metodoCuando}>
                              {item.when}
                              {item.id === 'CARD' ? null : (
                                <span className={p.paraPagar}> para pagar</span>
                              )}
                            </span>
                          )}
                          <span className={p.radio} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {visibleMethods.length > 0 && !(gatewayInfo?.demo && method === 'CARD') ? (
                  <p className={p.nota}>
                    <Icono nombre="info" tam={18} />
                    {method === 'CARD' ? (
                      // Tienda nueva: aquí no se ven campos de tarjeta, así que se dice dónde se escribe.
                      <span className={p.trasTarjeta}>
                        Los datos de tu tarjeta se escriben en el siguiente paso, en el formulario
                        seguro del procesador de pagos. Tus lugares siguen apartados.
                      </span>
                    ) : null}
                    <span className={method === 'CARD' ? p.notaTarjeta : undefined}>
                      {paymentWindowNotice(method)}
                    </span>
                  </p>
                ) : null}
                {gatewayInfo?.demo ? (
                  <p className={p.demo}>Modo demostración: no se hace ningún cargo.</p>
                ) : null}
                {showMsi ? (
                  <div className={p.msi} role="group" aria-label="Meses sin intereses">
                    <p className={p.subtitulo}>Meses sin intereses</p>
                    <div className={p.msiPlanes}>
                      {msiPlans.map((plan) => {
                        const perMonth = payAmount / plan;
                        const active = installments === plan;
                        return (
                          <button
                            key={plan}
                            type="button"
                            className={p.msiPlan}
                            aria-pressed={active}
                            onClick={() => setInstallments(plan)}
                          >
                            <strong>{plan === 1 ? 'De contado' : `${plan} meses`}</strong>
                            <span>
                              {plan === 1
                                ? formatTicketAmount(payAmount)
                                : `${formatTicketAmount(perMonth)} / mes`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className={`${p.suave} ${p.mesesAntes}`}>
                      Si tu banco no participa, se cobra de contado.
                    </p>
                    {/* Tienda nueva: el aviso sale al elegir meses y dice cuánto sería el cargo. */}
                    {installments > 1 ? (
                      <p className={`${p.suave} ${p.mesesAviso}`} role="status">
                        Si tu banco no acepta {installments} meses, se cobran{' '}
                        {formatTicketAmount(payAmount)} de contado. Confírmalo con tu banco antes de
                        pagar.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className={p.codigo}>
                  <label htmlFor="pago-codigo">
                    <Icono nombre="etiqueta" tam={18} />
                    Código de descuento
                  </label>
                  <input
                    id="pago-codigo"
                    type="text"
                    value={promo}
                    disabled={promoChecking}
                    autoComplete="off"
                    placeholder="Escribe tu código"
                    aria-invalid={promoMsg && !promoValid ? true : undefined}
                    aria-describedby={promoMsg ? 'pago-codigo-msg' : undefined}
                    onChange={(event) => {
                      setPromo(event.target.value.toUpperCase());
                      setPromoValid(false);
                      setPromoMsg(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void validatePromo();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={`${t.btn} ${t.linea} ${t.sm} ${p.codigoBtn}`}
                    disabled={!promo.trim() || promoChecking}
                    onClick={() => void validatePromo()}
                  >
                    {promoChecking ? 'Validando…' : 'Aplicar'}
                  </button>
                </div>
                {promoMsg ? (
                  <p
                    id="pago-codigo-msg"
                    className={promoValid ? p.ok : p.error}
                    role={promoValid ? 'status' : 'alert'}
                  >
                    {promoMsg}
                  </p>
                ) : null}
              </section>

              <section className={`${p.tarjeta} ${p.resumen}`} aria-label="Resumen del pago">
                <h2 className={p.titulo}>Resumen</h2>
                {desglose}
                <div className={p.total}>
                  <span>
                    <b>Total a pagar</b>
                    <small>Incluye cargos e IVA</small>
                  </span>
                  <strong aria-live="polite">
                    {pricing ? formatTicketAmount(payAmount) : '…'}
                  </strong>
                </div>
              </section>

              {priceChange ? (
                <p className={p.aviso} role="status">
                  El total cambió de {formatTicketAmount(priceChange.from)} a{' '}
                  {formatTicketAmount(priceChange.to)}. Toca pagar otra vez para confirmar.
                </p>
              ) : null}
              {failure && !expired ? (
                <div className={p.alerta} role="alert" ref={failureRef}>
                  <span>
                    {failure.kind === 'network'
                      ? 'No se guardó. Revisa la conexión.'
                      : failure.message}
                  </span>
                  {failure.kind === 'network' ? (
                    <button
                      type="button"
                      className={p.alertaLink}
                      disabled={loading}
                      onClick={() => void pay()}
                    >
                      Reintentar
                    </button>
                  ) : compraEnProceso ? (
                    compraEnProceso.externo ? (
                      <a href={compraEnProceso.href} className={p.alertaLink}>
                        Continuar mi compra
                      </a>
                    ) : (
                      <Link href={compraEnProceso.href} className={p.alertaLink}>
                        Continuar mi compra
                      </Link>
                    )
                  ) : accesoOcupado ? (
                    <>
                      <Link href={accesoOcupado.href} className={p.alertaLink}>
                        {accesoOcupado.etiqueta}
                      </Link>
                      <button
                        type="button"
                        className={p.alertaLink}
                        disabled={loading}
                        onClick={() => void pay()}
                      >
                        {ACCION_ACCESO_OCUPADO_REVISAR}
                      </button>
                    </>
                  ) : eligeOtros ? (
                    <button type="button" className={p.alertaLink} onClick={elegirOtros}>
                      Elegir otros
                    </button>
                  ) : null}
                </div>
              ) : null}

              <button
                type="submit"
                className={`${t.btn} ${t.lg} ${t.tinta} ${t.bloque} ${p.pagar}`}
                disabled={pagarDeshabilitado}
              >
                <Icono nombre="candado" tam={20} />
                {loading ? 'Procesando…' : payLabel}
              </button>
              <p className={p.terminos}>
                Al pagar aceptas los <Link href="/terminos">términos de compra</Link> y la{' '}
                <Link href="/terminos#reembolsos">política de reembolso</Link>.
              </p>
              <button type="button" className={p.soltar} onClick={dropHold}>
                Cancelar y liberar asientos
              </button>
            </form>

            <aside className={p.boletoCol} aria-label="Tu boleto">
              <div className={p.boleto}>
                <div className={p.boletoImg}>
                  {eventImage || arte ? (
                    // Con `artwork`, el recorte vertical hecho para esta tarjeta; sin él, la foto de siempre pidiendo
                    // más píxeles (una foto horizontal en un hueco de 5:4 se ampliaba y se veía borrosa).
                    <ArteImagen
                      arte={arte}
                      variante="card"
                      respaldo={eventImage}
                      alt=""
                      prioridad
                      sizes="(max-width: 1100px) 100vw, 420px"
                      sizesRespaldo="(max-width: 1100px) 250vw, 1000px"
                    />
                  ) : (
                    <span className={p.boletoSinImg} aria-hidden="true" />
                  )}
                </div>
                <div className={p.boletoCuerpo}>
                  <h3>{cartItem?.eventTitle ?? 'Tu apartado'}</h3>
                  <dl className={p.boletoDatos}>
                    {fecha ? (
                      <div>
                        <dt>Fecha</dt>
                        <dd>{fecha}</dd>
                      </div>
                    ) : null}
                    {hora ? (
                      <div>
                        <dt>Hora</dt>
                        <dd>
                          {hora}&nbsp;h{notaHora ? ` · ${notaHora}` : ''}
                        </dd>
                      </div>
                    ) : null}
                    {cartItem?.venueName ? (
                      <div className={p.datoRecinto}>
                        <dt>Recinto</dt>
                        <dd>{cartItem.venueName}</dd>
                      </div>
                    ) : null}
                    <div className={p.datoBoletos}>
                      <dt>Boletos</dt>
                      <dd>{ticketCount}</dd>
                    </div>
                    {seatLines.lines.length ? (
                      <div className={p.ancho}>
                        <dt>Asientos</dt>
                        {seatLines.lines.map((linea) => (
                          <dd key={linea}>{linea}</dd>
                        ))}
                      </div>
                    ) : null}
                    {!seatLabels.length && zoneLabels.length
                      ? zoneLabels.map((z) => (
                          <div key={z} className={p.ancho}>
                            <dt>Zona</dt>
                            <dd>{z}</dd>
                          </div>
                        ))
                      : null}
                    {seatLines.others.length ? (
                      <div className={p.ancho}>
                        <dt>Asientos</dt>
                        <dd>{seatLines.others.join(' · ')}</dd>
                      </div>
                    ) : null}
                  </dl>
                  {seatInfo.note ? (
                    <p className={`${p.boletoNota} ${p.vista}`}>
                      <Icono nombre="alerta" tam={16} />
                      {seatInfo.note}
                    </p>
                  ) : null}
                </div>
                <div className={p.corte} aria-hidden="true" />
                <div className={p.boletoPie}>
                  <p>
                    <Icono nombre="candadoLinea" tam={20} />
                    <span>Tu QR se activa al pagar y aparece en Mis boletos.</span>
                  </p>
                  <div className={p.boletoLineas}>{desglose}</div>
                  <div className={p.boletoTotal}>
                    <span>Total</span>
                    <b>{pricing ? formatTicketAmount(payAmount) : '…'}</b>
                  </div>
                  <button
                    type="submit"
                    form="form-pago"
                    className={`${t.btn} ${t.lg} ${t.tinta} ${t.bloque} ${p.pagarLado}`}
                    disabled={pagarDeshabilitado}
                  >
                    {loading ? 'Procesando…' : payLabel}
                  </button>
                  <p className={`${p.terminos} ${p.terminosLado}`}>
                    Al pagar aceptas los <Link href="/terminos">términos de compra</Link> y la{' '}
                    <Link href="/terminos#reembolsos">política de reembolso</Link>.
                  </p>
                </div>
              </div>
            </aside>
          </div>

          {/* Teléfono: el total y «Pagar» siempre a la mano del pulgar. */}
          <div className={`${p.barra} ${t.sobreOscuro}`} aria-label="Pagar">
            <span className={p.barraNum}>
              <small>
                {ticketCount} {ticketCount === 1 ? 'boleto' : 'boletos'} · total
              </small>
              <strong>{pricing ? formatTicketAmount(payAmount) : '…'}</strong>
            </span>
            <button
              type="submit"
              form="form-pago"
              className={`${t.btn} ${t.champ} ${p.barraBtn}`}
              disabled={pagarDeshabilitado}
            >
              {loading ? 'Procesando…' : deferred ? 'Generar referencia' : 'Pagar'}
            </button>
            <p className={p.terminosBarra}>
              Al pagar aceptas los <Link href="/terminos">términos y reembolsos</Link>.
            </p>
          </div>
        </main>
      </TiendaRaiz>
    </>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense>
      <CheckoutForm />
    </Suspense>
  );
}
