'use client';

import { cityIfNew } from '@/lib/venue-place';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import { formatEventDateTime } from '@boletera/ui';
import { ArteEvento } from '@/components/tienda/ArteEvento';
import { Icono, type NombreIcono } from '@/components/tienda/Icono';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { tonoDe, type ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import t from '@/components/tienda/tienda.module.scss';
import { useTenantBrand } from '@/components/TenantBrand';
import { OrderQrCards } from '@/components/OrderQrCards';
import { CabeceraCompra } from '@/components/CabeceraCompra';
import { DesgloseCompra } from '@/components/DesgloseCompra';
import { lineasDeCotizacion } from '@/lib/tienda/cotizacion';
import { SimulateDemoPaymentButton } from '@/components/SimulateDemoPaymentButton';
import { fetchOrderResource, orderPath, resolveOrderAccessToken } from '@/lib/order-access';
import { ordenMuerta, soltarIntentoDeOrden } from '@/lib/checkout-attempt';
import { isDeferredMethod } from '@/lib/payment-window';
import { getStoredUser } from '@/lib/auth';
import { formatMoney } from '@/lib/pricing';
import { formatPolicyDate, orderHasRefund, summarizeRefunds } from '@/lib/refund-policy';
import { DEVUELTA, fraseDevolucion, type Devolucion } from '@/lib/tienda/devolucion';
import { DeferredPaymentPanel } from './DeferredPaymentPanel';

/** El correo del comprador solo se muestra a su dueño (quien abre por enlace no ve correos ajenos). */
function ownEmail(buyerEmail: string | null | undefined): boolean {
  const mine = getStoredUser()?.email?.toLowerCase();
  return Boolean(mine && buyerEmail && mine === buyerEmail.toLowerCase());
}
import { OrderAccessGate } from './OrderAccessGate';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import {
  EventCancelledBanner,
  OrderTimeline,
  RefundStatusPanel,
  type BuyerRefund,
} from './RefundStatusPanel';
import { ResendTicketButton } from './ResendTicketButton';
import { TicketsPdfLink } from './TicketsPdfLink';
import c from './compra.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type OrderTicket = {
  code: string;
  /** La API lo marca (con `code: null`) cuando el boleto ya está a nombre de otra persona. */
  transferred?: boolean;
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
};

type OrderDetail = {
  id: string;
  /** false = abierta solo con el enlace del correo, sin confirmar este teléfono. */
  deviceVerified?: boolean;
  /** Enlace de la taquilla sobre una compra reembolsada, cancelada o ya transferida: solo dice en qué quedó. */
  soloEstado?: boolean;
  todoTransferido?: boolean;
  publicId: string;
  status: string;
  subtotal?: string;
  fees?: string;
  taxAmount?: string;
  discountAmount?: string;
  totalAmount: string;
  currency: string;
  buyerName?: string;
  buyerEmail?: string;
  paymentMethod?: string | null;
  /** Fecha límite real de pago; para OXXO/SPEI son horas, no minutos. */
  expiresAt?: string | null;
  createdAt?: string | null;
  completedAt?: string | null;
  refundedAt?: string | null;
  /**
   * Devoluciones asentadas. Opcional porque `GET /orders/:publicId` todavía no
   * las incluye (el `include` vive en el módulo `orders`); la vista degrada sin
   * ellas y se enciende sola en cuanto lleguen.
   */
  refunds?: BuyerRefund[] | null;
  /** Cancelada con el dinero ya devuelto. */
  devolucion?: Devolucion | null;
  event?: {
    title: string;
    slug: string;
    startsAt: string;
    endsAt?: string | null;
    /** Zona IANA del evento, si la API la manda; sin ella, la hora de México. */
    timezone?: string | null;
    status?: string | null;
    cancelledAt?: string | null;
    venue?: {
      name: string;
      city: string;
      address?: string | null;
      timezone?: string | null;
    } | null;
  } | null;
  items: {
    quantity?: number;
    unitPrice?: string;
    offer?: { name?: string | null; zone?: string } | null;
    /** Tipo de comprador de la partida («Niño»); null = general. */
    buyerTypeName?: string | null;
    tickets: OrderTicket[];
  }[];
  pendingPayment?: {
    reference?: string | null;
    metadata?: {
      clabe?: string;
      concept?: string;
      type?: string;
      reference?: string;
      demo?: boolean;
    } | null;
  } | null;
};

function seatLabel(t: OrderTicket) {
  const parts = [
    t.section,
    t.row ? `Fila\u00a0${t.row}` : null,
    t.seatNumber ? `Asiento\u00a0${t.seatNumber}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function googleCalendarUrl(order: OrderDetail, brandName: string) {
  const ev = order.event;
  if (!ev?.startsAt) return null;
  const start = new Date(ev.startsAt);
  const end = ev.endsAt ? new Date(ev.endsAt) : new Date(start.getTime() + 3 * 60 * 60 * 1000);
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: `Orden ${order.publicId} · Boletos ${brandName}`,
    location: [ev.venue?.name, ev.venue?.address, ev.venue?.city].filter(Boolean).join(', '),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

type LoadState =
  | { phase: 'loading' }
  | { phase: 'ready'; order: OrderDetail }
  | { phase: 'denied'; reason: 'forbidden' | 'verify' | 'not-found' | 'error'; message?: string };

/**
 * Detalle de la orden.
 *
 * Es cliente y no servidor a propósito: las tres credenciales posibles —el
 * `accessToken` del correo, su copia en `localStorage` y el JWT de la sesión—
 * viven en el navegador, así que un render en servidor no puede acreditar nada
 * y recibiría un 403 sistemático para el comprador invitado.
 */
export function OrderDetailClient({ publicId, urlToken }: { publicId: string; urlToken?: string }) {
  const brand = useTenantBrand();
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [gatewayDemo, setGatewayDemo] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  /** Sin esto se dispararía una lectura sin credencial antes de leer el token. */
  const [tokenReady, setTokenReady] = useState(false);
  const [eventImage, setEventImage] = useState<string | null>(null);
  const [arte, setArte] = useState<ArteDelEvento | null>(null);
  const tono = useMemo(() => tonoDe(arte), [arte]);
  const [walletByCode, setWalletByCode] = useState<
    Record<string, { holderName?: string | null; gate?: string | null }>
  >({});

  // El token del enlace se archiva al llegar: la siguiente visita desde este
  // dispositivo ya no depende de tener el correo a mano.
  useEffect(() => {
    setToken(resolveOrderAccessToken(publicId, urlToken));
    setTokenReady(true);
  }, [publicId, urlToken]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/payments/config`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { demo?: boolean } | null) => setGatewayDemo(Boolean(cfg?.demo)))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const load = useCallback(async () => {
    const result = await fetchOrderResource<OrderDetail>(API, publicId, '', token);
    if (result.ok) {
      setState({ phase: 'ready', order: result.data });
      return;
    }
    if (result.forbidden) {
      // Un token del correo guardado y ya vencido no debe tapar el enlace válido que trae la URL.
      if (urlToken && token !== urlToken) {
        setToken(urlToken);
        return;
      }
      // La compra es de su correo, pero falta confirmarlo.
      const reason = result.code === 'EMAIL_NOT_VERIFIED' ? 'verify' : 'forbidden';
      setState({ phase: 'denied', reason });
      return;
    }
    if (result.notFound) {
      setState({ phase: 'denied', reason: 'not-found' });
      return;
    }
    setState({ phase: 'denied', reason: 'error', message: result.message });
  }, [publicId, token, urlToken]);

  useEffect(() => {
    if (!tokenReady) return;
    void load();
  }, [load, tokenReady]);

  // Pago diferido pendiente: el banco acredita minutos u horas después, así que
  // se sondea el estado público (sin PII) hasta que cambie.
  const pendingDeferred =
    state.phase === 'ready' &&
    state.order.status === 'PENDING' &&
    isDeferredMethod(state.order.paymentMethod);

  useEffect(() => {
    if (!pendingDeferred) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch(`${API}/orders/${publicId}/status`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { status?: string };
        if (data.status && data.status !== 'PENDING') void load();
      } catch {
        /* seguimos sondeando */
      }
    }, 10_000);
    return () => clearInterval(id);
  }, [pendingDeferred, publicId, load]);

  // Orden que el banco dio por fallida: su llave de intento ya no sirve y el siguiente «Pagar» abre una orden nueva.
  const estadoOrden = state.phase === 'ready' ? state.order.status : undefined;
  useEffect(() => {
    if (publicId && ordenMuerta(estadoOrden)) soltarIntentoDeOrden(publicId);
  }, [publicId, estadoOrden]);

  // Imagen del evento para el boleto: la orden no la trae, la ficha pública sí.
  const eventSlug = state.phase === 'ready' ? state.order.event?.slug : undefined;
  useEffect(() => {
    if (!eventSlug) return;
    const controller = new AbortController();
    fetch(`${API}/discovery/events/${encodeURIComponent(eventSlug)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            image?: string | null;
            bannerImage?: string | null;
            artwork?: ArteDelEvento | null;
          } | null
        ) => {
          if (!data) return;
          setEventImage(data.image || data.bannerImage || null);
          setArte(data.artwork ?? null);
        }
      )
      .catch(() => undefined);
    return () => controller.abort();
  }, [eventSlug]);

  useEffect(() => {
    if (state.phase !== 'ready' || state.order.status !== 'COMPLETED') return;
    const controller = new AbortController();
    // Misma credencial que el resto de la orden (sesión, enlace y teléfono confirmado). Antes se mandaba el token del
    // enlace como «Bearer» sin ?accessToken: la API lo tomaba por anónimo y contestaba 403 aunque el comprador estuviera
    // dentro.
    void fetchOrderResource<{
      tickets?: { code?: string; holderName?: string | null; gate?: string | null }[];
    }>(API, publicId, '/wallet', token, { signal: controller.signal }).then((res) => {
      if (!res.ok || !res.data?.tickets?.length) return;
      const map: Record<string, { holderName?: string | null; gate?: string | null }> = {};
      for (const t of res.data.tickets) {
        if (t.code) map[t.code] = { holderName: t.holderName ?? null, gate: t.gate ?? null };
      }
      setWalletByCode(map);
    });
    return () => controller.abort();
  }, [state, publicId, token]);

  const envoltura = (children: ReactNode) => (
    <>
      <SiteHeader />
      <TiendaRaiz tono={tono}>{children}</TiendaRaiz>
    </>
  );

  if (state.phase === 'loading') {
    return envoltura(
      <main id="contenido" tabIndex={-1} className={c.pagina}>
        <div className={t.envoltura}>
          {/* Esqueleto, no spinner de página: la estructura ya se ve. */}
          <div className={c.esqueleto} role="status" aria-live="polite">
            <span className="sr-only">Cargando tu orden…</span>
          </div>
        </div>
      </main>
    );
  }

  if (state.phase === 'denied') {
    return (
      <OrderAccessGate
        publicId={publicId}
        reason={state.reason}
        message={state.message}
        onVerified={() => {
          setState({ phase: 'loading' });
          void load();
        }}
      />
    );
  }

  const order = state.order;
  // Enlace de la taquilla: deja ver la compra y confirmar el teléfono, no reenviar ni pedir el reembolso.
  const deTaquilla = token?.startsWith('s1.') ?? false;
  if (order.soloEstado) {
    const texto = order.todoTransferido
      ? 'Los boletos de esta compra ya los tiene otra persona.'
      : order.status === 'REFUNDED'
        ? 'Esta compra se reembolsó: sus boletos ya no permiten la entrada.'
        : 'Esta compra se canceló: sus boletos ya no permiten la entrada.';
    return envoltura(
      <main id="contenido" tabIndex={-1} className={c.pagina}>
        <div className={t.envoltura}>
          <section className={c.tarjeta} aria-labelledby="solo-estado-titulo">
            <h1 id="solo-estado-titulo">{order.event?.title ?? 'Tu orden'}</h1>
            <p>{texto}</p>
            <p className={c.muted}>Orden {order.publicId}</p>
          </section>
        </div>
      </main>
    );
  }
  const tickets = order.items
    .flatMap((i) => i.tickets.map((t) => ({ ...t, buyerTypeName: i.buyerTypeName ?? null })))
    .map((t) => ({
      ...t,
      holderName: walletByCode[t.code]?.holderName ?? null,
      gate: walletByCode[t.code]?.gate ?? null,
    }));
  // Boletos de esta orden que ya tiene otra persona (transferidos o revendidos): no se muestran con QR, pero la orden
  // lo dice para que el total cobrado no parezca de más.
  const heldElsewhere = order.items
    .flatMap((i) => i.tickets)
    .filter((t) => t.transferred || !t.code).length;
  const when = order.event?.startsAt ? new Date(order.event.startsAt) : null;
  const cal = googleCalendarUrl(order, brand.name);
  const pendingMeta = order.pendingPayment?.metadata;
  const completed = order.status === 'COMPLETED';
  const isDemoFlow = gatewayDemo || pendingMeta?.demo === true;
  const method = (order.paymentMethod ?? '').toUpperCase();
  const showDeferred = order.status === 'PENDING' && (method === 'SPEI' || method === 'OXXO');
  const refunded = orderHasRefund(order.status);
  const eventCancelled = order.event?.status === 'CANCELLED';
  const hasBreakdown = order.subtotal != null && order.fees != null && order.taxAmount != null;
  // El precio ya llega con el descuento restado; en una cortesía llega completo y el descuento sí se resta.
  const suma = Number(order.subtotal) + Number(order.fees) + Number(order.taxAmount);
  const yaRestado = Math.abs(suma - Number(order.totalAmount)) < 0.02;
  const renglones = lineasDeCotizacion(
    {
      subtotal: order.subtotal,
      fees: order.fees,
      taxes: order.taxAmount,
      discount: order.discountAmount,
    },
    'Precio de los boletos',
    yaRestado ? 'Descuento incluido' : 'Descuento'
  ).map((linea) => ({
    ...linea,
    valor: `${linea.clave === 'desc' && !yaRestado ? '−' : ''}${formatMoney(linea.valor, order.currency)}`,
  }));
  const reembolso = summarizeRefunds(order.refunds);

  // Lo que dice la etiqueta de arriba: el estado real de la orden, no un texto genérico.
  const estado: { clave: string; texto: string; icono: NombreIcono } = order.devolucion
    ? { clave: 'reembolso', texto: DEVUELTA, icono: 'reembolso' }
    : refunded
      ? {
          clave: 'reembolso',
          texto: reembolso?.status === 'COMPLETED' ? 'Reembolsado' : 'Reembolso en camino',
          icono: 'reembolso',
        }
      : eventCancelled
        ? { clave: 'cancelado', texto: 'Evento cancelado', icono: 'alerta' }
        : completed
          ? { clave: 'pagado', texto: 'Pagado', icono: 'check' }
          : order.status === 'CANCELLED'
            ? // Antes una cancelada caía en «Pendiente», como si todavía se pudiera pagar.
              { clave: 'cancelado', texto: 'Cancelada', icono: 'alerta' }
            : {
                clave: 'pendiente',
                texto: showDeferred ? 'Por pagar' : 'Pendiente',
                icono: 'reloj',
              };
  const vigente = completed && !eventCancelled;
  const titulo = showDeferred ? 'Falta un paso' : vigente ? 'Tus boletos' : 'Tu orden';
  const volver = { href: '/cuenta', etiqueta: 'Ir a Mis boletos' };

  const fila = (icono: NombreIcono) =>
    function Fila({ label, onClick, busy }: { label: string; onClick: () => void; busy: boolean }) {
      return (
        <button type="button" className={c.filaAcc} onClick={onClick} disabled={busy}>
          <i className={c.ib}>
            <Icono nombre={icono} tam={22} />
          </i>
          <span>{label}</span>
          <Icono nombre="chevron" tam={16} />
        </button>
      );
    };
  const filaPdf = fila('pdf');
  const filaReenviar = fila('correo');

  return envoltura(
    <main id="contenido" tabIndex={-1} className={c.pagina}>
      <div className={`${t.envoltura} ${c.cab}`}>
        <CabeceraCompra
          volver={volver}
          titulo={titulo}
          sub={
            <>
              Orden <code>{order.publicId}</code>
              {ownEmail(order.buyerEmail) ? (
                <span className={c.cabCorreo}>{order.buyerEmail}</span>
              ) : null}
            </>
          }
          paso={showDeferred ? 2 : vigente ? 3 : undefined}
        />
      </div>

      {/* Pagada o por pagar: directo al QR o a los datos para pagar; el evento va en el boleto o al lado. */}
      {vigente || showDeferred ? null : (
        <section className={t.envoltura} aria-labelledby="orden-titulo">
          <div className={c.hero}>
            <div className={c.heroArte}>
              <ArteEvento
                arte={arte}
                variante="banner"
                varianteTelefono="card"
                respaldo={eventImage}
                alt=""
                prioridad
                sizes="(max-width: 720px) 100vw, 760px"
              />
            </div>
            <div className={c.heroTxt}>
              <span className={c.estado} data-e={estado.clave}>
                <Icono nombre={estado.icono} tam={16} />
                {estado.texto}
              </span>
              <h2 id="orden-titulo" className={c.heroTit}>
                <span>{order.event?.title ?? titulo}</span>
              </h2>
              {order.devolucion ? (
                <p className={c.heroOrden}>
                  {fraseDevolucion(
                    formatMoney(order.devolucion.monto, order.devolucion.moneda),
                    formatPolicyDate(new Date(order.devolucion.fecha))
                  )}
                </p>
              ) : null}
              {order.event ? (
                <>
                  <ul className={c.heroDatos}>
                    {when ? (
                      <li>
                        <Icono nombre="calendario" tam={18} />
                        {formatEventDateTime(when, zonaDelEvento(order.event))}
                        {notaDeHora(order.event) ? ` · ${notaDeHora(order.event)}` : ''}
                      </li>
                    ) : null}
                    {order.event.venue ? (
                      <li>
                        <Icono nombre="lugar" tam={18} />
                        {order.event.venue.name}
                        {cityIfNew(order.event.venue.name, order.event.venue.city)
                          ? ` · ${order.event.venue.city}`
                          : ''}
                      </li>
                    ) : null}
                    <li>
                      <Icono nombre="recibo" tam={18} />
                      {completed ? 'Pagado' : refunded ? 'Reembolso' : 'Total'} ·{' '}
                      {formatMoney(order.totalAmount, order.currency)}
                    </li>
                  </ul>
                </>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* Lo excepcional va arriba: la cancelación y el dinero de vuelta. */}
      {eventCancelled || refunded || reembolso ? (
        <div className={`${t.envoltura} ${c.avisos}`}>
          <EventCancelledBanner order={order} />
          {deTaquilla ? null : (
            <RefundStatusPanel
              order={order}
              access={{
                apiBase: API,
                publicId: order.publicId,
                accessToken: token,
                onSaved: () => void load(),
                // «Descargar PDF» ya es el primario cuando la orden sigue cobrada.
                primary: !completed,
              }}
            />
          )}
        </div>
      ) : null}

      <div className={`${t.envoltura} ${c.cols}`}>
        <div className={c.izq}>
          {completed ? (
            <OrderQrCards
              publicId={order.publicId}
              accessToken={token}
              onDeviceVerified={() => void load()}
              expectedCount={tickets.length - heldElsewhere || 1}
              seats={tickets}
              holderName={order.buyerName ?? null}
              event={
                order.event
                  ? {
                      title: order.event.title,
                      startsAt: order.event.startsAt,
                      timezone: zonaDelEvento(order.event),
                      venueName: order.event.venue?.name,
                      image: eventImage,
                      arte,
                      slug: order.event.slug,
                    }
                  : null
              }
            />
          ) : null}
          {completed && heldElsewhere > 0 ? (
            <p className={c.nota} role="status">
              {heldElsewhere === 1
                ? '1 boleto de esta orden ya lo tiene otra persona (lo transferiste o lo vendiste).'
                : `${heldElsewhere} boletos de esta orden ya los tiene otra persona (los transferiste o los vendiste).`}
            </p>
          ) : null}

          {showDeferred && (
            <>
              <DeferredPaymentPanel
                method={method as 'SPEI' | 'OXXO'}
                reference={
                  pendingMeta?.reference || order.pendingPayment?.reference || order.publicId
                }
                clabe={pendingMeta?.clabe}
                concept={
                  pendingMeta?.concept ||
                  pendingMeta?.reference ||
                  order.pendingPayment?.reference ||
                  order.publicId
                }
                amount={order.totalAmount}
                currency={order.currency}
                expiresAt={order.expiresAt}
                demo={isDemoFlow}
                onExpire={() => void load()}
              />
              {isDemoFlow && (
                <SimulateDemoPaymentButton
                  orderId={order.id}
                  publicId={order.publicId}
                  accessToken={token}
                />
              )}
            </>
          )}

          {/* Por pagar todavía no hay boletos: «Tus boletos (0)» no decía nada. */}
          {!completed && !(showDeferred && !tickets.length) ? (
            <section className={c.tarjeta}>
              <h2>Tus boletos ({tickets.length})</h2>
              {(refunded || eventCancelled) && (
                <p className={c.ticketsVoidNote}>
                  Estos boletos están cancelados: ya no permiten la entrada. Los dejamos a la vista
                  porque son el comprobante de qué se te devolvió.
                </p>
              )}
              <ul className={c.ticketList}>
                {tickets.map((t) => (
                  <li key={t.code}>
                    <code>{t.code}</code>
                    <span>
                      {seatLabel(t) || 'Entrada general'}
                      {t.buyerTypeName ? ` · ${t.buyerTypeName}` : ''}
                    </span>
                  </li>
                ))}
                {!tickets.length && (
                  <li className={c.muted}>
                    {order.status === 'CANCELLED'
                      ? 'Esta orden se canceló sin emitir boletos.'
                      : 'Los códigos QR aparecerán cuando el pago se confirme.'}
                  </li>
                )}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className={c.der} aria-label="Detalle de la orden">
          {showDeferred && order.event ? (
            <section className={c.tarjeta} aria-labelledby="compra-titulo">
              <h2 id="compra-titulo">{order.event.title}</h2>
              <ul className={c.compraDatos}>
                {when ? (
                  <li>
                    <Icono nombre="calendario" tam={18} />
                    {formatEventDateTime(when, zonaDelEvento(order.event))}
                    {notaDeHora(order.event) ? ` · ${notaDeHora(order.event)}` : ''}
                  </li>
                ) : null}
                {order.event.venue ? (
                  <li>
                    <Icono nombre="lugar" tam={18} />
                    {order.event.venue.name}
                    {cityIfNew(order.event.venue.name, order.event.venue.city)
                      ? ` · ${order.event.venue.city}`
                      : ''}
                  </li>
                ) : null}
              </ul>
            </section>
          ) : null}
          <section className={c.tarjeta} aria-labelledby="acciones-titulo">
            <h2 id="acciones-titulo">Acciones</h2>
            {(refunded || eventCancelled) && completed ? (
              <p className={c.ticketsVoidNote}>
                Estos boletos están cancelados: ya no permiten la entrada.
              </p>
            ) : null}
            <div className={c.listaAcc}>
              {/* Sin teléfono confirmado no hay PDF: lleva los códigos de los boletos. */}
              {completed && order.deviceVerified !== false ? (
                <TicketsPdfLink
                  apiBase={API}
                  publicId={order.publicId}
                  accessToken={token}
                  render={filaPdf}
                  msgClassName={c.filaMsg}
                />
              ) : null}
              {(completed || order.status === 'PARTIALLY_REFUNDED') && !deTaquilla ? (
                <ResendTicketButton
                  apiBase={API}
                  publicId={order.publicId}
                  accessToken={token}
                  render={filaReenviar}
                  msgClassName={c.filaMsg}
                />
              ) : null}
              {cal && vigente ? (
                <a className={c.filaAcc} href={cal} target="_blank" rel="noreferrer">
                  <i className={c.ib}>
                    <Icono nombre="calendarioMas" tam={22} />
                  </i>
                  <span>Agregar al calendario</span>
                  <Icono nombre="chevron" tam={16} />
                </a>
              ) : null}
              {showDeferred ? (
                <Link
                  href={orderPath(order.publicId, token, '/pago', { method })}
                  className={c.filaAcc}
                >
                  <i className={c.ib}>
                    <Icono nombre="recibo" tam={22} />
                  </i>
                  <span>Ver instrucciones completas</span>
                  <Icono nombre="chevron" tam={16} />
                </Link>
              ) : null}
              {order.event?.slug ? (
                <Link href={`/events/${order.event.slug}`} className={c.filaAcc}>
                  <i className={c.ib}>
                    <Icono nombre="ojo" tam={22} />
                  </i>
                  <span>Ver evento</span>
                  <Icono nombre="chevron" tam={16} />
                </Link>
              ) : null}
              <Link href="/cuenta" className={c.filaAcc}>
                <i className={c.ib}>
                  <Icono nombre="boleto" tam={22} />
                </i>
                <span>Ir a Mis boletos</span>
                <Icono nombre="chevron" tam={16} />
              </Link>
            </div>
          </section>

          {hasBreakdown && (
            <section className={c.tarjeta} aria-labelledby="desglose-titulo">
              <h2 id="desglose-titulo">Desglose</h2>
              <DesgloseCompra
                renglones={renglones}
                total={formatMoney(order.totalAmount, order.currency)}
                etiqueta={
                  completed
                    ? 'Total pagado'
                    : order.status === 'CANCELLED'
                      ? 'Total de la orden'
                      : 'Total a pagar'
                }
                nota={Number(order.fees ?? 0) > 0 ? 'Incluye cargos e IVA' : undefined}
              />
            </section>
          )}

          <OrderTimeline order={order} hasTickets={tickets.length > 0} />
        </aside>
      </div>
    </main>
  );
}
