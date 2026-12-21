import type { Metadata } from 'next';
import { SiteHeader } from '@/components/SiteHeader';
import { StatusScreen } from '@/components/status/StatusScreen';

export const metadata: Metadata = {
  title: 'Página no encontrada | Black Ticket',
  robots: { index: false },
};

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <StatusScreen
        kicker="Error 404"
        title="No encontramos esta página"
        body="La dirección no existe o el evento ya terminó. Busca lo que quieras ver desde la cartelera."
      />
    </>
  );
}
