'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import { CANALES_VISIBLES } from '../dashboard/format';
import {
  V4Button,
  V4Card,
  V4Icon,
  V4Link,
  V4Meter,
  V4Segmented,
  V4Skeleton,
  V4State,
  V4Status,
} from '@boletera/ui';
import { ApiError, adminApi, adminDownload } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { getEgressOverview, type EgressOverviewVenue } from '@/lib/platform-api';
import { useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { channelLabel } from '../events/_ticket/holds';
import { asRecord, readNumber, readString } from '../events/_ticket/read';
import { buildDashboardRange, type DashboardRangeKey } from '../dashboard/range';
import {
  centavos,
  cuenta,
  pesos,
  pesosDeCentavos,
  porcentaje,
  porcentajesQueSuman,
} from '../_listas/dinero';
import { claveDiaMx, diaMesAnio } from '../_listas/fechas';
import {
  leerVentaPorDia,
  prepararBarras,
  ventaDeVentana,
  type VentaPorDia,
} from '../_listas/serie';
import { ListaCabecera } from '../_listas/ListaCabecera';
import {
  ListaError,
  ListaSinAcceso,
  ListaSinOrganizacion,
  ListaSinSesion,
} from '../_listas/ListaEstados';
import { ListaRoot } from '../_listas/ListaRoot';
import { downloadBlob, toCsv } from './_lib/download';
import { BarrasDia } from './_v4/BarrasDia';
import { COLUMNAS_CORTE, filasDelCorte } from './_v4/corte-csv';
import { leerReparto, type FilaReparto, type Reparto, type VistaReparto } from './_v4/reparto';
import s from './_v4/reportes.module.scss';

const PERIODO = { '7d': '7 días', '30d': '30 días', '90d': '90 días' } as const;
type Periodo = Exclude<DashboardRangeKey, 'today'>;
const DIAS: Record<Periodo, 7 | 30 | 90> = { '7d': 7, '30d': 30, '90d': 90 };

const VISTAS: readonly { value: VistaReparto; label: string; columna: string; varios: string }[] = [
  { value: 'canal', label: 'Canal', columna: 'Canal', varios: 'canales' },
  { value: 'evento', label: 'Evento', columna: 'Evento', varios: 'eventos' },
  { value: 'recinto', label: 'Recinto', columna: 'Recinto', varios: 'recintos' },
  { value: 'pago', label: 'Pago', columna: 'Forma de pago', varios: 'formas de pago' },
];

type FilaCanal = { channel: string; orders: number; total: number };

function contar(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return readNumber(asRecord(value)._all) ?? 0;
}

/** Filas del corte por canal tal como las manda `GET /admin/reports/sales` (totales en centavos enteros). */
function leerCanales(payload: unknown): FilaCanal[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((item) => {
    const fila = asRecord(item);
    const sum = asRecord(fila._sum);
    if (sum.totalAmount == null) return [];
    return [
      {
        channel: readString(fila.channel) ?? '—',
        orders: contar(fila._count),
        total: centavos(sum.totalAmount),
      },
    ];
  });
}

type Totales = { total: number; orders: number };

function sumar(filas: readonly FilaCanal[]): Totales {
  return {
    total: filas.reduce((suma, f) => suma + f.total, 0),
    orders: filas.reduce((suma, f) => suma + f.orders, 0),
  };
}

/** Los mismos días justo antes, completos: igual que «Hoy». Cortado a la hora actual, las dos pantallas no cuadraban. */
function rangoAnterior(rango: { from: string }, dias: number) {
  const inicio = Date.parse(rango.from);
  return {
    from: new Date(inicio - dias * 86_400_000).toISOString(),
    to: new Date(inicio - 1).toISOString(),
  };
}

function fallo(cause: unknown): string {
  if (cause instanceof ApiError) return cause.userMessage;
  return 'No se pudo completar. Revisa la conexión.';
}

/** Minutos con decimales a «6 min 40 s». */
function duracion(minutos: number): string {
  const total = Math.round(minutos * 60);
  const m = Math.floor(total / 60);
  const seg = total % 60;
  if (m === 0) return `${seg} s`;
  return seg === 0 ? `${m} min` : `${m} min ${seg} s`;
}

const ESTADO_SALIDA: Record<
  EgressOverviewVenue['status'],
  { tono: 'ok' | 'warn' | 'bad' | 'muted'; palabra: string }
> = {
  ok: { tono: 'ok', palabra: 'Listo' },
  warn: { tono: 'warn', palabra: 'Revisar' },
  critical: { tono: 'bad', palabra: 'Atender' },
  'no-network': { tono: 'muted', palabra: 'Sin rutas' },
  empty: { tono: 'muted', palabra: 'Sin plano' },
};

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ListaRoot label="Reportes">
          <ReportesBody />
        </ListaRoot>
      </AdminFrame>
    </Suspense>
  );
}

function ReportesBody() {
  const nuevo = usePanelNuevo();
  const session = useSession();
  // `?periodo=7d|30d|90d` lo manda el tablero («Hoy» cuenta como 7 días, el menor que tiene este reporte).
  const desdeUrl = useSearchParams().get('periodo');
  const [periodo, setPeriodo] = useState<Periodo>(
    desdeUrl === '7d' || desdeUrl === 'today' ? '7d' : desdeUrl === '90d' ? '90d' : '30d'
  );
  const [canales, setCanales] = useState<FilaCanal[] | null>(null);
  const [antes, setAntes] = useState<Totales | null>(null);
  const [reparto, setReparto] = useState<Reparto | null>(null);
  const [vista, setVista] = useState<VistaReparto>('canal');
  const [notaVenta, setNotaVenta] = useState<string | null>(null);
  const [diario, setDiario] = useState<VentaPorDia | null>(null);
  const [notaGrafica, setNotaGrafica] = useState<string | null>(null);
  const [todosLosCanales, setTodosLosCanales] = useState(false);
  // En el teléfono se enseñan 4 canales; en escritorio 5. El resto, un toque después.
  const [tope, setTope] = useState(5);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const aplicar = () => setTope(mq.matches ? 4 : 5);
    aplicar();
    mq.addEventListener('change', aplicar);
    return () => mq.removeEventListener('change', aplicar);
  }, []);
  const [recintos, setRecintos] = useState<EgressOverviewVenue[] | null>(null);
  const [notaSalida, setNotaSalida] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [errorCsv, setErrorCsv] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [reintento, setReintento] = useState(0);
  const token = session.token;
  const orgId = session.status === 'ready' ? session.orgId : null;
  const puedeVer = hasCapability(session.role, 'reports.view');
  // El archivo trae el correo de cada comprador: el API solo se lo da a quien administra.
  const puedeExportar = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';
  // La salida de público es del recinto: Finanzas no la ve (el API se la niega).
  const puedeSalida = hasCapability(session.role, 'safety.view');

  useEffect(() => {
    if (!token || !puedeVer) {
      if (session.status !== 'loading') setCargando(false);
      return;
    }
    const bearer = token;
    let vivo = true;
    setError(null);
    async function cargar() {
      let filas: FilaCanal[] | null = null;
      let nota: string | null = null;
      let serie: VentaPorDia | null = null;
      let notaSerie: string | null = null;
      const rango = buildDashboardRange(periodo);
      const previo = rangoAnterior(rango, DIAS[periodo]);
      const [canalesRes, diarioRes, antesRes, repartoRes] = await Promise.allSettled([
        adminApi<unknown>(
          `/admin/reports/sales?from=${encodeURIComponent(rango.from)}&to=${encodeURIComponent(rango.to)}`,
          bearer
        ),
        adminApi<unknown>(`/admin/reports/sales-daily?days=${DIAS[periodo]}`, bearer),
        // Solo el panel nuevo compara; el de hoy no pide de más.
        nuevo
          ? adminApi<unknown>(
              `/admin/reports/sales?from=${encodeURIComponent(previo.from)}&to=${encodeURIComponent(previo.to)}`,
              bearer
            )
          : Promise.resolve(null),
        nuevo
          ? adminApi<unknown>(
              `/admin/reports/sales-breakdown?from=${encodeURIComponent(rango.from)}&to=${encodeURIComponent(rango.to)}`,
              bearer
            )
          : Promise.resolve(null),
      ]);
      if (canalesRes.status === 'fulfilled') filas = leerCanales(canalesRes.value);
      else nota = fallo(canalesRes.reason);
      if (diarioRes.status === 'fulfilled') {
        serie = leerVentaPorDia(diarioRes.value);
        if (!serie)
          notaSerie = 'La gráfica por día llegó incompleta. Vuelve a intentar en un momento.';
      } else {
        notaSerie = fallo(diarioRes.reason);
      }
      if (!vivo) return;
      if (!puedeSalida && canalesRes.status === 'rejected' && diarioRes.status === 'rejected')
        throw canalesRes.reason;
      // La venta se pinta en cuanto llega; la salida de público (cálculo pesado) entra después, sin frenar la pantalla.
      setCanales(filas);
      setAntes(
        nuevo && antesRes.status === 'fulfilled' && Array.isArray(antesRes.value)
          ? sumar(leerCanales(antesRes.value))
          : null
      );
      setReparto(repartoRes.status === 'fulfilled' ? leerReparto(repartoRes.value) : null);
      setNotaVenta(nota);
      setDiario(serie);
      setNotaGrafica(notaSerie);
      setRecintos(null);
      setNotaSalida(null);
      setCargando(false);
      if (!puedeSalida) return;
      try {
        const salida = (await getEgressOverview(bearer)).venues;
        if (vivo) setRecintos(salida);
      } catch (cause) {
        if (!vivo) return;
        if (nota && notaSerie) throw cause;
        setNotaSalida(fallo(cause));
      }
    }
    void cargar()
      .catch((cause: unknown) => {
        if (vivo) setError(cause);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, puedeVer, puedeSalida, session.status, reintento, periodo, nuevo]);

  async function exportar() {
    if (!token || !orgId || exportando) return;
    setExportando(true);
    setErrorCsv(null);
    try {
      // El archivo trae el mismo periodo que la pantalla: sin from/to el API entregaba todo el histórico.
      const rango = buildDashboardRange(periodo);
      await adminDownload(
        `/reports/export/sales/${orgId}?from=${encodeURIComponent(rango.from)}&to=${encodeURIComponent(rango.to)}`,
        token,
        `ventas-${periodo}.csv`
      );
    } catch (cause) {
      setErrorCsv(fallo(cause));
    } finally {
      setExportando(false);
    }
  }

  // Panel nuevo: un canal que no vendió no cuenta entre «Otros», igual que en Hoy y Ventas.
  const filas = useMemo(
    () =>
      [...(canales ?? [])]
        .filter((f) => !nuevo || f.total > 0 || f.orders > 0)
        .sort((a, b) => b.total - a.total),
    [canales, nuevo]
  );
  const totalCanales = filas.reduce((suma, f) => suma + f.total, 0);
  // Panel nuevo: la misma tabla reparte la venta por canal, evento, recinto o forma de pago.
  const vistaActual = VISTAS.find((v) => v.value === (reparto ? vista : 'canal')) ?? VISTAS[0];
  const filasTabla = useMemo<FilaReparto[]>(
    () =>
      reparto && vista !== 'canal'
        ? reparto[vista]
        : filas.map((f) => ({
            clave: f.channel,
            nombre: channelLabel(f.channel),
            orders: f.orders,
            total: f.total,
          })),
    [reparto, vista, filas]
  );
  const totalTabla = filasTabla.reduce((suma, f) => suma + f.total, 0);
  const ordenesTabla = filasTabla.reduce((suma, f) => suma + f.orders, 0);
  const barras = useMemo(
    () => (diario ? prepararBarras(diario, claveDiaMx(new Date()) ?? '') : null),
    [diario]
  );

  if (session.status === 'anonymous' || session.status === 'no-org') {
    return (
      <>
        <ListaCabecera titulo="Reportes" />
        {session.status === 'anonymous' ? <ListaSinSesion /> : <ListaSinOrganizacion />}
      </>
    );
  }
  if (!puedeVer && session.status !== 'loading') {
    return (
      <>
        <ListaCabecera titulo="Reportes" />
        <ListaSinAcceso />
      </>
    );
  }
  if (error) {
    return (
      <>
        <ListaCabecera titulo="Reportes" />
        <ListaError error={error} onRetry={() => setReintento((n) => n + 1)} />
      </>
    );
  }
  if (cargando || !token) return <Esqueleto />;

  // La cifra de arriba sale de la venta por día cuando llega; si no, del corte por canal (mismo total).
  const cifra = ventaDeVentana(diario, canales ? filas : null);
  const venta = cifra?.centavos ?? 0;
  const ordenes = cifra?.ordenes ?? 0;
  const principal = filas[0];
  const hayVenta = venta > 0 || ordenes > 0;
  // Panel nuevo: el mismo corte que Hoy y Ventas, para que «Otros» sume lo mismo en las tres.
  const corte = nuevo ? CANALES_VISIBLES : tope;
  const completa = todosLosCanales || (nuevo && filasTabla.length <= corte + 1);
  const visibles = completa ? filasTabla : filasTabla.slice(0, corte);
  const resto = completa ? [] : filasTabla.slice(corte);
  const restoTotal = resto.reduce((suma, f) => suma + f.total, 0);
  const restoOrdenes = resto.reduce((suma, f) => suma + f.orders, 0);
  const partes = nuevo
    ? porcentajesQueSuman([
        ...visibles.map((f) => f.total),
        ...(resto.length > 0 ? [restoTotal] : []),
      ])
    : [];
  const netoTexto =
    diario && centavos(diario.totals.net) !== venta
      ? `Neto ${pesos(diario.totals.net)} tras comisión y reembolsos`
      : null;
  const rango = diario ? `${diaMesAnio(diario.from)} – ${diaMesAnio(diario.to)}` : null;
  // Panel nuevo: sin un recinto con rutas dibujadas no hay reporte que leer; ese aviso ya está en Recintos.
  const conSalida =
    puedeSalida &&
    (!nuevo || (recintos ?? []).some((v) => v.seatsWithPath > 0 || v.clearanceMinutes != null));
  const etiquetaGrafica = `Venta de los últimos ${PERIODO[periodo]}`;
  // Quien no puede bajar las órdenes (traen correos) descarga el corte que ya está viendo.
  const bajaCorte = nuevo && !puedeExportar && hayVenta;

  function descargarCorte() {
    const cortes = filasDelCorte({
      dias: barras?.barras ?? [],
      secciones: [
        {
          corte: 'Canal',
          filas: filas.map((f) => ({
            nombre: channelLabel(f.channel),
            orders: f.orders,
            total: f.total,
          })),
        },
        ...(reparto
          ? [
              { corte: 'Evento', filas: reparto.evento },
              { corte: 'Recinto', filas: reparto.recinto },
              { corte: 'Forma de pago', filas: reparto.pago },
            ]
          : []),
      ],
    });
    downloadBlob(`reporte-${DIAS[periodo]}-dias.csv`, toCsv(COLUMNAS_CORTE, cortes));
  }

  return (
    <div className={s.pagina}>
      <ListaCabecera
        titulo="Reportes"
        subtitulo={
          nuevo
            ? 'Cuánto se vendió, por dónde y contra el periodo anterior'
            : puedeSalida
              ? 'Corte de venta por canal y salida de público'
              : 'Corte de venta por canal'
        }
        accion={
          orgId && (puedeExportar || bajaCorte) ? (
            <V4Button
              variant="secondary"
              className={s.csv}
              disabled={exportando}
              onClick={() => (puedeExportar ? void exportar() : descargarCorte())}
            >
              <V4Icon name="download-simple" size={18} />
              <span className={s.etiquetaLarga}>
                {exportando
                  ? 'Preparando archivo'
                  : nuevo
                    ? 'Descargar para Excel'
                    : 'Exportar ventas (CSV)'}
              </span>
              <span className={s.etiquetaCorta}>
                {exportando ? 'Preparando' : nuevo ? 'Excel' : 'CSV'}
              </span>
            </V4Button>
          ) : null
        }
      >
        <V4Segmented
          className={s.periodo}
          label="Periodo"
          value={periodo}
          options={[
            { value: '7d', label: nuevo ? '7 días' : '7 d', ariaLabel: '7 días' },
            { value: '30d', label: nuevo ? '30 días' : '30 d', ariaLabel: '30 días' },
            { value: '90d', label: nuevo ? '90 días' : '90 d', ariaLabel: '90 días' },
          ]}
          onChange={(next) => setPeriodo(next as Periodo)}
        />
      </ListaCabecera>
      {errorCsv ? (
        <p className={s.errorLinea} role="alert">
          {errorCsv}
        </p>
      ) : null}

      <div className={s.fila}>
        <V4Card className={s.grande} data-sobre-mod="" aria-labelledby="rp-venta">
          <div className={s.encabezado}>
            <span className={s.etiqueta} id="rp-venta">
              {nuevo ? 'Ventas' : 'Venta'} · {PERIODO[periodo]}
            </span>
            <strong className={s.cifraGrande}>
              {filas.length || diario ? pesosDeCentavos(venta) : '—'}
            </strong>
            {rango ? <span className={s.rango}>{rango} · cada barra es un día</span> : null}
            {netoTexto ? <span className={s.neto}>{netoTexto}</span> : null}
            {antes ? (
              <Cambio
                ahora={venta}
                antes={antes.total}
                dias={PERIODO[periodo]}
                escribir={pesosDeCentavos}
              />
            ) : null}
          </div>
          {barras && hayVenta ? (
            <div className={s.grafica}>
              <BarrasDia datos={barras} etiqueta={etiquetaGrafica} total={pesosDeCentavos(venta)} />
            </div>
          ) : null}
          {barras && !hayVenta ? (
            <div className={s.vacio}>
              <V4State icon="receipt" title={`Sin órdenes cobradas en ${PERIODO[periodo]}`}>
                Cuando haya ventas, aquí verás cuánto se vendió cada día.
              </V4State>
            </div>
          ) : null}
          {!barras && notaGrafica ? (
            <div className={s.vacio}>
              <V4State
                kind="error"
                icon="warning"
                title="No pudimos dibujar la venta por día"
                action={
                  <V4Button variant="secondary" onClick={() => setReintento((n) => n + 1)}>
                    Reintentar
                  </V4Button>
                }
              >
                {notaGrafica} El corte por canal de abajo sigue siendo válido.
              </V4State>
            </div>
          ) : null}
        </V4Card>

        <div className={s.pila}>
          <V4Card className={s.cifra}>
            <span className={s.etiqueta}>{nuevo ? 'Número de ventas' : 'Órdenes'}</span>
            <strong className={s.cifraMedia}>{cuenta(ordenes)}</strong>
            <span className={s.pie}>
              {ordenes > 0
                ? `en ${PERIODO[periodo]}`
                : `Sin ${nuevo ? 'ventas' : 'órdenes'} todavía`}
            </span>
            {antes && (!nuevo || antes.orders > 0) ? (
              <Cambio
                ahora={ordenes}
                antes={antes.orders}
                dias={PERIODO[periodo]}
                escribir={cuenta}
              />
            ) : null}
            {hasCapability(session.role, 'orders.view') ? (
              <V4Link as={Link} href="/orders" className={s.ir}>
                {nuevo ? 'Ver ventas' : 'Ver órdenes'}
              </V4Link>
            ) : null}
          </V4Card>
          {nuevo ? (
            <V4Card className={s.cifra}>
              <span className={s.etiqueta}>Promedio por venta</span>
              <strong className={s.cifraMedia}>
                {ordenes > 0 ? pesosDeCentavos(Math.round(venta / ordenes)) : '—'}
              </strong>
              <span className={s.pie}>lo cobrado entre el número de ventas</span>
              {antes && antes.orders > 0 && ordenes > 0 ? (
                <Cambio
                  ahora={venta / ordenes}
                  antes={antes.total / antes.orders}
                  escribir={(v) => pesosDeCentavos(Math.round(v))}
                  dias={PERIODO[periodo]}
                />
              ) : null}
              {principal && totalCanales > 0 ? (
                <div className={s.masVendio}>
                  <span>
                    {channelLabel(principal.channel)}, el canal que más vendió
                    <b>{porcentaje(principal.total, totalCanales)}</b>
                  </span>
                  <V4Meter
                    value={(principal.total / totalCanales) * 100}
                    label={`${channelLabel(principal.channel)}: ${porcentaje(principal.total, totalCanales)} de la venta`}
                  />
                </div>
              ) : null}
            </V4Card>
          ) : (
            <V4Card className={s.cifra}>
              <span className={s.etiqueta}>Canal principal</span>
              <strong className={s.cifraMedia}>
                {principal ? channelLabel(principal.channel) : '—'}
              </strong>
              <span className={s.pie}>
                {principal && totalCanales > 0
                  ? `${porcentaje(principal.total, totalCanales)} de la venta · ${pesosDeCentavos(principal.total)}`
                  : 'Sin ventas todavía'}
              </span>
              {principal && totalCanales > 0 ? (
                <V4Meter
                  value={(principal.total / totalCanales) * 100}
                  label={`${channelLabel(principal.channel)}: ${porcentaje(principal.total, totalCanales)} de la venta`}
                />
              ) : null}
              {hasCapability(session.role, 'marketing.manage') ? (
                <V4Link as={Link} href="/channels" className={s.ir}>
                  Ver canales
                </V4Link>
              ) : null}
            </V4Card>
          )}
        </div>
      </div>

      <div className={conSalida ? s.abajo : undefined}>
        <V4Card className={s.tarjeta} aria-labelledby="rp-canales">
          <header className={`${s.tarjetaCabeza} ${s.cabezaCompacta}`}>
            <h2 className={s.tarjetaTitulo} id="rp-canales">
              {reparto
                ? `Ventas por ${vistaActual.columna.toLowerCase()}`
                : 'Corte de venta por canal'}
            </h2>
            {reparto ? (
              <V4Segmented
                className={s.reparto}
                label="Repartir la venta por"
                value={vista}
                options={VISTAS.map((v) => ({
                  value: v.value,
                  label: v.label,
                  ariaLabel: v.columna,
                }))}
                onChange={(v) => {
                  setVista(v);
                  setTodosLosCanales(false);
                }}
              />
            ) : null}
            {notaVenta ? <p className={s.nota}>{notaVenta}</p> : null}
          </header>
          {canales && filasTabla.length === 0 ? (
            <p className={s.vacioTexto}>
              No hubo órdenes cobradas en los últimos {PERIODO[periodo]}.
            </p>
          ) : null}
          {filasTabla.length > 0 ? (
            <div
              className={reparto ? `${s.tabla} ${s.conReparto}` : s.tabla}
              role="table"
              aria-label={`Venta por ${vistaActual.columna.toLowerCase()}`}
            >
              <div className={`${s.fila4} ${s.encabezadoTabla}`} role="row">
                <span role="columnheader">{vistaActual.columna}</span>
                <span role="columnheader">Participación</span>
                <span role="columnheader" className={s.der}>
                  {nuevo ? 'Ventas' : 'Órdenes'}
                </span>
                <span role="columnheader" className={s.der}>
                  Total
                </span>
              </div>
              {visibles.map((f, i) => (
                <FilaTabla
                  parteTexto={partes[i]}
                  key={f.clave}
                  nombre={
                    f.href ? (
                      <Link href={f.href} className={s.eventoFila}>
                        <b>{f.nombre}</b>
                        {f.detalle ? <small>{f.detalle}</small> : null}
                      </Link>
                    ) : (
                      f.nombre
                    )
                  }
                  dorado={f.clave === 'TAQUILLA'}
                  total={f.total}
                  ordenes={f.orders}
                  base={totalTabla}
                />
              ))}
              {resto.length > 0 ? (
                <FilaTabla
                  parteTexto={partes[visibles.length]}
                  nombre={
                    <button
                      type="button"
                      className={s.mas}
                      onClick={() => setTodosLosCanales(true)}
                    >
                      {nuevo && vistaActual.value === 'canal' ? (
                        'Otros canales'
                      ) : (
                        <>
                          Otros {resto.length}{' '}
                          {resto.length === 1
                            ? vistaActual.columna.toLowerCase()
                            : vistaActual.varios}
                        </>
                      )}
                      <V4Icon name="caret-right" size={14} />
                    </button>
                  }
                  total={restoTotal}
                  ordenes={restoOrdenes}
                  base={totalTabla}
                />
              ) : null}
              <FilaTabla
                nombre="Total"
                total={totalTabla}
                ordenes={ordenesTabla}
                base={totalTabla}
                esTotal
              />
            </div>
          ) : null}
        </V4Card>

        {conSalida ? (
          <V4Card className={s.tarjeta} aria-labelledby="rp-salida">
            <header className={s.tarjetaCabeza}>
              <h2 className={s.tarjetaTitulo} id="rp-salida">
                Salida de público por recinto
              </h2>
              <V4Link as={Link} href="/reports/egress" className={s.verMas}>
                Ver detalle
              </V4Link>
            </header>
            {notaSalida ? <p className={s.nota}>{notaSalida}</p> : null}
            {!recintos && !notaSalida ? (
              <div
                className={s.cargandoSalida}
                role="status"
                aria-label="Calculando salida de público"
              >
                <V4Skeleton height={64} radius={14} />
                <V4Skeleton height={64} radius={14} />
              </div>
            ) : null}
            {recintos && recintos.length === 0 ? (
              <p className={s.vacioTexto}>
                Ningún recinto tiene plano con rutas de salida todavía.
              </p>
            ) : null}
            <SalidaDePublico recintos={recintos ?? []} />
          </V4Card>
        ) : null}
      </div>
    </div>
  );
}

/** «▲ 12 % contra los 7 días anteriores». Sin venta antes no hay porcentaje que dar. */
function Cambio({
  ahora,
  antes,
  dias,
  escribir,
}: {
  ahora: number;
  antes: number;
  dias: string;
  escribir: (v: number) => string;
}) {
  if (antes <= 0) {
    return ahora > 0 ? (
      <span className={s.cambio}>Sin ventas en los {dias} anteriores para comparar</span>
    ) : null;
  }
  const parte = Math.round(((ahora - antes) / antes) * 100);
  // De casi nada a mucho, «2,133,894 %» no dice nada: se escribe cuánto había antes.
  if (parte > 999) {
    return (
      <span className={s.cambio}>
        En los {dias} anteriores: <b>{escribir(antes)}</b>
      </span>
    );
  }
  const sentido = parte > 0 ? 'sube' : parte < 0 ? 'baja' : 'igual';
  return (
    <span className={s.cambio} data-sentido={sentido}>
      <b>
        {parte === 0 ? (
          'Igual'
        ) : (
          <>
            <span aria-hidden="true">{parte > 0 ? '▲' : '▼'}</span>{' '}
            <span className={s.soloLector}>{parte > 0 ? 'Sube' : 'Baja'}</span>
            {Math.abs(parte).toLocaleString('es-MX')} %
          </>
        )}
      </b>{' '}
      contra los {dias} anteriores
    </span>
  );
}

function FilaTabla({
  nombre,
  total,
  ordenes,
  base,
  esTotal,
  dorado,
  parteTexto = porcentaje(total, base),
}: {
  nombre: React.ReactNode;
  total: number;
  ordenes: number;
  base: number;
  esTotal?: boolean;
  /** Taquilla lleva la tinta champaña, la misma de su etiqueta en Órdenes. */
  dorado?: boolean;
  /** Participación ya repartida para que la columna sume 100. */
  parteTexto?: string;
}) {
  const parte = base > 0 ? (total / base) * 100 : 0;
  return (
    <div className={`${s.fila4} ${esTotal ? s.totalFila : ''}`} role="row">
      <span role="cell" className={s.canal}>
        {esTotal ? <b>{nombre}</b> : nombre}
      </span>
      <span role="cell" className={s.participacion}>
        {esTotal ? null : (
          <V4Meter
            value={Math.max(parte, total > 0 ? 1 : 0)}
            tone={dorado ? 'gold' : 'ink'}
            label={`${parteTexto} de la venta`}
          />
        )}
        <span className={s.porcentaje}>{esTotal ? '100%' : parteTexto}</span>
      </span>
      <span role="cell" className={`${s.der} ${s.ordenesCol}`}>
        {cuenta(ordenes)}
      </span>
      <span role="cell" className={`${s.der} ${s.totalCol}`}>
        {pesosDeCentavos(total)}
      </span>
    </div>
  );
}

function SalidaDePublico({ recintos }: { recintos: EgressOverviewVenue[] }) {
  // Los recintos sin pasillos dibujados no tienen nada que calcular: van juntos en un solo aviso.
  const sinRutas = recintos.filter((v) => v.seatsWithPath === 0 && v.clearanceMinutes == null);
  const conRutas = recintos.filter((v) => !(v.seatsWithPath === 0 && v.clearanceMinutes == null));
  return (
    <>
      {sinRutas.length > 0 ? (
        <p className={s.sinRutas}>
          <span>
            {sinRutas.length === 1
              ? '1 recinto aún sin pasillos y escaleras en su plano.'
              : `${sinRutas.length} recintos aún sin pasillos y escaleras en su plano.`}
          </span>
          <V4Link as={Link} href="/venues" className={s.verMas}>
            Ver recintos
          </V4Link>
        </p>
      ) : null}
      {conRutas.length > 0 ? (
        <ul className={s.salidas}>
          {conRutas.map((v) => {
            const estado = ESTADO_SALIDA[v.status] ?? ESTADO_SALIDA.empty;
            const conRuta = v.seatsWithPath;
            const total = v.seatsWithPath + v.seatsWithoutPath;
            const cobertura = total > 0 ? (conRuta / total) * 100 : 0;
            return (
              <li key={v.venueId} className={s.salida}>
                <div className={s.salidaNombre}>
                  <b>{v.venueName}</b>
                  <span>
                    {cuenta(v.sections)} {v.sections === 1 ? 'sección' : 'secciones'} ·{' '}
                    {cuenta(conRuta)} de {cuenta(total)} butacas con ruta
                  </span>
                  {v.status !== 'ok' && v.statusReason ? (
                    <span className={s.razon}>{v.statusReason}</span>
                  ) : null}
                  <V4Meter
                    value={cobertura}
                    color={
                      v.status === 'ok'
                        ? 'var(--v4-ok)'
                        : v.status === 'critical'
                          ? 'var(--v4-bad)'
                          : 'var(--v4-warn)'
                    }
                    label={`${v.venueName}: ${Math.round(cobertura)}% de las butacas con ruta de salida`}
                  />
                </div>
                <div className={s.salidaLado}>
                  <small>Desalojo</small>
                  <b>{v.clearanceMinutes == null ? '—' : duracion(v.clearanceMinutes)}</b>
                  <V4Status tone={estado.tono}>{estado.palabra}</V4Status>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

function Esqueleto() {
  return (
    <div className={s.pagina} role="status" aria-busy="true" aria-label="Cargando reportes">
      <ListaCabecera titulo="Reportes" />
      <div className={s.fila}>
        <V4Card className={s.grande}>
          <div className={s.encabezado}>
            <V4Skeleton width={120} height={14} />
            <V4Skeleton width={260} height={48} radius={10} />
            <V4Skeleton width={200} height={14} />
          </div>
          <div className={s.grafica}>
            <V4Skeleton height={240} radius={14} />
          </div>
        </V4Card>
        <div className={s.pila}>
          <V4Card className={s.cifra}>
            <V4Skeleton width={90} height={14} />
            <V4Skeleton width={120} height={36} radius={10} />
          </V4Card>
          <V4Card className={s.cifra}>
            <V4Skeleton width={110} height={14} />
            <V4Skeleton width={140} height={36} radius={10} />
          </V4Card>
        </div>
      </div>
      <V4Card className={s.tarjeta}>
        <V4Skeleton height={220} radius={14} />
      </V4Card>
    </div>
  );
}
