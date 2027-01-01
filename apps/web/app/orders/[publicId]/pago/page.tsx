'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { SimulateDemoPaymentButton } from '@/components/SimulateDemoPaymentButton';
import { networkError, readApiError, type ApiErrorInfo } from '@/lib/api-errors';
import {
  ORDER_TOKEN_PARAM,
  fetchOrderResource,
  orderApiUrl,
  orderPath,
  resolveOrderAccessToken,
} from '@/lib/order-access';
import { authHeaders } from '@/lib/auth';
import { ordenMuerta, soltarIntentoDeOrden } from '@/lib/checkout-attempt';
import { DeferredPaymentPanel } from '../DeferredPaymentPanel';
import { EmbeddedPaymentPanel, embeddablePaymentUrl } from '../EmbeddedPaymentPanel';
import { OrderAccessGate } from '../OrderAccessGate';
import { CabeceraCompra } from '@/components/CabeceraCompra';
import { DesgloseCompra } from '@/components/DesgloseCompra';
import { formatMoney } from '@/lib/pricing';
import { PasosCompra } from '@/components/PasosCompra';
import { formatEventDateTime } from '@boletera/ui';
import { Icono } from '@/components/tienda/Icono';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { cityIfNew } from '@/lib/venue-place';
import compra from '../compra.module.scss';
import styles from '../order.module.scss';

/** Matiz dorado de la tienda: el paso de pago no conoce el arte del evento. */
const TONO_PAGO = { h: 38, k: 1 };

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';

type OrderMeta = {
  id?: string;
  status?: string;
  /** Cancelada con el dinero ya devuelto. */
  devolucion?: unknown;
  totalAmount?: string;
  currency?: string;
  paymentMethod?: string | null;
  /** Fecha límite real; para OXXO/SPEI son horas, no los 15 min del hold. */
  expiresAt?: string | null;
  event?: {
    title?: string;
    slug?: string;
    startsAt?: string | null;
    timezone?: string | null;
    venue?: { name?: string; city?: string; timezone?: string | null } | null;
  } | null;
  pendingPayment?: {
    reference?: string | null;
    metadata?: {
      clabe?: string;
      concept?: string;
      reference?: string;
      demo?: boolean;
      redirectUrl?: string;
    } | null;
  } | null;
};

function PagoContent() {
  const { publicId } = useParams<{ publicId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const result = search.get('result');
  const methodParam = (search.get('method') ?? 'CARD').toUpperCase();
  const ref = search.get('ref') ?? '';
  const clabeParam = search.get('clabe') ?? '';
  const conceptParam = search.get('concept') ?? '';
  const demo = search.get('demo') === '1';
  const urlToken = search.get(ORDER_TOKEN_PARAM) ?? undefined;

  const [token, setToken] = useState<string | null>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<ApiErrorInfo | null>(null);
  const [denied, setDenied] = useState<'forbidden' | 'not-found' | null>(null);
  const [gatewayDemo, setGatewayDemo] = useState(demo);
  const [orderMeta, setOrderMeta] = useState<OrderMeta | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  // Payworks regresa siempre a /orders/{publicId}/pago; las membresías (MEM-) tienen su página.
  useEffect(() => {
    if (publicId?.startsWith('MEM-')) router.replace(`/membresias/pago/${publicId}`);
  }, [publicId, router]);

  // El banco dio la orden por fallida: su llave de intento ya no sirve y el siguiente «Pagar» abre una orden nueva.
  useEffect(() => {
    if (publicId && ordenMuerta(orderMeta?.status)) soltarIntentoDeOrden(publicId);
  }, [publicId, orderMeta?.status]);

  useEffect(() => {
    if (!publicId) return;
    setToken(resolveOrderAccessToken(publicId, urlToken));
    setTokenReady(true);
  }, [publicId, urlToken]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/payments/config`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { demo?: boolean } | null) => {
        if (cfg?.demo) setGatewayDemo(true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  /** Lectura de la orden con la credencial que haya (token del correo o JWT). */
  const loadOrder = useCallback(async () => {
    if (!publicId) return null;
    const res = await fetchOrderResource<OrderMeta>(API, publicId, '', token);
    if (res.ok) {
      setOrderMeta(res.data);
      setDenied(null);
      return res.data;
    }
    if (res.forbidden) setDenied('forbidden');
    else if (res.notFound) setDenied('not-found');
    return null;
  }, [publicId, token]);

  useEffect(() => {
    if (!tokenReady) return;
    void loadOrder();
  }, [tokenReady, loadOrder]);

  // Ya se cobró y se devolvió: aquí diría «no se realizó ningún cargo». La orden lo explica.
  useEffect(() => {
    if (orderMeta?.devolucion && publicId) router.replace(orderPath(publicId, token));
  }, [orderMeta?.devolucion, publicId, router, token]);

  // Vuelta desde la pasarela. En demo confirmamos nosotros; en real, esperamos
  // al IPN de Banorte sondeando el estado público (que ya no trae importes).
  useEffect(() => {
    if (result !== 'ok' || !publicId || !tokenReady) return;

    let cancelled = false;

    async function confirmDemo() {
      setConfirming(true);
      setFailure(null);
      try {
        const order = await loadOrder();
        if (!order?.id) return; // `denied` ya quedó puesto por loadOrder
        if (order.status === 'COMPLETED') {
          if (!cancelled) router.replace(orderPath(publicId, token));
          return;
        }
        // Ruta del comprador (solo demo): acredita con la misma credencial que
        // la lectura de la orden. `/payments/confirm` es de administración.
        const res = await fetch(orderApiUrl(API, publicId, '/demo-confirm', token), {
          method: 'POST',
          headers: { ...authHeaders() },
          cache: 'no-store',
        });
        if (!res.ok) {
          const info = await readApiError(res, 'No se pudo confirmar el pago demo');
          if (!cancelled) setFailure(info);
          return;
        }
        if (!cancelled) router.replace(orderPath(publicId, token));
      } catch (e) {
        if (!cancelled) setFailure(networkError(e));
      } finally {
        if (!cancelled) setConfirming(false);
      }
    }

    if (demo || gatewayDemo) {
      void confirmDemo();
      return () => {
        cancelled = true;
      };
    }

    setConfirming(true);
    setFailure(null);
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${API}/orders/${publicId}/status`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { status?: string };
        if (data.status === 'COMPLETED') router.replace(orderPath(publicId, token));
      } catch {
        /* seguimos sondeando */
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [result, publicId, demo, gatewayDemo, router, token, tokenReady, loadOrder]);

  // Método efectivo: manda el de la orden, no el de la URL (que se puede editar).
  const method = (orderMeta?.paymentMethod ?? methodParam ?? 'CARD').toUpperCase();
  const isDeferred = method === 'SPEI' || method === 'OXXO';

  // Sondeo del pago diferido: OXXO puede tardar horas en acreditarse.
  useEffect(() => {
    if (!isDeferred || !publicId || orderMeta?.status === 'COMPLETED') return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${API}/orders/${publicId}/status`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { status?: string };
        if (data.status === 'COMPLETED') router.replace(orderPath(publicId, token));
      } catch {
        /* seguimos sondeando */
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [isDeferred, publicId, router, token, orderMeta?.status]);

  const meta = orderMeta?.pendingPayment?.metadata;
  const clabe = meta?.clabe || clabeParam || '';
  const concept = meta?.concept || meta?.reference || conceptParam || ref;
  const reference = meta?.reference || orderMeta?.pendingPayment?.reference || ref || publicId;
  const isDemoFlow = demo || gatewayDemo || meta?.demo === true;
  // «No se realizó ningún cargo» solo si lo confirma el servidor (pasarela demo, orden fallida o cancelada); el
  // `?result=cancel` lo compone la vuelta del banco y no prueba nada sobre el cobro.
  const cargoDescartado =
    gatewayDemo ||
    meta?.demo === true ||
    orderMeta?.status === 'FAILED' ||
    (orderMeta?.status === 'CANCELLED' && !orderMeta.devolucion);
  const embedUrl = isDeferred ? null : embeddablePaymentUrl(meta?.redirectUrl);

  /** Pregunta por el pago incrustado; al aprobarse pasa a los boletos. */
  const checkEmbedded = useCallback(async () => {
    try {
      const res = await fetch(
        `${API}/payments/centumpay/orders/${encodeURIComponent(publicId)}/check`,
        { method: 'POST', cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { status?: string };
      // Cobrado sin boleto o ya devuelto: la orden lo explica; aquí diría «el pago no se completó».
      if (['COMPLETED', 'PENDING_REFUND', 'CANCELLED'].includes(data.status ?? '')) {
        router.replace(orderPath(publicId, token));
      } else if (data.status && data.status !== 'PENDING') {
        setOrderMeta((prev) => ({ ...prev, status: data.status }));
      }
    } catch {
      /* seguimos preguntando */
    }
  }, [publicId, router, token]);

  /** Tarjeta rechazada: otra venta para la misma orden mientras los lugares sigan apartados. */
  const retryCard = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      const res = await fetch(orderApiUrl(API, publicId, '/retry-payment', token), {
        method: 'POST',
        headers: { ...authHeaders() },
        cache: 'no-store',
      });
      if (!res.ok) {
        const info = await readApiError(res, 'No se pudo abrir otro intento de pago');
        setRetryError(info.message);
        return;
      }
      await loadOrder();
    } catch (e) {
      setRetryError(networkError(e).message);
    } finally {
      setRetrying(false);
    }
  };

  if (denied) {
    return <OrderAccessGate publicId={publicId} reason={denied} />;
  }

  if (result === 'cancel') {
    return (
      <>
        <SiteHeader />
        <TiendaRaiz tono={TONO_PAGO} className={styles.shell}>
          <main className={styles.page}>
            <div className={styles.empty}>
              <h1>Pago cancelado</h1>
              <p>
                {cargoDescartado
                  ? `No se realizó ningún cargo${gatewayDemo || meta?.demo === true ? ' (demo)' : ' en Banorte'}. `
                  : 'Cancelaste el pago desde el banco; todavía no confirmamos que no se haya cobrado. Revisa el estado de la orden antes de intentarlo de nuevo. '}
                Tus lugares siguen apartados un rato más
                {isDemoFlow
                  ? '; puedes intentarlo de nuevo.'
                  : '; vuelve al evento si quieres elegirlos de nuevo.'}
              </p>
              <div className={styles.actions}>
                {isDemoFlow && !isDeferred ? (
                  // Antes el texto decía «puedes intentarlo de nuevo» y no había con qué: la orden pendiente de tarjeta
                  // no muestra botón de pago. En demo, volver a la pasarela demo es otra vuelta con ?result=ok.
                  <Link
                    href={orderPath(publicId, token, '/pago', { result: 'ok', demo: '1', method })}
                    className={styles.link}
                  >
                    Intentar el pago de nuevo
                  </Link>
                ) : null}
                <Link href={orderPath(publicId, token)} className={styles.ghost}>
                  Ver estado de la orden
                </Link>
                <Link href="/events" className={styles.ghost}>
                  Volver a eventos
                </Link>
              </div>
            </div>
          </main>
        </TiendaRaiz>
      </>
    );
  }

  if (embedUrl && !result) {
    const open = !orderMeta?.status || orderMeta.status === 'PENDING';
    return (
      <>
        <SiteHeader />
        <TiendaRaiz tono={TONO_PAGO} className={styles.shell}>
          <main id="contenido" tabIndex={-1} className={styles.page}>
            <PasosCompra actual={2} />
            {open ? (
              <EmbeddedPaymentPanel
                url={embedUrl}
                eventTitle={orderMeta?.event?.title}
                amount={orderMeta?.totalAmount}
                onCheck={checkEmbedded}
              />
            ) : orderMeta?.status === 'FAILED' ? (
              <div className={styles.empty}>
                <h1>Tu tarjeta no pasó</h1>
                <p>
                  No se hizo ningún cargo. Si tus lugares siguen apartados, puedes intentar con otra
                  tarjeta.
                </p>
                {retryError ? (
                  <p role="alert" className={styles.errorBox}>
                    {retryError}
                  </p>
                ) : null}
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => void retryCard()}
                    disabled={retrying}
                    aria-busy={retrying}
                  >
                    {retrying ? 'Abriendo el pago…' : 'Intentar con otra tarjeta'}
                  </button>
                  {orderMeta?.event?.slug ? (
                    <Link href={`/events/${orderMeta.event.slug}`} className={styles.ghost}>
                      Elegir otros lugares
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className={styles.empty}>
                <h1>
                  {orderMeta?.status === 'COMPLETED' ? 'Pago aprobado' : 'El pago no se completó'}
                </h1>
                <p>
                  {orderMeta?.status === 'COMPLETED'
                    ? 'Tus boletos ya están listos.'
                    : 'Tus lugares se liberaron. Puedes elegirlos de nuevo.'}
                </p>
                <div className={styles.actions}>
                  <Link
                    href={
                      orderMeta?.status === 'COMPLETED' || !orderMeta?.event?.slug
                        ? orderPath(publicId, token)
                        : `/events/${orderMeta.event.slug}`
                    }
                    className={styles.link}
                  >
                    {orderMeta?.status === 'COMPLETED' ? 'Ver mis boletos' : 'Elegir lugares'}
                  </Link>
                </div>
              </div>
            )}
          </main>
        </TiendaRaiz>
      </>
    );
  }

  if (isDeferred) {
    return (
      <>
        <SiteHeader />
        <TiendaRaiz tono={TONO_PAGO} className={styles.shell}>
          <main id="contenido" tabIndex={-1} className={styles.page}>
            <CabeceraCompra
              volver={{ href: orderPath(publicId, token), etiqueta: 'Volver a tu orden' }}
              titulo="Falta un paso"
              sub={
                <>
                  Orden <code>{publicId}</code>
                </>
              }
              paso={2}
            />

            <div className={styles.pagoCols}>
              <div className={styles.pagoIzq}>
                <DeferredPaymentPanel
                  method={method as 'SPEI' | 'OXXO'}
                  reference={reference}
                  clabe={clabe}
                  concept={concept}
                  amount={orderMeta?.totalAmount}
                  currency={orderMeta?.currency || 'MXN'}
                  expiresAt={orderMeta?.expiresAt}
                  demo={isDemoFlow}
                  onExpire={() => void loadOrder()}
                />

                {isDemoFlow && publicId ? (
                  <SimulateDemoPaymentButton
                    orderId={orderMeta?.id}
                    publicId={publicId}
                    accessToken={token}
                  />
                ) : null}

                {failure && (
                  <p className={styles.errorBox} role="alert">
                    {failure.message}
                  </p>
                )}

                <div className={styles.actions}>
                  <Link href={orderPath(publicId, token)} className={styles.link}>
                    Ver estado de la orden
                  </Link>
                  <Link href="/ayuda" className={styles.ghost}>
                    Necesito ayuda
                  </Link>
                </div>
              </div>
              {orderMeta?.event?.title && orderMeta.totalAmount ? (
                <aside className={styles.pagoLado} aria-label="Tu compra">
                  <h2>{orderMeta.event.title}</h2>
                  <ul className={compra.compraDatos}>
                    {orderMeta.event.startsAt ? (
                      <li>
                        <Icono nombre="calendario" tam={18} />
                        {formatEventDateTime(
                          orderMeta.event.startsAt,
                          zonaDelEvento(orderMeta.event)
                        )}
                        {notaDeHora(orderMeta.event) ? ` · ${notaDeHora(orderMeta.event)}` : ''}
                      </li>
                    ) : null}
                    {orderMeta.event.venue?.name ? (
                      <li>
                        <Icono nombre="lugar" tam={18} />
                        {orderMeta.event.venue.name}
                        {cityIfNew(orderMeta.event.venue.name, orderMeta.event.venue.city ?? '')
                          ? ` · ${orderMeta.event.venue.city}`
                          : ''}
                      </li>
                    ) : null}
                  </ul>
                  <DesgloseCompra
                    renglones={[]}
                    total={formatMoney(orderMeta.totalAmount, orderMeta.currency || 'MXN')}
                    nota="Incluye cargos e IVA"
                  />
                </aside>
              ) : null}
            </div>
          </main>
        </TiendaRaiz>
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <TiendaRaiz tono={TONO_PAGO} className={styles.shell}>
        <main className={styles.page}>
          <header className={styles.hero}>
            <p className={styles.pending}>Pago en proceso</p>
            <h1>Confirmando tu pago</h1>
            <p className={styles.sub}>
              Orden <code>{publicId}</code>
            </p>
          </header>

          <section className={styles.section} aria-live="polite">
            {confirming && (
              <p>
                {isDemoFlow
                  ? 'Simulando confirmación… No cierres esta pestaña.'
                  : 'Esperando la confirmación del banco (IPN Banorte). No cierres esta pestaña ni vuelvas a pagar: si ya se cargó, te llevamos a tus boletos solos.'}
              </p>
            )}
            {!confirming && !failure && <p>Redirigiendo a tus boletos…</p>}
            {failure && (
              <>
                <p className={styles.errorBox} role="alert">
                  {failure.message}
                </p>
                <div className={styles.actions}>
                  <Link href={orderPath(publicId, token)} className={styles.link}>
                    Ver estado de la orden
                  </Link>
                  <Link href="/ayuda" className={styles.ghost}>
                    Necesito ayuda
                  </Link>
                </div>
              </>
            )}
          </section>
        </main>
      </TiendaRaiz>
    </>
  );
}

export default function PagoPage() {
  return (
    <Suspense>
      <PagoContent />
    </Suspense>
  );
}
