'use client';

import { diaConMes } from '@/lib/inicio/fechas';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { formatTicketAmount } from '@boletera/ui';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { cartelDe } from '@/lib/inicio/datos';
import type { Cartel, EventoInicio } from '@/lib/inicio/tipos';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import styles from './espera.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
/** Desde aquí el reloj avisa: quedan menos de dos minutos. */
const AVISO_S = 120;

export type Claim = {
  id: string;
  quantity: number;
  offerId: string | null;
  facePrice: number | null;
  claimExpiresAt: string;
  email: string;
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    /** Zona IANA del evento, si la API la manda; si no, se toma de la cartelera o es la de México. */
    timezone?: string | null;
  };
};

export type View =
  | { kind: 'loading' }
  | { kind: 'error'; title: string; body: string; icono: 'nu' | 'bad'; reintentar?: boolean }
  | { kind: 'ready'; claim: Claim }
  | { kind: 'expired' };

function segundosHasta(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000));
}

/** Cuenta regresiva del turno: mm:ss, con aviso en los últimos dos minutos. */
function useReloj(expiraIso: string | null, alAgotar: () => void) {
  const [restan, setRestan] = useState(() => (expiraIso ? segundosHasta(expiraIso) : 0));
  useEffect(() => {
    if (!expiraIso) return;
    const leer = () => {
      const s = segundosHasta(expiraIso);
      setRestan(s);
      if (s <= 0) alAgotar();
    };
    leer();
    const id = window.setInterval(leer, 1000);
    return () => window.clearInterval(id);
  }, [expiraIso, alAgotar]);
  const mm = String(Math.floor(restan / 60)).padStart(2, '0');
  const ss = String(restan % 60).padStart(2, '0');
  return { texto: `${mm}:${ss}`, aviso: restan > 0 && restan <= AVISO_S };
}

function Turno({
  claim,
  cartel,
  alAgotar,
  alComprar,
}: {
  claim: Claim;
  cartel: Cartel | null;
  alAgotar: () => void;
  alComprar: () => void;
}) {
  const reloj = useReloj(claim.claimExpiresAt, alAgotar);
  const foco = cartel ? focoCss(cartel.foto, 'card') : null;
  const vars = {
    '--ev-h': cartel?.tono.h ?? 38,
    '--k': cartel?.tono.k ?? 0.42,
    '--fx': foco?.x ?? '50%',
    '--fy': foco?.y ?? '35%',
  } as CSSProperties;
  const inicio = new Date(claim.event.startsAt);
  // El turno se lee en la hora del recinto: la del cartel (viene de la cartelera) o la del propio turno.
  const zona = cartel?.fecha.zona ?? zonaDelEvento(claim.event);
  const nota = notaDeHora({ timezone: zona });
  const chip = cartel
    ? diaConMes(cartel.fecha)
    : new Intl.DateTimeFormat('es-MX', {
        timeZone: zona,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(inicio);
  const hora =
    cartel?.fecha.hora ??
    new Intl.DateTimeFormat('es-MX', {
      timeZone: zona,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(inicio);
  return (
    <section className={styles.wt} style={vars} aria-labelledby="wt-t">
      <figure className={styles.wtPh}>
        {cartel ? (
          <FotoEvento
            foto={cartel.foto}
            fuentes={[{ variante: 'card', sizes: '(max-width: 720px) 100vw, 40vw' }]}
            legado={{ ancho: 800, alto: 1000, sizes: '(max-width: 720px) 100vw, 40vw' }}
          />
        ) : null}
        <span
          className={styles.pChip}
          data-lado={foco && Number.parseFloat(foco.x) > 55 ? undefined : 'der'}
        >
          {chip}
          <em>
            {hora}
            {nota ? ` · ${nota}` : ''}
          </em>
        </span>
      </figure>
      <div className={styles.wtC}>
        <p className={styles.wtK}>Lista de espera</p>
        <h1 id="wt-t">{claim.event.title}</h1>
        <p className={styles.wtM}>
          Aviso para <span className={styles.wtE}>{claim.email}</span>
          {claim.quantity > 1 ? (
            <>
              <span className={styles.wtSep}> · </span>
              <span className={styles.wtQ}>{claim.quantity}&nbsp;boletos</span>
            </>
          ) : null}
        </p>
        {claim.facePrice != null ? (
          <p className={styles.wtP}>
            Precio&nbsp;original <b>{formatTicketAmount(claim.facePrice)}</b>
          </p>
        ) : (
          <p className={styles.wtP}>Al precio original del evento</p>
        )}
        <div
          className={`${styles.wtClk} ${reloj.aviso ? styles.aviso : ''}`}
          role="timer"
          aria-label="Tiempo para comprar"
        >
          <Icono nombre="clock" tam={28} />
          <div className={styles.wtTm}>
            <b>{reloj.texto}</b>
            <span>Tiempo para comprar</span>
          </div>
        </div>
        <p className={`${styles.wtH} ${reloj.aviso ? styles.aviso : ''}`}>
          {reloj.aviso ? <Icono nombre="warning-fill" tam={18} className={styles.ic} /> : null}
          {reloj.aviso
            ? 'Quedan menos de 2\u00a0minutos. Si no compras, el lugar pasa al siguiente de la lista'
            : 'Si no compras, el lugar pasa al siguiente de la lista'}
        </p>
        <div className={styles.wtA}>
          <button type="button" className={`${c.btn} ${c.btnChamp} ${c.lg}`} onClick={alComprar}>
            Comprar ahora
          </button>
          <Link href={`/events/${claim.event.slug}`} className={`${c.btn} ${c.btnGlass} ${c.lg}`}>
            Ver el evento
          </Link>
        </div>
      </div>
    </section>
  );
}

function Aviso({
  tono,
  titulo,
  texto,
  extra,
  accion,
}: {
  tono: 'bad' | 'nu';
  titulo: string;
  texto: string;
  extra?: React.ReactNode;
  accion: React.ReactNode;
}) {
  return (
    <section className={`${styles.ts} ${styles[tono]}`} aria-labelledby="ts-t">
      <i className={styles.tsI}>
        <Icono nombre={tono === 'bad' ? 'hourglass-medium' : 'link'} tam={34} />
      </i>
      <h1 id="ts-t">{titulo}</h1>
      <p>{texto}</p>
      {extra}
      {accion}
    </section>
  );
}

/** La vista inicial llega ya resuelta del servidor: el enlace inválido no pide nada desde el navegador. */
export function EsperaCliente({ token, inicial }: { token: string; inicial: View }) {
  const router = useRouter();
  const [view, setView] = useState<View>(inicial);
  const [cartel, setCartel] = useState<Cartel | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setView({
        kind: 'error',
        icono: 'nu',
        title: 'Enlace incompleto',
        body: 'Falta el código de la lista de espera.',
      });
      return;
    }
    setView({ kind: 'loading' });
    try {
      const res = await fetch(`${API}/waitlist/claim/${encodeURIComponent(token)}`);
      if (res.status === 404) {
        setView({
          kind: 'error',
          icono: 'nu',
          title: 'No encontramos ese enlace',
          body: 'Puede que ya se haya usado o que el enlace esté mal copiado.',
        });
        return;
      }
      if (res.status === 400) {
        setView({ kind: 'expired' });
        return;
      }
      if (!res.ok) throw new Error('fail');
      setView({ kind: 'ready', claim: (await res.json()) as Claim });
    } catch {
      setView({
        kind: 'error',
        icono: 'bad',
        title: 'No pudimos cargar tu lugar',
        body: 'Revisa tu conexión e inténtalo de nuevo en unos segundos.',
        reintentar: true,
      });
    }
  }, [token]);

  // La foto del evento no viene en el turno: se busca en la cartelera. Sin ella la tarjeta usa el fondo del matiz.
  const slug = view.kind === 'ready' ? view.claim.event.slug : null;
  useEffect(() => {
    if (!slug) return;
    let vivo = true;
    fetch(`${API}/discovery/events?limit=100`)
      .then((r) => (r.ok ? r.json() : null))
      .then((lista: EventoInicio[] | null) => {
        const ev = Array.isArray(lista) ? lista.find((e) => e.slug === slug) : null;
        if (vivo && ev) setCartel(cartelDe(ev, new Date()));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [slug]);

  const agotado = useCallback(() => setView({ kind: 'expired' }), []);
  const comprar = useMemo(
    () => (claim: Claim) => () => {
      const q = new URLSearchParams();
      q.set('waitlist', token);
      if (claim.offerId) q.set('offerId', claim.offerId);
      router.push(`/events/${encodeURIComponent(claim.event.slug)}?${q.toString()}`);
    },
    [router, token]
  );

  return (
    <div className={styles.px}>
      <div className={`${styles.wrap} ${styles.wtW}`}>
        {view.kind === 'loading' ? (
          <p className={styles.cargando} role="status">
            Cargando tu lugar…
          </p>
        ) : null}

        {view.kind === 'error' ? (
          <Aviso
            tono={view.icono}
            titulo={view.title}
            texto={view.body}
            accion={
              view.reintentar ? (
                <button
                  type="button"
                  className={`${c.btn} ${c.btnInk} ${c.lg}`}
                  onClick={() => void load()}
                >
                  Intentar de nuevo
                </button>
              ) : (
                <Link href="/" className={`${c.btn} ${c.btnInk} ${c.lg}`}>
                  Ver la cartelera
                </Link>
              )
            }
          />
        ) : null}

        {view.kind === 'expired' ? (
          <Aviso
            tono="bad"
            titulo="Se acabó el tiempo"
            texto="Tu turno de 60 minutos venció. Si siguen liberándose boletos, pasamos al siguiente de la lista."
            extra={
              <Link href="/resale" className={styles.tsL}>
                <Icono nombre="tag" tam={18} className={styles.ic} />
                Ver boletos en reventa oficial
              </Link>
            }
            accion={
              <Link href="/" className={`${c.btn} ${c.btnInk} ${c.lg}`}>
                Ver la cartelera
              </Link>
            }
          />
        ) : null}

        {view.kind === 'ready' ? (
          <Turno
            claim={view.claim}
            cartel={cartel}
            alAgotar={agotado}
            alComprar={comprar(view.claim)}
          />
        ) : null}
      </div>
    </div>
  );
}
