import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { sistemaEncendido } from '@/lib/sistema-ruta';
import { PromotorSistema } from './PromotorSistema';

/**
 * El portal del promotor en el sistema único. Se llega por `/promotor` (lo reescribe `proxy.ts`); con el
 * interruptor apagado esta ruta no existe.
 */
export default async function PromotorPage() {
  await connection();
  if (!sistemaEncendido()) notFound();
  return (
    <Suspense fallback={null}>
      <PromotorSistema />
    </Suspense>
  );
}
