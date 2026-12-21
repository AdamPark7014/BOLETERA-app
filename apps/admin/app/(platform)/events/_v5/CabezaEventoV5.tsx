'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { V4Icon } from '@boletera/ui';
import type { EventHub } from '@/lib/platform-api';
import { hasCapability } from '@/lib/permissions';
import { useEventoVivo } from '../../_v5/useEventoVivo';
import { asRecord, readNumber, readString } from '../_ticket/read';
import { PestanasEvento } from './PestanasEvento';
import { PortadaEvento } from './PortadaEvento';
import s from './resumen.module.scss';

type Props = {
  event: unknown;
  hub: EventHub;
  eventId: string;
  token: string;
  role: string | null | undefined;
  /** Pestaña marcada (el id del menú del evento: `fases`, `zonas`…). */
  activa: string;
  /** La sección va debajo de la portada y las pestañas, en la misma columna. */
  children: ReactNode;
};

/**
 * Lo que va arriba de cada sección del evento por dentro que ya está en v5 (distinta del Resumen):
 * la ruta, la portada con sus cifras y las pestañas. Las cifras salen de la misma fuente que el Resumen.
 */
export function CabezaEventoV5({ event, hub, eventId, token, role, activa, children }: Props) {
  const row = asRecord(event);
  const titulo = readString(row.title) ?? 'Evento';
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => {
    setAhora(Date.now());
    const id = window.setInterval(() => setAhora(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const vivo = useEventoVivo(token, eventId);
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
        puedeGestionar={hasCapability(role, 'events.manage')}
        puedeOrdenes={hasCapability(role, 'orders.view')}
        puedeInventario={hasCapability(role, 'inventory.monitor')}
      />
      <PestanasEvento eventId={eventId} role={role} activa={activa} />
      {children}
    </div>
  );
}
