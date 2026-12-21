'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { TicketButton, TicketState, formatEventDateTime } from '@boletera/ui';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { API_BASE as API } from '@/lib/api';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import { fetchWallet, ticketSeatText, type WalletEvent, type WalletTicket } from '@/lib/wallet';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import styles from './boleto.module.scss';

/** El QR se vuelve a pedir cada tanto: si el boleto cambió de manos, el API deja de dárselo a este usuario. */
const REFRESH_MS = 15_000;

/** `noqr`: la cartera dice que el boleto es de esta persona pero el API no le entrega el QR. */
type Phase = 'loading' | 'ready' | 'denied' | 'cancelled' | 'noqr' | 'error';

/**
 * Boleto recibido por transferencia o comprado en reventa: no viene de ninguna orden propia, así que no puede abrirse
 * desde `/orders/:id`. Los datos salen de la cartera (`/orders/mine/wallet`) y el QR de `GET /access/tickets/:id/qr`,
 * con el JWT en el encabezado. Nada del QR ni de la clave de firma va en la URL, en un registro ni en el almacenamiento.
 */
export default function ReceivedTicketPage() {
  const router = useRouter();
  const params = useParams<{ ticketId: string }>();
  const ticketId = decodeURIComponent(String(params?.ticketId ?? ''));
  const [phase, setPhase] = useState<Phase>('loading');
  const [event, setEvent] = useState<WalletEvent | null>(null);
  const [ticket, setTicket] = useState<WalletTicket | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  const loginBack = `/login?next=${encodeURIComponent(`/boletos/${ticketId}`)}`;

  const loadQr = useCallback(async (): Promise<'ok' | 'denied' | 'expired' | 'error'> => {
    try {
      const res = await fetch(`${API}/access/tickets/${encodeURIComponent(ticketId)}/qr`, {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401) return 'expired';
      if (res.status === 403 || res.status === 404) return 'denied';
      if (!res.ok) return 'error';
      const data = (await res.json()) as { payload?: string };
      if (!data.payload) return 'error';
      const QRCode = await import('qrcode');
      setQr(
        await QRCode.toDataURL(data.payload, {
          margin: 1,
          width: 520,
          errorCorrectionLevel: 'M',
          color: { dark: '#000000', light: '#ffffff' },
        })
      );
      return 'ok';
    } catch {
      return 'error';
    }
  }, [ticketId]);

  useEffect(() => {
    if (!getToken()) {
      router.replace(loginBack);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    async function start() {
      const wallet = await fetchWallet(controller.signal);
      if (stopped) return;
      if (!wallet.ok) {
        if (wallet.status === 401 || wallet.status === 403) {
          clearSession();
          router.replace(loginBack);
          return;
        }
        setPhase('error');
        return;
      }
      const group = wallet.events.find((e) => e.tickets.some((t) => t.id === ticketId));
      const mine = group?.tickets.find((t) => t.id === ticketId);
      if (!group || !mine) {
        setPhase('denied');
        return;
      }
      setEvent(group);
      setTicket(mine);
      if (group.status === 'CANCELLED') {
        setPhase('cancelled');
        return;
      }
      const first = await loadQr();
      if (stopped) return;
      if (first === 'expired') {
        clearSession();
        router.replace(loginBack);
        return;
      }
      if (first === 'denied') {
        setPhase('noqr');
        return;
      }
      setPhase(first === 'ok' ? 'ready' : 'error');
      if (first === 'ok') {
        timer = setInterval(async () => {
          const again = await loadQr();
          if (stopped) return;
          if (again === 'denied') {
            setQr(null);
            setPhase('denied');
            if (timer) clearInterval(timer);
          }
        }, REFRESH_MS);
      }
    }
    void start();
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearInterval(timer);
    };
    // loginBack depende solo de ticketId, que ya está en loadQr.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, loadQr, router]);

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Mis boletos', href: '/cuenta' }, { label: 'Boleto' }]} />

        {phase === 'loading' ? (
          <p className={styles.loading} role="status">
            Cargando tu boleto…
          </p>
        ) : null}

        {phase === 'denied' ? (
          <TicketState
            kind="empty"
            title="Este boleto ya no está a tu nombre"
            body="Si lo transferiste o lo vendiste, ya lo tiene otra persona. Tus boletos vigentes están en Mis boletos."
            action={
              <Link href="/cuenta" className="bt-action">
                Ir a Mis boletos
              </Link>
            }
          />
        ) : null}

        {phase === 'error' ? (
          <TicketState
            kind="error"
            title="No pudimos abrir tu boleto"
            body="Puede ser tu conexión o algo temporal de nuestro lado. Tu boleto no se pierde: vuelve a intentarlo."
            action={
              <TicketButton
                type="button"
                variant="secondary"
                onClick={() => window.location.reload()}
              >
                Reintentar
              </TicketButton>
            }
          />
        ) : null}

        {(phase === 'ready' || phase === 'cancelled' || phase === 'noqr') && event && ticket ? (
          <article className={styles.stub} aria-labelledby="boleto-titulo">
            <header className={styles.head}>
              <p className={styles.when}>
                {formatEventDateTime(event.startsAt, event.timezone)}
                {notaDeHora({ timezone: event.timezone })
                  ? ` · ${notaDeHora({ timezone: event.timezone })}`
                  : ''}
              </p>
              <h1 id="boleto-titulo">{event.title}</h1>
              {event.venue ? <p className={styles.venue}>{event.venue}</p> : null}
            </header>

            {phase === 'noqr' ? (
              <div className={styles.noQr} role="alert">
                <p>
                  Por ahora no podemos mostrar el código QR de este boleto. Sigue a tu nombre y no
                  se pierde.
                </p>
                <div className={styles.noQrActions}>
                  <TicketButton
                    type="button"
                    variant="secondary"
                    onClick={() => window.location.reload()}
                  >
                    Reintentar
                  </TicketButton>
                  <Link href="/ayuda" className={styles.helpLink}>
                    Pedir ayuda
                  </Link>
                </div>
              </div>
            ) : null}

            {phase === 'cancelled' ? (
              <p className={styles.cancelled} role="status">
                Evento cancelado. Este boleto ya no sirve para entrar; si pagaste, te devolvemos tu
                dinero.
              </p>
            ) : phase === 'ready' ? (
              <div className={styles.qrBlock}>
                <div className={styles.qrFrame}>
                  {qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qr}
                      alt={`Código QR del boleto ${ticket.code}`}
                      width={240}
                      height={240}
                    />
                  ) : (
                    <span className={styles.qrSkeleton} role="status">
                      <span className="sr-only">Cargando código QR…</span>
                    </span>
                  )}
                </div>
                <p className={styles.hint}>
                  Muéstralo en la entrada. Sube el brillo de tu pantalla.
                </p>
              </div>
            ) : null}

            <dl className={styles.facts}>
              <div>
                <dt>Lugar</dt>
                <dd>{ticketSeatText(ticket)}</dd>
              </div>
              {ticket.gate ? (
                <div>
                  <dt>Puerta</dt>
                  <dd>{ticket.gate}</dd>
                </div>
              ) : null}
              {ticket.holderName ? (
                <div>
                  <dt>A nombre de</dt>
                  <dd>{ticket.holderName}</dd>
                </div>
              ) : null}
              {ticket.buyerType ? (
                <div>
                  <dt>Tipo</dt>
                  <dd>{ticket.buyerType}</dd>
                </div>
              ) : null}
              <div>
                <dt>Código</dt>
                <dd>
                  <code>{ticket.code}</code>
                </dd>
              </div>
            </dl>
          </article>
        ) : null}
      </main>
    </>
  );
}
