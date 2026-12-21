import type { Metadata } from 'next';
import { Marco } from '@/components/inicio/Marco';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...(await pageTitleMetadata('Tu lugar en la lista de espera')),
    robots: { index: false },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Marco>{children}</Marco>;
}
