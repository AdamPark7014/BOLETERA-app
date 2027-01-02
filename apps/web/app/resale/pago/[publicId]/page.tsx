'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { comun as c } from '@/components/inicio/Campo';
import { CabeceraCompra, RelojCompra } from '@/components/CabeceraCompra';
import { DesgloseCompra } from '@/components/DesgloseCompra';
import { Icono } from '@/components/inicio/Icono';
import { API_BASE as API } from '@/lib/api';
import { networkError, readApiError, type ApiErrorInfo } from '@/lib/api-errors';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { formatMoney } from '@/lib/pricing';
import { lugar } from '@/lib/tienda/lugar';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { formatEventDateTime } from '@boletera/ui';
import styles from '@/components/inicio/pago.module.scss';

type ResaleCheckout = {
  id: string;
  publicId: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'PENDING_REFUND' | string;
  eventTitle: string;
  event?: {
    startsAt: string;
    timezone: string;
    venue: { name: string; city: string | null } | null;
  };
  seat: string;
  amount: string;
  fee: string;
  currency: string;
  expiresAt: string;
  orderPublicId: string | null;
};

function secondsLeft(iso: string): number {
  return Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));
}

/**
 * Pago de un boleto de reventa. El boleto queda apartado 15 min; al confirmarse
 * el cobro pasa a tu cuenta con un QR nuevo y te llevamos a tus boletos.
 */
export default function ReventaPagoPage() {
  const { publicId } = useParams<{ publicId: string }>();
  const router = useRouter();
  const [checkout, setCheckout] = useState<ResaleCheckout | null>(null);
  const [loadError, setLoadError] = useState<ApiErrorInfo | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [, setTick] = useState(0);
  const back = `/login?next=${encodeURIComponent(`/resale/pago/${publicId}`)}`;

  const load = useCallback(async () => {
    if (!publicId) return;
    try {
      const res = await fetch(`${API}/resale/checkouts/${encodeURIComponent(publicId)}`, {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401) {
        clearSession();
        router.replace(back);
        return;
      }
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) {
        setLoadError(await readApiError(res, 'No pudimos leer tu compra'));
        return;
      }
      const data = (await res.json()) as ResaleCheckout;
      setCheckout(data);
      setLoadError(null);
      if (data.status === 'COMPLETED') router.replace('/cuenta?reventa=comprada');
    } catch (e) {
      setLoadError(networkError(e));
    }
  }, [publicId, router, back]);

  useEffect(() => {
    if (!getToken()) {
      router.replace(back);
      return;
    }
    void load();
    const controller = new AbortController();
    fetch(`${API}/payments/config`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { demo?: boolean } | null) => setDemo(Boolean(cfg?.demo)))
      .catch(() => {});
    return () => controller.abort();
  }, [load, router, back]);

  const pending = checkout?.status === 'PENDING';
  useEffect(() => {
    if (!pending) return;
    const poll = setInterval(() => void load(), 4000);
    const clock = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [pending, load]);

  async function simulate() {
    if (!checkout) return;
    setSimulating(true);
    setSimError(null);
    try {
      const res = await fetch(
        `${API}/resale/checkouts/${encodeURIComponent(checkout.publicId)}/demo-confirm`,
        { method: 'POST', headers: { ...authHeaders() }, cache: 'no-store' }
      );
      if (!res.ok) {
        setSimError((await readApiError(res, 'No se pudo simular el pago')).message);
        return;
      }
      await load();
    } catch (e) {
      setSimError(networkError(e).message);
    } finally {
      setSimulating(false);
    }
  }

  const left = checkout ? secondsLeft(checkout.expiresAt) : 0;
  const expired = pending && left <= 0;
  const precioVendedor = checkout
    ? Math.max(0, Number(checkout.amount) - Number(checkout.fee || 0))
    : 0;

  return (
    <div className={styles.px}>
      <div className={`${styles.wrap} ${styles.pgTop}`}>
        <CabeceraCompra
          id="pgh"
          titulo="Pago"
          volver={{ href: '/resale', etiqueta: 'Volver a la reventa' }}
        >
          {pending && !expired ? <RelojCompra segundos={left} /> : null}
        </CabeceraCompra>
      </div>
      <div className={`${styles.wrap} ${styles.pgG}`}>
        <section className={styles.pgM} aria-labelledby="pgh">
          <div className={styles.pgC}>
            {checkout?.status === 'FAILED' ? (
              <span className={`${styles.st} ${styles.bad}`}>
                <Icono nombre="x-circle-fill" tam={16} className={styles.ic} />
                Rechazado
              </span>
            ) : (
              <span className={`${styles.st} ${styles.wait}`}>
                <i />
                {checkout?.status === 'PENDING_REFUND' ? 'En devolución' : 'Pendiente'}
              </span>
            )}
          </div>

          {notFound ? (
            <div className={`${styles.pgE} ${styles.bad} ${styles.aviso}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>No encontramos esta compra en tu cuenta.</span>
              <Link href="/resale" className={`${c.btn} ${c.btnInk} ${c.sm}`}>
                Volver a la reventa
              </Link>
            </div>
          ) : null}

          {loadError ? (
            <div className={`${styles.pgE} ${styles.bad} ${styles.aviso}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>{loadError.message}</span>
              <button
                type="button"
                className={`${c.btn} ${c.btnInk} ${c.sm}`}
                onClick={() => void load()}
              >
                Reintentar
              </button>
            </div>
          ) : null}

          {!checkout && !notFound && !loadError ? (
            <p className={styles.cargando} role="status">
              Cargando tu compra.
            </p>
          ) : null}

          {checkout ? (
            <p className={styles.pgL}>
              El QR del vendedor deja de valer y recibes uno nuevo a tu nombre.
            </p>
          ) : null}

          {pending && !expired ? (
            <p className={styles.pgL} aria-live="polite">
              <span className={styles.pgW}>
                <i className={styles.spin} aria-hidden="true" />
                {demo
                  ? 'Pasarela en demostración: el cargo no cobra. Simula la confirmación del banco.'
                  : 'Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue, el boleto aparece en tu cuenta.'}
              </span>
            </p>
          ) : null}

          {pending && !expired && demo ? (
            <div className={styles.demo}>
              <button
                type="button"
                className={`${c.btn} ${c.line}`}
                onClick={() => void simulate()}
                disabled={simulating}
              >
                {simulating ? 'Simulando…' : 'Simular pago (demo)'}
              </button>
              {simError ? (
                <p className={styles.fallo} role="alert">
                  {simError}
                </p>
              ) : null}
            </div>
          ) : null}

          {expired ? (
            <div className={`${styles.pgE} ${styles.wait}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>Se acabó el tiempo del apartado. El boleto volvió a la reventa.</span>
              <Link href="/resale" className={`${c.btn} ${c.btnInk} ${c.sm}`}>
                Volver a la reventa
              </Link>
            </div>
          ) : null}

          {checkout?.status === 'FAILED' ? (
            <div className={`${styles.pgE} ${styles.bad}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>El banco rechazó el pago. No se hizo ningún cargo.</span>
              <Link href="/resale" className={`${c.btn} ${c.btnInk} ${c.sm}`}>
                Intentar de nuevo
              </Link>
            </div>
          ) : null}

          {checkout?.status === 'PENDING_REFUND' ? (
            <div className={`${styles.pgE} ${styles.wait}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>
                El cobro entró, pero el boleto ya no estaba disponible. Te devolvemos el dinero y te
                escribimos por correo.
              </span>
            </div>
          ) : null}

          <p className={styles.pgA}>
            <Link href="/cuenta" className={styles.lnk}>
              Ir a mi cuenta
            </Link>
            <Link href="/ayuda" className={styles.lnk}>
              Necesito ayuda
            </Link>
          </p>
        </section>

        {checkout ? (
          <aside className={`${styles.pgR} ${styles.card}`} aria-labelledby="pg-resumen">
            <h2 id="pg-resumen">{checkout.eventTitle}</h2>
            {checkout.event ? (
              <p className={styles.pgRl}>
                {formatEventDateTime(
                  checkout.event.startsAt,
                  zonaDelEvento({ timezone: checkout.event.timezone })
                )}
                {checkout.event.venue ? (
                  <>
                    <br />
                    {checkout.event.venue.name}
                  </>
                ) : null}
              </p>
            ) : null}
            {checkout.seat ? <p className={styles.pgRl}>{lugar(checkout.seat)}</p> : null}
            <DesgloseCompra
              renglones={[
                {
                  clave: 'base',
                  texto: 'Precio del vendedor',
                  valor: formatMoney(precioVendedor, checkout.currency),
                },
                {
                  clave: 'cargo',
                  texto: 'Cargo por servicio',
                  valor: formatMoney(checkout.fee, checkout.currency),
                },
              ]}
              total={formatMoney(checkout.amount, checkout.currency)}
              nota="Precio final"
            />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
