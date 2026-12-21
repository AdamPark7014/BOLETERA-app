'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Field, TicketButton, formatEventDateTime, formatTicketAmount } from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { mensajeEnEspanol } from '@/lib/api-message';
import styles from './vender.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
const LOGIN_BACK = '/login?next=%2Fresale%2Fvender';

/**
 * El API de reventa responde varios mensajes en inglés («Price must be between
 * 560.00 and 2240.00»). Aquí se traducen a algo que el vendedor entienda; lo
 * que ya viene en español pasa tal cual.
 */
function resaleErrorMessage(status: number, raw?: string | string[]): string {
  const message = (Array.isArray(raw) ? raw.join('. ') : raw)?.trim() ?? '';
  const range = /price must be between ([\d.]+) and ([\d.]+)/i.exec(message);
  if (range) {
    const fmt = (v: string) => formatTicketAmount(Number(v));
    return `El precio debe estar entre ${fmt(range[1])} y ${fmt(range[2])}.`;
  }
  if (/ticket not found/i.test(message) || status === 404) {
    return 'No encontramos ese código de boleto. Cópialo tal cual del detalle de tu orden.';
  }
  if (/must be in sold status/i.test(message)) {
    return 'Ese boleto no se puede publicar: ya está en reventa, se usó o se reembolsó.';
  }
  if (/order history/i.test(message)) {
    return 'Ese boleto no viene de una compra y no se puede revender.';
  }
  if (/resale not allowed/i.test(message)) {
    return 'Este evento no permite reventa.';
  }
  // Lo que el API ya dice en español («El precio debe estar entre $390.00 y $780.00») pasa tal cual: antes solo
  // pasaba si traía una vocal acentuada y el rango de precio salía como «No pudimos publicar el boleto».
  const spanish = mensajeEnEspanol(message, '');
  if (spanish) return spanish;
  if (status === 403) return 'Solo el dueño del boleto puede publicarlo en reventa.';
  return 'No pudimos publicar el boleto. Revisa el código y el precio.';
}

type MyTicket = {
  code: string;
  label: string;
  when: string;
};

type MineResponse = {
  status: string;
  event: { title: string; startsAt: string };
  items?: {
    tickets?: {
      code: string;
      status: string;
      section?: string | null;
      row?: string | null;
      seatNumber?: string | null;
    }[];
  }[];
}[];

export default function ResaleSellPage() {
  const router = useRouter();
  const [ticketCode, setTicketCode] = useState('');
  const [mine, setMine] = useState<MyTicket[] | null>(null);

  // Con sesión, se elige el boleto de la lista en vez de teclear su código.
  useEffect(() => {
    if (!getToken()) {
      setMine([]);
      return;
    }
    const controller = new AbortController();
    fetch(`${API}/orders/mine`, { headers: authHeaders(), signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((orders: MineResponse) => {
        const now = Date.now();
        const list: MyTicket[] = [];
        for (const order of Array.isArray(orders) ? orders : []) {
          if (order.status !== 'COMPLETED') continue;
          if (new Date(order.event.startsAt).getTime() < now) continue;
          for (const item of order.items ?? []) {
            for (const t of item.tickets ?? []) {
              if (!t.code || (t.status && t.status !== 'SOLD')) continue;
              const seat = [
                t.section,
                t.row ? `Fila ${t.row}` : null,
                t.seatNumber ? `Asiento ${t.seatNumber}` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              list.push({
                code: t.code,
                label: `${order.event.title}${seat ? ` · ${seat}` : ''}`,
                when: formatEventDateTime(order.event.startsAt),
              });
            }
          }
        }
        setMine(list);
      })
      .catch(() => setMine([]));
    return () => controller.abort();
  }, []);
  const [askingPrice, setAskingPrice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!getToken()) {
      router.push(LOGIN_BACK);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/resale/listings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          ticketCode: ticketCode.trim(),
          askingPrice: Number(askingPrice),
        }),
      });
      // Con la sesión de 2 h, caducar a mitad del formulario es normal. Solo el
      // 401 es sesión caducada: el 403 es «ese boleto no es tuyo» y antes
      // cerraba la sesión del comprador por teclear mal un código.
      if (res.status === 401) {
        clearSession();
        setError('Tu sesión caducó. Vuelve a entrar y podrás publicar el boleto.');
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
      if (!res.ok) {
        throw new Error(resaleErrorMessage(res.status, data.message));
      }
      router.push('/resale');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <h1>Vender boleto</h1>

        <form onSubmit={submit} className={styles.form}>
          {mine && mine.length > 0 ? (
            <fieldset className={styles.picker}>
              <legend>Tu boleto</legend>
              {mine.map((t) => (
                <label
                  key={t.code}
                  className={styles.pick}
                  data-checked={ticketCode === t.code || undefined}
                >
                  <input
                    type="radio"
                    name="ticketPick"
                    value={t.code}
                    checked={ticketCode === t.code}
                    onChange={() => setTicketCode(t.code)}
                  />
                  <span>
                    <strong>{t.label}</strong>
                    <small>{t.when}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : mine === null ? (
            // Mientras llegan tus boletos no se enseña el campo del código: aparecía y se cambiaba por la lista.
            <p role="status" aria-live="polite" className={styles.loadingHint}>
              Buscando tus boletos…
            </p>
          ) : (
            <Field
              id="ticket-code"
              name="ticketCode"
              label="Código del boleto"
              value={ticketCode}
              onChange={(e) => setTicketCode(e.target.value)}
              placeholder="BL-XXXX"
              autoComplete="off"
              required
            />
          )}

          <Field
            id="asking-price"
            name="askingPrice"
            label="Precio de reventa (MXN)"
            kind="money"
            type="number"
            inputMode="numeric"
            min={1}
            value={askingPrice}
            onChange={(e) => setAskingPrice(e.target.value)}
            required
          />

          {error && (
            <p className={styles.error} role="alert">
              {error}{' '}
              {error.startsWith('Tu sesión') && <Link href={LOGIN_BACK}>Volver a entrar</Link>}
            </p>
          )}

          <TicketButton type="submit" disabled={loading}>
            {loading ? 'Publicando…' : 'Publicar listado'}
          </TicketButton>
        </form>

        <Link href="/resale" className={styles.back}>
          Volver a reventa
        </Link>
      </main>
    </>
  );
}
