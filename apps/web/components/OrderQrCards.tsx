'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { StageArt } from '@boletera/ui';
import { ArteEvento } from '@/components/tienda/ArteEvento';
import type { ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import { shortWhen } from '@/lib/event-display';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import {
  DEVICE_REQUIRED_CODE,
  fetchOrderResource,
  readStoredOrderAccessToken,
} from '@/lib/order-access';
import { Icono } from './tienda/Icono';
import { DeviceGate } from './DeviceGate';
import { plainSeatLabel, seatNote } from './seatmap/seat-labels';
import { readLastTicketQr, saveLastTicketQr } from '@/lib/offline-ticket';
import styles from './OrderQrCards.module.scss';
import ring from './OrderQrCards-ring.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
/** Ventana del QR firmado (~15 s); el anillo y el sondeo usan el mismo periodo. */
const POLL_MS = 15_000;

type QrData = {
  tickets: { id: string; code: string; qrPayload: string; qrDataUrl?: string }[];
  eventTitle: string;
};

export type TicketSeat = {
  code: string;
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
  gate?: string | null;
  holderName?: string | null;
  /** Tipo de comprador («Niño», «INAPAM»); la puerta lo revisa. null = general. */
  buyerTypeName?: string | null;
};

export type TicketEvent = {
  title: string;
  startsAt?: string | null;
  /** Zona IANA del evento, si la API la manda; sin ella, la hora de México. */
  timezone?: string | null;
  venueName?: string | null;
  image?: string | null;
  arte?: ArteDelEvento | null;
  slug?: string | null;
};

/**
 * Boletos como boleto (Boleto.dc.html): imagen arriba, sección/fila/asiento en
 * titular, línea punteada con muescas y el QR sobre blanco con marco dorado.
 *
 * `GET /orders/:publicId/qrcodes` exige credencial: el `accessToken` del
 * comprador invitado o el JWT. El padre normalmente ya lo resolvió (viene del
 * enlace del correo); si no lo pasa, se recupera el archivado para esta orden
 * antes de rendirse.
 *
 * La firma del QR rota ~cada 15s: hay que refrescar sin reload o falla en puerta.
 */
export function OrderQrCards({
  publicId,
  accessToken,
  event,
  seats = [],
  expectedCount = 1,
  allowTransfer = true,
  allowResale = true,
  holderName,
  onDeviceVerified,
}: {
  publicId: string;
  accessToken?: string | null;
  event?: TicketEvent | null;
  seats?: TicketSeat[];
  /** Cuántos boletos pintar en esqueleto mientras llegan los QR (sin saltos). */
  expectedCount?: number;
  allowTransfer?: boolean;
  allowResale?: boolean;
  holderName?: string | null;
  /** Tras confirmar el teléfono: el padre vuelve a leer la orden (códigos, PDF). */
  onDeviceVerified?: () => void;
}) {
  const [data, setData] = useState<QrData | null>(null);
  const [denied, setDenied] = useState(false);
  const [needsDevice, setNeedsDevice] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = async (isRefresh: boolean) => {
      const token = accessToken ?? readStoredOrderAccessToken(publicId);
      if (isRefresh) setRefreshing(true);
      try {
        const res = await fetchOrderResource<QrData>(API, publicId, '/qrcodes', token);
        if (cancelled) return;
        if (res.ok) {
          setData(res.data);
          setDenied(false);
          setNeedsDevice(false);
          setLoadedAt(Date.now());
          saveLastTicketQr({
            publicId,
            tickets: res.data.tickets,
            eventTitle: res.data.eventTitle,
            savedAt: Date.now(),
          });
        } else if (res.forbidden && res.code === DEVICE_REQUIRED_CODE) {
          // Solo el enlace del correo: falta confirmar este teléfono con el código.
          setNeedsDevice(true);
          if (timer) clearInterval(timer);
        } else if (res.forbidden) {
          const cached = readLastTicketQr(publicId);
          if (cached) {
            setData({ tickets: cached.tickets, eventTitle: cached.eventTitle });
            setDenied(false);
            setLoadedAt(cached.savedAt);
          } else {
            setDenied(true);
            if (timer) clearInterval(timer);
          }
        } else {
          const cached = readLastTicketQr(publicId);
          if (cached && !isRefresh) {
            setData({ tickets: cached.tickets, eventTitle: cached.eventTitle });
            setLoadedAt(cached.savedAt);
          }
        }
      } finally {
        if (!cancelled && isRefresh) setRefreshing(false);
      }
    };

    void load(false);
    timer = setInterval(() => {
      void load(true);
    }, POLL_MS);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [publicId, accessToken, attempt]);

  // Reloj del anillo «cambia en N s»: solo visual, el sondeo manda.
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (needsDevice) {
    return (
      <DeviceGate
        publicId={publicId}
        accessToken={accessToken ?? readStoredOrderAccessToken(publicId)}
        onVerified={() => {
          setNeedsDevice(false);
          setAttempt((n) => n + 1);
          onDeviceVerified?.();
        }}
      />
    );
  }

  if (denied) {
    return (
      <section className={styles.section}>
        <h2 className={styles.title}>Códigos QR de acceso</h2>
        <p className={styles.notice} role="status">
          No pudimos mostrar tus códigos QR con este enlace. Ábrelo desde el correo de confirmación
          o inicia sesión con el correo de la compra: los boletos siguen emitidos.
        </p>
      </section>
    );
  }

  const left = loadedAt && now ? Math.max(0, Math.ceil((POLL_MS - (now - loadedAt)) / 1000)) : null;
  const progress = left != null ? left / (POLL_MS / 1000) : 1;
  const list = data?.tickets ?? [];
  const placeholders = data ? 0 : Math.max(1, expectedCount);
  const total = list.length || placeholders;

  return (
    <section className={styles.section} aria-labelledby="boletos-title">
      <h2 className="sr-only" id="boletos-title">
        Tus boletos
      </h2>
      <p className="sr-only" role="status">
        {refreshing ? 'Actualizando códigos' : ''}
      </p>
      <ul className={styles.grid}>
        {list.map((t, index) => {
          const seat = seats.find((s) => s.code === t.code);
          return (
            <li key={t.id}>
              <Stub
                event={event}
                seat={seat}
                index={index}
                total={total}
                qr={t.qrDataUrl}
                code={t.code}
                left={left}
                progress={progress}
                now={now}
                allowTransfer={allowTransfer}
                allowResale={allowResale}
                holderName={seat?.holderName ?? holderName}
              />
            </li>
          );
        })}
        {Array.from({ length: placeholders }).map((_, index) => (
          <li key={`skel-${index}`}>
            <Stub
              event={event}
              index={index}
              total={total}
              left={null}
              progress={1}
              loading
              holderName={holderName}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stub({
  event,
  seat,
  index,
  total,
  qr,
  code,
  left,
  progress,
  now = 0,
  loading = false,
  allowTransfer = true,
  allowResale = true,
  holderName,
}: {
  event?: TicketEvent | null;
  seat?: TicketSeat;
  index: number;
  total: number;
  qr?: string;
  code?: string;
  left: number | null;
  progress: number;
  /** Hora actual (ms) para el reloj «En vivo»; 0 mientras no hay reloj. */
  now?: number;
  loading?: boolean;
  allowTransfer?: boolean;
  allowResale?: boolean;
  holderName?: string | null;
}) {
  const general = !seat?.section && !seat?.row && !seat?.seatNumber;
  const facts = [
    ...(holderName ? [{ k: 'Titular', v: holderName }] : []),
    ...(seat?.buyerTypeName ? [{ k: 'Tipo', v: seat.buyerTypeName }] : []),
    ...(seat?.gate ? [{ k: 'Puerta', v: seat.gate }] : []),
    ...(general
      ? [{ k: 'Acceso', v: 'General' }]
      : [
          { k: 'Sección', v: seat?.section ? plainSeatLabel(seat.section) : '—' },
          { k: 'Fila', v: seat?.row || '—' },
          { k: 'Asiento', v: seat?.seatNumber || '—' },
        ]),
  ];
  // «Visibilidad limitada» viaja pegado al nombre de la sección: se dice aparte, en una etiqueta, no dentro de ella.
  const viewNote = seat?.section ? seatNote([seat.section]) : null;
  const dashOffset = 100 * (1 - Math.max(0, Math.min(1, progress)));

  return (
    <article className={styles.ticket} aria-label={`Boleto ${index + 1} de ${total}`}>
      <div className={styles.media}>
        {event?.arte || event?.image ? (
          <span className={styles.cover}>
            <ArteEvento
              arte={event.arte ?? null}
              variante="banner"
              respaldo={event.image ?? null}
              alt=""
              sizes="(max-width: 720px) 100vw, 400px"
            />
          </span>
        ) : (
          <StageArt seed={event?.slug ?? 'boleto'} fade={false} className={styles.cover} />
        )}
        <span className={styles.mediaShade} />
        <span className={styles.count}>
          Boleto {index + 1} de {total}
        </span>
      </div>

      {/* El título va debajo del arte, no encima: muchos pósters ya traen su propio texto y se enciman. */}
      <div className={styles.mediaCopy}>
        <strong className={styles.eventTitle}>{event?.title ?? 'Tu evento'}</strong>
        <span>
          {[
            event?.startsAt ? shortWhen(event.startsAt, event.timezone) : null,
            event?.startsAt ? notaDeHora({ timezone: event.timezone }) : null,
            event?.venueName,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>

      {/* El QR primero: es lo que se busca en la puerta; el lugar va debajo, tras el corte. */}
      <div className={styles.qrArea}>
        {qr && now ? (
          // Reloj con segundos: en la puerta se ve que la pantalla está viva y no es
          // una captura: el reloj corre y una luz cruza la pastilla. Encima del QR no pasa nada.
          <span className={styles.livePill}>
            <span className={styles.liveSheen} aria-hidden="true" />
            <i aria-hidden="true" />
            En vivo
            <time dateTime={new Date(now).toISOString()}>
              {new Date(now).toLocaleTimeString('es-MX', { hour12: false })}
            </time>
          </span>
        ) : null}
        <div className={ring.qrRingWrap}>
          <svg className={ring.qrRing} viewBox="0 0 100 100" aria-hidden="true">
            {/* Sigue el contorno del cuadro: un círculo detrás solo asomaba por los lados. */}
            <rect x="2" y="2" width="96" height="96" rx="11" className={ring.qrRingTrack} />
            <rect
              x="2"
              y="2"
              width="96"
              height="96"
              rx="11"
              pathLength={100}
              className={ring.qrRingProgress}
              style={{ strokeDasharray: 100, strokeDashoffset: dashOffset }}
            />
          </svg>
          <div className={styles.qrFrame}>
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={`Código QR del boleto ${code ?? ''}`} width={220} height={220} />
            ) : (
              <span className={styles.qrSkeleton} role={loading ? 'status' : undefined}>
                {loading ? <span className="sr-only">Cargando código QR…</span> : null}
              </span>
            )}
          </div>
        </div>
        <span className={styles.rotateText}>
          {left != null ? `Cambia en ${left} s` : 'Preparando código…'}
        </span>
        {code ? (
          <code className={styles.code}>{code}</code>
        ) : (
          <span className={styles.code}>&nbsp;</span>
        )}
      </div>

      <div className={styles.perforation} aria-hidden="true" />

      <dl className={styles.facts}>
        {facts.map((f) => (
          // Titular y tipo van en su propio renglón: junto a la butaca se encimaban.
          <div
            key={f.k}
            data-wide={
              f.k === 'Titular' || f.k === 'Tipo' || (f.k === 'Sección' && f.v.length > 12)
                ? ''
                : undefined
            }
          >
            <dt>{f.k}</dt>
            <dd>{f.v}</dd>
          </div>
        ))}
      </dl>
      {viewNote ? <p className={styles.viewTag}>{viewNote}</p> : null}

      {!loading ? (
        <div className={styles.stubActions}>
          {/* PDF, reenviar y calendario son de toda la orden: van una vez, en «Acciones». */}
          {allowTransfer ? (
            <Link href="/cuenta?tab=transferir" className={styles.stubButton}>
              <Icono nombre="transferir" tam={18} />
              Transferir
            </Link>
          ) : null}
          {allowResale ? (
            <Link href="/resale/vender" className={styles.stubButton}>
              <Icono nombre="reventa" tam={18} />
              Revender
            </Link>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
