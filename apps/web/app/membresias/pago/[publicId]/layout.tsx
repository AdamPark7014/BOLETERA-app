import type { Metadata } from 'next';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Pago de membresía');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
