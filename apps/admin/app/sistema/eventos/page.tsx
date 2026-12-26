import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { sistemaEncendido } from '@/lib/sistema-ruta';
import { EventosSistema } from './EventosSistema';

/**
 * «Eventos» del sistema único. Se llega por `/events` (lo reescribe `proxy.ts`); con el interruptor apagado esta
 * ruta no existe.
 */
export default async function EventosPage() {
  await connection();
  if (!sistemaEncendido()) notFound();
  return (
    <Suspense fallback={null}>
      <EventosSistema />
    </Suspense>
  );
}
