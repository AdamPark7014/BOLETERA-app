import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { sistemaEncendido } from '@/lib/sistema-ruta';
import { HoySistema } from '../_hoy/HoySistema';

/**
 * «Hoy» del sistema único. Se llega por `/dashboard` (lo reescribe `proxy.ts`); con el interruptor apagado esta
 * ruta no existe.
 */
export default async function HoyPage() {
  await connection();
  if (!sistemaEncendido()) notFound();
  return (
    <Suspense fallback={null}>
      <HoySistema />
    </Suspense>
  );
}
