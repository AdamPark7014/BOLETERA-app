import type { Metadata } from 'next';
import { SigueViendo } from '@/components/grande/SigueViendo';
import { noIndexMetadata } from '@/lib/seo';
import { tiendaGrande } from '@/lib/tienda/interruptor';

export const metadata: Metadata = noIndexMetadata('Tu apartado');

export default async function CartLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {(await tiendaGrande()) ? <SigueViendo /> : null}
    </>
  );
}
