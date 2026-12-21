'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { eventTimeZone, zoneMismatch } from '@boletera/shared';
import { V4Icon, V4Skeleton } from '@boletera/ui';
import type { EventHub } from '@/lib/platform-api';
import { hasCapability } from '@/lib/permissions';
import { useMetricsTimeseries } from '@/lib/queries/metrics';
import { matizDeEvento } from '../../_listas/EventoArte';
import { PanelOcupacion } from '../../_v5/PanelOcupacion';
import { entero } from '../../_v5/numeros';
import { useEventoVivo } from '../../_v5/useEventoVivo';
import { asRecord, readNumber, readString } from '../_ticket/read';
import { colorCapa, GraficaAcumulada } from './GraficaAcumulada';
import { LoQueSigue } from './LoQueSigue';
import { FichaEvento, PorCanal, VentasRecientes } from './OtrosEvento';
import { PestanasEvento } from './PestanasEvento';
import { PortadaEvento } from './PortadaEvento';
import { useVentaPorZona, type CapaVenta } from './useVentaPorZona';
import { useMovil } from './util';
import { ZonasEvento } from './ZonasEvento';
import s from './resumen.module.scss';

type Props = {
  event: unknown;
  hub: EventHub;
  eventId: string;
  token: string;
  role: string | null | undefined;
};

function useAhora(): number | null {
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => {
    setAhora(Date.now());
    const id = window.setInterval(() => setAhora(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return ahora;
}

const MES = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Si la matriz de ventas no se pudo leer, la curva sale de la serie diaria de boletos (una sola capa). */
function SerieTotal({
  eventId,
  capacidad,
  matiz,
  desde,
}: {
  eventId: string;
  capacidad: number;
  matiz: number;
  desde: string | null;
}) {
  const rango = useMemo(() => {
    const hasta = new Date();
    const piso = new Date(hasta.getTime() - 90 * 86_400_000);
    const creado = desde ? new Date(desde) : null;
    const ini = creado && !Number.isNaN(creado.getTime()) && creado > piso ? creado : piso;
    return { from: ini.toISOString(), to: hasta.toISOString() };
  }, [desde]);
  const q = useMetricsTimeseries({
    eventId,
    metric: 'tickets',
    granularity: 'day',
    from: rango.from,
    to: rango.to,
  });
  const puntos = q.data?.series[0]?.points ?? [];
  const serie = useMemo(() => {
    let acc = 0;
    const dias = puntos.map((p) => String(p.bucket).slice(0, 10));
    const acumulado = puntos.map((p) => (acc += p.value));
    const capa: CapaVenta = { id: 'total', nombre: 'Boletos', acumulado, total: acc };
    return { dias, capas: [capa] };
  }, [puntos]);
  if (q.isPending) return <V4Skeleton height={300} radius={14} />;
  if (q.error)
    return (
      <p className={s.vacio}>No se pudo leer la venta por día. Intenta de nuevo en un momento.</p>
    );
  if (serie.dias.length < 2) return <p className={s.vacio}>Aún no hay venta acumulada por día.</p>;
  return (
    <GraficaAcumulada
      dias={serie.dias}
      capas={serie.capas}
      capacidad={capacidad}
      matiz={matiz}
      descripcion={`Boletos vendidos acumulados: ${entero(serie.capas[0]!.total)}`}
    />
  );
}

/** Resumen del evento en el lenguaje v5: portada con cifras, venta acumulada, plano de ocupación, zonas y lo que sigue. */
export function ResumenV5({ event, hub, eventId, token, role }: Props) {
  const row = asRecord(event);
  const venueZona = { timezone: readString(asRecord(row.venue).timezone) };
  const zona = eventTimeZone({ timezone: readString(row.timezone), venue: venueZona });
  // La zona guardada en el evento manda; si no equivale a la del recinto solo se avisa (la hora de boletos vendidos está impresa).
  const desajusteZona = zoneMismatch({
    timezone: readString(row.timezone),
    venue: venueZona,
    startsAt: readString(row.startsAt),
  });
  const titulo = readString(row.title) ?? 'Evento';
  const matiz = matizDeEvento(row.artwork);
  const ahora = useAhora();
  const movil = useMovil();

  const puedeMetricas = hasCapability(role, 'dashboard.view');
  const puedeOrdenes = hasCapability(role, 'orders.view');
  const puedePrecios = hasCapability(role, 'events.view') && puedeMetricas;
  const puedeAplicar = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const puedeInventario = hasCapability(role, 'inventory.monitor');
  const puedeGestionar = hasCapability(role, 'events.manage');

  const vivo = useEventoVivo(token, eventId);
  const venta = useVentaPorZona(token, eventId, puedeMetricas);

  // Cifras: las de la ficha del evento al instante; las de disponibilidad en cuanto llegan.
  const hubTotal = hub.inventory.total || readNumber(row.totalCapacity) || 0;
  const hubVendidos = hub.inventory.sold ?? 0;
  const listo = vivo.estado === 'listo' && vivo.total > 0;
  const total = listo ? vivo.total : hubTotal;
  const vendidos = listo ? vivo.vendidos : hubVendidos;
  const libres = listo
    ? vivo.libres
    : Math.max(0, hubTotal - hubVendidos - (hub.inventory.held ?? 0));
  const pct = total > 0 ? (vendidos / total) * 100 : 0;
  const bruto = (hub.channels ?? []).reduce(
    (a, c) => a + (Number(c._sum.totalAmount ?? 0) || 0),
    0
  );
  const ingresos = hub.channels ? bruto : null;

  const colores = useMemo(() => {
    const m: Record<string, string> = {};
    venta.capas.forEach((c, k) => {
      if (c.id !== '__otras') m[c.id] = colorCapa(matiz, k, venta.capas.length);
    });
    return m;
  }, [venta.capas, matiz]);

  const primerDia = venta.dias[1] ?? venta.dias[0] ?? null;
  const subtitulo =
    venta.estado === 'listo' && venta.capas.length > 0 && primerDia
      ? `${entero(venta.total)} boletos desde el ${MES.format(new Date(`${primerDia}T00:00:00Z`))} · cada capa es una zona`
      : 'Boletos vendidos por día, acumulado';

  return (
    <div className={s.pagina}>
      <nav className={s.ruta} aria-label="Ruta">
        <Link href="/events">Eventos</Link>
        <V4Icon name="caret-right" size={13} />
        <span title={titulo}>{titulo}</span>
      </nav>

      <PortadaEvento
        event={event}
        eventId={eventId}
        token={token}
        vendidos={vendidos}
        total={total}
        libres={libres}
        pct={pct}
        ingresos={ingresos}
        ahora={ahora}
        puedeGestionar={puedeGestionar}
        puedeOrdenes={puedeOrdenes}
        puedeInventario={puedeInventario}
      />

      {desajusteZona ? (
        <p className={s.avisoZona} role="note">
          <V4Icon name="warning" size={18} />
          <span>{desajusteZona.message}</span>
          {puedeGestionar ? (
            <Link href={`/events/${eventId}/edit?seccion=horarios`} className={s.enlaceFlecha}>
              Revisar en Horarios
            </Link>
          ) : null}
        </p>
      ) : null}

      <PestanasEvento eventId={eventId} role={role} />

      <div className={s.dosCol}>
        <section className={`${s.tarjeta} ${s.tarjetaFlex}`} aria-labelledby="venta-titulo">
          <header className={s.tarjetaCabeza}>
            <div>
              <h2 id="venta-titulo">Venta acumulada</h2>
              <p className={s.sub}>{subtitulo}</p>
            </div>
            {total > 0 ? (
              <span className={s.chipOk}>
                {pct > 0 && pct < 1 ? '<1' : Math.round(pct)} % del aforo
              </span>
            ) : null}
          </header>
          {!puedeMetricas ? (
            <p className={s.vacio}>Sin acceso para tu rol.</p>
          ) : venta.estado === 'cargando' ? (
            <V4Skeleton height={300} radius={14} />
          ) : venta.estado === 'error' ? (
            <SerieTotal
              eventId={eventId}
              capacidad={total}
              matiz={matiz}
              desde={readString(row.createdAt)}
            />
          ) : venta.capas.length === 0 ? (
            <p className={s.vacio}>
              Aún no hay ventas de este evento. La curva aparece con la primera.
            </p>
          ) : (
            <GraficaAcumulada
              dias={venta.dias}
              capas={venta.capas}
              capacidad={total}
              matiz={matiz}
              descripcion={`Boletos vendidos acumulados por zona: ${entero(venta.total)}${total ? ` de un aforo de ${entero(total)}` : ''}.`}
            />
          )}
        </section>

        <section
          className={s.mapa}
          aria-labelledby="mapa-titulo"
          data-evento=""
          style={{ ['--v4-ev-h' as string]: matiz }}
        >
          <header className={s.mapaCabeza}>
            <div>
              <h2 id="mapa-titulo">Mapa de ocupación</h2>
              <p>
                {entero(vendidos)} de {entero(total)} {vivo.mapa ? 'asientos' : 'boletos'}
              </p>
            </div>
            {puedeInventario ? (
              <Link href={`/events/${eventId}?seccion=apartados`} className={s.enlaceClaro}>
                {vivo.mapa ? 'Plano' : 'Inventario'}
                <V4Icon name="arrow-right" size={15} />
              </Link>
            ) : null}
          </header>
          {vivo.estado === 'error' ? (
            <p className={s.mapaError} role="alert">
              No se pudo leer el inventario. Vuelve a intentarlo en un momento.
            </p>
          ) : (
            <PanelOcupacion vivo={vivo} matiz={matiz} sinEncabezado maxZonas={movil ? 2 : 4} />
          )}
        </section>
      </div>

      <div className={s.dosColInv}>
        {vivo.estado === 'cargando' ? (
          <section className={s.tarjeta} aria-busy="true" aria-label="Cargando zonas">
            <V4Skeleton height={320} radius={14} />
          </section>
        ) : (
          <ZonasEvento zonas={vivo.zonas} venta={venta} colores={colores} eventId={eventId} />
        )}
        <LoQueSigue
          event={row}
          eventId={eventId}
          vendidos={vendidos}
          puedeGestionar={puedeGestionar}
          puedeMetricas={puedeMetricas}
          puedePrecios={puedePrecios}
          puedeAplicar={puedeAplicar}
        />
      </div>

      <div className={s.tresCol}>
        <PorCanal hub={hub} />
        {puedeOrdenes ? (
          <VentasRecientes eventId={eventId} zona={zona} />
        ) : (
          <section className={s.tarjeta}>
            <header className={s.tarjetaCabeza}>
              <h2>Ventas recientes</h2>
            </header>
            <p className={s.vacio}>Sin acceso para tu rol.</p>
          </section>
        )}
        <FichaEvento row={row} zona={zona} />
      </div>
    </div>
  );
}
