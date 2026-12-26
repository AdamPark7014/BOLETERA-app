'use client';

import { friendlyError } from '@/lib/errors';
import {
  FormEvent,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { Field, NamedStatus, TicketButton, formatTicketAmount } from '@boletera/ui';
import { mixedPaymentLabel, salePaymentLabel } from '@boletera/shared';
import { getTaquillaToken } from '@/lib/auth';
import { PosShell } from '@/components/PosShell';
import { PaginaV5, botonOro } from '@/components/v5/PaginaV5';
import { ManagerPinDialog } from '@/components/ManagerPinDialog';
import { SendTickets } from '@/components/SendTickets';
import { Glyph, IconTile } from '@/components/Glyph';
import { EscanerCamara } from '@/components/v5/EscanerCamara';
import { leerCodigo } from '@/lib/codigo-escaneado';
import { useLectorUsb } from '@/lib/use-lector-usb';
import { seatText } from '@/lib/seat-label';
import type { Hotkey } from '@/lib/hotkeys';
import { money } from '@/lib/cash';
import { DEVUELTA, fraseDevolucion, type Devolucion } from '@/lib/devolucion';
import {
  NoShiftError,
  exchangeOrder,
  fetchReceipt,
  fetchSessionSummary,
  getSessionId,
  getTerminalId,
  printReceipt,
  scanTicket,
  voidOrder,
  type SessionSummary,
} from '@/lib/pos';
import styles from './buscar.module.scss';

/** Sistema único: con el interruptor apagado (lo normal) ni su código ni su CSS viajan. */
const BuscarSistema =
  process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1'
    ? lazy(() => import('@/components/sistema/Buscar').then((m) => ({ default: m.Buscar })))
    : null;

type ScanResult = {
  ticketId?: string;
  status: string;
  eventId?: string;
  eventTitle?: string;
  seatInfo?: string;
  valid?: boolean;
  orderId?: string;
  publicId?: string;
  paymentMethod?: string;
  /** Mixta: `paymentMethod` MIXED y las dos partes; una venta normal trae una sola. */
  paymentParts?: { method: string; amount: number }[];
  total?: number;
  tickets?: { code: string; status: string; seatInfo: string }[];
  /** Cancelada con el dinero ya devuelto. */
  devolucion?: Devolucion | null;
};

type Prompt = null | 'VOID' | 'EXCHANGE';

/** Solo los estados que el lenguaje ya nombra; el resto se lee tal cual en mono. */
function namedStatus(status: string): 'cobrado' | null {
  if (status === 'COMPLETED') return 'cobrado';
  return null;
}

/** Una orden anulada o reembolsada ya no vale: no se reimprime ni se entrega. */
const DEAD_STATUSES = new Set(['REFUNDED', 'CANCELLED', 'VOID', 'VOIDED', 'EXPIRED']);

function StatusMark({ status }: { status: string }) {
  const named = namedStatus(status);
  return named ? (
    <NamedStatus status={named} />
  ) : (
    <span className={styles.rawStatus}>{statusLabel(status)}</span>
  );
}

/** Estados y métodos del API en palabras de ventanilla. */
function statusLabel(status: string) {
  const names: Record<string, string> = {
    COMPLETED: 'Cobrada',
    PENDING: 'Pendiente',
    CANCELLED: 'Anulada',
    REFUNDED: 'Anulada',
    SOLD: 'Vendido',
    USED: 'Ya entró',
    SCANNED: 'Ya entró',
    VOID: 'Anulado',
    VOIDED: 'Anulado',
    TRANSFERRED: 'Transferido',
    RESERVED: 'Apartado',
  };
  return names[status] ?? status.charAt(0) + status.slice(1).toLowerCase();
}

function methodLabel(method: string, parts?: ScanResult['paymentParts']) {
  // «Mixto · $50 efectivo + $450 tarjeta»: la orden mixta se guarda como CASH y sus partes vienen aparte.
  const mixto = mixedPaymentLabel(parts);
  if (mixto) return mixto;
  const names: Record<string, string> = {
    CASH: 'Efectivo',
    CARD: 'Tarjeta',
    COMP: 'Cortesía',
    COURTESY: 'Cortesía',
    MIXED: 'Mixto',
    TRANSFER: 'Transferencia',
    ONLINE: 'En línea',
  };
  return names[method] ?? method;
}

/** «Preferente Oeste-A-1» → «Preferente Oeste · Fila A · Asiento 1»; «Boleto General-GA-9» → «Boleto General · Entrada general». */
const seatLabel = seatText;

export default function BuscarPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [recent, setRecent] = useState<SessionSummary['recentSales']>([]);
  // Teléfono y tableta vertical: el detalle se abre como hoja inferior al llegar un resultado.
  const [hoja, setHoja] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Foco al abrir solo con teclado y ratón: en teléfono el teclado tapaba la lista.
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  useEffect(() => {
    if (!getTaquillaToken()) router.replace('/login');
  }, [router]);

  // Ventas del turno: tocar una abre su orden (reimprimir, anular, entregar) sin teclear folios.
  const loadRecent = useCallback(() => {
    const sessionId = getSessionId();
    if (!sessionId || !navigator.onLine) return;
    fetchSessionSummary(sessionId)
      .then((data) => setRecent((data.recentSales ?? []).slice(0, 8)))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  const runLookup = useCallback(async (code: string) => {
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const data = await scanTicket(code);
      setResult(data as ScanResult);
      setHoja(true);
    } catch (err) {
      setError(friendlyError(err, 'No se pudo buscar.', 'No encontramos ese boleto u orden.'));
    } finally {
      setLoading(false);
    }
  }, []);

  /** Cámara o lector USB: el QR del boleto trae su id; el código de barras y el folio van tal cual. */
  const buscarEscaneado = useCallback(
    (raw: string) => {
      const c = leerCodigo(raw);
      if (!c) {
        setError('Ese código no es de un boleto de Black Ticket.');
        return;
      }
      setQuery(c.texto);
      void runLookup(c.texto);
    },
    [runLookup]
  );
  useLectorUsb(buscarEscaneado, !prompt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const code = query.trim();
    if (!code) return;
    await runLookup(code);
  }

  async function reprint() {
    if (!result?.orderId) {
      showToast('Sin orden asociada');
      return;
    }
    try {
      const rec = await fetchReceipt(result.orderId, getTerminalId() || 'terminal');
      await printReceipt(rec, { reimpresion: true });
      showToast('Reimprimiendo…');
    } catch (err) {
      showToast(friendlyError(err, 'No se pudo reimprimir.'));
    }
  }

  async function doVoid(pin: string) {
    if (!result?.orderId) return;
    try {
      await voidOrder(result.orderId, 'Anulación desde taquilla', pin);
      setPrompt(null);
      showToast('Venta anulada y registrada en el corte');
      // La barra de arriba y la lista de ventas se ponen al día en el momento, no a los 30 s.
      window.dispatchEvent(new Event('bt-shift-refresh'));
      loadRecent();
      // Se relee del API: antes sólo cambiaba la etiqueta de la orden y los
      // boletos seguían diciendo SOLD aunque ya estaban liberados.
      void runLookup(result.publicId || result.orderId);
    } catch (err) {
      showToast(
        err instanceof NoShiftError ? err.message : friendlyError(err, 'No se pudo anular.')
      );
    }
  }

  async function doExchange(pin: string) {
    if (!result?.orderId) return;
    try {
      const data = await exchangeOrder({
        orderId: result.orderId,
        quantity: result.tickets?.length || 1,
        paymentMethod: 'CASH',
        managerPin: pin,
      });
      setPrompt(null);
      showToast(
        `Cambio realizado${data.publicId ? ` · nuevo folio ${data.publicId}` : ''} · diferencia ${money(Number(data.delta ?? 0))}`
      );
      window.dispatchEvent(new Event('bt-shift-refresh'));
      loadRecent();
      // Muestra la orden NUEVA (sus boletos son los que valen en la puerta).
      if (data.publicId) {
        setQuery(data.publicId);
        void runLookup(data.publicId);
      } else {
        void runLookup(result.publicId || result.orderId);
      }
    } catch (err) {
      showToast(
        err instanceof NoShiftError
          ? err.message
          : friendlyError(err, 'No se pudo hacer el cambio.')
      );
    }
  }

  const hotkeys = useMemo<Hotkey[]>(
    () => [
      {
        keys: 'F3',
        label: 'Enfocar búsqueda',
        whileTyping: true,
        run: () => inputRef.current?.focus(),
      },
      { keys: 'Enter', label: 'Buscar', displayOnly: true },
      // Nada de atajos de UNA LETRA en esta pantalla: el lector HID teclea el
      // código de barras carácter a carácter y una 'P' dentro del folio
      // dispararía una reimpresión en mitad del escaneo.
      ...(result?.orderId
        ? [
            {
              keys: 'F7',
              label: 'Reimprimir orden',
              whileTyping: true,
              run: () => void reprint(),
            } satisfies Hotkey,
            {
              keys: 'F9',
              label: 'Anular (PIN)',
              whileTyping: true,
              run: () => setPrompt('VOID'),
            } satisfies Hotkey,
          ]
        : []),
      {
        keys: 'Esc',
        label: 'Inicio',
        whileTyping: true,
        match: (e) => e.key === 'Escape',
        run: () => router.push('/'),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result?.orderId, router]
  );

  const canOperate = result?.orderId && result.status === 'COMPLETED';
  const isDead = Boolean(result && DEAD_STATUSES.has(result.status));

  const dialogos = (
    <>
      <ManagerPinDialog
        open={prompt === 'VOID'}
        title="Anular esta venta"
        detail={`${result?.publicId ?? ''} · ${money(result?.total ?? 0)}${
          mixedPaymentLabel(result?.paymentParts)
            ? ` (${mixedPaymentLabel(result?.paymentParts)})`
            : ''
        }. El importe se descuenta del corte del turno y la operación queda auditada.`}
        confirmLabel="Anular venta"
        danger
        onCancel={() => setPrompt(null)}
        onConfirm={(pin) => doVoid(pin)}
      />

      <ManagerPinDialog
        open={prompt === 'EXCHANGE'}
        title="Cambio de boletos"
        detail="Se anula la orden actual y se emite una nueva. La diferencia se cobra o devuelve en efectivo."
        confirmLabel="Realizar cambio"
        onCancel={() => setPrompt(null)}
        onConfirm={(pin) => doExchange(pin)}
      />
    </>
  );

  if (BuscarSistema) {
    const d = result?.devolucion;
    return (
      <PosShell
        title="Buscar boleto u orden"
        backHref="/"
        size="md"
        hotkeys={hotkeys}
        escapeGoesBack={false}
        hotkeysEnabled={!prompt}
        variant="sistema"
      >
        <Suspense fallback={null}>
          <BuscarSistema
            m={{
              q: query,
              buscador: inputRef,
              onQ: setQuery,
              onBuscar: (e) => void submit(e),
              onEscaneado: buscarEscaneado,
              cargando: loading,
              error,
              aviso: toast,
              resultado: result,
              devuelta: d
                ? {
                    titulo: DEVUELTA,
                    texto: fraseDevolucion(
                      d.moneda === 'MXN' ? money(d.monto) : `${money(d.monto)} ${d.moneda}`,
                      new Date(d.fecha).toLocaleString('es-MX', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: 'America/Mexico_City',
                      }),
                      d.por
                    ),
                  }
                : null,
              recientes: recent,
              puedeOperar: Boolean(canOperate),
              anulada: isDead,
              estadoDe: statusLabel,
              formaDe: methodLabel,
              onReciente: (folio) => {
                setQuery(folio);
                void runLookup(folio);
              },
              onImprimir: () => void reprint(),
              onAnular: () => setPrompt('VOID'),
              onCambiar: () => setPrompt('EXCHANGE'),
            }}
          />
        </Suspense>
        {dialogos}
      </PosShell>
    );
  }

  return (
    <PosShell
      title="Buscar boleto u orden"
      backHref="/"
      size="md"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      hotkeysEnabled={!prompt}
      variant="v5"
    >
      <PaginaV5
        titulo="Buscar boleto u orden"
        lado={
          <>
            {hoja && result ? (
              <button
                type="button"
                className={styles.velo}
                aria-label="Cerrar detalle"
                onClick={() => setHoja(false)}
              />
            ) : null}
            <aside
              className={`${styles.side} ${result ? styles.sideCon : ''} ${
                hoja && result ? styles.sideAbierta : ''
              }`}
              aria-label="Detalle del boleto u orden"
            >
              {result ? (
                <>
                  <button
                    type="button"
                    className={styles.cerrarHoja}
                    aria-label="Cerrar detalle"
                    onClick={() => setHoja(false)}
                  >
                    ×
                  </button>
                  <div className={styles.resultHead}>
                    <div>
                      <h2 className={styles.resultTitle}>{result.eventTitle ?? 'Orden'}</h2>
                      {result.publicId ? (
                        <p className={styles.resultMeta}>Folio {result.publicId}</p>
                      ) : null}
                    </div>
                    {result.devolucion ? null : <StatusMark status={result.status} />}
                  </div>
                  {result.devolucion ? (
                    <p className={styles.devuelta} role="status">
                      <strong>{DEVUELTA}</strong>
                      {fraseDevolucion(
                        result.devolucion.moneda === 'MXN'
                          ? money(result.devolucion.monto)
                          : `${money(result.devolucion.monto)} ${result.devolucion.moneda}`,
                        new Date(result.devolucion.fecha).toLocaleString('es-MX', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'America/Mexico_City',
                        }),
                        result.devolucion.por
                      )}
                    </p>
                  ) : null}

                  <dl className={styles.details}>
                    {result.seatInfo && seatLabel(result.seatInfo) && (
                      <div>
                        <dt>Lugar</dt>
                        <dd>{seatLabel(result.seatInfo)}</dd>
                      </div>
                    )}
                    {result.total != null && (
                      <div>
                        <dt>Total</dt>
                        <dd className={styles.figure}>{formatTicketAmount(result.total)}</dd>
                      </div>
                    )}
                    {result.paymentMethod && (
                      <div>
                        <dt>Forma de pago</dt>
                        <dd>{methodLabel(result.paymentMethod, result.paymentParts)}</dd>
                      </div>
                    )}
                  </dl>

                  {result.tickets && result.tickets.length > 0 && (
                    <div className={styles.ticketBlock}>
                      <h3 className={styles.ticketHeading}>Boletos en la orden</h3>
                      <ul className={styles.ticketList}>
                        {result.tickets.map((t) => (
                          <li key={t.code}>
                            <code>{t.code}</code>
                            <span>{seatLabel(t.seatInfo) || '—'}</span>
                            <span className={styles.rawStatus}>{statusLabel(t.status)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {canOperate && result?.orderId ? (
                    <SendTickets
                      orderId={result.orderId}
                      eventTitle={result.eventTitle ?? 'tu evento'}
                      heading="Entregar al comprador"
                    />
                  ) : null}

                  {!canOperate && isDead ? (
                    <p className={styles.note}>Esta orden ya está anulada: sus boletos no valen.</p>
                  ) : null}
                  {/* El aviso del PIN va junto a Anular y Cambio (en el pie fijo), no detrás de él. */}
                  <div className={styles.pie}>
                    {canOperate ? (
                      <p className={styles.notePie}>Anular y cambiar piden PIN de gerente.</p>
                    ) : null}
                    {canOperate ? (
                      <div className={styles.pieFila}>
                        <TicketButton variant="danger" onClick={() => setPrompt('VOID')}>
                          Anular
                        </TicketButton>
                        <TicketButton variant="secondary" onClick={() => setPrompt('EXCHANGE')}>
                          Cambio de boletos
                        </TicketButton>
                      </div>
                    ) : null}
                    {result.orderId && !isDead ? (
                      <TicketButton className={botonOro} fullWidth onClick={() => void reprint()}>
                        Reimprimir
                      </TicketButton>
                    ) : null}
                  </div>
                </>
              ) : (
                /* Sin resultado: qué se hace aquí, en vez de un panel vacío. */
                <div className={styles.guide}>
                  <IconTile name="search" tone="gold" size="lg" />
                  <p className={styles.guideTitle}>Busca una venta</p>
                  <ol className={styles.guideSteps}>
                    <li>
                      <Glyph name="scan" size={20} />
                      Escanea el boleto o teclea el folio
                    </li>
                    <li>
                      <Glyph name="ticket" size={20} />O toca una venta de este turno
                    </li>
                    <li>
                      <Glyph name="printer" size={20} />
                      Reimprime, anula o cambia desde aquí
                    </li>
                  </ol>
                </div>
              )}
            </aside>
          </>
        }
      >
        {toast && (
          <p className={styles.toast} role="status">
            {toast}
          </p>
        )}

        <form onSubmit={(e) => void submit(e)} className={styles.searchForm}>
          <Field
            ref={inputRef}
            id="lookup-input"
            kind="search"
            label="Código u orden"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Folio o código"
            className={styles.lookupField}
          />
          <EscanerCamara onCodigo={buscarEscaneado} onEscribir={() => inputRef.current?.focus()} />
          <TicketButton
            type="submit"
            variant={result ? 'secondary' : 'primary'}
            disabled={loading}
            // Con un resultado abierto, el único botón oro es «Reimprimir»: «Buscar» pasa a secundario.
            className={result ? styles.searchButton : `${styles.searchButton} ${botonOro}`}
          >
            {loading ? 'Buscando' : 'Buscar'}
          </TicketButton>
        </form>

        {error && (
          <p className={styles.danger} role="alert">
            {error}
          </p>
        )}

        {recent.length === 0 && !result ? (
          // Turno sin ventas (revisor, 25-12): en laptop baja la columna quedaba vacía bajo el buscador.
          <section className={styles.recent} aria-label="Ventas de este turno">
            <h2 className={styles.recentTitle}>Ventas de este turno</h2>
            <p className={styles.recentVacio}>
              Aún no hay ventas en este turno. Las que hagas aparecen aquí para reimprimir, anular o
              cambiar con un toque.
            </p>
          </section>
        ) : null}

        {recent.length > 0 && (
          <section className={styles.recent} aria-label="Ventas de este turno">
            <h2 className={styles.recentTitle}>Ventas de este turno</h2>
            <ul>
              {recent.map((sale) => (
                <li key={sale.orderId}>
                  <button
                    type="button"
                    aria-current={result?.publicId === sale.publicId ? 'true' : undefined}
                    onClick={() => {
                      setQuery(sale.publicId);
                      void runLookup(sale.publicId);
                    }}
                  >
                    <span className={styles.recentWhen}>
                      {new Date(sale.createdAt).toLocaleTimeString('es-MX', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hourCycle: 'h23',
                      })}
                    </span>
                    <span className={styles.recentEvent}>{sale.eventTitle}</span>
                    <span className={styles.recentMeta}>
                      <span className={styles.recentFolio}>{sale.publicId}</span>
                      {sale.quantity} {sale.quantity === 1 ? 'boleto' : 'boletos'} ·{' '}
                      {salePaymentLabel(sale)}
                    </span>
                    <strong>{sale.total == null ? '—' : formatTicketAmount(sale.total)}</strong>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {dialogos}
      </PaginaV5>
    </PosShell>
  );
}
