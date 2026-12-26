'use client';

import { friendlyError } from '@/lib/errors';
import { formatTime as uiTime } from '@boletera/ui';
import { FormEvent, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, TicketButton, formatTicketAmount } from '@boletera/ui';
import { getTaquillaToken } from '@/lib/auth';
import { PosShell } from '@/components/PosShell';
import { PaginaV5, botonOro } from '@/components/v5/PaginaV5';
import { seatText } from '@/lib/seat-label';
import type { Hotkey } from '@/lib/hotkeys';
import {
  fetchReceipt,
  getTerminalId,
  printReceipt,
  willcallFulfill,
  scanTicket,
  willcallLookup,
} from '@/lib/pos';
import { EscanerCamara } from '@/components/v5/EscanerCamara';
import { leerCodigo } from '@/lib/codigo-escaneado';
import { useLectorUsb } from '@/lib/use-lector-usb';
import styles from './willcall.module.scss';
import { Glyph, IconTile } from '@/components/Glyph';

/** Sistema único: con el interruptor apagado (lo normal) ni su código ni su CSS viajan. */
const EntregarSistema =
  process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1'
    ? lazy(() => import('@/components/sistema/Entregar').then((m) => ({ default: m.Entregar })))
    : null;

type Row = {
  orderId: string;
  publicId: string;
  buyerName: string;
  buyerEmail: string;
  total: number;
  eventTitle: string;
  pickedUpAt: string | null;
  tickets: { code: string; seatInfo: string; status: string }[];
};

export default function WillcallPage() {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  // Foco al abrir solo con teclado y ratón: en teléfono el teclado tapaba la lista.
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus();
  }, []);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [searched, setSearched] = useState(false);
  const [pending, setPending] = useState(false);
  /** La última petición manda: una lista vieja no pisa una búsqueda nueva. */
  const turnRef = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** En el teléfono el detalle sale como hoja inferior al tocar una compra (en laptop y tablet siempre está a un lado). */
  const [hoja, setHoja] = useState(false);

  useEffect(() => {
    if (!getTaquillaToken()) {
      router.replace('/login');
      return;
    }
    void loadPending();
    // Solo al abrir: después manda la búsqueda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  /** Lo que falta entregar de las próximas funciones, sin tener que buscar. */
  async function loadPending() {
    const turn = ++turnRef.current;
    try {
      const data = (await willcallLookup('')) as Row[];
      if (turn !== turnRef.current) return;
      setRows(data);
      setSelectedId(data[0]?.orderId ?? null);
      setPending(true);
    } catch {
      // Servidor anterior: responde 400 sin texto. Queda el buscador de siempre.
    }
  }

  const selected = rows.find((r) => r.orderId === selectedId) ?? null;

  // Esc cierra la hoja del teléfono.
  useEffect(() => {
    if (!hoja) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHoja(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hoja]);

  const hotkeys = useMemo<Hotkey[]>(
    () => [
      {
        keys: '/',
        label: 'Buscar',
        whileTyping: true,
        match: (e) => e.key === '/' && !e.ctrlKey && !e.metaKey,
        run: () => searchRef.current?.focus(),
      },
      {
        keys: 'F4',
        label: 'Buscar',
        whileTyping: true,
        run: () => searchRef.current?.focus(),
      },
      {
        keys: 'Enter',
        label: 'Entregar',
        whileTyping: true,
        match: (e) =>
          e.key === 'Enter' && document.activeElement === document.getElementById('entregar'),
        run: () => {
          if (selected && !selected.pickedUpAt && verified[selected.orderId]) {
            void fulfill(selected.orderId);
          }
        },
      },
      {
        keys: 'Esc',
        label: 'Venta',
        whileTyping: true,
        match: (e) => e.key === 'Escape',
        run: () => router.push('/venta'),
      },
    ],
    // fulfill is stable enough for this screen: it closes over the latest search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, selected, verified]
  );

  async function search(e?: FormEvent, valor?: string) {
    e?.preventDefault();
    const term = (valor ?? q).trim();
    if (!term) {
      setSearched(false);
      setVerified({});
      void loadPending();
      return;
    }
    const turn = ++turnRef.current;
    setLoading(true);
    setSearched(true);
    setPending(false);
    try {
      const data = (await willcallLookup(term)) as Row[];
      if (turn !== turnRef.current) return;
      setRows(data);
      setVerified({});
      setSelectedId(data[0]?.orderId ?? null);
    } catch (err) {
      if (turn !== turnRef.current) return;
      setToast(friendlyError(err, 'No se pudo buscar'));
      setRows([]);
      setSelectedId(null);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Cámara o lector USB. El QR del boleto trae el id del boleto, que Entregar no busca: se resuelve primero a su
   * folio con el mismo lector de Buscar. El código de barras y el folio van directo.
   */
  async function buscarEscaneado(raw: string) {
    const c = leerCodigo(raw);
    if (!c) {
      setToast('Ese código no es de un boleto de Black Ticket.');
      return;
    }
    let term = c.texto;
    if (c.ticketId) {
      try {
        const r = (await scanTicket(c.ticketId)) as { publicId?: string };
        if (r.publicId) term = r.publicId;
      } catch (err) {
        setToast(friendlyError(err, 'No se pudo leer el boleto.', 'No encontramos ese boleto.'));
        return;
      }
    }
    setQ(term);
    void search(undefined, term);
  }
  useLectorUsb((codigo) => void buscarEscaneado(codigo));

  async function fulfill(orderId: string) {
    if (!verified[orderId]) {
      setToast('Revisa la identificación.');
      return;
    }
    try {
      await willcallFulfill(orderId);
      setToast(null);
      setRows((list) =>
        list.map((r) =>
          r.orderId === orderId ? { ...r, pickedUpAt: new Date().toISOString() } : r
        )
      );
      setVerified((v) => ({ ...v, [orderId]: false }));
      setHoja(false);
      searchRef.current?.focus();
    } catch (err) {
      setToast(friendlyError(err, 'No se pudo entregar'));
    }
  }

  async function reprint(orderId: string) {
    const rec = await fetchReceipt(orderId, getTerminalId() || 'terminal');
    await printReceipt(rec, { reimpresion: true });
  }

  if (EntregarSistema) {
    return (
      <PosShell
        title="Entregar boletos"
        backHref="/venta"
        size="wide"
        hotkeys={hotkeys}
        escapeGoesBack={false}
        variant="sistema"
      >
        <Suspense fallback={null}>
          <EntregarSistema
            m={{
              q,
              buscador: searchRef,
              onQ: setQ,
              onBuscar: (e) => void search(e),
              onEscaneado: (c) => void buscarEscaneado(c),
              onVerPendientes: () => {
                setQ('');
                setSearched(false);
                setVerified({});
                void loadPending();
              },
              buscado: searched,
              cargado: pending,
              cargando: loading,
              filas: rows,
              elegida: selected,
              verificada: Boolean(selected && verified[selected.orderId]),
              aviso: toast,
              onElegir: (id) => {
                setSelectedId(id);
                setVerified((v) => ({ ...v, [id]: false }));
              },
              onVerificar: () => {
                if (selected) {
                  setVerified((v) => ({ ...v, [selected.orderId]: !v[selected.orderId] }));
                }
              },
              onEntregar: (id) => void fulfill(id),
              onImprimir: (id) => void reprint(id),
            }}
          />
        </Suspense>
      </PosShell>
    );
  }

  return (
    <PosShell
      title="Entregar boletos"
      backHref="/venta"
      size="wide"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      variant="v5"
    >
      <PaginaV5
        titulo="Entregar boletos"
        ancha
        lado={
          <>
            {hoja && selected ? (
              <button
                type="button"
                className={styles.velo}
                aria-label="Cerrar detalle"
                onClick={() => setHoja(false)}
              />
            ) : null}
            <aside
              className={`${styles.side} ${hoja && selected ? styles.sideAbierta : ''}`}
              aria-label="Detalle de la compra"
            >
              {selected ? (
                <>
                  <button
                    type="button"
                    className={styles.asa}
                    aria-label="Cerrar detalle"
                    onClick={() => setHoja(false)}
                  />
                  <p className={styles.buyer}>{selected.buyerName || 'Sin nombre'}</p>
                  <button
                    type="button"
                    className={styles.cerrarHoja}
                    aria-label="Cerrar detalle"
                    onClick={() => setHoja(false)}
                  >
                    ×
                  </button>
                  {/* Evento y folio en renglones aparte (antes «Jazz / al Atardecer» se partía). */}
                  <p className={styles.meta}>{selected.eventTitle}</p>
                  <p className={styles.meta}>{selected.publicId}</p>
                  <p className={styles.meta}>
                    {/* El correo sintético de venta en mostrador no es del cliente y,
                    sin espacios, desbordaba el panel con scroll horizontal. */}
                    {selected.buyerEmail && !selected.buyerEmail.endsWith('@pos.boletera.local')
                      ? selected.buyerEmail
                      : 'Sin correo'}
                  </p>
                  <ul className={styles.tickets}>
                    {selected.tickets.map((t) => (
                      <li key={t.code}>
                        <span>{seatText(t.seatInfo) || t.code}</span>
                        {t.status === 'SOLD' ? null : (
                          <span className={styles.statusPill}>{ticketStatus(t.status)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className={styles.total}>
                    {/* Las compras por entregar ya están pagadas: decirlo evita volver a cobrar. */}
                    <span>
                      Pagado · {selected.tickets.length}{' '}
                      {selected.tickets.length === 1 ? 'boleto' : 'boletos'}
                    </span>
                    {formatTicketAmount(selected.total)}
                  </p>
                  {!selected.pickedUpAt ? (
                    <button
                      type="button"
                      className={verified[selected.orderId] ? styles.checkOn : styles.check}
                      aria-pressed={Boolean(verified[selected.orderId])}
                      onClick={() =>
                        setVerified((v) => ({ ...v, [selected.orderId]: !v[selected.orderId] }))
                      }
                    >
                      Identificación revisada
                    </button>
                  ) : (
                    <p className={styles.meta}>{uiTime(new Date(selected.pickedUpAt))}</p>
                  )}
                  <button
                    type="button"
                    className={styles.secondary}
                    /* Sin entregar, imprimir espera a la identificación: era el botón que más llamaba antes del paso 1. */
                    disabled={!selected.pickedUpAt && !verified[selected.orderId]}
                    onClick={() => void reprint(selected.orderId)}
                  >
                    Imprimir
                  </button>
                </>
              ) : (
                /* Sin compra elegida: cómo se entrega, en vez de un panel vacío con el botón apagado. */
                <div className={styles.guide}>
                  <IconTile name="handoff" tone="violet" size="lg" />
                  <p className={styles.guideTitle}>Entrega en tres pasos</p>
                  <ol className={styles.guideSteps}>
                    <li>
                      <Glyph name="search" size={20} />
                      Busca por nombre, correo o folio
                    </li>
                    <li>
                      <Glyph name="user" size={20} />
                      Revisa la identificación del titular
                    </li>
                    <li>
                      <Glyph name="printer" size={20} />
                      Entrega e imprime los boletos
                    </li>
                  </ol>
                </div>
              )}
              {selected ? (
                <TicketButton
                  className={botonOro}
                  id="entregar"
                  fullWidth
                  disabled={Boolean(selected.pickedUpAt) || !verified[selected.orderId]}
                  onClick={() => void fulfill(selected.orderId)}
                >
                  Entregar
                </TicketButton>
              ) : null}
              {selected && !selected.pickedUpAt && !verified[selected.orderId] ? (
                <p className={styles.motivo}>Marca «Identificación revisada» para entregar</p>
              ) : null}
            </aside>
          </>
        }
      >
        {toast ? (
          <p className={styles.note} role="status">
            {toast}
          </p>
        ) : null}

        <div className={styles.counter}>
          <div>
            <form onSubmit={(e) => void search(e)} className={styles.buscaFila}>
              <Field
                ref={searchRef}
                id="willcall-q"
                kind="search"
                label="Buscar"
                placeholder="Nombre, correo o folio"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <EscanerCamara
                onCodigo={(c) => void buscarEscaneado(c)}
                onEscribir={() => searchRef.current?.focus()}
              />
            </form>

            {loading ? <p className={styles.note}>Buscando.</p> : null}
            {!loading && searched && rows.length === 0 ? (
              <p className={styles.note}>Ninguna compra coincide con esa búsqueda.</p>
            ) : null}

            {/* El renglón existe desde el inicio: al llegar la lista no empuja lo de abajo. */}
            {searched ? null : (
              <p className={pending && rows.length > 0 ? styles.rotulo : styles.note}>
                {!pending
                  ? 'Cargando lo pendiente…'
                  : rows.length === 0
                    ? 'No hay boletos por entregar.'
                    : 'Por entregar'}
              </p>
            )}

            <ul className={styles.list}>
              {rows.map((r) => (
                <li key={r.orderId}>
                  <button
                    type="button"
                    className={r.orderId === selectedId ? styles.rowOn : styles.row}
                    onClick={() => {
                      setSelectedId(r.orderId);
                      setVerified((v) => ({ ...v, [r.orderId]: false }));
                      setHoja(true);
                    }}
                  >
                    <span className={styles.main}>
                      <strong>{r.buyerName || 'Sin nombre'}</strong>
                      <small>
                        {r.publicId} · {r.eventTitle}
                      </small>
                    </span>
                    {r.pickedUpAt ? <span className={styles.done}>Entregado</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </PaginaV5>
    </PosShell>
  );
}

function ticketStatus(status: string) {
  const names: Record<string, string> = {
    SOLD: 'Vendido',
    USED: 'Ya entró',
    SCANNED: 'Ya entró',
    VOID: 'Anulado',
    VOIDED: 'Anulado',
    CANCELLED: 'Anulado',
    REFUNDED: 'Reembolsado',
    TRANSFERRED: 'Transferido',
    RESERVED: 'Apartado',
  };
  return names[status] ?? status;
}
