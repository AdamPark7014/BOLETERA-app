import type { Metadata } from 'next';
import { Marco } from '@/components/inicio/Marco';
import { pageTitleMetadata } from '@/lib/seo';
import { tiendaGrande } from '@/lib/tienda/interruptor';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Buscar eventos');
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  // La tienda en grande trae su propio encabezado y pie.
  if (await tiendaGrande()) return children;
  return <Marco activa="buscar">{children}</Marco>;
}
