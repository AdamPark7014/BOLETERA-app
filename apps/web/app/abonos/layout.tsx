import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Abonos',
  description: 'Abonos de temporada: tu lugar en todas las funciones con un solo pago.',
};

export default function AbonosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
