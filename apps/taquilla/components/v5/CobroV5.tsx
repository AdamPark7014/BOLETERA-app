'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { formatTicketAmount, v4ButtonClass } from '@boletera/ui';
import { billLabel, changeBreakdownLabel, type CashState } from '@/lib/cash';
import { MixedTenderPanel } from '../MixedTenderPanel';
import type { PosReceipt } from '@/lib/pos';
import { paymentLabel } from '../PrintableReceipt';
import { Glifo } from './Glifos';
import type { Etapa, PayMethod, PosBuyerType } from './tipos-venta';
import s from '../../app/venta/venta.module.scss';
import { ajusteCifra } from './venta-helpers';

const METODOS = [
  { id: 'CASH', label: 'Efectivo', tecla: 'E' },
  { id: 'CARD', label: 'Terminal', tecla: 'T' },
  { id: 'MIXED', label: 'Mixto', tecla: 'X' },
  { id: 'COMP', label: 'Cortesía', tecla: 'C' },
] as const satisfies readonly { id: PayMethod; label: string; tecla: string }[];

const TECLAS = ['7', '8', '9', '⌫', '4', '5', '6', 'C', '1', '2', '3', '0'] as const;
/** Recién cobrada, «Nueva venta» no responde este rato: el segundo toque de un doble toque no la dispara. */
const ESPERA_NUEVA_MS = 600;
/** El segundo toque de un doble toque en el «Cobrar» de la barra no hace nada en la hoja que se está abriendo. */
const ESPERA_HOJA_MS = 450;

export type CobroProps = {
  etapa: Etapa;
  enVenta: boolean;
  metodo: PayMethod;
  onMetodo: (m: PayMethod) => void;
  boletos: number;
  /** «2 × Platea baja» */
  renglon: string;
  /** «Fila F · asientos 11 y 12» */
  detalle: string;
  /** Un renglón por asiento (maqueta): «Fila A · 3», tarifa y su × para quitarlo. */
  asientos?: { id: string; texto: string; tarifa: string; precio: number }[];
  onQuitarAsiento?: (id: string) => void;
  /** Lugares apartados por «Mejor disponible»: se sueltan todos juntos. */
  onSoltar?: () => void;
  subtotal: number;
  extras: { label: string; amount: number }[];
  due: number;
  // tipos de boleto
  tipos: PosBuyerType[];
  tipoCant: Record<string, number>;
  tiposContados: number;
  onTipo: (id: string, n: number) => void;
  tipoError: string | null;
  // comprador
  compradorAbierto: boolean;
  onComprador: () => void;
  nombre: string;
  correo: string;
  telefono: string;
  onNombre: (v: string) => void;
  onCorreo: (v: string) => void;
  onTelefono: (v: string) => void;
  // descuento
  descuentoAbierto: boolean;
  codigo: string;
  onCodigo: (v: string) => void;
  onDescuento: () => void;
  // efectivo
  recibido: string;
  onRecibido: (v: string) => void;
  cash: CashState;
  billetes: number[];
  onBillete: (monto: number) => void;
  onTecla: (k: string) => void;
  // mixto
  parteEfectivo: string;
  onParteEfectivo: (v: string) => void;
  // tarjeta
  esperandoTarjeta: boolean;
  // cortesía
  autorizada: boolean;
  motivo: string;
  onMotivo: (v: string) => void;
  // pie
  ultimoCambio: number | null;
  /** «2 boletos · $2.00» de la venta anterior (maqueta: «Última venta · Últimas ventas ›»). */
  ultimaVenta?: string | null;
  /** «Mejor disponible» (maqueta): cantidad, zona, qué se asigna y el paso a elegir en el plano. */
  mejor?: {
    cantidad: number;
    onMenos: () => void;
    onMas: () => void;
    zonas: { id: string; nombre: string }[];
    /** '' = «Cualquier zona». */
    zonaId: string;
    onZona: (id: string) => void;
    asignan: string | null;
    /** Aún no se aparta: «Se asignarían…». */
    sugerido?: boolean;
    /** Lo sugerido se vendió y se asignaron otros: se dice antes de dejar cobrar. */
    aviso?: string | null;
    buscando: boolean;
    onPlano: () => void;
  } | null;
  apartadoAviso: boolean;
  razon: string | null;
  puedeCobrar: boolean;
  cobrando: boolean;
  onCobrar: () => void;
  cobrarRef: RefObject<HTMLButtonElement | null>;
  /** Línea corta de la barra fija del teléfono: «2 × Platea baja · F 11 y 12». */
  resumenBarra: string;
  // venta cobrada
  recibo: PosReceipt | null;
  folio: string | null;
  onNueva: () => void;
  onImprimir: () => void;
};

/** Texto del botón principal. */
function etiquetaCobrar(p: CobroProps, corto = false): string {
  if (p.apartadoAviso) return 'Soltar apartado';
  if (p.cobrando)
    return p.esperandoTarjeta ? (corto ? 'Esperando…' : 'Esperando terminal…') : 'Cobrando…';
  if (p.metodo === 'COMP') return 'Emitir cortesía';
  if (corto || !p.enVenta || p.due <= 0) return 'Cobrar';
  // «Mejor disponible» (maqueta): «Cobrar 2 · $2.00», la cantidad que se eligió con − y +.
  return p.mejor && p.boletos > 0
    ? `Cobrar\u2002${p.boletos} · ${formatTicketAmount(p.due)}`
    : `Cobrar ${formatTicketAmount(p.due)}`;
}

/** «7000» se ve «$7,000»: lo tecleado se lee como dinero, pero lo guardado sigue siendo solo dígitos. */
function verRecibido(crudo: string): string {
  if (!crudo) return '';
  const [ent = '', dec] = crudo.split('.');
  const miles = (ent || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${miles}${dec !== undefined ? `.${dec}` : ''}`;
}

export function CobroV5(p: CobroProps) {
  if (p.etapa === 'DONE') return <HechoV5 {...p} />;
  return <CobroAbierto {...p} />;
}

/**
 * Dónde el cobro es hoja inferior (teléfono y tableta vertical): la tarjeta muestra solo lo elegido, la barra fija
 * lleva el total y «Cobrar», y la forma de pago con Recibe y Cambio se abren en la hoja. Una sola vía, sin el total
 * dos veces ni la barra tapando Recibe. Mismo punto de quiebre que la barra en `venta.module.scss`.
 */
const HOJA_MEDIA = '(max-width: 720px), (max-width: 1023px) and (orientation: portrait)';

/** ¿El elemento se ve en pantalla? Para quitar la barra fija del teléfono cuando su botón ya está a la vista. */
function useSeVe(ref: RefObject<HTMLElement | null>): boolean {
  const [ve, setVe] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVe(Boolean(e?.isIntersecting)), {
      threshold: 0.6,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return ve;
}

function CobroAbierto(p: CobroProps) {
  // Teléfono: la barra fija solo aparece mientras el botón «Cobrar» del panel está fuera de la vista, y su botón
  // baja al panel en lugar de cobrar a ciegas (antes cobraba sin ver Recibido ni Cambio, y tapaba esos campos).
  const seccionRef = useRef<HTMLElement>(null);
  const panelVisible = useSeVe(p.cobrarRef);
  // Teléfono (24-12): «Cobrar» de la barra abre el cobro como hoja inferior sobre el plano, con forma de pago,
  // Recibe, Cambio y el botón final; antes bajaba la página y se perdía el plano. En pantallas mayores no hay barra.
  const [hoja, setHoja] = useState(false);
  // Sin hoja abierta no hay rebote que frenar. Con 0, `performance.now()` (cuenta desde que carga la página) dejaba
  // caer en silencio todo toque del panel durante los primeros 450 ms: el primer «+» no hacía nada (táctil sin-red).
  const hojaDesdeRef = useRef(Number.NEGATIVE_INFINITY);
  const irAlPanel = () => {
    if (window.matchMedia(HOJA_MEDIA).matches) {
      hojaDesdeRef.current = performance.now();
      setHoja(true);
      return;
    }
    const destino =
      seccionRef.current?.querySelector<HTMLElement>('[data-ancla-cobro]') ?? seccionRef.current;
    destino?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (!hoja) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHoja(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hoja]);

  // Ese segundo toque caía en «Últimas ventas ›» (o en el velo): sacaba al cajero de la venta o cerraba la hoja.
  const sinRebote = (e: { preventDefault: () => void; stopPropagation: () => void }) => {
    if (performance.now() - hojaDesdeRef.current >= ESPERA_HOJA_MS) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const efectivo = p.metodo === 'CASH' && p.enVenta;
  const razonId = 'cobrar-razon';
  const razonIdM = 'cobrar-razon-m';
  const sinAsientos = p.boletos < 1;

  return (
    <>
      {hoja ? (
        <button
          type="button"
          className={s.coVelo}
          aria-label="Cerrar cobro"
          onClickCapture={sinRebote}
          onClick={() => setHoja(false)}
        />
      ) : null}
      <section
        ref={seccionRef}
        className={s.co}
        aria-label="Cobro"
        onClickCapture={sinRebote}
        data-hoja={hoja ? '' : undefined}
        data-etapa={p.etapa}
        data-maqueta=""
        data-md={p.mejor ? '' : undefined}
      >
        <div className={s.coScroll}>
          {hoja ? (
            <div className={s.coAsa}>
              <span aria-hidden="true" />
              <button type="button" aria-label="Cerrar cobro" onClick={() => setHoja(false)}>
                ×
              </button>
            </div>
          ) : null}
          <div className={s.coH} data-ancla-cobro="">
            <h2>
              {p.mejor ? 'Mejor disponible' : 'Esta venta'}
              {p.mejor
                ? ''
                : p.enVenta && !sinAsientos
                  ? ` · ${p.boletos} ${p.boletos === 1 ? 'boleto' : 'boletos'}`
                  : p.metodo === 'COMP' && p.enVenta
                    ? ' · Cortesía'
                    : ''}
            </h2>
            {p.enVenta ? (
              <button
                type="button"
                className={p.nombre ? `${s.nomBtn} ${s.nomOn}` : s.nomBtn}
                aria-expanded={p.compradorAbierto}
                title="Nombre, correo o teléfono en el boleto (opcional)"
                onClick={p.onComprador}
              >
                <Glifo nombre="persona" size={16} />
                <span>{p.nombre ? p.nombre : 'Nombre'}</span>
              </button>
            ) : null}
          </div>

          {p.mejor ? (
            <div className={s.md}>
              <div className={s.mdFila}>
                <div className={s.mdCant} role="group" aria-label="Cuántos boletos">
                  <button
                    type="button"
                    onClick={p.mejor.onMenos}
                    disabled={p.mejor.cantidad <= 1}
                    aria-label="Un boleto menos"
                  >
                    <Glifo nombre="menos" size={18} />
                  </button>
                  <output aria-live="polite">{p.mejor.cantidad}</output>
                  <button type="button" onClick={p.mejor.onMas} aria-label="Un boleto más">
                    <Glifo nombre="mas" size={18} />
                  </button>
                </div>
                <label className={s.mdZona}>
                  <span className={s.srOnly}>Zona</span>
                  <select value={p.mejor.zonaId} onChange={(e) => p.mejor?.onZona(e.target.value)}>
                    <option value="">Cualquier zona</option>
                    {p.mejor.zonas.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className={s.mdAsig} aria-live="polite">
                {p.mejor.asignan ? (
                  <>
                    {p.mejor.cantidad === 1
                      ? p.mejor.sugerido
                        ? 'Se asignaría'
                        : 'Se asigna'
                      : p.mejor.sugerido
                        ? 'Se asignarían'
                        : 'Se asignan'}{' '}
                    <b>{p.mejor.asignan}</b>
                  </>
                ) : p.mejor.buscando ? (
                  'Buscando los mejores lugares juntos…'
                ) : (
                  'Elige cuántos boletos'
                )}
              </p>
              {p.mejor.aviso ? (
                <p className={s.mdAviso} role="alert">
                  {p.mejor.aviso}
                </p>
              ) : null}
              <button type="button" className={s.mdPlano} onClick={p.mejor.onPlano}>
                O toca butacas en el plano
              </button>
            </div>
          ) : p.enVenta ? (
            <div className={s.lns}>
              {p.asientos?.length ? (
                p.asientos.map((a) => (
                  <div key={a.id} className={`${s.ln} ${s.lnAs}`}>
                    <span>
                      {a.texto}
                      {a.tarifa ? <small>{a.tarifa}</small> : null}
                    </span>
                    <span>{formatTicketAmount(a.precio)}</span>
                    {p.onQuitarAsiento ? (
                      <button
                        type="button"
                        className={s.quitar}
                        onClick={() => p.onQuitarAsiento?.(a.id)}
                        aria-label={`Quitar ${a.texto}`}
                      >
                        <Glifo nombre="cerrar" size={18} />
                      </button>
                    ) : null}
                  </div>
                ))
              ) : (
                <div className={s.ln}>
                  <span>
                    {sinAsientos ? 'Toca los asientos en el plano' : p.renglon}
                    {!sinAsientos && p.detalle ? <small>{p.detalle}</small> : null}
                  </span>
                  <span>{sinAsientos ? '' : formatTicketAmount(p.subtotal)}</span>
                </div>
              )}
              {p.onSoltar ? (
                <button type="button" className={s.soltar} onClick={p.onSoltar}>
                  Soltar lugares apartados
                </button>
              ) : null}
              {p.extras.map((x) => (
                <div key={x.label} className={`${s.ln} ${s.lnSub}`}>
                  <span>{x.label}</span>
                  <span>{formatTicketAmount(x.amount)}</span>
                </div>
              ))}
            </div>
          ) : (
            // Un solo siguiente paso, no una lista de tres (maqueta 24-12: el panel dice qué hacer ahora).
            <p className={s.siguiente} aria-live="polite">
              {p.etapa === 'ZONE'
                ? 'Toca butacas en el plano o elige una zona arriba.'
                : 'Elige la función en la lista o con su número.'}
            </p>
          )}

          {p.enVenta && p.tipos.length > 0 && p.boletos > 0 && p.metodo !== 'COMP' ? (
            <div className={s.tipos} role="group" aria-label="Tipos de boleto">
              <small>
                Tipos de boleto · {p.boletos - p.tiposContados}{' '}
                {p.boletos - p.tiposContados === 1 ? 'general' : 'generales'}
              </small>
              {p.tipos.map((t) => {
                const n = p.tipoCant[t.id] ?? 0;
                const tope = t.maxPerOrder ?? Infinity;
                const puedeMas = p.tiposContados < p.boletos && n < tope;
                return (
                  <div key={t.id} className={s.tipo}>
                    <span>
                      <b>
                        {t.name} −{t.discountPercent}%
                      </b>
                      {t.doorNote ? <small>{t.doorNote}</small> : null}
                    </span>
                    <div className={s.mini}>
                      <button
                        type="button"
                        disabled={n <= 0}
                        onClick={() => p.onTipo(t.id, Math.max(0, n - 1))}
                        aria-label={`Quitar un boleto ${t.name}`}
                      >
                        <Glifo nombre="menos" size={16} />
                      </button>
                      <span aria-live="polite">{n}</span>
                      <button
                        type="button"
                        disabled={!puedeMas}
                        onClick={() => p.onTipo(t.id, n + 1)}
                        aria-label={`Agregar un boleto ${t.name}`}
                      >
                        <Glifo nombre="mas" size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
              {p.tipoError ? (
                <p className={s.errorTipo} role="alert">
                  {p.tipoError}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Total y descuento: en teléfono y tableta vertical viven en la hoja del cobro, no en la tarjeta */}
          <div className={s.pagoGrupo} data-pago="">
            <div className={p.due > 0 ? s.tt : `${s.tt} ${s.ttMudo}`}>
              <span>Total con cargos e IVA</span>
              <b data-cifra={ajusteCifra(formatTicketAmount(p.due), 8)}>
                {formatTicketAmount(p.due)}
              </b>
            </div>

            {p.descuentoAbierto ? (
              <label className={`${s.campo} ${s.bloque}`}>
                <small>Código de descuento</small>
                <input
                  value={p.codigo}
                  autoComplete="off"
                  onChange={(e) => p.onCodigo(e.target.value.toUpperCase())}
                />
              </label>
            ) : (
              <div className={s.dsc}>
                <button type="button" className={s.dscBtn} onClick={p.onDescuento}>
                  <Glifo nombre="candado" size={16} />
                  <span>Descuento o código</span>
                  <small>PIN de gerente</small>
                </button>
              </div>
            )}
          </div>

          {p.enVenta && p.compradorAbierto ? (
            <div className={s.comprador}>
              <label className={s.campo}>
                <small>Nombre</small>
                <input
                  value={p.nombre}
                  onChange={(e) => p.onNombre(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className={s.campo}>
                <small>Correo</small>
                <input
                  type="email"
                  value={p.correo}
                  onChange={(e) => p.onCorreo(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className={s.campo}>
                <small>Teléfono</small>
                <input
                  inputMode="tel"
                  value={p.telefono}
                  onChange={(e) => p.onTelefono(e.target.value.replace(/\D/g, ''))}
                  autoComplete="off"
                />
              </label>
            </div>
          ) : null}

          {/* Forma de pago, Recibe y Cambio: igual, solo en la hoja */}
          <div className={s.pagoGrupo} data-pago="">
            <div className={s.pm} role="radiogroup" aria-label="Forma de pago">
              {METODOS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={p.metodo === m.id}
                  onClick={() => p.onMetodo(m.id)}
                >
                  <span className={s.pmTx}>
                    {m.label}
                    {m.id === 'COMP' && !p.autorizada ? (
                      <span className={s.lk} title="Pide el PIN de un gerente">
                        <Glifo nombre="candado" size={13} />
                      </span>
                    ) : null}
                  </span>
                  <span className={s.k} aria-hidden="true">
                    {m.tecla}
                  </span>
                </button>
              ))}
            </div>

            {p.metodo === 'MIXED' && p.enVenta ? (
              <MixedTenderPanel
                due={p.due}
                cashPart={p.parteEfectivo}
                onCashPartChange={p.onParteEfectivo}
                cashReceived={p.recibido}
                onCashReceivedChange={p.onRecibido}
              />
            ) : null}

            {efectivo ? (
              <>
                <h3 className={s.rcT} id="recibe-t">
                  Recibe
                </h3>
                <div className={s.bl} role="group" aria-labelledby="recibe-t">
                  {p.billetes.slice(0, 5).map((monto, i) => {
                    const on = p.recibido
                      ? Number(p.recibido) === monto
                      : monto === p.due && p.due > 0;
                    return (
                      <button
                        key={`${monto}-${i}`}
                        type="button"
                        aria-pressed={on}
                        title={`F${i + 1}`}
                        onClick={() => p.onBillete(monto)}
                      >
                        {monto === p.due ? 'Exacto' : billLabel(monto)}
                      </button>
                    );
                  })}
                  <input
                    className={s.otro}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Otro"
                    aria-label="Efectivo recibido, otro monto"
                    value={
                      p.recibido && !p.billetes.slice(0, 5).includes(Number(p.recibido))
                        ? verRecibido(p.recibido)
                        : ''
                    }
                    onChange={(e) => p.onRecibido(e.target.value.replace(/[^\d.]/g, ''))}
                  />
                </div>
                <div
                  className={p.cash.sufficient ? s.cambioL : `${s.cambioL} ${s.cambioFalta}`}
                  data-hay={p.cash.sufficient ? (p.cash.change > 0 ? '' : undefined) : ''}
                  title={
                    p.cash.sufficient && p.cash.change > 0
                      ? changeBreakdownLabel(p.cash.change)
                      : undefined
                  }
                  aria-live="polite"
                >
                  <span>{p.cash.sufficient ? 'Cambio' : 'Faltan'}</span>
                  <b>{formatTicketAmount(p.cash.sufficient ? p.cash.change : p.cash.missing)}</b>
                </div>
                <div className={s.kp} role="group" aria-label="Teclado de importe recibido">
                  {TECLAS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={k === '⌫' || k === 'C' ? s.w : undefined}
                      aria-label={
                        k === '⌫' ? 'Borrar un dígito' : k === 'C' ? 'Borrar todo' : undefined
                      }
                      onClick={() => p.onTecla(k)}
                    >
                      {k === '⌫' ? <Glifo nombre="borrar" size={22} /> : k}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {p.metodo === 'CARD' && p.enVenta ? (
              <div
                className={p.esperandoTarjeta ? `${s.estado} ${s.estadoEspera}` : s.estado}
                role="status"
              >
                <strong>
                  {p.esperandoTarjeta ? 'Esperando la terminal' : 'Cobro con terminal bancaria'}
                </strong>
                <span>
                  {p.esperandoTarjeta
                    ? 'Esc cancela el cobro con tarjeta mientras no se haya enviado.'
                    : 'Pasa la tarjeta en la terminal y confirma con Enter.'}
                </span>
              </div>
            ) : null}

            {p.metodo === 'COMP' && p.enVenta ? (
              <div className={`${s.estado} ${p.autorizada ? '' : s.estadoMal}`}>
                <strong>
                  {p.autorizada ? 'Autorizada por gerente' : 'Requiere PIN de gerente'}
                </strong>
                <label className={s.campo}>
                  <small>Motivo</small>
                  <input
                    value={p.motivo}
                    onChange={(e) => p.onMotivo(e.target.value)}
                    autoComplete="off"
                  />
                </label>
              </div>
            ) : null}
          </div>

          {!p.enVenta && p.ultimoCambio != null && p.ultimoCambio > 0 ? (
            <div className={s.cambioPrev} role="status">
              <small>Cambio de la última venta</small>
              <strong>{formatTicketAmount(p.ultimoCambio)}</strong>
              <small>{changeBreakdownLabel(p.ultimoCambio)}</small>
            </div>
          ) : null}

          <div className={s.ultimas}>
            <span>{p.ultimaVenta ? `Última venta: ${p.ultimaVenta}` : 'Aún sin ventas'}</span>
            <a href="/buscar">Últimas ventas ›</a>
          </div>

          {p.apartadoAviso ? (
            <p className={s.apartado} role="alert">
              Hay lugares apartados. Enter suelta el último apartado; Esc vuelve al cobro.
            </p>
          ) : null}
        </div>

        <div className={s.go}>
          {p.razon ? (
            <p className={s.motivo} id={razonId}>
              {p.razon}
            </p>
          ) : null}
          <button
            ref={p.cobrarRef}
            type="button"
            className={`${v4ButtonClass({ variant: 'primary', size: 'lg', block: true })} ${s.cobrar}`}
            disabled={p.apartadoAviso ? false : !p.puedeCobrar}
            aria-describedby={p.razon ? razonId : undefined}
            onClick={p.onCobrar}
          >
            <span
              className={s.cobrarTx}
              data-cifra={ajusteCifra(etiquetaCobrar(p), p.mejor ? 22 : 17)}
            >
              {etiquetaCobrar(p)}
            </span>
            <kbd>Enter</kbd>
          </button>
        </div>

        <div className={s.bar} data-oculta={panelVisible ? '' : undefined}>
          <div>
            <small id={razonIdM}>{p.razon ?? p.resumenBarra}</small>
            <b data-cifra={ajusteCifra(formatTicketAmount(p.due), 12)}>
              {formatTicketAmount(p.due)}
            </b>
          </div>
          <button
            type="button"
            className={v4ButtonClass({ variant: 'primary', size: 'lg' })}
            disabled={p.apartadoAviso ? false : !p.puedeCobrar}
            aria-describedby={razonIdM}
            onClick={irAlPanel}
          >
            {etiquetaCobrar(p, true)}
          </button>
        </div>
      </section>
    </>
  );
}

/** Venta cobrada: el cambio en grande, «Imprimir» como acción principal y «Nueva venta». El recibo va en la sala. */
function HechoV5(p: CobroProps) {
  const r = p.recibo;
  const accionesRef = useRef<HTMLDivElement>(null);
  const accionesVisibles = useSeVe(accionesRef);
  // El toque de sobra al confirmar el cobro no debe saltar a otra venta y borrar el cambio de la vista.
  const [cobradaEn] = useState(() => performance.now());
  const nueva = () => {
    if (performance.now() - cobradaEn > ESPERA_NUEVA_MS) p.onNueva();
  };
  const imprimir = (
    <button
      type="button"
      className={`${v4ButtonClass({ variant: 'primary', size: 'lg', block: true })} ${s.cobrar}`}
      onClick={p.onImprimir}
    >
      <Glifo nombre="imprimir" size={22} />
      Imprimir
    </button>
  );
  return (
    <section className={s.co} aria-label="Venta cobrada" data-done="true">
      <div className={s.hecho}>
        <span className={s.ok}>
          <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="m5 12.5 4.2 4.2L19 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <h3>Venta cobrada</h3>
        <span className={s.folio}>{r?.receiptNumber ?? p.folio}</span>
        {p.ultimoCambio != null && p.ultimoCambio > 0 ? (
          <div className={s.vuelto} data-vuelto="">
            <span>Cambio a entregar</span>
            <b data-cifra={ajusteCifra(formatTicketAmount(p.ultimoCambio), 8)}>
              {formatTicketAmount(p.ultimoCambio)}
            </b>
            <small>{changeBreakdownLabel(p.ultimoCambio)}</small>
          </div>
        ) : null}
        {r ? (
          <>
            <strong>{formatTicketAmount(r.total)}</strong>
            <span className={s.meta}>
              {r.quantity} {r.quantity === 1 ? 'boleto' : 'boletos'} · {paymentLabel(r)}
            </span>
          </>
        ) : null}
      </div>
      <div ref={accionesRef} className={s.acciones}>
        {r ? imprimir : null}
        <button
          type="button"
          data-newsale
          className={
            r
              ? `${v4ButtonClass({ variant: 'secondary', size: 'md', block: true })} ${s.sec2}`
              : `${v4ButtonClass({ variant: 'primary', size: 'lg', block: true })} ${s.cobrar}`
          }
          onClick={nueva}
        >
          Nueva venta
          <kbd>Enter</kbd>
        </button>
      </div>
      {/* La barra del teléfono pinta de dorado el último botón: «Imprimir» va al final. */}
      <div className={s.bar} data-oculta={accionesVisibles ? '' : undefined}>
        <button
          type="button"
          data-newsale
          className={v4ButtonClass({
            variant: r ? 'secondary' : 'primary',
            size: 'lg',
            block: true,
          })}
          onClick={nueva}
        >
          Nueva venta
        </button>
        {r ? (
          <button
            type="button"
            className={v4ButtonClass({ variant: 'primary', size: 'lg', block: true })}
            onClick={p.onImprimir}
          >
            <Glifo nombre="imprimir" size={22} />
            Imprimir
          </button>
        ) : null}
      </div>
    </section>
  );
}
