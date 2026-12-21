import type { Metadata } from 'next';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  // Boleto con credencial de entrada: pageTitleMetadata ya lo marca noindex.
  return pageTitleMetadata('Mi boleto');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
