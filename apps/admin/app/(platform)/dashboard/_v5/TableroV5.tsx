'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  V4Button,
  V4Card,
  V4CardBody,
  V4CardHead,
  V4Count,
  V4Icon,
  V4Link,
  V4Segmented,
  V4Skeleton,
  V4State,
  V4Tag,
} from '@boletera/ui';
import type { MetricsAlert, MetricsAlertSeverity } from '@boletera/shared';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useEvents } from '@/lib/queries/events';
import { useMetricsTimeseries } from '@/lib/queries';
import { useSession as useCuenta } from '@/lib/use-session';
import { useSession } from '../../events/_shared/api-state';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { pesos } from '../../_listas/dinero';
import { IconoModulo } from '../../_v5/IconoModulo';
import { diaDelMes, diasHasta, entero } from '../../_v5/numeros';
import { useAvisos } from '../../events/_ticket/NotificationBell';
import {
  channelRows,
  filterAlerts,
  paceStatus,
  recentOrders,
  seriesDeltaPercent,
  toChartData,
  type ChartDatum,
} from '../_lib/derive';
import { useDashboardData, type DashboardData } from '../_lib/use-dashboard-data';
import {
  alertHref,
  channelLabel,
  describeDelta,
  formatRelative,
  orderStatusLabel,
} from '../format';
import { buildDashboardRange, RANGE_OPTIONS, type DashboardRangeKey } from '../range';
import { eventosPorVenir } from './eventos';
import { GraficaVentas } from './GraficaVentas';
import { HeroEvento } from './HeroEvento';
import s from './tablero.module.scss';

const PERIODOS: readonly { value: DashboardRangeKey; label: string }[] = [
  { value: 'today', label: 'Hoy' },
  { value: '7d', label: '7 d' },
  { value: '30d', label: '30 d' },
  { value: '90d', label: '90 d' },
];

/** 403 = el rol no puede leer esa fuente: se oculta la pieza, no se muestra un error. */
function prohibido(error: unknown): boolean {
  const status = (error as { status?: number | null } | null)?.status;
  return status === 403 || (error instanceof Error && /forbidden/i.test(error.message));
}

function textoFalla(error: unknown): string {
  return error instanceof ApiError ? error.userMessage : 'No se pudo cargar. Intenta de nuevo.';
}

/** A qué pantalla puede entrar cada rol (finanzas ve el tablero pero no eventos ni órdenes). */
function puede(role: string | null | undefined, href: string): boolean {
  if (href.startsWith('/events')) return hasCapability(role, 'events.view');
  if (href.startsWith('/orders')) return hasCapability(role, 'orders.view');
  if (href.startsWith('/reports')) return hasCapability(role, 'reports.view');
  return true;
}

function primerNombre(
  nombre: string | null | undefined,
  correo: string | null | undefined
): string {
  const base = (nombre ?? '').trim() || (correo ?? '').split('@')[0] || '';
  const palabra = base.split(/[\s._-]+/).filter(Boolean)[0] ?? '';
  return palabra ? palabra.charAt(0).toUpperCase() + palabra.slice(1) : '';
}

const FECHA_LARGA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export function TableroV5() {
  const sesion = useSession();
  if (sesion.status === 'loading') {
    return (
      <div className={s.pila} aria-busy="true" aria-label="Cargando el tablero">
        <V4Skeleton height={44} width={280} radius={12} />
        <div className={s.heroCarga}>
          <V4Skeleton height="100%" radius={24} />
        </div>
      </div>
    );
  }
  if (sesion.status === 'anonymous') {
    return (
      <V4State
        title="Necesitas iniciar sesión"
        icon="lock-simple"
        action={
          <V4Button as={Link} href="/login" variant="primary">
            Iniciar sesión
          </V4Button>
        }
      >
        No hay una sesión válida en este navegador, o la que había ya venció.
      </V4State>
    );
  }
  if (sesion.status === 'no-org') {
    return (
      <V4State title="Tu usuario no tiene organización asignada" icon="users">
        Pide a un administrador que te invite a la organización correcta.
      </V4State>
    );
  }
  if (!hasCapability(sesion.role, 'dashboard.view')) {
    return (
      <V4State title="Tu rol no incluye el tablero" icon="lock-simple">
        Abre una de las secciones del menú para empezar.
      </V4State>
    );
  }
  return <Datos token={sesion.token} role={sesion.role} />;
}

function Datos({ token, role }: { token: string | null; role: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const cuenta = useCuenta();
  const delUrl = params.get('periodo');
  const [clave, setClave] = useState<DashboardRangeKey>(
    (RANGE_OPTIONS as readonly string[]).includes(delUrl ?? '')
      ? (delUrl as DashboardRangeKey)
      : 'today'
  );
  const elegir = (next: DashboardRangeKey) => {
    setClave(next);
    router.replace(next === 'today' ? '/dashboard' : `/dashboard?periodo=${next}`, {
      scroll: false,
    });
  };
  const rango = useMemo(() => {
    const base = buildDashboardRange(clave);
    if (clave !== 'today') return base;
    // «Hoy» se compara con las mismas horas de ayer (a las 3 a. m. no se mide contra el día completo de ayer).
    const DIA = 86_400_000;
    return {
      ...base,
      previousFrom: new Date(Date.parse(base.from) - DIA).toISOString(),
      previousTo: new Date(Date.parse(base.to) - DIA).toISOString(),
      comparisonLabel: 'vs. ayer a esta hora',
      comparisonShortLabel: 'Ayer a esta hora',
    };
  }, [clave]);
  const data = useDashboardData(rango, 'revenue', { tendencias: false });
  const eventos = useEvents();
  // Las tarjetas de abajo se muestran todas juntas cuando ya llegaron sus datos (una sola vez): así ninguna cambia
  // de alto en pleno vistazo y la página no salta. Un cambio de periodo después refresca en su lugar.
  const llegando =
    eventos.isLoading ||
    data.executive.isLoading ||
    data.chartQuery.isLoading ||
    data.alerts.isLoading ||
    data.overview.isLoading ||
    data.salesPace.isLoading;
  const [asentado, setAsentado] = useState(false);
  useEffect(() => {
    if (!llegando && !eventos.isPending) setAsentado(true);
  }, [llegando, eventos.isPending]);
  const porVenir = useMemo(() => eventosPorVenir(eventos.data), [eventos.data]);
  const fallas = data.failures.filter((f) => !prohibido(f.error));
  const nombre = primerNombre(cuenta.user?.name, cuenta.user?.email);
  const siguiente = porVenir[0] ?? null;
  const dias = siguiente ? diasHasta(siguiente.startsAt, Date.now()) : null;
  const subtitulo = siguiente
    ? dias != null && dias <= 0
      ? 'hoy hay función'
      : `la siguiente función es ${dias === 1 ? 'mañana' : `en ${dias} días`}`
    : 'no hay eventos por venir';
  const fecha = FECHA_LARGA.format(new Date());

  return (
    <div className={s.pila}>
      <header className={s.cabecera}>
        <div className={s.saludo}>
          <h1 className={s.h1}>{nombre ? `Hola, ${nombre}` : 'Tablero'}</h1>
          <p className={s.subtitulo}>
            {fecha.charAt(0).toUpperCase() + fecha.slice(1)} · {subtitulo}
          </p>
        </div>
        <div className={s.acciones}>
          <V4Segmented label="Periodo" value={clave} options={PERIODOS} onChange={elegir} />
          {hasCapability(role, 'events.manage') ? (
            <V4Button as={Link} href="/events/new" variant="primary" rect>
              <V4Icon name="plus" size={18} />
              Crear evento
            </V4Button>
          ) : null}
        </div>
      </header>

      {fallas.length > 0 ? (
        <div className={s.fallas} role="alert">
          <div>
            {fallas.map((f) => (
              <p key={f.source}>
                <b>{f.source}:</b> {textoFalla(f.error)}
              </p>
            ))}
          </div>
          <V4Button size="sm" variant="secondary" onClick={data.refetchAll}>
            Reintentar
          </V4Button>
        </div>
      ) : null}

      {siguiente ? (
        <HeroEvento evento={siguiente} token={token} puedeAbrir={puede(role, '/events')} />
      ) : eventos.isPending ? (
        <div className={s.heroCarga}>
          <V4Skeleton height="100%" radius={24} />
        </div>
      ) : prohibido(eventos.error) ? null : (
        <V4Card>
          <V4CardBody>
            <V4State
              title="No hay eventos por venir"
              icon="calendar-blank"
              action={
                hasCapability(role, 'events.manage') ? (
                  <V4Button as={Link} href="/events/new" variant="primary">
                    Crear evento
                  </V4Button>
                ) : null
              }
            >
              Cuando publiques el próximo, aquí verás su cuenta regresiva y su ocupación por butaca.
            </V4State>
          </V4CardBody>
        </V4Card>
      )}

      {eventos.isPending ? null : !asentado ? (
        <div className={s.cuerpoCarga} aria-hidden="true">
          <V4Skeleton height="100%" radius={24} />
        </div>
      ) : (
        <>
          <div className={s.dosCol}>
            <div className={s.colIzq}>
              <VentasCard data={data} rango={rango} />
              <PorCanal data={data} rango={rango} role={role} />
            </div>
            <div className={s.colDer}>
              <PorAtender data={data} token={token} role={role} />
              <OrdenesVivo data={data} role={role} />
            </div>
          </div>

          {porVenir.length > 0 ? <Proximos eventos={porVenir} data={data} role={role} /> : null}

          <Ritmo data={data} role={role} />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ ventas

const SIN_PUNTOS: readonly never[] = [];

/** Últimos 7 días de venta: respaldo de la tarjeta cuando hoy todavía va en cero. */
function useSemana(rango: ReturnType<typeof buildDashboardRange>) {
  const r7 = useMemo(() => (rango.key === 'today' ? buildDashboardRange('7d') : rango), [rango]);
  const q = useMetricsTimeseries({
    from: r7.from,
    to: r7.to,
    granularity: r7.granularity,
    metric: 'revenue',
  });
  const datos = useMemo(
    () =>
      toChartData(q.data?.series[0]?.points ?? SIN_PUNTOS, r7.granularity, {
        from: r7.from,
        to: r7.to,
      }),
    [q.data?.series, r7]
  );
  return { datos, cargando: q.isPending };
}

function VentasCard({
  data,
  rango,
}: {
  data: DashboardData;
  rango: ReturnType<typeof buildDashboardRange>;
}) {
  const k = data.executive.data?.kpis;
  const cargando = data.executive.isPending && !k;
  const hoy = rango.key === 'today';
  const unidad =
    rango.granularity === 'hour' ? 'hora' : rango.granularity === 'day' ? 'día' : 'semana';
  const vacio = data.chartData.every((d: ChartDatum) => d.value === 0);
  const falla = prohibido(data.executive.error) ? null : data.executive.error;
  const semana = useSemana(rango);

  // Hoy se mide contra las mismas horas de ayer (la serie previa ya viene de esa ventana). Sin base, sin chip.
  const total = k ? k.grossRevenue.value : 0;
  const base = data.comparisonStats.total;
  const delta = hoy
    ? (() => {
        const p = seriesDeltaPercent(data.stats.total, base);
        return p == null ? null : describeDelta(p, base);
      })()
    : k
      ? describeDelta(k.grossRevenue.deltaPercent, k.grossRevenue.previousValue)
      : null;

  // Hoy en cero: la tarjeta se achica y muestra la semana y la última venta en vez de una gráfica vacía.
  const compacta = hoy && vacio && !cargando && !falla && !data.chartQuery.isPending;
  const ultima = compacta
    ? recentOrders(data.overview.data, 30).find((o) => o.status === 'COMPLETED')
    : undefined;
  const semanaVacia = semana.datos.every((d) => d.value === 0);

  return (
    <V4Card className={s.ventas} aria-labelledby="t-ventas">
      <V4CardHead
        id="t-ventas"
        title={hoy ? 'Ventas de hoy' : `Ventas · ${rango.label.toLowerCase()}`}
        action={
          data.generatedAt ? (
            <span className={s.vivoTag}>
              <i aria-hidden="true" />
              {formatRelative(data.generatedAt) || 'En vivo'}
            </span>
          ) : null
        }
      />
      <V4CardBody className={s.ventasCuerpo}>
        {cargando ? (
          <V4Skeleton height={64} width="70%" radius={12} />
        ) : falla ? (
          <p className={s.error}>No se pudo leer el resumen de ventas.</p>
        ) : (
          <div className={s.cifraFila}>
            <p className={s.cifra} aria-label={`Ventas ${k ? pesos(total) : ''}`}>
              {k ? pesos(total) : '—'}
            </p>
            {delta && delta.kind !== 'none' ? (
              <span
                className={
                  delta.kind === 'down'
                    ? total > 0
                      ? `${s.delta} ${s.deltaBaja}`
                      : `${s.delta} ${s.deltaNeutro}`
                    : s.delta
                }
              >
                <V4Icon name={delta.kind === 'down' ? 'trend-down' : 'trend-up'} size={14} />
                {delta.text} {rango.comparisonLabel}
              </span>
            ) : !hoy && delta ? (
              <span className={`${s.delta} ${s.deltaNeutro}`}>{delta.text}</span>
            ) : null}
          </div>
        )}
        {compacta ? (
          <>
            <p className={s.nota}>
              {ultima
                ? `Hoy aún no hay ventas. La última fue ${formatRelative(ultima.createdAt)}: ${pesos(ultima.totalAmount)} en ${ultima.eventTitle}.`
                : 'Hoy aún no hay ventas.'}
            </p>
            <div className={s.semana}>
              <p className={s.semanaTitulo}>Últimos 7 días</p>
              {semana.cargando ? (
                <V4Skeleton height={150} radius={12} />
              ) : semanaVacia ? (
                <p className={s.semanaVacia}>Tampoco hubo ventas en los últimos 7 días.</p>
              ) : (
                <GraficaVentas
                  datos={semana.datos}
                  previo={SIN_PUNTOS}
                  etiquetaActual="Semana"
                  etiquetaPrevio=""
                  unidad="día"
                  compacta
                  descripcion={`Ventas de los últimos 7 días: ${pesos(
                    semana.datos.reduce((t, d) => t + d.value, 0)
                  )}.`}
                />
              )}
            </div>
          </>
        ) : (
          <>
            <p className={s.nota}>
              Venta bruta {hoy ? 'de hoy' : 'del periodo'} · cada barra de abajo es{' '}
              {unidad === 'hora' ? 'una hora' : `un ${unidad}`}
            </p>
            {data.chartQuery.isPending && data.chartData.length === 0 ? (
              <V4Skeleton height={280} radius={14} />
            ) : (
              <div className={vacio ? s.ventasVacia : undefined}>
                {vacio ? (
                  <p className={s.ventasVaciaTexto}>Aún no hay ventas en este periodo.</p>
                ) : null}
                <GraficaVentas
                  datos={data.chartData}
                  previo={data.comparisonData}
                  etiquetaActual={hoy ? 'Hoy' : 'Periodo'}
                  etiquetaPrevio={hoy ? 'Ayer a esta hora' : 'Periodo previo'}
                  unidad={unidad}
                  descripcion={`Ventas acumuladas ${hoy ? 'de hoy' : rango.label.toLowerCase()}: ${pesos(data.stats.total)}${
                    data.stats.peakLabel ? `; mejor ${unidad}: ${data.stats.peakLabel}` : ''
                  }.`}
                />
              </div>
            )}
          </>
        )}
      </V4CardBody>
      <dl className={s.tres}>
        <div>
          <dt>boletos</dt>
          <dd>{k ? entero(k.ticketsSold.value) : '—'}</dd>
        </div>
        <div>
          <dt>órdenes</dt>
          <dd>{k ? entero(k.ordersCompleted.value) : '—'}</dd>
        </div>
        <div>
          <dt>por boleto</dt>
          <dd>{k ? pesos(k.averageTicketPrice.value) : '—'}</dd>
        </div>
      </dl>
    </V4Card>
  );
}

// ------------------------------------------------------------------ por atender

function tileDeAlerta(
  a: MetricsAlert
): 'a_reembolsos' | 'a_sinboletos' | 'a_atorados' | 'a_contracargos' | 'recintos' {
  if (a.domain === 'fraud') return 'a_contracargos';
  if (a.domain === 'inventory') return 'recintos';
  if (a.domain === 'orders') return 'a_sinboletos';
  return 'a_atorados';
}

type GrupoAlerta = {
  clave: string;
  titulo: string;
  detalle: string;
  severidad: MetricsAlertSeverity;
  items: MetricsAlert[];
  /** Una sola alerta: su pantalla. Ritmo de venta bajo: baja a la tarjeta «Ritmo de venta». */
  href: string | null;
};

const ETIQUETA_SEVERIDAD: Record<MetricsAlertSeverity, string> = {
  critical: 'Crítica',
  warning: 'Atención',
  info: 'Aviso',
};

function tituloBase(a: MetricsAlert): string {
  return (a.title.split(' — ')[0] ?? a.title).trim();
}

function nombreDe(a: MetricsAlert): string {
  return a.entityLabel || (a.title.split(' — ')[1] ?? a.title).trim();
}

/** Junta las alertas del mismo tipo: «12 eventos venden lento» en vez de doce filas casi iguales. */
function agruparAlertas(alertas: readonly MetricsAlert[]): GrupoAlerta[] {
  const orden = filterAlerts(alertas, 'all', 500);
  const mapa = new Map<string, MetricsAlert[]>();
  for (const a of orden) {
    const clave = `${a.domain}|${tituloBase(a)}`;
    const lista = mapa.get(clave);
    if (lista) lista.push(a);
    else mapa.set(clave, [a]);
  }
  const grupos: GrupoAlerta[] = [];
  for (const [clave, items] of mapa) {
    const primero = items[0]!;
    const n = items.length;
    const base = tituloBase(primero);
    const nombres = items.map(nombreDe);
    const detalleLista = `${nombres.slice(0, 2).join(', ')}${n > 2 ? ` y ${n - 2} más` : ''}`;
    if (n === 1) {
      grupos.push({
        clave,
        titulo: primero.title,
        detalle: primero.suggestedAction || primero.explanation,
        severidad: primero.severity,
        items,
        href: alertHref(primero.entityType, primero.entityId) ?? null,
      });
      continue;
    }
    const ritmo = /ritmo de venta/i.test(base);
    const titulo = ritmo
      ? `${entero(n)} eventos venden lento`
      : /inventario/i.test(base)
        ? `${entero(n)} zonas con poco inventario`
        : `${entero(n)} · ${base}`;
    grupos.push({
      clave,
      titulo,
      detalle: detalleLista,
      severidad: primero.severity,
      items,
      href: ritmo ? '#ritmo-de-venta' : null,
    });
  }
  return grupos;
}

const PESO_SEVERIDAD: Record<MetricsAlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

function PorAtender({
  data,
  token,
  role,
}: {
  data: DashboardData;
  token: string | null;
  role: string | null;
}) {
  const { alerts: avisos } = useAvisos(token, role);
  const reembolsos = avisos?.find((a) => a.key === 'reembolsos');
  const [abierto, setAbierto] = useState<string | null>(null);
  const carga = data.alerts.data;
  const grupos = useMemo(
    () =>
      agruparAlertas(carga?.alerts ?? []).sort(
        (x, y) =>
          PESO_SEVERIDAD[x.severidad] - PESO_SEVERIDAD[y.severidad] ||
          y.items.length - x.items.length
      ),
    [carga?.alerts]
  );
  const total = grupos.length + (reembolsos ? 1 : 0);
  const oculto = prohibido(data.alerts.error) && !reembolsos;

  if (oculto) return null;
  return (
    <V4Card id="alertas" aria-labelledby="t-atender">
      <V4CardHead
        id="t-atender"
        title="Por atender"
        tag={total > 0 ? <V4Count>{total}</V4Count> : null}
        action={
          puede(role, '/orders') ? (
            <V4Link as={Link} href="/lo-tuyo">
              Mis pendientes
            </V4Link>
          ) : null
        }
      />
      <V4CardBody flush>
        {data.alerts.isPending && !carga ? (
          <div className={s.filaEsqueleto}>
            <V4Skeleton height={44} radius={12} />
          </div>
        ) : total === 0 ? (
          <p className={s.todoBien}>
            <V4Icon name="check-circle" size={20} weight="fill" />
            Todo en orden: nada pide tu decisión.
          </p>
        ) : (
          <ul className={s.atender}>
            {reembolsos ? (
              <li>
                <Link href={reembolsos.href} className={s.filaAtender}>
                  <IconoModulo id="a_reembolsos" size={40} />
                  <span className={s.filaTexto}>
                    <b>{reembolsos.label}</b>
                    <span>Esperan tu decisión</span>
                  </span>
                  <V4Count className={s.cuentaMala}>{reembolsos.count}</V4Count>
                  <V4Icon name="caret-right" size={16} />
                </Link>
              </li>
            ) : null}
            {grupos.map((g) => {
              const varias = g.items.length > 1;
              const interno = g.href?.startsWith('#') ?? false;
              const enlace = g.href && (interno || puede(role, g.href)) ? g.href : null;
              const expandible = varias && !enlace;
              const desplegado = abierto === g.clave;
              const cuerpo = (
                <>
                  <IconoModulo id={tileDeAlerta(g.items[0]!)} size={40} />
                  <span className={s.filaTexto}>
                    <b title={g.titulo}>{g.titulo}</b>
                    <span>{g.detalle}</span>
                  </span>
                  <V4Tag
                    tone={
                      g.severidad === 'critical'
                        ? 'bad'
                        : g.severidad === 'warning'
                          ? 'warn'
                          : 'info'
                    }
                  >
                    {ETIQUETA_SEVERIDAD[g.severidad]}
                  </V4Tag>
                  {enlace || expandible ? (
                    <V4Icon name={expandible ? 'caret-down' : 'caret-right'} size={16} />
                  ) : null}
                </>
              );
              return (
                <li key={g.clave}>
                  {enlace ? (
                    <Link href={enlace} className={s.filaAtender}>
                      {cuerpo}
                    </Link>
                  ) : expandible ? (
                    <button
                      type="button"
                      className={`${s.filaAtender} ${s.filaBoton}`}
                      aria-expanded={desplegado}
                      onClick={() => setAbierto(desplegado ? null : g.clave)}
                    >
                      {cuerpo}
                    </button>
                  ) : (
                    <div className={s.filaAtender}>{cuerpo}</div>
                  )}
                  {expandible && desplegado ? (
                    <ul className={s.subAlertas}>
                      {g.items.map((a) => {
                        const h = alertHref(a.entityType, a.entityId);
                        const fila = (
                          <>
                            <span title={nombreDe(a)}>{nombreDe(a)}</span>
                            <V4Tag
                              tone={
                                a.severity === 'critical'
                                  ? 'bad'
                                  : a.severity === 'warning'
                                    ? 'warn'
                                    : 'info'
                              }
                            >
                              {ETIQUETA_SEVERIDAD[a.severity]}
                            </V4Tag>
                          </>
                        );
                        return (
                          <li key={a.id}>
                            {h && puede(role, h) ? (
                              <Link href={h} className={s.subFila}>
                                {fila}
                              </Link>
                            ) : (
                              <div className={s.subFila}>{fila}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </V4CardBody>
    </V4Card>
  );
}

// ------------------------------------------------------------------ órdenes en vivo

const TONO_ESTADO: Record<string, 'ok' | 'warn' | 'bad' | 'neutral'> = {
  COMPLETED: 'ok',
  PENDING: 'warn',
  FAILED: 'bad',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
  EXPIRED: 'neutral',
};

function OrdenesVivo({ data, role }: { data: DashboardData; role: string | null }) {
  const filas = recentOrders(data.overview.data, 5);
  if (prohibido(data.overview.error)) return null;
  return (
    <V4Card aria-labelledby="t-ordenes">
      <V4CardHead
        id="t-ordenes"
        title="Órdenes en vivo"
        action={
          puede(role, '/orders') ? (
            <V4Link as={Link} href="/orders">
              Ver órdenes
            </V4Link>
          ) : null
        }
      />
      <V4CardBody flush>
        {data.overview.isPending && !data.overview.data ? (
          <div className={s.filaEsqueleto}>
            <V4Skeleton height={48} radius={12} />
          </div>
        ) : filas.length === 0 ? (
          <p className={s.sinDatos}>Todavía no hay órdenes.</p>
        ) : (
          <ul className={s.ordenes}>
            {filas.map((o) => {
              const canal = channelLabel(o.channel);
              const contenido = (
                <>
                  <span className={s.ordenAv} aria-hidden="true">
                    {canal.slice(0, 2).toUpperCase()}
                  </span>
                  <span className={s.ordenTexto}>
                    <b title={o.eventTitle}>{o.eventTitle}</b>
                    <span>
                      <V4Tag tone={TONO_ESTADO[o.status] ?? 'neutral'}>{canal}</V4Tag>
                      <em>
                        {o.status === 'COMPLETED'
                          ? o.publicId
                          : `${o.publicId} · ${orderStatusLabel(o.status)}`}
                      </em>
                    </span>
                  </span>
                  <span className={s.ordenMonto}>
                    <b>{pesos(o.totalAmount)}</b>
                    <span>{formatRelative(o.createdAt)}</span>
                  </span>
                </>
              );
              return (
                <li key={o.publicId}>
                  {puede(role, '/orders') ? (
                    <Link href={`/orders/${o.publicId}`} className={s.filaOrden}>
                      {contenido}
                    </Link>
                  ) : (
                    <div className={s.filaOrden}>{contenido}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </V4CardBody>
    </V4Card>
  );
}

// ------------------------------------------------------------------ próximos eventos

function Proximos({
  eventos,
  data,
  role,
}: {
  eventos: ReturnType<typeof eventosPorVenir>;
  data: DashboardData;
  role: string | null;
}) {
  const ritmo = new Map((data.salesPace.data?.events ?? []).map((e) => [e.eventId, e]));
  const lista = eventos.slice(0, 5);
  return (
    <section className={s.seccion} aria-labelledby="t-proximos">
      <header className={s.seccionCabeza}>
        <div>
          <h2 id="t-proximos" className={s.h2}>
            Próximos eventos
          </h2>
          <p className={s.subtitulo}>
            {eventos.length > 1 ? `${entero(eventos.length - 1)} más · ` : ''}
            {[...new Set(eventos.map((e) => e.recinto).filter(Boolean))].slice(0, 3).join(', ')}
          </p>
        </div>
        {puede(role, '/events') ? (
          <V4Link as={Link} href="/events">
            Ver los {entero(eventos.length)}
          </V4Link>
        ) : null}
      </header>
      <ul className={s.carteles} data-scroll-x>
        {lista.map((e) => {
          const pct = e.capacidad > 0 ? Math.min(100, (e.vendidos / e.capacidad) * 100) : 0;
          const fila = ritmo.get(e.id);
          const lento = fila ? paceStatus(fila) !== 'ok' : false;
          const quedan = Math.max(0, e.capacidad - e.vendidos);
          const ultimos = e.capacidad > 0 && pct >= 90 && pct < 100;
          const { dia, mes } = diaDelMes(e.startsAt);
          const tarjeta = (
            <>
              <span
                className={s.cartel}
                data-evento=""
                style={{ ['--v4-ev-h' as string]: matizDeEvento(e.artwork) }}
              >
                <EventoArte
                  artwork={e.artwork}
                  imagen={e.imagen}
                  variante="poster"
                  sizes="(max-width: 720px) 60vw, 20vw"
                  ancho={260}
                />
              </span>
              <span className={s.cartelCabeza}>
                <span className={s.fechaChip} aria-hidden="true">
                  <b>{dia}</b>
                  <small>{mes}</small>
                </span>
                <span className={s.cartelTextos}>
                  <b className={s.cartelTitulo} title={e.title}>
                    {e.title}
                  </b>
                  <span className={s.cartelMeta}>{eventoCuando(e.startsAt)}</span>
                </span>
              </span>
              {e.recinto ? <span className={s.cartelMeta}>{e.recinto}</span> : null}
              <span
                className={s.cartelPista}
                role="img"
                aria-label={`${Math.round(pct)} por ciento vendido`}
              >
                <i style={{ width: `${Math.max(2, pct)}%` }} />
              </span>
              <span className={s.cartelNum}>
                <span>
                  <b>{entero(e.vendidos)}</b> de {entero(e.capacidad)}
                </span>
                <b className={s.cartelPct} aria-hidden="true">
                  {Math.round(pct)} %
                </b>
                {lento || ultimos || pct >= 100 ? (
                  <V4Tag tone={pct >= 100 ? 'dark' : lento ? 'warn' : 'gold'}>
                    {pct >= 100 ? 'Agotado' : lento ? 'Vende lento' : `Últimos ${entero(quedan)}`}
                  </V4Tag>
                ) : null}
              </span>
            </>
          );
          return (
            <li key={e.id}>
              {puede(role, '/events') ? (
                <Link href={`/events/${e.id}`} className={s.cartelLink}>
                  {tarjeta}
                </Link>
              ) : (
                <div className={s.cartelLink}>{tarjeta}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const CUANDO = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function eventoCuando(iso: string): string {
  return CUANDO.format(new Date(iso))
    .replace(/\./g, '')
    .replace(',', '')
    .replace(/(\d{2}:\d{2})$/, '· $1 h');
}

// ------------------------------------------------------------------ por canal y ritmo

function PorCanal({
  data,
  rango,
  role,
}: {
  data: DashboardData;
  rango: ReturnType<typeof buildDashboardRange>;
  role: string | null;
}) {
  const filas = channelRows(data.executive.data?.revenueByChannel);
  const max = Math.max(...filas.map((f) => f.revenue), 1);
  if (prohibido(data.executive.error)) return null;
  return (
    <V4Card className={s.canalCard} aria-labelledby="t-canal">
      <V4CardHead
        id="t-canal"
        title={`Por canal · ${rango.key === 'today' ? 'hoy' : rango.shortLabel}`}
        action={
          puede(role, '/reports') ? (
            <V4Link as={Link} href="/reports" arrow={false}>
              <V4Icon name="download-simple" size={16} />
              Exportar
            </V4Link>
          ) : null
        }
      />
      <V4CardBody>
        {data.executive.isPending && !data.executive.data ? (
          <V4Skeleton height={120} radius={12} />
        ) : filas.length === 0 ? (
          <p className={s.sinDatos}>Sin ventas por canal en este periodo.</p>
        ) : (
          <ul className={s.canales}>
            {filas.slice(0, 5).map((f, i) => (
              <li key={f.key}>
                <span className={s.canalFila}>
                  <b>{f.label}</b>
                  <em>{Math.round(f.percent)} %</em>
                  <strong>{pesos(f.revenue)}</strong>
                </span>
                <span className={s.canalPista}>
                  <i data-n={i} style={{ width: `${Math.max(2, (f.revenue / max) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </V4CardBody>
    </V4Card>
  );
}

function Ritmo({ data, role }: { data: DashboardData; role: string | null }) {
  const filas = useMemo(() => {
    const evs = (data.salesPace.data?.events ?? []).filter(
      (e) => Date.parse(e.startsAt) > Date.now() - 6 * 3_600_000
    );
    const peso = { critical: 0, attention: 1, ok: 2 } as const;
    return [...evs]
      .sort(
        (a, b) =>
          peso[paceStatus(a)] - peso[paceStatus(b)] ||
          Date.parse(a.startsAt) - Date.parse(b.startsAt)
      )
      .slice(0, 6);
  }, [data.salesPace.data]);
  if (prohibido(data.salesPace.error)) return null;
  return (
    <V4Card id="ritmo-de-venta" className={s.ancla} aria-labelledby="t-ritmo">
      <V4CardHead
        id="t-ritmo"
        title="Ritmo de venta"
        action={
          puede(role, '/events') ? (
            <V4Link as={Link} href="/events">
              Ver eventos
            </V4Link>
          ) : null
        }
      />
      <V4CardBody flush>
        {data.salesPace.isPending && !data.salesPace.data ? (
          <div className={s.filaEsqueleto}>
            <V4Skeleton height={120} radius={12} />
          </div>
        ) : filas.length === 0 ? (
          <p className={s.sinDatos}>No hay eventos por venir para medir.</p>
        ) : (
          <ul className={s.ritmo}>
            {filas.map((e) => {
              const st = paceStatus(e);
              const cuerpo = (
                <>
                  <span className={s.filaTexto}>
                    <b title={e.title}>{e.title}</b>
                    <span>
                      {entero(e.ticketsSold)} de {entero(e.totalCapacity)} ·{' '}
                      {Math.round(e.occupancyPercent)} %
                    </span>
                  </span>
                  <V4Tag tone={st === 'critical' ? 'bad' : st === 'attention' ? 'warn' : 'ok'}>
                    {st === 'critical' ? 'Crítico' : st === 'attention' ? 'Atención' : 'En ritmo'}
                  </V4Tag>
                </>
              );
              return (
                <li key={e.eventId}>
                  {puede(role, '/events') ? (
                    <Link href={`/events/${e.eventId}`} className={s.filaRitmo}>
                      {cuerpo}
                    </Link>
                  ) : (
                    <div className={s.filaRitmo}>{cuerpo}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </V4CardBody>
    </V4Card>
  );
}
