import type { Metadata } from 'next';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Mis boletos');
}

export default function CuentaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
