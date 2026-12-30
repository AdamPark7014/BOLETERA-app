'use client';

/**
 * «Ventas» del sistema único (dibujo su8-4-ventas y su8-13-ventas-error). Mismos datos que Órdenes: búsqueda,
 * canal, estado y evento se resuelven en el servidor y la venta elegida vive en la dirección (`?orden=`). El
 * detalle es el de siempre (reenviar, reembolsar, cancelar), con sus mismos permisos.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Cabecera, Estado, Glifo } from '@boletera/ui/src/sistema';
import { adminApi } from '@/lib/api';
import { orderActions } from '@/lib/permissions';
import { llevaPendiente } from '@/lib/sistema-hoy';
import { puedeExportarVentas } from '@/lib/sistema-exporta';
import { useSession } from '@/lib/use-session';
import { channelRows } from '../../(platform)/dashboard/_lib/derive';
import { useDashboardData } from '../../(platform)/dashboard/_lib/use-dashboard-data';
import { buildDashboardRange, type DashboardRangeKey } from '../../(platform)/dashboard/range';
import { ListaRoot } from '../../(platform)/_listas/ListaRoot';
import { channelWord as palabraCanal } from '../../(platform)/orders/_bt/read';
import { orderStatusMeta } from '../../(platform)/orders/_ui/orderModel';
import { OrdenDetalle } from '../../(platform)/orders/_v4/OrdenDetalle';
import {
  DEVUELTA,
  leerPagina,
  leerPendientes,
  tonoV4,
  type Fila,
} from '../../(platform)/orders/_v4/ordenes';
import type { ContextoPanel } from './Armazon';
import { CANALES_VISIBLES } from '../../(platform)/dashboard/format';
import { partirNombre } from '@/lib/partir-nombre';
import { dinero, fechaLarga, horaCorta } from './formatos';

const PERIODOS: readonly { clave: DashboardRangeKey; texto: string }[] = [
  { clave: 'today', texto: 'Hoy' },
  { clave: '7d', texto: '7 días' },
  { clave: '30d', texto: '30 días' },
  { clave: '90d', texto: '90 días' },
];
/** Sin ventas en un periodo, el que sigue. */
const SIGUIENTE: Record<DashboardRangeKey, DashboardRangeKey> = {
  today: '7d',
  '7d': '30d',
  '30d': '90d',
  '90d': '90d',
};
const CANALES = [
  'WEB',
  'MOBILE',
  'TAQUILLA',
  'PROMOTER',
  'COURTESY',
  'CORPORATE',
  'RESALE',
  'AFFILIATE',
  'INVITATION',
  'VIP',
  'PHONE',
  'ADMIN',
  'API',
] as const;
const ESTADOS = [
  'COMPLETED',
  'PENDING',
  'PENDING_REFUND',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CANCELLED',
  'FAILED',
] as const;
const PILL = { ok: 'ok', warn: 'warn', bad: 'bad', muted: '' } as const;
const ENTERO = new Intl.NumberFormat('es-MX');
/** «App móvil», como en Hoy y Reportes. */
const channelWord = (c: string) => (c.toUpperCase() === 'MOBILE' ? 'App móvil' : palabraCanal(c));
/** La caja guarda «Comp · house» en una cortesía sin nombre: aquí se dice como se llama. */
const nombreDe = (f: Fila) =>
  (/^comp ·/i.test(f.buyerName ?? '') ? 'Cortesía' : f.buyerName) || f.buyerEmail || 'Sin nombre';
const inicialesDe = (nombre: string) =>
  nombre
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
const nombreEstado = (e: string) => {
  const m = orderStatusMeta(e);
  return m.corta ?? m.label;
};

/** Venta de mostrador sin comprador: se llama por su canal y el final de su folio; el evento va aparte. */
const sinComprador = (f: Fila) =>
  !f.buyerName ||
  /^(taquilla|mostrador|venta en taquilla|público en general)$/i.test(f.buyerName.trim());
const diaDe = (iso: string | null) => (iso ? fechaLarga(new Date(iso)) : '');

/** `evento`: las ventas de una función dentro de su ficha (sin cabecera propia y sin salir de ella). */
export function Ventas({ panel, evento }: { panel: ContextoPanel; evento?: string }) {
  const { role, token } = panel;
  const { organizationId } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { reembolsar: puedeReembolsar, cancelar } = orderActions(role);
  const eventId = evento ?? params.get('evento');
  const ruta = evento ? `/events/${evento}` : '/orders';
  const seleccion = params.get('orden');
  const estado = ESTADOS.find((e) => e === params.get('estado')) ?? '';
  // Sin ventas hoy abre en los últimos 7 días, igual que Hoy: una lista vacía no sirve. «Hoy» sigue a un toque.
  // Si tampoco hubo en 7, en 30.
  const [base, setBase] = useState<'today' | '7d' | '30d'>('today');
  const pedido = PERIODOS.find((p) => p.clave === params.get('periodo'))?.clave;
  const periodo: DashboardRangeKey = pedido ?? base;
  const [canal, setCanal] = useState('');
  const [texto, setTexto] = useState('');
  const [consulta, setConsulta] = useState('');
  const [buscando, setBuscando] = useState(false);
  const caja = useRef<HTMLInputElement>(null);

  // Una petición por intención, no por tecla.
  useEffect(() => {
    const id = window.setTimeout(() => setConsulta(texto.trim()), 300);
    return () => window.clearTimeout(id);
  }, [texto]);
  useEffect(() => {
    if (buscando) caja.current?.focus();
  }, [buscando]);

  const cambiarUrl = useCallback(
    (cambio: Record<string, string | null>) => {
      const q = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(cambio)) {
        if (v) q.set(k, v);
        else q.delete(k);
      }
      const s = q.toString();
      router.replace(s ? `${ruta}?${s}` : ruta, { scroll: false });
    },
    [router, ruta]
  );
  const elegir = (id: string | null) => cambiarUrl({ orden: id });

  // La lista sigue al periodo de arriba. Al buscar, o al pedir un estado, se busca en todas: lo pendiente suele ser viejo.
  const porPeriodo = !eventId && !consulta && !estado;
  const ventas = useInfiniteQuery({
    queryKey: [
      'sistema-ventas',
      organizationId,
      eventId,
      consulta,
      estado,
      canal,
      porPeriodo ? periodo : 'todas',
    ],
    queryFn: async ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '50' });
      if (eventId) p.set('eventId', eventId);
      if (consulta.length >= 2) p.set('search', consulta);
      if (estado) p.set('status', estado);
      if (canal) p.set('channel', canal);
      if (porPeriodo) p.set('from', buildDashboardRange(periodo).from);
      if (pageParam) p.set('cursor', pageParam);
      const cruda = await adminApi<unknown>(`/admin/orders?${p}`, token as string);
      return { ...leerPagina(cruda), lugares: leerLugares(cruda) };
    },
    initialPageParam: '',
    getNextPageParam: (ultima) => (ultima.hayMas ? (ultima.siguiente ?? undefined) : undefined),
    enabled: Boolean(token && organizationId),
    retry: false,
  });
  const filas = useMemo(() => ventas.data?.pages.flatMap((p) => p.filas) ?? [], [ventas.data]);
  const total = ventas.data?.pages[0]?.total ?? null;
  const vacio = !pedido && porPeriodo && !canal && ventas.data != null && !filas.length;
  useEffect(() => {
    if (vacio && base !== '30d') setBase(base === 'today' ? '7d' : '30d');
  }, [vacio, base]);
  const lugares = useMemo(
    () => new Map(ventas.data?.pages.flatMap((p) => p.lugares) ?? []),
    [ventas.data]
  );

  const pendientes = useQuery({
    queryKey: ['sistema-ventas', 'pendientes', organizationId],
    queryFn: async () => {
      const hoy = await adminApi<{ pending?: unknown }>('/metrics/today', token as string, {
        silent: true,
      });
      return (
        leerPendientes(hoy?.pending) ??
        leerPendientes(await adminApi<unknown>('/metrics/pending', token as string))
      );
    },
    enabled: Boolean(token && organizationId),
    retry: false,
  });

  // El folio completo se puede abrir directo aunque la búsqueda no lo traiga.
  const [folio, setFolio] = useState('');
  const abrirFolio = async () => {
    try {
      const o = await adminApi<{ id: string }>(
        `/admin/orders/${encodeURIComponent(texto.trim())}`,
        token as string
      );
      setFolio('');
      elegir(o.id);
    } catch {
      setFolio(`No existe ninguna orden con folio ${texto.trim()} en tu organización.`);
    }
  };

  const alCambiar = () => {
    void ventas.refetch();
    void pendientes.refetch();
  };

  const filtrando = Boolean(consulta || estado || canal);
  const limpiar = () => {
    setTexto('');
    setCanal('');
    setFolio('');
    cambiarUrl({ estado: null });
  };
  const sinBoletos = pendientes.data?.paidNotIssued ?? 0;

  const acciones = (
    <>
      {evento ? (
        <button
          type="button"
          className="circ"
          aria-label="Buscar venta"
          aria-expanded={buscando}
          onClick={() => {
            setBuscando((v) => !v);
            setTexto('');
            setFolio('');
          }}
        >
          <Glifo nombre={buscando ? 'x' : 'magnifying-glass'} tam={20} />
        </button>
      ) : null}
      {puedeExportarVentas(role) ? (
        <Link href="/reports" className="circ" aria-label="Exportar ventas">
          <Glifo nombre="download-simple" tam={20} />
        </Link>
      ) : null}
    </>
  );

  return (
    <>
      {evento ? (
        <div className="herramientas">{acciones}</div>
      ) : (
        <Cabecera
          titulo={eventId ? 'Ventas del evento' : 'Ventas'}
          sub={
            base !== 'today' && !pedido
              ? `Hoy sin ventas · últimos ${base === '7d' ? 7 : 30} días`
              : `Hoy, ${fechaLarga(new Date()).replace(',', '')}`
          }
          atras={
            eventId ? (
              <Link href={`/events/${eventId}`} className="circ" aria-label="Volver al evento">
                <Glifo nombre="caret-left" peso="bold" />
              </Link>
            ) : undefined
          }
          acciones={
            <>
              {acciones}
              <button
                type="button"
                className="btn lin solo-ancho"
                title="Buscar en todo el panel (Ctrl+K)"
                aria-haspopup="dialog"
                onClick={panel.buscar}
              >
                <Glifo nombre="magnifying-glass" tam={20} />
                <span>Buscar en todo</span>
              </button>
            </>
          }
        />
      )}
      {panel.sinRed}
      {buscando || !evento ? (
        <label className="busca">
          <Glifo nombre="magnifying-glass" tam={20} />
          <span className="vh">Buscar por folio, correo, comprador o evento</span>
          <input
            ref={caja}
            type="search"
            value={texto}
            placeholder="Folio, correo o nombre"
            autoComplete="off"
            onChange={(e) => {
              setTexto(e.target.value);
              setFolio('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && /^[A-Za-z0-9-]{4,}$/.test(texto.trim()) && !filas.length) {
                void abrirFolio();
              }
              if (e.key === 'Escape') {
                setBuscando(false);
                setTexto('');
              }
            }}
          />
        </label>
      ) : null}

      {!eventId ? (
        <>
          <nav className="seg" aria-label="Periodo">
            {PERIODOS.map((p) => (
              <button
                key={p.clave}
                type="button"
                className={p.clave === periodo ? 'on' : undefined}
                aria-pressed={p.clave === periodo}
                onClick={() => cambiarUrl({ periodo: p.clave })}
              >
                {p.texto}
              </button>
            ))}
          </nav>
          {sinBoletos > 0 && estado !== 'PENDING_REFUND' ? (
            <div className="aviso mal" role="status">
              <Glifo nombre="warning-circle" peso="bold" tam={20} />
              <span>
                <b>
                  {sinBoletos === 1
                    ? '1 compra cobrada sin boletos'
                    : `${sinBoletos} compras cobradas sin boletos`}
                </b>
                <span>Alguien pagó y no recibió nada.</span>
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => cambiarUrl({ estado: 'PENDING_REFUND' })}
              >
                Ver
              </button>
            </div>
          ) : null}
          {pendientes.isLoading ? null : (
            <Cifras
              periodo={periodo}
              porReembolsar={pendientes.data?.refundRequests ?? null}
              canal={canal}
              onCanal={setCanal}
            />
          )}
        </>
      ) : null}

      {/* Los filtros y la lista esperan al aviso de arriba: si entraba después, empujaba todo hacia abajo. */}
      {!eventId && pendientes.isLoading ? (
        <div className="card hueso" aria-busy="true" aria-label="Cargando ventas" />
      ) : (
        <>
          {/* Sin nada que filtrar no hay filtros. */}
          {ventas.data && !filas.length && !filtrando ? null : (
            <div className="fil" data-scroll-x>
              <label className="chip">
                <span>Canal: {canal ? channelWord(canal) : 'todos'}</span>
                <Glifo nombre="caret-down" peso="bold" tam={16} />
                <select aria-label="Canal" value={canal} onChange={(e) => setCanal(e.target.value)}>
                  <option value="">Todos los canales</option>
                  {CANALES.map((c) => (
                    <option key={c} value={c}>
                      {channelWord(c)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="chip">
                <span>Estado: {estado ? nombreEstado(estado) : 'todos'}</span>
                <Glifo nombre="caret-down" peso="bold" tam={16} />
                <select
                  aria-label="Estado"
                  value={estado}
                  onChange={(e) => cambiarUrl({ estado: e.target.value || null })}
                >
                  <option value="">Todos los estados</option>
                  {ESTADOS.map((e) => (
                    <option key={e} value={e}>
                      {nombreEstado(e)}
                    </option>
                  ))}
                </select>
              </label>
              {filtrando ? (
                <button type="button" className="btn" onClick={limpiar}>
                  Quitar filtros
                </button>
              ) : null}
            </div>
          )}

          {ventas.isError ? (
            <Estado
              error
              glifo="warning-circle"
              titulo="No pudimos cargar las ventas"
              acciones={
                <>
                  <button type="button" className="btn pri" onClick={() => void ventas.refetch()}>
                    <Glifo nombre="arrow-clockwise" peso="bold" tam={20} />
                    Reintentar
                  </button>
                  <Link href={evento ? `/events/${evento}` : '/dashboard'} className="btn lin">
                    {evento ? 'Volver al resumen' : 'Ir a Hoy'}
                  </Link>
                </>
              }
            >
              Tus ventas están guardadas. Revisa la conexión y vuelve a intentar.
            </Estado>
          ) : !ventas.data ? (
            <div className="esqueleto" aria-busy="true" aria-label="Cargando ventas">
              <div className="card hueso" />
              <div className="card hueso" />
            </div>
          ) : filas.length === 0 ? (
            <Estado
              glifo={filtrando ? 'magnifying-glass' : 'receipt'}
              titulo={
                filtrando
                  ? 'Ninguna venta con ese criterio'
                  : !porPeriodo
                    ? 'Todavía no hay ventas'
                    : periodo === 'today'
                      ? 'Hoy no hay ventas todavía'
                      : `Sin ventas en ${PERIODOS.find((p) => p.clave === periodo)!.texto}`
              }
              acciones={
                filtrando ? (
                  <>
                    {/^[A-Za-z0-9-]{4,}$/.test(texto.trim()) ? (
                      <button type="button" className="btn pri" onClick={() => void abrirFolio()}>
                        Abrir el folio {texto.trim()}
                      </button>
                    ) : null}
                    <button type="button" className="btn lin" onClick={limpiar}>
                      Quitar filtros
                    </button>
                  </>
                ) : porPeriodo && periodo !== '90d' ? (
                  <button
                    type="button"
                    className="btn lin"
                    onClick={() => cambiarUrl({ periodo: SIGUIENTE[periodo] })}
                  >
                    Ver {PERIODOS.find((p) => p.clave === SIGUIENTE[periodo])?.texto}
                  </button>
                ) : undefined
              }
            >
              {folio || (filtrando ? 'Prueba con el folio completo o quita algún filtro.' : null)}
            </Estado>
          ) : (
            <section className="lista tabla" aria-label="Ventas">
              <div className="cols" aria-hidden="true">
                <span>Comprador</span>
                <span>Evento y lugares</span>
                <span>Estado</span>
                <span>Total</span>
              </div>
              <ul>
                {filas.map((f, i) => {
                  const dia = diaDe(f.createdAt);
                  return (
                    <Fragment key={f.id}>
                      {dia && dia !== diaDe(filas[i - 1]?.createdAt ?? null) ? (
                        <li className="dia">
                          {dia === diaDe(new Date().toISOString()) ? 'Hoy' : dia}
                        </li>
                      ) : null}
                      <Renglon f={f} lugares={lugares.get(f.id)} onAbrir={() => elegir(f.id)} />
                    </Fragment>
                  );
                })}
              </ul>
              <div className="mas-ventas">
                <span className="sub" role="status">
                  {ENTERO.format(filas.length)}
                  {total != null ? ` de ${ENTERO.format(total)}` : ''}
                  {estado ? '' : ' · con pendientes, canceladas y devueltas'}
                </span>
                {ventas.hasNextPage ? (
                  <button
                    type="button"
                    className="btn lin"
                    disabled={ventas.isFetchingNextPage}
                    onClick={() => void ventas.fetchNextPage()}
                  >
                    {ventas.isFetchingNextPage ? 'Cargando…' : 'Ver más ventas'}
                  </button>
                ) : null}
              </div>
            </section>
          )}
        </>
      )}

      {seleccion && token ? (
        <div data-v4-theme={panel.tema === 'oscuro' ? 'dark' : 'light'}>
          <ListaRoot label="Venta">
            <OrdenDetalle
              key={seleccion}
              token={token}
              id={seleccion}
              puedeReembolsar={puedeReembolsar}
              soloLectura={!cancelar}
              hoja
              onCerrar={() => elegir(null)}
              onCambio={alCambiar}
            />
          </ListaRoot>
        </div>
      ) : null}
    </>
  );
}

/** Cuántos boletos y dónde: el listado ya lo manda y el lector de Órdenes no lo usa. */
function leerLugares(cruda: unknown): [string, string][] {
  const data = (cruda as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((o) => {
    const r = (o ?? {}) as { id?: unknown; ticketCount?: unknown; seatSummary?: unknown };
    if (typeof r.id !== 'string' || typeof r.ticketCount !== 'number') return [];
    const n = r.ticketCount;
    // «Fila A» no se parte entre dos renglones.
    const donde =
      typeof r.seatSummary === 'string' ? r.seatSummary.replace(/\bFila /g, 'Fila\u00a0') : '';
    const cuantos = `${n} ${n === 1 ? 'boleto' : 'boletos'}`;
    return [
      [r.id, donde.includes('boleto') ? donde : [cuantos, donde].filter(Boolean).join(' · ')],
    ];
  });
}

function Renglon({
  f,
  lugares,
  onAbrir,
}: {
  f: Fila;
  lugares: string | undefined;
  onAbrir: () => void;
}) {
  const meta = f.devolucion ? { ...DEVUELTA, corta: 'Devuelta' } : orderStatusMeta(f.status);
  const tono = PILL[tonoV4(meta.tone)];
  const espera = f.devolucion ? '' : llevaPendiente(f.status, f.createdAt, Date.now());
  const palabra = [('corta' in meta && meta.corta) || meta.label, espera].filter(Boolean).join(' ');
  const mostrador = sinComprador(f) && Boolean(f.eventTitle);
  const nombre = mostrador
    ? `${channelWord(f.channel)} · ${f.publicId.split('-').at(-1)}`
    : nombreDe(f);
  // El título completo se lee al abrir la venta; en la lista basta el nombre, sin la gira.
  const evento = f.eventTitle ? partirNombre(f.eventTitle).nombre : '';
  // El día ya va en el encabezado del grupo.
  const hora = f.createdAt ? horaCorta(f.createdAt) : '';
  const total = f.currency === 'MXN' ? dinero(f.total) : `${dinero(f.total)} ${f.currency}`;
  // Solo lo cobrado va en tinta: lo devuelto o cancelado, tachado; lo pendiente, en gris.
  const estado = f.status.toUpperCase();
  const importe =
    f.devolucion || /^(REFUNDED|CANCELLED|EXPIRED|FAILED)$/.test(estado)
      ? 'fuera'
      : estado === 'PENDING'
        ? 'espera'
        : undefined;
  return (
    <li>
      <button type="button" className="fila" onClick={onAbrir}>
        <span className="av" aria-hidden="true">
          {mostrador ? <Glifo nombre="ticket" tam={20} /> : inicialesDe(nombre) || '—'}
        </span>
        <span className="tx">
          <b className="tt">{nombre}</b>
          <span className="linea">
            <span className="folio">{f.publicId} · </span>
            {channelWord(f.channel)} · {hora}
          </span>
          <span className="corto">{evento}</span>
          <span className="corto">
            {[lugares?.split(' · ')[0], channelWord(f.channel), hora].filter(Boolean).join(' · ')}
          </span>
          <span className="lugm">{[lugares, evento].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="lug">
          {evento ? <b>{evento}</b> : null}
          {lugares ? <small>{lugares}</small> : null}
        </span>
        <span className="q">
          <b className={importe}>{total}</b>
          <span className={tono === 'ok' ? 'pill ok normal' : tono ? `pill ${tono}` : 'pill'}>
            {palabra}
          </span>
        </span>
      </button>
    </li>
  );
}

/** Lo cobrado en el periodo y por dónde entró: las mismas cifras del Tablero. */
function Cifras({
  periodo,
  porReembolsar,
  canal,
  onCanal,
}: {
  periodo: DashboardRangeKey;
  porReembolsar: number | null;
  canal: string;
  onCanal: (c: string) => void;
}) {
  const rango = useMemo(() => buildDashboardRange(periodo), [periodo]);
  const datos = useDashboardData(rango, 'revenue', { tendencias: false });
  const k = datos.executive.data?.kpis;
  const canales = channelRows(datos.executive.data?.revenueByChannel).filter((c) => c.revenue > 0);
  // Los canales chicos se suman en uno; «Otros» los abre.
  const [todos, setTodos] = useState(false);
  const resto =
    canales.length > CANALES_VISIBLES + 1 && !todos ? canales.slice(CANALES_VISIBLES) : [];
  const sumaCanales = canales.reduce((s, c) => s + c.revenue, 0) || 1;
  const visibles = canales.filter((c) => !resto.includes(c) || c.key.toUpperCase() === canal);
  const titulo =
    periodo === 'today'
      ? 'Cobrado hoy'
      : `Cobrado · ${PERIODOS.find((p) => p.clave === periodo)!.texto}`;
  if (datos.executive.isPending && !k) {
    return (
      <div key="hueso" className="vg" aria-busy="true" aria-label="Cargando las cifras">
        <div className="card hueso" />
        <div className="card hueso can" />
      </div>
    );
  }
  // Sin una sola venta la lista de abajo ya lo dice: aquí solo queda lo que sí espera algo.
  if (k && k.ordersCompleted.value === 0 && k.grossRevenue.value <= 0) {
    if (!porReembolsar) return null;
    return (
      <Link key="reembolsos" href="/orders/refunds" className="card porreem">
        <b>
          {porReembolsar === 1
            ? '1 reembolso por revisar'
            : `${ENTERO.format(porReembolsar)} reembolsos por revisar`}
        </b>
        <Glifo nombre="caret-right" peso="bold" tam={16} />
      </Link>
    );
  }
  return (
    <div key="cifras" className="vg">
      <section className="card tot" data-sobre-mod="" aria-label={titulo}>
        <p className="fig grande">
          <span>{titulo}</span>
          <b>{k ? dinero(k.grossRevenue.value) : '—'}</b>
        </p>
        <div className="tres">
          <p className="fig">
            <span>Ventas</span>
            <b>{k ? ENTERO.format(k.ordersCompleted.value) : '—'}</b>
          </p>
          <p className="fig">
            <span>Boletos</span>
            <b>{k ? ENTERO.format(k.ticketsSold.value) : '—'}</b>
          </p>
          <Link href="/orders/refunds" className="fig">
            <span>
              Por reembolsar
              <Glifo nombre="caret-right" peso="bold" tam={16} />
            </span>
            <b>{porReembolsar != null ? ENTERO.format(porReembolsar) : '—'}</b>
          </Link>
        </div>
      </section>
      <section className="card can" aria-label="Por canal">
        <h2>Por canal</h2>
        {canales.length === 0 ? (
          <p className="sub">Sin ventas en el periodo.</p>
        ) : (
          <div className="figs">
            {visibles.map((c) => {
              const clave = c.key.toUpperCase();
              const puesto = canal === clave;
              return (
                <button
                  type="button"
                  className="fig"
                  key={c.key}
                  aria-pressed={puesto}
                  onClick={() => onCanal(puesto ? '' : clave)}
                >
                  <span>
                    {c.label}
                    <Glifo nombre={puesto ? 'x' : 'caret-right'} peso="bold" tam={16} />
                  </span>
                  <b>{dinero(c.revenue)}</b>
                  <i
                    className="parte"
                    aria-hidden="true"
                    style={{ '--parte': `${(100 * c.revenue) / sumaCanales}%` } as CSSProperties}
                  />
                </button>
              );
            })}
            {resto.length ? (
              <button type="button" className="fig" onClick={() => setTodos(true)}>
                <span>
                  Otros canales
                  <Glifo nombre="caret-down" peso="bold" tam={16} />
                </span>
                <b>{dinero(resto.reduce((s, c) => s + c.revenue, 0))}</b>
              </button>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
