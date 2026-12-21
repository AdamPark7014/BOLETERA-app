'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { TicketButton, formatPrice } from '@boletera/ui';
import { networkError } from '@/lib/api-errors';
import { leerMensaje } from '@/lib/api-message';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import purchase from '@/components/purchase/purchase.module.scss';
import styles from '../membresias/membresias.module.scss';
import { benefitLabels, type MyPass, type PublicPass, type SeasonCheckoutStatus } from './types';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';
const LOGIN_BACK = '/login?next=%2Fabonos';
const MAX_QTY = 10;

const METHODS = [
  { id: 'CARD', label: 'Tarjeta' },
  { id: 'SPEI', label: 'SPEI' },
  { id: 'OXXO', label: 'OXXO' },
] as const;
type MethodId = (typeof METHODS)[number]['id'];

const dateFmt = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const showFmt = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  // 24 h como el resto de la tienda («20:00», no «8:00 p.m.»).
  hourCycle: 'h23',
});

function range(a: string, b: string) {
  return `${dateFmt.format(new Date(a))} al ${dateFmt.format(new Date(b))}`;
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

  return (
    <>
      {justBought ? (
        <p className={purchase.lead} role="status">
          Listo, tu abono quedó pagado. Lo ves abajo en «Mis abonos».
        </p>
      ) : null}

      {mine.length ? (
        <section className={purchase.stack} aria-labelledby="mis-abonos">
          <h2 id="mis-abonos" className={purchase.title}>
            Mis abonos
          </h2>
          <ul className={purchase.seatList}>
            {mine.map((m) => (
              <li key={m.id}>
                <span className={styles.benefit}>
                  <span>
                    {m.pass.name}
                    {m.quantity > 1 ? ` · ${m.quantity} abonos` : ''}
                  </span>
                  <span className={purchase.caption}>
                    {range(m.pass.startsAt, m.pass.endsAt)}
                    {m.pass.venue ? ` · ${m.pass.venue.name}` : ''}
                  </span>
                </span>
                <span className={purchase.mono}>{formatPrice(Number(m.totalAmount))}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {passes.length === 0 ? (
        <section className={styles.emptyPlans} aria-labelledby="sin-abonos">
          <div className={styles.emptyHead}>
            <h2 id="sin-abonos" className={styles.emptyTitle}>
              Por ahora no hay abonos a la venta
            </h2>
            <p className={styles.emptyLead}>
              Cuando se abra una temporada la verás aquí. Esto es lo que trae un abono.
            </p>
          </div>
          <ul className={styles.emptyPerks}>
            <li>
              <strong>Un solo pago</strong>
              <span>Toda la temporada en una compra.</span>
            </li>
            <li>
              <strong>Tu mismo lugar</strong>
              <span>El mismo asiento en cada función.</span>
            </li>
            <li>
              <strong>Todo en tu cuenta</strong>
              <span>Los boletos de la temporada, juntos.</span>
            </li>
          </ul>
          <div className={styles.emptyActions}>
            <Link href="/" className={styles.emptyAction}>
              Ver la cartelera
            </Link>
            <Link href="/membresias" className={styles.emptyGhost}>
              Ver membresías
            </Link>
          </div>
        </section>
      ) : (
        <ul className={styles.plans} aria-label="Abonos">
          {passes.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={styles.plan}
                aria-pressed={selected === p.id}
                disabled={p.soldOut}
                onClick={() => {
                  setSelected(p.id);
                  setQty(1);
                }}
              >
                <span className={styles.planHead}>
                  <strong>{p.name}</strong>
                  <span className={styles.planPrice}>{formatPrice(Number(p.price))}</span>
                </span>
                <span className={styles.planMeta}>
                  {/^temporada/i.test(p.seasonLabel) ? p.seasonLabel : `Temporada ${p.seasonLabel}`}{' '}
                  · {p.eventCount} {p.eventCount === 1 ? 'función' : 'funciones'}
                  {p.soldOut ? ' · Agotado' : ''}
                </span>
                {p.description ? <span className={styles.planText}>{p.description}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}

      {pass ? (
        <section className={purchase.stack} aria-labelledby="abono-title">
          <h2 id="abono-title" className={purchase.title}>
            {pass.name}
          </h2>
          <p className={purchase.lead}>
            {range(pass.startsAt, pass.endsAt)}
            {pass.venue ? ` · ${pass.venue.name}, ${pass.venue.city}` : ''}
          </p>

          {pass.events.length ? (
            <ul
              className={`${purchase.seatList} ${styles.showList}`}
              aria-label="Funciones incluidas"
            >
              {pass.events.map((e) => (
                <li key={e.slug}>
                  <Link href={`/events/${e.slug}`} className={purchase.link}>
                    {e.title}
                  </Link>
                  <span className={styles.showDate}>{showFmt.format(new Date(e.startsAt))}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {benefitLabels(pass.benefits).length ? (
            <ul className={purchase.seatList} aria-label="Beneficios">
              {benefitLabels(pass.benefits).map((b) => (
                <li key={b}>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className={purchase.segment} role="group" aria-label="Cantidad de abonos">
            <button
              type="button"
              aria-label="Uno menos"
              disabled={qty <= 1}
              onClick={() => setQty((q) => Math.max(1, q - 1))}
            >
              −
            </button>
            <button type="button" aria-live="polite" aria-pressed="true" tabIndex={-1}>
              {qty} {qty === 1 ? 'abono' : 'abonos'}
            </button>
            <button
              type="button"
              aria-label="Uno más"
              disabled={qty >= MAX_QTY}
              onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))}
            >
              +
            </button>
          </div>

          <div className={purchase.segment} role="radiogroup" aria-label="Método de pago">
            {METHODS.filter((m) => offered.includes(m.id)).map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={method === m.id}
                aria-pressed={method === m.id}
                onClick={() => setMethod(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          {failure ? (
            <div className={purchase.error} role="alert">
              <span>{failure}</span>
            </div>
          ) : null}
        </section>
      ) : passes.length ? (
        <p className={purchase.lead}>Todos los abonos están agotados por ahora.</p>
      ) : null}

      {pass ? (
        <div className={purchase.dock}>
          <div className={purchase.dockInner}>
            <span className={styles.dockTotal}>
              <small>Total</small>
              {formatPrice(total)}
            </span>
            {signedIn ? (
              <TicketButton type="button" onClick={() => void buy()} disabled={busy}>
                {busy ? 'Preparando pago' : qty === 1 ? 'Pagar abono' : `Pagar ${qty} abonos`}
              </TicketButton>
            ) : (
              <Link href={LOGIN_BACK} className={styles.dockCta}>
                Entrar para comprar
              </Link>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
