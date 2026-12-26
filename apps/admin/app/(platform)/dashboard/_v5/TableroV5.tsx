'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  V4Button,
  V4Card,
  V4CardBody,
  V4Count,
  V4Icon,
  V4Segmented,
  V4Skeleton,
  V4State,
  V4Tag,
} from '@boletera/ui';
import type { MetricsAlert, MetricsAlertSeverity } from '@boletera/shared';
import { ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useEvents } from '@/lib/queries/events';
import { useSession } from '../../events/_shared/api-state';
import { IconoModulo } from '../../_v5/IconoModulo';
import { entero } from '../../_v5/numeros';
import { useEventoVivo } from '../../_v5/useEventoVivo';
import { useAvisos } from '../../events/_ticket/NotificationBell';
import { filterAlerts } from '../_lib/derive';
import { useDashboardData, type DashboardData } from '../_lib/use-dashboard-data';
import { alertHref } from '../format';
import { buildDashboardRange, RANGE_OPTIONS, type DashboardRangeKey } from '../range';
import { eventosPorVenir } from './eventos';
import {
  LugaresOcupados,
  SiguienteFuncion,
  TaquillaResumen,
  Tarjeta,
  VentasResumen,
} from './InicioV5';
import ini from './inicio.module.scss';
import s from './tablero.module.scss';

const PERIODOS: readonly { value: DashboardRangeKey; label: string }[] = [
  { value: 'today', label: 'Hoy' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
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
  return <Datos token={sesion.token} role={sesion.role} orgId={sesion.orgId} />;
}

function Datos({
  token,
  role,
  orgId,
}: {
  token: string | null;
  role: string | null;
  orgId: string | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const delUrl = params.get('periodo');
  const [clave, setClave] = useState<DashboardRangeKey>(
    (RANGE_OPTIONS as readonly string[]).includes(delUrl ?? '')
      ? (delUrl as DashboardRangeKey)
      : '7d'
  );
  const elegir = (next: DashboardRangeKey) => {
    setClave(next);
    router.replace(next === '7d' ? '/dashboard' : `/dashboard?periodo=${next}`, {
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
  const siguiente = porVenir[0] ?? null;
  const vivo = useEventoVivo(token, siguiente?.id ?? null);
  const aLaVenta = porVenir.filter((e) => e.publicado).length;
  const subtitulo =
    aLaVenta > 0
      ? `${aLaVenta} evento${aLaVenta === 1 ? '' : 's'} a la venta`
      : porVenir.length > 0
        ? 'ningún evento a la venta todavía'
        : 'no hay eventos por venir';
  const fecha = FECHA_LARGA.format(new Date());

  return (
    <div className={s.pila}>
      <header className={s.cabecera}>
        <div className={s.saludo}>
          <h1 className={s.h1}>Inicio</h1>
          <p className={s.subtitulo}>
            {fecha.charAt(0).toUpperCase() + fecha.slice(1)} · {subtitulo}
          </p>
        </div>
        <div className={s.acciones}>
          <V4Segmented label="Periodo" value={clave} options={PERIODOS} onChange={elegir} />
          {hasCapability(role, 'events.manage') ? (
            <V4Button as={Link} href="/events/new" variant="primary" rect className={s.crearInicio}>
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

      {eventos.isPending || !asentado ? (
        <div className={s.cuerpoCarga} aria-hidden="true">
          <V4Skeleton height="100%" radius={16} />
        </div>
      ) : (
        <div className={ini.rej}>
          <div className={ini.col}>
            {siguiente ? (
              <SiguienteFuncion
                evento={siguiente}
                vivo={vivo}
                puedeAbrir={puede(role, '/events')}
              />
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
                    Cuando publiques el próximo, aquí verás lo que queda por zona y su plano.
                  </V4State>
                </V4CardBody>
              </V4Card>
            )}
            {prohibido(data.executive.error) ? null : (
              <VentasResumen data={data} rango={rango} puedeOrdenes={puede(role, '/orders')} />
            )}
          </div>
          <div className={ini.col}>
            <PorAtender data={data} token={token} role={role} />
            {siguiente ? (
              <LugaresOcupados evento={siguiente} vivo={vivo} puedeAbrir={puede(role, '/events')} />
            ) : null}
            <TaquillaResumen data={data} orgId={orgId} rango={rango} />
          </div>
        </div>
      )}
    </div>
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
  // Lo que pide una decisión de dinero va primero y le quita lugar a las alertas agrupadas.
  const decisiones = (avisos ?? []).filter((a) => a.key === 'reembolsos' || a.key === 'sin_red');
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
  const total = grupos.length + decisiones.length;
  const oculto = prohibido(data.alerts.error) && !decisiones.length;

  if (oculto) return null;
  return (
    <Tarjeta
      id="alertas"
      titulo="Por atender"
      className={ini.o2}
      extra={total > 0 ? <span className={ini.cuenta}>{total}</span> : null}
      enlace={puede(role, '/orders') ? { href: '/lo-tuyo', texto: 'Mis pendientes' } : null}
    >
      <div>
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
            {decisiones.map((d) => (
              <li key={d.key}>
                <Link href={d.href} className={s.filaAtender}>
                  <IconoModulo id={d.key === 'sin_red' ? 'a_atorados' : 'a_reembolsos'} size={34} />
                  <span className={s.filaTexto}>
                    <b>{d.label}</b>
                    <span>Esperan tu decisión{d.detalle ? ` · ${d.detalle}` : ''}</span>
                  </span>
                  <V4Count className={s.cuentaMala}>{d.count}</V4Count>
                  <V4Icon name="caret-right" size={16} />
                </Link>
              </li>
            ))}
            {grupos.slice(0, 3 - decisiones.length).map((g) => {
              const varias = g.items.length > 1;
              const interno = g.href?.startsWith('#') ?? false;
              const enlace = g.href && (interno || puede(role, g.href)) ? g.href : null;
              const expandible = varias && !enlace;
              const desplegado = abierto === g.clave;
              const cuerpo = (
                <>
                  <IconoModulo id={tileDeAlerta(g.items[0]!)} size={34} />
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
        {total > 3 ? (
          <Link href="/lo-tuyo" className={ini.mas}>
            Ver {total - 3} más en Mis pendientes
          </Link>
        ) : null}
      </div>
    </Tarjeta>
  );
}
