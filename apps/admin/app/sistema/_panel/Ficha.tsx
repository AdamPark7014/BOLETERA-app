'use client';

/**
 * Ficha del evento del sistema único (dibujo su6-2-evento, pestaña Resumen). Las demás pestañas llevan a la
 * pantalla de siempre de cada sección, y «Más» junta lo que no cabe en las pestañas: ninguna se queda fuera.
 */
import { partirNombre } from '@/lib/partir-nombre';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { eventTimeZone, zoneMismatch, zoneNote } from '@boletera/shared';
import { BlackTicketRoot } from '@boletera/ui';
import { Estado, Glifo, Icono3D, tonosPorPrecio } from '@boletera/ui/src/sistema';
import { adminApi, ApiError } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { getEventHub, type EventHub } from '@/lib/platform-api';
import { useAccessMetrics, useEventSalesPace, useMetricsAlerts } from '@/lib/queries/metrics';
import { useRecommendationBundle } from '@/lib/queries/pricing';
import { useSession } from '@/lib/use-session';
import { armarDecisiones, haceCuanto, leerOrdenes, leerReembolsos } from '@/lib/sistema-hoy';
import { TAQUILLA_URL, WEB_URL } from '@/lib/web-url';
import { VistaTienda } from './VistaTienda';
import { datesFromEvent } from '@/lib/scheduling-api';
import { EventoArte } from '../../(platform)/_listas/EventoArte';
import {
  CONSUMED_STATUSES,
  type AvailabilitySnapshot,
} from '../../(platform)/events/_shared/inventory-api';
import { canSeeItem, eventItems } from '../../(platform)/events/_ticket/catalog';
import { HistorySection } from '../../(platform)/events/_ticket/HistorySection';
import { readHistory } from '../../(platform)/events/_ticket/history';
import {
  asRecord,
  readOffers,
  readString,
  statusLabel,
} from '../../(platform)/events/_ticket/read';
import { useVentaPorZona } from '../../(platform)/events/_v5/useVentaPorZona';
import { diasHasta, tonoDeEstado } from '../../(platform)/events/_v5/util';
import type { ContextoPanel } from './Armazon';
import { BotonesEntrega } from './BotonesEntrega';
import { dinero } from './formatos';
import { useModulos } from './modulos';
import { Ventas } from './Ventas';

const ENTERO = new Intl.NumberFormat('es-MX');
const DIA = 86_400_000;
const PILL = { ok: 'ok', warn: 'warn', bad: 'bad', neutral: '' } as const;
/** Las zonas que se ven sin pedir el resto. */
const ZONAS_A_LA_VISTA = 6;

/** «sáb 27 feb · 21:00», en la hora del recinto (y dice cuál si no es la de la plataforma). */
function fechaDe(iso: string, zona: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dia = d
    .toLocaleDateString('es-MX', {
      timeZone: zona,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    })
    .replace(/[.,]/g, '');
  const hora = d.toLocaleTimeString('es-MX', {
    timeZone: zona,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const nota = zoneNote(zona);
  return `${dia} · ${hora}${nota ? ` · ${nota}` : ''}`;
}

type Pendiente = {
  clave: string;
  icono: string;
  titulo: string;
  detalle: string;
  monto: number | null;
  desde: string | null;
  boletos?: string;
  href: string;
  accion: string;
  /** La compra cobrada sin boletos, para poder entregárselos. */
  orden?: string;
};

export function Ficha({ panel, eventId }: { panel: ContextoPanel; eventId: string }) {
  const { token, role } = panel;
  const hub = useQuery({
    queryKey: ['sistema-ficha', eventId],
    queryFn: () => getEventHub(token as string, eventId),
    enabled: Boolean(token && eventId),
    retry: false,
  });

  if (hub.isError) {
    const e = hub.error;
    const falta = e instanceof ApiError && e.isNotFound;
    const sinPermiso = e instanceof ApiError && e.isForbidden && !e.isOrgDenied;
    return (
      <Estado
        error
        glifo={sinPermiso ? 'lock-simple' : 'warning-circle'}
        titulo={
          falta
            ? 'No encontramos este evento'
            : sinPermiso
              ? 'Tu rol no puede abrir este evento'
              : 'No se pudo abrir el evento'
        }
        acciones={
          <>
            {!falta && !sinPermiso ? (
              <button type="button" className="btn pri" onClick={() => void hub.refetch()}>
                <Glifo nombre="arrow-clockwise" peso="bold" tam={20} />
                Reintentar
              </button>
            ) : null}
            <Link href="/events" className="btn lin">
              Ver eventos
            </Link>
          </>
        }
      >
        {falta
          ? 'Puede que se haya eliminado o que el enlace esté mal.'
          : sinPermiso
            ? 'Pide a un administrador el permiso para ver los eventos.'
            : 'Revisa tu conexión e inténtalo de nuevo.'}
      </Estado>
    );
  }
  if (!hub.data || !token) {
    return (
      <div className="esqueleto" aria-busy="true" aria-label="Cargando evento">
        <div className="card hueso" />
        <div className="card hueso" />
      </div>
    );
  }
  const historia = readHistory(hub.data.metadata);
  if (historia) {
    return (
      <BlackTicketRoot density="admin">
        <div className="archivo">
          <Link href="/events" className="btn lin">
            Ver eventos
          </Link>
          <HistorySection event={hub.data.event} eventId={eventId} history={historia} />
        </div>
      </BlackTicketRoot>
    );
  }
  return <Resumen panel={panel} eventId={eventId} hub={hub.data} token={token} role={role} />;
}

function Resumen({
  panel,
  eventId,
  hub,
  token,
  role,
}: {
  panel: ContextoPanel;
  eventId: string;
  hub: EventHub;
  token: string;
  role: string | null;
}) {
  const { organizationId } = useSession();
  const row = asRecord(hub.event);
  const venue = asRecord(row.venue);
  const zona = eventTimeZone({ timezone: readString(row.timezone), venue });
  const desajuste = zoneMismatch({
    timezone: readString(row.timezone),
    venue: { timezone: readString(venue.timezone) },
    startsAt: readString(row.startsAt),
  });
  const titulo = readString(row.title) ?? 'Evento';
  const estado = readString(row.status);
  const tono = PILL[tonoDeEstado(estado)];
  const inicio = readString(row.startsAt);
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => setAhora(Date.now()), []);
  const dias = inicio && ahora != null ? diasHasta(inicio, ahora, zona) : null;
  const faltan =
    dias == null
      ? ''
      : dias > 1
        ? `faltan ${dias} días`
        : dias === 1
          ? 'es mañana'
          : dias === 0
            ? 'es hoy'
            : '';
  const slug = readString(row.slug);
  const publicado =
    Boolean(readString(row.publishedAt)) && estado !== 'DRAFT' && estado !== 'CANCELLED';
  const borrador = estado === 'DRAFT' || estado === 'ANNOUNCED';
  const seriesId = readString(row.seriesId);

  const puedeMetricas = hasCapability(role, 'dashboard.view');
  const puedeOrdenes = hasCapability(role, 'orders.view');
  const puedeGestionar = hasCapability(role, 'events.manage');
  const puedeInventario =
    hasCapability(role, 'inventory.monitor') || hasCapability(role, 'inventory.operate');

  const inventario = useQuery({
    queryKey: ['sistema-ficha', eventId, 'disponibles'],
    queryFn: () =>
      adminApi<AvailabilitySnapshot>(`/inventory/${eventId}/availability`, token, { silent: true }),
    retry: false,
    refetchInterval: 60_000,
  });
  const ritmo = useEventSalesPace({});
  const fila = ritmo.data?.events.find((e) => e.eventId === eventId);
  const venta = useVentaPorZona(token, eventId, puedeMetricas);

  const snap = inventario.data;
  const total = snap?.totalTickets || hub.inventory.total || 0;
  const vendidos = snap
    ? CONSUMED_STATUSES.reduce((s, k) => s + (snap.totals?.[k] ?? 0), 0)
    : hub.inventory.sold;
  const apartados = snap?.totals?.HELD ?? hub.inventory.held;
  const disponibles = Math.max(0, total - vendidos - apartados);
  const pct = total > 0 ? Math.min(100, (vendidos / total) * 100) : 0;
  const esperado = fila && fila.expectedPace > 0 ? Math.min(100, fila.expectedPace * 100) : null;
  const ventaja = esperado == null ? null : Math.round(vendidos - (esperado / 100) * total);
  const ventas = hub.channels.reduce((s, c) => s + c._count, 0);
  const cobrado = hub.channels.reduce((s, c) => s + Number(c._sum?.totalAmount ?? 0), 0);

  const zonas = useMemo(() => {
    const por = new Map((snap?.byOffer ?? []).map((o) => [o.offerId, o]));
    const lista = readOffers(hub.event).map((o) => {
      const e = por.get(o.id);
      const t = e && e.total > 0 ? e.total : (o.totalQuantity ?? 0);
      const v = e ? CONSUMED_STATUSES.reduce((s, k) => s + (e.counts[k] ?? 0), 0) : 0;
      return { id: o.id, nombre: o.name || o.zone, precio: o.basePrice, total: t, vendidos: v };
    });
    const tonos = tonosPorPrecio(lista);
    return lista
      .sort((a, b) => b.precio - a.precio)
      .map((z) => ({ ...z, tono: tonos.get(z.id) ?? 3 }));
  }, [hub.event, snap]);

  const pendientes = usePendientes({
    eventId,
    token,
    role,
    organizationId,
    publicado,
    estado,
    vendidos,
    apartados,
    zonas: zonas.length,
    titulo,
  });
  const [siguiente, ...resto] = pendientes.lista;
  const [abiertos, setAbiertos] = useState(false);
  const [mas, setMas] = useState(false);

  const secciones = eventItems(eventId);
  const puedeItem = (id: string) => {
    const item = [...secciones.main, ...secciones.more].find((i) => i.id === id);
    return item ? canSeeItem(role, item) : false;
  };

  const anillo = <Anillo pct={pct} esperado={esperado} vendidos={vendidos} total={total} />;

  // Ventas y la puerta del evento se ven aquí mismo, con la cabecera y las pestañas de la ficha.
  const vista = useSearchParams().get('vista');
  const verVentas = vista === 'ventas' && puedeOrdenes;
  const verAcceso = vista === 'acceso' && puedeItem('puerta-evento');
  const resumen = !verVentas && !verAcceso;
  const { nombre, gira } = partirNombre(titulo);
  const [todasLasZonas, setTodasLasZonas] = useState(false);
  const zonasVisibles = todasLasZonas ? zonas : zonas.slice(0, ZONAS_A_LA_VISTA);

  return (
    <div className={resumen ? 'ficha' : 'ficha compacta'}>
      <section className="hero" aria-labelledby="ficha-titulo">
        <span className="foto" aria-hidden="true">
          <EventoArte
            artwork={row.artwork}
            imagen={readString(row.bannerImage) ?? readString(row.image)}
            variante="web"
            sizes="(max-width: 599px) 300px, 330px"
            ancho={330}
          />
        </span>
        <Link href="/events" className="circ atras" aria-label="Volver a Eventos">
          <Glifo nombre="caret-left" peso="bold" />
        </Link>
        <button
          type="button"
          className="circ opciones"
          aria-label="Más acciones del evento"
          onClick={() => setMas(true)}
        >
          <Glifo nombre="dots-three" peso="bold" />
        </button>
        <div className="tx">
          <span className={tono ? `pill ${tono}` : 'pill'}>
            {publicado && (estado === 'SCHEDULED' || estado === 'LIVE')
              ? 'En venta'
              : statusLabel(row.status)}
          </span>
          <h1
            id="ficha-titulo"
            className={nombre.length > 90 ? 'muy-largo' : nombre.length > 32 ? 'largo' : undefined}
          >
            {nombre}
            {gira ? <span className="gira">{gira}</span> : null}
          </h1>
          <p>
            {[inicio ? fechaDe(inicio, zona) : '', readString(venue.name), faltan]
              .filter(Boolean)
              .map((x) => (
                <span key={x}>{x}</span>
              ))}
          </p>
        </div>
      </section>
      {panel.sinRed}

      <nav className="seg pestanas" aria-label="Secciones del evento">
        <Link
          href={`/events/${eventId}`}
          className={resumen ? 'on' : undefined}
          aria-current={resumen ? 'page' : undefined}
        >
          Resumen
        </Link>
        {puedeInventario ? (
          <Link href={`/events/${eventId}?seccion=apartados`}>Lugares</Link>
        ) : null}
        {puedeItem('zonas') ? (
          <Link href={`/events/${eventId}?seccion=zonas`} className="ancha">
            Precios
          </Link>
        ) : null}
        {puedeOrdenes ? (
          <Link
            href={`/events/${eventId}?vista=ventas`}
            className={verVentas ? 'on' : undefined}
            aria-current={verVentas ? 'page' : undefined}
          >
            Ventas
          </Link>
        ) : null}
        {puedeItem('puerta-evento') ? (
          <Link
            href={`/events/${eventId}?vista=acceso`}
            className={verAcceso ? 'ancha on' : 'ancha'}
            aria-current={verAcceso ? 'page' : undefined}
          >
            Acceso
          </Link>
        ) : null}
        {puedeGestionar ? (
          <Link href={`/events/${eventId}/edit`} className="ancha">
            Ajustes
          </Link>
        ) : null}
        <button
          type="button"
          className={verAcceso ? 'angosta on' : 'angosta'}
          onClick={() => setMas(true)}
        >
          Más
        </button>
      </nav>

      {desajuste ? (
        <p className="aviso mal" role="note">
          <Glifo nombre="warning-circle" peso="bold" tam={20} />
          <span>
            <span>{desajuste.message}</span>
          </span>
          {puedeGestionar ? (
            <Link href={`/events/${eventId}/edit?seccion=horarios`} className="btn">
              Revisar
            </Link>
          ) : null}
        </p>
      ) : null}

      {verVentas ? (
        <div className="p-ventas ventas-f">
          <Ventas panel={panel} evento={eventId} />
        </div>
      ) : null}
      {verAcceso ? (
        <AccesoFicha
          eventId={eventId}
          inicio={inicio}
          organizationId={organizationId}
          token={token}
          role={role}
        />
      ) : null}

      <div className="rejilla" hidden={!resumen}>
        <section
          className={dinero(cobrado).length > 10 ? 'oscura larga' : 'oscura'}
          aria-label="Lo vendido"
        >
          <div className="cobrado">
            <span className="kk">
              Cobrado en {ENTERO.format(ventas)} {ventas === 1 ? 'venta' : 'ventas'}
            </span>
            <b className="din">{dinero(cobrado)}</b>
            <dl>
              <div>
                <dt>Disponibles</dt>
                <dd>{ENTERO.format(disponibles)}</dd>
              </div>
              <div>
                <dt>Apartados</dt>
                <dd>{ENTERO.format(apartados)}</dd>
              </div>
            </dl>
          </div>
          {anillo}
          {esperado != null ? (
            <p className="ritmo-pie">
              <i aria-hidden="true" />
              <span>
                Esperado <b>{Math.round(esperado)} %</b>
              </span>
              {ventaja ? (
                <em className={ventaja < 0 ? 'abajo' : undefined}>
                  {ventaja > 0 ? '+' : '−'}
                  {ENTERO.format(Math.abs(ventaja))} boletos {ventaja > 0 ? 'arriba' : 'abajo'}
                </em>
              ) : null}
            </p>
          ) : null}
        </section>

        <div className="pend">
          {pendientes.fallo ? (
            <p className="aviso mal" role="alert">
              <span>
                <b>No se pudieron leer los pendientes</b>
              </span>
              <button type="button" className="btn" onClick={pendientes.reintentar}>
                Reintentar
              </button>
            </p>
          ) : null}
          {siguiente ? (
            <article className="card sig">
              <div className="top">
                <Icono3D id={siguiente.icono} tam={48} />
                <div className="tx">
                  <span className="kick">
                    Lo siguiente{siguiente.desde ? ` · ${haceCuanto(siguiente.desde)}` : ''}
                  </span>
                  <b>{siguiente.titulo}</b>
                </div>
              </div>
              <div className="monto">
                <span>{siguiente.boletos ?? siguiente.detalle}</span>
                {siguiente.monto != null ? <strong>{dinero(siguiente.monto)}</strong> : null}
              </div>
              {siguiente.orden ? (
                <BotonesEntrega token={token} ordenId={siguiente.orden} ver={siguiente.href}>
                  <Link href={siguiente.href} className="btn pri bloque">
                    {siguiente.accion}
                  </Link>
                </BotonesEntrega>
              ) : (
                <Link href={siguiente.href} className="btn pri bloque">
                  {siguiente.accion}
                </Link>
              )}
            </article>
          ) : pendientes.cargando ? (
            <div className="card hueso" aria-busy="true" aria-label="Cargando pendientes" />
          ) : (
            <article className="card al-dia">
              <Glifo nombre="check-circle" tam={32} />
              <b>Este evento está al día</b>
              <span>Nada espera una decisión tuya.</span>
            </article>
          )}
          {resto.length ? (
            <>
              <button
                type="button"
                className="card mas-pend"
                aria-expanded={abiertos}
                onClick={() => setAbiertos((v) => !v)}
              >
                <span className="tx">
                  <b>
                    {resto.length} {resto.length === 1 ? 'pendiente más' : 'pendientes más'}
                  </b>
                  <span>{resto.map((p) => p.titulo).join(', ')}</span>
                </span>
                <Glifo nombre={abiertos ? 'caret-down' : 'caret-right'} peso="bold" tam={20} />
              </button>
              <ul className={abiertos ? 'card decs abiertos' : 'card decs'}>
                {resto.map((p) => (
                  <li key={p.clave}>
                    <Link href={p.href} className="fila">
                      <Icono3D id={p.icono} tam={36} />
                      <span className="tx">
                        <b className="tt">{p.titulo}</b>
                        <span>{p.detalle}</span>
                      </span>
                      {p.monto != null ? <b className="q">{dinero(p.monto)}</b> : null}
                      <span className="ch">
                        <Glifo nombre="caret-right" peso="bold" tam={16} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        {puedeMetricas ? (
          <Ritmo
            dias={venta.dias}
            capas={venta.capas}
            estado={venta.estado}
            vendidos={vendidos}
            total={total}
            creado={readString(row.createdAt)}
            inicio={inicio}
            zona={zona}
          />
        ) : null}

        <section className="card zonas-f" aria-labelledby="por-zona">
          <div className="r1">
            <h2 id="por-zona">Por zona</h2>
            <span>vendidos</span>
          </div>
          {zonas.length === 0 ? (
            <p className="sub">Este evento todavía no tiene zonas.</p>
          ) : (
            <ul>
              {zonasVisibles.map((z) => {
                const p = z.total > 0 ? Math.round((z.vendidos / z.total) * 100) : 0;
                return (
                  <li key={z.id}>
                    <i style={{ background: `var(--z-${z.tono})` }} />
                    <b>{z.nombre}</b>
                    <span>
                      {ENTERO.format(z.vendidos)} de {ENTERO.format(z.total)}
                    </span>
                    <em>{p} %</em>
                    <u>
                      <s style={{ width: `${p}%`, background: `var(--z-${z.tono})` }} />
                    </u>
                  </li>
                );
              })}
            </ul>
          )}
          {zonas.length > ZONAS_A_LA_VISTA ? (
            <button
              type="button"
              className="btn lin"
              aria-expanded={todasLasZonas}
              onClick={() => setTodasLasZonas((v) => !v)}
            >
              {todasLasZonas ? 'Ver menos' : `Ver las ${zonas.length} zonas`}
            </button>
          ) : null}
        </section>
      </div>

      {mas ? (
        <Acciones
          eventId={eventId}
          titulo={titulo}
          role={role}
          seriesId={seriesId}
          tienda={publicado && slug ? `${WEB_URL}/events/${encodeURIComponent(slug)}` : null}
          borrador={borrador}
          onCerrar={() => setMas(false)}
        />
      ) : null}
    </div>
  );
}

/** Las ventas y pagos de los pendientes se abren en la pestaña Ventas del evento, no en las de toda la organización. */
function enLaFicha(href: string, eventId: string): string {
  const venta = /^\/orders\/(?!refunds$)([^/?#]+)$/.exec(href)?.[1];
  if (venta) return `/events/${eventId}?vista=ventas&orden=${venta}`;
  const estado = /^\/orders\?estado=([A-Z_]+)$/.exec(href)?.[1];
  return estado ? `/events/${eventId}?vista=ventas&estado=${estado}` : href;
}

/** La puerta de este evento: quién entró, por dónde, y el escáner ya en la función. */
function AccesoFicha({
  eventId,
  inicio,
  organizationId,
  token,
  role,
}: {
  eventId: string;
  inicio: string | null;
  organizationId: string | null | undefined;
  token: string;
  role: string | null;
}) {
  const modulos = useModulos(token, role);
  // Todas las entradas de la función, no solo las de los últimos días.
  const [rango] = useState(() => {
    const ahora = Date.now();
    const base = inicio ? new Date(inicio).getTime() : ahora;
    return {
      from: new Date(Math.min(base, ahora) - 30 * DIA).toISOString(),
      to: new Date(Math.max(base, ahora) + 2 * DIA).toISOString(),
    };
  });
  const q = useAccessMetrics({ eventId, organizationId: organizationId ?? undefined, ...rango });

  if (q.isError) {
    return (
      <Estado
        error
        glifo="warning-circle"
        titulo="No pudimos leer la puerta"
        acciones={
          <button type="button" className="btn pri" onClick={() => void q.refetch()}>
            <Glifo nombre="arrow-clockwise" peso="bold" tam={20} />
            Reintentar
          </button>
        }
      >
        Las entradas se siguen registrando. Revisa la conexión y vuelve a intentar.
      </Estado>
    );
  }
  if (!q.data) {
    return (
      <div className="esqueleto" aria-busy="true" aria-label="Cargando la puerta">
        <div className="card hueso" />
        <div className="card hueso" />
      </div>
    );
  }
  const { ticketsCheckedIn: entraron, ticketsSold: vendidos } = q.data;
  const pct = vendidos > 0 ? Math.min(100, Math.round((entraron / vendidos) * 100)) : 0;
  const puertas = q.data.trafficByAccessPoint.rows;

  return (
    <div className="acceso-f">
      <section className="oscura" aria-label="Entradas">
        <div className="cobrado">
          <span className="kk">Ya entraron</span>
          <b className="din">{ENTERO.format(entraron)}</b>
          <dl>
            <div>
              <dt>Vendidos</dt>
              <dd>{ENTERO.format(vendidos)}</dd>
            </div>
            <div>
              <dt>Faltan</dt>
              <dd>{ENTERO.format(Math.max(0, vendidos - entraron))}</dd>
            </div>
          </dl>
        </div>
        <b className="din pct">{pct} %</b>
      </section>
      <section className="card zonas-f" aria-labelledby="por-puerta">
        <div className="r1">
          <h2 id="por-puerta">Por puerta</h2>
          <span>entradas</span>
        </div>
        {puertas.length === 0 ? (
          <p className="sub">Todavía no entra nadie.</p>
        ) : (
          <ul>
            {puertas.map((p) => (
              <li key={p.key}>
                <i style={{ background: 'var(--ev)' }} />
                <b>{p.label === 'general' ? 'Sin puerta asignada' : p.label}</b>
                <span />
                <em>{ENTERO.format(p.value)}</em>
                <u>
                  <s
                    style={{
                      width: `${entraron > 0 ? Math.round((p.value / entraron) * 100) : 0}%`,
                      background: 'var(--ev)',
                    }}
                  />
                </u>
              </li>
            ))}
          </ul>
        )}
      </section>
      {modulos.has('puerta.escanear') ? (
        <Link href={`/scanner?evento=${encodeURIComponent(eventId)}`} className="btn pri bloque">
          <Glifo nombre="qr-code" peso="bold" tam={20} />
          Escanear en este evento
        </Link>
      ) : null}
    </div>
  );
}

function usePendientes({
  eventId,
  token,
  role,
  organizationId,
  publicado,
  estado,
  vendidos,
  apartados,
  zonas,
  titulo,
}: {
  titulo: string;
  eventId: string;
  token: string;
  role: string | null;
  organizationId: string | null | undefined;
  publicado: boolean;
  estado: string | null;
  vendidos: number;
  apartados: number;
  zonas: number;
}) {
  const ordenes = hasCapability(role, 'orders.view');
  const puedeGestionar = hasCapability(role, 'events.manage');
  const ventana = useMemo(() => {
    const ahora = Math.floor(Date.now() / 60_000) * 60_000;
    return {
      desde: new Date(ahora - 2 * DIA).toISOString(),
      hasta: new Date(ahora - 15 * 60_000).toISOString(),
    };
  }, []);
  const opciones = { enabled: ordenes, retry: false, refetchInterval: 60_000 } as const;
  const clave = ['sistema-ficha', eventId, organizationId] as const;
  const porReembolsar = useQuery({
    queryKey: [...clave, 'por-reembolsar'],
    queryFn: async () =>
      leerOrdenes(
        await adminApi<unknown>(
          `/admin/orders?status=PENDING_REFUND&limit=20&eventId=${eventId}`,
          token
        )
      ),
    ...opciones,
  });
  const reembolsos = useQuery({
    queryKey: [...clave, 'reembolsos'],
    queryFn: async () =>
      leerReembolsos(
        await adminApi<unknown>(
          `/payments/refunds?status=PENDING&limit=20&sort=oldest&eventId=${eventId}`,
          token
        )
      ),
    ...opciones,
  });
  const sinConfirmar = useQuery({
    queryKey: [...clave, 'sin-confirmar', ventana],
    queryFn: async () =>
      leerOrdenes(
        await adminApi<unknown>(
          `/admin/orders?status=PENDING&limit=50&eventId=${eventId}&from=${ventana.desde}&to=${ventana.hasta}`,
          token
        )
      ),
    ...opciones,
  });
  const alertas = useMetricsAlerts({ eventId });
  const paquete = useRecommendationBundle(eventId);

  const lista = useMemo<Pendiente[]>(() => {
    const out: Pendiente[] = armarDecisiones({
      porReembolsar: porReembolsar.data ?? { filas: [], total: 0 },
      reembolsos: reembolsos.data ?? { filas: [], hayMas: false },
      sinRed: 0,
      sinConfirmar: sinConfirmar.data ?? { filas: [], total: 0 },
      zonas: [],
    }).filas.map((d) => {
      const orden =
        d.href.startsWith('/orders/') && d.tipo === 'sin_boletos' ? d.href.slice(8) : null;
      return {
        clave: d.clave,
        icono: d.icono,
        titulo: d.titulo,
        // Dentro de la ficha el nombre del evento sobra.
        detalle: d.detalle.replace(` de ${titulo}`, '').replace(titulo, '').replace(/^ · /, ''),
        monto: d.monto,
        desde: d.desde,
        href: enLaFicha(d.href, eventId),
        ...(orden ? { orden } : {}),
        accion:
          d.tipo === 'reembolso'
            ? 'Revisar reembolso'
            : d.tipo === 'pagos'
              ? 'Ver pagos'
              : 'Ver venta',
      };
    });
    if (!publicado && estado !== 'CANCELLED' && puedeGestionar) {
      out.push({
        clave: 'publicar',
        icono: 'a_atorados',
        titulo: 'Publicar en la tienda',
        detalle: 'Todavía no es visible para el público.',
        monto: null,
        desde: null,
        href: `/events/${eventId}/edit?seccion=publicar`,
        accion: 'Publicar',
      });
    }
    if (zonas === 0 && puedeGestionar) {
      out.push({
        clave: 'zonas',
        icono: 'recintos',
        titulo: 'Agregar zonas y precios',
        detalle: 'Sin zonas no hay nada que vender.',
        monto: null,
        desde: null,
        href: `/events/${eventId}?seccion=zonas`,
        accion: 'Agregar zonas',
      });
    }
    for (const a of (alertas.data?.alerts ?? [])
      .filter((a) => !a.entityId || a.entityId === eventId)
      // Sin ninguna venta, «Aún sin ventas» ya lo dice: el aviso de ritmo bajo sería lo mismo dos veces.
      .filter((a) => !(publicado && vendidos === 0 && a.id.startsWith('pace-')))
      .slice(0, 3)) {
      out.push({
        clave: `alerta-${a.id}`,
        icono:
          a.domain === 'fraud'
            ? 'a_contracargos'
            : a.domain === 'inventory'
              ? 'boletos'
              : 'reportes',
        titulo: (a.title.split(' — ')[0] ?? a.title).trim(),
        detalle: a.suggestedAction ?? '',
        monto: null,
        desde: null,
        href: '/analytics',
        accion: 'Revisar',
      });
    }
    if (publicado && vendidos === 0) {
      out.push({
        clave: 'sin-ventas',
        icono: 'a_atorados',
        titulo: 'Aún sin ventas',
        detalle: 'Revisa precios y canales de venta.',
        monto: null,
        desde: null,
        href: `/events/${eventId}?seccion=canales`,
        accion: 'Ver canales',
      });
    }
    const top = (paquete.data?.recommendations ?? [])
      .filter((r) => r.direction !== 'hold' && r.recommendedPrice !== r.currentPrice)
      .sort((a, b) => Math.abs(b.deltaPercent) - Math.abs(a.deltaPercent))[0];
    if (top) {
      out.push({
        clave: 'precio',
        icono: 'cupones',
        titulo: 'Recomendación de precio',
        detalle: `${top.name || top.zone}: de ${dinero(top.currentPrice)} a ${dinero(top.recommendedPrice)}`,
        monto: null,
        desde: null,
        href: `/pricing?evento=${encodeURIComponent(eventId)}`,
        accion: 'Revisar precio',
      });
    }
    if (apartados > 0 && hasCapability(role, 'inventory.monitor')) {
      out.push({
        clave: 'apartados',
        icono: 'a_atorados',
        titulo: `${ENTERO.format(apartados)} ${apartados === 1 ? 'apartado' : 'apartados'}`,
        detalle: 'Ver quién los tiene y cuándo vencen',
        monto: null,
        desde: null,
        href: `/events/${eventId}?seccion=apartados`,
        accion: 'Ver apartados',
      });
    }
    return out;
  }, [
    porReembolsar.data,
    reembolsos.data,
    sinConfirmar.data,
    alertas.data,
    paquete.data,
    publicado,
    estado,
    puedeGestionar,
    zonas,
    vendidos,
    apartados,
    eventId,
    role,
    titulo,
  ]);

  return {
    lista,
    cargando:
      ordenes && (porReembolsar.isPending || reembolsos.isPending || sinConfirmar.isPending),
    fallo: porReembolsar.isError || reembolsos.isError || sinConfirmar.isError,
    reintentar: () => {
      void porReembolsar.refetch();
      void reembolsos.refetch();
      void sinConfirmar.refetch();
    },
  };
}

/** Dona de lo vendido con la marca de lo esperado a hoy. */
function Anillo({
  pct,
  esperado,
  vendidos,
  total,
}: {
  pct: number;
  esperado: number | null;
  vendidos: number;
  total: number;
}) {
  const t = 246;
  const trazoAncho = 24;
  const m = t / 2;
  const r = (t - trazoAncho) / 2 - 10;
  const c = 2 * Math.PI * r;
  const angulo = ((esperado ?? 0) / 100) * 2 * Math.PI - Math.PI / 2;
  const punto = (radio: number) => ({
    x: m + radio * Math.cos(angulo),
    y: m + radio * Math.sin(angulo),
  });
  const a = punto(r - trazoAncho / 2 - 3);
  const b = punto(r + trazoAncho / 2 + 4);
  const entero = pct > 0 && pct < 1 ? '<1' : String(Math.round(pct));
  return (
    <div className="anr" role="img" aria-label={`${entero} % vendido: ${vendidos} de ${total}`}>
      <svg viewBox={`0 0 ${t} ${t}`} aria-hidden="true">
        <circle
          cx={m}
          cy={m}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,.13)"
          strokeWidth={trazoAncho}
        />
        {pct > 0 ? (
          <circle
            cx={m}
            cy={m}
            r={r}
            fill="none"
            stroke="var(--ev-t)"
            strokeWidth={trazoAncho}
            strokeLinecap="round"
            strokeDasharray={`${(c * pct) / 100} ${c}`}
            transform={`rotate(-90 ${m} ${m})`}
          />
        ) : null}
        {esperado != null ? (
          <>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#0b0b0d"
              strokeWidth={8}
              strokeLinecap="round"
            />
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#f6f0e8"
              strokeWidth={3.5}
              strokeLinecap="round"
            />
            <circle cx={b.x} cy={b.y} r={5} fill="#f6f0e8" stroke="#0b0b0d" strokeWidth={2} />
          </>
        ) : null}
      </svg>
      <div className="tx" aria-hidden="true">
        <b>
          {entero}
          <small> %</small>
        </b>
        <span>
          {ENTERO.format(vendidos)} de {ENTERO.format(total)}
        </span>
      </div>
    </div>
  );
}

/** Ventas acumuladas contra lo esperado (la misma cuenta lineal del API: de cuando se creó a la función). */
function Ritmo({
  dias,
  capas,
  estado,
  vendidos,
  total,
  creado,
  inicio,
  zona,
}: {
  dias: readonly string[];
  capas: readonly { acumulado: readonly number[] }[];
  estado: 'cargando' | 'listo' | 'error';
  /** El mismo número del anillo: la curva termina en él aunque haya boletos sin día de venta (cortesías). */
  vendidos: number;
  total: number;
  creado: string | null;
  inicio: string | null;
  zona: string;
}) {
  const curva = useMemo(
    () =>
      dias.map((_, i) => {
        const suma = capas.reduce((s, c) => s + (c.acumulado[i] ?? 0), 0);
        return i === dias.length - 1 ? Math.max(suma, vendidos) : suma;
      }),
    [dias, capas, vendidos]
  );
  if (estado === 'cargando') {
    return <div className="card hueso ritmo-c" aria-busy="true" aria-label="Cargando ritmo" />;
  }
  const dia = (iso: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date(iso));
  const corto = (d: string) =>
    new Date(`${d}T12:00:00Z`)
      .toLocaleDateString('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' })
      .replace('.', '');
  const funcion = inicio ? dia(inicio) : null;
  const primero = [creado ? dia(creado) : null, dias[0] ?? null].filter(Boolean).sort()[0];
  if (estado === 'error' || !funcion || !primero || !dias.length || total <= 0) {
    return (
      <section className="card ritmo-c">
        <div className="r1">
          <h2>Ritmo de venta</h2>
        </div>
        <p className="sub">
          {estado === 'error'
            ? 'No se pudo leer la venta por día.'
            : 'Todavía no hay ventas que dibujar.'}
        </p>
      </section>
    );
  }
  const ms = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const desde = ms(primero);
  const hasta = Math.max(ms(funcion), ms(dias.at(-1)!), desde + DIA);
  const ancho = 420;
  const alto = 180;
  const tope = Math.max(total, curva.at(-1) ?? 0);
  const x = (d: string) => 36 + ((ms(d) - desde) / (hasta - desde)) * (ancho - 46);
  const y = (v: number) => alto - 22 - (v / tope) * (alto - 34);
  const real = curva
    .map((v, i) => `${i ? 'L' : 'M'}${x(dias[i]!).toFixed(1)} ${y(v).toFixed(1)}`)
    .join('');
  const ult = { x: x(dias.at(-1)!), y: y(curva.at(-1) ?? 0) };
  const sinEsperado = !creado;
  // La lectura en palabras: cuánto se lleva contra la línea punteada, a hoy.
  const llevados = curva.at(-1) ?? 0;
  const deberia = Math.round(
    Math.min(1, Math.max(0, (ms(dias.at(-1)!) - desde) / (hasta - desde))) * total
  );
  const dif = llevados - deberia;
  return (
    <section className="card ritmo-c">
      <div className="r1">
        <h2>Ritmo de venta</h2>
        <span className="leg">
          <i className="v" />
          Vendidos
          {sinEsperado ? null : (
            <>
              <i className="e" />
              Esperado
            </>
          )}
        </span>
      </div>
      <p className="lectura">
        <b>
          {sinEsperado
            ? `${ENTERO.format(llevados)} de ${ENTERO.format(total)} boletos`
            : dif === 0
              ? 'Al ritmo esperado'
              : `${ENTERO.format(Math.abs(dif))} ${Math.abs(dif) === 1 ? 'boleto' : 'boletos'} ${dif > 0 ? 'arriba' : 'abajo'} de lo esperado`}
        </b>
        {sinEsperado ? null : (
          <span>
            Llevas {ENTERO.format(llevados)}; a hoy se esperaban {ENTERO.format(deberia)}.
          </span>
        )}
      </p>
      <svg
        viewBox={`0 0 ${ancho} ${alto}`}
        role="img"
        aria-label={`Ritmo de venta: ${curva.at(-1) ?? 0} vendidos al ${corto(dias.at(-1)!)}`}
      >
        {[0, Math.round(tope / 2), tope].map((v) => (
          <g key={v}>
            <line x1={36} x2={ancho - 10} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={0} y={y(v) + 4} className="eje">
              {ENTERO.format(v)}
            </text>
          </g>
        ))}
        {sinEsperado ? null : (
          <path
            d={`M${x(primero).toFixed(1)} ${y(0).toFixed(1)}L${x(funcion).toFixed(1)} ${y(total).toFixed(1)}`}
            fill="none"
            stroke="var(--tx-3)"
            strokeWidth={2}
            strokeDasharray="4 5"
          />
        )}
        <path
          d={real}
          fill="none"
          stroke="var(--ev)"
          strokeWidth={3.2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={ult.x}
          cy={ult.y}
          r={5.5}
          fill="var(--ev)"
          stroke="var(--card)"
          strokeWidth={2.5}
        />
        <text
          x={Math.max(96, ult.x - 10)}
          y={Math.max(14, ult.y - 10)}
          className="eje marca"
          textAnchor="end"
        >
          {ENTERO.format(curva.at(-1) ?? 0)}
        </text>
        <text x={x(primero)} y={alto - 4} className="eje">
          {corto(primero)}
        </text>
        <text x={ancho - 8} y={alto - 4} className="eje" textAnchor="end">
          función {corto(funcion)}
        </text>
      </svg>
    </section>
  );
}

/** Todo lo demás del evento: las secciones que no son pestaña y las acciones de la cabecera de siempre. */
function Acciones({
  eventId,
  titulo,
  role,
  seriesId,
  tienda,
  borrador,
  onCerrar,
}: {
  eventId: string;
  titulo: string;
  role: string | null;
  seriesId: string | null;
  tienda: string | null;
  borrador: boolean;
  onCerrar: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  const gestiona = hasCapability(role, 'events.manage');
  const [vista, setVista] = useState(false);
  const { main, more } = eventItems(eventId);
  // «Edición» pide lo mismo que la pestaña Ajustes; Ventas y Acceso se abren dentro de la ficha.
  const todas = [...main, ...more]
    .filter((i) => i.id !== 'evento' && canSeeItem(role, i) && (i.id !== 'edicion' || gestiona))
    .map((i) =>
      i.id === 'ordenes-evento'
        ? { ...i, href: `/events/${eventId}?vista=ventas` }
        : i.id === 'puerta-evento'
          ? { ...i, href: `/events/${eventId}?vista=acceso` }
          : i
    );
  const extra: { id: string; label: string; href: string; otra?: boolean }[] = [];
  if (borrador && gestiona) {
    extra.push({
      id: 'publicar',
      label: 'Publicar',
      href: `/events/${eventId}/edit?seccion=publicar`,
    });
  }
  // Vender es de la taquilla: a quien no vende no se le ofrece. Es la otra mitad del sistema: misma pestaña.
  if (!borrador && hasCapability(role, 'boxoffice.operate')) {
    extra.push({
      id: 'taquilla',
      label: 'Vender en taquilla',
      href: `${TAQUILLA_URL}/venta?eventId=${encodeURIComponent(eventId)}`,
      otra: true,
    });
  }
  if (gestiona) {
    extra.push({ id: 'arte', label: 'Arte del evento', href: `/events/${eventId}/arte` });
    if (seriesId) {
      extra.push({ id: 'fechas', label: 'Administrar fechas', href: `/events/series/${seriesId}` });
    }
  }

  const agregarFecha = () => {
    setOcupado(true);
    setError(null);
    datesFromEvent(eventId)
      .then((r) => window.location.assign(`/events/series/${r.seriesId}?agregar=1`))
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'No se pudo abrir.');
        setOcupado(false);
      });
  };

  const fila = (label: string): ReactNode => (
    <>
      <span className="tx">
        <b>{label}</b>
      </span>
      <Glifo nombre="caret-right" peso="bold" tam={16} />
    </>
  );

  if (vista && tienda) {
    return <VistaTienda url={tienda} titulo={titulo} onCerrar={() => setVista(false)} />;
  }

  return (
    <div className="velo" onClick={onCerrar}>
      <div
        className="card buscador"
        role="dialog"
        aria-modal="true"
        aria-label={`Más de ${titulo}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="enc">
          <h2>{titulo}</h2>
          <button type="button" className="circ" aria-label="Cerrar" onClick={onCerrar} autoFocus>
            <Glifo nombre="x" peso="bold" tam={20} />
          </button>
        </div>
        <ul>
          {extra.map((i) => (
            <li key={i.id}>
              {i.otra ? (
                <a href={i.href} className="fila">
                  {fila(i.label)}
                </a>
              ) : (
                <Link href={i.href} className="fila">
                  {fila(i.label)}
                </Link>
              )}
            </li>
          ))}
          {tienda ? (
            <li>
              <button type="button" className="fila" onClick={() => setVista(true)}>
                {fila('Ver en la tienda')}
              </button>
            </li>
          ) : null}
          {gestiona && !seriesId ? (
            <li>
              <button type="button" className="fila" disabled={ocupado} onClick={agregarFecha}>
                {fila(ocupado ? 'Abriendo…' : 'Agregar otra fecha')}
              </button>
            </li>
          ) : null}
          {todas.map((i) => (
            <li key={i.id}>
              <Link href={i.href} className="fila" onClick={onCerrar}>
                {fila(i.label)}
              </Link>
            </li>
          ))}
        </ul>
        {error ? (
          <p className="aviso mal" role="alert">
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
