'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Field, TicketButton, TicketState, formatEventDate } from '@boletera/ui';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { leerMensaje, mensajeEnEspanol } from '@/lib/api-message';
import { lugar } from '@/lib/tienda/lugar';
import { API_BASE as API } from '@/lib/api';
import { authHeaders } from '@/lib/auth';
import { formatMoney } from '@/lib/pricing';
import styles from './cuenta.module.scss';

type Sale = {
  id: string;
  status: 'ACTIVE' | 'SOLD' | 'CANCELLED' | 'DELISTED' | 'EXPIRED' | string;
  askingPrice: string;
  currency: string;
  event: { title: string; startsAt: string; slug: string };
  seat: string;
  payout: { amount: string; status: string; soldAt: string | null } | null;
};

const STATUS: Record<string, string> = {
  ACTIVE: 'A la venta',
  SOLD: 'Vendido',
  CANCELLED: 'Retirado',
  DELISTED: 'Retirado',
  EXPIRED: 'Vencido',
};

/**
 * «En reventa»: qué tengo publicado y cuánto recibiré. Solo aparece
 * si la persona ha publicado algo; si falla, no estorba al resto de la cuenta.
 */
export function MySalesSection() {
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [clabe, setClabe] = useState('');
  const [clabeMasked, setClabeMasked] = useState<string | null>(null);
  const [clabeMsg, setClabeMsg] = useState<string | null>(null);
  const [savingClabe, setSavingClabe] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saleMsg, setSaleMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/resale/mine`, {
      headers: authHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Sale[]) => setSales(Array.isArray(rows) ? rows : []))
      .catch(() => setSales([]));
    fetch(`${API}/resale/mine/clabe`, {
      headers: authHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.clabe) setClabeMasked(String(data.clabe));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  // Antes, sin ventas la pestaña quedaba en blanco (return null): ahora dice qué es y cómo empezar.
  if (!sales) {
    return (
      <section className={styles.section} aria-labelledby="sales-title">
        <h2 id="sales-title">En reventa</h2>
        <p className={styles.hint} role="status">
          Cargando tus ventas…
        </p>
      </section>
    );
  }
  if (sales.length === 0) {
    return (
      <section className={styles.section} aria-labelledby="sales-title">
        <h2 id="sales-title">En reventa</h2>
        <TicketState
          kind="empty"
          icon={<IconoModulo id="reventa" tam={80} />}
          title="Aún no vendes boletos"
          body="Si no puedes ir a un evento, ponlo en reventa oficial: el comprador recibe un QR nuevo y tú cobras lo que pediste."
          action={
            <Link href="/resale/vender" className="bt-action">
              Vender mi boleto
            </Link>
          }
        />
      </section>
    );
  }

  async function cancelSale(id: string) {
    setBusyId(id);
    setSaleMsg(null);
    try {
      const res = await fetch(`${API}/resale/listings/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (!res.ok) {
        setSaleMsg({
          kind: 'err',
          text: await leerMensaje(res, 'No pudimos retirar el boleto. Inténtalo de nuevo.'),
        });
        return;
      }
      setSales((rows) =>
        (rows ?? []).map((r) => (r.id === id ? { ...r, status: 'CANCELLED' } : r))
      );
      setSaleMsg({
        kind: 'ok',
        text: 'Listo, retiramos tu boleto de la reventa. Sigue siendo tuyo.',
      });
    } catch {
      setSaleMsg({
        kind: 'err',
        text: 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.',
      });
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  }

  async function saveClabe(e: React.FormEvent) {
    e.preventDefault();
    if (clabe.length !== 18) {
      setClabeMsg(
        `La CLABE lleva 18 dígitos; ${clabe.length ? `van ${clabe.length}` : 'escríbela completa'}.`
      );
      return;
    }
    setSavingClabe(true);
    setClabeMsg(null);
    try {
      const res = await fetch(`${API}/resale/mine/clabe`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ clabe }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setClabeMsg(
          mensajeEnEspanol(data.message, 'No pudimos guardar la CLABE. Revisa que sean 18 dígitos.')
        );
        return;
      }
      setClabeMasked(data.clabe ?? null);
      setClabe('');
      setClabeMsg('CLABE guardada para tus depósitos de reventa.');
    } catch {
      setClabeMsg('No pudimos guardar la CLABE. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setSavingClabe(false);
    }
  }

  const clabeHint =
    clabeMsg ??
    (clabeMasked
      ? `Guardada: ${clabeMasked}. Aquí ves el estado del depósito de cada venta.`
      : 'La usamos solo para depositarte lo de tus ventas.');

  return (
    <section className={styles.section} aria-labelledby="sales-title">
      <h2 id="sales-title">En reventa</h2>
      <form className={styles.clabeCard} onSubmit={saveClabe}>
        <Field
          id="ventas-clabe"
          label="CLABE para depósito"
          inputMode="numeric"
          autoComplete="off"
          maxLength={18}
          value={clabe}
          onChange={(e) => setClabe(e.target.value.replace(/\D/g, '').slice(0, 18))}
          placeholder={clabeMasked ?? '18 dígitos'}
          hint={clabeHint}
        />
        <TicketButton type="submit" variant="secondary" disabled={savingClabe}>
          {savingClabe ? 'Guardando…' : 'Guardar CLABE'}
        </TicketButton>
      </form>
      {saleMsg ? (
        <p
          className={saleMsg.kind === 'ok' ? styles.toastOk : styles.toastErr}
          role={saleMsg.kind === 'ok' ? 'status' : 'alert'}
        >
          {saleMsg.text}
        </p>
      ) : null}
      <ul className={styles.cardList}>
        {sales.map((s) => (
          <li key={s.id} className={styles.cardItem}>
            <div className={styles.cardHead}>
              <strong>{s.event.title}</strong>
              <span className={styles.saleStatus} data-status={s.status}>
                {STATUS[s.status] ?? s.status}
              </span>
            </div>
            <p className={styles.cardMeta}>
              {formatEventDate(s.event.startsAt)}
              {s.seat ? ` · ${lugar(s.seat)}` : ''}
            </p>
            {s.payout || s.status === 'ACTIVE' ? (
              <p className={styles.saleAmount}>
                {s.payout
                  ? `Recibes ${formatMoney(s.payout.amount, s.currency)} · ${
                      s.payout.status === 'PAID' ? 'depositado' : 'depósito en proceso'
                    }`
                  : `Publicado en ${formatMoney(s.askingPrice, s.currency)}`}
              </p>
            ) : null}
            {s.status === 'ACTIVE' ? (
              <div className={styles.saleActions}>
                <Link href="/resale" className={styles.cardLink}>
                  Ver en la reventa
                </Link>
                {confirmId === s.id ? (
                  <>
                    <span className={styles.saleAsk}>¿Retirar este boleto de la reventa?</span>
                    <TicketButton
                      type="button"
                      variant="secondary"
                      onClick={() => void cancelSale(s.id)}
                      disabled={busyId === s.id}
                    >
                      {busyId === s.id ? 'Retirando…' : 'Sí, retirar'}
                    </TicketButton>
                    <TicketButton
                      type="button"
                      variant="secondary"
                      onClick={() => setConfirmId(null)}
                      disabled={busyId === s.id}
                    >
                      No
                    </TicketButton>
                  </>
                ) : (
                  <TicketButton
                    type="button"
                    variant="secondary"
                    onClick={() => setConfirmId(s.id)}
                  >
                    Retirar de la reventa
                  </TicketButton>
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
