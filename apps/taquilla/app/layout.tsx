import type { Metadata, Viewport } from 'next';
import { BlackTicketRoot } from '@boletera/ui';
import { PendingRefundScreen } from '@/components/PendingRefundScreen';
import { ReauthDialog } from '@/components/ReauthDialog';
import { RegistroFallas } from '@/components/RegistroFallas';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { ShiftSync } from '@/components/ShiftSync';
import '@boletera/ui/src/styles/theme.scss';
import './globals.scss';
import { blackTicketFontVars } from './fonts';

export const metadata: Metadata = {
  title: 'Black Ticket · Taquilla',
  description: 'Ventanilla de Black Ticket',
  manifest: '/manifest.json',
};

/** Pantalla completa en tablet y sin zoom accidental al teclear importes. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#000000',
};

export default function TaquillaLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" data-theme="dark">
      <body className={blackTicketFontVars}>
        <BlackTicketRoot density="taquilla" className="bt-app">
          <RegistroFallas />
          <ServiceWorkerRegister />
          <ShiftSync />
          {/* El diálogo de reautenticación vive en el layout: un 401 puede llegar
              desde cualquier pantalla y no debe tumbar la venta en curso. */}
          <ReauthDialog />
          {/* «Devuelve $X al cliente» cubre TODAS las rutas (venta, corte, buscar, entrega, puerta, ajustes y el
              login) y sobrevive a cerrar la pestaña: no se puede vender con una devolución pendiente. */}
          <PendingRefundScreen />
          {children}
        </BlackTicketRoot>
      </body>
    </html>
  );
}
