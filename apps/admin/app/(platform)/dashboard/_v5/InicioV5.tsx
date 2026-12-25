'use client';

// Inicio del panel (maqueta «Inicio» de la propuesta, 24-12): la siguiente función con lo que queda por zona, las
// ventas del periodo con sus últimas órdenes, lo que hay que atender, el plano de ocupación y la taquilla.
// La gráfica, los canales, el ritmo y la lista de eventos por venir viven en Analítica y en Eventos.

import Link from 'next/link';
import { useMemo } from 'react';
import { V4Skeleton } from '@boletera/ui';
import { useZReports } from '@/lib/queries/reports';
import { TAQUILLA_URL, WEB_URL } from '@/lib/web-url';
import { EventoArte, matizDeEvento } from '../../_listas/EventoArte';
import { pesos } from '../../_listas/dinero';
import { IconoModulo } from '../../_v5/IconoModulo';
import { MapaOcupacion } from '../../_v5/MapaOcupacion';
import { diasHasta, entero } from '../../_v5/numeros';
import type { EventoVivo } from '../../_v5/useEventoVivo';
import { DEVUELTA } from '../../orders/_v4/ordenes';
import { channelRows, recentOrders } from '../_lib/derive';
import type { DashboardData } from '../_lib/use-dashboard-data';
import { channelLabel, orderStatusLabel } from '../format';
import type { buildDashboardRange } from '../range';
import type { EventoProximo } from './eventos';
import s from './inicio.module.scss';

const ZONA = 'America/Mexico_City';
const FECHA = new Intl.DateTimeFormat('es-MX', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: ZONA,
});
const HORA = new Intl.DateTimeFormat('es-MX', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: ZONA,
});
const CORTA = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: ZONA,
});
const PCT = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });

function mayuscula(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function cuandoLargo(iso: string): string {
  const d = new Date(iso);
  return `${mayuscula(FECHA.format(d))} · ${HORA.format(d)}`;
}

function corta(iso: string): string {
  return CORTA.format(new Date(iso)).replace('.', '');
}

function faltanTexto(dias: number): string {
  if (dias <= 0) return 'Hoy';
  if (dias === 1) return 'Mañana';
  return `Faltan ${entero(dias)} días`;
}

type Rango = ReturnType<typeof buildDashboardRange>;

export function Tarjeta({
  id: idTarjeta,
  titulo,
  enlace,
  extra,
  children,
  className,
}: {
  id?: string;
  titulo: string;
  enlace?: { href: string; texto: string; fuera?: boolean } | null;
  extra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = `t-${titulo.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <section
      id={idTarjeta}
      className={className ? `${s.tarjeta} ${className}` : s.tarjeta}
      aria-labelledby={id}
    >
      <header className={s.cab}>
        <h2 id={id}>{titulo}</h2>
        {extra}
        {enlace ? (
          enlace.fuera ? (
            <a href={enlace.href} target="_blank" rel="noreferrer" className={s.enlace}>
              {enlace.texto} <span aria-hidden="true">›</span>
            </a>
          ) : (
            <Link href={enlace.href} className={s.enlace}>
              {enlace.texto} <span aria-hidden="true">›</span>
            </Link>
          )
        ) : null}
      </header>
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ siguiente función

export function SiguienteFuncion({
  evento,
  vivo,
  puedeAbrir,
}: {
  evento: EventoProximo;
  vivo: EventoVivo;
  puedeAbrir: boolean;
}) {
  const dias = Math.max(0, diasHasta(evento.startsAt, Date.now()));
  const total = vivo.total || evento.capacidad;
  const vendidos = vivo.total ? vivo.vendidos : evento.vendidos;
  const pct = total > 0 ? (vendidos / total) * 100 : 0;
  // Primero las zonas que ya venden (más vendidas arriba); si ninguna vende, las de mayor aforo. Las demás se cuentan.
  const zonas = [...vivo.zonas]
    .sort((a, b) => b.vendidos - a.vendidos || b.total - a.total)
    .slice(0, 4);
  const otras = Math.max(0, vivo.zonas.length - zonas.length);
  const tienda = evento.publicado && evento.slug ? `${WEB_URL}/events/${evento.slug}` : null;
  const abrir = `/events/${evento.id}`;

  return (
    <Tarjeta
      titulo="Siguiente función"
      className={s.o1}
      enlace={puedeAbrir ? { href: abrir, texto: 'Abrir evento' } : null}
    >
      <div className={s.fun}>
        <div className={s.poster}>
          <EventoArte
            artwork={evento.artwork}
            imagen={evento.imagen}
            variante="poster"
            sizes="(max-width: 720px) 92vw, 150px"
            ancho={300}
          />
        </div>
        <div className={s.funTexto}>
          <span className={s.chip}>{faltanTexto(dias)}</span>
          <h3 className={s.funTitulo}>{evento.title}</h3>
          <p className={s.meta}>
            {cuandoLargo(evento.startsAt)}
            {evento.recinto ? ` · ${evento.recinto}` : ''}
          </p>
          <div className={s.ocup}>
            <p className={s.ocupLinea}>
              <span>
                <b>{entero(vendidos)}</b> de {entero(total)} lugares ocupados
              </span>
              <span>{PCT.format(pct)} %</span>
            </p>
            <div
              className={s.barra}
              role="progressbar"
              aria-label="Lugares ocupados"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
            >
              <i
                style={{ width: `${Math.min(100, pct)}%` }}
                data-cero={vendidos === 0 ? '' : undefined}
              />
            </div>
          </div>
          {zonas.length > 1 ? (
            <>
              <p className={s.zt}>
                Libres por zona
                {otras > 0 ? ` · ${otras} zona${otras === 1 ? '' : 's'} más en el evento` : ''}
              </p>
              <ul className={s.zonas}>
                {zonas.map((z) => (
                  <li key={z.id}>
                    <span title={z.nombre}>{z.nombre}</span>
                    <b>{entero(z.libres)}</b>
                    <small>de {entero(z.total)}</small>
                  </li>
                ))}
              </ul>
            </>
          ) : vivo.estado === 'cargando' ? (
            <V4Skeleton height={66} radius={12} />
          ) : null}
          <div className={s.acc}>
            {puedeAbrir ? (
              <Link href={abrir} className={s.btnPrim}>
                Abrir evento
              </Link>
            ) : null}
            <a
              href={`${TAQUILLA_URL}/venta?eventId=${encodeURIComponent(evento.id)}`}
              target="_blank"
              rel="noreferrer"
              className={s.btn}
            >
              Vender en taquilla
            </a>
            {tienda ? (
              <a href={tienda} target="_blank" rel="noreferrer" className={s.btn}>
                Ver en la tienda
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </Tarjeta>
  );
}

// ------------------------------------------------------------------ ventas

const SIN_COMPLETAR = new Set(['PENDING', 'FAILED', 'CANCELLED', 'EXPIRED']);

function iconoDeOrden(channel: string, monto: number) {
  const c = channel.toUpperCase();
  if (c === 'COURTESY' || monto === 0) return 'cortesia' as const;
  if (c === 'TAQUILLA') return 'vender' as const;
  return 'ordenes' as const;
}

export function VentasResumen({
  data,
  rango,
  puedeOrdenes,
}: {
  data: DashboardData;
  rango: Rango;
  puedeOrdenes: boolean;
}) {
  const k = data.executive.data?.kpis;
  const cargando = data.executive.isPending && !k;
  const desde = Date.parse(rango.from);
  const recientes = recentOrders(data.overview.data, 50);
  const delPeriodo = recientes.filter((o) => Date.parse(o.createdAt) >= desde);
  // Una cancelada con el dinero devuelto sí se cobró: no es un pago sin completar.
  const sinCompletar = delPeriodo.filter((o) => SIN_COMPLETAR.has(o.status) && !o.devolucion);
  const canceladas = sinCompletar.filter(
    (o) => o.status === 'CANCELLED' || o.status === 'EXPIRED'
  ).length;
  const fallidas = sinCompletar.filter((o) => o.status === 'FAILED').length;
  const pendientes = sinCompletar.filter((o) => o.status === 'PENDING').length;
  const desglose = [
    canceladas ? `${entero(canceladas)} cancelado${canceladas === 1 ? '' : 's'}` : null,
    fallidas ? `${entero(fallidas)} fallido${fallidas === 1 ? '' : 's'}` : null,
    pendientes ? `${entero(pendientes)} en espera` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const filas = delPeriodo.slice(0, 3);
  const cobrado = k ? k.grossRevenue.value : 0;
  const ordenes = k ? k.ordersCompleted.value : 0;
  const titulo = rango.key === 'today' ? 'Ventas · hoy' : `Ventas · ${rango.label.toLowerCase()}`;

  return (
    <Tarjeta
      titulo={titulo}
      className={s.o3}
      enlace={puedeOrdenes ? { href: '/orders', texto: 'Ver órdenes' } : null}
    >
      {cargando ? (
        <V4Skeleton height={92} radius={12} />
      ) : (
        <dl className={s.dinero}>
          <div>
            <dt>Cobrado</dt>
            <dd>{k ? pesos(cobrado) : '—'}</dd>
            <small>
              {!k
                ? 'sin datos'
                : ordenes > 0
                  ? `en ${entero(ordenes)} ${ordenes === 1 ? 'orden' : 'órdenes'} pagada${ordenes === 1 ? '' : 's'}`
                  : 'sin ventas pagadas'}
            </small>
          </div>
          <div>
            <dt>Boletos emitidos</dt>
            <dd>{k ? entero(k.ticketsSold.value) : '—'}</dd>
            <small>{k && k.ticketsSold.value > 0 ? 'incluye cortesías' : 'ninguno todavía'}</small>
          </div>
          <div>
            <dt>Pagos sin completar</dt>
            <dd>{entero(sinCompletar.length)}</dd>
            <small>{desglose || 'ninguno'}</small>
          </div>
        </dl>
      )}
      {data.overview.isPending && !data.overview.data ? (
        <div className={s.lista}>
          <V4Skeleton height={48} radius={12} />
        </div>
      ) : filas.length === 0 ? (
        <p className={s.vacio}>No hubo órdenes en este periodo.</p>
      ) : (
        <ul className={s.lista}>
          {filas.map((o) => {
            const monto = Number(o.totalAmount) || 0;
            const contenido = (
              <>
                <IconoModulo id={iconoDeOrden(o.channel, monto)} size={34} className={s.ic} />
                <span className={s.tx}>
                  <b title={o.eventTitle}>{o.eventTitle}</b>
                  <small>
                    {channelLabel(o.channel)} · {corta(o.createdAt)} · {o.publicId}
                  </small>
                </span>
                <span className={s.v}>
                  {pesos(monto)}
                  <small data-estado={o.status}>
                    {o.devolucion ? DEVUELTA.label : orderStatusLabel(o.status)}
                  </small>
                </span>
              </>
            );
            return (
              <li key={o.publicId}>
                {puedeOrdenes ? (
                  <Link href={`/orders/${o.publicId}`} className={s.fila}>
                    {contenido}
                  </Link>
                ) : (
                  <div className={s.fila}>{contenido}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Tarjeta>
  );
}

// ------------------------------------------------------------------ lugares ocupados

export function LugaresOcupados({
  evento,
  vivo,
  puedeAbrir,
}: {
  evento: EventoProximo;
  vivo: EventoVivo;
  puedeAbrir: boolean;
}) {
  const matiz = matizDeEvento(evento.artwork);
  const total = vivo.total || evento.capacidad;
  const vendidos = vivo.total ? vivo.vendidos : evento.vendidos;
  const sub =
    vendidos === 0
      ? 'Todo libre · cada punto es una butaca'
      : `${entero(vendidos)} de ${entero(total)} vendidos · cada punto es una butaca`;
  if (vivo.mapaListo && !vivo.mapa) return null;
  return (
    <Tarjeta
      titulo="Lugares ocupados"
      className={`${s.crece} ${s.o4}`}
      enlace={
        puedeAbrir ? { href: `/events/${evento.id}?seccion=apartados`, texto: 'Abrir plano' } : null
      }
    >
      <p className={s.sub}>{sub}</p>
      <div className={s.mapa}>
        {vivo.mapa ? (
          <MapaOcupacion
            mapa={vivo.mapa}
            estados={vivo.estados}
            matiz={matiz}
            altoMax={230}
            descripcion={`Plano de ${evento.title}: ${sub}.`}
          />
        ) : vivo.estado === 'error' ? (
          <p className={s.mapaNota}>No se pudo leer el plano.</p>
        ) : (
          <V4Skeleton height="100%" radius={12} />
        )}
      </div>
      {vivo.mapa ? (
        <p className={s.leyenda}>
          <span>
            <i data-l="libre" aria-hidden="true" />
            Libre
          </span>
          <span>
            <i data-l="vendido" aria-hidden="true" />
            Vendido
          </span>
        </p>
      ) : null}
    </Tarjeta>
  );
}

// ------------------------------------------------------------------ taquilla

type ZReport = {
  sessionId: string;
  terminalName?: string;
  endedAt?: string;
};

export function TaquillaResumen({
  data,
  orgId,
  rango,
}: {
  data: DashboardData;
  orgId: string | null;
  rango: Rango;
}) {
  const z = useZReports(orgId);
  const fila = channelRows(data.executive.data?.revenueByChannel).find(
    (r) => r.key.toUpperCase() === 'TAQUILLA'
  );
  const terminales = data.overview.data?.taquillaTerminals ?? 0;
  const ultimo = useMemo(() => {
    const lista = ((z.data ?? []) as ZReport[]).filter((r) => r.endedAt);
    lista.sort((a, b) => Date.parse(b.endedAt!) - Date.parse(a.endedAt!));
    return lista[0] ?? null;
  }, [z.data]);
  const periodo = rango.key === 'today' ? 'hoy' : 'en el periodo';

  return (
    <Tarjeta
      titulo="Taquilla"
      className={`${s.o5} ${s.envuelve}`}
      enlace={{ href: TAQUILLA_URL, texto: 'Abrir taquilla', fuera: true }}
    >
      <ul className={s.lista}>
        <li className={s.fila}>
          <IconoModulo id="vender" size={34} className={s.ic} />
          <span className={s.tx}>
            <b>
              {fila && fila.revenue > 0
                ? `${pesos(fila.revenue)} vendidos ${periodo}`
                : `Sin ventas en taquilla ${periodo}`}
            </b>
            <small>
              {fila && fila.orders > 0
                ? `${entero(fila.orders)} ${fila.orders === 1 ? 'orden' : 'órdenes'} · `
                : ''}
              {terminales > 0
                ? `${entero(terminales)} caja${terminales === 1 ? '' : 's'} dada${terminales === 1 ? '' : 's'} de alta`
                : 'Ninguna caja dada de alta'}
            </small>
          </span>
        </li>
        <li className={s.fila}>
          <IconoModulo id="reportes" size={34} className={s.ic} />
          <span className={s.tx}>
            <b>Último corte de caja</b>
            <small>
              {z.isPending && orgId
                ? 'Leyendo…'
                : ultimo
                  ? `${ultimo.terminalName ?? 'Caja'} · ${corta(ultimo.endedAt!)}`
                  : 'Todavía no hay cortes'}
            </small>
          </span>
        </li>
      </ul>
    </Tarjeta>
  );
}
