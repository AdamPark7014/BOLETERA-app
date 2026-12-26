import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { sistemaEncendido } from '@/lib/sistema-ruta';
import { FichaSistema } from './FichaSistema';

/**
 * La ficha del evento del sistema único. Se llega por `/events/<id>` (lo reescribe `proxy.ts`); con el
 * interruptor apagado esta ruta no existe.
 */
export default async function FichaPage() {
  await connection();
  if (!sistemaEncendido()) notFound();
  return (
    <Suspense fallback={null}>
      <FichaSistema />
    </Suspense>
  );
}
