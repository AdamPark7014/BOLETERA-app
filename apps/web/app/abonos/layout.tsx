import type { Metadata } from 'next';
import { pageTitleMetadata } from '@/lib/seo';

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...(await pageTitleMetadata('Abonos de temporada', { index: true })),
    description: 'Abonos de temporada: tu lugar en todas las funciones con un solo pago.',
  };
}

export default function AbonosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
