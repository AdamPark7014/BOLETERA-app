'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatTicketAmount } from '@boletera/ui';
import { Estado, Glifo, Icono3D } from '@boletera/ui/src/sistema';
import { adminApi } from '@/lib/api';
import type { Modulo } from '@boletera/shared';
import { hasCapability, type Capability } from '@/lib/permissions';
import { BotonesEntrega } from '../_panel/BotonesEntrega';
import { useSession } from '../../(platform)/events/_shared/api-state';
import { useEvents } from '@/lib/queries/events';
import { useMetricsTimeseries } from '@/lib/queries';
import {
  acumular,
  armarDecisiones,
  eventoConFecha,
  haceCuanto,
  leerFaltaCuenta,
  leerCajasAbiertas,
  leerOrdenes,
  leerReembolsos,
  ritmoDe,
  trazo,
  yaEsViejo,
  type AlertaZona,
  type Decision,
} from '@/lib/sistema-hoy';
import { eventosPorVenir, type EventoProximo } from '../../(platform)/dashboard/_v5/eventos';
import { channelRows, fillBuckets } from '../../(platform)/dashboard/_lib/derive';
import { useDashboardData } from '../../(platform)/dashboard/_lib/use-dashboard-data';
import { alertHref, CANALES_VISIBLES } from '../../(platform)/dashboard/format';
import { buildDashboardRange, type DashboardRangeKey } from '../../(platform)/dashboard/range';
import { useAvisos } from '../../(platform)/events/_ticket/NotificationBell';
import { EventoArte } from '../../(platform)/_listas/EventoArte';
import { pctTexto } from '../../(platform)/events/_lista/eventos';
import { iconoDeRuta } from '../_panel/color';
import { DiaArte } from '../_panel/DiaArte';
import { glifoDeCategoria, matizDeCategoria } from '../_panel/matiz';
import { abre } from '../_panel/modulos';

const DIA = 86_400_000;
const PERIODOS: readonly { clave: DashboardRangeKey; texto: string }[] = [
  { clave: 'today', texto: 'Hoy' },
  { clave: '7d', texto: '7 días' },
  { clave: '30d', texto: '30 días' },
  { clave: '90d', texto: '90 días' },
];
const CONTRA: Record<DashboardRangeKey, string> = {
  today: 'vs ayer',
  '7d': 'vs 7 días antes',
  '30d': 'vs 30 días antes',
  '90d': 'vs 90 días antes',
};
const COLOR_CANAL: Record<string, string> = {
  WEB: '#2f6bff',
  MOBILE: '#7c4dff',
  APP: '#7c4dff',
  TAQUILLA: '#12a36a',
  CORPORATE: '#f08c00',
  PHONE: '#d6336c',
  OTROS: '#c9a227',
};

const CUANDO = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const ENTERO = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

const dinero = (v: number) => formatTicketAmount(v);
const cuando = (iso: string) =>
  CUANDO.format(new Date(iso)).replace(/\./g, '').replace(',', '').replace(',', ' ·');

export function Hoy({
  token,
  role,
  modulos,
}: {
  token: string | null;
  role: string | null;
  modulos: ReadonlySet<Modulo>;
}) {
  const router = useRouter();
  const delUrl = useSearchParams().get('periodo');
  // Sin ventas hoy, la tarjeta abre en los últimos 7 días: un cero gigante no ayuda a decidir. «Hoy» sigue a un toque.
  // Si tampoco hubo en 7, abre en 30.
  const [base, setBase] = useState<'today' | '7d' | '30d'>('today');
  const clave: DashboardRangeKey = PERIODOS.some((p) => p.clave === delUrl)
    ? (delUrl as DashboardRangeKey)
    : base;
  const elegir = (siguiente: DashboardRangeKey) =>
    router.replace(`/dashboard?periodo=${siguiente}`, { scroll: false });

  const rango = useMemo(() => {
    const r = buildDashboardRange(clave);
    if (clave !== 'today') return r;
    // «Hoy» se dibuja contra todo el día de ayer; el porcentaje se compara a la misma hora (abajo).
    return {
      ...r,
      previousFrom: new Date(Date.parse(r.from) - DIA).toISOString(),
      previousTo: new Date(Date.parse(r.from) - 1).toISOString(),
    };
  }, [clave]);
  const datos = useDashboardData(rango, 'revenue', { tendencias: false });
  const kpis = datos.executive.data?.kpis;
  const deAntes = datos.executive.isPlaceholderData;
  useEffect(() => {
    if (delUrl || base === '30d' || !kpis || deAntes) return;
    if (kpis.grossRevenue.value <= 0 && kpis.ordersCompleted.value === 0)
      setBase(base === 'today' ? '7d' : '30d');
  }, [delUrl, base, kpis, deAntes]);
  // Mientras se decide qué periodo abrir (hoy, 7 o 30 días) se ve el hueco: si no, pasa un cero y la tarjeta crece.
  const buscandoPeriodo =
    !delUrl &&
    (deAntes ||
      (base !== '30d' &&
        kpis != null &&
        kpis.grossRevenue.value <= 0 &&
        kpis.ordersCompleted.value === 0));
  // En el teléfono lo de abajo espera a las decisiones: si no, al llegar lo empujan.
  const [listo, setListo] = useState(false);
  const alListo = useCallback(() => setListo(true), []);

  return (
    <div className="hoy" data-listo={listo ? '' : undefined}>
      <Accesos role={role} modulos={modulos} />
      <div className="col col-a">
        <Decisiones
          token={token}
          role={role}
          modulos={modulos}
          avisos={datos.alerts.data?.alerts ?? []}
          avisosEnCamino={datos.alerts.isLoading}
          onListo={alListo}
        />
        <Canales datos={datos} clave={clave} />
      </div>
      <div className="col col-b">
        <Ventas
          datos={datos}
          clave={clave}
          rango={rango}
          esperando={buscandoPeriodo}
          nota={
            delUrl || base === 'today'
              ? null
              : base === '7d'
                ? 'Hoy todavía no hay ventas.'
                : 'En los últimos 7 días no hubo ventas.'
          }
          onPeriodo={elegir}
        />
        <Proximos datos={datos} role={role} modulos={modulos} />
      </div>
      {datos.failures.length > 0 ? (
        <div className="aviso mal falla" role="alert">
          <span>
            <b>No se pudo leer todo</b>
            <span>{datos.failures.map((f) => f.source).join(', ')}</span>
          </span>
          <button type="button" className="btn" onClick={datos.refetchAll}>
            <Glifo nombre="arrow-clockwise" peso="bold" tam={16} />
            Reintentar
          </button>
        </div>
      ) : null}
    </div>
  );
}

type Datos = ReturnType<typeof useDashboardData>;

// ------------------------------------------------------------------ entrada rápida

/**
 * Los módulos de cada día, a un toque. En pantallas con barra lateral se quitan los que ya están en ella y entran
 * otros en su lugar. Cada perfil ve solo los suyos.
 */
type Acceso = { href: string; texto: string; cap: Capability; solo?: 'telefono' | 'ancho' };

const ACCESOS: readonly Acceso[] = [
  { href: '/events/new', texto: 'Crear evento', cap: 'events.manage' },
  { href: '/dinero/reembolsos', texto: 'Reembolsos', cap: 'orders.refund' },
  { href: '/taquilla', texto: 'Cajas', cap: 'boxoffice.operate' },
  { href: '/payouts', texto: 'Liquidaciones', cap: 'payouts.view', solo: 'ancho' },
  { href: '/crm', texto: 'Clientes', cap: 'marketing.manage', solo: 'telefono' },
  { href: '/calendar', texto: 'Calendario', cap: 'events.manage', solo: 'telefono' },
  { href: '/venues', texto: 'Recintos', cap: 'venues.view', solo: 'telefono' },
  { href: '/staff', texto: 'Equipo', cap: 'team.view' },
  { href: '/campaigns', texto: 'Campañas', cap: 'marketing.manage', solo: 'ancho' },
  { href: '/season', texto: 'Abonos', cap: 'marketing.manage' },
];

/** Quien no arma eventos (finanzas, gerente de recinto, auditoría) entra a otra cosa: su dinero, su recinto. */
const ACCESOS_DE_PERFIL: readonly Acceso[] = [
  { href: '/dinero/reembolsos', texto: 'Reembolsos', cap: 'orders.refund' },
  { href: '/payouts', texto: 'Liquidaciones', cap: 'payouts.view' },
  { href: '/dinero/comisiones', texto: 'Comisiones', cap: 'billing.view' },
  { href: '/billing/cfdi', texto: 'Facturación', cap: 'billing.view' },
  { href: '/venues', texto: 'Recintos', cap: 'venues.view' },
  { href: '/inventory', texto: 'Inventario', cap: 'inventory.operate' },
  { href: '/taquilla', texto: 'Cajas', cap: 'reports.view' },
  { href: '/staff', texto: 'Equipo', cap: 'team.view' },
  { href: '/season', texto: 'Abonos', cap: 'marketing.manage' },
  { href: '/reports', texto: 'Reportes', cap: 'reports.view' },
  { href: '/clientes', texto: 'Mensajes', cap: 'orders.view' },
];

function Accesos({ role, modulos }: { role: string | null; modulos: ReadonlySet<Modulo> }) {
  const lista = hasCapability(role, 'events.manage') ? ACCESOS : ACCESOS_DE_PERFIL;
  const mios = lista.filter((a) => abre(role, modulos, a.href, a.cap));
  if (!mios.length) return null;
  return (
    <nav className="card accesos" aria-label="Entrada rápida">
      {mios.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          className={[`m-${iconoDeRuta(a.href)}`, a.solo ? `solo-${a.solo}` : ''].join(' ').trim()}
        >
          <Icono3D id={iconoDeRuta(a.href)} tam={48} />
          <span>{a.texto}</span>
        </Link>
      ))}
    </nav>
  );
}

// ------------------------------------------------------------------ lo que espera una decisión

function Decisiones({
  token,
  role,
  modulos,
  avisos,
  avisosEnCamino,
  onListo,
}: {
  token: string | null;
  role: string | null;
  modulos: ReadonlySet<Modulo>;
  avisos: NonNullable<Datos['alerts']['data']>['alerts'];
  avisosEnCamino: boolean;
  onListo: () => void;
}) {
  const [todas, setTodas] = useState(false);
  const ordenes = modulos.has('admin.ordenes');
  // Desde cuándo se cuentan los pagos sin confirmar (48 h) y hasta cuándo (hace 15 min: antes aún están pagando).
  const ventana = useMemo(() => {
    const ahora = Math.floor(Date.now() / 60_000) * 60_000;
    return {
      desde: new Date(ahora - 2 * DIA).toISOString(),
      hasta: new Date(ahora - 15 * 60_000).toISOString(),
    };
  }, []);
  const opciones = {
    enabled: Boolean(token) && ordenes,
    refetchInterval: 60_000,
    retry: false,
  } as const;
  const porReembolsar = useQuery({
    queryKey: ['sistema-hoy', 'por-reembolsar'],
    queryFn: async () =>
      leerOrdenes(
        await adminApi<unknown>('/admin/orders?status=PENDING_REFUND&limit=20', token as string)
      ),
    ...opciones,
  });
  const reembolsos = useQuery({
    queryKey: ['sistema-hoy', 'reembolsos'],
    queryFn: async () =>
      leerReembolsos(
        await adminApi<unknown>(
          '/payments/refunds?status=PENDING&limit=20&sort=oldest',
          token as string
        )
      ),
    ...opciones,
  });
  const sinConfirmar = useQuery({
    queryKey: ['sistema-hoy', 'sin-confirmar', ventana],
    queryFn: async () =>
      leerOrdenes(
        await adminApi<unknown>(
          `/admin/orders?status=PENDING&limit=100&from=${ventana.desde}&to=${ventana.hasta}`,
          token as string
        )
      ),
    ...opciones,
  });
  // Solo a quien puede configurarla: a los demás no les sirve el aviso.
  const { orgId } = useSession();
  const cuenta = useQuery({
    queryKey: ['sistema-hoy', 'cuenta-deposito', orgId],
    queryFn: async () =>
      leerFaltaCuenta(await adminApi<unknown>(`/organization/${orgId}`, token as string)),
    enabled: Boolean(token && orgId) && hasCapability(role, 'settings.payments'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const cajas = useQuery({
    queryKey: ['sistema-hoy', 'cajas', orgId],
    queryFn: async () => {
      const r = await adminApi<unknown>(
        `/taquilla/sessions/open?organizationId=${orgId}`,
        token as string
      );
      return leerCajasAbiertas(r);
    },
    enabled: Boolean(token && orgId) && hasCapability(role, 'reports.view'),
    staleTime: 60_000,
    retry: false,
  });
  const campana = useAvisos(token, role);
  const cartelera = useEvents();
  const verEventos = modulos.has('admin.eventos');
  const eventos = useMemo(
    () => (verEventos ? eventosPorVenir(cartelera.data) : []),
    [verEventos, cartelera.data]
  );
  const sinRed = campana.alerts?.find((a) => a.key === 'sin_red')?.count ?? 0;

  const zonas = useMemo<AlertaZona[]>(
    () =>
      avisos
        .filter((a) => a.domain !== 'events' && a.severity !== 'info')
        // Surtir una zona lo decide quien lleva los eventos: en Finanzas ese aviso solo estorba.
        .filter((a) => a.domain !== 'inventory' || hasCapability(role, 'events.manage'))
        .map((a) => ({
          id: a.id,
          titulo: (a.title.split(' — ')[0] ?? a.title).trim(),
          // En inventario la etiqueta es «zona — evento».
          ...(a.domain === 'inventory' && a.entityLabel?.includes(' — ')
            ? {
                nombre: a.entityLabel.slice(0, a.entityLabel.indexOf(' — ')),
                ...eventoConFecha(a.entityLabel.slice(a.entityLabel.indexOf(' — ') + 3), eventos),
              }
            : { nombre: a.entityLabel || (a.title.split(' — ')[1] ?? a.title).trim() }),
          href: alertHref(a.entityType, a.entityId) ?? '/analytics',
          icono:
            a.domain === 'fraud'
              ? 'a_contracargos'
              : a.domain === 'inventory'
                ? 'aforo'
                : 'recintos',
        })),
    [avisos, role, eventos]
  );
  const { filas, total } = useMemo(
    () =>
      armarDecisiones({
        porReembolsar: porReembolsar.data ?? { filas: [], total: 0 },
        reembolsos: reembolsos.data ?? { filas: [], hayMas: false },
        sinRed,
        sinConfirmar: sinConfirmar.data ?? { filas: [], total: 0 },
        zonas,
        eventos,
        faltaCuenta: cuenta.data === true,
        cajas: cajas.data,
      }),
    [
      porReembolsar.data,
      reembolsos.data,
      sinRed,
      sinConfirmar.data,
      zonas,
      eventos,
      cuenta.data,
      cajas.data,
    ]
  );
  // Lo que se suma a la lista (cuenta, cartelera, zonas) también se espera: si llega después, la empuja y cambia cuál va
  // primero justo cuando se va a tocar. Con tope: una respuesta lenta no deja la pantalla en blanco.
  const [yaEspero, setYaEspero] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setYaEspero(true), 4000);
    return () => window.clearTimeout(t);
  }, []);
  const enCamino =
    cuenta.isLoading || cajas.isLoading || (verEventos && cartelera.isLoading) || avisosEnCamino;
  const cargando =
    (opciones.enabled &&
      (porReembolsar.isPending || reembolsos.isPending || sinConfirmar.isPending)) ||
    (enCamino && !yaEspero);
  const fallo = porReembolsar.isError || reembolsos.isError || sinConfirmar.isError;

  useEffect(() => {
    if (!cargando) onListo();
  }, [cargando, onListo]);

  if (cargando) {
    return <div key="hueso" className="card hueso" aria-busy="true" aria-label="Cargando" />;
  }

  const [primera, ...resto] = filas;
  return (
    <>
      <div key="titulo" className="tit2">
        <h2>
          {total === 0
            ? 'Nada espera tu decisión'
            : total === 1
              ? '1 cosa espera tu decisión'
              : `${total} cosas esperan tu decisión`}
        </h2>
        {filas.length > 4 ? (
          <button type="button" className="liga todas" onClick={() => setTodas((v) => !v)}>
            {todas ? 'Ver menos' : `Ver las ${total}`}
          </button>
        ) : null}
      </div>
      {fallo ? (
        <div className="aviso mal" role="alert">
          <span>
            <b>No pudimos revisar todos tus pendientes</b>
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              void porReembolsar.refetch();
              void reembolsos.refetch();
              void sinConfirmar.refetch();
            }}
          >
            Reintentar
          </button>
        </div>
      ) : null}
      {!primera ? (
        fallo ? null : (
          <section className="card todo-bien">
            <Glifo nombre="check-circle" peso="fill" tam={24} />
            <p>Todo en orden.</p>
          </section>
        )
      ) : (
        <>
          <Siguiente
            token={token}
            decision={primera}
            puedeReembolsar={hasCapability(role, 'orders.refund')}
          />
          {resto.length ? (
            <ul className={todas ? 'card decs todas' : 'card decs'}>
              {resto.map((d) => (
                <li key={d.clave}>
                  <Link href={d.href} className="dec">
                    <Icono3D id={d.icono} tam={40} />
                    <span className="tx">
                      <b>{d.titulo}</b>
                      {d.detalle ? <span>{d.detalle}</span> : null}
                    </span>
                    {d.monto != null || d.desde ? (
                      <span className="q">
                        {d.monto != null ? <strong>{dinero(d.monto)}</strong> : null}
                        <span className={yaEsViejo(d.desde) ? 'viejo' : undefined}>
                          {haceCuanto(d.desde)}
                        </span>
                      </span>
                    ) : null}
                    <span className="ch">
                      <Glifo nombre="caret-right" peso="bold" tam={16} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </>
  );
}

const ACCION: Record<Decision['tipo'], string> = {
  sin_boletos: 'Ver venta',
  reembolso: 'Revisar reembolso',
  sin_red: 'Revisar ventas',
  pagos: 'Ver pagos',
  aviso: 'Revisar',
  cajas: 'Ver cajas',
  cuenta: 'Configurar cuenta',
};

function Siguiente({
  token,
  decision: d,
  puedeReembolsar,
}: {
  token: string | null;
  decision: Decision;
  puedeReembolsar: boolean;
}) {
  const accion = d.tipo === 'reembolso' && !puedeReembolsar ? 'Abrir' : ACCION[d.tipo];
  // Una sola compra cobrada sin boletos (no el renglón de «N más»): puede que sus boletos todavía se le puedan dar.
  const sinBoletos =
    d.tipo === 'sin_boletos' && d.href.startsWith('/orders/') ? d.href.slice(8) : null;
  const botones = (
    <div className="botones">
      <Link href={d.href} className="btn pri">
        {accion}
      </Link>
      {/* Devolver va en segundo lugar y se confirma en la venta. */}
      {d.tipo === 'sin_boletos' && puedeReembolsar ? (
        <Link href={`${d.href}#reembolsos`} className="btn">
          Reembolsar
        </Link>
      ) : d.tipo === 'reembolso' ? (
        <Link href="/orders/refunds" className="btn">
          Ver la cola
        </Link>
      ) : null}
    </div>
  );
  return (
    <article className="card sig">
      <div className="top">
        <Icono3D id={d.icono} tam={48} />
        <div className="tx">
          <span className="kick">Lo siguiente{d.desde ? ` · ${haceCuanto(d.desde)}` : ''}</span>
          <b className="tt">{d.titulo}</b>
        </div>
      </div>
      <div className="monto">
        <span>{d.detalle}</span>
        {d.monto != null ? <strong>{dinero(d.monto)}</strong> : null}
      </div>
      {sinBoletos ? (
        <BotonesEntrega
          token={token}
          ordenId={sinBoletos}
          ver={d.href}
          reembolsar={puedeReembolsar ? `${d.href}#reembolsos` : undefined}
        >
          {botones}
        </BotonesEntrega>
      ) : (
        botones
      )}
    </article>
  );
}

// ------------------------------------------------------------------ ventas

function Ventas({
  datos,
  clave,
  rango,
  esperando,
  nota,
  onPeriodo,
}: {
  datos: Datos;
  clave: DashboardRangeKey;
  rango: ReturnType<typeof buildDashboardRange>;
  esperando: boolean;
  /** Se abrió solo en un periodo más largo porque el corto va en cero: se dice. */
  nota: string | null;
  onPeriodo: (p: DashboardRangeKey) => void;
}) {
  const hoy = clave === 'today';
  const k = datos.executive.data?.kpis;
  const actual = useMemo(() => acumular(datos.chartData), [datos.chartData]);
  const previa = useMemo(() => {
    if (!hoy) return acumular(datos.comparisonData);
    const puntos = datos.comparisonSeries.data?.series[0]?.points ?? [];
    return acumular(
      fillBuckets(puntos, 'hour', { from: rango.previousFrom, to: rango.previousTo })
    );
  }, [hoy, datos.comparisonData, datos.comparisonSeries.data, rango]);

  // Contra ayer a la MISMA hora y minuto (la curva por hora contaba la hora de ayer completa): se pide aparte
  // lo de ayer hasta esta hora. En los demás periodos, el cambio que calcula el servidor.
  const ayerAEstaHora = useMetricsTimeseries(
    {
      from: rango.previousFrom,
      to: new Date(Date.parse(rango.to) - DIA).toISOString(),
      granularity: 'hour',
      metric: 'revenue',
    },
    { enabled: hoy }
  );
  const delta = useMemo(() => {
    if (!hoy) return k?.grossRevenue.deltaPercent ?? null;
    const total = actual.at(-1) ?? 0;
    const antes = (ayerAEstaHora.data?.series[0]?.points ?? []).reduce((s, p) => s + p.value, 0);
    return antes > 0 ? ((total - antes) / antes) * 100 : null;
  }, [hoy, k, actual, ayerAEstaHora.data]);

  // Contra una base casi vacía el porcentaje no dice nada («+1,940 %»): se enseña cuánto fue.
  const antes = previa.at(-1) ?? 0;
  const n = hoy ? 24 : Math.max(actual.length, previa.length);
  const tope = Math.max(actual.at(-1) ?? 0, previa.at(-1) ?? 0, 1);
  const vendido = k ? dinero(k.grossRevenue.value) : '—';
  const titulo = hoy
    ? 'Ventas de hoy'
    : `Ventas ·\u00a0${PERIODOS.find((p) => p.clave === clave)!.texto}`;
  const pildora =
    // Contra casi nada (de $640 a millones) el porcentaje no dice nada: la cifra de antes va en la leyenda.
    delta == null || Math.abs(delta) > 300 ? null : (
      <span className={delta < 0 ? 'pill bad' : 'pill ok'}>
        <Glifo nombre={delta < 0 ? 'trend-down' : 'trend-up'} peso="bold" tam={16} />
        {delta < 0 ? '−' : '+'}
        {ENTERO.format(Math.abs(delta))}&nbsp;% <span className="contra">{CONTRA[clave]}</span>
      </span>
    );
  const segmento = (
    <div className="seg" role="group" aria-label="Periodo">
      {PERIODOS.map((p) => (
        <button
          key={p.clave}
          type="button"
          className={p.clave === clave ? 'on' : undefined}
          aria-pressed={p.clave === clave}
          onClick={() => onPeriodo(p.clave)}
        >
          {p.texto}
        </button>
      ))}
    </div>
  );

  if (esperando || (datos.executive.isPending && !k)) {
    return <div className="card hueso hueso-v" aria-busy="true" aria-label="Cargando las ventas" />;
  }

  // Sin una sola venta hoy, los ejes vacíos y los ceros repetidos no dicen nada: se cuenta en una línea.
  const vacio = k != null && k.grossRevenue.value <= 0 && k.ordersCompleted.value === 0;
  // Sin comisión ni reembolsos el neto es lo mismo que lo vendido: repetirlo parece un error.
  const conNeto = k != null && Math.abs(k.netRevenue.value - k.grossRevenue.value) >= 0.01;

  const chica = trazo(actual, n, tope, 120, 36, 4);
  const grande = trazo(actual, n, tope, 540, 140, 8);
  // De siete días en adelante se lee qué día se vendió, no una suma que solo sube.
  const dias = hoy ? [] : datos.chartData;
  const mejor = dias.reduce<(typeof dias)[number] | null>(
    (m, d) => (d.value > (m?.value ?? 0) ? d : m),
    null
  );
  const fondo = grande.fin ? `${grande.d}L${grande.fin.x.toFixed(1)} 136L8 136Z` : '';

  return (
    <>
      {/* Teléfono */}
      <section className="card ventas" data-sobre-mod="" aria-label={titulo}>
        <div className="enc">
          {/* El dibujo no trae selector en el teléfono: el título lo abre, para no perder los periodos. */}
          <div className="periodo">
            <h2>{titulo}</h2>
            <Glifo nombre="caret-down" peso="bold" tam={14} />
            <select
              aria-label="Periodo de las ventas"
              value={clave}
              onChange={(e) => onPeriodo(e.target.value as DashboardRangeKey)}
            >
              {PERIODOS.map((p) => (
                <option key={p.clave} value={p.clave}>
                  {p.texto}
                </option>
              ))}
            </select>
          </div>
          {vacio ? null : pildora}
        </div>
        <div className="r2">
          <b className="cif">{vendido}</b>
          {chica.fin && !vacio && vendido.length < 13 ? (
            <svg viewBox="0 0 120 36" width="120" height="36" aria-hidden="true">
              <path d={chica.d} fill="none" stroke="var(--tx)" strokeWidth="2.5" />
              <circle cx={chica.fin.x} cy={chica.fin.y} r="4" fill="var(--gold-500)" />
            </svg>
          ) : null}
        </div>
        <div className="r3">
          <span>
            <b>{k ? ENTERO.format(k.ticketsSold.value) : '—'}</b> boletos
          </span>
          <span>
            <b>{k ? ENTERO.format(k.ordersCompleted.value) : '—'}</b> ventas
          </span>
          {conNeto ? (
            <span>
              Neto <b>{dinero(k.netRevenue.value)}</b>
            </span>
          ) : null}
        </div>
        {nota && !vacio ? <p className="sub">{nota}</p> : null}
      </section>

      {/* Tableta y computadora */}
      <div className="tit2 solo-ancho tit-v">
        <h2>Ventas</h2>
        {segmento}
      </div>
      <section className="card kpi" data-sobre-mod="" aria-label={titulo}>
        <div className="cifra">
          <b className="cif">{vendido}</b>
          {/* Sin ventas antes no hay con qué comparar: ni leyenda ni una línea en cero. */}
          {vacio || antes <= 0 ? null : (
            <div className="leyg">
              {hoy ? (
                <span>
                  <i className="h" />
                  Hoy
                </span>
              ) : null}
              <span>
                {hoy ? <i className="a" /> : null}
                {hoy ? 'Ayer' : 'Periodo anterior'}
                {!hoy && !pildora ? ` ${dinero(antes)}` : null}
              </span>
              {pildora}
            </div>
          )}
        </div>
        {vacio ? (
          <p className="sub">
            {hoy
              ? antes > 0
                ? `Todavía no hay ventas hoy. Ayer cerró en ${dinero(antes)}.`
                : 'Todavía no hay ventas hoy ni las hubo ayer.'
              : antes > 0
                ? `Sin ventas en este periodo. En el anterior fueron ${dinero(antes)}.`
                : 'Sin ventas en este periodo ni en el anterior.'}{' '}
            {clave !== '90d' ? (
              <button
                type="button"
                className="liga"
                onClick={() => onPeriodo(hoy ? '7d' : clave === '7d' ? '30d' : '90d')}
              >
                Ver {hoy ? '7' : clave === '7d' ? '30' : '90'} días
              </button>
            ) : null}
          </p>
        ) : (
          <div className="graf">
            {hoy ? (
              <span className="eje">{tope >= 1000 ? CORTO.format(tope) : dinero(tope)}</span>
            ) : (
              <p className="mejor">
                Mejor día: {mejor?.label} · <b>{dinero(mejor?.value ?? 0)}</b>
              </p>
            )}
            {hoy ? null : (
              <div
                className="dias"
                role="img"
                aria-label={`Ventas por día: ${vendido} en total. Mejor día, ${mejor?.label ?? '—'} con ${dinero(mejor?.value ?? 0)}.`}
              >
                {dias.map((d, i) => (
                  <i
                    key={i}
                    title={`${d.label}: ${dinero(d.value)}`}
                    className={d === mejor ? 'top' : d.value > 0 ? undefined : 'cero'}
                    style={
                      d.value > 0
                        ? { height: `${Math.max(3, (d.value / (mejor?.value || 1)) * 100)}%` }
                        : undefined
                    }
                  />
                ))}
              </div>
            )}
            {hoy ? (
              <svg
                viewBox="0 0 540 140"
                role="img"
                aria-label={`Ventas acumuladas: ${vendido}.${antes > 0 ? ' Ayer en línea punteada.' : ''}`}
              >
                <defs>
                  <linearGradient id="sis-hoy-fondo" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#a68a6b" stopOpacity="0.28" />
                    <stop offset="1" stopColor="#a68a6b" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[8, 70, 132].map((y) => (
                  <line key={y} x1="4" x2="536" y1={y} y2={y} stroke="var(--line)" />
                ))}
                {fondo ? <path d={fondo} fill="url(#sis-hoy-fondo)" /> : null}
                {antes > 0 ? (
                  <path
                    d={trazo(previa, n, tope, 540, 140, 8).d}
                    fill="none"
                    stroke="var(--tx-3)"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                  />
                ) : null}
                <path
                  d={grande.d}
                  fill="none"
                  stroke="var(--tx)"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {grande.fin ? (
                  <circle
                    cx={grande.fin.x}
                    cy={grande.fin.y}
                    r="6"
                    fill="var(--gold-500)"
                    stroke="var(--card)"
                    strokeWidth="2.5"
                  />
                ) : null}
              </svg>
            ) : null}
            <div className="horas">
              {hoy ? (
                ['0 h', '6 h', '12 h', '18 h', '24 h'].map((h) => <span key={h}>{h}</span>)
              ) : (
                <>
                  <span>{datos.chartData[0]?.label}</span>
                  <span>{datos.chartData.at(-1)?.label}</span>
                </>
              )}
            </div>
          </div>
        )}
        {nota && !vacio ? <p className="sub">{nota}</p> : null}
        {vacio ? null : (
          <div className="tres">
            <div>
              <span>Boletos</span>
              <b>{k ? ENTERO.format(k.ticketsSold.value) : '—'}</b>
            </div>
            <div>
              <span>Ventas</span>
              <b>{k ? ENTERO.format(k.ordersCompleted.value) : '—'}</b>
            </div>
            {conNeto ? (
              <div>
                <span>Neto, ya sin comisión ni reembolsos</span>
                <b>{dinero(k.netRevenue.value)}</b>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </>
  );
}

// Sin `style: 'currency'`: así el signo quedaba al final («19.2 k$»).
const MILES = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const CORTO = {
  format: (n: number) =>
    n >= 1_000_000 ? `$${MILES.format(n / 1_000_000)} M` : `$${MILES.format(n / 1000)} mil`,
};

function Canales({ datos, clave }: { datos: Datos; clave: DashboardRangeKey }) {
  const todas = channelRows(datos.executive.data?.revenueByChannel).filter((f) => f.revenue > 0);
  const demas = todas.slice(CANALES_VISIBLES);
  const filas =
    demas.length > 1
      ? [
          ...todas.slice(0, CANALES_VISIBLES),
          {
            key: 'OTROS',
            label: 'Otros canales',
            revenue: demas.reduce((s, f) => s + f.revenue, 0),
          },
        ]
      : todas;
  const ventas = datos.executive.data?.kpis.ordersCompleted.value ?? 0;
  if (!filas.length) return null;
  const color = (c: string) => COLOR_CANAL[c.toUpperCase()] ?? '#0c8599';
  return (
    <section className="card canales">
      <div className="enc">
        <h2>{clave === 'today' ? 'Por dónde se vendió hoy' : 'Por dónde se vendió'}</h2>
        <span className="sub">
          {ENTERO.format(ventas)} {ventas === 1 ? 'venta' : 'ventas'}
        </span>
      </div>
      <div className="tira" aria-hidden="true">
        {filas.map((f) => (
          <i key={f.key} style={{ flexGrow: f.revenue, background: color(f.key) }} />
        ))}
      </div>
      <div className="leg">
        {filas.map((f) => (
          <span key={f.key}>
            <i style={{ background: color(f.key) }} />
            {f.label} <b>{dinero(f.revenue)}</b>
          </span>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ próximos eventos

function Proximos({
  datos,
  role,
  modulos,
}: {
  datos: Datos;
  role: string | null;
  modulos: ReadonlySet<Modulo>;
}) {
  const eventos = useEvents();
  const lista = useMemo(() => eventosPorVenir(eventos.data).slice(0, 4), [eventos.data]);
  const ritmos = useMemo(
    () => new Map((datos.salesPace.data?.events ?? []).map((e) => [e.eventId, e])),
    [datos.salesPace.data]
  );
  const puedeVer = modulos.has('admin.eventos');
  if (!puedeVer) return null;
  if (eventos.isPending)
    return <div key="hueso" className="card hueso" aria-busy="true" aria-label="Cargando" />;
  if (eventos.isError) {
    return (
      <Estado
        glifo="calendar-star"
        titulo="No pudimos cargar tus eventos"
        error
        acciones={
          <button type="button" className="btn pri" onClick={() => void eventos.refetch()}>
            Reintentar
          </button>
        }
      />
    );
  }
  return (
    <>
      <div key="titulo" className="tit2">
        <h2>Próximos eventos</h2>
        <Link href="/events" className="liga">
          Ver todos
        </Link>
      </div>
      {lista.length === 0 ? (
        <Estado
          glifo="calendar-star"
          titulo="No hay eventos por venir"
          acciones={
            hasCapability(role, 'events.manage') ? (
              <Link href="/events/new" className="btn pri">
                Crear evento
              </Link>
            ) : null
          }
        />
      ) : (
        <ul className="card fevs">
          {lista.map((e) => (
            <Fila key={e.id} evento={e} ritmo={ritmos.get(e.id)} />
          ))}
        </ul>
      )}
    </>
  );
}

function Fila({
  evento: e,
  ritmo,
}: {
  evento: EventoProximo;
  ritmo: { paceDelta: number; expectedPace: number; grossRevenue?: number } | undefined;
}) {
  const pct = e.capacidad > 0 ? Math.min(100, (e.vendidos / e.capacidad) * 100) : 0;
  const r = ritmoDe(ritmo, e.publicado, {
    vendidos: e.vendidos,
    empieza: e.startsAt,
    capacidad: e.capacidad,
  });
  return (
    <li>
      <Link href={`/events/${e.id}`} className="fev">
        <span className="arte" style={{ ['--matiz' as string]: matizDeCategoria(e.categoria) }}>
          <EventoArte
            artwork={e.artwork}
            imagen={e.imagen}
            variante="poster"
            sizes="40px"
            ancho={40}
            glifo={glifoDeCategoria(e.categoria)}
            respaldo={<DiaArte iso={e.startsAt} />}
          />
        </span>
        <span className="tx">
          <b>{e.title}</b>
          <span>
            <span className="nw">{cuando(e.startsAt)}</span> ·{' '}
            <span className="nw">
              {ENTERO.format(e.vendidos)} de {ENTERO.format(e.capacidad)}
            </span>
          </span>
        </span>
        <span className="avance">
          <i className={`st ${r.tono}`}>
            {r.texto}
            {r.esperado != null ? (
              <small>
                <span className="sep"> · </span>debería llevar {r.esperado} %
              </small>
            ) : null}
          </i>
          <span className="pista">
            <u className={r.tono} style={{ width: `${pct}%` }} />
            {r.esperado != null ? <s style={{ width: `${r.esperado}%` }} /> : null}
          </span>
        </span>
        <strong>{pctTexto(pct, e.vendidos)}</strong>
      </Link>
    </li>
  );
}
