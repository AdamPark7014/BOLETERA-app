import type { Metadata } from 'next';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...(await pageTitleMetadata('Membresías', { index: true })),
    description: 'Planes de membresía: preventa, accesos y beneficios en cada evento.',
  };
}

export default function MembresiasLayout({ children }: { children: React.ReactNode }) {
  return children;
}
