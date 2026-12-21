import type { Metadata } from 'next';
import { Marco } from '@/components/inicio/Marco';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Vender mi boleto');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Marco activa="boletos">{children}</Marco>;
}
