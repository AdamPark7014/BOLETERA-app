'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { networkError, readApiError, type ApiErrorInfo } from '@/lib/api-errors';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { formatDeadline } from '@/lib/payment-window';
import { formatMoney } from '@/lib/pricing';
import { CabeceraCompra } from '@/components/CabeceraCompra';
import { comun as c } from './Campo';
import { Icono } from './Icono';
import styles from './pago.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';

const METODO: Record<string, string> = { CARD: 'Tarjeta', SPEI: 'SPEI', OXXO: 'OXXO' };

/** Lo que de la compra necesita esta pantalla; `membresías` y `abonos` lo devuelven con otros nombres de más. */
export type CompraPendiente = {
  publicId: string;
  status: string;
  paymentMethod: string;
  amount: string;
  currency: string;
  expiresAt: string;
  payment: {
    clabe: string | null;
    concept: string | null;
    reference: string | null;
    demo: boolean;
  };
};

export type ConfigPago<T extends CompraPendiente> = {
  titulo: string;
  /** Primer escalón de las migas («Membresías») y a dónde lleva. */
  migas: { etiqueta: string; href: string };
  /** `memberships/checkout` o `season/checkout`: de ahí se lee y se confirma la compra. */
  ruta: string;
  /** Dónde está esta pantalla, para volver aquí tras iniciar sesión. */
  rutaPantalla: (publicId: string) => string;
  /** A dónde ir cuando la compra ya se cobró. */
  alCompletar: string;
  /** Segunda línea del encabezado («Plan Black Anual · Anual»). */
  descripcion: (compra: T) => string;
  textos: {
    sinCompra: string;
    verMas: string;
    activaSola: string;
    activaSolaOxxo: string;
    demoActivar: string;
    sinActivar: string;
  };
  /** Tarjeta de la derecha: el arte y el nombre de lo comprado. */
  lateral: (compra: T | null) => { arte: ReactNode; nombre: string; detalle: string } | null;
};

/** Valor largo (CLABE, referencia) con su botón de copiar. */
function Copiable({
  valor,
  muestra,
  etiqueta,
}: {
  valor: string;
  /** Cómo se lee, si no es igual a lo que se copia. */
  muestra?: string;
  etiqueta: string;
}) {
  const [copiado, setCopiado] = useState(false);
  return (
    <span className={styles.cpv}>
      <b className={styles.cvv}>{muestra ?? valor}</b>
      <button
        type="button"
        className={`${c.btn} ${c.line} ${c.sm}`}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(valor.replace(/\s/g, ''))
            .then(() => {
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            })
            .catch(() => {});
        }}
      >
        <Icono nombre="copy" tam={16} />
        {copiado ? 'Copiado' : `Copiar ${etiqueta}`}
      </button>
    </span>
  );
}

/**
 * Pago de una membresía o un abono. El cobro es el de las órdenes: aquí se lee el estado de la compra y se espera la
 * confirmación (IPN Banorte, o la simulación en demo). Cobrada, se vuelve a la cuenta.
 */
export function PagoCheckout<T extends CompraPendiente>({ config }: { config: ConfigPago<T> }) {
  const { publicId } = useParams<{ publicId: string }>();
  const router = useRouter();
  const [compra, setCompra] = useState<T | null>(null);
  const [falloCarga, setFalloCarga] = useState<ApiErrorInfo | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [simulando, setSimulando] = useState(false);
  const [falloSim, setFalloSim] = useState<string | null>(null);
  const [pasarelaDemo, setPasarelaDemo] = useState(false);

  const cargar = useCallback(async () => {
    if (!publicId) return null;
    try {
      const res = await fetch(`${API}/${config.ruta}/${encodeURIComponent(publicId)}`, {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401) {
        clearSession();
        router.replace(`/login?next=${encodeURIComponent(config.rutaPantalla(publicId))}`);
        return null;
      }
      if (res.status === 404) {
        setNoExiste(true);
        return null;
      }
      if (!res.ok) {
        setFalloCarga(await readApiError(res, 'No pudimos leer tu compra'));
        return null;
      }
      const datos = (await res.json()) as T;
      setCompra(datos);
      setFalloCarga(null);
      if (datos.status === 'COMPLETED') router.replace(config.alCompletar);
      return datos;
    } catch (e) {
      setFalloCarga(networkError(e));
      return null;
    }
  }, [publicId, router, config]);

  useEffect(() => {
    if (!getToken()) {
      router.replace(`/login?next=${encodeURIComponent(config.rutaPantalla(publicId))}`);
      return;
    }
    void cargar();
    const control = new AbortController();
    fetch(`${API}/payments/config`, { signal: control.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { demo?: boolean } | null) => setPasarelaDemo(Boolean(cfg?.demo)))
      .catch(() => {});
    return () => control.abort();
  }, [cargar, publicId, router, config]);

  // Mientras siga pendiente se sondea: el IPN puede tardar (OXXO, horas).
  const pendiente = compra?.status === 'PENDING';
  useEffect(() => {
    if (!pendiente) return;
    const sondeo = setInterval(() => void cargar(), 4000);
    return () => clearInterval(sondeo);
  }, [pendiente, cargar]);

  /** Solo demo: confirmación del propio comprador (misma lógica que las órdenes). */
  async function simular() {
    if (!compra) return;
    setSimulando(true);
    setFalloSim(null);
    try {
      const res = await fetch(
        `${API}/${config.ruta}/${encodeURIComponent(compra.publicId)}/demo-confirm`,
        { method: 'POST', headers: { ...authHeaders() }, cache: 'no-store' }
      );
      if (!res.ok) {
        setFalloSim((await readApiError(res, 'No se pudo simular el pago')).message);
        return;
      }
      await cargar();
    } catch (e) {
      setFalloSim(networkError(e).message);
    } finally {
      setSimulando(false);
    }
  }

  const metodo = (compra?.paymentMethod ?? 'CARD').toUpperCase();
  const diferido = metodo === 'SPEI' || metodo === 'OXXO';
  const demo = pasarelaDemo || compra?.payment.demo === true;
  const lateral = config.lateral(compra);
  const t = config.textos;
  const referencia =
    (metodo === 'SPEI'
      ? compra?.payment.concept || compra?.payment.reference
      : compra?.payment.reference || compra?.payment.concept) ?? '';

  return (
    <div className={styles.px}>
      <div className={`${styles.wrap} ${styles.pgTop}`}>
        <CabeceraCompra
          id="pgh"
          titulo={config.titulo}
          volver={{ href: config.migas.href, etiqueta: `Volver a ${config.migas.etiqueta}` }}
          sub={compra ? config.descripcion(compra) : undefined}
        />
      </div>
      <div className={`${styles.wrap} ${styles.pgG}`}>
        <section className={styles.pgM} aria-labelledby="pgh">
          <div className={styles.pgC}>
            {compra?.status === 'FAILED' ? (
              <span className={`${styles.st} ${styles.bad}`}>
                <Icono nombre="x-circle-fill" tam={16} className={styles.ic} />
                Rechazado
              </span>
            ) : compra?.status === 'PENDING_REFUND' ? (
              <span className={`${styles.st} ${styles.wait}`}>
                <i />
                En devolución
              </span>
            ) : (
              <span className={`${styles.st} ${styles.wait}`}>
                <i />
                Pendiente
              </span>
            )}
            {compra ? (
              <span className={`${styles.mono} ${styles.pgId}`}>{compra.publicId}</span>
            ) : null}
          </div>

          {noExiste ? (
            <div className={`${styles.pgE} ${styles.bad} ${styles.aviso}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>{t.sinCompra}</span>
              <Link href={config.migas.href} className={`${c.btn} ${c.btnInk} ${c.sm}`}>
                {t.verMas}
              </Link>
            </div>
          ) : null}

          {falloCarga ? (
            <div className={`${styles.pgE} ${styles.bad} ${styles.aviso}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>{falloCarga.message}</span>
              <button
                type="button"
                className={`${c.btn} ${c.btnInk} ${c.sm}`}
                onClick={() => void cargar()}
              >
                Reintentar
              </button>
            </div>
          ) : null}

          {!compra && !noExiste && !falloCarga ? (
            <p className={styles.cargando} role="status">
              Cargando tu compra.
            </p>
          ) : null}

          {compra ? (
            <dl className={`${styles.pgF} ${styles.card}`}>
              <div>
                <dt>Método</dt>
                <dd>{METODO[metodo] ?? metodo}</dd>
              </div>
              <div>
                <dt>Total a pagar</dt>
                <dd>
                  {pendiente && diferido ? (
                    <Copiable
                      valor={Number(compra.amount).toFixed(2)}
                      muestra={formatMoney(compra.amount, compra.currency)}
                      etiqueta="importe"
                    />
                  ) : (
                    <span className={styles.big}>
                      {formatMoney(compra.amount, compra.currency)}
                    </span>
                  )}
                  <small className={styles.pgNota}>Precio final, no se suma nada más</small>
                </dd>
              </div>
              <div>
                <dt>Paga antes de</dt>
                <dd>{formatDeadline(compra.expiresAt) || '—'}</dd>
              </div>
              {pendiente && diferido && compra.payment.clabe ? (
                <div>
                  <dt>CLABE</dt>
                  <dd>
                    <Copiable valor={compra.payment.clabe} etiqueta="CLABE" />
                  </dd>
                </div>
              ) : null}
              {pendiente && diferido && referencia ? (
                <div>
                  <dt>{metodo === 'SPEI' ? 'Concepto' : 'Referencia OXXO'}</dt>
                  <dd>
                    <Copiable
                      valor={referencia}
                      etiqueta={metodo === 'SPEI' ? 'concepto' : 'referencia'}
                    />
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          {compra && pendiente && diferido ? (
            <p className={styles.pgL} aria-live="polite">
              {metodo === 'SPEI' ? t.activaSola : t.activaSolaOxxo}
              {demo ? ' Modo demo: datos de prueba, no transfieras dinero real.' : ''}
            </p>
          ) : null}

          {compra && pendiente && !diferido ? (
            <p className={styles.pgL} aria-live="polite">
              <span className={styles.pgW}>
                <i className={styles.spin} aria-hidden="true" />
                {demo
                  ? t.demoActivar
                  : 'Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue te llevamos a tu cuenta.'}
              </span>
            </p>
          ) : null}

          {compra && pendiente && demo ? (
            <div className={styles.demo}>
              <button
                type="button"
                className={`${c.btn} ${c.line}`}
                onClick={() => void simular()}
                disabled={simulando}
              >
                {simulando ? 'Simulando…' : 'Simular pago (demo)'}
              </button>
              {falloSim ? (
                <p className={styles.fallo} role="alert">
                  {falloSim}
                </p>
              ) : null}
            </div>
          ) : null}

          {compra?.status === 'FAILED' ? (
            <div className={`${styles.pgE} ${styles.bad}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>El banco rechazó el pago. No se hizo ningún cargo.</span>
              <Link href={config.migas.href} className={`${c.btn} ${c.btnInk} ${c.sm}`}>
                Intentar de nuevo
              </Link>
            </div>
          ) : null}

          {compra?.status === 'PENDING_REFUND' ? (
            <div className={`${styles.pgE} ${styles.wait}`} role="alert">
              <Icono nombre="warning-circle-fill" tam={22} className={styles.ic} />
              <span>{t.sinActivar}</span>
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

        {lateral ? (
          <aside className={`${styles.pgS} ${styles.card}`} aria-label="Tu compra">
            <div className={styles.pgSv}>{lateral.arte}</div>
            <p className={styles.pgSn}>
              <b>{lateral.nombre}</b>
              <span>{lateral.detalle}</span>
            </p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
