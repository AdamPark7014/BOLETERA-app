'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatPrice } from '@boletera/ui';
import { networkError } from '@/lib/api-errors';
import { leerMensaje } from '@/lib/api-message';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { zonaDelEvento, zonaValida } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import styles from '../membresias/membresias.module.scss';
import { benefitLabels, type MyPass, type PublicPass, type SeasonCheckoutStatus } from './types';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';
const LOGIN_BACK = '/login?next=%2Fabonos';
const MAX_QTY = 10;

const METHODS = [
  { id: 'CARD', label: 'Tarjeta', icono: 'tarjeta' },
  { id: 'SPEI', label: 'SPEI', icono: 'spei' },
  { id: 'OXXO', label: 'OXXO', icono: 'oxxo' },
] as const;
type MethodId = (typeof METHODS)[number]['id'];

// Cada fecha se lee en la zona de su recinto (la que manda la API); sin ella, en la hora de México.
const formatos = new Map<string, Intl.DateTimeFormat>();
function formato(zona: string | null | undefined, tipo: 'dia' | 'funcion'): Intl.DateTimeFormat {
  const timeZone = zonaValida(zona);
  const clave = `${tipo}|${timeZone}`;
  let f = formatos.get(clave);
  if (!f) {
    f =
      tipo === 'dia'
        ? new Intl.DateTimeFormat('es-MX', {
            timeZone,
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : new Intl.DateTimeFormat('es-MX', {
            timeZone,
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            // 24 h como el resto de la tienda («20:00», no «8:00 p.m.»).
            hourCycle: 'h23',
          });
    formatos.set(clave, f);
  }
  return f;
}

function range(a: string, b: string, zona?: string | null) {
  const f = formato(zona, 'dia');
  return `${f.format(new Date(a))} al ${f.format(new Date(b))}`;
}

/**
 * Del primer al último día de las funciones que se listan debajo. Antes ahí se imprimía la vigencia del abono, y si el
 * organizador la guardaba distinta de las funciones (vigencia desde el 31 dic con funciones del 22 y 26 dic) la pantalla se
 * contradecía. Las funciones llegan en orden de fecha; aun así se toma el mínimo y el máximo.
 */
function rangoDeFunciones(eventos: { startsAt: string }[], zona?: string | null): string | null {
  const tiempos = eventos
    .map((e) => new Date(e.startsAt).getTime())
    .filter((t) => !Number.isNaN(t));
  if (tiempos.length === 0) return null;
  const f = formato(zona, 'dia');
  const primero = f.format(new Date(Math.min(...tiempos)));
  const ultimo = f.format(new Date(Math.max(...tiempos)));
  return primero === ultimo ? primero : `${primero} al ${ultimo}`;
}

/** Elegir abono → cantidad y método → pagar. El cobro es el de las órdenes (Banorte). */
export function AbonosClient({ passes }: { passes: PublicPass[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const justBought = params.get('comprado') === '1';
  const firstOpen = passes.find((p) => !p.soldOut) ?? null;
  const [selected, setSelected] = useState<string | null>(firstOpen?.id ?? null);
  const [qty, setQty] = useState(1);
  const [method, setMethod] = useState<MethodId>('CARD');
  const [offered, setOffered] = useState<MethodId[]>(['CARD', 'SPEI', 'OXXO']);
  const [signedIn, setSignedIn] = useState(false);
  const [mine, setMine] = useState<MyPass[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const has = Boolean(getToken());
    setSignedIn(has);
    const controller = new AbortController();
    fetch(`${API}/payments/config`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { methods?: string[] } | null) => {
        const methods = cfg?.methods;
        if (Array.isArray(methods)) {
          const list = METHODS.map((m) => m.id).filter((id) => methods.includes(id));
          if (list.length) setOffered(list);
        }
      })
      .catch(() => {});
    if (has) {
      fetch(`${API}/season/mine`, { headers: authHeaders(), signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { purchases?: MyPass[] } | null) => setMine(data?.purchases ?? []))
        .catch(() => {});
    }
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!offered.includes(method)) setMethod(offered[0]);
  }, [offered, method]);

  const pass = passes.find((p) => p.id === selected) ?? null;
  const total = pass ? Number(pass.price) * qty : 0;

  async function buy() {
    if (!pass) return;
    if (!getToken()) {
      router.push(LOGIN_BACK);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(`${API}/season/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ seasonPassId: pass.id, quantity: qty, paymentMethod: method }),
      });
      if (res.status === 401) {
        clearSession();
        router.push(LOGIN_BACK);
        return;
      }
      if (!res.ok) {
        setFailure(await leerMensaje(res, 'No pudimos iniciar la compra. Inténtalo de nuevo.'));
        return;
      }
      const checkout = (await res.json()) as SeasonCheckoutStatus;
      if (checkout.payment.redirectUrl && !checkout.payment.demo) {
        window.location.href = checkout.payment.redirectUrl;
        return;
      }
      router.push(`/abonos/pago/${encodeURIComponent(checkout.publicId)}`);
    } catch (e) {
      setFailure(networkError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const sinAbonos = passes.length === 0;
  const textoTemporada = (p: PublicPass) =>
    /^temporada/i.test(p.seasonLabel) ? p.seasonLabel : `Temporada ${p.seasonLabel}`;

  return (
    <>
      {justBought ? (
        <p className={styles.okB} role="status">
          <Icono nombre="check-circle-fill" tam={20} className={styles.ic} />
          Listo, tu abono quedó pagado. Lo ves abajo en «Mis abonos».
        </p>
      ) : null}

      {mine.length ? (
        <section className={styles.mis} aria-labelledby="mis">
          <h2 className={styles.sh} id="mis">
            Mis abonos
          </h2>
          <ul className={styles.misL}>
            {mine.map((m) => (
              <li key={m.id}>
                <i className={styles.ib}>
                  <Icono nombre="ticket-fill" tam={24} />
                </i>
                <div>
                  <b>
                    {m.pass.name}
                    {m.quantity > 1 ? ` · ${m.quantity} abonos` : ''}
                  </b>
                  <span>
                    {range(m.pass.startsAt, m.pass.endsAt, m.pass.venue?.timezone)}
                    {m.pass.venue ? ` · ${m.pass.venue.name}` : ''}
                  </span>
                </div>
                <strong>{formatPrice(Number(m.totalAmount))}</strong>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sinAbonos ? (
        <section className={styles.emp} aria-labelledby="sin-abonos">
          <div className={styles.empH}>
            <h2 id="sin-abonos">Por ahora no hay abonos a la venta</h2>
            <p>Cuando se abra una temporada la verás aquí. Esto es lo que trae un abono.</p>
          </div>
          <ul className={`${styles.bfs} ${styles.empP}`}>
            {[
              ['tag', 'Un solo pago', 'Toda la temporada en una compra.'],
              ['armchair', 'Tu mismo lugar', 'El mismo asiento en cada función.'],
              ['user-circle', 'Todo en tu cuenta', 'Los boletos de la temporada, juntos.'],
            ].map(([icono, titulo, texto]) => (
              <li key={titulo}>
                <i className={styles.ib}>
                  <Icono nombre={icono as 'tag'} tam={24} />
                </i>
                <div>
                  <b>{titulo}</b>
                  <span>{texto}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className={styles.empA}>
            <Link href="/" className={`${c.btn} ${c.btnInk} ${c.lg}`}>
              Ver la cartelera
            </Link>
            <Link href="/membresias" className={`${c.btn} ${c.line} ${c.lg}`}>
              Ver membresías
            </Link>
          </div>
        </section>
      ) : (
        <div className={styles.plG}>
          <div className={styles.plC}>
            <section aria-labelledby="abs">
              <h2 className={styles.sh} id="abs">
                Abonos
              </h2>
              <div className={styles.pls} role="radiogroup" aria-labelledby="abs">
                {passes.map((p) => (
                  <label
                    key={p.id}
                    className={`${styles.pl} ${selected === p.id ? styles.on : ''} ${p.soldOut ? styles.sin : ''}`}
                  >
                    <input
                      type="radio"
                      name="ab"
                      value={p.id}
                      checked={selected === p.id}
                      disabled={p.soldOut}
                      onChange={() => {
                        setSelected(p.id);
                        setQty(1);
                      }}
                    />
                    <span className={styles.plT}>
                      <b>{p.name}</b>
                      <small>
                        {textoTemporada(p)} · {p.eventCount}{' '}
                        {p.eventCount === 1 ? 'función' : 'funciones'}
                        {p.soldOut ? ' · Agotado' : ''}
                      </small>
                      {p.description ? <em>{p.description}</em> : null}
                    </span>
                    <span className={styles.plP}>
                      <b>{formatPrice(Number(p.price))}</b>
                    </span>
                    <i className={styles.mtR}>
                      <Icono nombre="check-bold" tam={14} />
                    </i>
                  </label>
                ))}
              </div>
            </section>

            {pass ? (
              <>
                {pass.events.length ? (
                  <section aria-labelledby="inc">
                    <h2 className={styles.sh} id="inc">
                      Funciones incluidas
                    </h2>
                    <p className={styles.abR}>
                      {rangoDeFunciones(pass.events, pass.venue?.timezone)}
                      {pass.venue ? ` · ${pass.venue.name}, ${pass.venue.city}` : ''}
                    </p>
                    <ul className={styles.fns}>
                      {pass.events.map((e) => (
                        <li key={e.slug}>
                          <Link href={`/events/${e.slug}`}>
                            {e.image ? (
                              // La imagen del evento es un banner apaisado: se recorta a cuadro y la optimiza `next/image`
                              // al tamaño de la miniatura (antes bajaba el original de ~600 KB para pintarlo a 64 px).
                              <i className={styles.th}>
                                <Image
                                  src={e.image}
                                  alt=""
                                  fill
                                  sizes="64px"
                                  unoptimized={!e.image.startsWith('/')}
                                />
                              </i>
                            ) : null}
                            <span>
                              <b>{e.title}</b>
                              <small>
                                {formato(zonaDelEvento(e), 'funcion').format(new Date(e.startsAt))}
                                {notaDeHora(e) ? ` · ${notaDeHora(e)}` : ''}
                              </small>
                            </span>
                            <Icono nombre="caret-right-bold" tam={14} className={styles.ic} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {benefitLabels(pass.benefits).length ? (
                  <section aria-labelledby="ben">
                    <h2 className={styles.sh} id="ben">
                      Beneficios
                    </h2>
                    <ul className={styles.bfs}>
                      {benefitLabels(pass.benefits).map((b) => (
                        <li key={b}>
                          <i className={styles.ib}>
                            <Icono nombre="seal-check-fill" tam={24} />
                          </i>
                          <div>
                            <b>{b}</b>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            ) : (
              <p className={styles.mhL}>Todos los abonos están agotados por ahora.</p>
            )}
          </div>

          {pass ? (
            <aside className={`${styles.payC} ${styles.card}`} aria-label="Pago del abono">
              <h2>Cantidad de abonos</h2>
              <div className={styles.qty} role="group" aria-label="Cantidad de abonos">
                <button
                  type="button"
                  aria-label="Uno menos"
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                >
                  <Icono nombre="minus-bold" tam={16} />
                </button>
                <b aria-live="polite">
                  {qty}&nbsp;{qty === 1 ? 'abono' : 'abonos'}
                </b>
                <button
                  type="button"
                  aria-label="Uno más"
                  disabled={qty >= MAX_QTY}
                  onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
                >
                  <Icono nombre="plus-bold" tam={16} />
                </button>
              </div>
              <h2 className={styles.mt2}>Método de pago</h2>
              <div
                className={`${styles.mts} ${styles.mbp}`}
                role="radiogroup"
                aria-label="Método de pago"
              >
                {METHODS.filter((m) => offered.includes(m.id)).map((m) => (
                  <label key={m.id} className={`${styles.mt} ${method === m.id ? styles.on : ''}`}>
                    <input
                      type="radio"
                      name="metodo"
                      value={m.id}
                      checked={method === m.id}
                      onChange={() => setMethod(m.id)}
                    />
                    <i className={styles.mtI}>
                      <IconoModulo id={m.icono} tam={56} />
                    </i>
                    <span className={styles.mtT}>
                      <b>{m.label}</b>
                    </span>
                    <i className={styles.mtR}>
                      <Icono nombre="check-bold" tam={14} />
                    </i>
                  </label>
                ))}
              </div>
              <div className={styles.payT}>
                <span>
                  <b>Total</b>
                  <small>
                    {qty} × {formatPrice(Number(pass.price))}
                  </small>
                </span>
                <strong>{formatPrice(total)}</strong>
              </div>
              {failure ? (
                <p className={styles.fallo} role="alert">
                  {failure}
                </p>
              ) : null}
              {signedIn ? (
                <button
                  type="button"
                  className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
                  onClick={() => void buy()}
                  disabled={busy}
                >
                  {busy ? 'Preparando pago…' : qty === 1 ? 'Pagar abono' : `Pagar ${qty} abonos`}
                </button>
              ) : (
                <Link href={LOGIN_BACK} className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}>
                  Entrar para comprar
                </Link>
              )}
              <p className={`${styles.fine} ${styles.c}`}>Hasta {MAX_QTY} abonos por compra.</p>
            </aside>
          ) : null}
        </div>
      )}
    </>
  );
}
