'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { networkError } from '@/lib/api-errors';
import { leerMensaje } from '@/lib/api-message';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import type { NombreGlifo } from '@/components/inicio/glifos';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import styles from './membresias.module.scss';
import { periodLabel, periodSuffix, type CheckoutStatus, type PublicPlan } from './types';
import { formatPrice } from '@boletera/ui';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';
const LOGIN_BACK = '/login?next=%2Fmembresias';

const METHODS = [
  { id: 'CARD', label: 'Tarjeta', icono: 'tarjeta' },
  { id: 'SPEI', label: 'SPEI', icono: 'spei' },
  { id: 'OXXO', label: 'OXXO', icono: 'oxxo' },
] as const;

/** El icono del beneficio según lo que dice su tipo o su nombre; sin pista, el sello de verificado. */
function iconoBeneficio(tipo: string, nombre: string): NombreGlifo {
  const t = `${tipo} ${nombre}`.toLowerCase();
  if (/socio|vip|black/.test(t)) return 'crown-fill';
  if (/preventa|presale|early|anticip/.test(t)) return 'ticket';
  if (/descuent|discount|%/.test(t)) return 'percent';
  if (/acceso|access|lounge|sala/.test(t)) return 'lock-simple-fill';
  return 'seal-check-fill';
}
type MethodId = (typeof METHODS)[number]['id'];

/**
 * Elegir plan → método → pagar. El cobro es el de las órdenes (Banorte): el API
 * crea el intent y aquí solo se sigue la acción que devuelve.
 */
export function PlanesClient({ plans }: { plans: PublicPlan[] }) {
  const router = useRouter();
  const firstOpen = plans.find((p) => !p.soldOut) ?? null;
  const [selected, setSelected] = useState<string | null>(firstOpen?.id ?? null);
  const [method, setMethod] = useState<MethodId>('CARD');
  const [offered, setOffered] = useState<MethodId[]>(['CARD', 'SPEI', 'OXXO']);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setSignedIn(Boolean(getToken()));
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
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!offered.includes(method)) setMethod(offered[0]);
  }, [offered, method]);

  const plan = plans.find((p) => p.id === selected) ?? null;

  async function buy() {
    if (!plan) return;
    if (!getToken()) {
      router.push(LOGIN_BACK);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(`${API}/memberships/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ planId: plan.id, paymentMethod: method }),
      });
      if (res.status === 401) {
        clearSession();
        router.push(LOGIN_BACK);
        return;
      }
      if (!res.ok) {
        // «Ya tienes este plan vigente hasta…» llega en español con 409: readApiError lo cambiaba por el aviso de
        // asientos apartados de la compra de boletos.
        setFailure(await leerMensaje(res, 'No pudimos iniciar la compra. Inténtalo de nuevo.'));
        return;
      }
      const checkout = (await res.json()) as CheckoutStatus;
      // Tarjeta real: a Payworks. En demo y en SPEI/OXXO, a la pantalla de pago.
      if (checkout.payment.redirectUrl && !checkout.payment.demo) {
        window.location.href = checkout.payment.redirectUrl;
        return;
      }
      router.push(`/membresias/pago/${encodeURIComponent(checkout.publicId)}`);
    } catch (e) {
      setFailure(networkError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const faltan = plans.every((p) => p.soldOut);
  return (
    <div className={styles.plG}>
      <div className={styles.plC}>
        <section aria-labelledby="pls">
          <h2 className={styles.sh} id="pls">
            Planes
          </h2>
          <div className={styles.pls} role="radiogroup" aria-labelledby="pls">
            {plans.map((p) => (
              <label
                key={p.id}
                className={`${styles.pl} ${selected === p.id ? styles.on : ''} ${p.soldOut ? styles.sin : ''}`}
              >
                <input
                  type="radio"
                  name="plan"
                  value={p.id}
                  checked={selected === p.id}
                  disabled={p.soldOut}
                  onChange={() => setSelected(p.id)}
                />
                <span className={styles.plT}>
                  <b>{p.name}</b>
                  <small>
                    {p.tier} · {periodLabel(p.billingPeriod)}
                    {p.soldOut ? ' · Sin cupo' : ''}
                  </small>
                  {p.description ? <em>{p.description}</em> : null}
                </span>
                <span className={styles.plP}>
                  <b>
                    {formatPrice(Number(p.price))} <small>{periodSuffix(p.billingPeriod)}</small>
                  </b>
                </span>
                <i className={styles.mtR}>
                  <Icono nombre="check-bold" tam={14} />
                </i>
              </label>
            ))}
          </div>
        </section>

        {plan ? (
          <section aria-labelledby="bf">
            <h2 className={styles.sh} id="bf">
              Beneficios de {plan.name}
            </h2>
            {plan.benefits.length === 0 ? (
              <p className={styles.mhL}>Este plan todavía no tiene beneficios publicados.</p>
            ) : (
              <ul className={styles.bfs}>
                {plan.benefits.map((b) => (
                  <li key={b.id}>
                    <i className={styles.ib}>
                      <Icono nombre={iconoBeneficio(b.type, b.name)} tam={24} />
                    </i>
                    <div>
                      <b>{b.name}</b>
                      {b.description ? <span>{b.description}</span> : null}
                    </div>
                    {b.redemptionLimit != null ? (
                      <span className={styles.usos}>
                        {b.redemptionLimit} {b.redemptionLimit === 1 ? 'uso' : 'usos'}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : faltan ? (
          <p className={styles.mhL}>Todos los planes están sin cupo por ahora.</p>
        ) : null}
      </div>

      {plan ? (
        <aside className={`${styles.payC} ${styles.card}`} aria-label="Pago de la membresía">
          <h2>Método de pago</h2>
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
              <small>{plan.name}</small>
            </span>
            <strong>{formatPrice(Number(plan.price))}</strong>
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
              {busy ? 'Preparando pago…' : 'Pagar membresía'}
            </button>
          ) : (
            <Link href={LOGIN_BACK} className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}>
              Entrar para comprar
            </Link>
          )}
          <p className={`${styles.fine} ${styles.c}`}>
            Con tarjeta pagas en la página de tu banco; con SPEI u OXXO te damos una referencia.
          </p>
        </aside>
      ) : null}
    </div>
  );
}
