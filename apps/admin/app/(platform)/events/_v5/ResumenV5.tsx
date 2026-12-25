'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { eventTimeZone, zoneMismatch } from '@boletera/shared';
import { V4Icon, V4Skeleton } from '@boletera/ui';
import type { EventHub } from '@/lib/platform-api';
import { hasCapability } from '@/lib/permissions';
import { matizDeEvento } from '../../_listas/EventoArte';
import { MapaOcupacion } from '../../_v5/MapaOcupacion';
import { PanelOcupacion } from '../../_v5/PanelOcupacion';
import { entero } from '../../_v5/numeros';
import { useEventoVivo } from '../../_v5/useEventoVivo';
import { asRecord, readNumber, readString } from '../_ticket/read';
import { colorCapa } from './GraficaAcumulada';
import { LoQueSigue } from './LoQueSigue';
import { VentasRecientes } from './OtrosEvento';
import { PestanasEvento } from './PestanasEvento';
import { PortadaEvento } from './PortadaEvento';
import { useVentaPorZona } from './useVentaPorZona';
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
  // Zona resaltada en el plano: la que el cursor señala en la tabla; si no, la más cara (maqueta: VIP).
  const [zonaSobre, setZonaSobre] = useState<string | null>(null);
  const zonaCara = useMemo(
    () => [...vivo.zonas].sort((a, b) => b.precio - a.precio)[0] ?? null,
    [vivo.zonas]
  );
  const zonaResaltada = vivo.zonas.find((z) => z.id === zonaSobre) ?? zonaCara;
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

      <div className={s.dosColInv}>
        {vivo.estado === 'cargando' ? (
          <section className={s.tarjeta} aria-busy="true" aria-label="Cargando zonas">
            <V4Skeleton height={320} radius={14} />
          </section>
        ) : (
          <ZonasEvento
            zonas={vivo.zonas}
            venta={venta}
            colores={colores}
            eventId={eventId}
            onSenalar={setZonaSobre}
          />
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

      <div className={`${s.dosColInv} ${s.filaPlano}`}>
        <section className={`${s.tarjeta} ${s.tarjetaFlex}`} aria-labelledby="plano-titulo">
          <header className={s.tarjetaCabeza}>
            <div>
              <h2 id="plano-titulo">{vivo.mapa ? 'Plano' : 'Ocupación'}</h2>
              <p className={s.sub}>
                {entero(vendidos)} de {entero(total)} {vivo.mapa ? 'lugares ocupados' : 'boletos'}
                {pct > 0 ? ` · ${pct < 1 ? '<1' : Math.round(pct)} %` : ''}
              </p>
            </div>
            {puedeInventario ? (
              <Link href={`/events/${eventId}?seccion=apartados`} className={s.enlaceOro}>
                {vivo.mapa ? 'Abrir plano' : 'Inventario'} <span aria-hidden="true">›</span>
              </Link>
            ) : null}
          </header>
          {vivo.estado === 'error' ? (
            <p className={s.mapaError} role="alert">
              No se pudo leer el inventario. Vuelve a intentarlo en un momento.
            </p>
          ) : vivo.mapa ? (
            <div className={s.planoCaja}>
              <MapaOcupacion
                mapa={vivo.mapa}
                estados={vivo.estados}
                ofertaDe={vivo.ofertaDe}
                resaltar={zonaResaltada?.id ?? null}
                matiz={matiz}
                altoMax={movil ? 260 : 420}
                descripcion={`Plano de ${titulo}: ${entero(vendidos)} de ${entero(total)} lugares ocupados.`}
              />
            </div>
          ) : vivo.estado === 'cargando' ? (
            <V4Skeleton height={300} radius={14} />
          ) : (
            <div className={s.planoCaja} data-evento="" style={{ ['--v4-ev-h' as string]: matiz }}>
              <PanelOcupacion vivo={vivo} matiz={matiz} sinEncabezado maxZonas={4} />
            </div>
          )}
          {vivo.mapa ? (
            <p className={s.planoLeyenda}>
              <span>
                <i data-l="libre" aria-hidden="true" />
                Libre
              </span>
              <span>
                <i data-l="vendido" aria-hidden="true" />
                Ocupado
              </span>
              {zonaResaltada && vivo.ofertaDe ? (
                <span>
                  <i data-l="resalte" aria-hidden="true" />
                  {zonaResaltada.nombre}
                </span>
              ) : null}
            </p>
          ) : null}
        </section>
        {puedeOrdenes ? (
          <VentasRecientes eventId={eventId} zona={zona} />
        ) : (
          <section className={s.tarjeta}>
            <header className={s.tarjetaCabeza}>
              <h2>Últimas órdenes</h2>
            </header>
            <p className={s.vacio}>Sin acceso para tu rol.</p>
          </section>
        )}
      </div>
    </div>
  );
}
