'use client';

import { cityIfNew } from '@/lib/venue-place';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import { NamedStatus, formatEventLong } from '@boletera/ui';
import { useTenantBrand } from '@/components/TenantBrand';
import { OrderQrCards } from '@/components/OrderQrCards';
import { SimulateDemoPaymentButton } from '@/components/SimulateDemoPaymentButton';
import { fetchOrderResource, orderPath, resolveOrderAccessToken } from '@/lib/order-access';
import { isDeferredMethod } from '@/lib/payment-window';
import { getStoredUser } from '@/lib/auth';
import { formatMoney } from '@/lib/pricing';
import { orderHasRefund } from '@/lib/refund-policy';
import { DeferredPaymentPanel } from './DeferredPaymentPanel';

/** El correo del comprador solo se muestra a su dueño (quien abre por enlace no ve correos ajenos). */
function ownEmail(buyerEmail: string | null | undefined): boolean {
  const mine = getStoredUser()?.email?.toLowerCase();
  return Boolean(mine && buyerEmail && mine === buyerEmail.toLowerCase());
}
import { OrderAccessGate } from './OrderAccessGate';
import {
  EventCancelledBanner,
  OrderTimeline,
  RefundStatusPanel,
  type BuyerRefund,
} from './RefundStatusPanel';
import { ResendTicketButton } from './ResendTicketButton';
import { TicketsPdfLink } from './TicketsPdfLink';
import styles from './order.module.scss';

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
  event?: {
    title: string;
    slug: string;
    startsAt: string;
    endsAt?: string | null;
    status?: string | null;
    cancelledAt?: string | null;
    venue?: { name: string; city: string; address?: string | null } | null;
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
    t.row ? `Fila ${t.row}` : null,
    t.seatNumber ? `Asiento ${t.seatNumber}` : null,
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
  | { phase: 'denied'; reason: 'forbidden' | 'not-found' | 'error'; message?: string };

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
      setState({ phase: 'denied', reason: 'forbidden' });
      return;
    }
    if (result.notFound) {
      setState({ phase: 'denied', reason: 'not-found' });
      return;
    }
    setState({ phase: 'denied', reason: 'error', message: result.message });
  }, [publicId, token]);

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

  // Imagen del evento para el boleto: la orden no la trae, la ficha pública sí.
  const eventSlug = state.phase === 'ready' ? state.order.event?.slug : undefined;
  useEffect(() => {
    if (!eventSlug) return;
    const controller = new AbortController();
    fetch(`${API}/discovery/events/${encodeURIComponent(eventSlug)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { image?: string | null; bannerImage?: string | null } | null) => {
        if (data) setEventImage(data.image || data.bannerImage || null);
      })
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

  if (state.phase === 'loading') {
    return (
      <div className={styles.shell}>
        <SiteHeader />
        <main className={styles.page}>
          {/* Esqueleto, no spinner de página: la estructura ya se ve. */}
          <div className={styles.skeleton} role="status" aria-live="polite">
            <span className={styles.srOnly}>Cargando tu orden…</span>
            <div className={styles.skelLine} />
            <div className={styles.columns}>
              <div className={styles.skelTicket} />
              <div className={styles.detailCol}>
                <div className={styles.skelBlock} />
                <div className={styles.skelBlock} />
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (state.phase === 'denied') {
    return <OrderAccessGate publicId={publicId} reason={state.reason} message={state.message} />;
  }

  const order = state.order;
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

  return (
    <div className={styles.shell}>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <div className={styles.steps} aria-label="Progreso">
          <span className={styles.stepDone}>Asientos</span>
          <span className={showDeferred ? styles.stepActive : styles.stepDone}>Pago</span>
          <span
            className={showDeferred ? styles.stepTodo : styles.stepActive}
            aria-current={showDeferred ? undefined : 'step'}
          >
            Boletos
          </span>
        </div>

        <header className={styles.hero}>
          {refunded ? (
            <NamedStatus status="reembolsado" />
          ) : completed ? (
            <NamedStatus status="pagado" />
          ) : (
            <NamedStatus status="pendiente" />
          )}
          <h1>{showDeferred ? 'Falta un paso' : completed ? 'Tus boletos' : 'Tu orden'}</h1>
          <p className={styles.sub}>
            Orden <code>{order.publicId}</code>
            {ownEmail(order.buyerEmail) ? ` · ${order.buyerEmail}` : ''}
          </p>
        </header>

        {/* Lo excepcional va arriba: la cancelación y el dinero de vuelta. */}
        <EventCancelledBanner order={order} />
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

        <div className={styles.columns}>
          <div className={styles.ticketsCol}>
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
                        venueName: order.event.venue?.name,
                        image: eventImage,
                        slug: order.event.slug,
                      }
                    : null
                }
              />
            ) : null}
            {completed && heldElsewhere > 0 ? (
              <p className={styles.muted} role="status">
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

            {!completed ? (
              <section className={styles.section}>
                <h2>Tus boletos ({tickets.length})</h2>
                {(refunded || eventCancelled) && (
                  <p className={styles.ticketsVoidNote}>
                    Estos boletos están cancelados: ya no permiten la entrada. Los dejamos a la
                    vista porque son el comprobante de qué se te devolvió.
                  </p>
                )}
                <ul className={styles.ticketList}>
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
                    <li className={styles.muted}>
                      Los códigos QR aparecerán cuando el pago se confirme.
                    </li>
                  )}
                </ul>
              </section>
            ) : null}
          </div>

          <aside className={styles.detailCol} aria-label="Detalle de la orden">
            {order.event && (
              <section className={styles.eventCard} aria-label="Evento">
                <div>
                  <p className={styles.kicker}>Evento</p>
                  <h2>{order.event.title}</h2>
                  {when && <p>{formatEventLong(when)}</p>}
                  {order.event.venue && (
                    <p>
                      {order.event.venue.name}
                      {cityIfNew(order.event.venue.name, order.event.venue.city)
                        ? ` · ${order.event.venue.city}`
                        : ''}
                    </p>
                  )}
                  <p className={styles.amount}>
                    {completed ? 'Pagado' : refunded ? 'Reembolso' : 'Total'} ·{' '}
                    {formatMoney(order.totalAmount, order.currency)}
                  </p>
                  {order.event.slug && (
                    <Link href={`/events/${order.event.slug}`} className={styles.textLink}>
                      Ver evento
                    </Link>
                  )}
                </div>
              </section>
            )}

            {(completed || order.status === 'PARTIALLY_REFUNDED') && (
              <section className={styles.section} aria-label="Acciones de tus boletos">
                {(refunded || eventCancelled) && (
                  <p className={styles.ticketsVoidNote}>
                    Estos boletos están cancelados: ya no permiten la entrada.
                  </p>
                )}
                <div className={styles.actions}>
                  {/* Sin teléfono confirmado no hay PDF: lleva los códigos de los boletos. */}
                  {completed && order.deviceVerified !== false && (
                    <TicketsPdfLink apiBase={API} publicId={order.publicId} accessToken={token} />
                  )}
                  <ResendTicketButton apiBase={API} publicId={order.publicId} accessToken={token} />
                </div>
              </section>
            )}

            {hasBreakdown && (
              <section className={styles.section} aria-label="Desglose del importe">
                <h2>Desglose</h2>
                <ul className={styles.breakdown}>
                  <li>
                    <span>Precio de los boletos</span>
                    <strong>{formatMoney(order.subtotal ?? 0, order.currency)}</strong>
                  </li>
                  <li>
                    <span>Cargo por servicio</span>
                    <strong>{formatMoney(order.fees ?? 0, order.currency)}</strong>
                  </li>
                  <li>
                    <span>IVA</span>
                    <strong>{formatMoney(order.taxAmount ?? 0, order.currency)}</strong>
                  </li>
                  {Number(order.discountAmount ?? 0) > 0 && (
                    <li>
                      <span>Descuento</span>
                      <strong>−{formatMoney(order.discountAmount ?? 0, order.currency)}</strong>
                    </li>
                  )}
                  <li className={styles.breakdownTotal}>
                    <span>{completed ? 'Total cobrado' : 'Total a pagar'}</span>
                    <strong>{formatMoney(order.totalAmount, order.currency)}</strong>
                  </li>
                </ul>
              </section>
            )}

            <OrderTimeline order={order} hasTickets={tickets.length > 0} />

            <div className={styles.actions}>
              {cal && completed && (
                <a className={styles.secondary} href={cal} target="_blank" rel="noreferrer">
                  Agregar al calendario
                </a>
              )}
              <Link href="/cuenta" className={styles.link}>
                Ir a Mis boletos
              </Link>
              {showDeferred && (
                <Link
                  href={orderPath(order.publicId, token, '/pago', { method })}
                  className={styles.ghost}
                >
                  Ver instrucciones completas
                </Link>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
