'use client';

/**
 * Órdenes — la herramienta de soporte (sistema V4).
 *
 * Búsqueda, canal y estado se resuelven en el servidor (`GET /admin/orders` acepta search/status/channel/cursor), así el
 * filtro recorre todo el histórico y «Ver más órdenes» trae la página siguiente por cursor. El folio exacto además puede
 * abrirse directo (`GET /admin/orders/:id` acepta `publicId`). La orden elegida vive en la dirección (`?orden=<id>`): se
 * puede compartir, recargar y volver. Los contadores salen del servidor (`/metrics/today`, `/admin/reports/sales-daily`).
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { V4Button, V4Count, V4Icon } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability, ordersReadOnly } from '@/lib/permissions';
import { useSession } from '../events/_shared/api-state';
import { buildDashboardRange } from '../dashboard/range';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { ListaCabecera } from '../_listas/ListaCabecera';
import { EsperaInicial } from '../_listas/EsperaInicial';
import {
  ListaError,
  ListaSinAcceso,
  ListaSinOrganizacion,
  ListaSinSesion,
} from '../_listas/ListaEstados';
import { ListaRoot } from '../_listas/ListaRoot';
import { centavos } from '../_listas/dinero';
import { rec } from '../_listas/leer';
import { leerVentaPorDia, ventaDeVentana } from '../_listas/serie';
import { useArteEventos } from '../_listas/useArteEventos';
import { useMedia } from '../_listas/useMedia';
import { channelWord, readSalesTotals } from './_bt/read';
import { orderStatusMeta } from './_ui/orderModel';
import { OrdenDetalle } from './_v4/OrdenDetalle';
import { OrdenesLista, type Filtros } from './_v4/OrdenesLista';
import { AvisoSinBoletos, ResumenOrdenes, type CifraVenta } from './_v4/Resumen';
import {
  leerPagina,
  leerPendientes,
  ordenar,
  pendientesDeListas,
  siguienteOrden,
  type Clave,
  type Fila,
  type Pendientes,
  type Sentido,
} from './_v4/ordenes';
import s from './_v4/ordenes.module.scss';

const FOLIO_RE = /^[A-Za-z0-9-]{4,}$/;

/** Quienes leen el corte de venta (`GET /admin/reports/sales`): los mismos que ven la venta en Reportes. */
const SALES_ROLES = new Set(['PROMOTER', 'ADMIN', 'SUPER_ADMIN']);

const PAGINA = 50;
/** De 12 en 12: la primera pantalla enseña lo que se alcanza a leer, aun en un monitor 2K; el resto está a un toque. */
const DE_A = 12;

const STATUS_VALUES = [
  'COMPLETED',
  'PENDING',
  'PENDING_REFUND',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CANCELLED',
  'FAILED',
] as const;

const CHANNEL_VALUES = [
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

const OPCIONES_CANAL = [
  { value: 'ALL', label: 'Todos los canales' },
  ...CHANNEL_VALUES.map((c) => ({ value: c, label: channelWord(c) })),
];
const OPCIONES_ESTADO = [
  { value: 'ALL', label: 'Todos los estados' },
  // En el botón del filtro cabe la forma corta; la fila y el detalle dicen la frase completa.
  ...STATUS_VALUES.map((x) => {
    const { corta, label } = orderStatusMeta(x);
    return { value: x, label: corta ?? label };
  }),
];

export default function OrdersPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ListaRoot label="Órdenes">
          <OrdenesBody />
        </ListaRoot>
      </AdminFrame>
    </Suspense>
  );
}

type Resumen = {
  hoy: CifraVenta | null;
  ventas: CifraVenta | null;
  pendientes: Pendientes | null;
  cargando: boolean;
};

/**
 * Cifras del encabezado que vienen del servidor y no de la muestra cargada: hoy (día de México), la venta de 30 días
 * —la misma de Reportes— y lo que de verdad pide acción. Cada una es opcional: sin permiso o sin respuesta no se pinta.
 */
function useResumen(
  token: string | null,
  activo: boolean,
  puedeVentas: boolean,
  nonce: number
): Resumen {
  const [r, setR] = useState<Resumen>({
    hoy: null,
    ventas: null,
    pendientes: null,
    cargando: true,
  });
  useEffect(() => {
    if (!token || !activo) return;
    let vivo = true;
    const pedir = (ruta: string) => adminApi<unknown>(ruta, token, { silent: true });
    void (async () => {
      const [hoyRes, ventasRes] = await Promise.allSettled([
        pedir('/metrics/today'),
        puedeVentas
          ? pedir('/admin/reports/sales-daily?days=30')
          : Promise.reject(new Error('sin permiso')),
      ]);
      const tablero = hoyRes.status === 'fulfilled' ? rec(hoyRes.value) : null;
      const hoy: CifraVenta | null = tablero
        ? {
            centavos: centavos(rec(tablero.today).amount),
            ordenes: Number(rec(tablero.today).orders ?? 0) || 0,
          }
        : null;

      let pendientes = tablero ? leerPendientes(tablero.pending) : null;
      if (!pendientes) {
        pendientes = await pedir('/metrics/pending')
          .then(leerPendientes)
          .catch(() => null);
      }
      if (!pendientes) {
        // Sin contadores del servidor: se cuenta con las listas de órdenes en estado de acción.
        const contar = (estado: string) =>
          pedir(`/admin/orders?status=${estado}&limit=${PAGINA}`)
            .then((p) => leerPagina(p).filas.length)
            .catch(() => null);
        const [sinBoletos, fallidas] = await Promise.all([
          contar('PENDING_REFUND'),
          contar('FAILED'),
        ]);
        pendientes =
          sinBoletos == null && fallidas == null
            ? null
            : pendientesDeListas(sinBoletos ?? 0, fallidas ?? 0);
      }

      let ventas: CifraVenta | null = null;
      if (puedeVentas) {
        const diaria = ventasRes.status === 'fulfilled' ? leerVentaPorDia(ventasRes.value) : null;
        if (diaria) {
          ventas = ventaDeVentana(diaria, null);
        } else {
          const rango = buildDashboardRange('30d');
          const total = await pedir(
            `/admin/reports/sales?from=${encodeURIComponent(rango.from)}&to=${encodeURIComponent(rango.to)}`
          )
            .then(readSalesTotals)
            .catch(() => null);
          if (total) {
            ventas = ventaDeVentana(null, [
              { total: Math.round(total.total * 100), orders: total.orders },
            ]);
          }
        }
      }
      if (vivo) setR({ hoy, ventas, pendientes, cargando: false });
    })();
    return () => {
      vivo = false;
    };
  }, [token, activo, puedeVentas, nonce]);
  return r;
}

function OrdenesBody() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const token = session.token;
  const puedeVer = hasCapability(session.role, 'orders.view');
  const soloLectura = ordersReadOnly(session.role);
  const puedeReembolsar = hasCapability(session.role, 'orders.refund') && !soloLectura;
  const puedeVentas = SALES_ROLES.has(session.role ?? '');
  // Abierta desde un evento («Órdenes» en su menú): solo las de ese evento.
  const eventId = params.get('evento');
  const seleccion = params.get('orden');
  // Con espacio (1536 px o más: la lista conserva el comprador en un renglón), el detalle va al lado; si no, sube como hoja.
  const ancho = useMedia('(min-width: 1536px)');

  const [filas, setFilas] = useState<Fila[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  // Hasta que lleguen la lista y el resumen la primera vez: ver EsperaInicial.
  const [inicial, setInicial] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [nonceResumen, setNonceResumen] = useState(0);
  // `?estado=` abre la lista ya filtrada (la campana de «Cobrado sin boleto»).
  const [filtros, setFiltros] = useState<Filtros>(() => ({
    q: '',
    channel: 'ALL',
    status: STATUS_VALUES.find((v) => v === params.get('estado')) ?? 'ALL',
  }));
  const [consulta, setConsulta] = useState('');
  // Y la sigue si la campana se toca estando ya en Órdenes.
  const estadoUrl = params.get('estado');
  useEffect(() => {
    const status = STATUS_VALUES.find((v) => v === estadoUrl);
    if (status) setFiltros((f) => (f.status === status ? f : { ...f, status }));
  }, [estadoUrl]);
  const [visibles, setVisibles] = useState(DE_A);
  const [orden, setOrden] = useState<{ clave: Clave; sentido: Sentido } | null>(null);
  const [folio, setFolio] = useState<{ ocupado: boolean; mensaje: string | null }>({
    ocupado: false,
    mensaje: null,
  });
  const abrirPrimera = useRef(false);

  const activo = !!token && puedeVer;
  const resumen = useResumen(token, activo, puedeVentas, nonceResumen);
  const arte = useArteEventos(token, activo);

  useEffect(() => {
    if (!cargando && !(resumen.cargando && activo)) setInicial(false);
  }, [cargando, resumen.cargando, activo]);

  // La búsqueda espera a que se deje de escribir: una petición por intención, no por tecla.
  useEffect(() => {
    const id = window.setTimeout(() => setConsulta(filtros.q.trim()), 300);
    return () => window.clearTimeout(id);
  }, [filtros.q]);

  const ruta = useCallback(
    (despues: string | null) => {
      const p = new URLSearchParams({ limit: String(PAGINA) });
      if (eventId) p.set('eventId', eventId);
      if (consulta.length >= 2) p.set('search', consulta);
      if (filtros.status !== 'ALL') p.set('status', filtros.status);
      if (filtros.channel !== 'ALL') p.set('channel', filtros.channel);
      if (despues) p.set('cursor', despues);
      return `/admin/orders?${p.toString()}`;
    },
    [eventId, consulta, filtros.status, filtros.channel]
  );

  const seleccionar = useCallback(
    (id: string | null) => {
      const q = new URLSearchParams(window.location.search);
      if (id) q.set('orden', id);
      else q.delete('orden');
      const texto = q.toString();
      router.replace(texto ? `/orders?${texto}` : '/orders', { scroll: false });
    },
    [router]
  );

  useEffect(() => {
    if (!token || !puedeVer) {
      if (session.status !== 'loading') setCargando(false);
      return;
    }
    let vivo = true;
    setError(null);
    setErrorMas(null);
    setCargando(true);
    setVisibles(DE_A);
    adminApi<unknown>(ruta(null), token)
      .then((payload) => {
        if (!vivo) return;
        const pagina = leerPagina(payload);
        setFilas(pagina.filas);
        setTotal(pagina.total);
        setCursor(pagina.hayMas ? pagina.siguiente : null);
        if (abrirPrimera.current) {
          abrirPrimera.current = false;
          if (pagina.filas[0]) seleccionar(pagina.filas[0].id);
        }
      })
      .catch((causa: unknown) => {
        if (vivo) setError(causa);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, puedeVer, session.status, nonce, ruta, seleccionar]);

  const verMas = useCallback(async () => {
    setVisibles((n) => n + DE_A);
    if (!token || !cursor) return;
    // Solo se pide otra página cuando lo cargado ya se mostró completo.
    if (filas.length > visibles + DE_A) return;
    setCargandoMas(true);
    setErrorMas(null);
    try {
      const pagina = leerPagina(await adminApi<unknown>(ruta(cursor), token));
      setFilas((prev) => {
        const vistas = new Set(prev.map((f) => f.id));
        return [...prev, ...pagina.filas.filter((f) => !vistas.has(f.id))];
      });
      setCursor(pagina.hayMas ? pagina.siguiente : null);
    } catch (causa) {
      setErrorMas(
        causa instanceof ApiError ? causa.userMessage : 'No se pudieron cargar más órdenes.'
      );
    } finally {
      setCargandoMas(false);
    }
  }, [token, cursor, filas.length, visibles, ruta]);

  const filtrando =
    filtros.q.trim() !== '' || filtros.channel !== 'ALL' || filtros.status !== 'ALL';

  // Mientras el servidor aún no responde a lo escrito se filtra lo cargado; con la búsqueda del servidor puesta no
  // (ella ignora acentos y mayúsculas y la lista de aquí no).
  const servidorBusca = consulta.length >= 2 && consulta === filtros.q.trim();
  const aguja = servidorBusca ? '' : filtros.q.trim().toLowerCase();
  const filtradas = useMemo(
    () =>
      filas.filter((f) => {
        if (filtros.channel !== 'ALL' && f.channel !== filtros.channel) return false;
        if (filtros.status !== 'ALL' && f.status !== filtros.status) return false;
        if (!aguja) return true;
        return (
          f.publicId.toLowerCase().includes(aguja) ||
          (f.buyerName ?? '').toLowerCase().includes(aguja) ||
          (f.buyerEmail ?? '').toLowerCase().includes(aguja) ||
          f.eventTitle.toLowerCase().includes(aguja)
        );
      }),
    [filas, aguja, filtros.channel, filtros.status]
  );
  const ordenadas = useMemo(
    () => (orden ? ordenar(filtradas, orden.clave, orden.sentido) : filtradas),
    [filtradas, orden]
  );

  const puedeBuscarFolio = FOLIO_RE.test(filtros.q.trim()) && filtradas.length === 0 && !cargando;

  const buscarFolio = async () => {
    const f = filtros.q.trim();
    if (!f || !token) return;
    setFolio({ ocupado: true, mensaje: null });
    try {
      const hallada = await adminApi<{ id: string }>(
        `/admin/orders/${encodeURIComponent(f)}`,
        token
      );
      setFolio({ ocupado: false, mensaje: null });
      seleccionar(hallada.id);
    } catch (e) {
      const mensaje =
        e instanceof ApiError
          ? e.isNotFound
            ? `No existe ninguna orden con folio ${f} en tu organización.`
            : e.userMessage
          : 'No se pudo consultar el folio.';
      setFolio({ ocupado: false, mensaje });
    }
  };

  const cambiarFiltros = (cambio: Partial<Filtros>) => {
    setFiltros((f) => ({ ...f, ...cambio }));
    if ('q' in cambio) setFolio({ ocupado: false, mensaje: null });
  };
  const limpiar = () => {
    setFiltros({ q: '', channel: 'ALL', status: 'ALL' });
    setFolio({ ocupado: false, mensaje: null });
  };

  const irALista = () =>
    document.getElementById('lista-ordenes')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });

  const verSinBoletos = () => {
    abrirPrimera.current = (resumen.pendientes?.paidNotIssued ?? 0) === 1;
    setFiltros({ q: '', channel: 'ALL', status: 'PENDING_REFUND' });
    irALista();
  };

  const accionPendientes = () => {
    const p = resumen.pendientes;
    if (!p) return;
    if (p.paidNotIssued > 0) verSinBoletos();
    else if (p.refundRequests > 0) router.push('/orders/refunds');
    else if (p.stuckPayments > 0) {
      setFiltros({ q: '', channel: 'ALL', status: 'PENDING' });
      irALista();
    }
  };

  const alCambiar = () => {
    setNonce((n) => n + 1);
    setNonceResumen((n) => n + 1);
  };

  if (session.status === 'anonymous') return <ListaSinSesion />;
  if (session.status === 'no-org') return <ListaSinOrganizacion />;
  if (!puedeVer && session.status !== 'loading') {
    return (
      <>
        <ListaCabecera titulo="Órdenes" subtitulo="Tu rol no ve órdenes." />
        <ListaSinAcceso />
      </>
    );
  }

  const activoId = seleccion ?? (ancho ? (ordenadas[0]?.id ?? null) : null);
  const conPanel = ancho && !!activoId && !!token;
  const porReembolsar = resumen.pendientes?.refundRequests ?? null;
  const subtitulo =
    total != null
      ? `${total.toLocaleString('es-MX')} órdenes${filtrando ? ' con este filtro' : ''} · lo más reciente primero`
      : filtrando
        ? 'Resultado de la búsqueda, lo más reciente primero'
        : 'Lo más reciente primero';

  return (
    <>
      <ListaCabecera
        titulo={eventId ? 'Órdenes del evento' : 'Órdenes'}
        subtitulo={subtitulo}
        accion={
          <>
            {eventId ? (
              <V4Button as={Link} href={`/events/${eventId}`} variant="ghost">
                Volver al evento
              </V4Button>
            ) : null}
            <V4Button as={Link} href="/orders/refunds" variant="secondary">
              <V4Icon name="arrow-u-up-left" size={18} />
              Por reembolsar
              {porReembolsar != null && porReembolsar > 0 ? (
                <V4Count>{porReembolsar}</V4Count>
              ) : null}
            </V4Button>
          </>
        }
      />

      <EsperaInicial esperando={inicial}>
        <AvisoSinBoletos
          cantidad={inicial ? 0 : (resumen.pendientes?.paidNotIssued ?? 0)}
          onVer={verSinBoletos}
        />
        <ResumenOrdenes
          hoy={resumen.hoy}
          ventas={resumen.ventas}
          pendientes={resumen.pendientes}
          cargando={inicial || (resumen.cargando && activo)}
          onAccion={accionPendientes}
        />

        {error ? (
          <ListaError error={error} onRetry={() => setNonce((n) => n + 1)} />
        ) : (
          <div className={`${s.cuerpo} ${conPanel ? s.conPanel : ''}`}>
            <div id="lista-ordenes" style={{ scrollMarginTop: 88, minWidth: 0 }}>
              <OrdenesLista
                filas={ordenadas}
                visibles={visibles}
                total={total}
                hayMas={cursor != null}
                cargando={cargando}
                cargandoMas={cargandoMas}
                errorMas={errorMas}
                filtros={filtros}
                onFiltros={cambiarFiltros}
                filtrando={filtrando}
                vacioTotal={filas.length === 0 && !filtrando}
                opcionesCanal={OPCIONES_CANAL}
                opcionesEstado={OPCIONES_ESTADO}
                orden={orden}
                onOrden={(c) => setOrden((o) => siguienteOrden(o, c))}
                activoId={activoId}
                onElegir={seleccionar}
                arte={arte}
                puedeBuscarFolio={puedeBuscarFolio}
                buscandoFolio={folio.ocupado}
                mensajeFolio={folio.mensaje}
                onBuscarFolio={() => void buscarFolio()}
                onVerMas={() => void verMas()}
                onLimpiar={limpiar}
              />
            </div>
            {conPanel && token && activoId ? (
              <aside aria-label="Orden elegida">
                <OrdenDetalle
                  key={activoId}
                  token={token}
                  id={activoId}
                  puedeReembolsar={puedeReembolsar}
                  soloLectura={soloLectura}
                  hoja={false}
                  onCerrar={() => seleccionar(null)}
                  onCambio={alCambiar}
                />
              </aside>
            ) : null}
          </div>
        )}
      </EsperaInicial>

      {!ancho && seleccion && token ? (
        <OrdenDetalle
          key={seleccion}
          token={token}
          id={seleccion}
          puedeReembolsar={puedeReembolsar}
          soloLectura={soloLectura}
          hoja
          onCerrar={() => seleccionar(null)}
          onCambio={alCambiar}
        />
      ) : null}
    </>
  );
}
