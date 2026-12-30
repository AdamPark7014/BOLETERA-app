'use client';

/**
 * Control de accesos en puerta.
 *
 * Tres correcciones que importan más que el aspecto:
 *
 * 1. ANTES, sin red, la pantalla pintaba «✓ Acceso permitido» en verde para
 *    CUALQUIER código encolado, sin haberlo validado contra nada. En una puerta
 *    eso deja pasar a cualquiera: un boleto reembolsado, uno inventado o uno ya
 *    usado se veían idénticos a uno bueno. Ahora el encolado es un veredicto
 *    propio, ámbar y explícito: «sin validar».
 *
 * 2. «Ya escaneado» (409) y «no válido» (400) eran el mismo mensaje gris. Son
 *    decisiones distintas: el primero es una posible reventa o un reingreso y se
 *    resuelve hablando con la persona; el segundo es rechazo directo. El 409 del
 *    API trae hora, puerta y operador del primer escaneo, y ahora se muestran.
 *
 * 3. `scannedBy` se mandaba desde el cliente. El API lo ignora (lo toma del JWT)
 *    desde el endurecimiento, así que enviarlo solo simulaba una trazabilidad
 *    que no existía.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  V4Button,
  V4Icon,
  V4Segmented,
  formatDateTime,
  formatDayMonth,
  formatTime,
} from '@boletera/ui';
import { ApiError, adminApi, getStoredToken } from '@/lib/api';
import { loteDeSincronizacion } from '@/lib/puerta-lote';
import { claveDiaMx } from '../_listas/fechas';
import { CampoSeleccion } from '../_v5/campos';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { CameraScanner } from './CameraScanner';
import styles from './_v5/escaner.module.scss';

const QUEUE_KEY = 'boletera_offline_scans';
const SYNC_BATCH = 500;
const ZONE_KEY = 'boletera_scanner_zone';
const EVENT_KEY = 'boletera_scanner_event';

type GateEvent = { id: string; title: string; startsAt: string };
/** Las puertas de la función (se configuran en «Puertas») y si se puede salir y volver. */
type Gates = { reentryAllowed?: boolean; gates: { id: string; name: string }[] };
type Mode = 'ENTRY' | 'EXIT';

/** La función que la puerta controla hoy: empieza hoy (día de México) o empezó hace menos de 6 h; la más cercana. */
function pickTodayEvent(list: GateEvent[], now: number): GateEvent | null {
  let best: GateEvent | null = null;
  let bestGap = Infinity;
  for (const e of list) {
    const t = Date.parse(e.startsAt);
    if (Number.isNaN(t)) continue;
    const sameDay = claveDiaMx(t) === claveDiaMx(now);
    const justStarted = t <= now && t > now - 6 * 3_600_000;
    if (!sameDay && !justStarted) continue;
    const gap = Math.abs(t - now);
    if (gap < bestGap) {
      best = e;
      bestGap = gap;
    }
  }
  return best;
}

type QueuedScan = {
  id: string;
  raw: string;
  at: string;
  /** Sólo disponible cuando el origen fue un QR: el payload lleva el id. */
  ticketId?: string;
  zoneId?: string;
  eventId?: string;
  mode?: Mode;
};

/** Veredicto que ve el operador. El color y el texto salen de aquí, no del HTTP. */
type Verdict =
  | {
      kind: 'granted';
      action?: 'ENTRY' | 'EXIT' | 'REENTRY';
      /** Para deshacer una entrada marcada por error. */
      ticketId?: string;
      holder?: string;
      ticketType?: string;
      /** Lo que hay que pedirle a la persona antes de dejarla pasar («Credencial INAPAM vigente»). */
      doorNote?: string;
      code?: string;
      eventTitle?: string;
      seat?: string;
      section?: string;
      row?: string;
      seatNumber?: string;
    }
  | {
      kind: 'duplicate';
      firstScanAt?: string;
      firstScanZoneName?: string;
      firstScanByName?: string;
    }
  | {
      kind: 'invalid';
      reason: string;
      /** 400 WRONG_EVENT: boleto bueno, función equivocada. */
      wrongEvent?: boolean;
      eventTitle?: string;
      /** 400 WRONG_GATE: boleto bueno, puerta equivocada. Dice cuál le toca. */
      rightGate?: string;
      /** El motivo ya lo explica todo: no se le agrega «cancelado, reembolsado…». */
      plain?: boolean;
      /** Falta algo de la puerta (función), no del boleto. */
      operator?: boolean;
      notFound?: boolean;
    }
  | { kind: 'queued'; pending: number }
  /** Ya entró sin comprobar por una puerta sin red: decide el personal. `body` es el escaneo a confirmar. */
  | { kind: 'check'; reason: string; body: Record<string, unknown> }
  | { kind: 'localDuplicate'; at: string }
  | { kind: 'error'; reason: string };

function readQueue(): QueuedScan[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as QueuedScan[];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedScan[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
}

/** El QR trae `{v,t,e,s}`; `t` es el ticketId, que la sincronización necesita. */
function extractTicketId(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as { t?: string };
    return typeof parsed.t === 'string' ? parsed.t : undefined;
  } catch {
    return undefined;
  }
}

function scanBody(raw: string) {
  const trimmed = raw.trim();
  return trimmed.startsWith('{') ? { qrPayload: trimmed } : { ticketCode: trimmed };
}

function formatMoment(iso?: string) {
  if (!iso) return null;
  const formatted = formatDateTime(iso);
  return formatted || null;
}

/**
 * Realimentación sin mirar: en una puerta con fila el operador no lee la
 * pantalla en cada persona. Dos pitidos graves y una vibración larga para el
 * rechazo, uno corto y agudo para el paso.
 */
function feedback(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 60 : [90, 70, 90]);
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.12 : 0.3));
    osc.onended = () => void ctx.close();
  } catch {
    /* sin audio disponible: la pantalla sigue siendo la fuente de verdad */
  }
}

export default function ScannerPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ScannerBody />
      </AdminFrame>
    </Suspense>
  );
}

function ScannerBody() {
  const [code, setCode] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [loading, setLoading] = useState(false);
  const [queued, setQueued] = useState(0);
  const [online, setOnline] = useState(true);
  const [zoneId, setZoneId] = useState('');
  const [eventId, setEventId] = useState('');
  const [gates, setGates] = useState<Gates | null>(null);
  const [mode, setMode] = useState<Mode>('ENTRY');
  const [events, setEvents] = useState<GateEvent[]>([]);
  const [syncReport, setSyncReport] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultadoRef = useRef<HTMLDivElement>(null);
  const camaraRef = useRef<HTMLDivElement>(null);
  // En el teléfono el teclado tapaba media pantalla tras cada escaneo: el campo solo toma el foco con lector o ratón.
  function focusInput() {
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  }
  useEffect(() => {
    focusInput();
  }, []);
  const [lastRaw, setLastRaw] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [supervisorOpen, setSupervisorOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** Últimos veredictos de esta sesión, para contadores y lista (el API no da totales por puerta). */
  const [log, setLog] = useState<
    Array<{ at: number; tone: 'ok' | 'bad' | 'warn'; label: string; seat?: string }>
  >([]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!verdict) return;
    const view = verdictView(verdict);
    if (view.tone === 'idle') return;
    setDetailsOpen(false);
    setSupervisorOpen(false);
    setNow(Date.now());
    setLog((prev) =>
      [
        {
          at: Date.now(),
          tone: view.tone as 'ok' | 'bad' | 'warn',
          label: verdict.kind === 'granted' ? verdict.code || 'Adelante' : view.title.toLowerCase(),
          seat: verdict.kind === 'granted' ? verdict.seat : undefined,
        },
        ...prev,
      ].slice(0, 500)
    );
  }, [verdict]);

  /**
   * Códigos ya vistos en ESTE dispositivo. Sin red es la única defensa contra
   * el mismo QR presentado dos veces en la misma puerta; entre puertas distintas
   * el duplicado sólo aparece al sincronizar.
   */
  const seenRef = useRef(new Map<string, string>());

  useEffect(() => {
    setOnline(navigator.onLine);
    setQueued(readQueue().length);
    setZoneId(localStorage.getItem(ZONE_KEY) ?? '');
    // «Modo día del evento» abre el escáner con la función ya elegida (?evento=<id>): un toque menos en la puerta.
    const fromLink = new URLSearchParams(window.location.search).get('evento');
    if (fromLink) localStorage.setItem(EVENT_KEY, fromLink);
    setEventId(fromLink ?? localStorage.getItem(EVENT_KEY) ?? '');
    const token = getStoredToken();
    if (token) {
      // Funciones de la organización del operador (JWT). La puerta controla UNA:
      // sin ella el API aceptaba boletos de cualquier otro evento.
      adminApi<GateEvent[]>('/taquilla/events', token)
        .then((list) => {
          const all = Array.isArray(list) ? list : [];
          setEvents(all);
          // Sin función elegida (o la guardada ya no es de esta organización), la puerta arranca con la de hoy:
          // el botón de la cámara no queda bloqueado en el primer paso (revisión r8, 20-12-2026).
          const saved = fromLink ?? localStorage.getItem(EVENT_KEY);
          if (saved && all.some((e) => e.id === saved)) return;
          const today = pickTodayEvent(all, Date.now());
          if (today) {
            setEventId(today.id);
            localStorage.setItem(EVENT_KEY, today.id);
          }
        })
        .catch(() => setEvents([]));
    }
    for (const item of readQueue()) {
      seenRef.current.set(`${item.mode ?? 'ENTRY'}:${item.raw}`, item.at);
    }

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const persistEvent = useCallback((value: string) => {
    setEventId(value);
    localStorage.setItem(EVENT_KEY, value);
    // La puerta es de la función anterior.
    setZoneId('');
    localStorage.removeItem(ZONE_KEY);
  }, []);

  const persistZone = useCallback((value: string) => {
    setZoneId(value);
    localStorage.setItem(ZONE_KEY, value);
  }, []);

  // Las puertas son de cada función: la guardada de otro evento rebotaría todos los boletos de este.
  useEffect(() => {
    setGates(null);
    setMode('ENTRY');
    const token = getStoredToken();
    if (!token || !eventId) return;
    let alive = true;
    adminApi<Gates>(`/access/events/${encodeURIComponent(eventId)}/gates`, token)
      .then((g) => {
        if (!alive) return;
        const list = Array.isArray(g?.gates) ? g.gates : [];
        setGates({ reentryAllowed: g?.reentryAllowed === true, gates: list });
        const saved = localStorage.getItem(ZONE_KEY) ?? '';
        if (saved && !list.some((x) => x.id === saved)) persistZone('');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [eventId, persistZone]);

  /**
   * Envía la cola por `/access/scans/sync`, que conserva la hora real del escaneo y no quema nada que no venga
   * firmado: lo leído sin `ticketId` (código del PDF o impreso) va como `ticketCode`.
   */
  const flushQueue = useCallback(async () => {
    const token = getStoredToken();
    if (!token || !navigator.onLine) return;
    const items = readQueue();
    if (!items.length) return;

    setSyncReport(null);
    const remaining: QueuedScan[] = [];
    let applied = 0;
    let conflicts = 0;
    let rejected = 0;
    let unverified = 0;

    // El servidor rechaza entero un lote de más de 500.
    for (let from = 0; from < items.length; from += SYNC_BATCH) {
      const batch = items.slice(from, from + SYNC_BATCH);
      try {
        const res = await adminApi<{
          accepted?: unknown[];
          conflicts?: unknown[];
          rejected?: unknown[];
          unverified?: unknown[];
        }>('/access/scans/sync', token, {
          method: 'POST',
          body: JSON.stringify({
            scans: loteDeSincronizacion(batch),
          }),
        });
        applied += res.accepted?.length ?? 0;
        conflicts += res.conflicts?.length ?? 0;
        rejected += res.rejected?.length ?? 0;
        unverified += res.unverified?.length ?? 0;
      } catch {
        remaining.push(...batch);
      }
    }

    writeQueue(remaining);
    setQueued(remaining.length);
    setSyncReport(
      `Sincronizados ${applied} · ${conflicts} en conflicto · ${rejected} rechazados` +
        (unverified ? ` · ${unverified} sin comprobar (revísalos en Puerta)` : '') +
        (remaining.length ? ` · ${remaining.length} siguen en cola` : '')
    );
  }, []);

  useEffect(() => {
    if (online) void flushQueue();
  }, [online, flushQueue]);

  const runScan = useCallback(
    async (raw: string) => {
      const token = getStoredToken();
      const trimmed = raw.trim();
      if (!token || !trimmed) return;
      setLastRaw(trimmed);
      if (!eventId) {
        setVerdict({
          kind: 'invalid',
          reason: 'Elige la función de esta puerta antes de escanear.',
          operator: true,
        });
        feedback(false);
        return;
      }
      setLoading(true);
      setVerdict(null);
      setSyncReport(null);

      // Duplicado local: es el único control que existe estando sin conexión. Con red decide el servidor, que sí sabe si
      // la persona salió y vuelve o si la entrada se deshizo.
      const seenKey = `${mode}:${trimmed}`;
      const seenAt = seenRef.current.get(seenKey);
      if (seenAt && !navigator.onLine) {
        setVerdict({ kind: 'localDuplicate', at: seenAt });
        feedback(false);
        setCode('');
        setLoading(false);
        focusInput();
        return;
      }

      if (!navigator.onLine) {
        const now = new Date().toISOString();
        const queue = readQueue();
        queue.push({
          id: crypto.randomUUID(),
          raw: trimmed,
          at: now,
          ticketId: extractTicketId(trimmed),
          zoneId: zoneId || undefined,
          eventId,
          mode,
        });
        writeQueue(queue);
        seenRef.current.set(seenKey, now);
        setQueued(queue.length);
        // NO es «acceso permitido»: no se validó nada.
        setVerdict({ kind: 'queued', pending: queue.length });
        feedback(false);
        setCode('');
        setLoading(false);
        focusInput();
        return;
      }

      try {
        const res = await adminApi<{
          success: boolean;
          action?: 'ENTRY' | 'EXIT' | 'REENTRY';
          ticket?: {
            id?: string;
            holderName?: string | null;
            ticketType?: string | null;
            doorNote?: string | null;
            code: string;
            eventTitle: string;
            section?: string;
            row?: string;
            seatNumber?: string;
          };
        }>('/access/scan', token, {
          method: 'POST',
          body: JSON.stringify({
            ...scanBody(trimmed),
            channel: 'ADMIN',
            zoneId: zoneId || undefined,
            eventId,
            mode,
          }),
        });
        seenRef.current.set(seenKey, new Date().toISOString());
        const seat = [res.ticket?.section, res.ticket?.row, res.ticket?.seatNumber]
          .filter(Boolean)
          .join(' · ');
        setVerdict({
          kind: 'granted',
          action: res.action,
          ticketId: res.ticket?.id,
          holder: res.ticket?.holderName || undefined,
          ticketType: res.ticket?.ticketType || undefined,
          doorNote: res.ticket?.doorNote || undefined,
          code: res.ticket?.code,
          eventTitle: res.ticket?.eventTitle,
          seat: seat || undefined,
          section: res.ticket?.section || undefined,
          row: res.ticket?.row || undefined,
          seatNumber: res.ticket?.seatNumber || undefined,
        });
        feedback(true);
        setCode('');
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const body = (e.body ?? {}) as {
            firstScanAt?: string;
            firstScanZoneName?: string;
            firstScanByName?: string;
          };
          setVerdict({ kind: 'duplicate', ...body });
        } else if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          const body = (e.body ?? {}) as {
            code?: string;
            ticketEventTitle?: string;
            correctGateLabel?: string;
          };
          if (body.code === 'TICKET_ENTERED_UNVERIFIED') {
            setVerdict({
              kind: 'check',
              reason: e.userMessage,
              body: {
                ...scanBody(trimmed),
                channel: 'ADMIN',
                zoneId: zoneId || undefined,
                eventId,
              },
            });
            feedback(false);
            return;
          }
          setVerdict({
            kind: 'invalid',
            reason: e.userMessage,
            wrongEvent: body.code === 'WRONG_EVENT',
            rightGate: body.code === 'WRONG_GATE' ? (body.correctGateLabel ?? '') : undefined,
            plain: body.code === 'NOT_INSIDE',
            eventTitle: body.ticketEventTitle,
            notFound: e.status === 404,
          });
        } else {
          setVerdict({
            kind: 'error',
            reason: e instanceof Error ? e.message : 'No se pudo validar',
          });
        }
        feedback(false);
      } finally {
        setLoading(false);
        focusInput();
      }
    },
    [zoneId, eventId, mode]
  );

  /** Se marcó a quien no era: el boleto vuelve a servir y queda anotado quién lo deshizo. */
  const undoEntry = async (ticketId: string) => {
    const token = getStoredToken();
    if (!token) return;
    setLoading(true);
    try {
      await adminApi(`/access/events/${encodeURIComponent(eventId)}/undo-entry`, token, {
        method: 'POST',
        body: JSON.stringify({ ticketId }),
      });
      if (lastRaw) seenRef.current.delete(`ENTRY:${lastRaw}`);
      setVerdict(null);
      setLog((prev) => prev.slice(1));
      setSyncReport('Entrada deshecha: el boleto se puede volver a usar.');
    } catch (e) {
      setSyncReport(e instanceof Error ? e.message : 'No se pudo deshacer la entrada.');
    } finally {
      setLoading(false);
      focusInput();
    }
  };

  /** El personal ya revisó el aviso y decide dejarlo pasar. */
  const letIn = async (body: Record<string, unknown>) => {
    const token = getStoredToken();
    if (!token) return;
    focusInput();
    setLoading(true);
    try {
      await adminApi('/access/scan', token, {
        method: 'POST',
        body: JSON.stringify({ ...body, confirmUnverified: true }),
      });
      setVerdict({ kind: 'granted' });
      feedback(true);
    } catch (e) {
      setVerdict({
        kind: 'error',
        reason: e instanceof Error ? e.message : 'No se pudo registrar',
      });
      feedback(false);
    } finally {
      setLoading(false);
      focusInput();
    }
  };

  /** Texto plano del veredicto, para que el lector de pantalla lo anuncie. */
  const spoken = useMemo(() => {
    if (!verdict) return '';
    switch (verdict.kind) {
      case 'granted':
        return [
          grantedTitle(verdict.action),
          verdict.holder,
          verdict.seat,
          verdict.doorNote && `Revisa: ${verdict.doorNote}`,
        ]
          .filter(Boolean)
          .join('. ');
      case 'duplicate':
        return `Rechazo. Boleto ya escaneado${
          formatMoment(verdict.firstScanAt) ? ` el ${formatMoment(verdict.firstScanAt)}` : ''
        }.`;
      case 'localDuplicate':
        return `Rechazo. Ya escaneado en este equipo el ${formatMoment(verdict.at) ?? ''}.`;
      case 'invalid':
        return `Rechazo. ${verdict.reason}`;
      case 'check':
        return `Revisa. ${verdict.reason}`;
      case 'queued':
        return `Pendiente. Sin conexión: el escaneo no se validó. ${verdict.pending} por sincronizar.`;
      default:
        return `No se guardó. ${verdict.reason}`;
    }
  }, [verdict]);

  const view = verdictView(verdict);
  const okCount = log.filter((r) => r.tone === 'ok').length;
  const rejectCount = log.filter((r) => r.tone === 'bad').length;
  const perMinute = log.filter((r) => r.tone === 'ok' && now - r.at <= 60_000).length;
  const currentEvent = events.find((e) => e.id === eventId);
  const gateName = gates?.gates.find((g) => g.id === zoneId)?.name ?? '';
  // En el teléfono la cámara y el código quedan debajo del veredicto: al leer un boleto hay que llevarlo a la vista.
  useEffect(() => {
    const caja = resultadoRef.current;
    if (!verdict || !caja) return;
    const { top, bottom } = caja.getBoundingClientRect();
    if (top < 80 || bottom > window.innerHeight) caja.scrollIntoView({ block: 'start' });
  }, [verdict]);

  const nextScan = () => {
    setSyncReport(null);
    setVerdict(null);
    setDetailsOpen(false);
    setSupervisorOpen(false);
    setCode('');
    focusInput();
    // Con la cámara prendida, de vuelta a ella para el siguiente de la fila.
    if (camaraRef.current?.querySelector('video')) {
      camaraRef.current.scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <section className={styles.puerta}>
      <header className={styles.cabeza}>
        <div className={styles.cabezaTexto}>
          <h1 className={styles.titulo}>Escáner</h1>
          <p className={styles.sub}>
            {currentEvent ? currentEvent.title : 'Control de acceso de esta puerta'}
            {gateName ? ` · ${gateName}` : ''}
          </p>
        </div>
        <span className={online && queued === 0 ? styles.red : styles.redAviso}>
          <span className={styles.punto} aria-hidden="true" />
          {online ? 'En línea' : 'Sin red'}
          {queued > 0 ? ` · ${queued} por subir` : ''}
        </span>
      </header>

      <div className={styles.rejilla}>
        <div className={styles.principal}>
          <form
            className={`${styles.tarjeta} ${styles.codigoBloque}`}
            onSubmit={(event) => {
              event.preventDefault();
              void runScan(code);
            }}
          >
            <div className={styles.codigo}>
              <label className={styles.codigoEtiqueta} htmlFor="code">
                Código del boleto
              </label>
              <span className={styles.codigoCaja}>
                <V4Icon name="qr-code" size={20} />
                <input
                  id="code"
                  ref={inputRef}
                  className={styles.codigoCampo}
                  value={code}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Escanea el QR o escribe el código"
                  onChange={(event) => setCode(event.target.value)}
                />
              </span>
              <V4Button
                type="submit"
                variant="secondary"
                className={styles.validar}
                disabled={loading || !code.trim()}
              >
                {loading ? 'Validando…' : 'Validar'}
              </V4Button>
            </div>
          </form>

          <div
            ref={resultadoRef}
            className={`${styles.resultado} ${
              view.tone === 'ok'
                ? styles.ok
                : view.tone === 'bad'
                  ? styles.mal
                  : view.tone === 'warn'
                    ? styles.aviso
                    : styles.reposo
            }`}
          >
            {view.tone === 'idle' ? (
              <>
                <span className={styles.disco} aria-hidden="true">
                  <V4Icon name="qr-code" size={40} />
                </span>
                <p className={styles.palabraReposo}>
                  {eventId ? 'Listo para escanear' : 'Sin función elegida'}
                </p>
                <p className={styles.reposoTexto}>
                  {eventId
                    ? 'Apunta la cámara al QR, usa el lector o escribe el código.'
                    : 'Solo entran boletos de la función elegida.'}
                </p>
              </>
            ) : (
              <>
                <span className={styles.disco} aria-hidden="true">
                  <V4Icon
                    name={view.tone === 'ok' ? 'check' : view.tone === 'bad' ? 'x' : 'warning'}
                    size={44}
                  />
                </span>
                <p className={styles.palabra}>{view.title}</p>
                {verdict?.kind === 'granted' ? (
                  <>
                    {verdict.doorNote ? (
                      <p className={styles.revisar}>
                        <V4Icon name="warning" size={24} />
                        {verdict.doorNote}
                      </p>
                    ) : null}
                    <p className={styles.funcionNombre}>
                      {verdict.holder || verdict.eventTitle || 'Acceso registrado'}
                    </p>
                    {verdict.ticketType ? (
                      <p className={styles.motivoSub}>{verdict.ticketType}</p>
                    ) : null}
                    <div className={styles.chips}>
                      {verdict.section || verdict.row || verdict.seatNumber ? (
                        <>
                          {verdict.section ? (
                            <span className={styles.chip}>
                              <small>Sección</small>
                              <strong>{verdict.section}</strong>
                            </span>
                          ) : null}
                          {verdict.row ? (
                            <span className={styles.chip}>
                              <small>Fila</small>
                              <strong>{verdict.row}</strong>
                            </span>
                          ) : null}
                          {verdict.seatNumber ? (
                            <span className={styles.chip}>
                              <small>Asiento</small>
                              <strong>{verdict.seatNumber}</strong>
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className={styles.chip}>
                          <small>Acceso</small>
                          <strong>General</strong>
                        </span>
                      )}
                    </div>
                    {verdict.code ? (
                      <code className={styles.codigoBoleto}>{verdict.code}</code>
                    ) : null}
                    {verdict.ticketId && verdict.action !== 'EXIT' ? (
                      <div className={styles.acciones}>
                        <button
                          type="button"
                          className={`${styles.boton} ${styles.botonVidrio}`}
                          disabled={loading}
                          onClick={() => void undoEntry(verdict.ticketId!)}
                        >
                          <V4Icon name="arrow-u-up-left" size={20} />
                          Deshacer entrada
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p className={styles.motivo}>{view.detail}</p>
                    {view.sub ? <p className={styles.motivoSub}>{view.sub}</p> : null}
                    {verdict?.kind === 'check' ? (
                      <div className={styles.acciones}>
                        <button
                          type="button"
                          className={`${styles.boton} ${styles.botonBlanco}`}
                          disabled={loading}
                          onClick={() => void letIn(verdict.body)}
                        >
                          <V4Icon name="user" size={20} />
                          Dejar pasar (queda a tu nombre)
                        </button>
                      </div>
                    ) : null}
                    {view.tone === 'bad' ? (
                      <div className={styles.acciones}>
                        <button
                          type="button"
                          className={`${styles.boton} ${styles.botonBlanco}`}
                          aria-expanded={supervisorOpen}
                          onClick={() => setSupervisorOpen((v) => !v)}
                        >
                          <V4Icon name="user" size={20} />
                          Llamar supervisor
                        </button>
                        {lastRaw ? (
                          <button
                            type="button"
                            className={`${styles.boton} ${styles.botonVidrio}`}
                            aria-expanded={detailsOpen}
                            onClick={() => setDetailsOpen((v) => !v)}
                          >
                            Ver boleto
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {detailsOpen && lastRaw ? (
                      <dl className={styles.datos}>
                        <dt>Código leído</dt>
                        <dd>{lastRaw}</dd>
                        {currentEvent ? (
                          <>
                            <dt>Puerta de</dt>
                            <dd>{currentEvent.title}</dd>
                          </>
                        ) : null}
                      </dl>
                    ) : null}
                    {supervisorOpen ? (
                      <p className={styles.indicacion}>
                        Dicta al supervisor por radio: «{view.title.toLowerCase()}», {view.detail}
                        {gateName ? ` ${gateName}.` : ''} Pide a la persona que espere a un lado de
                        la fila.
                      </p>
                    ) : null}
                  </>
                )}
              </>
            )}
          </div>

          {/* Solo después de un veredicto: sin escaneo competía con la cámara como segundo botón principal. */}
          {verdict ? (
            <button type="button" className={styles.siguiente} onClick={nextScan}>
              <V4Icon name="qr-code" size={24} />
              Escanear siguiente
            </button>
          ) : null}

          {!online ? (
            <p className={styles.avisoRed} role="status">
              Sin red los escaneos no se validan: se guardan y se revisan al volver la conexión.
              Solo se detectan repetidos de esta misma puerta.
            </p>
          ) : null}

          {syncReport ? (
            <p className={styles.nota} role="status">
              {syncReport}
            </p>
          ) : null}
        </div>

        <aside className={styles.lateral}>
          {/* Los contadores siempre, aun en cero: en la puerta es el dato que importa (revisión r13: un párrafo gris
              ocupaba su lugar). */}
          <div className={styles.contadoresBloque}>
            <dl className={styles.contadores}>
              <div className={`${styles.contador} ${styles.contadorOk}`}>
                <dt>Entradas</dt>
                <dd>{okCount.toLocaleString('es-MX')}</dd>
              </div>
              <div className={styles.contador}>
                <dt>Por minuto</dt>
                <dd>{perMinute.toLocaleString('es-MX')}</dd>
              </div>
              <div className={`${styles.contador} ${styles.contadorMal}`}>
                <dt>Rechazos</dt>
                <dd>{rejectCount.toLocaleString('es-MX')}</dd>
              </div>
            </dl>
            <p className={styles.nota}>Contadores de esta sesión en este equipo.</p>
          </div>

          <div ref={camaraRef} className={`${styles.tarjeta} ${styles.camaraBloque}`}>
            {/* Sin función elegida la cámara no tiene contra qué validar: se apaga hasta elegirla. */}
            <CameraScanner onScan={runScan} disabled={loading || !eventId} />
            {queued > 0 && online ? (
              <V4Button variant="secondary" block onClick={() => void flushQueue()}>
                <V4Icon name="arrows-clockwise" size={16} />
                Subir {queued} {queued === 1 ? 'escaneo' : 'escaneos'}
              </V4Button>
            ) : null}
          </div>

          {/* Sin escaneos el aviso de arriba ya lo dice: el bloque aparece con el primer boleto. */}
          {log.length === 0 ? null : (
            <div className={`${styles.tarjeta} ${styles.recientesBloque}`}>
              <h2 className={styles.tarjetaTitulo}>Últimos escaneos</h2>
              <ul className={styles.recientes}>
                {log.slice(0, 6).map((row) => (
                  <li key={row.at}>
                    <span
                      className={`${styles.rPunto} ${
                        row.tone === 'ok'
                          ? styles.rOk
                          : row.tone === 'bad'
                            ? styles.rMal
                            : styles.rAviso
                      }`}
                      aria-hidden="true"
                    />
                    <span className={`${styles.rTexto} ${row.tone === 'ok' ? styles.rCodigo : ''}`}>
                      {row.label}
                    </span>
                    <span className={styles.rMeta}>{row.seat || '—'}</span>
                    <span className={styles.rMeta}>{formatTime(row.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div
            className={`${styles.tarjeta} ${styles.puertaBloque} ${
              eventId ? '' : styles.puertaPrimero
            }`}
          >
            <CampoSeleccion
              etiqueta="Función de esta puerta"
              value={eventId}
              onChange={(event) => persistEvent(event.target.value)}
            >
              <option value="">Elige la función</option>
              {eventId && !currentEvent ? (
                <option value={eventId}>
                  {events.length === 0
                    ? 'Cargando funciones…'
                    : 'Función guardada (ya no disponible)'}
                </option>
              ) : null}
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {`${e.title} · ${formatDayMonth(e.startsAt)}`}
                </option>
              ))}
            </CampoSeleccion>
            {/* Solo si el evento tiene puertas: se elige de la lista (revisión r11: «un guardia no debe teclear un ID»). */}
            {gates?.gates.length ? (
              <CampoSeleccion
                etiqueta="Puerta"
                pista="Avisa si el boleto entra por otra."
                value={zoneId}
                onChange={(event) => persistZone(event.target.value)}
              >
                <option value="">Cualquier puerta</option>
                {gates.gates.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </CampoSeleccion>
            ) : null}
            {gates?.reentryAllowed ? (
              <V4Segmented
                label="Qué se marca"
                value={mode}
                options={[
                  { value: 'ENTRY', label: 'Entrada' },
                  { value: 'EXIT', label: 'Salida' },
                ]}
                onChange={(next: Mode) => {
                  setMode(next);
                  setVerdict(null);
                }}
              />
            ) : null}
          </div>
        </aside>
      </div>

      <div aria-live="assertive" className={styles.soloLector}>
        {spoken}
      </div>
    </section>
  );
}

type View = { tone: 'idle' | 'ok' | 'bad' | 'warn'; title: string; detail: string; sub?: string };

function agoLabel(iso?: string) {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const mins = Math.max(0, Math.round((Date.now() - at.getTime()) / 60000));
  const hour = formatTime(iso);
  if (mins < 1) return `hace menos de un minuto (${hour})`;
  if (mins < 120) return `hace ${mins} min (${hour})`;
  return `el ${formatMoment(iso)}`;
}

function grantedTitle(action?: 'ENTRY' | 'EXIT' | 'REENTRY') {
  if (action === 'EXIT') return 'Salida anotada';
  return action === 'REENTRY' ? 'Adelante otra vez' : 'Adelante';
}

/** Palabra grande, motivo y color de cada veredicto (maquetas Escaner y EscanerNo). */
function verdictView(verdict: Verdict | null): View {
  if (!verdict) return { tone: 'idle', title: '', detail: '' };
  switch (verdict.kind) {
    case 'granted':
      return { tone: 'ok', title: grantedTitle(verdict.action), detail: verdict.eventTitle ?? '' };
    case 'duplicate': {
      const when = agoLabel(verdict.firstScanAt);
      return {
        tone: 'bad',
        title: 'Ya entró',
        detail: `Este boleto se usó ${when ?? 'antes'}${
          verdict.firstScanZoneName ? ` en «${verdict.firstScanZoneName}»` : ''
        }.`,
        sub: verdict.firstScanByName
          ? `Lo escaneó ${verdict.firstScanByName}. Posible reventa o reingreso.`
          : 'Posible reventa o reingreso. Habla con la persona.',
      };
    }
    case 'localDuplicate':
      return {
        tone: 'bad',
        title: 'Ya entró',
        detail: `Pasó por esta puerta ${agoLabel(verdict.at) ?? 'antes'}.`,
        sub: 'Repetido detectado en este equipo.',
      };
    case 'invalid':
      if (verdict.wrongEvent) {
        return {
          tone: 'bad',
          title: 'Otra función',
          detail: verdict.eventTitle
            ? `Este boleto es de «${verdict.eventTitle}».`
            : 'Este boleto es de otra función.',
          sub: 'No se marcó como usado. Indica al portador su puerta o fecha.',
        };
      }
      if (verdict.rightGate !== undefined) {
        return {
          tone: 'warn',
          title: 'Otra puerta',
          detail:
            verdict.rightGate && verdict.rightGate !== 'correcta'
              ? `Este boleto entra por «${verdict.rightGate}».`
              : 'Este boleto no entra por aquí.',
          sub: 'El boleto es bueno y no se marcó como usado.',
        };
      }
      if (verdict.operator) {
        return { tone: 'warn', title: 'Elige la función', detail: verdict.reason };
      }
      return {
        tone: 'bad',
        title: 'No válido',
        detail: verdict.notFound ? 'Ese código no existe en el sistema.' : verdict.reason,
        sub: verdict.notFound
          ? 'Posible boleto falso o mal escrito.'
          : verdict.plain
            ? undefined
            : 'Cancelado, reembolsado, transferido o QR alterado.',
      };
    case 'check':
      return {
        tone: 'warn',
        title: 'Revisa',
        detail: verdict.reason,
        sub: 'No se ha marcado como usado.',
      };
    case 'queued':
      return {
        tone: 'warn',
        title: 'Sin validar',
        detail: 'Sin red: el escaneo quedó guardado pero NO se comprobó el boleto.',
        sub: `${verdict.pending} por subir. Si dudas, llama a supervisión.`,
      };
    default:
      return {
        tone: 'warn',
        title: 'No se guardó',
        detail: verdict.reason,
        sub: 'Revisa la conexión y vuelve a escanear.',
      };
  }
}
