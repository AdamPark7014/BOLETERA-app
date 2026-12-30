'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatEventDateTime, formatTicketAmount } from '@boletera/ui';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { comun as c } from '@/components/inicio/Campo';
import { Crumbs } from '@/components/Crumbs';
import { Icono } from '@/components/inicio/Icono';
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
  /** Título del evento: con él se busca su foto en la cartelera. */
  evento: string;
  slug?: string;
};

type MineResponse = {
  status: string;
  event: { title: string; startsAt: string; slug?: string; timezone?: string | null };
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
                when: `${formatEventDateTime(order.event.startsAt, zonaDelEvento(order.event))}${notaDeHora(order.event) ? ` · ${notaDeHora(order.event)}` : ''}`,
                evento: order.event.title,
                slug: order.event.slug,
              });
            }
          }
        }
        setMine(list);
      })
      .catch(() => setMine([]));
    return () => controller.abort();
  }, []);
  // Foto de cada evento: la lista de boletos no la trae, se toma de la cartelera por nombre. Sin ella, solo texto.
  const [fotos, setFotos] = useState<Record<string, string>>({});
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/discovery/events?limit=100`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((lista: { title?: string; slug?: string; image?: string | null }[]) => {
        const mapa: Record<string, string> = {};
        for (const ev of Array.isArray(lista) ? lista : []) {
          if (!ev.image) continue;
          if (ev.title) mapa[ev.title] = ev.image;
          if (ev.slug) mapa[ev.slug] = ev.image;
        }
        setFotos(mapa);
      })
      .catch(() => undefined);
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

  const precioConError = error !== '' && !error.startsWith('Tu sesión') && /precio/i.test(error);

  return (
    <div className={styles.px}>
      <div className={styles.wrap}>
        <div className={styles.migas}>
          <Crumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Reventa oficial', href: '/resale' },
              { label: 'Vender boleto' },
            ]}
          />
        </div>
        <div className={styles.vdG}>
          <form onSubmit={submit} className={`${styles.card} ${styles.vdF}`}>
            <h1>Vender boleto</h1>

            {mine && mine.length > 0 ? (
              <fieldset className={styles.vdS}>
                <legend>Tu boleto</legend>
                {mine.map((t) => {
                  const foto = (t.slug && fotos[t.slug]) || fotos[t.evento];
                  return (
                    <label key={t.code} className={`${styles.vb} `}>
                      <input
                        type="radio"
                        name="ticketPick"
                        value={t.code}
                        checked={ticketCode === t.code}
                        onChange={() => setTicketCode(t.code)}
                      />
                      {foto ? (
                        // eslint-disable-next-line @next/next/no-img-element -- miniatura 1:1 del evento
                        <img
                          className={styles.th}
                          src={foto}
                          alt=""
                          width={64}
                          height={64}
                          loading="lazy"
                        />
                      ) : null}
                      <span>
                        <b>{t.label}</b>
                        <small>{t.when}</small>
                      </span>
                      <i>
                        <Icono nombre="check-bold" tam={14} />
                      </i>
                    </label>
                  );
                })}
              </fieldset>
            ) : mine === null ? (
              // Mientras llegan tus boletos no se enseña el campo del código: aparecía y se cambiaba por la lista.
              <p role="status" aria-live="polite" className={styles.cargando}>
                Buscando tus boletos…
              </p>
            ) : (
              <label className={c.fld} htmlFor="ticket-code">
                <span>Código del boleto</span>
                <input
                  id="ticket-code"
                  name="ticketCode"
                  value={ticketCode}
                  onChange={(e) => setTicketCode(e.target.value)}
                  placeholder="BLT-XXXX"
                  autoComplete="off"
                  required
                />
              </label>
            )}

            <label className={`${c.fld} ${precioConError ? c.err : ''}`} htmlFor="asking-price">
              <span>Precio de reventa (MXN)</span>
              <div className={c.mny}>
                <i>$</i>
                <input
                  id="asking-price"
                  name="askingPrice"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  value={askingPrice}
                  onChange={(e) => setAskingPrice(e.target.value)}
                  aria-invalid={precioConError || undefined}
                  aria-describedby={precioConError ? 'pr-err' : undefined}
                  required
                />
              </div>
              {precioConError ? (
                <small id="pr-err" role="alert">
                  <Icono nombre="warning-circle-fill" tam={16} />
                  {error}
                </small>
              ) : null}
            </label>

            {error && !precioConError ? (
              <p className={styles.error} role="alert">
                {error}{' '}
                {error.startsWith('Tu sesión') && <Link href={LOGIN_BACK}>Volver a entrar</Link>}
              </p>
            ) : null}

            <button
              type="submit"
              className={`${c.btn} ${c.btnInk} ${c.lg} ${c.block}`}
              disabled={loading}
            >
              {loading ? 'Publicando…' : 'Publicar boleto'}
            </button>
            <p className={styles.vdL}>
              <Link href="/resale">
                <Icono nombre="arrow-left-bold" tam={16} />
                Volver a reventa
              </Link>
            </p>
          </form>

          <aside className={styles.vdI} aria-label="Cómo funciona">
            <h2 className={styles.sh}>Cómo funciona</h2>
            <ol className={`${styles.cfL} ${styles.v}`}>
              <li>
                <b>1</b>
                <p>Publicas tu boleto con un precio dentro del tope del evento.</p>
              </li>
              <li>
                <b>2</b>
                <p>Quien lo compra paga ese precio más un cargo por servicio.</p>
              </li>
              <li>
                <b>3</b>
                <p>
                  Tu QR deja de valer, el comprador recibe uno nuevo y a ti te depositan lo de la
                  venta.
                </p>
              </li>
            </ol>
          </aside>
        </div>
      </div>
    </div>
  );
}
